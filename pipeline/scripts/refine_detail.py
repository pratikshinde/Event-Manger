"""Bake source appearance into the exact quantized splats used by the viewer."""
import argparse
import json
from pathlib import Path
import subprocess

import cv2
import numpy as np
import torch
from gsplat import rasterization
from nerfstudio.data.utils.colmap_parsing_utils import read_cameras_binary, read_images_binary
from scipy.spatial.transform import Rotation, Slerp

from align_scan import quat_to_mat

DTYPE = [('pos', '<f4', 3), ('scale', '<f4', 3), ('rgba', 'u1', 4), ('rot', 'u1', 4)]


def gpu(x):
    return torch.as_tensor(np.ascontiguousarray(x), device='cuda', dtype=torch.float32)


class Scan:
    def __init__(self, path):
        self.data = d = path if isinstance(path, np.ndarray) else np.fromfile(path, dtype=DTYPE)
        self.pos = gpu(d['pos'])
        self.scale = gpu(d['scale'])
        self.q = torch.nn.functional.normalize(gpu(d['rot']) - 128)
        self.rgb = gpu(d['rgba'][:, :3]) / 255
        self.alpha = gpu(d['rgba'][:, 3]) / 255

    def render(self, pose, K, w, h):
        view = gpu(np.linalg.inv(pose))[None]
        return rasterization(self.pos, self.q, self.scale, self.alpha, self.rgb,
                             view, gpu(K)[None], w, h, packed=True)[0][0]

    def save(self, path):
        self.data['pos'] = self.pos.detach().cpu().numpy()
        self.data['scale'] = self.scale.detach().cpu().numpy()
        self.data['rgba'][:, :3] = (self.rgb.detach().clamp(0, 1) * 255).round().byte().cpu().numpy()
        self.data['rgba'][:, 3] = (self.alpha.detach().clamp(0, 1) * 255).round().byte().cpu().numpy()
        self.data.tofile(path)


def cameras(model, transform, w, h):
    cams = read_cameras_binary(model / 'cameras.bin')
    images = read_images_binary(model / 'images.bin')
    A = np.array(transform['rotation'])
    for im in sorted(images.values(), key=lambda x: x.name):
        c = cams[im.camera_id]
        if c.model in ('RADIAL', 'SIMPLE_RADIAL', 'SIMPLE_PINHOLE'):
            fx, cx, cy, *dist = c.params
            fy = fx
        elif c.model in ('OPENCV', 'PINHOLE'):
            fx, fy, cx, cy, *dist = c.params
        else:
            raise ValueError(c.model)
        K = np.diag([w / c.width, h / c.height, 1]) @ np.array([[fx, 0, cx], [0, fy, cy], [0, 0, 1]])
        pose = np.eye(4)
        pose[:3, :3] = A @ quat_to_mat(im.qvec).T
        pose[:3, 3] = transform['translation'] - pose[:3, :3] @ im.tvec * transform['scale']
        yield im.name, pose, K, np.pad(dist, (0, 4 - len(dist)))


def reference(folder, camera):
    name, _, K, dist = camera
    frame = cv2.imread(str(folder / name))
    return cv2.undistort(frame, K, dist)


