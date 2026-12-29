"""A recording of a manager giving instructions, turned into words and then into a design brief.

    python test_video.py recordings/hall1.mp4

Only the sound is used; the picture is ignored. The result is saved next to the video as hall1.result.json.
The second Ollama server must be running (see README.md).
"""
import argparse
import gc
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request

import torch

import transcribe
import understand


def unload_language_model():
    """The speech and language models do not fit on the graphics card together."""
    body = json.dumps({"model": understand.MODEL, "keep_alive": 0}).encode()
    req = urllib.request.Request(understand.URL + "/api/generate", body, {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60):
        pass
    time.sleep(3)


def understand_when_free(text, original=None):
    """The language model cannot load while something else (the room measurement) holds the graphics card: wait for it."""
    for _ in range(9):
        try:
            return understand.understand(text, original)
        except urllib.error.HTTPError as e:
            print(f"The language model could not start ({e}). Waiting for the graphics card...", flush=True)
            time.sleep(20)
    print("WARNING: the words were not understood. Pick the requirements in the app.")
    return {}


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("video")
    ap.add_argument("--model", default="whisper-large-v3", help="speech model folder in models/")
    ap.add_argument("--language", help="for example kn or en, if it is detected wrongly")
    ap.add_argument("--out", help="where to save the result; default: next to the video")
    ap.add_argument("--text-file", help="requirements typed in the app (UTF-8): used instead of the sound")
    args = ap.parse_args()
    video = pathlib.Path(args.video)

    try:
        unload_language_model()  # also tells us the server is there before the slow part
    except OSError as e:
        sys.exit(f"No Ollama server at {understand.URL} ({e}). Start it first, see README.md.")

    if args.text_file:
        text = pathlib.Path(args.text_file).read_text(encoding="utf-8-sig").strip()
        heard = english = {"text": text}
        seconds, speech_model = 0, None
    else:
        audio = transcribe.read_audio(str(video))
        model, processor = transcribe.load(args.model)
        heard = transcribe.transcribe(model, processor, audio, language=args.language)  # what was said, to check by eye
        english = transcribe.transcribe(model, processor, audio, english=True, language=args.language)
        del model
        gc.collect()
        torch.cuda.empty_cache()
        seconds, speech_model = round(len(audio) / transcribe.RATE, 1), args.model

    brief = understand_when_free(english["text"], heard["text"])
    unload_language_model()

    result = {"video": video.name, "seconds": seconds, "speechModel": speech_model, "heard": heard, "english": english, "brief": brief}
    out = pathlib.Path(args.out) if args.out else video.parent / f"{video.stem}.result.json"
    out.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\nHeard ({result['seconds']} s):\n{heard['text']}\n\nIn English:\n{english['text']}\n\nUnderstood:\n{json.dumps(brief, ensure_ascii=False, indent=1)}\n\nSaved: {out}")
