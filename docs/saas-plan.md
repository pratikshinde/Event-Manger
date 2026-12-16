# Venue 3D: from proof of concept to SaaS product

Gap analysis and plan. Draft for decision, 2026-12-16.

Everything marked "estimate" or "hypothesis" is my reasoning, not something measured or confirmed with a customer.
Prices of other companies are what their public pages said when I looked; check them again before relying on them.

---

## 1. The short version

- **What exists:** a working browser editor (29 decor types, entrance-to-stage venue, "See from a spot", walk-through,
  tour, scan loader with calibration). It runs on one machine, saves to the browser only, and has no server, no users,
  no payments.
- **The biggest unknown is not software.** It is whether a scan of a real banquet hall, made from a drone video, looks
  good enough in the viewer, and whether decor placed in it looks believable. The scan pipeline has never produced a real
  scan. Everything the product promises rests on this, so it comes first.
- **The biggest product gap is realism.** The decor is stylised, drawn from code. Your client asked for "fully
  realistic". That needs real 3D models, real materials, lighting that matches the scan, and decor that hides behind
  real pillars. None of this exists yet.
- **The biggest platform gap is everything server-side:** accounts and organisations, a venue library, saved designs,
  share links, scan upload and processing, billing. About 80% of a SaaS is this, and none of it is built.
- **A sensible order:** (0) prove one real scan end to end and test on phones, (1) build the minimum that lets your
  paying client send real proposals, (2) automate scanning and open it to self-sign-up customers, (3) grow.
  Roughly 4 to 6 months for phases 0 to 2 with one or two full-time developers (estimate).
- **Decisions only you can make** are in section 9. The most important: who captures the venue scans, who owns the code
  and the right to resell it, and which market and currency you sell in.

---

## 2. Where we are today (honest status)

