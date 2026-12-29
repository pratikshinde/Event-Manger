"""Turn a manager's words into a design brief with a local language model (through Ollama).

    python understand.py "Put the mandap on the west side"
    python understand.py --eval          score the sentences of docs/voice-test/answers.json

The brief has the shape of poc/viewer/src/planner/brief.ts. The model only fills this form; it never places anything.
"""
import argparse
import json
import os
import pathlib
import re
import sys
import time
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11435")
MODEL = os.environ.get("BRIEF_MODEL", "qwen3.5:9b")

DIRECTIONS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"]


def one_of(*values):
    return {"type": "string", "enum": list(values)}


def many_of(*values):
    return {"type": "array", "items": one_of(*values)}


def obj(properties):
    # every field is required: with optional fields the model cannot go back to one it has passed, and drops it
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


def maybe(schema):
    """The value, or null when the words do not say it."""
    return {"anyOf": [schema, {"type": "null"}]}


EVENTS = ["Wedding", "Reception", "Engagement", "Haldi", "Mehendi", "Sangeet", "Birthday", "Naming ceremony", "Corporate"]
THEMES = ["Rani pink & gold", "Maroon & ivory", "Haldi yellow", "Mehendi green", "Peacock blue", "Pink & white", "Red & gold", "Blue & silver", "Pastel", "Marigold & green"]


SCHEMA = obj({
    "event": maybe(one_of(*EVENTS)),
    "guests": maybe({"type": "integer"}),
    "hall": maybe(obj({"width": {"type": "number"}, "length": {"type": "number"}, "height": {"type": "number"}})),
    "entrance": maybe(one_of(*DIRECTIONS)),
    "facingFromDoor": maybe(one_of(*DIRECTIONS)),
    "stage": obj({"type": maybe(one_of("no stage", "platform", "mandap", "royal", "jhoola", "cradle", "sweetheart", "led", "round", "runway")), "wall": maybe(one_of(*DIRECTIONS)), "facing": maybe(one_of(*DIRECTIONS))}),
    "seating": maybe(one_of("rows", "round", "banquet", "floor", "standing")),
    "theme": maybe(one_of(*THEMES)),
    "photoWall": maybe(obj({"kind": maybe(one_of("flowers", "balloons")), "wall": maybe(one_of(*DIRECTIONS))})),
    "balloons": maybe(many_of("arch", "garland", "columns", "heart", "wall")),
    "florals": maybe(many_of("arch", "stands", "marigold", "wall")),
    "lights": maybe(many_of("fairy", "drape", "uplighters")),
    "traditional": maybe(many_of("toran", "rangoli", "lamps", "kalash", "banana", "urli", "umbrellas", "lanterns", "pandal")),
    "atEntrance": maybe(many_of("carpet", "sign", "gate", "planters", "lamps")),
    "message": maybe({"type": "string"}),
    "foodCounter": maybe({"type": "boolean"}),
    "waterService": maybe({"type": "boolean"}),
    "cateringSide": maybe(one_of(*DIRECTIONS)),
})

SYSTEM = f"""You fill in an event decoration brief from what an event manager says. They speak Kannada, Hindi or English, often mixed in one sentence.
Hindi direction words: uttar north, dakshin south, purab or poorv east, paschim west.

Answer with every field, in the order below.

Rules:
- Use null for everything the words do not say. Never guess or fill in a usual choice.
- A list is [] only when they say they do not want that kind of thing. Not mentioned is null, not [].
- Directions are compass directions. "wall" is the side something stands on; "facing" is the direction it looks.
  Give only the one that was said.
- stage.type "no stage" only when they say they do not want a stage. A stage of unstated type is null.

Fields:
- event: {", ".join(EVENTS)}. Haldi is the turmeric ceremony. A naming ceremony (namakarana, namkaran, cradle ceremony) names a baby: it is not a wedding.
- guests: how many people are coming
- hall: size in metres. entrance: the side of the hall the main door is on, when they name that side
- facingFromDoor: the direction they face while standing at the main door looking in
- stage.type: platform, mandap (the wedding canopy), royal (throne stage with arches), jhoola (flower swing), cradle (for a baby),
  sweetheart (sofa), led (screen), round, runway (walkway from the stage)
- seating: rows (chairs), round (round tables), banquet (long dining tables), floor (sitting on the floor),
  standing (standing tables)
- theme: {", ".join(THEMES)}
- photoWall: a backdrop to take photos in front of, made of flowers or balloons
- balloons: arch at the door, garland behind the stage, columns at the stage, heart, wall (photo wall)
- florals: arch over the aisle, stands along the aisle, marigold (flower curtain behind the stage), wall
- lights: fairy (string lights), drape (curtains behind the stage), uplighters
- traditional: toran (flower and mango-leaf door hanging), rangoli (floor pattern), lamps (brass lamps),
  kalash (pots), banana (banana plants), urli (bowls of floating flowers), umbrellas, lanterns,
  pandal (cloth draped over the ceiling)
- atEntrance: carpet, sign (welcome board), gate, planters, lamps (lamp posts)
- message: only the words they ask to have written on the welcome sign, exactly as said
- foodCounter: true when they ask for catering, food or a buffet
- waterService: true when they ask for water or a water service
- cateringSide: the side or corner where the food or water should be
"""


