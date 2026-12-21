"""Repair a level, open walking aisle in a registered indoor Gaussian scan.

All geometric thresholds are in aligned metres, scaled by the camera height.
Only training images contribute to the floor atlas or the visibility checks.
"""
import cv2
import numpy as np
from scipy.spatial import cKDTree


def corridor(route, radius, pitch):
    # Sample the actual polyline. Do not carve across a cut or tracking gap.
    line = [route]
    for a, b in zip(route, route[1:]):
        length = np.linalg.norm(b - a)
        if length < radius:
            line.append(np.linspace(a, b, int(length / pitch) + 2))
    tree = cKDTree(np.concatenate(line))
    grid = np.arange(-int(radius / pitch), int(radius / pitch) + 1)
    disk = np.stack(np.meshgrid(grid, grid), axis=-1).reshape(-1, 2)
    disk = disk[np.linalg.norm(disk, axis=1) * pitch <= radius]
    # Avoid allocating a grid that spans the whole bounding box.
    chunks = [np.unique((np.rint(r[:, None, :] / pitch).astype(int) + disk).reshape(-1, 2), axis=0)
              for r in np.array_split(route, max(1, len(route) // 30))]
    return tree, np.unique(np.concatenate(chunks), axis=0) * pitch


def project_floor(xz, train, folder, unit, read):
    tree = cKDTree(xz)
    xyz = np.column_stack([xz[:, 0], np.zeros(len(xz)), xz[:, 1]])
    # Reservoir of close observations per cell. A passing vehicle or sign
    # projects to a different cell as the camera moves.
    samples = np.zeros((len(xz), 8, 3), np.uint8)
    depths = np.full(samples.shape[:2], np.inf, np.float32)
    for cam in train:
        _, pose, K, _ = cam
        idx = np.asarray(tree.query_ball_point(pose[[0, 2], 3], 10 * unit), int)
        if not len(idx):
            continue
        uv = (xyz[idx] - pose[:3, 3]) @ pose[:3, :3] @ K.T
        depth = uv[:, 2]
        u, v = (uv[:, :2] / np.maximum(.01, uv[:, 2:])).T
        frame = read(folder, cam)
        h, w = frame.shape[:2]
        ok = (depth > unit) & (u >= 4) & (u < w-4) & (v >= 4) & (v < h-4)
        j = idx[ok]
        k = depths[j].argmax(1)
        replace = depths[j, k] > depth[ok]
        j, k = j[replace], k[replace]
        depths[j, k] = depth[ok][replace]
        samples[j, k] = cv2.blur(frame, (7, 7))[v[ok][replace].astype(int), u[ok][replace].astype(int), ::-1]

    # Learn the floor colour from near, low-texture views under the walking
    # route. Reject distant occluders and specular highlights by consensus.
    valid = np.isfinite(depths)
    near = (depths < 4 * unit) & valid
    if near.sum() < 100:
        raise ValueError("Insufficient visible floor near the route")
    base = np.median(samples[near], axis=0)
    rgb = samples.astype(np.float32)
    diff = rgb - base
    chroma = diff - diff.mean(2, keepdims=True)
    plausible = valid & (np.abs(chroma).max(2) < 18) & (np.abs(diff.mean(2)) < 54)
    supported = plausible.sum(1) >= 2
    if supported.sum() < 100:
        raise ValueError("Insufficient multi-view floor support")
    values = rgb[supported]
    values[~plausible[supported]] = np.nan
    color = np.nanmedian(values, axis=1)
    # Limit extrapolation to small gaps in the observed region.
    distances, nn = cKDTree(xz[supported]).query(xz[~supported], k=6)
    fill = distances[:, 0] < .65 * unit
    return (np.concatenate([xyz[supported], xyz[~supported][fill]]),
            np.vstack([color, np.median(color[nn[fill]], axis=1)]), base)


def landmarks(model, meta):
    from nerfstudio.data.utils.colmap_parsing_utils import read_points3D_binary
    points = read_points3D_binary(model / 'points3D.bin')
    pts = np.array([p.xyz for p in points.values() if len(p.image_ids) >= 3 and p.error < 2])
    if len(pts) < 100:
        raise ValueError("Too few stable measured points for aisle repair")
    transform = meta['colmap_to_venue']
    ref = pts @ np.array(transform['rotation']).T * transform['scale'] + transform['translation']
    return ref


def repair(data, cams, train, folder, meta, read, model):
    unit = meta['camera_height_m_assumed'] / 1.5
    route = np.stack([c[1][:3, 3] for c in cams])
    if not meta['floor_found'] or np.percentile(np.abs(route[:, 1] / unit - 1.5), 95) > .2:
        raise ValueError("Level aisle repair requires a detected floor and a level camera track")
    pitch = .09 * unit
    tree, xz = corridor(route[:, [0, 2]], 4.8 * unit, pitch)
    xyz, rgb, base = project_floor(xz, train, folder, unit, read)
    floor = np.zeros(len(xyz), dtype=data.dtype)
    floor['pos'] = xyz
    floor['scale'] = [pitch * .88, .003 * unit, pitch * .88]
    floor['rot'] = [255, 128, 128, 128]
    floor['rgba'][:, :3] = np.rint(rgb)
    floor['rgba'][:, 3] = 248

    pos = data['pos']
    dist = tree.query(pos[:, [0, 2]])[0] / unit
    y = pos[:, 1] / unit
    size = data['scale'].max(1) / unit
    supported = cKDTree(xyz[:, [0, 2]]).query(pos[:, [0, 2]])[0] < pitch * 1.25
    floor_color = np.abs(data['rgba'][:, :3] - base).max(1) < 40
    old_floor = supported & ((y < .09) | ((y < .45) & floor_color))
    # Camera-proximate splats and large diffuse blobs obscure distant surfaces.
    # Use a narrower envelope near the ground to protect small exhibits.
    clear = (dist < 1.05) & (y >= .08) & (y < 2.75)
    haze = (y > .05) & (y < 4) & (dist < 3.8) & (size > np.maximum(.12, dist * .12))
    gap = cKDTree(landmarks(model, meta)).query(pos)[0] / unit
    # Aisle space that lacks stable triangulated features is unreliable,
    # especially near turns, where the camera can see a wall only briefly.
    stray = (dist < 5.5) & (y > .05) & (y < 5.5) & (gap > .36 + .085 * dist)
    keep = ~(old_floor | clear | haze | stray)
    stats = dict(floor_samples=len(floor), old_floor=int(old_floor.sum()),
                 near_route=int(clear.sum()), diffuse=int(haze.sum()), stray=int(stray.sum()),
                 removed=int((~keep).sum()))
    print(stats, flush=True)
    return np.concatenate([data[keep], floor]), stats


def end_planes(route, points):
    """Find vertical end planes of a long rectangular hall using the sparse cloud."""
    xy = route[:, [0, 2]]
    _, axes, vt = np.linalg.svd(xy - xy.mean(0), full_matrices=False)
    if axes[0] < 2 * axes[1]:
        return
    axis = vt[0]
    measured = points[(points[:, 1] > .1) & (points[:, 1] < 8)][:, [0, 2]]
    for sign in (-1, 1):
        outward = axis * sign
        subset = measured[measured @ outward > (xy @ outward).max() - 3]
        best = 0
        for t in np.linspace(-.1, .1, 101):
            normal = outward + np.array([-outward[1], outward[0]]) * t
            normal /= np.linalg.norm(normal)
            start = (xy @ normal).max()
            count, bins = np.histogram(subset @ normal, np.arange(start, start + 12, .2))
            i = count.argmax()
            if count[i] > best:
                best, n, d = count[i], normal, bins[i] + .1
        if best < 120:
            continue
        tangent = np.array([n[1], -n[0]])
        local = subset[np.abs(subset @ n - d) < .15] @ tangent
        lo, hi = np.percentile(local, [4, 96])
        if hi - lo > 5:
            yield n, d, tangent, lo, hi


def end_walls(data, cams, train, folder, meta, read, model):
    """Resample planar walls behind the aisle using near-frontal training views."""
    from scipy.spatial.transform import Rotation
    route = np.stack([c[1][:3, 3] for c in cams])
    points = landmarks(model, meta)
    gap = cKDTree(points).query(data['pos'])[0]
    keep = np.ones(len(data), bool)
    added = []
    for n, d, tangent, lo, hi in end_planes(route, points):
        pitch = .038
        us = np.arange(lo, hi, pitch)
        ys = np.arange(.01, 6.8, pitch)
        u, y = np.meshgrid(us, ys)
        xy = d * n + u.reshape(-1, 1) * tangent
        xyz = np.column_stack([xy[:, 0], y.ravel(), xy[:, 1]])
        samples = np.zeros((len(xyz), 4, 3), np.uint8)
        scores = np.zeros(samples.shape[:2], np.float32)
        for cam in train:
            _, pose, K, _ = cam
            hdist = d - pose[[0, 2], 3] @ n
            if not .5 < hdist < 18:
                continue
            p = (xyz - pose[:3, 3]) @ pose[:3, :3]
            uv = p @ K.T
            a, b = (uv[:, :2] / np.maximum(.01, uv[:, 2:])).T
            frame = read(folder, cam)
            h, w = frame.shape[:2]
            ids = np.flatnonzero((p[:, 2] > .5) & (a > 4) & (b > 4) & (a < w-4) & (b < h-4))
            if not len(ids):
                continue
            quality = hdist / np.sum(p[ids]**2, axis=1)
            slot = scores[ids].argmin(1)
            better = quality > scores[ids, slot]
            if not better.any():
                continue
            j, k = ids[better], slot[better]
            frame = cv2.blur(frame, (3, 3))
            samples[j, k] = frame[np.clip(b[j].astype(int), 0, len(frame)-1),
                                  np.clip(a[j].astype(int), 0, frame.shape[1]-1), ::-1]
            scores[j, k] = quality[better]
        valid = (scores > .025).sum(1) >= 3
        if valid.mean() < .4:
            continue
        rgb = samples[valid].astype(float)
        rgb[scores[valid] == 0] = np.nan
        wall = np.zeros(valid.sum(), dtype=data.dtype)
        wall['pos'] = xyz[valid]
        wall['scale'] = [pitch * .86, pitch * .86, .004]
        q = Rotation.from_rotvec([0, np.arctan2(n[0], n[1]), 0]).as_quat()
        wall['rot'] = np.clip(np.round(q[[3, 0, 1, 2]] * 128 + 128), 0, 255)
        wall['rgba'][:, :3] = np.nanmedian(rgb, axis=1)
        wall['rgba'][:, 3] = 244
        pos = data['pos']
        depth = d - pos[:, [0, 2]] @ n
        col = np.rint((pos[:, [0, 2]] @ tangent - lo) / pitch).astype(int)
        row = np.rint((pos[:, 1] - ys[0]) / pitch).astype(int)
        mask = (row >= 0) & (row < len(ys)) & (col >= 0) & (col < len(us))
        mask[mask] = valid[(row[mask] * len(us) + col[mask])]
        # Protect projecting objects with nearby triangulated features.
        keep &= ~(mask & (pos[:, 1] > .02) & (depth > -.5) & (depth < 3.5) &
                  ((depth < .28) | (gap > .18)))
        print('Plane', n, d, lo, hi, 'samples', len(wall), flush=True)
        added.append(wall)
    meta['wall_samples'] = sum(map(len, added))
    return np.concatenate([*added, data[keep]])


def clean_floor(data, count):
    """Suppress isolated colour spikes after fitting, retaining broad floor markings."""
    if not count:
        return
    floor = data[-count:]
    xy = floor['pos'][:, [0, 2]]
    tree = cKDTree(xy)
    rgb = floor['rgba'][:, :3].astype(np.float32)
    for start in range(0, count, 16384):
        block = slice(start, start + 16384)
        nn = tree.query(xy[block], k=12)[1]
        local = np.median(rgb[nn], axis=1)
        residual = rgb[block] - local
        floor['rgba'][block, :3] = np.rint(local + np.clip(residual, -14, 14) * .8)