def surface_support(scan, train, folder, w, h, meta):
    """Measure actual visible area via the derivative of rendered intensity
    with respect to each splat's colour. Occluded splats receive no credit.
    Weight fine source edges separately to guide adaptive subdivision.
    """
    from scipy.spatial import cKDTree
    n = len(scan.data)
    area = torch.zeros(n, device='cuda')
    hits = torch.zeros_like(area)
    edge = torch.zeros_like(area)
    scan.rgb.requires_grad_(True)
    for cam in train:
        image = reference(folder, cam)
        gray = gpu(cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)) / 255
        detail = torch.zeros_like(gray)
        detail[1:, 1:] = (gray[1:, 1:] - gray[:-1, 1:]).abs() + (gray[1:, 1:] - gray[1:, :-1]).abs()
        pred = scan.render(cam[1], cam[2], w, h)
        value = pred[:, :, 0].sum() + (pred[:, :, 1] * detail).sum()
        grad, = torch.autograd.grad(value, scan.rgb)
        area += grad[:, 0]
        hits += grad[:, 0] > .35
        edge += grad[:, 1]
    scan.rgb.requires_grad_(False)
    d = scan.data
    route = np.stack([cam[1][:3, 3] for cam in train])
    distance = cKDTree(route).query(d['pos'])[0] / (meta['camera_height_m_assumed'] / 1.5)
    hits, area, edge = [x.cpu().numpy() for x in (hits, area, edge)]
    floor_n = meta.get('aisle', {}).get('floor_samples', 0)
    floor = np.arange(n) >= n - floor_n
    remove = (area < .2) & (distance < 3.5) & ~floor
    # Prefer coarse splats that cover real edges from several directions.
    score = edge / np.sqrt(1 + area)
    eligible = ~remove & ~floor & (hits >= 3) & (score > .12)
    idx = np.flatnonzero(eligible)
    idx = idx[np.argsort(score[idx])[-180000:]]
    child = d[idx].copy()
    axis = child['scale'].argmax(1)
    j = np.arange(len(idx))
    basis = Rotation.from_quat(scan.q[idx].cpu().numpy()[:, [1, 2, 3, 0]]).as_matrix()
    length = child['scale'][j, axis]
    shift = basis[j, :, axis] * (.57 * length[:, None])
    child['scale'][j, axis] *= .68
    child['rgba'][:, 3] = np.rint(255 * (1 - (1 - child['rgba'][:, 3] / 255) ** .8))
    d[idx] = child
    d['pos'][idx] -= shift
    child['pos'] += shift
    meta['visibility'] = dict(removed=int(remove.sum()), subdivided=len(idx))
    print(meta['visibility'], flush=True)
    return np.concatenate([child, d[~remove]])


def fit(scan, folder, train, w, h, epochs, floor_n=0, walls=0):
    # Bound centre drift to a fraction of each splat's original footprint.
    # All distances in the aligned scene are in metres.
    centres = scan.pos.clone()
    sizes = scan.scale.clone()
    limit = (.35 * sizes.amax(dim=1, keepdim=True)).clamp(.001, .03)
    original = scan.alpha.clone()
    opt = torch.optim.Adam([{'params': [scan.rgb.requires_grad_()], 'lr': .012 if floor_n else .009},
                            {'params': [scan.alpha.requires_grad_()], 'lr': .009 if floor_n else .004},
                            {'params': [scan.pos.requires_grad_()], 'lr': .00045},
                            {'params': [scan.scale.requires_grad_()], 'lr': .00018}])
    rng = np.random.default_rng(5)
    if walls:
        for group in opt.param_groups:
            group['lr'] *= .5
    for epoch in range(epochs):
        for i in rng.permutation(len(train)):
            cam = train[i]
            ref = gpu(reference(folder, cam)[:, :, ::-1]) / 255
            pred = scan.render(cam[1], cam[2], w, h)
            delta = pred - ref
            loss = delta.abs().mean() + .15 * (delta[:, 1:] - delta[:, :-1]).abs().mean()
            loss += .15 * (delta[1:] - delta[:-1]).abs().mean()
            loss += .02 * (scan.alpha - original).abs().mean()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            opt.step()
            with torch.no_grad():
                scan.rgb.clamp_(0, 1)
                scan.alpha.clamp_(0, 1)
                scan.pos.clamp_(centres - limit, centres + limit)
                scan.scale.clamp_(sizes * .65, sizes * 1.5)
                if walls:
                    scan.pos[:walls] = centres[:walls]
                    scan.scale[:walls] = sizes[:walls]
                if floor_n:
                    # Preserve a continuous level surface while fitting its texture.
                    scan.pos[-floor_n:] = centres[-floor_n:]
                    scan.scale[-floor_n:] = sizes[-floor_n:]
                    scan.alpha[-floor_n:] = original[-floor_n:]
        print('Completed texture pass', epoch + 1, flush=True)
        for group in opt.param_groups:
            group['lr'] *= .8 if floor_n else .7