def said(value):
    """Drop what was not said (null). An empty list stays: it means 'none of these'."""
    if not isinstance(value, dict):
        return value
    out = {k: said(v) for k, v in value.items()}
    return {k: v for k, v in out.items() if v not in (None, "", {}, 0)}  # a size or count of 0 was not said


# Plain words the translation or the model sometimes loses. They are searched in the speech as said and as translated, and
# only fill what the model left empty. "Haldi yellow" and "Mehendi green" are colours, not the ceremony.
NAMING = r"nam(?:e|ing) ?ceremony|cradle ceremony|nam[ae] ?karan|नामकरण|ನಾಮಕರಣ|ತೊಟ್ಟಿಲು"
EVENT_WORDS = {
    "Wedding": r"wedding|marriage|shaadi|शादी|विवाह|ಮದುವೆ",
    "Reception": r"reception|रिसेप्शन|ರಿಸೆಪ್ಷನ್",
    "Engagement": r"engagement|सगाई|ನಿಶ್ಚಿತಾರ್ಥ",
    "Haldi": r"(?:haldi|हल्दी)(?!\s*(?:yellow|colou?r|पील))|ಅರಿಶಿನ ಶಾಸ್ತ್ರ",
    "Mehendi": r"(?:mehe?ndi|मेहंदी|ಮೆಹಂದಿ)(?!\s*(?:green|colou?r|हर|ಹಸಿರು))",
    "Sangeet": r"sangeet|संगीत|ಸಂಗೀತ್",
    "Birthday": r"birth ?day|बर्थ|जन्मदिन|ಬರ್ತ್|ಹುಟ್ಟು ?ಹಬ್ಬ",
    "Naming ceremony": NAMING,
    "Corporate": r"corporate|conference|कॉर्पोरेट|ಕಾರ್ಪೊರೇಟ್",
}
# speech recognition often hears "board" as "bowl"
WELCOME_BOARD = r"(?:welcome|वेलकम|ವೆಲ್ಕಮ್) ?(?:board|bowl|sign|बोर्ड|ಬೋರ್ಡ್)"
NOT_WANTED = r"(?:\b(?:no|not|without|don't want)\b[^.।]{0,20}" + WELCOME_BOARD + "|" + WELCOME_BOARD + r"[^.।]{0,20}(?:नहीं|मत |ಬೇಡ|not needed))"


def heard_words(brief: dict, spoken: str) -> dict:
    """Fill what plain words say and the model missed."""
    spoken = spoken.lower().replace("\u200c", "")
    if re.search(NAMING, spoken):
        brief["event"] = "Naming ceremony"  # said in so many words: the model tends to make a wedding of it
    if "event" not in brief:
        events = [name for name, words in EVENT_WORDS.items() if re.search(words, spoken)]
        if len(events) == 1:  # two different events named: leave it to the person
            brief["event"] = events[0]
    # "the stage on the north side" says where the stage goes, not that it is a bare platform: the event's usual one stands there
    stage = brief.get("stage", {})
    if stage.get("type") == "platform" and not re.search(r"platform|(?:plain|simple) stage|प्लेटफ|ಪ್ಲಾಟ್", spoken):
        del stage["type"]
    # "put a welcome board" asks for the board; its name is not what is written on it
    if re.fullmatch(WELCOME_BOARD, str(brief.get("message", "")).strip().lower().replace("\u200c", "")):
        del brief["message"]
    at_door = brief.get("atEntrance")
    if re.search(WELCOME_BOARD, spoken) and not re.search(NOT_WANTED, spoken) and "sign" not in (at_door or []):
        brief["atEntrance"] = [*(at_door or []), "sign"]
    # "a balloon arch at the gate" asks for the arch, not for a decorated gate as well
    if "gate" in brief.get("atEntrance", []) and re.search(r"arch (?:on|at|near) the (?:gate|door|entrance)", spoken):
        rest = [x for x in brief["atEntrance"] if x != "gate"]
        if rest:
            brief["atEntrance"] = rest
        else:
            del brief["atEntrance"]  # an empty list would mean "nothing at the entrance"
    return brief


