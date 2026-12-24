# Design studio: overview

The 3D design product (`/design`): one guided eight-step journey from a floor plan to a
furnished, priced flat built from real products, and the team to build it. This document is the
map of the studio — the steps, the modes, the pipeline, what state lives where — and points to
the detailed documents. Read it first for any task under `app/(main)/design/`, `lib/design/`,
`lib/design3d/`, `store/designStore.ts` or `store/design/`.

| Detailed document | Covers |
|---|---|
| [plan-board.md](plan-board.md) | walls ⇄ rooms, studios (split rooms), the 2D board (`PlanEditor`), snapping, room moves, dimension chains, the plan PDF |
| [plan-reading.md](plan-reading.md) | uploading a plan: images and PDFs, the CV parser, the Claude reader + solver, door inference |
| [layout-and-matching.md](layout-and-matching.md) | archetypes and room programs, the automatic layout, matching products to slots, fit checks, tight passages |
| [studio.md](studio.md) | the build mode page (steps 5–6): trays, shelf, catalogue modal, carrying, dragging, direct manipulation, photos |
| [3d-engine.md](3d-engine.md) | `lib/design3d/` + `Viewer3D`: scene building, wall geometry, model loading, lighting, the Three.js gotchas |
| [finishes.md](finishes.md) | floor and wall finishes, the paint brush (strips and square metres), zones, skirting and cornices, the shelf's style and colour filters and the finishes catalogue, how a partner adds a finish |
| [technical-and-fittings.md](technical-and-fittings.md) | technical points, sockets/switches/lights, radiators, doors and windows as products |
| [../budget.md](../budget.md) | the budget (step 7): `priceScene`, lines, ticks, baskets, kitchens, trades |
| [../project-flow.md](../project-flow.md) | the project around it: hubs, gate, autosave, resume, locks, the calculator → 3D handoff |

## The steps

Eight step numbers, which never change (a saved project and every URL name them), walked in an
order that depends on the home (`lib/design/steps.ts`): a renovation walks **Plan · Existing home ·
Style · 3D design · Budget · Brigade** — its technical setup is the studio's Technical section, and
the budget waits until its checks are done — and a finished home (green frame) or a design only
walks **Plan · Existing home · Technical · Style · 3D design · Budget · Brigade**. The finishes are
the studio's Materials section in every project. A step the strip does not show stands where the
studio does (`walkedStep`).

