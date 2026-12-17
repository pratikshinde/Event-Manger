"""Speech to text with a local Whisper model.

    python transcribe.py recording.m4a                         (whisper-large-v3, language detected)
    python transcribe.py recording.m4a --model whisper-kannada-medium
"""
import argparse
import pathlib
import time

import av
import numpy as np
import torch
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline

HERE = pathlib.Path(__file__).resolve().parent
RATE = 16_000


def read_audio(path: str) -> np.ndarray:
    """Any phone recording or video, as mono 16 kHz. PyAV carries its own decoders, so ffmpeg is not needed."""
    resample = av.AudioResampler(format="flt", layout="mono", rate=RATE)
    parts = []
    with av.open(path) as container:
        for frame in container.decode(audio=0):
            parts += [r.to_ndarray().reshape(-1) for r in resample.resample(frame)]
        parts += [r.to_ndarray().reshape(-1) for r in resample.resample(None)]
    return np.concatenate(parts).astype(np.float32)


def load(name: str):
    folder = HERE / "models" / name
    model = AutoModelForSpeechSeq2Seq.from_pretrained(folder, dtype=torch.float16).to("cuda")
    processor = AutoProcessor.from_pretrained(folder)
    speech = pipeline("automatic-speech-recognition", model=model, tokenizer=processor.tokenizer, feature_extractor=processor.feature_extractor, chunk_length_s=30, dtype=torch.float16, device="cuda")
    options = {}
    if name == "whisper-kannada-medium":
        # an older fine-tune: the language has to be set the old way
        model.generation_config.forced_decoder_ids = processor.get_decoder_prompt_ids(language="kn", task="transcribe")
    else:
        options = {"task": "transcribe"}  # keep the spoken language, never translate
    return speech, options


def transcribe(speech, options, audio: np.ndarray) -> dict:
    # the Kannada fine-tune was saved without timestamp settings, so it gives the text only (no "parts")
    timed = getattr(speech.model.generation_config, "no_timestamps_token_id", None) is not None
    out = speech({"raw": audio, "sampling_rate": RATE}, return_timestamps=timed, generate_kwargs=options)
    return {"text": out["text"].strip(), "parts": [{"from": c["timestamp"][0], "to": c["timestamp"][1], "text": c["text"].strip()} for c in out.get("chunks", [])]}


if __name__ == "__main__":
    import sys

    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--model", default="whisper-large-v3")
    args = ap.parse_args()
    speech, options = load(args.model)
    for f in args.files:
        audio = read_audio(f)
        start = time.time()
        out = transcribe(speech, options, audio)
        print(f"{f}  ({len(audio) / RATE:.1f} s of audio, {time.time() - start:.1f} s to transcribe)")
        print(out["text"])
    print(f"peak video memory: {torch.cuda.max_memory_allocated() / 1e9:.1f} GB")
