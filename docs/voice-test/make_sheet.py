"""Writes answers.json (what each sentence should be understood as) and recording-sheet.md (what to read aloud).

Each answer holds only what the sentence actually says, in the shape of poc/viewer/src/planner/brief.ts.
For lists: the named things must be included; an empty list means "none of these".
"""
import json
import pathlib

# (language, what to say, meaning in English, expected brief)
ITEMS = [
    ("English", "We need a wedding for 200 people. Put the mandap on the west side, facing east.", "",
     {"event": "Wedding", "guests": 200, "stage": {"type": "mandap", "wall": "west", "facing": "east"}}),
    ("Kannada", "ಇದು ಮದುವೆ ಕಾರ್ಯಕ್ರಮ, ಇನ್ನೂರು ಜನ ಬರ್ತಾರೆ. ಮಂಟಪ ಪೂರ್ವಕ್ಕೆ ಮುಖ ಮಾಡಿರಬೇಕು.",
     "This is a wedding, two hundred people are coming. The mandap should face east.",
     {"event": "Wedding", "guests": 200, "stage": {"type": "mandap", "facing": "east"}}),
    ("Mixed", "Reception ಇದೆ, 150 guests. Stage north side ಅಲ್ಲಿ ಹಾಕಿ, round tables ಇರಲಿ.",
     "It is a reception, 150 guests. Put the stage on the north side, with round tables.",
     {"event": "Reception", "guests": 150, "stage": {"wall": "north"}, "seating": "round"}),
    ("Kannada", "ಅರಿಶಿನ ಶಾಸ್ತ್ರಕ್ಕೆ ಐವತ್ತು ಜನ. ಎಲ್ಲರೂ ಕೆಳಗೆ ಕೂತ್ಕೋಬೇಕು. ಹೂವಿನ ಉಯ್ಯಾಲೆ ಪಶ್ಚಿಮ ಭಾಗದಲ್ಲಿ ಇರಲಿ.",
     "Fifty people for the haldi. Everyone sits on the floor. The flower swing goes on the west side.",
     {"event": "Haldi", "guests": 50, "seating": "floor", "stage": {"type": "jhoola", "wall": "west"}}),
    ("Mixed", "Mehendi function, 60 people, floor seating. Lanterns ಮತ್ತೆ umbrellas ಹಾಕಿ.",
     "Mehendi function, 60 people, floor seating. Add lanterns and umbrellas.",
     {"event": "Mehendi", "guests": 60, "seating": "floor", "traditional": ["lanterns", "umbrellas"]}),
    ("English", "Engagement for 100 guests, with a royal stage on the east side and chairs in rows.", "",
     {"event": "Engagement", "guests": 100, "stage": {"type": "royal", "wall": "east"}, "seating": "rows"}),
    ("Kannada", "ಬಾಗಿಲಿನ ಹತ್ತಿರ ಮಾವಿನ ತೋರಣ, ರಂಗೋಲಿ ಮತ್ತು ಬಾಳೆ ಕಂಬ ಬೇಕು.",
     "Near the door we need a mango-leaf toran, rangoli and banana plants.",
     {"traditional": ["toran", "rangoli", "banana"]}),
    ("Mixed", "Entrance ಅಲ್ಲಿ red carpet ಹಾಕಿ, welcome board ಕೂಡ ಇರಲಿ.",
     "Put a red carpet at the entrance, and a welcome board too.",
     {"atEntrance": ["carpet", "sign"]}),
    ("Kannada", "ಫೋಟೋ ತೆಗೆಯೋಕೆ ಹೂವಿನ ಗೋಡೆ ಉತ್ತರ ದಿಕ್ಕಿನಲ್ಲಿ ಇರಲಿ.",
     "A flower wall for photos, on the north side.",
     {"photoWall": {"kind": "flowers", "wall": "north"}}),
    ("English", "It's a birthday for thirty children. A balloon arch at the door and a balloon heart behind the stage.", "",
     {"event": "Birthday", "guests": 30, "balloons": ["arch", "heart"]}),
    ("Mixed", "Colour theme maroon ಮತ್ತೆ ivory ಇರಲಿ, balloons ಬೇಡ.",
     "Maroon and ivory colour theme, no balloons.",
     {"theme": "Maroon & ivory", "balloons": []}),
    ("Kannada", "ಕೆಂಪು ಮತ್ತು ಚಿನ್ನದ ಬಣ್ಣದ ಅಲಂಕಾರ ಮಾಡಿ, ಸ್ಟೇಜ್ ಹಿಂದೆ ಚೆಂಡು ಹೂವಿನ ಪರದೆ ಇರಲಿ.",
     "Decorate in red and gold, with a marigold curtain behind the stage.",
     {"theme": "Red & gold", "florals": ["marigold"]}),
    ("Mixed", "Sangeet ಗೆ 120 ಜನ, peacock blue theme, fairy lights ಮತ್ತೆ uplighters ಹಾಕಿ.",
     "120 people for the sangeet, peacock blue theme, add fairy lights and uplighters.",
     {"event": "Sangeet", "guests": 120, "theme": "Peacock blue", "lights": ["fairy", "uplighters"]}),
    ("English", "For the reception, dinner on long tables for eighty guests.", "",
     {"event": "Reception", "guests": 80, "seating": "banquet"}),
    ("Kannada", "ಮಂಟಪದ ಹತ್ತಿರ ದೀಪಗಳು ಮತ್ತು ಕಲಶ ಇರಬೇಕು.",
     "There should be lamps and kalash pots near the mandap.",
     {"stage": {"type": "mandap"}, "traditional": ["lamps", "kalash"]}),
    ("Mixed", "Ceiling ಗೆ pandal drapes ಮಾಡಿ, ಪೂರ್ತಿ hall cover ಆಗಬೇಕು.",
     "Do pandal drapes on the ceiling, covering the whole hall.",
     {"traditional": ["pandal"]}),
    ("English", "The hall is 24 metres wide, 18 metres long and 5 metres high. The main door is on the south side.", "",
     {"hall": {"width": 24, "length": 18, "height": 5}, "entrance": "south"}),
    ("Kannada", "ಸ್ಟೇಜ್ ಬೇಡ. ನಿಂತುಕೊಂಡು ಮಾತಾಡೋಕೆ ಟೇಬಲ್ ಸಾಕು, ನಲವತ್ತು ಜನ.",
     "No stage. Standing tables for talking are enough, forty people.",
     {"guests": 40, "stage": {"type": "none"}, "seating": "standing"}),
    ("Mixed", "Corporate event, 250 chairs rows ಅಲ್ಲಿ, LED screen ಪಶ್ಚಿಮ side ಇರಲಿ.",
     "Corporate event, 250 chairs in rows, the LED screen on the west side.",
     {"event": "Corporate", "guests": 250, "seating": "rows", "stage": {"type": "led", "wall": "west"}}),
    ("English", "The welcome sign should say Anu weds Ravi.", "",
     {"atEntrance": ["sign"], "message": "Anu weds Ravi"}),
]

