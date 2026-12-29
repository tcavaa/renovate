# Projects: from the hub to the summary

How a person makes a project, works in it, leaves and comes back — for both products, the
calculator and the 3D design studio — and how the two halves of one project stay one project.
Read this before touching anything under `lib/flow/`, `store/projectScope.ts`, the hubs,
`components/projects/ProjectGate.tsx`, the save routes or the step URLs.

Written after the "projects first" rework of September 2026 (named projects, per-project
stores, revisions; then no "start over", no placement step, a floor and a wall per room).
Listed in the index in `CLAUDE.md`; the calculator's own steps are [calculator.md](calculator.md),
the design's are [design-studio/overview.md](design-studio/overview.md).

---

## 1. The shape of it

```
header "გამომთვლელი" / "დიზაინი"
  → hub  /calculator · /design            a sidebar (projects · renders · orders · own 3D pieces), "create new
                                           project", the person's projects (public; guests see
                                           what it does and how to sign in)
  → "new project" (named in a dialogue)
      POST /api/projects/create { name, journey }  → the row exists before any step
  → entry  /calculator/<id> · /design/<id>  opens the project where it was left (lib/flow/resume)
  → steps  /calculator/<id>/{start,plan,materials,catalog,furniture,summary}
           /design/<id>/{start,plan,technical,style,studio,summary,workers}
      every change autosaved into the same row, per half, with a revision
  → the other product: "see it in 3D" / "open in the calculator" — the same row, the other half
```

Nothing in either product opens without a project, and every project is a named row made on
purpose. That replaced the old model — two journeys living in fixed localStorage keys, saved
into rows only when somebody pressed "save", and a project opened from the profile overwriting
whatever was in the browser — which is the one thing this whole design exists to prevent: **no
action anywhere can write one project's work over another's.**

## 2. Words used below

| Word | Meaning |
|---|---|
| **project** | one `projects` row, owned by one user, named by them |
| **half** | the calculation or the 3D design of a project (`ProjectHalf = 'calculator' \| 'design'`); a project can have either or both |
| **journey** | which product's steps are open (`/calculator/<id>/…` or `/design/<id>/…`) |
| **step** | how far a journey got (`step`) — drives the strip and the locks; only moves forward |
| **at** | the page that was open last — what the project reopens on |
| **hinge** | the act that shuts the steps before it: "გამოთვლის დაწყება" (`calculated`) in the calculator, the generation or an empty start (`generated`) in the studio — the first two behind a warning (`HingeDialog`, §12) |
| **entry** | `/calculator/<id>`, `/design/<id>`: works out where to open and redirects there |
| **revision** | `calculator_rev` / `design_rev` on the row, one per half, +1 per write |
| **base revision** | `baseRev` in a store: the row revision that copy was made from |
| **dirty** | this browser holds changes to a half that the server has not confirmed |

## 3. Routes, sign-in and the proxy

- **The hubs** (`app/(main)/calculator/page.tsx`, `app/(main)/design/page.tsx`) are public. A
  guest sees the explanation, how the product works and "sign in / create an account"; no
  sidebar, no projects.
- **The steps are signed in only.** `auth.config.ts` gates `/^\/(calculator|design)\/\d+(\/|$)/`
  (numeric ids only), and `proxy.ts` matches `/calculator/:path+` and `/design/:path+` — one
  segment or more, never the hubs themselves.
