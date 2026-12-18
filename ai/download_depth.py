"""Download the small metric-depth model into ai/models (about 100 MB, Apache-2.0).

Depth Anything V2 Metric Indoor, SMALL. The Base and Large versions of this family are licensed for non-commercial use only,
so they are not used here. Run through ipv4.py if downloads hang:  .venv\\Scripts\\python.exe ipv4.py download_depth.py
"""
import os
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
os.environ["HF_HOME"] = str(HERE / "models" / "hf-cache")

from huggingface_hub import snapshot_download  # noqa: E402

path = snapshot_download("depth-anything/Depth-Anything-V2-Metric-Indoor-Small-hf", local_dir=HERE / "models" / "depth-anything-v2-metric-indoor-small")
print(path, sum(f.stat().st_size for f in pathlib.Path(path).rglob("*") if f.is_file() and ".cache" not in f.parts) / 1e6, "MB")