| Area | State |
|---|---|
| Editor and viewer (browser) | Built and checked by hand in the in-app browser: 29 decor types in 6 category tabs, placeholder hall with exterior and entrance, "See from a spot" (click any floor spot or chair), walk-through with collision, guided tour, plan view, estimate, JSON save and open. |
| Simplified controls | After your feedback the bottom bar is now one main button ("See from a spot"), "Walk in from the entrance", and a "More views" drop-down. Snap and scale-figure moved into "Options". The tour list is folded away. Checked in the browser. |
| Scan loading | Spark loads a Gaussian splat; two-point scale, floor and entrance tools work. **Only tested with a synthetic sample hall that I generated, never a real scan.** |
| Video to splat pipeline | Toolchain installed and the GPU check passes (updated 2026-12-16): WSL2 distro `venue3d` on D: with COLMAP 4.2.1, PyTorch 2.7.1 (CUDA 12.8), Nerfstudio and gsplat, all running on the RTX 5050. It has run end to end on a small phone video (about 10 to 13 minutes a run): the covered area renders close to the real frames, and the pipeline now writes an upright, sized, cleaned `.venue.splat` to design on. A run that placed 215 of 224 frames was blurry indoors, so footage quality is the limit. Quality, speed and memory on a real hall are still unknown. The Docker version is parked (Docker's disk is on C:, which is too small). |
| Backend, database, accounts, billing, storage | **Do not exist.** |
| Automated tests, CI, monitoring | **Do not exist.** All checking so far was by hand. |
| Real-device performance | **Not measured.** The in-app browser uses a software GPU. A 17-item layout ran too slowly there to judge. Phones are untested. |

---

## 3. What the SaaS product is

### Who uses it

| Role | What they do | Login? |
|---|---|---|
| Account owner (the event company) | Sets up the company, pays, invites staff, sets prices and branding | Yes |
| Designer (event manager) | Picks a venue, designs the event, sends the proposal | Yes |
| Customer (the couple, the company hiring) | Opens a link, looks around from any seat, comments, approves | **No** (link only) |
| Platform operator (you) | Processes scans, adds decor, supports customers, sees costs | Yes (admin area) |

### The core loop

Scan a venue once, then design in it many times, then send the customer a link. Each of those words matters:

1. **A venue is a shared, reusable asset.** One scan serves hundreds of events. Treat scanning as a one-off set-up
   cost per venue, not something every designer does each time. This changes pricing and who does the capture.
2. **A design belongs to a venue and a customer.** Several options per event (A, B, C) with versions.
3. **The share link is the sales tool.** It has to open in seconds on a phone, with no install and no account.

### What exists in the market (my reading of public pages; verify)

- **Cvent Event Diagramming (formerly Social Tables):** mainly 2D to-scale floor plans with a 3D preview. Its pricing
  page showed a free tier (one user, 3 events, 2 diagrams per event) and a paid Standard tier at about $49 a month.
- **Prismm (formerly AllSeated):** 3D and walkthrough. Pricing is by quote.
- **Others:** EventDiagram (2D and 3D, month-to-month), OnePlan (outdoor sites and festivals).

Where we would be different: the venue is the **real venue, scanned**, not a generic room or a hand-modelled one, and the
customer can look from any seat. That is a real differentiator **only if scan quality and realism are good**, which is
why Phase 0 exists. If scans look bad, this becomes just another floor-plan tool.

### Price hypotheses (to test with customers, not decided)

| Plan | Idea | Notes |
|---|---|---|
| Starter | About $49 a month, 1 designer, a few venues from a shared library | Matches the visible competitor entry price |
| Pro | About $149 a month, 5 designers, own venues, branded share links, proposals as PDF | |
| Agency | About $399 and up, many users, white-label, price lists, API | |
| Scan a new venue | $300 to $800 per venue **as a service** (drone pilot plus processing), or a per-scan processing fee if the customer captures | Real cost is the capture visit, not the GPU |

---

## 4. Gap analysis

Severity: **B** = blocker, cannot sell without it. **N** = needed within the first few paying customers.
**L** = later, a growth feature.

### A. Venue capture and the scan pipeline

| Gap | Why it matters | Sev |
|---|---|---|
| No real scan has ever been made or viewed | The central promise is untested | **B** |
| Training and export work on a small phone video, but no real hall has been scanned (speed, 8 GB memory limit and quality at that size unknown); COLMAP split the test video into fragments and placed under half the frames | No usable venue scan, no product | **B** |
| No capture guide: drone settings, flight path, lighting, "what not to film" | Most bad scans come from bad footage. Plain white banquet halls (little texture), mirrors, glass, moving people and low light are known hard cases | **B** |
| No automatic quality check on upload (too blurry, too little overlap, camera positions not found) | Customers need a clear "re-shoot this part" message, not a failed job a day later | **N** |
| Manual calibration (turn upright, measure a door, set floor) | Fine for a pilot. At scale it must be automatic: find the floor, guess the scale, and still let a human correct it | **N** |
| No simplified "proxy" mesh of floor, walls and pillars | Needed so decor hides behind real pillars, cast shadows land on the floor, and walking stops at walls | **N** |
| No compression or streaming for the web | A raw splat can be hundreds of MB. Needs compression (SPZ) and level-of-detail streaming (Spark 2.0 has LoD and streaming aimed at phones; not yet tried here) | **B** |
| No job system: queue, progress, retries, cancel, time and cost limits per customer | A scan job runs for tens of minutes and fails in many ways | **N** |
| Alternatives not evaluated: managed scan APIs (Niantic Scaniverse, Luma), phone LiDAR scans, 360 camera capture | A managed service could get the first venues done faster, at a per-scan cost and with licence terms to read (see sources) | **N** |
| Only one scan per design. Real venues have several areas (lobby, hall, garden) | Designers expect to move between areas | **N** |

### B. Realism (the "fully realistic" requirement)

| Gap | Why it matters | Sev |
|---|---|---|
| Decor is stylised and generated from code | Looks like a clean 3D mock-up, not a photo. This is the main visible gap against the brief | **B** |
| No asset pipeline for real 3D models (glTF, PBR materials, compressed textures) and no asset library | Realistic stages, flowers, chairs, drapes need modelled assets, either bought, commissioned or scanned | **B** |
| Decor and scan lighting do not match | A splat has its light baked in. Decor is lit separately, so it can look pasted on. Needs exposure and colour matching, contact shadows on a floor proxy, and lighting moods | **N** |
| No occlusion by real objects (pillars, beams) | Decor shows through real pillars until a proxy or depth test fixes it. Spark draws splats after solid objects, so it may work on its own; untested | **N** |
| No lighting scenes (day, evening, uplighting colours, dimmed) | Event decor is sold on mood | **N** |
| No post-processing (soft shadows, ambient occlusion, bloom, tone mapping) | Cheap, large gain in realism | **N** |
| No people or scale cues beyond one figure | Crowds and staff make a space believable | **L** |
| No way for tenants to add their own models, logos or photos (for example a logo on an LED screen) | Every designer will ask on day one | **N** |

### C. The editor

| Gap | Why it matters | Sev |
|---|---|---|
| Single selection only; no copy-paste, group, align, distribute, lock, hide, layers | Basic expectations for a layout tool | **N** |
| Area drawing is axis-aligned only; no free rotation of areas; no scale handles | Real rooms are not square to the axes | **N** |
| No snapping to walls, no distance labels, no measuring tool | Layout work is about distances and clearances | **N** |
| No rules: aisle width, exits, capacity per area, table spacing | Venues and fire officers care; a warning system is a strong feature | **L** |
| No seating plans: table numbers, guest list, assign guests to seats | Central to weddings and dinners; competitors have it | **N** |
| No layout generators (theatre, banquet, cabaret, classroom) | Saves the designer minutes on every event | **N** |
| No templates or decor packages ("Royal wedding set") | Speeds first use, and is how designers will want to reuse work | **N** |
| No options and versions per event (A, B, C), no compare view | Customers always ask "what about the other colour" | **N** |
| Undo exists; no change history by user, no restore of an old version | Needed once more than one person edits | **N** |
| Decor types are code, so adding one needs a developer and a deploy | The SaaS needs decor added as data (see section 5) | **B** |
| Touch controls missing | Designers and customers will use tablets and phones | **B** |
| Keyboard and screen-reader support not done | Accessibility; some customers require it | **L** |

### D. Viewer and sharing

| Gap | Why it matters | Sev |
|---|---|---|
| No share link, no public viewer page | The viewer is how the product earns money | **B** |
| Viewer is the full editor bundle | A customer link must be small and quick. Needs a separate lightweight read-only viewer | **B** |
| No link controls: expiry, password, revoke, view-only vs may-comment | Venues and customers treat designs as private | **N** |
| No comments pinned in 3D, no "approve this design" step | Replaces long email threads; a selling point | **N** |
| No export: screenshots, 360 panoramas, a fly-through video, a PDF proposal | Many customers want a file to forward on WhatsApp or email | **N** |
| No view analytics ("customer opened it 3 times, looked at the stage") | Event companies love knowing who is interested | **L** |
| No VR or AR | Impressive in a pitch; not needed to launch | **L** |
| No embed for the event company's own website | White-label feature | **L** |

### E. Quotes and proposals

| Gap | Why it matters | Sev |
|---|---|---|
| Prices are demo numbers inside the code | Each company needs its own price list, tax, margins, discounts | **B** |
| No proposal document (design picture, itemised cost, terms) | The thing the customer actually signs | **N** |
| No inventory or availability ("we own 40 round tables, 25 are booked that day") | Strong feature but a big build | **L** |
| No link to the company's CRM, accounting or payment tools | Integrations come after core use works | **L** |

### F. Accounts, organisations and billing

| Gap | Why it matters | Sev |
|---|---|---|
| No sign-up, sign-in, organisations, invitations, roles | Foundation of every SaaS | **B** |
| No billing: plans, trials, invoices, tax, failed-payment handling | Cannot take money without it. A manual invoice is fine for the first customer | **N** |
| No usage limits or metering (scans, storage, share-link views) | Stops one customer running up GPU cost | **N** |
| No admin back office | You need to see jobs, retry failures, add assets, support customers | **N** |
| No single sign-on, audit log | Larger customers ask for it | **L** |

### G. Backend and infrastructure

| Gap | Why it matters | Sev |
|---|---|---|
| No API or database | Nothing is saved off the machine | **B** |
| No file storage and no upload path for multi-gigabyte drone videos | Needs resumable uploads straight to storage, not through our server | **B** |
| No GPU compute plan beyond one laptop | A laptop GPU cannot serve customers | **B** |
| No environments (development, staging, production), no deploy pipeline | Needed before the first customer | **B** |
| Scene format has a version number but no migration system | Old designs must keep opening after the format changes | **N** |
| No error tracking, logs, metrics, alerts, backups | You will not know when it breaks | **N** |
| No email (invites, share links, job finished) | Needed from the first week | **N** |

### H. Performance and devices

| Gap | Why it matters | Sev |
|---|---|---|
| No test on a real GPU or any phone | The in-app test used a software GPU and was too slow to judge | **B** |
| A 17-item layout is about 420 draw calls and 300,000 triangles | Fine on a laptop GPU probably, risky on phones. Needs batching, simpler models at distance and a quality setting | **N** |
| Scan size and memory on phones (iOS Safari limits) | The usual reason a splat viewer works on a laptop and fails on an iPhone | **B** |
| Decor models need compressed textures and meshes (KTX2, Draco) once real assets arrive | Otherwise downloads are huge | **N** |
| Poor-connection use (venue site visits) | Designers present on site | **L** |

### I. Security, privacy and legal

| Gap | Why it matters | Sev |
|---|---|---|
| **Who owns the code, and may you sell it to others?** The work started as a project for one paying client | A SaaS for many customers needs this agreed in writing first. It may be a licence, a revenue share, exclusivity or white-label | **B** |
| Tenant isolation: one company must never see another's venues or designs | The most damaging bug a SaaS can have. Plan for database row-level security and per-company storage paths | **B** |
| Permission to scan and show a venue | The venue owner should agree to being scanned and shown. Put it in terms of service | **N** |
| Drone footage can contain people and number plates | Privacy law (DPDP in India, GDPR in the EU). Need retention rules, deletion on request, blur or crop | **N** |
| Drone flying rules of the country, indoor and outdoor | Whoever flies must be allowed to | **N** |
| Licences of everything used | Current plan is clean: Nerfstudio and gsplat Apache 2.0, COLMAP BSD, Spark and three.js MIT. **Do not use the original Inria Gaussian Splatting code (non-commercial)**. Commercial rights of any bought 3D assets and of managed scan APIs must be checked | **N** |
| Terms of service, privacy policy, data processing agreement | Needed to take customers | **N** |
| Uploaded 3D models can be malicious or infringing | Validate, size-limit, scan, and a takedown process | **N** |
| Payment data | Never store card data; use a payment provider's hosted checkout | **N** |

### J. Quality and operations

| Gap | Why it matters | Sev |
|---|---|---|
| No automated tests of any kind | Every change is a risk. Start with the scene format, the store and the walking rules, then browser tests, then a golden-scan test for the pipeline | **B** |
| No visual regression tests | A 3D app breaks visually without any error | **N** |
| Dev environment is one Windows laptop | Needs reproducible setups (containers for the API, a documented GPU worker image) | **N** |
| No onboarding ("make your first design in 10 minutes"), help or tutorials | Event managers are not 3D users. You said it must be simple; it has to be proven with real users | **N** |
| Browser support matrix not defined | Decide: Chrome, Edge, Safari on laptop and phone | **N** |
| Languages and currencies | Depends on your market | **N** |

### K. Business and go to market

| Gap | Why it matters | Sev |
|---|---|---|
| No evidence yet that event managers will pay for this on their own | Your paying client is one data point. Interview 8 to 10 more | **B** |
| Unit economics not worked out | See section 7 | **N** |
| Who does the scanning (drone pilot) is undecided | Defines pricing, staffing and how fast you can add venues | **B** |
| No marketing site, demo venue, sales material | A public demo with a good scan sells the product | **N** |
| Support process | Scan failures and "it is slow on my phone" will be the main tickets | **N** |

### Gaps in the proof-of-concept code itself

- Decor is drawn from code; each type is hand-written. Fine for 29 types, not for hundreds.
- Everything runs in the browser tab: the design is stored in `localStorage`, the scan file only in memory.
- Walk collision with a scan only stops you at the scan's outer edge, not its walls.
- After calibrating a scan the entrance is not moved to the real door automatically.
- Developer-only debugging handles exist in dev builds (not in production builds).
- Large single files (the store, the viewport) will need splitting as features grow.

---

## 5. Target architecture

```mermaid
flowchart LR
  subgraph Browser
    ED[Editor app<br/>React + three.js + Spark]
    VW[Share viewer<br/>small, read-only]
  end
  subgraph Cloud
    API[API<br/>NestJS + Prisma]
    DB[(Postgres<br/>row-level security)]
    ST[(Object storage<br/>Cloudflare R2)]
    Q[Job table in Postgres]
  end
  subgraph GPU
    W[Worker<br/>ffmpeg, COLMAP, Nerfstudio]
  end
  ED -->|sign in, designs, upload urls| API
  VW -->|share token| API
  API --- DB
  API --- Q
  ED -->|upload video directly| ST
  VW -->|splat, models| ST
  W -->|claim job, heartbeat| Q
  W -->|frames, splat| ST
  API -->|billing, email| EXT[Stripe or Razorpay<br/>Email]
```

### Decisions and reasons

| Topic | Recommendation | Why |
|---|---|---|
| Repository | One monorepo: `apps/web` (editor), `apps/viewer`, `apps/api`, `apps/worker`, `packages/scene` (format, validation), `packages/decor` | Shared scene format avoids editor and viewer disagreeing. Your existing FCT repo already uses NestJS and Prisma, so the habits carry over |
| Frontend | Keep React, three.js, react-three-fiber, Spark. Add a separate small viewer app | A customer link must load fast and must not ship editor code |
| API | NestJS and Prisma on Postgres | Already chosen earlier; fine for this scale |
| Multi-tenancy | One database, `org_id` on every row, Postgres row-level security, per-org storage prefix | Cheapest to run, safe if enforced in the database and not only in code |
| Auth | Buy it (Clerk, Supabase Auth or similar), not build | Saves weeks; organisations and invites come with it. Decision needed |
| Storage | Cloudflare R2 (storage about 1.5 cents per GB-month; no download fee; verify current prices) | Big files, many viewers |
| Uploads | Direct, resumable upload from the browser to storage using signed URLs | Drone videos are 2 to 10 GB |
| Job queue | A jobs table in Postgres that workers claim (`FOR UPDATE SKIP LOCKED`) | No extra system to run; chosen earlier |
| GPU | Start with your own machine for pilots, then on-demand cloud GPUs (RunPod, Modal) billed per second. Keep a managed scan API as a fallback | Pay only when a scan runs |
| Payments | Stripe if selling globally; Razorpay if selling in India | Depends on your market |
| Observability | Sentry for errors, structured logs, uptime checks, daily backups | Minimum to run a service |

### Scene and decor as data

- The design file is versioned JSON with a `schemaVersion`, validated on load and on the server (a schema library such as
  zod), with migration functions so old designs keep opening.
- A design stores items that reference **assets by id**, not code. Two kinds of decor:
  1. **Parametric built-ins** (balloon arch, chair rows): code, shipped with the app, as today.
  2. **Asset-based decor**: a 3D model (glTF) plus metadata: category, colour slots, size limits, price, seat points. Added
     by an admin in a form, no deploy.
- Saving: a draft that autosaves, plus immutable named versions. Concurrent editing is "last save wins with a warning"
  at first; real-time co-editing is a later feature.

### The scan job as a state machine

`UPLOADED → CHECKING → FRAMES → CAMERA POSITIONS → TRAINING → EXPORT → COMPRESS → PROXY → READY`, and `FAILED(reason)`
from any step. Each step is repeatable, stores its output in object storage, reports progress, has a time limit, and
costs are recorded per job. Failures show a plain message to the customer ("camera positions could not be found
between 2:10 and 2:40, please re-film that part").

### Main data tables (sketch)

`Org`, `User`, `Membership(role)`, `Venue`, `Area` (a venue has several scanned areas), `Scan`, `ScanJob`, `Design`,
`DesignVersion`, `Asset`, `PriceList`, `PriceItem`, `ShareLink`, `Comment`, `Subscription`, `UsageRecord`, `AuditLog`.

---

## 6. Roadmap

Effort assumes **one to two developers full-time, working with AI assistance**. Double it for part-time. These are
estimates and will change after Phase 0.

### Phase 0: prove the risky parts (2 to 3 weeks)

Nothing else is worth building if these fail.

1. Finish the pipeline install (resume `pipeline/run.ps1 setup`), then make **one real scan** of a real hall, ideally
   your client's. In parallel, make a second scan of the same hall with a managed app or API (Scaniverse, Luma) to compare
   quality, time and cost.
2. Load it in the viewer. Calibrate, place real decor, and look from the seats. Show it to your client.
3. Open the dev site on two or three real phones and one ordinary laptop. Record frame rate, load time, crashes.
4. Check the licence and commercial-use terms of every tool and any bought asset.
5. Interview 8 to 10 event managers (not only your client). Watch two of them try the editor without help.
6. Agree **ownership and resale rights** with your client in writing.

**Exit:** a real scan looks good enough for the client to say "I would send this to a customer"; the viewer holds
30 frames per second on a mid-range phone, or you know what to cut; ownership is settled.

### Phase 1: the pilot build for your paying client (8 to 10 weeks)

The smallest product that lets their team send real proposals.

- Monorepo, environments, CI, error tracking, backups, tests for the scene format and the core rules.
- Accounts, organisations, roles (owner, designer), invitations.
- Venue library: upload a scan **processed by you** (no self-serve pipeline yet), calibration saved with the venue.
- Designs saved on the server, with versions and options (A, B, C).
- Asset system v1: admin uploads glTF models; 40 to 60 good assets; the first realism pass (materials, lighting match,
  soft shadows, floor proxy).
- Share link with a small viewer page: See from a spot, walk-in, tour. Works on phones (touch).
- Price lists per company and a PDF proposal.
- Billing: manual invoice.

**Exit:** your client's team uses it for real events, and at least five customer proposals go out through share links.

### Phase 2: self-serve and first public customers (10 to 14 weeks)

- Scan upload with automatic quality check, the job system and cloud GPU workers, progress and error messages.
- Automatic upright, floor and scale with human override; proxy mesh for occlusion and walls; compression and LoD streaming.
- Billing with a payment provider, plans, usage limits and cost caps.
- Comments pinned in 3D, approval step, link controls (expiry, password).
- Editor: multi-select, copy-paste, align, snap to walls, rotate areas, layout generators, templates, seating plan.
- Exports: screenshots, 360 panoramas, fly-through video.
- Onboarding flow, help, marketing site with a public demo venue.
- Privacy and terms: retention rules, deletion, terms of service, data processing agreement.

**Exit:** a company you have never met signs up, scans a venue, designs, and pays, without you touching anything.

### Phase 3: grow and differentiate (ongoing)

Inventory and availability, CRM and accounting integrations, white-label and embeds, decor marketplace, AI assistants
(describe an event and get a first layout; suggest decor from a photo), VR and AR, real-time co-editing, view analytics,
single sign-on and audit log, safety rules (aisles, exits, capacity).

### Work that runs through every phase

Automated tests and visual checks, content (more good assets), user testing every two weeks, performance budget checks,
support playbook.

---

## 7. Cost sketch (indicative; check current prices)

**Per scan (estimate, not measured):** about one GPU-hour in total (camera positions, training, export, retries). Cloud GPU
prices seen on public pages: Modal L40S about $1.95 an hour; RunPod L40S about $1.33 an hour (the sources disagreed
and move often). So **roughly $1 to $3 of compute per venue**. Storage is small: the raw video can be deleted after
processing; a compressed splat is tens of MB. **The real cost of a scan is the visit and the drone pilot**, not the GPU.

**Monthly fixed costs for a first deployment (estimate):** database and API hosting, object storage, error tracking,
email, auth, a domain: about $100 to $300, rising slowly.

**Buy instead of build for scanning (alternative):** Niantic Spatial's pricing page listed 120 credits per second of
360 video for splats, and commercial resale rights need their Pro or an enterprise plan. Luma's commercial use is on enterprise
terms. These are worth comparing against your own pipeline during Phase 0.

**People are the main cost:** developers, 3D asset creation, support, and sales. Asset creation is easy to underestimate:
good realistic stages, florals and drapes are professional 3D work.

**A simple break-even picture (hypothesis):** at $149 a month on average, 40 paying companies is about $6,000 a month.
Whether you can reach that depends on the customer interviews in Phase 0, not on the software.

---

## 8. Top risks

| # | Risk | What reduces it |
|---|---|---|
| 1 | Scans of plain banquet halls come out poor (little texture, mirrors, glass, people moving) | Phase 0 with your client's real venue; capture guide; compare against a managed API; accept some venues will need a re-shoot |
| 2 | "Fully realistic" is expected but decor looks like a mock-up | Real glTF assets and lighting match in Phase 1; show the client early and often |
| 3 | Phones cannot show the scan smoothly | Compression, LoD streaming, quality setting; test on real phones in Phase 0 |
| 4 | One paying client is the only proof of demand | Interview 8 to 10 others; sell a pilot to a second company early |
| 5 | Ownership and resale rights are unclear | Written agreement before building multi-tenant features |
| 6 | The RTX 5050 laptop cannot run the pipeline, or it is too slow | Cloud GPU for training; managed API fallback |
| 7 | Capture needs a skilled drone operator; scaling is limited by that | Offer scanning as a service; also support phone and 360 camera capture |
| 8 | Scope never ends (the editor can always grow) | Fixed phase exits; every new feature must trade for another |
| 9 | Tenant data leak | Row-level security in the database; tests that try to cross tenants |
| 10 | Large incumbents add real scans | Speed, focus on event decor and sharing, and relationships with your client |

---

## 9. Decisions I need from you

| # | Decision | My recommendation |
|---|---|---|
| 1 | Who owns the code and may it be sold to other companies? What does your client get (licence, exclusivity, revenue share, white-label)? | Settle this first, in writing |
| 2 | Which market and currency to start in? | Decides payment provider, tax and language. Stripe if global, Razorpay if India |
| 3 | Who captures venue scans: you as a paid service, the customer, or both? | Offer a paid service at first; add self-serve capture in Phase 2 |
| 4 | Buy or build scanning for the first venues? | Do both in Phase 0 and compare; keep the managed API as a fallback |
| 5 | Team size, hours a week, and target launch date | Needed to turn the estimates into a calendar |
| 6 | Where does the realistic decor come from: buy asset packs, commission a 3D artist, or scan real props? | Budget for a part-time 3D artist from Phase 1 |
| 7 | Multi-tenant from the start, or single-tenant for your client first? | Multi-tenant from the start; it is far cheaper than converting later |
| 8 | Auth provider and hosting provider | Buy auth; host the API and database on a managed service, the editor on a CDN |
| 9 | Product name and domain | Needed for the marketing site and legal documents |
| 10 | Languages the interface must support | Decide before writing text, to avoid rewriting it later |

---

## 10. The next two weeks

1. **Run the first training** in the WSL distro (install is done) on any room: a phone video of a room is enough to
   test the tool-chain. Then film your client's hall properly.
2. **Make the comparison scan** with a managed app or API, for quality, time and cost.
3. **Phone and GPU test:** open the dev site over your local network on two phones; record frame rate and any crash.
4. **Add tests and CI:** scene format, store, walking and calibration rules, a browser smoke test. This is a few days and
   protects everything that follows.
5. **Customer conversations:** a short script, 8 to 10 interviews, and two silent usability sessions on the new
   "See from a spot" flow.
6. **Write the agreement** on ownership and resale with your client.
7. **Then** scaffold the monorepo and API (accounts, organisations, venues, designs) as Phase 1 starts.

---

## Sources (public pages read while writing this; verify before relying on them)

- Cvent Event Diagramming pricing and Prismm listings: https://www.cvent.com/en/supplier-venue/event-diagramming-software/prismm-pricing
- Event layout software comparisons: https://expofp.com/best-event-diagramming-software
- Niantic Spatial (Scaniverse) pricing and commercial terms: https://nianticspatial.com/pricing
- Luma AI video-to-3D API announcement: https://radiancefields.com/luma-ai-announces-video-to-3d-api
- RunPod pricing: https://www.runpod.io/gpu-cloud/pricing
- GPU cloud price comparison (Modal, RunPod and others): https://tech-insider.org/gpu-cloud-providers-serverless-gpu-pricing-modal-runpod-nebius-2026/
- Spark 2.0 (LoD, streaming, MIT licence): https://www.worldlabs.ai/blog/spark-2.0 and https://sparkjs.dev/docs/lod-getting-started/

Not from a web page: the claims about PyTorch 2.7.1 with CUDA 12.8 supporting the RTX 50-series, COLMAP's renamed GPU
flags, and the Nerfstudio 1.1.5 pin of gsplat 1.4.0 come from checking package metadata and tool help earlier in this
project, and the GPU being visible in Docker came from running `nvidia-smi` there. R2's storage price is from memory.
