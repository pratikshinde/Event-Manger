# Local AI models (Phase 2: voice to design brief)

Kannada, Hindi and English are understood, also mixed. Speech goes to text with a Whisper model, and the text goes to a design brief with a Qwen model. Both run on this PC.
The plan is in `../docs/ai-agent-plan.md`.

The folders `.venv/`, `models/`, `ollama/` and `tmp/` are large and are not committed.

## Use

The language model is kept in this folder, so start a second Ollama server that looks here (the normal one is left
alone):

```powershell
$env:OLLAMA_MODELS = "$PWD\ollama"; $env:OLLAMA_HOST = "127.0.0.1:11435"; ollama serve
```

Then, in another terminal:

```powershell
.\.venv\Scripts\python.exe test_video.py recordings\hall1.mp4
.\.venv\Scripts\python.exe transcribe.py recording.m4a
.\.venv\Scripts\python.exe understand.py "Put the mandap on the west side"
.\.venv\Scripts\python.exe understand.py --eval
```

`test_video.py` translates what it hears to English before filling in the brief, and keeps both texts in the result file.

Test results are in `../docs/ai-agent-plan.md`. `whisper-kannada-medium` gives text only, without times.

Speech and understanding should not sit on the 8 GB graphics card at the same time: run one, then the other.

## Set up again from nothing

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cu128
.\.venv\Scripts\python.exe -m pip install transformers accelerate huggingface_hub safetensors av
.\.venv\Scripts\python.exe download_speech.py
ollama pull qwen3.5:9b
```

(`ollama pull` with the two variables above set, so it lands in `ollama/`.)

If downloads hang without moving, the network's IPv6 may be broken, as it was on 2026-12-16. Run Python downloads
through `ipv4.py`, for example `python ipv4.py pip install ...` or `python ipv4.py download_speech.py`, with
`HF_HUB_DISABLE_XET=1`. `ollama pull` never finished on that network: the model files were fetched with `curl -4`
into `ollama/blobs`, checked against their checksums, and the registry's manifest was saved as
`ollama/manifests/registry.ollama.ai/library/qwen3.5/9b`.
