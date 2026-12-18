"""Dense metric geometry from a set of video frames with MapAnything (Apache-2.0 weights, facebook/map-anything-apache).

Usage: python dense_geometry.py --frames <folder> --out dense.npz [--count 32]
Picks `count` frames evenly, runs one feed-forward pass, writes per view: 3D points in one shared world frame in metres
(x right, y down, z forward of the first view), confidence and mask, the picture, the camera pose and the frame name.
"""
import argparse
import glob
import os
import sys
import time

os.environ.setdefault("HF_HOME", os.environ.get("VENUE3D_HF_HOME", os.path.join(os.path.expanduser("~"), "venue3d-hf")))   # ~4.9 GB of weights: keep them on a drive with room
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "vendor", "map-anything"))

import numpy as np
import torch
import safetensors.torch as _st
from safetensors import safe_open


_WEIGHTS = os.path.join(os.environ["HF_HOME"], "hub", "models--facebook--map-anything-apache", "snapshots")
_WEIGHTS = glob.glob(os.path.join(_WEIGHTS, "*", "model.safetensors"))[0]
# Read the weights BEFORE the other libraries load: with them loaded first this torch build crashes (access violation) while reading.
_SD = {}
with safe_open(_WEIGHTS, framework="pt", device="cpu") as _f:
    for _k in _f.keys():
        _SD[_k] = _f.get_tensor(_k)


def _load_file(path, device="cpu", **_ignored):
    return _SD


_st.load_file = _load_file
from mapanything.models import MapAnything
from mapanything.utils.image import load_images


def _cast(o, dt):
    """Cast every floating tensor inside o (tensor, list/tuple, dict, or a simple object such as the model's input/output records)."""
    import copy
    if torch.is_tensor(o):
        return o.to(dt) if o.is_floating_point() else o
    if isinstance(o, (list, tuple)):
        return type(o)(_cast(v, dt) for v in o) if not hasattr(o, "_fields") else type(o)(*[_cast(v, dt) for v in o])
    if isinstance(o, dict):
        return {k: _cast(v, dt) for k, v in o.items()}
    if hasattr(o, "__dict__") and not isinstance(o, torch.nn.Module):
        c = copy.copy(o)
        for k, v in vars(o).items():
            setattr(c, k, _cast(v, dt))
        return c
    return o


def _bf16_part(mod):
    """Keep this part's weights in bf16 (half the memory) but let the rest of the model keep talking fp32 to it."""
    mod.to(torch.bfloat16)
    orig = mod.forward

    def fwd(*args, **kw):
        out = orig(*[_cast(v, torch.bfloat16) for v in args], **{k: _cast(v, torch.bfloat16) for k, v in kw.items()})
        return _cast(out, torch.float32)
    mod.forward = fwd


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--count", type=int, default=32)
    ap.add_argument("--first", type=int, default=0)
    ap.add_argument("--last", type=int, default=-1)
    a = ap.parse_args()
    files = sorted(glob.glob(os.path.join(a.frames, "*.jpg")))
    last = len(files) - 1 if a.last < 0 else min(a.last, len(files) - 1)
    pick = [files[int(i)] for i in np.linspace(a.first, last, min(a.count, last - a.first + 1))]
    t0 = time.time()
    model = MapAnything.from_pretrained("facebook/map-anything-apache")
    # the two big parts (image encoder, multi-view transformer) run in bf16 anyway (autocast): keep their weights in bf16 to save ~2.5 GB of GPU memory
    for part in ("encoder", "info_sharing"):
        if hasattr(model, part):
            _bf16_part(getattr(model, part))
    try:
        model = model.to("cuda").eval()
    except (torch.OutOfMemoryError, RuntimeError) as err:
        print(f"GPU GLITCH while loading the model: {str(err).splitlines()[0][:80]}")
        sys.exit(4)
    _SD.clear()                       # the 4.9 GB CPU copy of the weights is no longer needed
    import gc; gc.collect()
    t1 = time.time()
    preds = None
    while preds is None:
        try:
            views = load_images(pick, resize_mode="longest_side", size=518)   # portrait and landscape cost the same
            preds = model.infer(views, memory_efficient_inference=True, minibatch_size=1, use_amp=True, amp_dtype="bf16",
                                apply_mask=True, mask_edges=True, apply_confidence_mask=False)
            torch.cuda.synchronize()
        except (torch.OutOfMemoryError, RuntimeError) as err:
            # a CUDA out-of-memory error leaves this process's GPU context unusable: report it so the caller restarts with fewer views
            print(f"GPU MEMORY SHORT with {len(pick)} views: {str(err).splitlines()[0][:80]}")
            sys.exit(3)
    t2 = time.time()
    out = {k: [] for k in ("pts3d", "conf", "mask", "img", "pose", "K")}
    for p in preds:
        out["pts3d"].append(p["pts3d"][0].float().cpu().numpy().astype(np.float32))
        out["conf"].append(p["conf"][0].float().cpu().numpy().astype(np.float16))
        out["mask"].append(p["mask"][0, ..., 0].cpu().numpy().astype(bool))
        out["img"].append((p["img_no_norm"][0].float().cpu().numpy() * 255).clip(0, 255).astype(np.uint8))
        out["pose"].append(p["camera_poses"][0].float().cpu().numpy())
        out["K"].append(p["intrinsics"][0].float().cpu().numpy())
    np.savez_compressed(a.out, **{k: np.stack(v) for k, v in out.items()}, names=np.array([os.path.basename(f) for f in pick]))
    print(f"{len(pick)} views: model load {t1 - t0:.0f} s, inference {t2 - t1:.0f} s, peak GPU {torch.cuda.max_memory_allocated() / 1e9:.1f} GB -> {a.out}")


if __name__ == "__main__":
    main()
