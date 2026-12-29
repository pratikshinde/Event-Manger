# Venue 3D design platform: proof of concept

A CAD-style tool where an event manager takes a venue, lays out the whole event from the front gate to the stage,
and shows the customer what it will look like: from above, from every side, walking in through the entrance,
or sitting in a guest's chair. Everything is built with free, open-source tools.

The manager can also film the room and say what they want, in Kannada, Hindi or English. The system fills in the
requirements, estimates the room and builds a first design to correct. See "From a narrated video to a design".

This folder is a standalone project (its own git repository) that happens to sit inside the FCT repo's folder.

| Folder | What is in it |
|---|---|
| `poc/viewer` | The app: editor, planner, preview, price list |
| `server` | Accounts and saved projects |
| `pipeline` | Video to 3D room, and video to event file (see `pipeline/README.md`) |
| `ai` | Speech to text and text to requirements, on this PC (see `ai/README.md`) |
| `docs` | Plans, requirements and test sentences |

## Run it

```powershell
cd 3d-event-platform/poc/viewer
npm install
npm run dev        # http://localhost:5173
npm test           # decor, halls, layouts and saved designs
npm run typecheck
npm run build
```

GitHub runs the tests and the build on every push to `main` and on pull requests (`.github/workflows/ci.yml`).

## From a narrated video to a design

Film the room on a phone and say what you want while filming: the event, number of guests, which side the stage, food
and water go, decorations, and the welcome board. Say directions as north, south, east and west. Kannada, Hindi and
English can be mixed in one sentence.

**In the app:** start the server on this PC (below), then **New design → Upload video**. It shows the upload and
processing progress and opens the review screen when done. **Options** turns a sideways video and names the phone.
One video at a time, 2 GB at most; the uploaded copy is deleted after processing. If the server can be reached by
other computers, only signed-in users can upload. `VIDEO=0` switches uploads off.

**Video without voice:** type what you want in the box above **Upload video**. The typed words are then used and the
sound is not.

**Directions:** north is the way the camera faces when the recording starts: east is to its right, west to its left,
south behind. This holds for spoken and typed requests.

The same can be run by hand:

```powershell
cd 3d-event-platform/pipeline
.\video_to_event.ps1 C:\videos\hall.mp4 -Name hall1
```

| Option | What it does |
|---|---|
| `-Rotate left` / `right` / `half` | Turns a video that was filmed sideways or upside down |
| `-Start 2` | Skips the first seconds of the video for the 3D conversion |
| `-Language kn` / `hi` / `en` | Sets the language if it is detected wrongly |
| `-Phone myphone` | Learns that phone's lens once and reuses it, saving about a minute. Use another name for another phone or zoom setting |
| `-TextFile words.txt` | For a video without voice: takes the requirements from a UTF-8 text file |
| `-Photo3D` | Also builds the photo-like 3D room, after the event file is ready (about 15 minutes more) |
| `-Scan <name>` | Reuses a room already converted instead of converting again |
| `-NoScan` | Only listens; no 3D conversion |

The result is `pipeline/data/out/hall1.event.json`, which the **Upload video** button also accepts. A review screen shows
what was heard ("heard" marks what came from the speech). Correct it, check the room size, then **Build the design**. The
design uses the ready-made decor, can be edited like any other, and its preview ends with **As you filmed it**.

It runs on this PC and needs the setup in `ai/README.md` and, for the room, the WSL setup in `pipeline/README.md`.
By default only the room's size and the filmed path are measured, which is all the design uses: a 38-second video was
ready in 2.6 minutes on the RTX 5050 laptop, and in 1.6 minutes once the phone's lens was known (`-Phone`). A full photo-like 3D room takes about 10 to 18 minutes
(`pipeline/make_3d.ps1`, options at the top of the file).

**What to expect:**
- Check the review screen. Speech is sometimes missed or added, mostly in Kannada. On the 28 typed test sentences in
  `docs/voice-test/answers.json`, 19 came out fully right (Hindi 4 of 4, mixed 8 of 11, English 4 of 6, Kannada 3 of 7).
- Hindi speech has only been tried with a computer voice, not yet with a real person.
- The room size is an estimate, and the quick measure can differ from the full 3D one by about a quarter: type the real
  size on the review screen if you know it. The app uses a height of at least 3 m.