| # | Path (`app/(main)/design/[id]/…`) | What | Main code |
|---|---|---|---|
| 1 | `start/` | upload a plan or start on a blank sheet; wall defaults; *design only* or *renovation + design* (and the home state); or an empty start | `PlanUploadCard`, `HomeStateSelector`, [project-flow.md §14](../project-flow.md) |
| 2 | `plan/` | the existing house on the 2D board: walls, rooms, doors, windows, columns, beams | `PlanWorkspace`, `ElementInspector`, `RoomsPanel` — [plan-board.md](plan-board.md) |
| 3 | `technical/` | (a finished home or a design only; a renovation's is the studio's Technical section) technical points on the board; one button for the automatic placement and the radiators, the works, how it is done and what the flat already has as checks in a modal that going on opens | `lib/design/technical/technical.ts`, `existing.ts`, `radiators.ts`, `TechnicalChecks` — [technical-and-fittings.md](technical-and-fittings.md) |
| 4 | `style/` | the five-question style test (or a direct pick), budget, **generate** — after the warning | `StyleQuiz`, `StylePicker`, `HingeDialog`, `GenerationOverlay`, `designStore.generate` |
| 5 | `studio/` | the 3D studio in build mode: furniture, lighting, technical, materials; a view once the design has gone to the brigade (`handedOver`) | [studio.md](studio.md) |
| 6 | `studio/?tool=finishes` | (the studio's Materials section, not in the strip) materials on rooms, single walls, strips, square metres, floor zones | [finishes.md](finishes.md) |
| 7 | `summary/` | the budget: materials + products + labour, a quantity on every line; checkout; plan PDF | [../budget.md](../budget.md), [../marketplace.md](../marketplace.md) |
| 8 | `workers/` | the flat as the brigade sees it (`ProjectViewer`), the trades the budget needs and the brigades that cover them; booking | `lib/design/budget/trades.ts`, `BookingDialog` — [../marketplace.md](../marketplace.md) |

`app/(main)/design/page.tsx` is the hub (`ProjectHub`), `[id]/layout.tsx` the owner check →
`ProjectGate` + `DesignAutosave`, `[id]/page.tsx` the entry that resumes (and carries a
calculation in). The strip is `components/design/DesignSteps.tsx`; step URLs come from
`designStepHref` / `designEntryHref` in `lib/design/steps.ts`, never by hand.

## Where the state lives

- `store/designStore.ts` (zustand, persisted per project as `renovate-design:<id>`): the plan
  (`FloorPlan`: rooms, walls, columns, beams, technical), the scene (`DesignScene`: items,
  finishes, electrical, style profile, excluded/quantities), versions, undo history, progress
  (`step`, `at`, `generated`, `modeChosen`, …) and the carry state. The same factory makes the
  calculator's drawing board. The file puts the store together (`commit`, persistence, the hooks);
  its parts are in `store/design/`:

  | File | What it holds |
  |---|---|
  | `state.ts`, `actions.ts` | the state's shape and what it starts as; every action's signature, an interface per slice |
  | `journey.ts` | the mode and the empty start, the project, opening a saved one, `step` / `at`, `reset`, `scene()` |
  | `generation.ts` | the style, `generate`, `startEmpty`, `clearDesign`, `startFromCalculator`, `applyPendingPicks` |
  | `plan.ts`, `rooms.ts`, `openings.ts` | the plan taken in or edited, walls, columns, beams; rooms; doors, windows, railings |
  | `technical.ts`, `electrical.ts` | technical points, radiators, equipment, works; fittings and the placement by the standards |
  | `items.ts`, `carry.ts`, `kitchen.ts`, `decor.ts` | furniture in place; the piece on the pointer and swaps; the made-to-measure kitchen; wall decor and fitted joinery |
  | `finishes.ts`, `budget.ts`, `selection.ts`, `versions.ts` | finishes and zones; ticks and quantities; what is picked out; undo, redo, kept versions |
  | `reconcile.ts`, `carryState.ts`, `joinery.ts`, `context.ts`, `persisted.ts` | shared by the slices: a plan edit carried through to what stands on it, the flat without the carried piece, joinery's face and links, what a slice is given (`set`, `get`, `commit`) and `uid`, the browser copy's schema |

  A slice is a function of the context that returns its actions. It goes through `commit` for
  anything undo should take back, and never imports `store/designStore.ts` (that would be a cycle).
- Domain types are plain JSON in `lib/design/types.ts` and round-trip into `projects.plan` /
  `projects.scene` / `projects.versions` ([data-model.md](../data-model.md)).
- The catalogue is fetched once a page (`hooks/useDesignCatalog.ts` ← `GET /api/design/catalog`,
  packed by `lib/design/products/catalogWire.ts`, a 304 when the browser's copy is current) and matched on
  the client.
- Saving: `store/saveDesign.ts` → `POST /api/design/projects`, which reprices every product
  line from the catalogue ([project-flow.md §10](../project-flow.md)).

## The pipeline (`lib/design/` + `lib/design3d/`)

```
upload image or PDF (step 1) ─ plan-reading.md
  → parse-plan (Claude + the drawing's ink: aiPlan → planInk → planSolver → planGrid,
    a FloorPlan with its walls, separators and the drawn doors)   or, without a key,
    planImage (File → RGBA ≤1100 px) → planParser (deskew, threshold, watershed, outlines)
    → planGeometry         polygons → metric FloorPlan; doors inferred (deriveOpenings)
  → walls.ts               ensureWalls (wallsFromRooms for polygons) / roomsFromWalls: walls are lines, rooms their faces
  → /design/<id>/plan      the board: confirm and edit walls, rooms, openings ─ plan-board.md
  → technical step         points, works, what the flat already has ─ technical-and-fittings.md
  → style step → generate  generateScene: autoLayout (slots) → matcher (real products) ─ layout-and-matching.md;
                           with the AI designer a server job (designJob) runs it ─ decor.md
  → studio                 Viewer3D composes buildRoomShells + syncPlacedItems + buildElectrical
                           + buildRadiators (lib/design3d) ─ 3d-engine.md; manipulate.ts for
                           everything a person moves ─ studio.md
  → pricing.ts             priceScene → BudgetLine[] → baskets per store ─ ../budget.md
```

## The four styles

The ids are defined once in `lib/design/styles.ts` and referenced everywhere (DB tags, 3D
materials, UI); the names and blurbs are dictionary keys (`lib/i18n/ka.ts` and the others):

| id | ka | Palette signature |
|---|---|---|
| `modern` | თანამედროვე | matte white/graphite, chrome, glass, large-format tile |
| `scandinavian` | სკანდინავიური | light oak, off-white plaster, wool grey, soft pastel accents |
| `industrial` | ინდუსტრიული | exposed brick, black steel, cognac leather, concrete |
| `vintage` | ვინტაჟი | walnut, brass, deep velvet, patterned rug, rattan |

## Two modes

- `mode: 'design_only'` — the home is finished and only designed: the furniture and decor,
  every floor and wall the flat is shown in (the style's own products as much as chosen ones —
  a surface the person keeps is ticked off on the summary), delivery, and anything the person
  added (`origin: 'user'` sockets, doors, radiators…) are costed.
- `mode: 'full'` — also folds in bulk materials and labour from the existing calculator engine,
  and a 15 % contingency on those works (never on what is bought); the floors and walls are
  bought whatever the home state ([finishes.md](finishes.md), [../budget.md](../budget.md)). The
  calculator prices a calculation with this same function, so a design made from one is the
  calculation plus its furniture ([../calculator.md](../calculator.md)).

## Two products, two boards (`store/designStore.ts`, `hooks/useCalculatorPlan.ts`)

The design store is a factory over its localStorage key, and every project has two instances
of it — the studio's (`useDesignStore`) and the calculator's drawing board
(`useCalculatorPlanStore`); a drawing crosses between them only when the person asks. See
"Two boards" in `docs/project-flow.md`.

## The order of the eight steps depends on the home (`lib/design/steps.ts`)

A green frame — or a design-only project, or one whose home state is not chosen yet — is a
home that is finished: its technical step *records* what is already there, so it stays third,
right after the flat is drawn (`technicalComesFirst`). Every
other condition is a renovation, where the pipes, radiators and wiring follow the furniture:
there the technical step comes **after** the design, sixth, next to the budget it feeds (the
walking order is `1, 2, 4, 5, 6, 3, 7, 8`).
The step *numbers* never change (3 is always the technical step); what changes is the
position it is walked in. `designStepOrder` / `designStepPosition` / `nextStep` /
`previousStep` own it, `DesignSteps` renders the strip from it, and every page's `StepNav`
and `StepHeader` read their position and their neighbours from it rather than hard-coding a
number. `StageBrief` keys on the step, not the position.

## Step 1: the ways in (`app/(main)/design/[id]/start/page.tsx`)

**Step 1 asks before it assumes.** Nothing leaves the page until the one continue button at the
bottom. The plan is either an upload or a blank sheet (`planMode` `'upload' | 'scratch'`); a
blank plan is created on continue and the rooms are drawn on step 2. An uploaded plan waits in
page state: `PlanUploadCard` with `showContinue={false}` hands it over at once when Claude read
it, and on the CV fallback as soon as the entered area is valid, taking it back through `onReset`
when it is not (the calculator's step 1 uses the card the same way). A plan that came from a PDF
was rasterised first ([plan-reading.md](plan-reading.md)).

- **What do you need** is not preselected: *design only* or *renovation + design* (which reveals
  the home states, old renovation first, **none of them chosen** — `setMode` picks no home
  state) — `designStore.modeChosen`; the continue button refuses with a message until a plan and
  a mode exist, and for a renovation a home state ("ჯერ აირჩიე სახლის მდგომარეობა"). Each card lists what it covers
  (`modeDesignOnlyCovers` / `modeFullCovers`), and a chosen home state shows three columns —
  what is standing, what the estimate charges for, **what happens to the technical points** (a
  green frame records its sockets and pipes rather than pricing them). Keep that third column
  truthful if the phase gating changes.
- **The third card is an empty start** (`emptyStart`, `chooseEmptyStart`, `startEmpty`): the
  studio on the flat as drawn with every room empty — no layout, no furniture, the style's
  ordinary finishes, no style test, no technical step. Priced as `design_only`; `startEmpty` is
  the hinge like `generate` (`generated`, step 5, no versions, an empty history), and version 01
  is the empty flat. With rooms to open on, step 1 goes straight to the studio; a blank sheet is
  drawn on step 2 first.
- `?way=upload|draw` from a hub tile applies only while the project has no drawing.


## What the flat already has (`lib/design/plan/existing.ts`)

A green frame is wired, plumbed, heated and has its doors, and pricing it from the scene charged
for all of it — the scene describes the whole flat and cannot know what was already
standing. So the technical step asks, with ten ticks (`EXISTING_KEYS`: floor, wall, ceiling,
trim, openings, electrical, lighting, plumbing, heating, climate) stored on the plan as
`plan.technical.existing`. A green frame starts with openings, electrical, plumbing and
heating ticked (the team's definition: it still needs its paint, tiles, floors and ceiling),
everything else with nothing. `priceScene` leaves each ticked one out of the lines, the
baskets and the totals, and drops the phase that would redo it; the checklist shows for any `mode: 'full'` project,
because the person always knows better than the phase defaults.

## The style test

Five questions × four answers (`lib/design/styleQuiz.ts`, `components/design/StyleQuiz.tsx`),
each weighted towards a style; a tie goes to the strong lean of the first question answered —
the palette question, when it was answered. The result is `scene.styleProfile`; picking a plate
directly (`StylePicker`) marks `direct`.

## Generation, versions and undo

The store records a snapshot (plan, items, finishes, electrical, the style) before every change
(`commit`), so Ctrl+Z / Ctrl+Y walk `lib/design/history.ts` (80 deep).

- **A slider drag is one step.** While a range input is held down (`lib/design/historyGroup.ts`,
  a document listener — every slider takes part), the store's commits share one group: the first
  records the present, the rest only apply. A sweep of the rotation slider used to push about 360
  snapshots and with them every step before it. Arrow keys on a focused slider stay a step each.
- **The style is in the snapshot** and `setStyle` (the style and what it re-dresses) is one
  commit; a restored version's style comes back on undo.
- **Locks are the store's** (`placeItem`, `mirrorItem`, `removeItem` leave a locked piece alone —
  the 3D drag, the M key and the card's delete ignored the lock) and `lockItem` is an undoable
  edit; the 3D view does not lift a locked piece (a drag on it orbits).
- **Version 01 is never pushed out** (`capVersions`): the cap keeps the baseline and the newest
  others. Slicing the newest dropped it at the thirteenth version, and `ensureExistingVersion`
  then took a new baseline and wiped the undo history.
- `resizeRoom`'s path for a plan without walls copies the rooms before `deriveOpenings`, which
  rewrites openings in place — it changed the rooms the history held.
- Still outside the history (R1 in [the audit checklist](../audit-checklist.md)): about twenty
  plain-`set` actions (`setWorks`, `setExisting`, `applyPendingPicks`, `setBudget`, the
  `ensure*` passes); an undo after one of them takes the state back past it.

**Before it, the warning.** "დიზაინის გენერაცია" opens `HingeDialog` (`components/flow/`):
after generation the plan steps are shut, so the rooms, the walls, doors and windows and the
technical points are checked now; "continue" puts the budget into the design and saves it (a
draft), and the style step generates and plays the overlay. Nothing is paid here — the plan decides what the
studio then lets the person change ([subscriptions.md](../subscriptions.md)); a design that paid
the old per-m² fee still shows it under its total (`FeePaidNote`).

**One function lays the flat out: `generateScene`** (`lib/design/designer/generateScene.ts`, pure and
isomorphic) — the partitions the app adds first (`withGeneratedPartitions`: the entrance screen, an
en-suite's lobby), each studio's line where it is the app's to place (`composeStudios`: the studio
laid out as one space, the kitchen by the water and off the front door — written onto the plan the
generation returns; [layout-and-matching.md](layout-and-matching.md)), the layout engine's slots, the products matched to them, the style's floors and
walls, the calculation's picks, the fittings and openings as products, the designer's decor and the
tidy-up. The store's `generate(catalog, proposal, seed?)` runs it in the browser (the engine's flat,
no key) and the server's generation job runs it on the server (the AI designer's flat), so the two
make the same flat from the same seed.

**Generating is the journey's hinge, not an undoable edit.** `generate` (called by the style
step) does not go through `commit`: it clears `versions` and the history itself and sets
`generated`. One Ctrl+Z in the
studio used to undo the whole layout and leave every room bare — and, coming from the
calculator, carry on into the walls drawn there, because `startFromCalculator` kept the
versions of whatever was in the studio before and the baseline only ran when none existed.
The new layout becomes version 01, with its furniture, when the studio next opens (below).
**The studio opens on the whole flat.** `focusRoomId` is both the room picked out on the 2D
boards of steps 2 and 3 (`RoomsPanel`, `PlanWorkspace`) and the room the studio shows alone, so
a room clicked on the plan used to carry through the style test into the studio, which showed
the new layout one room at a time. `generate` clears it (and the board's room selection), and
the studio page clears it whenever it opens; a room chosen in the studio stays chosen between
its furniture and its finishes, which are the same page.
**With the AI designer** (a key on the server) the flat is generated **on the server, as a job**
(`lib/api/designJob.ts`, `design_jobs`): the style page saves the design and starts it, the
designer's proposal is laid out by `generateScene` with the job's seed — the designer's product
picks, floors, walls and wall decor where they fit, the run recorded in `scene.generation` — and
written, then checked room by room in a second invocation and written laid out. The page only waits:
it asks after the job every few seconds, the overlay showing its real stage, and when it is done
reads the design from the server and opens the studio. Closing the page or losing the connection
stops none of it — the project opens on the style page while the job runs (and waits on it again)
and in the studio once it is done ([decor.md](decor.md#the-ai-designer)); while it runs no other
save of the design is taken (409 `DESIGN_GENERATING` — [project-flow.md](../project-flow.md#10-saving)).
Without a key the page lays the flat out with the engine as before; when a job cannot start or
comes to nothing (on the visit waiting on it — a later visit waits for the press), the engine lays
it out and the overlay says the AI designer could not, and why.
**Generating twice gives two flats**: each `generate` draws a fresh seed, so the placement, the
decor, the products and the floors and walls vary between the good options
([layout-and-matching.md](layout-and-matching.md#generating-is-random)); nothing else is random.
Each room draws each of those from a stream of its own, keyed by the stage and the room
(`rngStreams`, `roomStreams` in `lib/design/layout/random.ts`) — and each half of a studio its layout and
its products from one keyed by the half too (`layout:<studio>:p0`) — so a change in one room (or
one half) leaves every other room's draw as it was; what still reads across rooms (a product used in a room before drawn
less often, the budget level, the flat's one floor from its lead room, the washer's fallback room,
one door and one window product) is listed there.
**The seed is recorded**: `generateScene` writes the seed it was given into the generation record
(`scene.generation.seed`, kept by `generationRecordSchema`) — the browser's `generate` the one it
drew (`randomSeed`, or the one it is handed), the server's job its row's (`design_jobs.seed`, the
same seed the designer's brief was drawn with). To draw a flat again, to explain it, run
`generateScene` with that seed and the same inputs: the same plan as it was before generating, the
same catalogue, style, budget, calculation picks, the finishes and fittings it had before, and —
for the designer's flat — the same proposal (the job's row keeps it, `design_jobs.proposal`, when
its flat was written; the check's fixes are applied after, by `reviewedScene`). A catalogue that has changed since (a product added,
removed, re-priced or resized) gives another flat from the same seed, and so does any change to
the generation code.
Generation also lays every room's floor and walls in the style's own partner products, by the
kind of room (`roomLook` → `styleFinish`: tiles in the bathrooms, the bedroom painted calmer than
the living room, the kitchen and the hall tiled — the style's `rooms` and its twelve paints),
keeping the finishes somebody chose, so the budget buys what the flat is shown in
([finishes.md](finishes.md)). The studio then opens behind a loading screen until the flat's
models and finishes are in ([studio.md](studio.md#the-studios-build-mode-appmaindesignidstudiopagetsx)).

**The studio's baseline is where undo stops.** `ensureExistingVersion` is called whenever the
studio mounts (and when the room count changes) and does something only while no baseline
version exists — in effect once per layout: version 01 is the flat as the studio found it, *with* the
furniture, and the undo history starts there. Taken when step 2 was left, as it used to be, it
was an empty flat, so restoring it emptied the rooms. The working state is the implicit
"modified house", `saveVersion` keeps a named one, `restoreVersion` keeps the present first,
and "empty the rooms" (`clearDesign`, `build.emptyRooms`, behind a dialogue of ours) takes out
the furniture, fittings and chosen finishes while the flat and version 01 stay. Versions are kept in
`projects.versions` only — not in the browser's copy, not in the step page — and the studio fetches
them when it opens; until they are here the version actions wait (`versionsLoaded`,
[project-flow.md](../project-flow.md#the-kept-versions)).

## AI is optional: the plan reader and the designer

**The scene is built procedurally from structured data** — deterministic, free per view, fully
interactive. Claude is called in two places, both only when `ANTHROPIC_API_KEY` is set: reading an
uploaded plan (the CV parser `parseFloorPlan` takes over without it — [plan-reading.md](plan-reading.md)),
and **the AI designer** at generation, which picks the products for the engine's slots and the
floors and walls from short lists and plans the custom wall decor, all realised and checked by the
engine ([decor.md](decor.md#the-ai-designer)). Without a key, or when either fails, the app does
the same work deterministically — and must keep doing so.

## Tests

`tests/unit/design/styleQuiz.test.ts`, `history.test.ts`, `fromCalculator.test.ts` (the
calculator's picks landing on their surfaces), `budget.test.ts` (what the flat already has),
`tests/unit/store/designStore.test.ts` (the empty start, carry, swap, paint, room names, the
whole flat after generating), `tests/unit/design/generateScene.test.ts` (the store and
`generateScene` make the same flat for a seed; the seed the browser drew is recorded and draws the
flat again), `tests/unit/design/generationRandom.test.ts` (a stream per room: a room retyped or
resized leaves the others' draws as they were, a window in a studio's kitchen half its living half's; the audit's seed of its own per fixture plan), `tests/unit/design/generationJob.test.ts` and
`tests/integration/design-job.test.ts` (the server's generation job),
`e2e/design-studio.spec.ts`. Nothing tests `designStepOrder` / `nextStep`, `generate` clearing
the versions and history, or `ensureExistingVersion` / `restoreVersion`.

## Known gaps

- What a flat "already has" is ten ticks, not a survey: ticking "sockets" excludes every
  socket in the flat, not the three that are actually there. On the budget a placed piece is
  ticked on its own, but a line the budget folds per product — a finish over every room it is
  on, the doors of one model, the sockets of one model, the radiators of one design — is in or
  out as a whole.