here = pathlib.Path(__file__).parent
answers = [{"id": i, "language": lang, "say": say, "brief": brief} for i, (lang, say, _, brief) in enumerate(ITEMS, 1)]
(here / "answers.json").write_text(json.dumps(answers, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

sheet = [
    "# Voice recording sheet (Kannada and English)",
    "",
    "Used to measure how well the voice agent understands managers. Please record it before any tuning.",
    "",
    "**How to record**",
    "",
    "- One audio file per number, named `01`, `02` and so on, followed by a short speaker code, e.g. `07-a.m4a`.",
    "- Use an ordinary phone, in a hall if possible, with the usual background noise.",
    "- Read in your own natural way. If you would say it differently, say it your way and write down what you said.",
    "- At least three different people, so that one voice does not decide the result.",
    "- A native Kannada speaker should check the Kannada lines below first. They were not written by one.",
    "",
    "**Also record 10 free instructions** (no script): walk into a hall and tell an imaginary decorator what you want,",
    "including \"this side\" and \"over there\" as you naturally would. These show how people really speak.",
    "",
    "| No. | Language | Say this | Meaning |",
    "|---|---|---|---|",
]
sheet += [f"| {i} | {lang} | {say} | {meaning or '-'} |" for i, (lang, say, meaning, _) in enumerate(ITEMS, 1)]
(here / "recording-sheet.md").write_text("\n".join(sheet) + "\n", encoding="utf-8")
print(len(answers), "sentences")