def understand(text: str, original: str | None = None) -> dict:
    """`original` is the same speech as it was said, when `text` is its translation."""
    body = {"model": MODEL, "stream": False, "think": False, "format": SCHEMA, "options": {"temperature": 0, "num_ctx": 4096},
            "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": text}]}
    req = urllib.request.Request(URL + "/api/chat", json.dumps(body).encode(), {"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=600) as r:
        brief = said(json.loads(json.load(r)["message"]["content"]))
    wanted = [name for key, name in (("foodCounter", "counter"), ("waterService", "water")) if brief.pop(key, None)]
    if wanted:
        brief["catering"] = wanted
    faced = brief.pop("facingFromDoor", None)
    if faced and "entrance" not in brief:
        brief["entrance"] = DIRECTIONS[(DIRECTIONS.index(faced) + 4) % 8]  # the door is behind them
    if brief.get("stage", {}).get("type") == "no stage":
        brief["stage"]["type"] = "none"
    if "message" in brief and "sign" not in brief.get("atEntrance", []):
        brief["atEntrance"] = [*brief.get("atEntrance", []), "sign"]  # words for a sign mean there is a sign
    return heard_words(brief, f"{text}\n{original or ''}")


def facts(brief: dict) -> dict:
    """A brief as flat facts that can be compared. 'Facing east' and 'on the west wall' are the same fact."""
    out = {}
    for key, value in brief.items():
        if key == "stage":
            value = dict(value)
            facing = value.pop("facing", None)
            if facing and "wall" not in value:
                value["wall"] = DIRECTIONS[(DIRECTIONS.index(facing) + 4) % 8]
        if isinstance(value, dict):
            out.update({f"{key}.{k}": v for k, v in value.items()})
        else:
            out[key] = sorted(value) if isinstance(value, list) else value
    return out


def compare(expected: dict, got: dict):
    """(facts that are right, facts missed or wrong, facts the model added on its own)"""
    want, have = facts(expected), facts(got)
    right, wrong = [], []
    for k, v in want.items():
        if isinstance(v, list):
            ok = k in have and (set(v) <= set(have[k]) if v else not have[k])
        elif isinstance(v, str):
            ok = str(have.get(k, "")).strip().lower() == v.lower()
        else:
            ok = have.get(k) == v
        (right if ok else wrong).append(k)
    # an invented empty list counts too: the design would read it as "none of these"
    added = [k for k in have if k not in want]
    added += [f"{k}+{item}" for k, v in want.items() if isinstance(v, list) and v for item in have.get(k, []) if item not in v]
    return right, wrong, added


def evaluate():
    cases = json.loads((HERE.parent / "docs" / "voice-test" / "answers.json").read_text(encoding="utf-8"))
    results, started = [], time.time()
    for c in cases:
        t = time.time()
        got = understand(c["say"])
        right, wrong, added = compare(c["brief"], got)
        results.append({"id": c["id"], "language": c["language"], "seconds": round(time.time() - t, 1), "got": got, "right": right, "wrong": wrong, "added": added})
        print(f'{c["id"]:>2} {c["language"]:<8} {"ok " if not wrong and not added else "NO "} wrong={wrong} added={added} ({results[-1]["seconds"]}s)', flush=True)
    print()
    for lang in ["English", "Kannada", "Hindi", "Mixed", None]:
        rows = [r for r in results if lang in (None, r["language"])]
        total = sum(len(r["right"]) + len(r["wrong"]) for r in rows)
        print(f'{lang or "All":<8} sentences fully right {sum(not r["wrong"] and not r["added"] for r in rows)}/{len(rows)}, '
              f'facts right {sum(len(r["right"]) for r in rows)}/{total}, facts invented {sum(len(r["added"]) for r in rows)}')
    print(f"{MODEL}, {(time.time() - started) / len(cases):.1f} s per sentence")
    (HERE / "tmp").mkdir(exist_ok=True)
    (HERE / "tmp" / f"eval-{MODEL.replace(':', '-')}.json").write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("text", nargs="?")
    ap.add_argument("--eval", action="store_true")
    args = ap.parse_args()
    if args.eval:
        evaluate()
    elif args.text:
        print(json.dumps(understand(args.text), ensure_ascii=False, indent=1))
    else:
        ap.print_help()
