#!/usr/bin/env bash
# Installs the video-to-splat toolchain inside the "venue3d" WSL2 distro (Ubuntu 24.04). Run as root by ../run.ps1 setup.
# Safe to run again: each step leaves a marker in /opt/pipeline/.done and is skipped next time.
#
#   CUDA 12.8 toolkit (compiler and headers only; the GPU driver comes from Windows)
#   COLMAP, built from source with GPU support for RTX 50-series (compute capability 12.0)
#   Python 3.10 (uv) + PyTorch 2.7.1 (CUDA 12.8) + Nerfstudio + gsplat, GPU kernels compiled up front
set -euo pipefail

CUDA_PKG="${CUDA_PKG:-12-8}"                 # matches PyTorch's CUDA 12.8 wheels
ARCH="${ARCH:-120}"                          # COLMAP: 120 = compute capability 12.0 (RTX 50-series)
TORCH_VERSION="${TORCH_VERSION:-2.7.1}"
TORCHVISION_VERSION="${TORCHVISION_VERSION:-0.22.1}"
TORCH_INDEX="${TORCH_INDEX:-https://download.pytorch.org/whl/cu128}"
NERFSTUDIO_VERSION="${NERFSTUDIO_VERSION:-1.1.5}"
GSPLAT_VERSION="${GSPLAT_VERSION:-1.5.3}"    # Nerfstudio 1.1.5 pins 1.4.0; set empty to keep that
COLMAP_TAG="${COLMAP_TAG:-}"                 # empty = newest release tag
SRC_DIR="${SRC_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"   # the pipeline folder (Windows side, /mnt/d/...); run.ps1 passes it in because it runs a copy from /tmp

export DEBIAN_FRONTEND=noninteractive
DONE=/opt/pipeline/.done
mkdir -p "$DONE"
step() { echo; echo "=== $(date +%H:%M:%S)  $* ==="; }
once() { local name="$1"; shift; if [[ -e "$DONE/$name" ]]; then echo "(skipping $name: already done)"; else step "$name"; "$@"; touch "$DONE/$name"; fi; }

[[ -e /usr/lib/wsl/lib/libcuda.so.1 ]] || { echo "No GPU is visible inside WSL (/usr/lib/wsl/lib/libcuda.so.1 is missing). Update the NVIDIA driver on Windows."; exit 1; }

base_packages() {
  apt-get update
  apt-get install -y --no-install-recommends \
    ca-certificates curl git wget gnupg ffmpeg build-essential ninja-build cmake pkg-config ccache \
    libboost-program-options-dev libboost-graph-dev libboost-system-dev libeigen3-dev \
    libopenimageio-dev openimageio-tools libmetis-dev libgoogle-glog-dev libgtest-dev libgmock-dev \
    libsqlite3-dev libcgal-dev libceres-dev libcurl4-openssl-dev libssl-dev libopenblas-dev \
    libgl1 libglib2.0-0
  mkdir -p /usr/include/opencv4   # Ubuntu's openimageio CMake config insists this folder exists
}

gl_packages() {
  # COLMAP's build files look for OpenGL headers even when the GUI is off (found out the hard way on 4.2.1).
  # SiftGPU and colmap_feature also link GLEW::GLEW, and without libglew-dev CMake stops at generate time with
  # "GLEW_INCLUDE_DIRS-NOTFOUND" (found out on 4.2.1, 2026-12-16).
  apt-get install -y --no-install-recommends libgl-dev libglx-dev libopengl-dev libegl-dev libglew-dev
}

cuda_toolkit() {
  # NVIDIA's WSL repository: toolkit only, it never installs a Linux GPU driver (that would break WSL's GPU).
  curl -fsSL -o /tmp/cuda-keyring.deb https://developer.download.nvidia.com/compute/cuda/repos/wsl-ubuntu/x86_64/cuda-keyring_1.1-1_all.deb
  dpkg -i /tmp/cuda-keyring.deb
  apt-get update
  apt-get install -y --no-install-recommends "cuda-compiler-${CUDA_PKG}" "cuda-libraries-dev-${CUDA_PKG}"
  ln -sfn "/usr/local/cuda-${CUDA_PKG/-/.}" /usr/local/cuda
  /usr/local/cuda/bin/nvcc --version | tail -2
}

