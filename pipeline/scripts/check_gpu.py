"""Checks that the container can really use the GPU: PyTorch, gsplat's CUDA kernels, COLMAP.

Run with:  ./run.ps1 check
"""
import shutil
import subprocess
import sys

import torch

ok = True


def step(name, fn):
    global ok
    try:
        print(f"[ ok ] {name}: {fn()}")
    except Exception as e:  # noqa: BLE001 - we want every failure printed, not just the first
        ok = False
        print(f"[FAIL] {name}: {type(e).__name__}: {e}")


def torch_info():
    assert torch.cuda.is_available(), "torch.cuda.is_available() is False (is the container started with --gpus all?)"
    p = torch.cuda.get_device_properties(0)
    return f"{p.name}, {p.total_memory / 2**30:.1f} GB, compute {p.major}.{p.minor}, torch {torch.__version__}"


def torch_matmul():
    a = torch.randn(2048, 2048, device="cuda")
    b = (a @ a).sum().item()
    torch.cuda.synchronize()
    return f"matmul ran (sum={b:.1f}); arch list {torch.cuda.get_arch_list()}"


def gsplat_render():
    from gsplat.rendering import rasterization

    n = 1000
    dev = "cuda"
    means = torch.randn(n, 3, device=dev) * 0.5 + torch.tensor([0, 0, 3.0], device=dev)
    quats = torch.nn.functional.normalize(torch.randn(n, 4, device=dev), dim=-1)
    scales = torch.rand(n, 3, device=dev) * 0.05 + 0.01
    opac = torch.rand(n, device=dev)
    colors = torch.rand(n, 3, device=dev)
    K = torch.tensor([[300.0, 0, 160], [0, 300.0, 120], [0, 0, 1]], device=dev)[None]
    view = torch.eye(4, device=dev)[None]
    img, alpha, _ = rasterization(means, quats, scales, opac, colors, view, K, 320, 240)
    torch.cuda.synchronize()
    return f"rendered {tuple(img.shape)}, mean alpha {alpha.mean().item():.3f}"


def tool_version(cmd):
    path = shutil.which(cmd[0])
    assert path, f"{cmd[0]} not found"
    out = subprocess.run(cmd, capture_output=True, text=True)
    text = (out.stdout + out.stderr).strip().splitlines()
    return text[0] if text else path


step("PyTorch sees the GPU", torch_info)
step("PyTorch runs a kernel on it", torch_matmul)
step("gsplat renders on it", gsplat_render)
step("COLMAP", lambda: tool_version(["colmap", "help"]))
step("ffmpeg", lambda: tool_version(["ffmpeg", "-version"]))
step("ns-train (Nerfstudio)", lambda: tool_version(["ns-train", "--help"]))

print("\nAll checks passed." if ok else "\nSome checks failed. See above.")
sys.exit(0 if ok else 1)