def pixels(scan, cam, w, h):
    return (scan.render(cam[1], cam[2], w, h).clamp(0, 1) * 255).round().byte().cpu().numpy()[:, :, ::-1].copy()


def movie(path, w, h, fps):
    return subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-n', '-f', 'rawvideo', '-pix_fmt', 'bgr24',
                             '-s', f'{w}x{h}', '-r', str(fps), '-i', '-', '-c:v', 'libx264',
                             '-threads', '4', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p',
                             '-movflags', '+faststart', str(path)], stdin=subprocess.PIPE)


def raw_reference(video, seconds, cam, cached):
    """Match a frame of the untrimmed source by time and appearance, never by prediction."""
    video.set(cv2.CAP_PROP_POS_MSEC, max(0., seconds - .18) * 1000)
    target = cv2.resize(cached, (240, 135), interpolation=cv2.INTER_AREA)
    best = float('inf')
    for _ in range(int(video.get(cv2.CAP_PROP_FPS) * .4) + 2):
        ok, frame = video.read()
        if not ok:
            break
        stamp = video.get(cv2.CAP_PROP_POS_MSEC) / 1000
        small = cv2.resize(frame, (240, 135), interpolation=cv2.INTER_AREA)
        err = cv2.norm(small, target, cv2.NORM_L1) / target.size
        if err < best:
            best, match, time = err, frame, stamp
    if best > 10 or match.shape != cached.shape:
        raise ValueError(f"Original source does not match registered frame at {seconds}s")
    return cv2.undistort(match, cam[2], cam[3]), time, best


def structure(a, b):
    # Luminance SSIM, Gaussian window of 11 pixels, following Wang et al.
    def blur(x):
        return cv2.GaussianBlur(x, (11, 11), 1.5)
    x, y = [cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32) for im in (a, b)]
    u, v = blur(x), blur(y)
    luma = (2*u*v + 6.5025) / (u*u + v*v + 6.5025)
    contrast = (2*(blur(x*y) - u*v) + 58.5225) / (blur(x*x + y*y) - u*u - v*v + 58.5225)
    return float((luma * contrast)[5:-5, 5:-5].mean())