- **The server layout checks the owner** (`app/(main)/<journey>/[id]/layout.tsx` →
  `loadProjectForSteps` in `lib/projects/loadForSteps.ts`): a non-numeric id goes to the hub,
  nobody signed in goes to `/login?callbackUrl=…`, somebody else's project or one that is gone is
  a 404. Neither journey receives the design's kept versions (megabytes at scale): the studio
  fetches them on its own ([§10, the kept versions](#the-kept-versions)).
- **Old URLs.** A step URL from before projects (`/calculator/plan`, `/design/studio`) is sent to
  the hub by the proxy with a real 307. `/calculator/<id>/placement` (the step that went into the
  catalogue — [calculator.md](calculator.md#the-six-steps)) is sent to `/calculator/<id>/catalog`.
- **Step URLs are never written by hand**: `calculatorStepHref(id, step)` /
  `calculatorEntryHref(id)` (`lib/calculator/steps.ts`), `designStepHref(id, step)` /
  `designEntryHref(id, from?)` (`lib/design/steps.ts`). `calculatorStepFromPath` /
  `designStepFromPath` read a URL back into a step.
- Checkout and brigade bookings require the project's owner too (`app/api/checkout`,
  `app/api/bookings`).

## 4. The hubs (`components/projects/hub/`)

`ProjectHub` is one server component for both products (`journey` prop), laid out as a file
manager's "my files" is: a sidebar down the left (`HubShell`; a row of the same above the
page below `lg`) with four lists — **the projects**, **the renders** (`?view=renders`), **the
orders** (`?view=orders`) and **the person's own 3D pieces** (`?view=models`, `HubModels`: the
furniture they uploaded, as on the profile; `hubView` reads the parameter) — and beside it the
product and
the list as a breadcrumb title ("გამომთვლელი › ჩემი პროექტები"). The projects view, from the top:

1. **The ways to start**, a row of round buttons (`HubTiles`, client): **"ახალი პროექტის
   შექმნა"** asks for a name, creates the row and opens step 1, which offers the upload and the
   blank sheet itself (no `?way=`; step 1 still honours one, and only on a project with no
   drawing yet); **"from a 3D design" / "from a calculation"** lists the person's projects that
   have the *other* half and not this one yet (calculator hub: a design with rooms and no
   calculation; design hub: a calculation that is started and ready, with no design) and opens
   this product's half of one.
3. **The person's projects** as a grid of cards, most recently changed first
   (`lib/projects/hub.ts`: `updatedAt desc, id desc`, sorted in code, not by the database —
   [data-model.md](data-model.md#dont-sort-rows-that-carry-big-json);
   a small serialisable `HubProject`, the scene read for its progress only, versions never). A
   card: a picture of the plan (`ProjectThumbnail` → `PlanDrawing`, drawn as the PDF sheet is: walls,
   doors, windows, each room's area, the sizes outside) in a rounded frame, then under it the name,
   when it changed as a file list says it (`HubDate`, in the browser: "დღეს, 15:06", "3 დღის
   წინ, 13:21", then the date), where it stands (`whereItStands`: "not calculated yet · step n of
   6 · <label>", "not generated yet · step n of 8 · <label>" with n the walking position, "not
   calculated yet" alone for a design-first project in the calculator hub, or the figure and the
   area) and a round "…" menu (`ProjectCardMenu`): open, rename, carry into the other product, the
   project page, delete (hidden for an ordered project).
4. `HubCachePrune` (renders nothing) — drops this browser's caches of projects that no longer
   exist (§9).

**The renders** (`HubRenders`, `loadHubRenders`): every photo taken in the studio and the
realistic render made from it, grouped by project like the orders — the project rendered most
recently first, each group the project's name (to its page), how many, and its renders newest
first, each named by its room and date — the render once it is ready, the photo until then, its
state on it, the photo and the render downloadable. Each group is an anchor (`rendersAnchor`,
`lib/projects/links.ts`), which the studio's "რენდერის ნახვა" scrolls to. The same list in both
hubs and the profile. **The orders** (`HubOrders`,
`loadHubOrderProjects`): every order of the person's projects, grouped by project — the one
ordered from most recently first — each group the project's name (to its page) and its orders as
the project page shows them (`OrderCards`, [marketplace.md](marketplace.md)): the stage in plain
words, the total with the delivery, what the partner wrote, what changed.

A guest gets the introduction, how the product works (`HubGuide`) and the way to sign in.

**Which hub lists a project** is the same predicate everywhere (`projectKind`,
`lib/projects/saved.ts`): a calculation is `selectedProducts IS NOT NULL OR mode = 'full'`, a
design is `plan IS NOT NULL`. A project with both halves is in both hubs.

## 5. Making a project

`POST /api/projects/create { name, journey }` (signed in; `RATE_RULES.createProject`, 30 an hour)
answers 201 `{ id }`:

- **a calculation**: `homeState` NULL, `selectedProducts {}`, `calculatorEdits.progress
  { step: 1, calculated: false, at: 1, steps: 6 }`, `mode: 'full'`;
- **a design**: `mode: 'design_only'`, `plan: emptyPlan()` (a blank sheet — `plan IS NOT NULL` is
  what lists it in the design hub from the start), `scene: emptyScene()` (step 1, the mode not yet
  chosen).

The name is the person's (`nameKa`), changed only by `PATCH /api/projects/[id]` (rename) — never
by a save. **Saves never insert**: a save writes into the caller's own row or answers 401 / 404.

## 6. The row, as the flow uses it

| Column | What it holds for the flow |
|---|---|
| `nameKa` | the project's name |
| `status` | `draft` (in progress) · `saved` (the summary's "save", or the checkout) · `submitted` (ordered) |
| `homeState` | NULL until step 1 is answered (migration 0011) |
| `rooms`, `totalM2` | the calculation's rooms (the design's, in a project designed first) |
| `selectedProducts`, `selectedFurniture` | the calculation's picks |
| `calculatorEdits` | `{ excluded, quantities, choices, progress }` — progress `{ step, calculated, at, steps: 6 }` |
| `calculatorBoard` | `{ plan, floorPlanUrl, finishes }` — the calculator's own drawing (migration 0011) |
| `calculatorRev`, `calculatorSaveId` | the calculation's revision and its last save's id (0012, 0013) |
| `plan`, `scene`, `versions`, `mode`, `styleId` | the design; `scene.progress` `{ step, generated, planFromCalculator, at, modeChosen, emptyStart }` |
| `designRev`, `designSaveId` | the design's revision and its last save's id |

`projectKind(row)` also reads whether a half is **pending** (`calculatorPending`,
`designPending`: autosaved before its hinge). A pending half has no totals: the save routes store
none for it, the project page shows a note instead of its sheet, the hubs and the profile say
"not calculated / generated yet", and the checkout, the order button and a brigade booking
leave it out.

**A half without recorded progress has not been worked out** (`calculatorProgress` /
`designProgress`: step 1, not calculated / generated). Every save records it and a new row starts
with it. Rows from before progress was recorded, and the seven-step numbering, are no longer
read — the app keeps no compatibility with older versions while it holds no real data.

## 7. Opening a project (`ProjectGate`)

The server layout hands the owner's row (`savedProjectInput`, `lib/projects/saved.ts`) to
`ProjectGate` (client; nothing under it renders until it is done):

1. **`claimBrowser(userId)`** (`lib/flow/owner.ts`): another account's caches are wiped
   (`forgetStoredProjects` in `lib/flow/storage`, which imports no store: the guard is on every
   page, and `projectSync` would bring the design engine to the sign-in page).
   `releaseBrowser()` — signing out — forgets nothing. `components/providers/StoreOwnerGuard.tsx`
   (mounted in the root layout) claims or releases the browser on every session change.
2. **`openProjectStores(journey, project)`** (`store/openProject.ts`):
   - the calculator journey loads **the calculation only** — it never opens the design's store.
     What its summary says about the design, and orders of it, it reads off the row
     (`useProjectMeta().snapshot`), so a design being edited in another tab is never written over
     by a calculator merely looking at it;
   - the design journey loads **the calculation first** (when the calculator has written its
     half — `calculatorStarted`; the handoff and the budget's order read it), **then the
     design**, then — when the studio has a plan — makes the design's home state the
     calculation's (the calculation owns it, §15).
3. **`useActiveProject.getState().setId(id)`** — the hooks now reach this project's stores (§8).
4. **`pruneCaches(id)`** — trims the clean caches beyond the four used last (§9).

It then provides `useProjectId()`, `useProjectMeta()` (`{ id, name, status, journey, setStatus,
snapshot }`) and `useOptionalProjectMeta()`, mounts `StepRecorder` (records `at` from the URL on
every page — the calculator's step, the design's step with `?tool=finishes` as 6) and
`SaveProblemBanner` (§10).

### The loaders

**`loadCalculatorHalf(project)`**

- **From the cache** when the calculation is this project's own (`calculatorStarted`, or this
  browser has unsaved changes to it), the cache is current (`cacheIsCurrent`, §9) and both the
  calculator store and the board store carry this project's id.
- **Otherwise from the row**:
  - `openSavedProject` with the rooms, home state, picks, edits and progress;
  - the board from `calculatorBoard`; with none, the design's plan if it has rooms, or the
    plan step draws the rooms;
  - a project designed first: the plan's rooms, the studio's products as picks
    (`picksFromScene`, per room, each room's floor and walls counted from the room —
    `withRoomFinishQuantities`), the home state only for a renovation with rooms (it then
    opens calculated, on step 3), otherwise step 1. Opening it writes nothing;
  - `baseRev` = the row's revision, the sync line clean.

**`loadDesignHalf(project)`** — from the cache under the same rule (dirty, or `baseRev` at
`designRev`, and the store's `projectId` is this one), else `openSaved(row)` (plan, scene,
progress: `at`, `modeChosen ?? true`, `emptyStart ?? false`; the versions come later) and `baseRev` =
`designRev`. A design carried in from the calculation gets its `calculatorPicks` read off the
calculation again on either path — they are cached in the browser's design store but never
saved to the row, and the calculation may have changed since the copy was made.

## 8. One set of stores per project (`store/projectScope.ts`)

`useCalculatorStore`, `useCalculatorPlanStore` (the calculator's drawing board) and
`useDesignStore` are each made by `projectScopedStore(prefix, make)`: **one zustand store per
project id**, persisted to its own localStorage key — `renovate-calculator:<id>`,
`renovate-calculator-plan:<id>`, `renovate-design:<id>`.

- The hooks and `getState()` reach the **open** project's (`useActiveProject`, set by the
  gate). `.for(id)` addresses one by id; `drop`, `storageKey(id)`.
- **Anything that can run late addresses by id**: the save helpers capture the store instances
  before they queue, the loaders and the autosave use `.for(id)`. So a save finishing after the
  person moved to another project writes into the right one.
- Outside a project (the hubs, the profile, tests) the hooks reach an in-memory store that
  nothing persists.
- Persisted with each store's content: `projectId`, `baseRev`, `pendingSaveId`, `at`; the
  calculator's `step` (persist version 4); the design and board stores (version 3) also keep
  `step`, `generated`, `planFromCalculator`, `calculatorPicks` and `pendingPicks` — not the kept
  versions.
- **A copy of another version, or one that does not read as one, is discarded** (`migrate`
  returns the initial state; `merge` checks the copy against the store's schema) and the project
  opens from its row. No older app version's copy is translated — the app holds no real data yet;
  the step-map migrations (the calculator's seven-to-six, the studio's version 1) are gone.

**Two boards.** The design store is a factory over its storage key, so every project has two
instances of it: `useDesignStore` (the studio) and `useCalculatorPlanStore` (the calculator's
drawing board). They once shared one plan and one key, so starting a flat in either product
found the other one waiting. `PlanWorkspace` takes a `store` prop (the studio's by default); the
calculator hands in its own, and `useCalculatorPlan` reconciles *that* board with the
calculator's rooms (`reconcileCalculatorPlan`, in one step from one snapshot of both). A drawing
crosses between the two only when the person asks: "see it in 3D" carries the board into the
design (`handOffToDesign`), and opening a design-first project in the calculator puts the
design's plan — the plan alone, none of its furniture or finishes — on the board
(`loadCalculatorHalf`).

## 9. The browser's copy and the server's (`store/projectSync.ts`, `lib/flow/storage.ts`)

**The server is the truth; the browser's cache is the safety net.** Each half has a line
`renovate-sync:<half>:<id>` = `{ dirty, usedAt }` — nothing else:

- `markDirty` the moment there is something to write; `markClean` when a save of exactly that
  content is confirmed; `touch` on every open; every write of a line counts as a use.
- **`cacheIsCurrent(half, id, cachedRev, serverRev)`**: a dirty cache always wins (it is work the
  server does not have); a clean one only while its `baseRev >= serverRev`. A copy that names
  no revision is never current.
- **The base revision lives in the store, beside the content**, not in the line. The first
  version kept it in the line, which every tab shares: one tab's save lent its revision to
  another tab's older copy, which then passed the server's check and wrote over newer work.

**Written once per burst.** The stores persist through `debouncedStorage()`
(`lib/flow/storage.ts`): writes gather for `PERSIST_DELAY_MS` (400 ms) and go out as one,
serialised then; a read sees a write still waiting; `pagehide` and a hidden tab flush them, and
removing a cache (`safeLocalStorage.removeItem`, a store's `drop`) cancels its waiting write.
`createJSONStorage` serialised the whole persisted document — kept versions included — on every
`set`, a selection or a save status too: about 8 ms at 50 items with twelve versions, 45 ms at
600, on the main thread, per click. The unsaved mark (`markDirty`) is still written at once.

**Keeping the cache small.**

- `safeLocalStorage` evicts the clean caches used longest ago when a write hits the quota. It
  never evicts a dirty one, nor the project being written. If the write still does not fit,
  it drops the stale key rather than leave an older copy under a key that claims to be current,
  and puts `no-local-copy` on the project's banner ("no copy is kept in this browser — keep the
  tab open until it says saved"; a write that fits again takes it off). It used to go silently.
- `pruneCaches(openId, knownIds?)`: the gate calls it with the open project only, which trims
  the clean caches beyond the four used last (never the open one or a dirty one);
  `HubCachePrune` passes the hub's full list, which also drops the caches of projects that are
  gone — unsaved work included, since the row it belonged to no longer exists.
- **It never drops an id above the newest listed**: a hub restored by Back holds a list older
  than a project made since.
- `forgetProject(id)` removes a project whole (`DeleteProjectButton`).
- `dropCachedCopy(half, id)` lets go of a half's cache and line but not of its stores in memory,
  for a page about to load again that must read the half from the server: the style page, once the
  server's generation job has written the design, then loads the studio (the conflict banner's
  "load the latest" does the same with `forgetHalf` and a reload).

## 10. Saving

### Autosave (`hooks/useAutosave.ts`)

`CalculatorAutosave` and `DesignAutosave` are mounted inside the gate with the project id.

- **What it watches.** The signature is the whole payload: the store fields each save sends,
  named once in `lib/flow/autosaveSignature.ts` (`CALCULATOR_SAVED` + `BOARD_SAVED`,
  `DESIGN_SAVED`) and picked with `useShallow` — the calculator's board (its fittings too) and
  picks, ticks, quantities, the design's scene and versions (by id and name), step 1's answers,
  `at`. `tests/unit/flow/autosaveSignature.test.ts` runs both saves and fails on a field sent
  but not watched: the board's sockets (`board.electrical`) were sent and not watched, so a
  socket placed on the calculator's board was saved only if something else changed after it.
- **When it writes.** 2.5 s after the last change, one write at a time, never the same
  signature twice. A signature that returns to the last saved one marks the half clean.
- **Dirty first.** The half is marked dirty as soon as the signature changes, before the
  sign-in check. A reload, a closed tab, a failed save or an outage then opens on this
  browser's copy and writes it.
- **Leaving.** Unmount, `pagehide` and `visibilitychange` flush what is waiting (best effort).
- **Opening is not editing.** The first settled signature after a load is taken as saved, but
  only when nobody has touched the page since (a module-level `pointerdown` / `keydown` /
  `drop` listener) and the half is not dirty. Re-derivation on the way in is therefore not
  written back. An edit in the first seconds is, and so is a calculation carried into 3D (it
  marks itself dirty).
- **Signed out.** A session that ran out while there is work to write puts `signed-out` on the
  banner (it used to wait in silence), and so does a save answered 401; the banner opens the
  sign-in in a new tab — this tab holds the work — and retries.
- **Another tab.** Two tabs on one project share the half's line. A save in the other tab marking
  it clean is put back to dirty by this tab's `storage` listener while this tab still has work
  waiting or on its way — otherwise a reload here took the server's copy over it.
- **Stops.** Nothing is saved for a project that is gone. Autosaves have their own rate bucket
  (`RATE_RULES.autosave`, 400 an hour).
- **A save the page made is not repeated.** The design's save helper records the signature of what
  it wrote when nothing changed while it was on its way (`savedSignature` in
  `store/saveDesign.ts`), and the design's autosave does not write that signature again
  (`alreadySaved` — on its timer and on leaving). The hinge's save, the summary's button and a
  photo's save used to be written twice, the second a moment later; before the server's generation
  job, the second write moved the revision the job writes over.
- **Held while the server generates the flat.** While the style page waits on a generation job
  (`designStore.autosaveHeld`, [design-studio/decor.md](design-studio/decor.md#the-ai-designer))
  the design's autosave is off — no write, no unsaved mark, no flush on leaving (`useAutosave`
  flushes only while enabled): the job writes the design over the revision it started from. The
  page lets it go when the job comes to nothing (the engine then lays the flat out here) and when
  the page is left for another step. **Any other save of the design is refused while the job
  runs** — that step's autosave, a second tab, another computer, forced or not: the save route
  answers 409 `DESIGN_GENERATING` while the project's last job is designing or checking and not
  dead (`jobRunning`), the save helper raises `DesignGeneratingError`, and the change stays in this
  browser, unsaved, with the *generating* banner (below) — to be saved once the job is over, when
  it usually meets the job's own write as a conflict. The job's own writes do not go through the
  route.

### The save helpers and the queue (`store/saveProject.ts`, `store/saveDesign.ts`, `lib/flow/saveQueue.ts`)

**Sending.**
- `enqueueSave` sends one save at a time per half.
- **The design's kept versions go only when they changed** since the last save the server
  confirmed (`saveDesign`, a `WeakMap` per store), and never before they arrived — the route
  keeps the row's when a save names none. They are megabytes at scale (0.7 MB with ten items and
  twelve versions, 6.4 MB at 600 items) and went with every autosave.

### The kept versions

The design's versions travel on their own: not in the step page's payload (`loadProjectForSteps`
leaves them out), not in the browser's copy (`partialize` leaves them out), and the studio fetches
them when it opens (`loadDesignVersions` → `GET /api/projects/[id]/versions`, one request at a
time per project). Until they arrive the store says so (`versionsLoaded` false): the version
actions do nothing (`saveVersion` returns `''`), `ensureExistingVersion` waits for them (it would
otherwise take a second baseline), and a save never sends the empty placeholder over the saved
ones. Generation, a new plan and the empty start make the list new (`versionsLoaded` true, none
to wait for). The autosave watches `versionsSerial`, which only a person's change bumps, so the
versions arriving is not an edit to write back. A version kept and not yet saved when the page is
reloaded offline is lost (the browser keeps no copy of them).
- Each save carries `baseRev` (the store's), a fresh `saveId` (`newSaveId`), and `prevSaveId`
  (the store's `pendingSaveId`: a save sent whose answer has not arrived) and `force`.
- The calculator sends its board: the plan (its doors, windows and technical points, each a
  product), its fittings (`electrical`), `floorPlanUrl`, and each room in its chosen floor and
  walls (`boardFinishesFromPicks`). It also sends `progress` with `steps: 6`. The route reprices
  the board's products from the catalogue (`repricePlan`, as the design's save does) and stores
  the board repriced.

**Answers.**
- **Success** returns `{ id, rev, gone }` (the calculation's save adds its `sheet`: lines, total,
  contingency): `baseRev = rev`, `pendingSaveId = null`, no problem, and the half is marked
  clean if the store did not change while the write was on its way.
- **409 `PROJECT_CHANGED`** becomes `ProjectChangedError`, raised as the *conflict* problem.
- **409 `DESIGN_GENERATING`** (the design only) becomes `DesignGeneratingError`, raised as the
  *generating* problem: the AI designer's job is writing the design. The banner says so and offers
  *Load the latest* (the flat the job makes, once it is done) and *Try again* — once the job is
  over the retry goes through, or meets the job's write as a *conflict*. The baseRev is not moved.
- **Other problems** (`useSaveProblems`, shown by `SaveProblemBanner`): `error` (retry),
  and `gone` (the row was deleted:
  `PROJECT_NOT_FOUND` / `no-project`; nothing more is saved, and the banner links to the hub).

**The conflict banner.**
- *Load the latest* reads the row again. The browser's copy is dropped for it; nothing is
  written.
- *Keep mine* saves with `force`.

**What sets the status.** The summary's "save" and the checkout save with `draft: false`, which
turns a draft into `saved` and never touches `submitted`. A photo and a brigade booking save
first too.

### The save routes (`POST /api/projects` — the calculation, `POST /api/design/projects` — the design)

**Checks, in order.**
1. The rate limit (`RATE_RULES.autosave` for drafts, `RATE_RULES.saveProject` otherwise), then
   the body's schema (400; the calculator's refuses a calculated save with no home state or no
   rooms — `lib/validations/calculatorSave.schema.ts`; the design's is
   `lib/validations/design.schema.ts`).
2. Signed in (401), the caller's own project (404).
3. *(The design only)* **No save under a running generation**: while the project's last
   generation job is designing or checking and not dead (`jobRunning` in
   `lib/design/designer/generationJob.ts`, over `latestJob`), every save is refused with 409
   `DESIGN_GENERATING`, forced or not.
4. **The conflict rule** (only when the body carries a `baseRev`). The save is refused with 409 when `!force`, `baseRev < row rev`, and it
   is not *this browser's own unconfirmed write*. It is its own when `prevSaveId === row's save
   id` and `baseRev === row rev − 1` — exactly one write since this copy, and it was this
   copy's save whose answer never arrived.

**What each route writes.**
- **The calculation**, while pending, gets no pricing and no totals.
- **The design** is repriced from the catalogue first (furniture per slot, finishes per m²,
  doors, fittings, radiators). The columns
  are worked out by `designWriteColumns` (`lib/api/designWrite.ts`) and the plan's locks checked by
  `refusedDesignChange`; **the server's generation job writes the design with the same two**
  (`lib/api/designJob.ts`), over the revision it started from (`baseRev`, then `baseRev + 1` for
  the check), its save id `job-<id>-design` / `job-<id>-review`, in one transaction with the job's
  stage — a design that moved on under it is never written over.
- **Column ownership** (§15).

**A product the catalogue has deleted** never refuses either save (`withGoneProducts`,
`lib/api/goneProducts.ts`). It stays in the project at the price the project's row last had for it
(the server's own figure, never the one just sent; 0 when the row never had it, as with a restored
version), with `store: null`: no store sells it, so the checkout leaves it out of every order and
counts it as an item with no partner. Both answers name these products in `gone`. The design's save
helper hands them to the banner (`reportGone`), which shows one notice (`goneProductsText`) until
it is closed or another product goes; the calculator's does not yet
([known gaps](#18-known-gaps)).

**The write itself.**
- One `UPDATE … SET rev = rev + 1, save_id = saveId WHERE id AND rev = <the revision read>
  RETURNING id`. Forced saves use the same condition, so two saves racing each other cannot
  interleave; no row returned is a 409 (`PROJECT_CHANGED`). (Postgres reports the rows a
  statement matched, so an identical write still counts as written.)
- The answer carries `rev: <read> + 1`, never a re-read that could pick up somebody else's
  later write.

### Renaming, deleting, the profile

- `PATCH /api/projects/[id]` renames (`renameProjectSchema`).
- `DELETE /api/projects/[id]` (the owner, or admin) removes the row and its renders' files (from
  storage — [uploads.md](uploads.md)). An
  ordered project is refused (`PROJECT_HAS_ORDERS`), and so is one with an order or a booking that
  is neither done nor cancelled (`PROJECT_IN_WORK` — a brigade booked from the project does not
  change its status); the row is locked while its orders are read. Admin may delete either.
  `DeleteProjectButton` also forgets the browser's caches of it.
- The profile, the project page (`ProjectDetail`) and the hubs open a project with plain links
  to its entry. `OpenIn3dButton` and `CalculateCostsButton` are links now, not store operations.
- **The profile (`app/(main)/profile/page.tsx`) is in the hubs' frame** (`HubShell`,
  `components/projects/hub/HubShell.tsx` — the sidebar, the breadcrumb title, `ProjectThumbnail`,
  `RoundLink`, `CARD_FRAME`): the account at the head of the sidebar (a link to its details)
  and five lists — every project (`loadHubProjects`, whichever product; round links to both
  hubs, the three figures — projects, m², the planned total — and the cards, each opening the
  project's page, its "…" offering both halves), the renders (`HubRenders`), the orders by
  project (`HubOrders`), the furniture uploaded (`HubModels`, `?view=models`) and the person's
  own details (`?view=account`, `ProfileForm`: name, phone, default delivery address —
  [auth-and-roles.md](auth-and-roles.md#a-persons-own-details-profileviewaccount)). The
  profile's layout sets no width: the profile is full width, a project's page
  (`/profile/projects/[id]`) its own column.
- `GET /api/projects` (the five fields the booking dialogue lists) and `GET /api/projects/[id]`
  read projects back (the caller's own).

### The project page (`components/projects/ProjectDetail.tsx`, `FoldSection.tsx`)

`/profile/projects/[id]`, `/admin/projects/[id]` and a brigade's `/partner/projects/[id]` share
`ProjectDetail`: the title on its
own line with the action buttons under it (side by side, the buttons squeezed the name into a
column of words), then the blocks in a fixed order — layout · rooms, the calculator's sheet,
the 3D design's budget (each the read-only `BudgetSheet` of that journey as it was left, with
every edit showing what was there before it — `loadProjectSheets`; a renovation designed first
has no calculator sheet of its own, its materials and labour are the design's), photos &
renders (the `renders` slot), orders (the `orders` slot), and last the breakdown. Each block is
a `FoldSection` (client; the title row toggles, + / − in the corner, open by default): the
layout is always open, a sheet with no lines is not rendered, the design's sheet starts folded
when there is a calculator sheet above it, and the renders and orders fold when empty.
`ProjectRenders` and `ProjectOrders` render their own `FoldSection`, so a page passes them in
whole — the admin's project page passes `ProjectOrdersReview` instead, where the orders agent
confirms each store's order, and the orders block carries the `#orders` anchor its "orders to
confirm" button jumps to ([marketplace.md](marketplace.md#order-review-the-platform-confirms-every-store-order)). A `viewer` slot, under the figures, takes
`ProjectViewer` on the brigade's page — the 2D plan, the 3D model and the walk-through, to look
at only ([partners-and-admin.md](partners-and-admin.md)). The project page's plan, like the hubs' and the profile's cards, is `PlanDrawing`
(`components/projects/PlanDrawing.tsx`, client canvas): the PDF export's sheet
(`components/plan/sheet.ts`) cut down to the walls, the rooms, the doors and windows, each room's
area inside it (`drawRoomLabel`'s `areaOnly`) and the dimension chains outside the walls — no
names, furniture or fittings. It takes the plan when it has rooms, otherwise the calculator's
rooms at their `x`/`z` (`planFromCalculatorRooms`), gives either walls (`ensureWalls`), and fills
its parent, redrawing on resize; `bare` (the hubs' small tiles) is the walls alone. `PlanSketch`
(static SVG, names and areas) is left only on the calculator's plan-upload step, where no image
of the uploaded plan is on file.

## 11. Where a project opens (`lib/flow/resume.ts`, pure, `tests/unit/flow/resume.test.ts`)

The entry pages (`app/(main)/<journey>/[id]/page.tsx`) redirect to the step the project reopens
on: **the page last open (`at`) when it can still be shown**, else the nearest one that can,
looking back before forward in the project's own order.

- **`calculatorResumeStep`** — no home state yet: step 1. Not calculated: the way in and the plan
  only (the plan when there is a board). Calculated: steps 1–2 are shut, so 3 at least, and never
  beyond how far the journey got (`step`).
- **`designResumeStep`** — works in the design's walking order (`designStepOrder`: a renovation
  walks `1, 2, 4, 5, 6, 3, 7, 8`; a green frame, a design-only project or one with no home state
  yet walks `1…8`). Generated (with rooms): the studio or
  after. Not generated: never the studio or past it; nothing after step 1 before step 1 is
  answered (`modeChosen`); a flat drawn in the calculator has 1–2 shut; the technical step and
  the style test need rooms. A flat laid out and then emptied of every room counts as not laid
  out. `at` is trusted (the design records `step` only on its "next" buttons, so a flat left
  half drawn has `step` 1 and `at` 2). **A flat the server is generating** is not laid out until
  its check is written (the design stage writes it with `generated` false), so a project opened
  meanwhile reopens on the style step, which finds the job and waits on it; the check's write sets
  `generated`, `step` 5 and `at` 5, and the project then opens in the studio.

The design entry also carries a calculation in first when it has to (§15). **`step` only moves
forward** — `StepIndicator` records a step only when the page really has it to show and only when
it is further on; the design records on its "next" buttons. `at` is where the person *was*.

## 12. Locks, and why there is no "start over"

- **The hinge says so first** (`components/flow/HingeDialog.tsx`). Both "გამოთვლის დაწყება" and
  "დიზაინის გენერაცია" open it: the warning that the plan is settled from here — what to check
  (the home's condition, the rooms, the walls, doors and windows, the technical points) and that
  the steps before will be shut, a new project being the way to start again. "Continue" saves the
  half (a draft) and goes through the hinge. Nothing is paid there: the per-m² fee each half used
  to pay is gone, and the person's plan decides what they may do
  ([subscriptions.md](subscriptions.md)). The page mounts the dialogue only while it is open, so
  every press starts from the warning.
- **Calculator.** "გამოთვლის დაწყება" on the plan step sets `calculated`, which shuts steps 1–2
  (padlocks in the strip — `StepStrip.lockedBefore`, tooltip `flow.lockedStepCalculator` — and
  `CalculatorFlowGuard` sends a typed URL onward). Redrawing the rooms or changing the home state
  would pull the ground out from under every quantity and pick made since.
- **Design.** Once `generated` (and the flat has rooms), every step before the studio is shut; a
  renovation does its technical setup in the studio (its Technical section) and the finishes are
  every project's Materials section — neither is a step of the strip, and a page for either stands
  where the studio does (`walkedStep`). A renovation walks six steps (Plan · Existing home · Style ·
  3D design · Budget · Brigade), a finished home or a design only seven (Technical after Existing
  home). Gone on to the brigade, the studio opens as a view (`handedOver`, [studio.md](design-studio/studio.md)). A flat drawn
  in the calculator (`planFromCalculator`) has its steps 1–2 shut (`flow.lockedStepPlan`).
  Nothing after step 1 opens before step 1 is answered, and once the flat has rooms and the
  journey is past step 1, `DesignFlowGuard` sends step 1 on to the recorded step
  (`components/flow/FlowGuard.tsx`).
- **There is no "start over" (removed 26 September 2026).** The strip had a "თავიდან დაწყება"
  that emptied this half of this project. It lost worked-out calculations and designs to one
  click, and a person who wants to start again can simply make a new project — every project
  is kept. Removed with it: `StartOverButton`, the calculator's `startOver()` and `startedOver`
  flag, the design's "kept" versions (`DesignVersion.kept`) and their strings. What remains:
  - before the hinge, the steps are open to each other (redraw, re-upload, change the answers)
    — in the design, within the limits of `DesignFlowGuard` above;
  - the studio's **versions** — version 01 is the flat as the studio first found it, and
    restoring one keeps the present as a version first;
  - the studio's eraser button, now labelled **"ოთახების დაცლა" / "Empty the rooms"**
    (`build.emptyRooms`). It empties furniture, fittings and chosen finishes and keeps the
    flat; it is undoable and version 01 stays. It used to say "თავიდან დაწყება" too;
  - the "add a plan" link on an empty design step (`design.addPlan`, formerly `design.startOver`).

## 13. The calculator's six steps

Moved to [calculator.md](calculator.md#the-six-steps): the steps and their paths, steps 1–2,
step 4's floor and wall for every room (`lib/design/finishes/roomFinishes.ts`), per-room quantities
on both sides, and where the finishes go.

## 14. The design's ways in (step 1)

Moved to [design-studio/overview.md](design-studio/overview.md#step-1-the-ways-in-appmaindesignidstartpagetsx):
the mode (not preselected), the home state's three columns, the empty start, `?way=`.

## 15. One project, both halves

A calculation and a 3D design of the same flat are one row — the project, made before either
was started. Each half is saved by its own journey only (the design save no longer carries the
calculator's picks); ordering does not fork a project either ([marketplace.md](marketplace.md):
`mergeLines` unites the halves at checkout).

**Each half owns its shared columns.** Once the calculation exists it owns `homeState`, `rooms`
and `totalM2`; the design writes them only in a project designed first, and writes `mode` unless
the calculation is worked out (so also when there is none) — when it is, the design's save
forces `scene.mode` to `full`. Every non-pending calculator save writes `mode: 'full'`, and when
the row has a design it turns that design into a renovation in place (`scene.mode` → `full`,
with `jsonb_set`), counted as a write to the design (`designRev + 1`). A calculation still on its first step (no home state, no rooms) never blanks
a design's home state or rooms. The studio prices against the calculation's home state
(synced whenever it opens).

**Open in the calculator** (a project designed first — a hub card's menu, the calculator hub's
"from a 3D design" tile, the profile's `CalculateCostsButton`, all links to `/calculator/<id>`):
`loadCalculatorHalf` opens it with the plan's rooms and the same id, so the estimate lands in
the same row. A renovation + design with rooms chose its home state in the studio: it opens
calculated, on the materials step. A design-only project, or a renovation with no rooms yet,
opens on step 1. The studio's products come along as picks (`picksFromScene`: furniture per
room, each room's floor and walls per room — the style's own products the flat was generated in
as much as chosen ones, so the estimate buys the floors and walls the design shows) so nothing
is chosen twice.

**Create / open in 3D** (the calculator summary's "ნახე ბინა 3D-ში" / "ნახე 3D-ში", a hub card,
`OpenIn3dButton`, the design hub's "from a calculation" tile) all go to the design's entry
(`/design/<id>`). The entry calls `handOffToDesign` → `designStore.startFromCalculator` only when
the link says `?from=calculator` (the calculator's summary is the one that does) or the row has
no design plan yet; a hub card or `OpenIn3dButton` on a project that already has a design
simply resumes it, carrying no picks. The handoff:

- **A design the project already has is kept**, whatever has happened to it — its plan and
  walls, rooms added or split in the studio, furniture, fittings, finishes, versions. It becomes
  a renovation (`mode: 'full'`, `modeChosen: true`, `emptyStart: false`) with the calculation's
  home state and floor/ceiling choices (merged into `plan.technical.choices`), lands where it
  was when it was not generated yet, and the calculator's picks are put into it: applied by the studio once the catalogue is in
  (`pendingPicks` → `applyPendingPicks`: the furniture, the floors and walls, and the doors,
  windows, radiators and fittings for the whole flat — `applyBoardPicks`) when it is laid out, by
  the generation when it is not. A pick the room already holds is not placed twice
  (`placeFurniturePicks` counts per room and product — a pick moved to another room counts for the
  room it was picked for, `pickedFor`): the piece it holds becomes the person's own there and then
  (`origin: 'calculator'`, pinned), even where the style had laid that very product by itself. Put into a flat already laid out, a pick that has no place
  is left out as at generation (`generation.unplacedPicks` is rewritten), but nothing of the
  person's flat is swapped or taken out for it — only what was placed off a piece it replaced moves.
- **An empty design** is laid out from the calculation: the calculator's drawing — dressed in
  its whole-flat picks as the calculation priced it (`boardWithPicks`: its doors, windows and
  radiators in the products chosen for them), with its technical points and its fittings — or
  typed rooms as rectangles, `mode: 'full'`, the home state, the choices, the picks, landing on
  the **style step** with steps 1–2 shut (`planFromCalculator`).
- **The calculation's own copy that was never laid out** (`planFromCalculator`, not generated,
  nothing placed) is rebuilt from the calculation as it is now, keeping the technical points whose
  rooms survive and the versions — its plan steps are shut, so a room added in the calculator
  since could never reach it otherwise.
- **What was ticked off the calculation is off the design's budget too**, and what the flat already has
  (`plan.technical.existing`, with `worksWithReplaced`) goes with it. Ticks follow the element: a door's,
  a fitting's or a radiator's by its id — or by its kind, where the design has one the calculation did not
  and every one of that kind was off — and a line is off only when everything on it was
  (`carryTicks.ts`); a material's or a trade's keeps its key; a piece of furniture or another pick
  travels on the picks (`CalculatorPicks.furniture[].out`, `outProductIds`) and is ticked off once it is
  placed (`pickEdits`). It holds through generation, in the browser and in the server's job
  (`carriedEdits`). Onto a design already there the ticks are **added** to its own: nothing the design
  has off is put back, so a line ticked on again in the calculator is ticked on by hand in the design.
- **A quantity changed on the calculation's sheet is changed on the design's** (`carriedQuantities`,
  `quantitiesFromCalculator`), over a figure the design had on the same line. A material, a trade's labour
  and a finish keep the figure itself, whatever the design works the line out to be. A line of doors,
  fittings or radiators keeps the *difference* the person made, on the line that holds those elements now:
  18 sockets of 20 are 26 of the design's 28. Furniture is a line a piece there: more than are placed is
  bought on the first piece's line, fewer leaves the last ones standing and not bought (`spread`,
  `pickEdits`). Left behind: a made-to-measure kitchen's figure (the design measures it), and a line
  counted in another unit in the design (a window estimated by the m², then bought by the piece).
- The handoff marks the design dirty, so it is written at once. A calculation with no rooms or
  home state yet has nothing to carry: the entry sends it back to the calculator.
- On `generate`, `placeFurniturePicks` puts each furniture pick into its room's slot of the same
  kind the way the matcher gives a slot a product (`placeFitting`): where the real product belongs
  (its back on the slot's wall, a nightstand beside the real bed), inside the room, clear of the
  other pieces, the windows, a door's way and the floor the layout kept clear (the radiators'
  strips, the columns); what the engine placed off the piece (the nightstands, the coffee table) is
  measured again off it, and what hangs over it is hung again for it (`placement.above`: the TV onto
  a picked TV unit's top, `rehung`). When the slot cannot take it, or the room has no such slot, a
  free spot is looked for with the product's own size (`placeAdditional`). Slot and spot are tried
  keeping a door's way and that floor clear first, and only then by the room and the pieces alone —
  the matcher's careful pass before its careless one. A shop's kitchen unit picked for the run is a
  unit at its own size, its back on the run's wall, tested like any floor piece (the matcher leaves
  a run out of the test because the layout sizes one made to measure to fit; `fitPick` tests the
  unit as the fridge beside it is tested), and the wall cabinets over the run it took come down, as
  the matcher hangs none over a shop's unit (`cabinetsOver`); a kitchen maker's material makes the
  run made to measure in it (`asPlacedKitchen`, as the matcher and the studio's swap do). A pick
  sold by the piece is placed as many times as it was picked (four chairs, four chairs;
  `picksFromCalculator`). A pick is never swapped for another product nor resized, and never
  stands out of its room or in another piece: one that fits neither its slot nor its spot is tried,
  in Nini's order (decision 13), elsewhere in its room, then with the room's secondary pieces moved,
  made smaller or taken out for it, then in another room of the same type (marked `pickedFor`), and
  else left out of the 3D — kept in `generation.unplacedPicks`, listed in the studio, and still in
  the calculation's list and summary ([layout-and-matching.md](design-studio/layout-and-matching.md#a-calculator-pick-that-fits-nowhere-placefurniturepicks-libdesignpickfitts)).
  Fixtures picked in the catalogue
  (a toilet, a pendant) take every slot of their kind, each stood in its slot the same way (else
  elsewhere in that room; a room with no place keeps the style's piece); `applyFinishPicks` lays each room's floor
  and walls on their surface — walls chosen one by one on those walls, a floor two products
  share in both by their shares — the mouldings round every room, and a whole-flat finish (from
  before) by wetness. The wiring keeps the calculation's rooms wired by hand whole and wires the
  rest by the standards plus the furniture (`suggestElectrical`), and `applyBoardPicks` puts the
  whole-flat doors, windows, radiators and fittings on again **as the catalogue's products** —
  the board handed over knows the product but not its shop (a calculator pick records none),
  and a door with no shop was ordered from nobody and left its shop's basket, and its free
  delivery, short of the calculation's. Everything the person chose is `origin: 'calculator'`;
  the matcher's own picks `style`; swaps in the studio `studio` — and a studio choice always
  outranks a calculator one (a floor or a wall; a door or a fitting has no such mark yet —
  [calculator.md](calculator.md#known-gaps)).
- **The design made so is the calculation plus its furniture**: its budget has the
  calculation's lines, line for line, and the furniture with what it brings — its lamps, its
  sockets and their wiring, and the shops' free delivery its baskets reach
  ([budget.md](budget.md)).

A project with both halves: the calculator's summary reads the design as it was when the
calculator was opened (the row's snapshot); two tabs do not update each other live — the second
to save gets the conflict banner.

## 16. Tests, and checking by hand

- **Unit** (`tests/unit/flow/`): `resume`, `projectSync` (lines, pruning, quota),
  `openProject` (cache vs row, design-first, handoff), `owner`,
  `saveHelpers` (base revision, save ids, clean-after-save, the kept versions),
  `autosaveSignature`.
- **Calculator** (`tests/unit/design/roomFinishes.test.ts`, `tests/unit/store/calculatorStore.test.ts`):
  per-room picks, quantities, groups, the migration of old picks, the board's finishes, a copy
  of another version discarded, re-counting on room changes.
- **Handoff** (`tests/unit/design/fromCalculator.test.ts`): a room's finish lands on its surface
  only; a split floor survives a new layout; a furniture pick stands in its slot at its real size,
  moves to a free spot when its slot cannot take it, and is left out where it fits nowhere; a shop's
  kitchen unit, the TV on a picked unit, a pick's quantity; `tests/unit/design/pickFit.test.ts` for
  Nini's order (decision 13: another place in the room, the room's pieces making way, another room
  of its type, left out and listed).
- **Rows** (`tests/unit/projects/saved.test.ts`): `projectKind`, `calculatorProgress` (seven-step
  progress), `picksFromScene`; `tests/unit/projects/checkoutParts.test.ts` for the checkout's
  summary of each half.
- **Design store** (`tests/unit/store/designStore.test.ts`): the empty start (§14), carry,
  swap and paint.
- **Integration** (`tests/integration/save-routes.test.ts`): sign-in and ownership, conflicts,
  own-unconfirmed saves, the racing write, column ownership, per-room quantities on the server,
  create and rename. `tests/integration/design-job.test.ts`: the server's generation
  job's writes over their revisions, a design changed under it, a dead job settled;
  `tests/unit/design/generationJob.test.ts`: what the style page does with a job, also on opening
  the project again.
- **e2e** (`e2e/design-studio.spec.ts`): registers an account, makes a project from the hub and
  checks it reopens where it was left (needs the DB; not in CI).

**By hand** (the user's own `pnpm dev` on :3000 can serve stale API routes after a long pause —
verify on a second server, `NEXT_DIST_DIR=.next-build pnpm exec next dev -p 3100` (the user
keeps this as a launch configuration in `.claude/launch.json`, which is git-ignored and not in
the repository), and remove `.next-build` afterwards; never build over :3000):

- *A conflict*: `UPDATE projects SET calculator_rev = calculator_rev + 1 WHERE id = …` in the
  local database (`psql renovate_ge`),
  then edit in the browser — the banner appears; "keep mine" writes at the next revision, "load
  the latest" writes nothing.
- *Reopening from the server*: remove the project's keys (`localStorage` keys ending `:<id>`)
  and open `/calculator/<id>` — it must come back exactly, on the page left.
- *The handoff*: calculate, "see it in 3D" (style step, `planFromCalculator`), generate, then
  "see it in 3D" again from the summary — the studio, with the same furniture and versions.
- *A generation with the page closed*: on a TEST project (a key on the server), "generate", wait
  for the overlay, close the tab; `design_jobs` goes `designing` → `checking` → `done` and the
  project, opened again, lands in the studio furnished (`generation.reviewed` set). Opened while
  the job runs, it lands on the style step with the overlay on the job's stage.

## 17. Pitfalls already paid for

Each of these was a real bug found in review or by hand; don't undo the fix.

1. **The base revision must travel with the content.** In a shared sync line, one tab's save
   lent its revision to another tab's older copy, which then overwrote newer work.
2. **A save's answer can be lost** (the write landed, the reply did not): without save ids the
   retry was a "conflict" with the person's own work.
3. **Forced saves still need `WHERE rev =`**, and the answer's revision is `read + 1`, not a
   re-read — two racing saves otherwise interleave, or report somebody else's revision.
4. **A browser copy that names no revision is not current**, even when it looks it.
5. **A hub restored by Back has an old list**: pruning must never drop an id newer than the
   newest listed, or a project just made loses its unsaved work.
6. **Mark dirty before checking the session**, or an edit made while the session reads as
   unauthenticated is never saved.
7. **A signature back to the saved one is clean** — or undoing an edit leaves the half dirty for
   ever, and the cache wins over newer work from another tab.
8. **Eviction respects work**: never a dirty cache, never the project being written, and a write
   that still does not fit drops the stale key.
9. **`calculatorPicks` are derived, not saved to the row** — the browser's cache keeps a copy,
   so the cache path must re-derive them too.
10. **The calculation's own never-generated copy is rebuilt**, the person's design is kept — or
    rooms added in the calculator never reach 3D (its plan steps are shut).
11. **A project designed first, opened in the calculator, writes nothing** — and counts as a
    renovation only when it has rooms.
12. **A project that is gone stops saving** (`gone`), rather than retrying for ever.
13. **The design's `?way=` applies only to a project with no drawing** — or a link carrying one
    could wipe a drawing (the hub sends none now; step 1 still reads it).
14. **Start over was removed** (§12) — it emptied worked-out halves; don't bring it back without
    the user asking.
15. **Quantities are computed by one function on both sides** (`roomFinishQuantity`) — the
    server's old per-room rule (integer m², no waste on wall tiles, 0.16 L/m² of paint) disagreed
    with what the page showed.

## 18. Known gaps

- Two tabs on one project do not update each other live; the second to save gets the conflict
  banner. The calculator's summary reads the design as it was when the calculator was opened.
- Projects saved before September 2026 by the old autosave ("one draft per flat") are still in
  the profiles and hubs, named after the date or "my project"; they are deleted one by one.
- A project made on a hub and never touched stays until deleted.
- The calculator's own gaps (studio rooms taking one floor, whole-room finishes only, wall
  areas counted unlike the studio's) are in [calculator.md](calculator.md#known-gaps).
- The design's version 01 and "empty the rooms" are the only ways back inside a project; there is
  no project-level undo across sessions beyond the versions.
- **What a calculator pick leaves behind when it moves.** A pick that fits only away from its slot
  leaves what belonged to the slot where it was: what hangs over it (the TV, a print), a rug laid
  under it (`placement.type: 'under'` — only `relative` pieces are measured again) and the joinery
  built for the piece it replaced (a basin's vanity, a WC's box: picks are put in after
  `fitBathrooms` / `fitHall` / `fitWardrobes`). A shop's kitchen unit that fits nowhere (nearly all
  wider than their run) is left out of the 3D, the run staying made to measure.
- **Picks applied in the studio make less room.** `applyPendingPicks` puts picks into a laid-out
  flat without Nini's second step (the room's own pieces moved, made smaller or taken out — the flat
  is the person's, and `sceneGuard` refuses a save that swaps or removes their pieces on a plan
  without the catalogue), and what was placed off a piece a pick replaced that cannot be moved stays
  in its way. A pick may still stand on a door's clear floor or a radiator's strip where only the
  last pass has a place for it ([layout-and-matching.md](design-studio/layout-and-matching.md#known-gaps)).
