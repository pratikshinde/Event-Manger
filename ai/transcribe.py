"""Speech to text with a local Whisper model.

    python transcribe.py recording.m4a                  what was said, in its own language
    python transcribe.py recording.m4a --english        the same, translated to English
    python transcribe.py recording.m4a --model whisper-kannada-medium

The audio is cut at pauses into short pieces. On long mixed Kannada and English, Whisper's own long-audio method
repeated phrases over and over.
"""
import argparse
import pathlib
import time

import av
import numpy as np
import torch
from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor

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
    model.kannada_only = name == "whisper-kannada-medium"
    if model.kannada_only:
        # an older fine-tune: the language has to be set the old way, and it cannot translate
        model.generation_config.forced_decoder_ids = processor.get_decoder_prompt_ids(language="kn", task="transcribe")
    else:
        model.generation_config.forced_decoder_ids = None  # language and task are chosen for every piece
    return model, processor


def pieces(audio: np.ndarray, longest: float = 12.0, shortest: float = 6.0):
    """(start, end, samples) for each piece, cut at the quietest moment between `shortest` and `longest` seconds."""
    start, window = 0, RATE // 10
    while len(audio) - start > longest * RATE:
        lo, hi = start + int(shortest * RATE), start + int(longest * RATE)
        cut = min(range(lo, hi, window), key=lambda i: float((audio[i : i + window] ** 2).mean())) + window // 2
        yield start / RATE, cut / RATE, audio[start:cut]
        start = cut
    yield start / RATE, len(audio) / RATE, audio[start:]


# the languages our managers speak. Left to choose from a hundred, short mixed speech is sometimes taken for another one.
LANGUAGES = ("kn", "hi", "en")


def spoken(model, features) -> str:
    """Which of those languages a piece is in."""
    start = torch.tensor([[model.generation_config.decoder_start_token_id]], device=features.device)
    with torch.no_grad():
        scores = model(input_features=features, decoder_input_ids=start).logits[0, -1]
    return max(LANGUAGES, key=lambda code: float(scores[model.generation_config.lang_to_id[f"<|{code}|>"]]))


def transcribe(model, processor, audio: np.ndarray, english: bool = False, language: str | None = None) -> dict:
    options = {"no_repeat_ngram_size": 4}
    if not model.kannada_only:
        options["task"] = "translate" if english else "transcribe"
    parts = []
    for start, end, samples in pieces(audio):
        if not len(samples) or float(np.sqrt((samples**2).mean())) < 0.003:
            continue  # silence: Whisper invents words for it
        features = processor(samples, sampling_rate=RATE, return_tensors="pt").input_features.to("cuda", torch.float16)
        if not model.kannada_only:
            # the language has to be passed in: left to itself, generate() detects it but then ignores "translate"
            options["language"] = language or spoken(model, features)
        ids = model.generate(features, **options)
        part = {"from": round(start, 1), "to": round(end, 1), "text": processor.batch_decode(ids, skip_special_tokens=True)[0].strip()}
        if "language" in options:
            part["language"] = options["language"]
        parts.append(part)
    return {"text": " ".join(p["text"] for p in parts), "parts": parts}


if __name__ == "__main__":
    import sys

    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("files", nargs="+")
    ap.add_argument("--model", default="whisper-large-v3")
    ap.add_argument("--english", action="store_true", help="translate to English")
    ap.add_argument("--language", help="for example kn or en, if it is detected wrongly")
    args = ap.parse_args()
    model, processor = load(args.model)
    for f in args.files:
        audio = read_audio(f)
        started = time.time()
        out = transcribe(model, processor, audio, args.english, args.language)
        print(f"{f}  ({len(audio) / RATE:.1f} s of audio, {time.time() - started:.1f} s to transcribe)")
        print(out["text"])
    print(f"peak video memory: {torch.cuda.max_memory_allocated() / 1e9:.1f} GB")