- The 3D conversion is an approximation, best where the camera looked. The design is built in the estimated room size;
  it does not copy the real walls or furniture.

## Accounts and saved projects (server)

Version 2 adds a small server, in `server/`: company accounts, sign-in and saved projects. It needs Node 24 and no
packages; the database is one SQLite file, `server/data/venue3d.db`. **Back that file up**: it holds all the accounts
and designs, and it is not in git.

To try it while developing, start it in a second window, then use **Projects** in the app:

```powershell
cd 3d-event-platform/server
npm start          # API on http://127.0.0.1:8787
npm test
```

To run it as one web address, build the app first (`npm run build` in `poc/viewer`); the server then serves the app and
the API together on port 8787. To open it to other computers it must be behind https. Set `HOST`, `SIGNUP_CODE` (the
invite code a new company needs) and `SECURE_COOKIE=1`: the settings are listed at the top of `server/src/main.mjs`.

Passwords can be changed under **Projects**; there is no reset for a forgotten one. The server copies the database daily
to `server/data/backups` (set `BACKUP_DIR` to another drive), and limits each company to 500 projects and 100 MB.

**Logs** are in `server/data/logs`, one file a day for 30 days, one line of JSON each: requests, sign-ins and refused
ones, password changes, deletions, server errors and errors from users' browsers. They hold ids and network addresses,
not emails, passwords or designs. `/api/health` answers when the server and database are well. There are no alerts yet.

Each company sees only its own projects. A save that would overwrite a newer one is refused. Room scans are not saved
with a project yet. `docs/saas-plan.md` proposes NestJS, Postgres and a bought sign-in
service; this simpler server needs no paid account and is meant for the pilot.

## Price list and quote

Prices are in rupees. **More → Price list** holds one rate for each kind of item (per piece, metre, square metre or
chair), the GST percentage, and the business name, phone and terms printed on quotes. Signed in, it is saved for the
company; signed out, in that browser only. The starting rates are made-up samples: replace them before quoting.

