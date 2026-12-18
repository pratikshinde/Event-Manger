"""Download the Apache-2.0 MapAnything weights (facebook/map-anything-apache, ~4.9 GB) into ai/models. Run through ipv4.py."""
import os
os.environ["HF_HOME"] = os.environ.get("VENUE3D_HF_HOME", os.path.join(os.path.expanduser("~"), "venue3d-hf"))
from huggingface_hub import snapshot_download
p = snapshot_download("facebook/map-anything-apache")
print("downloaded to", p)
