"""Download the two speech models into ai/models (about 6 GB). Only the files needed to run them."""
import os
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
os.environ["HF_HOME"] = str(HERE / "models" / "hf-cache")  # keep the download cache off C:

from huggingface_hub import snapshot_download  # noqa: E402  (must come after HF_HOME)

SMALL_FILES = ["*.json", "*.txt", "*.model"]
MODELS = {
    "whisper-large-v3": ("openai/whisper-large-v3", ["model.safetensors"]),
    "whisper-kannada-medium": ("vasista22/whisper-kannada-medium", ["pytorch_model.bin"]),
}

for folder, (repo, weights) in MODELS.items():
    path = snapshot_download(
        repo,
        local_dir=HERE / "models" / folder,
        allow_patterns=SMALL_FILES + weights,
        # other copies of the same weights in other formats, several GB each
        ignore_patterns=["model.fp32*", "pytorch_model.fp32*", "flax*"],
    )
    size = sum(f.stat().st_size for f in pathlib.Path(path).rglob("*") if f.is_file() and ".cache" not in f.parts)
    print(f"{folder}: {size / 1e9:.2f} GB")
