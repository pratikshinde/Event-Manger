# syntax=docker/dockerfile:1
#
# Drone video -> Gaussian splat.
#   COLMAP (GPU, from the COLMAP project's own image)  -> camera positions
#   Nerfstudio "splatfacto" (gsplat, Apache 2.0)        -> training and export
#
# Built for RTX 50-series (Blackwell, compute capability 12.0): CUDA 12.9 toolchain, PyTorch 2.7.1 built with CUDA 12.8.
# Python 3.10 is installed with uv, because the host's Python 3.14 is too new for Nerfstudio.
#
# STATUS: NOT BUILT OR TESTED. The setup that was actually run is the WSL2 distro on D: (see ../run.ps1 and ../wsl/setup.sh),
# because Docker Desktop keeps its disk on C:. This file is kept for when the pipeline becomes a GPU worker in the cloud.
#
# Build:  .\run-docker.ps1 build     (about 15 GB of disk, 20 to 40 minutes the first time)

ARG COLMAP_IMAGE=colmap/colmap:latest
FROM ${COLMAP_IMAGE}

ARG CUDA_PKG=12-9
ARG PYTHON_VERSION=3.10
ARG TORCH_VERSION=2.7.1
ARG TORCHVISION_VERSION=0.22.1
ARG TORCH_INDEX=https://download.pytorch.org/whl/cu128
ARG NERFSTUDIO_VERSION=1.1.5
# Nerfstudio 1.1.5 pins gsplat 1.4.0. A newer gsplat is tried first for Blackwell; set to empty to keep the pin.
ARG GSPLAT_VERSION=1.5.3
ARG TORCH_CUDA_ARCH_LIST=12.0

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_INSTALL_DIR=/opt/python \
    VIRTUAL_ENV=/opt/venv \
    PATH=/opt/venv/bin:/usr/local/cuda/bin:$PATH \
    CUDA_HOME=/usr/local/cuda \
    TORCH_CUDA_ARCH_LIST=${TORCH_CUDA_ARCH_LIST} \
    TORCH_EXTENSIONS_DIR=/opt/torch_extensions \
    MAX_JOBS=4

# nvcc and CUDA headers: gsplat compiles its GPU kernels the first time it is imported.
# ffmpeg: turns the video into frames.
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl git ffmpeg build-essential ninja-build cmake \
        libgl1 libglib2.0-0 \
        cuda-compiler-${CUDA_PKG} cuda-libraries-dev-${CUDA_PKG} \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

RUN uv venv /opt/venv --python ${PYTHON_VERSION}

RUN uv pip install --python /opt/venv/bin/python --index-url ${TORCH_INDEX} \
        torch==${TORCH_VERSION} torchvision==${TORCHVISION_VERSION}

RUN uv pip install --python /opt/venv/bin/python nerfstudio==${NERFSTUDIO_VERSION} "setuptools<81" ninja \
    && if [ -n "${GSPLAT_VERSION}" ]; then uv pip install --python /opt/venv/bin/python gsplat==${GSPLAT_VERSION}; fi

# Compile the GPU kernels now, so the first real run does not spend minutes doing it. No GPU is needed for this,
# only nvcc and the architecture list above. The cache lives in /opt/torch_extensions.
RUN python -c "import gsplat.cuda._backend as b; assert b._C is not None, 'gsplat CUDA kernels did not build'; print('gsplat kernels built')"

COPY scripts/ /opt/pipeline/
RUN chmod +x /opt/pipeline/*.sh && ln -s /opt/pipeline/video_to_splat.sh /usr/local/bin/video-to-splat

WORKDIR /data
ENTRYPOINT []
CMD ["bash"]