colmap_build() {
  export PATH=/usr/local/cuda/bin:$PATH CUDA_HOME=/usr/local/cuda
  local tag="$COLMAP_TAG"
  if [[ -z "$tag" ]]; then
    tag=$(git ls-remote --tags --refs https://github.com/colmap/colmap.git | sed 's#.*refs/tags/##' | grep -E '^[0-9]+\.[0-9]+(\.[0-9]+)?$' | sort -V | tail -1)
  fi
  echo "building COLMAP $tag for CUDA architecture $ARCH"
  rm -rf /opt/colmap-src && git clone --depth 1 --branch "$tag" https://github.com/colmap/colmap.git /opt/colmap-src
  cmake -S /opt/colmap-src -B /opt/colmap-src/build -GNinja \
    -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX=/usr/local \
    -DCMAKE_CUDA_ARCHITECTURES="$ARCH" -DCUDA_ENABLED=ON \
    -DGUI_ENABLED=OFF -DOPENGL_ENABLED=OFF -DTESTS_ENABLED=OFF \
    -DONNX_ENABLED=OFF -DMVS_ENABLED=OFF
  # WSL gets half the PC's RAM by default (7.8 GB here) and the heavy C++ files take 1 to 1.8 GB each: -j6 was
  # killed by the kernel's out-of-memory handler on 2026-12-16. ccache keeps finished files, so a retry is cheap.
  ninja -C /opt/colmap-src/build -j3 install
  colmap help | head -3
  echo "$tag" > /opt/pipeline/colmap-version
  rm -rf /opt/colmap-src
}

python_stack() {
  command -v uv >/dev/null || curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin INSTALLER_NO_MODIFY_PATH=1 sh
  export UV_LINK_MODE=copy UV_PYTHON_INSTALL_DIR=/opt/python
  [[ -d /opt/venv ]] || uv venv /opt/venv --python 3.10
  uv pip install --python /opt/venv/bin/python --index-url "$TORCH_INDEX" "torch==$TORCH_VERSION" "torchvision==$TORCHVISION_VERSION"
  uv pip install --python /opt/venv/bin/python "nerfstudio==$NERFSTUDIO_VERSION" "setuptools<81" ninja
  if [[ -n "$GSPLAT_VERSION" ]]; then uv pip install --python /opt/venv/bin/python "gsplat==$GSPLAT_VERSION"; fi
}

write_env() {
  cat > /opt/pipeline/env.sh <<'EOF'
# Sourced by run.ps1 before every command.
export PATH=/opt/venv/bin:/usr/local/cuda/bin:$PATH
export CUDA_HOME=/usr/local/cuda
export TORCH_CUDA_ARCH_LIST=12.0
export TORCH_EXTENSIONS_DIR=/opt/torch_extensions
export MAX_JOBS=4
export PYTHONUNBUFFERED=1
# PyTorch 2.6+ refuses to load checkpoints that contain numpy values, which includes Nerfstudio's own (ns-export fails
# with "Weights only load failed"). These are checkpoints this machine just trained, so loading them in full is safe.
# Never point this at checkpoints from someone else.
export TORCH_FORCE_NO_WEIGHTS_ONLY_LOAD=1
EOF
}

gsplat_kernels() {
  # The first import compiles gsplat's GPU kernels (several minutes). Doing it here, with the same settings that
  # run.ps1 uses, means real runs start at once. No GPU is needed for compiling, only nvcc.
  source /opt/pipeline/env.sh
  python -c "import gsplat.cuda._backend as b; assert b._C is not None, 'gsplat CUDA kernels did not build'; print('gsplat kernels built')"
}

install_scripts() {
  cp "$SRC_DIR"/scripts/*.sh "$SRC_DIR"/scripts/*.py /opt/pipeline/
  sed -i 's/\r$//' /opt/pipeline/*.sh /opt/pipeline/*.py        # in case Windows saved them with CRLF line ends
  chmod +x /opt/pipeline/*.sh
  ln -sfn /opt/pipeline/video_to_splat.sh /usr/local/bin/video-to-splat
}

mkdir -p /opt/pipeline
once base_packages base_packages
once cuda_toolkit cuda_toolkit
once gl_packages gl_packages
once colmap colmap_build
once python_stack python_stack
write_env
once gsplat_kernels gsplat_kernels
install_scripts   # always refreshed, so edits to the scripts reach the distro when setup is re-run

step "setup finished"