@torch.no_grad()
def compare(args, views, scans, w, h):
    rows = []
    panel_h = 2 * round(320 * h / w)
    source = cv2.VideoCapture(str(args.original)) if args.original else None
    if source is not None and not source.isOpened():
        raise ValueError(f"Cannot decode {args.original}")
    movie_out = movie(str(args.out) + '-comparison.mp4', 1920, panel_h + 40, 1 if source else 2)
    manifest = args.frames / 'frames.json'
    times = json.loads(manifest.read_text()) if manifest.exists() else {}
    for cam in views:
        row = {'image': cam[0], **times.get(cam[0], {})}
        if source is not None:
            ref, stamp, error = raw_reference(source, row['seconds'], cam, cv2.imread(str(args.frames / cam[0])))
            row.update(seconds=stamp, source_match_mae=error)
        else:
            ref = reference(args.frames, cam)
        panels = [ref]
        for label, scan in scans.items():
            pred = pixels(scan, cam, w, h)
            row[label] = cv2.PSNR(ref, pred)
            row[label + ' lower'] = cv2.PSNR(ref[3*h//4:], pred[3*h//4:])
            row[label + ' SSIM'] = structure(ref, pred)
            panels.append(pred)
        frame = np.zeros((panel_h + 40, 1920, 3), np.uint8)
        labels = ['Source ' + (f"{row['seconds']:.2f}s" if 'seconds' in row else cam[0]), *scans]
        for j, (panel, label) in enumerate(zip(panels, labels)):
            x = j * 640
            frame[40:, x:x+640] = cv2.resize(panel, (640, panel_h), interpolation=cv2.INTER_AREA)
            cv2.putText(frame, label, (x+12, 27), cv2.FONT_HERSHEY_SIMPLEX, .7, (255, 255, 255), 1, cv2.LINE_AA)
        movie_out.stdin.write(frame.tobytes())
        rows.append(row)
    movie_out.stdin.close()
    if source is not None:
        source.release()
    if movie_out.wait():
        raise RuntimeError('Comparison export failed')
    means = {k + suffix: float(np.mean([r[k + suffix] for r in rows]))
             for k in scans for suffix in ('', ' lower')}
    print('Mean PSNR (dB):', means, flush=True)
    ssim = {k: float(np.mean([r[k + ' SSIM'] for r in rows])) for k in scans}
    Path(str(args.out) + '-metrics.json').write_text(json.dumps(dict(
        source=args.original.name if args.original else 'registered frames',
        mean_psnr=means, mean_ssim=ssim, frames=rows), indent=2))


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('frames', 'model', 'scan', 'out'):
        p.add_argument(name, type=Path)
    p.add_argument('--baseline', type=Path)
    p.add_argument('--original', type=Path, help='Compare against the time-aligned original video')
    p.add_argument('--compare-only', action='store_true')
    p.add_argument('--epochs', type=int, default=4)
    p.add_argument('--preview', action='store_true')
    p.add_argument('--level-aisle', action='store_true')
    p.add_argument('--end-walls', action='store_true')
    p.add_argument('--surface-support', action='store_true')
    args = p.parse_args()
    meta = json.loads(Path(str(args.scan) + '.json').read_text())
    h, w = cv2.imread(str(next(args.frames.glob('*.jpg')))).shape[:2]
    cams = list(cameras(args.model, meta['colmap_to_venue'], w, h))
    train = [cam for i, cam in enumerate(cams) if i % 8]
    if not train:
        raise ValueError('Need at least two camera poses')
    if args.compare_only:
        if not args.baseline:
            p.error('--compare-only requires --baseline')
        compare(args, cams[::8], {'Previous export': Scan(args.baseline), 'Refined export': Scan(args.scan)}, w, h)
        return
    out = Path(str(args.out) + '.venue.splat')
    if out.exists():
        raise FileExistsError(out)
    data = np.fromfile(args.scan, dtype=DTYPE)
    if args.level_aisle:
        from level_aisle import repair
        data, meta['aisle'] = repair(data, cams, train, args.frames, meta, reference, args.model)
    if args.surface_support:
        data = surface_support(Scan(data), train, args.frames, w, h, meta)
    if args.end_walls:
        from level_aisle import clean_floor, end_walls
        clean_floor(data, meta.get('aisle', {}).get('floor_samples', 0))
        data = end_walls(data, cams, train, args.frames, meta, reference, args.model)
    meta['splats_out'] = len(data)
    scan = Scan(data)
    print('Fitting', len(train), 'views at', w, h, flush=True)
    fit(scan, args.frames, train, w, h, args.epochs, meta.get('aisle', {}).get('floor_samples', 0),
        meta.get('wall_samples', 0))
    scan.save(out)
    del scan
    meta['texture_passes'] = args.epochs
    Path(str(out) + '.json').write_text(json.dumps(meta))
    scans = {'Previous export': Scan(args.baseline or args.scan), 'Refined export': Scan(out)}
    compare(args, cams[::8], scans, w, h)
    if args.preview:
        preview(args.out, cams, scans['Refined export'], w, h)


@torch.no_grad()
def preview(out, cams, scan, w, h):
    video = movie(str(out) + '-preview.mp4', w, h, 24)
    for a, b in zip(cams, cams[1:]):
        rot = Slerp([0, 1], Rotation.from_matrix(np.stack([a[1][:3, :3], b[1][:3, :3]])))
        for t in np.arange(8) / 8:
            pose = (1-t) * a[1] + t * b[1]
            pose[:3, :3] = rot(t).as_matrix()
            video.stdin.write(pixels(scan, (None, pose, a[2]), w, h).tobytes())
    video.stdin.close()
    if video.wait():
        raise RuntimeError('Preview export failed')


if __name__ == '__main__':
    main()