Click the total in the top bar, then **Make quote**, then **Save as PDF** (the browser's print window). The quote lists
each kind of item with quantity, rate and amount, then GST and the total. Transport and labour are not included.

## What the manager can do

1. **Pick the venue.** Build the real hall from its measurements (see "Hall from measurements"). Until then a demo
   building (30 x 20 m) stands in, with a forecourt, path, compound wall and gate. A real scan replaces either one
   while it is loaded (see "Using a real scan").
2. **Design by category.** "+ Add items" opens a panel with one tab per category, and each tab shows only that
   category's variants:

   | Tab | Variants |
   |---|---|
   | Indian | Marigold toran gate, Rangoli, Brass lamps, Kalash pots, Urli, Banana plants, Decorated umbrellas, Hanging lanterns, Patterned carpet, Pandal ceiling drapes |
   | Stages | Platform stage, Round stage, Runway / ramp, Mandap, LED screen stage, Sweetheart stage, Royal jharokha stage, Flower swing (jhoola) |
   | Balloons | Arch, Garland, Column, Bunch, Wall, Heart / ring |
   | Seating | Round table, Chair rows, Banquet table, Lounge set, Cocktail table, Floor seating (baithak) |
   | Florals | Floral arch, Floral wall, Flower stand, Marigold curtain |
   | Lights & Drapes | Fairy lights, Drape curtain, Uplighters |
   | Entrance & Outdoor | Red carpet, Welcome sign (your own text), Entrance gate, Lamp posts, Planter row |

   Each card says how it is placed: click once (point), drag a line, or drag a rectangle. Drag a card into the scene,
   or click it and then click or drag where it should go. Every item has its own style panel (size, colours, density,
   seat count, text) and adds to the estimate.
3. **See from a spot.** The main button under the scene. Press it, then click anywhere: a chair, the floor, the
   forecourt, the stage. You are standing there at eye level, facing the nearest stage (or facing out over the audience
   if you click on the stage itself). Chairs seat you at 1.2 m. Drag to look around, scroll to zoom. A blue ring shows
   where a click will put you. While walking, clicking the floor moves you there (never through a wall).
4. **Walk in from the entrance.** Starts outside at the entrance, looking at the door. W A S D or the arrow keys move
   you (Shift runs). Walls, the portico columns and the edge of the world stop you.
5. **Views** (a drop-down): Front, Back, Left, Right, From above (plan view, with a Hall / Outside too choice),
   Entrance and "See through walls".
6. **Preview** (top bar). The editing tools disappear and the camera shows the arrangement on its own, with captions:
   the whole hall, the floor plan with measurements, arrival, walking in, the stage, a guest's view, the view from the
   stage and the photo spot (only the views the design has something for; a design made from a video also gets
   the path as it was filmed). Play, pause, step or jump to a view; arrow
   keys and space work too; Esc leaves. A card lists the chairs, stage, decor and estimate, and the price or the whole
   card can be hidden.
7. **Undo, autosave, save and open** a design as JSON (items, saved views and entrance are all kept).

The screen starts with only the hall: the catalogue ("+ Add items") and the hall set-up ("Hall") open on demand, the
right panel appears when an item is selected (or when the price is clicked), and Save, Open, Clear and settings are
under "More". Add `?stats` to the address to see frame rate and draw calls.

## Directions and compass

- The compass at the top right turns with the view. Click it to say which way the hall faces: "stand at the main door,
  looking into the hall, which way are you facing?". The Plan view then names every wall (North wall, East wall...).
- The stage can be put on any side. On a side wall, the seating turns to face it, a walkway is
  left from the main door to the aisle, entrance decor stays at the door, and the preview views follow the stage.
- The main door's own wall is refused, and a hall with a built-in stage keeps it where it is.
- For a new hall from the planner, the door is put opposite the stage.
- A design brief (`src/planner/brief.ts`) takes the same request as data, e.g. mandap facing east, photo wall on the
  north side. The speech step produces the same brief from a video (see `docs/ai-agent-plan.md`).

## Event decor planner

**Ready themes** (top of the planner) dress the open hall in one click: mandap wedding, royal reception, engagement,
haldi, mehendi, sangeet, birthday and corporate. Each is laid out afresh for the hall's size, plans for up to 100 guests
and can be edited or undone. A loaded scan of the hall stays in view.

"New design" (top bar) has two ways to make a design: **Upload video** (below), or a ready theme. There are no
questions to answer. The manager edits the result like any other design.

- The layout is rule-based, not a language model: free, no API key, the same requirements give the same layout.
- Says when something does not fit, and keeps chairs out of walls, pillars and the stage.
- Generating replaces the current design (Undo restores the items; a hall changed by the planner is not undone).
- Code: `src/planner/generate.ts` (the layout rules), `Planner.tsx` (the window) and `videoJob.ts` (the upload).

## Hall from measurements

"Hall" (top bar), "Your hall": **Enter measurements** (size, doors, windows, pillars, fixed stage), **Load venue file**, or
**Sample hall**. The format is `docs/sample-venue-pack/venue.json`; `docs/sample-venue-pack/capture-guide.html` shows
what to measure and photograph.

- 3D: walls with door and window openings, pillars, the fixed stage, floor, and a ceiling in the preview views.
- **Plan** view is a to-scale drawing: hall width and length, named doors and windows, pillar positions, stage size.
  Selecting an item shows its distance from the left wall and from the entrance wall.
- Walking goes through doors only and stops at walls and pillars. Items and views on the fixed stage sit on top of it.
- The price panel counts the chairs in the design. The hall is saved with the design.
- Editing the measurements rebuilds the hall: placed items stay where they were, saved views and entrance are reset.
- Not yet: wall and floor photo textures, L-shaped or other non-rectangular halls, balconies, ramps and steps.

## Using a real scan

The scan must already be a Gaussian splat file (`.ply`, `.spz`, `.splat` or `.ksplat`). The Hall panel walks the
manager through it:

1. **Load scan** (or **Try sample**).
2. **Turn it upright.** Scans often come out sideways or upside-down: flip, turn 90 degrees, fine turn.
3. **Set the real size.** A video has no scale. Click two points a known distance apart (a door, a wall), type the
   real distance, and the scan is scaled to match.
4. **Set the floor.** Click the floor, or use "Lowest point = floor".
5. **Mark the entrance**, so Walk and Tour start where guests arrive.

"Try sample" loads a synthetic 12 x 8 x 3 hall generated by `pipeline/make-sample-splat.mjs` (47,102 splats). It is
only a test file, not a real scan. It is built at half size on purpose, so the calibration step has something to fix.

The scan file stays in memory only. After a page reload you load it again; the design, views and entrance are kept.
The scan renderer (Spark, 2.7 MB) is loaded only when a scan is opened, so the editor itself starts from a 1.3 MB bundle.

Getting from a drone video to a splat file is a separate job: see `pipeline/README.md`.

## Video for a client

Press **▶ Preview**, then **⬇ Save video**. The preview plays once and is saved as a 1920 x 1080 file (MP4 in Chrome and
Edge) with a title card, captions and a list of what is included. Prices are left out. It takes about a minute; keep the
window in front while it records.

## How the decor looks

Everything is generated in code, so there are no model or photo files to download or license.

- Flowers (`src/decor/flowers.tsx`): petal-built roses, carnations, daisies, marigolds, leaves and baby's breath. Heads
  under 8.5 cm use a lighter copy.
- Balloons (`src/decor/balloons.tsx`): glossy latex shape with a knot; arches and garlands get small accent balloons
  that are not counted in the price.
- Cloth (`src/decor/fabric.tsx`): pleated curtains and swags on the mandap and platform stage.
- Furniture (`src/decor/furniture.tsx`): Chiavari chairs, draped tables, plates, glasses and flower centrepieces.

These are stylised 3D shapes, not photographs of the decorator's own stock.

## Checked in the in-app browser

Passed:
- All 29 decor types place without errors; each tab lists only its own category.
- "See from a spot": the blue ring follows the pointer over the floor; clicking a floor spot in the hall put the camera
  at that spot at 1.7 m, facing the mandap. While walking, clicking the floor moved the camera there and kept the way it
  faced; trying to jump through the front, back or side wall was refused.
- Earlier checks: the Left view flies to the
  right pose (and a fly-to behind the hall works); a chair click seats the camera at 1.2 m facing the mandap; W moves the
  camera; the door gap, walls, portico column and world edge give the expected walk/blocked results.
- Walk start at the entrance, the door, and the inside of the hall render as expected, with the decor in place.
- Preview, with a 200-guest wedding and a 5 x 4 m birthday: all eight views, automatic advance, jumping, Esc, the
  floor plan clear of the card and controls, and an empty demo building (four views). "+ Add items", "Hall", the price
  list and "More" open and close.
- Sample scan: loads and renders (47,102 splats); the two-point tool measured the 1.3 m door as 1.28 m; entering 2.6 m
  set the scale to 2.034; decor placed in the scanned hall renders correctly, and seat view and plan view work there.
- `npm run typecheck` and `npm run build` pass.
- Directions: with the stage on the default wall, 400 layouts are identical to before. 750 side-stage layouts (5 hall
  sizes, 3 sides, 5 stages, 5 seating styles, 2 guest counts) kept seating inside the hall, facing the stage and clear of
  the walkway. Mandap on a side wall checked by eye in the plan view and preview. Not checked: halls with windows and
  pillars at an angle to the stage, other stage types on a side wall by eye, and a real phone compass (not built).
- Indian designs: wedding, reception, haldi and mehendi generated and looked at in the browser. 630 layouts (7 hall
  sizes, 6 stages, 5 seating styles, 3 guest counts) built without errors and with floor seating inside the hall. A
  180-guest wedding with every Indian item (62 items) held 60 fps on the RTX 5050 laptop. Not checked: the Indian items
  dragged in by hand, haldi or mehendi in a small room, and the sangeet, engagement and pandal-in-a-low-hall cases by eye.
- Video: a 200-guest wedding was recorded in the in-app browser (55 s, 1920 x 1080 MP4, 62 MB) and played back. The
  button's own download step and Cancel have not been tried.
- Planner: 1,120 generated layouts (8 hall sizes, 4 seating styles, 7 stage choices, 5 guest counts) with no seat
  outside the hall, inside a pillar or overlapping another, and seat counts matching. A wedding for 200 was generated by
  clicking through the questions. This check covers chairs, not whether balloons or flowers touch each other.
- Hall from measurements, with the sample hall: 3D and Plan views; loading the venue file; a saved design reopens with
  its hall; typing a smaller hall into the form, including the error for a door that does not fit; placing an item on
  the fixed stage by clicking it; seat view; walking in through the main door, also when started from Plan view;
  pillars and walls block; 96 chairs counted; a sample scan loaded and removed returns to the hall.

Not tested yet:
- The Front, Back, Right, From above and Entrance items in "Views" one by one; "See from a spot" from the plan view and
  on a scan; clicking a stage or table with it.
- Preview on a scan or on a phone-sized screen; hiding the price; editing the Welcome sign text; snap and the
  person-for-scale setting under "More".
- Flip, turn, floor and Mark-the-entrance tools; Redo, Duplicate, Delete, Rotate gizmo; Save and Open buttons with views.
- A **real** scan, and how real pillars hide decor behind them (Spark draws splats after solid objects, so this should
  work, but it needs a real scan to confirm).
- Phones, tablets (touch controls do not exist yet) and computers without a dedicated graphics card. On the RTX 5050
  laptop a 200-guest wedding with round tables (47 items, up to 1.9 million triangles, 630 draw calls) ran at 39 to 54
  fps in the in-app browser.

## How the code maps to the architecture

| Idea | Where |
|---|---|
| The arrangement is data, not geometry | `src/scene/schema.ts`: items, saved views, entrance |
| Decor types are plug-ins with a category | `src/decor/registry.ts` defines the contract; each type lives in `src/decor/types/` |
| Every change is recorded, so undo, redo and (later) server sync and an AI assistant share one path | `src/scene/store.ts` |
| Venue: building, ground, sky, trees | `src/editor/Venue.tsx` |
| Hall from measurements: data and checks, 3D and plan drawing, form | `src/venue/hall.ts`, `src/editor/CustomHall.tsx`, `HallForm.tsx` |
| View modes, cameras, walking | `src/editor/Viewport.tsx`, `CameraRigs.tsx`, `ViewBar.tsx` |
| Preview: which views, captions, summary | `src/present/` |
| Scan loading and calibration | `src/scan/` (Spark renderer is lazy-loaded) |
| Pricing computed from the scene | each type's `quote()` |

### Add a new kind of decor

1. Copy a file in `src/decor/types/` (for example `balloonsMore.tsx`).
2. Set the `id`, `name`, `category`, `blurb`, `params` (these become the sliders and colour pickers), the drawing, and `quote()`.
   Tag chair meshes with `userData={{ seat: true }}` so guests can sit in them.
3. Add one `import` line in `src/decor/index.ts`.

It then appears under its category tab, can be placed and styled, and is included in the estimate.

## Not built yet

For the full list of gaps and the plan to turn this into a SaaS product, see `docs/saas-plan.md`.

- Video to design as an online service: uploads are processed one at a time by the PC that runs the server (Windows,
  with a graphics card). There is no job queue or cloud processing.
- Copying the real room's walls, doors and furniture from a video automatically. The room scan is not yet used as the
  venue of the design built from the video.
- Hosting: the server has not been deployed to a public address. No password reset, alerts or billing.
- Room scans are not saved with a project; after a reload the scan is loaded again.
- Hiding decor behind real pillars: relies on splat draw order, not yet tried on a real scan.
- Light matching: decor is lit by its own lights; a scan has its light baked in, so they can look slightly different.
- Walking with a scan only stops you at the scan's outer edge, not at its walls (a proxy mesh would fix this).
- Uploading your own 3D models as decor, touch controls for phones and tablets, sharing links.
- `architecture.md` and `implementation.md` belong in this folder, not the repo root (the root `implementation.md` is the
  FCT firmware project's).

## Notes and risks

- **GPU:** the RTX 5050 laptop GPU (8 GB) runs the pipeline and the speech models, one after the other. A large hall has
  not been tried.
- **Disk:** one video conversion writes 1 to 4 GB under `pipeline/data` and the WSL disk.
- **Python 3.14 and Windows:** too new for Nerfstudio. Run the pipeline in a container, not on the host.
- **Licences:** use Nerfstudio or gsplat (Apache 2.0), not the original Inria Gaussian Splatting code (non-commercial).
  OpenMVS and WebODM are AGPL.
- **Area drawing is axis-aligned** to the hall's walls. Use plan view for exact placement; rotate the item afterwards if needed.
- **Dev handles:** in `npm run dev` only, `window.__editor`, `window.__decor` and `window.__three` expose the store, the
  decor list and the renderer for debugging. They are not in the production build.
- The preview launcher config is at `../.claude/launch.json` (repo root). Delete it if you move this folder.
