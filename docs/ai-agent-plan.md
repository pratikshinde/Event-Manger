# Plan: voice, video and compass driven design agents

Written 2026-12-16. Phase 1 (directions, no AI) is built. The rest is still a plan. The first local models have
been tried (see below).

## Goal

The manager stands in the hall and says, in their own language, what they want and where ("mandap on this side,
facing east"). The platform builds that design, accurately and realistically, and the manager corrects it if needed.
This replaces the question-by-question planner.

No "AGI" model exists. What this needs is a multilingual speech model, a language model that can call tools, and
ordinary code for everything that must be exact.

## One rule that makes it accurate

**AI reads the manager's intent. Code does the geometry.** The language model never writes coordinates or program
code. It fills in a checked form (the *design brief*), and the layout engine places things from that.

```mermaid
flowchart LR
  A[Phone: video + voice + compass] --> B[Speech to text with timestamps]
  B --> C[Understanding agent: design brief]
  A --> D[Direction resolver, code]
  D --> C
  C --> E[Review: what I understood]
  E --> F[Design agent: catalogue and recipes]
  F --> G[Layout engine and checks, code]
  G --> H[3D design, preview, client video]
  E -- correction by voice --> C
```

## The design brief (example)

```json
{
  "event": "wedding",
  "guests": 200,
  "items": [
    {
      "what": "mandap",
      "where": { "wall": "west", "position": "centre" },
      "facing": "east",
      "colours": ["red", "gold"],
      "heard": "mantapa should be on the west side, facing east",
      "at_seconds": 14.2,
      "confidence": 0.82
    }
  ],
  "missing": ["seating style"]
}
```

`heard` lets the review screen show which sentence produced each item. `missing` and low `confidence` become short
questions with buttons. It never guesses hall size or guest count.

This is the shape Phase 2 will produce. Phase 1 reads a smaller version (`poc/viewer/src/planner/brief.ts`):

```json
{ "event": "wedding", "guests": 200, "stage": { "type": "mandap", "facing": "east" },
  "photoWall": { "kind": "flowers", "wall": "north" } }
```

(with `event` written as `Wedding` in the code). `heard`, `confidence` and `missing` come with the review screen.

## Parts to build

| Part | What it does | AI? |
|---|---|---|
| Site capture page (phone) | Records video and voice, logs compass heading with timestamps | No |
| Speech to text | Their language to text, with word times | Yes, local |
| Direction resolver | Turns "east", "left of the door", "this side" into a wall | No |
| Understanding agent | Text to design brief | Yes, local |
| Review screen | Plan view with compass, list of what was understood, confirm or correct | No |
| Design agent | Picks catalogue items, composes new ones from parts | Yes, local |
| Layout engine and checks | Exact placement, no overlaps, exits clear, fits under the ceiling | No (largely built) |
| Preview and video | Already built | No |

## Compass and directions

- Each hall stores where north is. The editor shows a compass and names the walls.
- Set north once: stand facing the stage wall, tap. The phone reading proposes it; the manager confirms. Phone compasses
  are disturbed by steel and wiring, so never trust a single reading. I found no reliable indoor accuracy figures.
- Built so far: north is set by hand with the compass in the editor. Reading the phone's compass comes with the capture
  page (Phase 4); it needs HTTPS, and iPhones need a tap to allow it.
- A compass tells which way the phone points, **not where the phone stands**. So "this wall" works from the start.
  "Right here on the floor" needs a tap on the floor plan, or later camera tracking.

## "Any type of design"

| Level | How | Covers |
|---|---|---|
| 1. Catalogue | About 50 parametric items (built) | Common decor, any size and colour |
| 2. Recipes | A new item described as data: pillars, arches, canopy, drapes, strands, flower clusters, platform, lamps, pots, seats. The agent writes the recipe; the manager saves it to their library | New combinations, such as an 8-pillar lotus-dome mandap with jasmine |
| 3. Imported models | A 3D model of a specific piece: made from a photo by an image-to-3D model, or by a 3D artist | One-off pieces that parts cannot express |

This is not literally anything: it is whatever can be composed from parts or brought in as a model.

## Local models

Languages chosen: **Kannada and English**, mixed in one sentence (2026-12-16).

This PC: RTX 5050 laptop, 8 GB video memory, Ollama 0.40, Python 3.11. The models are kept in `../ai/` on D:. Enough for a prototype if models run one after another. Not enough to serve many managers at once: for the SaaS,
"local" means a GPU server you run.

| Job | Model | Weights | Licence | What its page says |
|---|---|---|---|---|
| Speech, first round | openai/whisper-large-v3 | 3.09 GB | Apache 2.0 | Many languages; no Kannada figure |
| Speech, first round | vasista22/whisper-kannada-medium | 3.06 GB | Apache 2.0 | Kannada only; 7.65% word error on read FLEURS sentences |
| Speech, later | ARTPARK-IISc/SraVaani-1.0 | about 0.9 GB | MIT | 65 Indian languages; does not say English is one |
| Speech, later | ai4bharat/indic-conformer-600m-multilingual | not shown | MIT | 22 languages with Kannada; needs you to accept terms on Hugging Face |
| Understanding | qwen3.5:9b (Ollama) | 6.6 GB | Apache 2.0 (third-party listings; not on the Ollama page) | |
| Understanding, smaller | qwen3.5:4b (Ollama) | 3.3 GB | as above | |
| Photo to 3D (Phase 5) | TRELLIS.2 | | MIT | Officially needs 24 GB of video memory |

Figures read from the model pages on 2026-12-16. None of them reports accuracy for mixed Kannada and English, so only our
own recordings can decide.

### First try (2026-12-17)

Downloaded: both first-round speech models and `qwen3.5:9b`. Scripts are in `../ai/`.

**Speech.** Both load and run on the graphics card. `whisper-large-v3` wrote out three English sentences spoken by the
Windows computer voice with the words right (4.4 GB of video memory). **Kannada speech is not tested at all**: there
are no recordings. `whisper-kannada-medium` was only checked to run (1.6 GB).

**Understanding.** `qwen3.5:9b` on the 20 test sentences as typed text (5.6 GB of video memory, about 4 seconds each):

| | Sentences fully right | Expected facts found | Facts invented |
|---|---|---|---|
| English | 4 of 6 | 21 of 21 | 2 |
| Mixed | 5 of 7 | 20 of 21 | 1 |
| Kannada | 3 of 7 | 12 of 19 | 3 |
| All | 12 of 20 | 53 of 61 | 6 |

Read these as optimistic. The first run got 31 of 61; the answer format and instructions were then corrected twice
while looking at these same sentences. New sentences are needed for a fair figure. The Kannada also still needs a
native speaker's check. Kannada misses: "two hundred" read as 100, the words for mandap and flower swing not turned
into a stage type, and a direction dropped.

Speech and understanding do not fit in 8 GB together, so they must take turns.

**Video.** `../ai/test_video.py` runs both on the sound of a video. It was tried on a made-up 52 second video with a
computer voice: the items, directions and sizes came through, but "please do not use any balloons" was lost and a name
on the welcome sign was misheard. The picture is not looked at.

**First real recordings (2026-12-17, two videos of 51 and 38 seconds, Kannada with English words).**

- Writing the Kannada down failed with both speech models: garbled words and repeated phrases.
- Having `whisper-large-v3` **translate to English**, in pieces of up to 12 seconds cut at pauses, gave clear text.
  `test_video.py` now does this and builds the brief from the English.
- The briefs were still partial. Found: 20 guests, and in one video each the chairs, the stage on the east side and the
  door direction. Missed: the birthday party, and the other video's copy of those facts; one door direction was wrong.
- Catering and water were asked for in both. They are now decor items (tab "Catering") and brief fields, and both
  videos pick them up. One video puts them on the east, which is wrong; the other says north-west, which is right.

## How accuracy is measured

The first test set is in `voice-test/`: a sheet of 20 Kannada, English and mixed sentences to record, with the expected
answer for each. It needs recordings from at least three people and a check of the Kannada by a native speaker. 20
sentences are enough to compare models, not to prove the accuracy bar.

Collect at least 100 real spoken instructions from managers, noisy halls included, with the correct brief written by
hand. Score items, counts, colours and directions separately. Proposed bar before dropping the question planner: 95%
correct on items and directions, plus the review screen for the rest. No accuracy can be promised before this test.

## Order of work

| Phase | Build | Done when |
|---|---|---|
| 0 | Gather recordings and hall measurements from real managers; fix the first languages | 20+ recordings in hand |
| 1 (built) | North, compass, wall names, placement by direction (no AI) | A hand-written brief builds the right layout in every direction |
| 2 | Voice to brief to design with local models, plus the review screen | The accuracy bar is met on the test set |
| 3 | Recipes, so new designs can be composed and saved | A manager's new design is built without new program code |
| 4 | Phone capture page: video, voice and compass together | "This side" resolves correctly in a real hall |
| 5 | Photo to 3D model library on a larger GPU | One real decorator's piece looks right |

Phases 2 onwards need a small server (speech and language models cannot run in the browser), which fits the backend
already in `saas-plan.md`.

## Decisions needed

1. Do managers use Android, iPhone, or both?
2. Must everything stay on your own hardware, or may a cloud model be the fallback when the local one is unsure?
