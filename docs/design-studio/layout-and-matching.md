# Furniture layout and product matching

How a generated design gets its furniture: the archetypes and room programs, the rule-based
layout engine, matching every slot to a real product in the chosen style and budget, the fit
check, and the tight-passage warnings. Read this before touching `lib/design/products/catalog.ts`,
`lib/design/layout/autoLayout.ts`, `lib/design/layout/engine/`, `lib/design/products/matcher.ts`,
`lib/design/layout/clearance.ts` or
`designStore.generate`.

Related: [overview.md](overview.md) (step 4 generates) · [studio.md](studio.md) (what a person
does to the result: add, swap, drag) · [../catalog.md](../catalog.md) (the products) ·
[technical-and-fittings.md](technical-and-fittings.md) (technical anchors, fittings and doors
as products).

## Key files

| File | Responsibility |
|---|---|
| `lib/design/products/catalog.ts` | `ARCHETYPES` (every placeable kind: real size, category, placement rule, labels in three languages), `ROOM_PROGRAMS` (which slots each room type gets), `SHELF_ROOMS` / `kindsForRoom` / `unroomedKinds` (which kinds belong in which room — the studio rooms' starting point; the shelf itself is admin's, [../categories.md](../categories.md)) |
| `lib/design/layout/studioLayout.ts` | a studio laid out as one space (stage 6): `splitCandidates`, `compositionScore`, `bestComposition`, `composeStudios` (the line chosen and written onto the plan, `RoomSplit.chosen`) |
| `lib/design/layout/composition.ts` | what a room laid out as one space is judged by: `zonesReached` (a way from the door to each zone), `screenOnWall`, `sofaFacesScreen` (the sofa and its screen each within 30° of the other — the whole-flat check's `sofa_tv_off_axis`), `diningCluster` (no clustering — the whole-flat check's `clustered`), `livingScore` (a living room with a dining table) |
| `lib/design/layout/autoLayout.ts` | the way in and the flow — `layoutPlan` → `layoutRoom` → `layoutArea` → `layoutProgram` (rule-based placement, collision-checked; a studio half by half — `partRoom`, the kitchen half first; a living room's dining zone — `diningZones`, `bestDiningZone`; `LayoutOptions.anchors` from technical points, `obstacles` for columns and the strip in front of every radiator — `radiatorKeepouts`, [design-rules.md](design-rules.md); an obstacle with a `bottom`, the strip under a towel rail, is in the way only of what reaches up to it — `KeepClear`, `clearsUnder`), `FURNISHABLE_ROOM_TYPES`; it re-exports what the rest of the app uses of `engine/` (`placeAdditional`, `seatSlots`, `programPiece`, `diningZones`…), so import from here outside the layout |
| `lib/design/layout/engine/` | the layout engine's parts, a file a concern. None imports `autoLayout.ts` or another in a circle: what lays a room out several ways and keeps the best is handed `layoutArea` (`LayoutArea`) |
| … `types.ts`, `geometry.ts`, `openings.ts`, `trials.ts` | what the parts share: `Box`, `Pose`, `LayoutOptions`, `RuleContext`, `LayoutRelax`; boxes, overlaps and the spots along a wall (`boxFor`, `clearanceBox`, `sampleAlong`, `fitsInRoom`); the doors' clear floor and what stands across an opening (`doorKeepouts`, `onDoorFloor`, `coversOpening`); tries compared (`copyState`, `rngTape`, `ranksAbove`) |
| … `program.ts` | the piece a program's entry gives a room (`programPiece`, `roomPiece`), the optional decor's odds (`OPTIONAL_DECOR`), a balcony's program |
| … `wetRoom.ts`, `kitchenLadder.ts`, `bedroom.ts`, `lounge.ts` | a kind of room laid out with its fallbacks: `wetLayout` / `wetRank`, `kitchenLayout` / `kitchenRank`, `layoutBedroom` / `bedRungs`, `layoutLounge` / `loungeRungs` |
| … `diningZones.ts`, `washer.ts`, `additional.ts` | a living room's dining zone (`bestDiningZone`, `bestZone`, `kitchenSides`); the rooms a washing machine is tried in (`roomsForPiece`); one more piece in a room (`placeAdditional`, `placeAnywhere`) |
| … `resolve.ts` | `resolvePose`: a piece's placement rule → the placement below it asks for |
| … `againstWall.ts`, `wallRun.ts`, `corner.ts`, `tables.ts`, `relative.ts`, `hung.ts`, `screen.ts` | the placements: along the walls, every spot scored (`bestAlongWalls`); the kitchen run; corners and showers; tables, islands and seats (`seatSlots`); off another piece and the rug under it; on a wall, the ceiling, a window or at the front door; the TV's wall and the floor before it (`standingWall`) |
| `lib/design/products/matcher.ts` | the main flow — `matchProducts` (client-side; held to the budget as a whole) and `matchOnce` (every slot filled once: its steps, its draw, its passes) — and `applySwap`; everything else public in `matching/` is exported again from here, so the rest of the app imports the matcher |
| `lib/design/products/matching/types.ts` | `CatalogProduct`, `BudgetLevel`, `MatchOptions` |
| `lib/design/products/matching/sceneProduct.ts` | a product as the scene holds it: `toSceneProduct`, `quantityFor`, `sizeFromProduct`. What the layout engine itself runs on (`layout/kitchen.ts`, `plan/openings.ts`, `technical/radiators.ts`, `decor/resolve.ts`) imports it from here, never through `matcher.ts`: the matcher runs on the engine, and that would be a cycle |
| `lib/design/products/matching/candidates.ts` | which products a slot may be given: `candidatesFor` (a kind's products with a model, the swap list), `kindPool` (the style's own for the big pieces), `slotSteps` (its ways out) |
| `lib/design/products/matching/scoring.ts` | `generationWeight` (the draw), `scoreProduct` (style tag + budget tier), `budgetLevel` |
| `lib/design/products/matching/slotPool.ts` | what a slot can hold as laid out: `slotPool`, `compactTable`, `tvsForDistance`, `isFullHeightMirror` |
| `lib/design/products/matching/kitchenSlots.ts` | `fillKitchenSlot`: the run and the cabinets over it, made to measure or a shop's unit |
| `lib/design/products/matching/fit.ts`, `floors.ts`, `hangFitting.ts` | the fit test: `placeFitting` and its passes (`fitPasses`), `placedWith`; the floor a piece takes or keeps clear (`builtFloor`, `keptRound`, `workingFloor`); what hangs on a wall, moved along it (`hangFitting`) |
| `lib/design/products/matching/settle.ts` | where a piece stands or hangs at its product's size: `settledPosition`, `settledElevation`, `rehung`, `rehungClear` |
| `lib/design/products/matching/seats.ts`, `pairs.ts` | the chairs round the table as matched (`seatsAtTable`); two nightstands alike (`completePairs`, `pairsAlike`) |
| `lib/design/budget/budget.ts` | the furniture budget as the matcher holds a flat to it: `furnitureCost`, `Frugality`, `withoutDecor` (the decor given up), `replayed` (the same draws on every try), `withinBudget` (what the AI designer and its check are offered) |
| `lib/design/products/kinds.ts` | the named sets of slots and kinds — each list that means one thing, once: `LAID_TO_ANOTHER` (the rug and the curtain, laid to another thing), `SIZED_BY_LAYOUT` (those and the run), `LIES_FLAT` (those and the door mat), `NOT_IN_THE_WAY` (those and the pendant: before no wall), `CUSTOM_KITCHEN_SLOTS` / `CUSTOM_KITCHEN_KINDS` / `isCustomKitchenSlot`, `COMPANION_SLOTS`, `BATH_OR_SHOWER` |
| `lib/design/layout/relations.ts` | who belongs to whom, every relation between two pieces from one source (the archetypes' rules): `arrangedOff` (which piece a kind is arranged off), `withoutOrphans` (a piece that is gone takes what was arranged off it), `laidOffSlots`, `measuredOff` / `placedOff` / `inFrontOf` (what is stood again off, moved with, its anchor), `seatedAt` (the table a dining chair is seated round), `tucksUnder` (a chair and the top it slides under) — which chairs are seated or tuck is written there, the piece each goes with read off the chair's own rule, the bathroom pass's companions (`companionId`, `companionsOf`, `hostOf`) |
| `lib/design/layout/random.ts` | seeded randomness for generating (`seededRng`, `randomSeed`, a stream per key — `streamRng`, `rngStreams`, `roomStreams` — `weightedPick`, `weightedOrder`, `pickNearBest`) |
| `lib/design/layout/clearance.ts` | `tightSpots`, `tightSpotsByItem` |
| `lib/design/layout/pieceGeometry.ts` | a piece's geometry written once for the engine, the matcher, the studio, the checks, the wiring and the decor: `wallBehind` (the wall a piece has its back to — by its gap or its distance, square to it or not, measured along from its back's middle or its own, each caller's own tolerances: `pieceWall`, `backWallOf`, the matcher's `backOnWall` / `backGap`, the wiring's `backWall`, the decor's `wallBehind`, the layout's TV-over-unit and beside-a-piece spots, the builders' `wallOf` and `backWall`), the floor a piece covers — `axisBox` (squared at right angles for the studio and the matcher, `footprintOf`; as the cosine comes for the engine, `boxFor`) and `boxesOverlap`, `turnedQuad` (the checks' `footprintQuad`) and `quadsOverlap`, the tolerance passed at each call (the engine 0, two pieces 2 cm — `PIECE_TOUCH_M`, the checks 1 cm — `QUAD_TOUCH_M`) — `doorFloor` (the floor in front of a door or an archway at a depth and width: the door's clear floor, `rules.ts`'s `doorZones`, for the engine's `doorKeepouts`, `inDoorway` and the joinery; the check's door swing and `tightSpots` with their own), `backMiddle`, `axes` (a piece's forward and right), `distanceToSegment`, `round2` |
| `lib/design/layout/footprintMasks.ts` | a model's real footprint when it is not its box (filled by `lib/design3d/modelLoader.ts`) |
| `lib/design/styles.ts`, `styleQuiz.ts` | the style a design is matched to |
| `lib/design/fromCalculator.ts` → `placeFurniturePicks`, `lib/design/layout/pickFit.ts` | the calculation's furniture picks put into the flat in Nini's order for a pick that does not fit (decision 13): `pickPoses` (every other place in the room), `yieldsToPick` / `pickKeeps` (what gives way to a pick), `PickOutcome`, `unplacedPicksOf`, `pickStatuses` (what the studio's picks list shows) — see "A calculator pick that fits nowhere" below |
| `store/design/generation.ts` → `generate` | layout + matching + fittings + openings' products, the hinge of the journey ([overview.md](overview.md)) |

## Flow

```
plan (rooms, openings) + technical anchors ──layoutPlan──▶ slots (archetype, position, size)
slots + catalogue (useDesignCatalog) + style + budget ──matchProducts──▶ scene items (real products)
  per floor slot: placeFitting — the product's real footprint must fit, else the next best
scene ──tightSpots──▶ amber warnings (not a rule)
```

## The design rules in the layout (`lib/design/rules/rules.ts`, [design-rules.md](design-rules.md))

- **The floor before a piece a person stands on** (`FRONT_FLOOR_M` in `rules.ts`: 45 cm before a basin,
  60 cm before a fridge, 50 cm before a shop's wardrobe, whose doors open onto it; `frontFloor` in `composition.ts`, before the piece's middle 60 %): a
  preference, never a reason for a piece to go. The matcher tries passes of their own before its four
  (`fitPasses`, `FRONT_SHARES`: all of that floor, then 75 %, then 50 %), where a product keeps the
  floor before it free of the wall and of what stands, and stands on no other piece's — chairs, stools
  and a coffee table are moved aside and do not count. In them a piece keeps its kind, and one that is
  only in another's way its own style's products; a basin whose top is off its height and a WC wider
  than its slot (laid out of the door's sight at that width) are not taken for it, and the AI designer's
  pick skips them: it gives way to what is kept clear, not to a preference. The layout lays a
  kitchen's or a studio's table, and the washing machine a kitchen gets, off a fridge's floor where they
  have another spot (`fridgeFronts`). A bedroom's wardrobe laid with under 40 cm
  before it (`LAID_FRONT_SHARE`: a shop's is often 10 cm shallower than its slot) is looked for
  again where it opens — at its usual size on any wall, then smaller (`SMALLER_WARDROBES_M`; decision
  4, smaller before impossible), never facing the bed from its foot — and only where none opens stands as it was (`layWardrobe`). In two of the audit's rooms (#407's 6.4 m² kitchen, #385's
  studio) the fridge has less in every draw; small bathrooms leave a basin 35-45 cm.
- **A WC or a bed on a door's clear floor, last** (decision 12's last clause — `DOOR_FLOOR_LAST_RESORT`,
  `doorLeastFloor` in `rules.ts`, `doorStillWorks` in `composition.ts`): only where a toilet or a
  bathroom would otherwise have no WC (`WET_FALLBACKS`' last level, `onDoorFloor`; a WC with no basin
  is tried too) or a bedroom no bed (`layoutBedroom` runs her ladder again), the piece may stand on the
  clear floor below while the door still works: its swing free (the door's width squared, as the
  app's `door_swing_blocked` counts it; for one opening out, a step of 40 cm in a wet room and 60 cm
  elsewhere), 60 cm of way in through every door, on to every other and to the piece, and 40 cm to
  stand on before the WC. A WC is judged with its cistern's box, by the layout and by the matcher
  (each product, in every pass), and the whole-flat check's `door_zone` does not count a piece that
  passes. Everything else keeps the whole floor, and a room that has its WC or its bed is laid out as
  before. The box behind a WC stops at a side door's floor (`offDoors` in `wcBox.ts`). Without a WC
  still, no shop WC in its box leaving the door working (door swinging in): toilets 1.2-1.3 m deep and
  0.9-1.2 m wide, 1.1 × 1.4 m, and 0.9 m ones with the door in the middle of the long side (at its end
  too up to 1.6 m long, where only a 47 cm WC would fit); without a bed: a bedroom 2.0 m wide with its door in the middle of the short wall.
- **The dining group settled** (`settleDining`, `layout/diningGroup.ts`, run in `layOutFlat` after the
  calculator's picks and before the pendants): a bought table is another size than its slot, so a
  chair can land in a doorway or before a radiator. The table and its chairs move as one, up to 1.5 m
  (along its wall only, where it stands against one; a quarter turn where it stands free), to the
  nearest place with the fewest of them at fault — in the room, in no piece or joinery, 60 cm (else
  50) kept to what it was not nearer to already, not into the sitting group. A chair no place takes
  out of a door's way goes, where the table keeps two others; a locked group stays.
- **A door's clear floor, one rule by room** (the owner's decision 12 —
  [design-rules.md](design-rules.md#the-fourth-round-generation-decisions-nini-23-nov-2026);
  `doorClearFloor` / `doorZones` in `rules.ts`, drawn by `doorFloor`): in a bathroom or a toilet 70 cm
  deep (`WET_DOOR_FLOOR_DEPTH_M`) and the door's own width; in every other room 90 cm
  (`DOOR_FLOOR_DEPTH_M`) and the door's width with 10 cm either side (`DOOR_FLOOR_SIDE_M`); an
  archway 55 cm (`ARCHWAY_FLOOR_DEPTH_M`). It lies in the room it is measured in — each room's copy
  of an opening is measured by that room's type, so a door between a hall and a bathroom keeps 90 cm
  on the hall's side and 70 on the bathroom's. In a bathroom or a toilet a door that swings into it
  (`swing` not `out`) keeps its leaf's sweep free besides — its width across and deep — where that
  reaches past the 70 cm (a 75 or 80 cm door): the 70 cm is "where the door still opens". Elsewhere
  a single leaf wider than the 90 cm, up to 1.2 m (`SINGLE_LEAF_MAX_M`), keeps its sweep too (a bed
  stood in a 1.16 m door's swing); a wider one is a double door, kept to the 90 cm — its whole width
  there cost studios their kitchen run and a bedroom its nightstand (1.46 m doors) for no gain. One rule for the engine (`doorKeepouts`, each rectangle squared onto the room's axes), the
  later passes, the matcher and the whole-flat check (`inDoorway`: the axis box of each rectangle)
  and generation's joinery (`cornerClearance`, `freeStretch` — the door's own wall too, its 10 cm
  either side, and the axis box so joinery keeps clear of what `inDoorway` tests). Before it the
  engine kept 95 cm × the door + 20 cm everywhere, `inDoorway` 90 cm × the door and the joinery 90
  cm; a bathroom's door took 95 cm of a 2.3 m room, and its WC, basin or shower with it. The
  door-swing check (`doorSwings`, the leaf's square) and the tight passages (`tightSpots`, a point 45
  cm in) test other things and keep their own measures. *Not built:* Nini's note that the swing,
  access and the way on are checked apart and a layout that passes them is not refused for the zone
  alone — the zone is a hard keep-out; the swing check and `tightSpots` do already test the other
  two, as warnings.
- **A WC is laid out as deep as it will stand** (`WC_AS_BUILT_DEPTH_M`: a wall-hung WC's 54 cm in
  front of its 20 cm box, `wcBoxes`): its spot is looked for that deep, then it stands at its slot's
  size with its back on the wall. The box built behind it stands it out by 20 cm (`clearOfDecor`),
  and with the 70 cm zone (the engine's 95 cm had kept 5 cm over `inDoorway`'s 90) it stood out
  into the bathroom's door; where that push was refused it stood inside its own box. **Nothing is
  pushed onto a door's clear floor** by the tidying passes either (`shiftWithFront` refuses a move
  that takes a piece onto it).

- **What is seen through a doorway** (`roomSightBands`: a band as wide as the opening, from it to
  the far wall). A WC never stands in one when any other spot on its walls fits (its spots in a
  band are dropped before the draw); a bed in one scores 12 less (no fault, the brief says, only
  a preference). Studios pass the whole room's bands to both halves.
- **A studio is laid out as one space** (Nini, decisions 2, 3.3 and 3.4 — stage 6;
  `lib/design/layout/studioLayout.ts`, `lib/design/layout/composition.ts`). Where its line is the app's to place
  (`lineIsTheApps`: none, the first line the app drew — a third across the longer side — or one a
  generation placed, `RoomSplit.chosen`), generation tries the kitchen part at either end of either
  axis, 2.0, 2.4, 2.8, 3.2 and 3.6 m deep where the living part keeps 2.8 m (`splitCandidates`, the
  first line among them), each with the living half's sofa against a wall and standing free with its
  back to the kitchen (`LayoutOptions.sofaFree`); lays each out whole without a draw and scores it as
  one space (`compositionScore`): 100 for each of the run, the fridge, the dining table (or an
  island), the sofa and a TV; the worktop (10 from 1.8 m); **the run by the water** — 15 a metre past
  30 cm from the studio's sewer or water (`technicalAnchors`), at most 60, else 3 a metre from the
  nearest bathroom's or toilet's outline (its wet wall); **off the front door** — 25 in what is seen
  coming in, 20 a metre within 1.5 m of the door; the TV on a real wall (25) at 2.5–3.5 m (10, 15 a
  metre off), the sofa and its screen facing each other (−40 where they do not, `sofaFacesScreen`:
  each within 30° of the other — scored by distance alone, a TV on the sofa's side wall won); the sofa's side to the kitchen (10 — her "better still": the sofa on one wall, the TV
  across, the kitchen along the third) or its back to it (8, the divider), never facing it (−15);
  the dining table out of the sitting group (`diningCluster`, below) and within 2.5 m of the run;
  25 for each zone a person cannot walk to from the door (`zonesReached`: a 10 cm floor walked with
  60 cm of way, from the front door, the run, the fridge, the table and the sofa each within 70 cm of
  a reached cell — dining chairs, rugs and mats no obstacle) and 15 for each door whose leaf a piece
  stands in the swing of (`blockedDoorSwings`); and 20 a whole of the studio the kitchen part is off a
  third. The best is the way keeping the most essentials, then one with its run within a metre of a
  water point (`RUN_BY_WATER_M` — water first in her ranking, before the front door or the sofa
  facing its TV), then the highest score. It is written onto the plan (`composeStudios`, in `layOutFlat` before anything is laid
  out, so the matcher, the wiring, the estimate, the board and the AI designer's brief all see the
  halves it was laid out by); a line the person set is kept and only the sofa's way is chosen for it.
  No draw: the same plan gives the same composition whatever the seed. Then, half by half:
  **the kitchen half first**, its table a must-have at any size of the half (`roomPiece`) and stood in
  front of the kitchen — as near the run as its working floor lets it (`placeCentre`, `towardRun`);
  **a living half lays no table** unless the kitchen half had no floor for one (`LayoutRelax.studioTable`),
  and then in a zone along the line, the sofa's group laid out of it (`lineZones`, `bestZone`, below);
  **a studio's sofa is a three-seat, else a two-seat** — never a corner sofa (`programPiece`: a half
  carries `PlanRoom.studioPart`, set by `partRoom` and never saved). The ladder's first try without
  its draw comes before the fallbacks where the drawn spot loses the TV's wall, and a fallback may give
  up optional decor (`DECOR_SLOTS`: a print, a plant, a floor lamp, an armchair, a bookcase, a rug)
  for it — a TV on a real wall before a plant.
- **A living room with a dining table is laid out as two functions** (decision 3.3: the dining table
  toward the kitchen, the sofa and the TV in the other part — no clustering in one half). Where the
  room is 5 m long or more, a zone at either end of its long side, 2.2, 2.6 or 3.0 m deep, the
  sitting part keeping 2.6 m (`diningZones`), is kept from the sofa, its table, the TV and the rest
  (`LayoutRelax.diningZone`, a box in `occupied` only the table and its chairs ignore), and the table
  is laid in it; each zone — and, in a room whose shape takes a corner sofa, each with a three-seat —
  is laid out without a draw and scored (`livingScore`: the sofa, the TV and the table 100 each, a
  coffee table or the console 30, the TV on a real wall and its distance, −40 for a sofa and screen
  not facing each other (`sofaFacesScreen`), the cluster, 3 a metre from
  the open line across which a kitchen lies — `kitchenSides`, `LayoutOptions.kitchenSide` — 25 for a
  zone not walked to, 15 for a door's swing, 3 for each other piece), and the best zone that keeps as
  many of the room's essentials as any way does is taken (`bestDiningZone`): the zone holds the
  table's floor whatever the room's draw does with the sofa. A living room's table, where no zone
  is laid, stands with up to 1.2 m round it, away from the sofa's group and toward the kitchen side.
- **No clustering, measured** (`diningCluster` in `composition.ts`, the whole-flat check's
  `clustered`): a living room's or a studio's dining table (or island) within 1.2 m of the sofa
  (`DINING_SOFA_GAP_M`), or its middle nearer the sitting group — the sofa and its coffee table — than
  40 % of the room's long side, 3 m at most (`DINING_APART_SHARE`, `DINING_APART_M`: her studio, the
  sofa's back to the kitchen and the table before the kitchen, measures about 3.1 m).
- **A studio is furnished half by half** (`layoutRoom`): the kitchen's program in the kitchen half,
  the living room's in the other, each half a room of its own for the engine (`partRoom` in
  `lib/design/plan/studio.ts`, which `autoTechnical` uses too) — the room's doors and windows moved onto
  the half's own edges (each to the half its middle is in), and the line between the halves and
  whatever lies on the room's own separators marked open (`PlanRoom.open`), so nothing stands
  against the line, runs along it or hangs on it. The halves were once handed no openings and the
  line as a wall: a gallery of prints hung on the line in mid-air, and the TV across a window.
  **The matcher fits a studio's piece to its half too** (`placeFitting`'s `within`, `studioHalf`:
  the half whose program laid it, by its id): a product stands inside the half's outline, eased
  into it, the studio's doors, windows and walls tested as they are; only where nothing of the
  slot's fits in the half — any seat of a chair, any product, any pass — is the whole studio's
  outline taken, as before. It tested the whole studio, and pieces stood across the line: 68 in
  1,440 flats (dining tables bigger than their slots and the chairs round them, bookcases), now 2.
  A table that now stays in its half is often a smaller one, and seats fewer chairs.
  **An opening that reaches across the line** is the half's its middle is in, whole, and the other
  half is told of the stretch on its own wall (`Opening.reachesIn`, never stored): nothing tall
  stands or hangs over it there (`coversOpening`), and a kitchen run counts that wall as one with a
  window, but the window is dressed once, by the half that has it (`ownWindows`), and only a
  half's own doors and windows are the points its pieces are scored by (`openingPoints`). A half
  used to see plain wall there and stood a fridge or a bookcase across the window's end. A stretch
  of 5 cm or less is none (`ONTO_WINDOW_M`, the 5 cm a piece may reach onto a window and not be
  across it — `blocksWindow`): 2 cm of the next half's window on a wall (#392's studio) made it a
  windowed wall to the layout and to the automatic technical placement.
- **What is seen through the flat's front door** (`entranceSightBands`: the band from a door on an
  outside wall, carried on through a doorway straight ahead into the next room; passed by
  `generateScene` as `LayoutOptions.entranceSight`): the kitchen run is looked for out of it
  first, and only when no wall works out of it, in it (`placeWallRun` runs twice).
- **A wardrobe in a niche** (`roomNiches`: a recess 30 cm–1 m deep and 60 cm–3 m wide, its two
  corners turning out to the room — a recess in a room's corner cannot be told from an L's arm
  and is not taken): the widest niche it fits, the recess's width less 2 cm a side, 60 cm deep or
  a shallow 38 cm one in a recess under 60 cm (`placeInNiche`), before any wall.
- **A WC's 40 cm**: its spot is looked for 80 cm wide and it stands in the middle; that envelope is
  what it takes from the room, so the basin or the washer placed after it keep their distance.
- **The sofa 2.5–3.5 m from the screen** on the wall it faces: +10 in range, −16 a metre out of it.
  A big room with no pair of walls in range still gets its sofa against a wall (the check warns).
- **The sofa stands where its TV unit then has a wall.** For every spot of the sofa the engine
  runs what it will do next (`layoutArea`'s dry run, handed to `bestAlongWalls` as
  `RuleContext.screenFor`): the coffee table off the sofa, then the TV unit by its own rule and
  tests. A spot is good when the unit lands with the whole of its back on a wall (`standingWall`:
  the wall `pieceWall` finds behind it, one of the room's walls — a room separator's line and a
  studio's dividing line are none — and its back inside that wall's length, `wallRun`). Where any
  spot is good, only the good ones are drawn from, and the 2.5–3.5 m are measured to the wall the
  unit stands on (to the unit's back where it stands on a side wall). A spot is good at whatever
  distance the unit's own rule allows (up to 4.2 m of clear floor): the TV stays on a real wall even
  when it is far, and the check says so (`sofa_tv_distance`) — Nini's decision 1, the screen chosen
  larger the farther it is (below). Only generating runs the dry run: a sofa a person adds
  (`placeAdditional`) is placed as it was.
- **The living room's lounge is laid out together, by Nini's ladder** (decisions 2 and 3.3,
  `layoutLounge` in `engine/lounge.ts`, the numbers in rules.ts). The first try is the room as it was
  always laid out, with its draw. Where its TV does not then stand on a unit with its back on a
  wall, or hang on one ("good"), the sofa may **stand free with its back to the open side**
  (`freeSofaSpots`): square to a room separator's open line (or a studio's dividing line), its back
  90 cm from it — 80 where 90 does not fit, or further in where that brings it about 3 m from the
  wall ahead (`SOFA_OPEN_LINE_WAY_M`, the way through an open line of decision 11) — the way behind
  it kept free of what is laid after, facing its TV on a wall, the coffee table between. Where no
  spot against a wall or standing free is good, her fallbacks in her order (`loungeRungs`), each on
  its own first and then with the ones before it: a 1.2 m TV unit (`TV_UNIT_NARROW_M`); a smaller
  sofa — a corner sofa's three-seat, then a two-seat (the three-seat's slot laid 1.6 then 1.3 m wide,
  `TWO_SEAT_SOFA_M`: the catalogue files its loveseats as three-seats); **the unit straight across**
  (`facing`, the owner's change of 24 Dec 2026, before her side wall): anywhere on the wall the sofa
  faces where the two still face each other within 30° (`sofaFacesScreen`), then with a small coffee
  table and 45 cm before it, then a shallow unit (`TV_UNIT_SHALLOW_M`, 30 cm); the unit on any wall in front
  of the sofa, a side wall too (`frontWallSpots`: ahead of the sofa's front, 1.8 m or more from its
  middle, scored 2.5–3.5 m off, squarely and — on a wall facing it — near its line of sight); 45 cm
  between the coffee table and the unit (`TV_UNIT_CLEAR_MIN_M`; the 1.5 m of floor before the sofa
  then 1.35); **a TV on the wall with no unit** (straight ahead, then on a side wall; its middle at
  `TV_CENTRE_M`; the matcher gives such a slot a flat TV only, and the wiring gives it the unit's
  sockets); and last no coffee table, a console table behind the sofa (the two laid as one block,
  the console between the sofa and the wall or against a free sofa's back, `CONSOLE_BEHIND_SOFA_M`).
  Every fallback is laid at its best spot without a draw. **Where no coffee table stands** — at any
  rung — a smaller one in front of the sofa (`SMALL_COFFEE_TABLE_M`, 70 × 50 cm: the round, nesting
  and side tables), else the same rung laid with the console behind the sofa where that keeps its
  sofa, unit and TV (Nini: rather that than no table). **A fallback is taken only where the whole
  room keeps its pieces**: `layoutArea` lays each candidate out with the rest of the room's program
  — on the same draws (`rngTape`), so the decor comes and goes alike — and keeps the first whose
  room has every piece the first try's had (its TV unit may give way to the TV on the wall, its
  coffee table to the console); with none, the first that gives a room the sofa or the TV it went
  without (the essentials before the decor — a lamp, a plant or a dining chair may give way); else
  the first try, as it always was. A TV swivel bracket where the TV cannot face the sofa is not
  expressed (no field on a piece says it).
- **A corner sofa by the room's proportions, not its area** (decision 3.3, `cornerSofaFits`,
  `resolveVariant`): both sides of the largest rectangle of floor in the room (`floorRectangle` — an
  L's longer arm, not its bounding box) 3.8 m or more (`CORNER_SOFA_SIDE_M`: along, its 2.7 m arm and
  a 90 cm way past its end; across, its 1.75 m, the coffee table, the 60 cm and the unit). It was
  from 22 m²: a 2.75 × 8 m room took one, a 3.7 × 5 m one did not; a 4.7 × 4.7 m room takes one, a
  2.75 × 8 m one a three-seat. The corner sofa is kept only where its TV then stands on a wall (as the
  room was always laid, or by a fallback); else the room is laid with a three-seat. The archetype no
  longer has a minimum area. A studio's half is measured as the room it is laid as.
- **An island 120 cm off the run** (`placeCentre` rejects a spot nearer, before shrinking).
- **Sizes**: 60 cm free beside a double bed (`BEDSIDE_M`), a dining seat per 60 cm of table
  (`seatSlots`), the dining table 75 cm high, the coffee table 42 cm off the sofa, the TV's middle
  at 1.05 m, the wall cabinets' bottom 55 cm over the worktop (1.45 m; their middle `heightM`
  1.81), nothing in front of a radiator (`radiatorKeepouts`).

## The owner's layout rules of 29 Oct 2026 ([design-rules.md](design-rules.md#the-second-round-the-guidelines-for-ai-website-owner-29-oct-2026))

- **A bathroom's fixtures each keep a way to them** (`BATH_PASSAGE_M` 60 cm preferred,
  `BATH_PASSAGE_MIN_M` 40 cm at least): a fixture's spot is refused while its front would run
  into another piece or it would stand in another's free floor (`RuleContext.passages`), unless
  nothing else fits; under 60 cm scores 10 less. The owner's screenshot had a basin facing the WC
  across a 1.1 m bathroom and no way past either.
- **Which order a wet room is laid out in is tried, not fixed** (`wetOrders`, `wetScore`): the basin
  first, then the bath and the shower, then the WC; the WC after the basin; the WC first; the bath
  and shower first — the layout with the WC, then the most fixtures (by worth), each with its way,
  is kept (the first on a tie). A WC laid out first in the middle of a wall left a 7 m² bathroom no
  corner wide enough for a shower; the shower first left a narrow one no place for the WC. The
  program's own order (`ROOM_PROGRAMS`) stays the shelf's.
- **The basin is what the door opens onto and the basin and the bath take the long walls** (+6 in
  a doorway's sight, + twice the wall's length); the WC still keeps out of sight when anything
  else fits. **The mirror hangs over the basin** in a bathroom or a toilet — where the wall over it
  cannot take it (a window over the basin, the door beside it), on the stretch of wall nearest the
  basin (`mirrorNearBasin`: its middle within `MIRROR_NEAR_BASIN_M`, 1.2 m, of the basin's, across no
  opening, nothing but the basin under it or before it — no mirror over the WC or the machine); no
  basin, no mirror.
- **The shower is an area** (`PlacedItem.areaM`): the largest of `SHOWER_SIZES_M` (120 × 90,
  100 × 90, 90 × 90, 80 × 80 — the larger only from 5 m², `SHOWER_ROOMY_M2`) that fits a corner with
  its way, squared into the corner a centimetre off both walls, either wall at its back; the
  product (a shower column or panel, about 50 cm across) stands at the back of it (the matcher's
  corner settle). The size check measures the area (`shower_too_small`); it measured the column and
  warned of a 49 cm shower the engine had laid out. A bath (from 7.5 m²) has its own shower, and a
  separate shower goes in beside it only where there is room; a smaller bathroom has the shower alone.
  **Its glass** stands on the sides of the tray off the walls (`showerGlass`, `lib/design/layout/shower.ts`:
  the tray found from the piece, so it follows it; 3 cm on the plan, 2–5, and 2 m tall,
  `PlacedItem.glass`), drawn on the board and in 3D; the card resizes the tray and the glass, and so do the arrows on
  the selected shower in 3D (`showerHandleSpots`, `dragShowerHandle`: a free side, the front, the
  top of the glass — a side on a wall has none and stays on it).
- **The WC out of the door's sight, searched for** (`wcOutOfSight`, BA-4): a bathroom or toilet whose
  door opens onto its WC as laid is laid again in every order with a few draws, then with the shower across
  the end, then with a compact WC; the best that keeps every piece, the basin's and the shower's size, a way
  to each fixture and a dry socket is taken. The WC is judged by its own width, not the 80 cm its spot is
  looked for as. It needs about 60 cm of wall beside the door's line (40 to the WC's middle and half its
  width): a room not much wider than its door has no such spot, and keeps its warning.
- **A small bathroom's fallbacks** (Nini's decision 3.1 of the fourth round, `wetLayout`): tried only
  where the room as laid (the orders above, by `wetScore`) goes without an essential — the WC, the
  basin, its mirror, a bathroom's shower or bath (`missesEssential`) — so a room that has them all is
  laid as it always was. In her order, each with the ones before it (`WET_FALLBACKS`): every order
  ranked by what must be had; the shower **across the end of a narrow room** before any corner
  (`placeShowerAcross`: wall to wall on an end wall of 1.8 m at most, `SHOWER_ACROSS_MAX_M`, that is
  no longer than the room runs from it, both walls beside it walls so its glass is its front alone,
  90 then 80 cm deep); the orders without the bath — **a shower instead of it** — and without the
  shower beside a bath (a bath has its own); **a smaller WC and a compact basin** (`compacted`: the WC
  48 cm deep before its box, `WC_COMPACT_DEPTH_M`, the basin 45 × 35, `BASIN_COMPACT_M` — the
  catalogue has no corner basin, so none is tried); **a 70 × 90 shower** last (`SHOWER_LAST_RESORT_M`:
  70 cm deep across the end, else 70 × 90 in a corner — laid first, the smaller one; laid after the
  others, the largest that still fits — and `shower_too_small` still says it is under 80 cm). Her
  mirror near the basin is the mirror's own second try (above); her door's 70 cm is the rule for every
  bathroom (`doorClearFloor`); her last resort, a sliding or outward-opening door, is not the
  layout's. A fallback's layout is kept only when it **ranks above** the room's (`wetRank`, her
  must-haves in turn: the WC; the basin and the shower or a bath, the same in a flat's only bathroom
  — `LayoutOptions.bathrooms`, which `layoutPlan` counts — else the basin first; the mirror; the
  washing machine; a bath; then `wetScore`), leaves a way to every fixture (`blockedFixtures`: 60 cm
  free along its front, or the whole front of a narrower one — a shower across the room is stepped
  into beside the WC before part of it) and the basin's socket a stretch of wall out of the shower's
  splash zone (`basinSocketDry`); the room as laid gives way only to more of what it must have. The
  ladder ends at the first fallback that gives every essential and every fixture the room had (else
  it goes on: a bath given up for the mirror may come back without the shower beside it). A room
  this tight has few layouts that hold everything, so each fallback is laid with no draw and with
  six draws of its own (`FALLBACK_DRAWS`, streams seeded from the room as laid — the room's own
  stream is drawn no further). On 792 fixture flats (6 draws): bathrooms without a shower or bath
  208 → 108, a mirror 168 → 24, a basin 28 → 24, a WC 24 → 24; what is left is one room 36 cm wide
  (#389 r4, every piece) and four whose door leaves no floor for a shower (#381 r8, #384 r1's 1.46 m
  door, #385 r3 and half of #386 r6's draws, short by 1–5 cm: the sliding door's). No bathroom lost a
  washing machine; two (#371, one draw, Scandinavian and Industrial) gave their bath for the mirror,
  and 22 a separate tap for a basin sold with its own.
- **Partitions at generation** (`withGeneratedPartitions`, `lib/design/plan/autoPartitions.ts`, first in
  `generateScene`): a front door into a living room or a studio gets a screen 1.3 m in front of it
  (`ENTRY_DEPTH_M`), an en-suite's door a lobby 1.1 m deep in its bedroom (`ENSUITE_DEPTH_M`, a
  bedroom from 12 m²) — parallel to the door's wall, across the door and 30 cm past it, an end
  within 90 cm of a wall run on to it (`PASSAGE_M`), the other end leaving a way through. An end is
  never run on into an opening of the wall it would join (`openingAt`): not into a door's or an
  archway's width at all, not onto a window further than a piece may stand onto one
  (`ONTO_WINDOW_M`). There, in Nini's order (23 Nov 2026, decision 11 —
  [design-rules.md](design-rules.md#the-fourth-round-generation-decisions-nini-23-nov-2026)): a
  **shorter** screen, its end free 20 cm clear of the window (`SCREEN_OPENING_CLEAR_M`) — of a door
  or an archway out of its swing and way too (90 cm + 20, which leaves a way through to it) —
  where it still covers the door; else a **shallower** lobby, the screen 5 cm nearer the door at a
  time, never shallower than a way through nor the door's leaf; else the screen **turned** square
  to the entrance wall, 20 cm past the door's far edge, `depth` into the room, the lobby a corridor
  along the wall it could not join (id `…-turned`; only where the corridor is a way through and the
  room runs on 1.8 m past it); else none (`doorScreen` returns `how`: `full`, `shortened`,
  `shallower`, `turned`; `PartitionResult.screens`). An end that meets a room separator's open line
  stops short of it with a way through of 90 cm, 80 where 90 would leave the door uncovered
  (`OPEN_LINE_WAY_M`), else the ladder goes on. The room stays one (`keepWhole`) and the floor
  behind the screen is an obstacle for the layout. A flat laid out again keeps its screens and adds
  none twice — and the floor behind every screen that stands is kept free again, read off the wall
  as it is (`standingScreens`, `floorBehind`: between the screen and the room's wall parallel to it
  with a door within the screen's length; a turned one's corridor, `corridorBehind`), whether or
  not today's rules would build that screen (another style, a studio under 30 m²): nothing is laid
  out through a wall that is there. A screen whose door is gone is a wall like any other.
- **The rulebook's bathrooms** (6 Nov 2026, [design-rules.md](design-rules.md#the-third-round-the-rulebook-nini-6-nov-2026)):
  a Scandinavian or Industrial bathroom takes a bath only from 9 m² (the shower first); a 1.4 m
  walk-in shower from 7 m², along the room's length; the WC in the middle of its wall; a towel shelf
  and a stool from 6 m²; after matching, the bathroom pass (`lib/design/layout/bathroom.ts`) builds the
  vanity, the taps, the washer's column and the bath's enclosure and mixer, gives a basin lifted for
  a vanity that cannot be built a standing one through the matcher (`standingBasin`; a basin on a
  vanity keeps it, too tall or not), and hangs the
  mirror clear of the basin and its tap ([design-rules.md](design-rules.md), stage 1). What it looks
  at for free wall and floor is each piece's floor (`floorTaken`: a shower's tray, not its column).
  The hallway's program
  starts with a door mat at the front door (`entrance` placement, `placeAtEntrance`) and a coat
  rack near it (`prefer: 'near-entrance'`). Products by style in `slotPool`: a countertop basin but
  in Vintage, the bath's kind by style, no shower door, no towel shelf below `premium`.
- **The rulebook's kitchens** ([design-rules.md](design-rules.md#the-third-round-the-rulebook-nini-6-nov-2026),
  stage 2): the table and chairs before the island, the island 1.2 m clear all round, a table 1.2 m
  or more (1.8 m in a long room) or against a wall, a living room's table 1 m off the lounge pieces
  in the most open spot; the big pieces strictly the style's own (`STRICT_STYLE_KINDS`) — which
  narrows "every product can appear" below to the other kinds.
- **The rulebook's entrance, living room and bedrooms** (stages 3–4): the hall's wardrobe and mirror
  (`lib/design/layout/hall.ts`, the boiler in a ventilated section of it where it hangs on its stretch —
  [technical-and-fittings.md](technical-and-fittings.md)), a bedroom's wall of wardrobe
  (`lib/design/layout/bedroom.ts`: hinged with 75 cm clear before it, sliding with 60, shorter or shallow
  before the shop's stays — [decor.md](decor.md)), a stool in a bedroom
  from 12 m², every window dressed, the sofa–TV floor off the ways between doors, no entrance screen in
  Industrial or a small studio.
- **The washing machine** is the bathroom's (from 4.5 m²); when no bathroom has room for it, the
  hall's, else the kitchen's, else the balcony's (`layoutPlan`, `WASHER_FALLBACK_ROOMS`; Nini's
  decision 3.6) — a hall only where 70 cm is left to walk past the machine's 65 cm column
  (`HALL_WASHER_PASSAGE_M`), else it is asked last, after the balcony — the largest of the type,
  and a studio's half of that type counts as a room of it (`areasOfType`: the half as a room of
  its own, the whole studio's door approaches kept clear), so a studio flat with a small bathroom
  has its machine in the kitchen half. It is placed as a piece a person adds (`placeAdditional`):
  against a wall where one has room, else on any free floor — in a hall or a kitchen half with no
  free wall it stands free (#412's hall, the studio #384 on the fixtures). **In a kitchen it keeps
  off the floor the kitchen's corner is then built on**: a run short of a kitchen turns its corner
  only after the flat is matched (`fitKitchenCorners`), so the fallback first asks the corner pass's
  own search which floor that would take as the furniture stands (`kitchenCornerFloor`: at each end
  the run could turn, the run stretched into its corner and the leg with its 90 cm of working
  floor) and looks for a wall off it; only where the kitchen has no such wall does the machine
  stand as it would with no corner to keep — the flat keeps its washing machine, the kitchen loses
  its leg. (It used to stand 60 cm along the leg's wall: #393's studio lost its corner on every
  flat.) **On a balcony** it stands against a wall, never free in the balcony's way, and comes before
  the balcony's own furniture: the balcony is laid again with the machine first in its program
  (`balconyWithWasher`, from the balcony's own draw), its table, chairs and planters round it — 48 of
  the 792 audit flats (#394's in every draw) have their machine there, and the flats without one fell
  72 → 24 (#353: six rooms, bedrooms and a 3 m² bathroom, no hall, kitchen or balcony). A flat with no
  room typed bathroom gets none. Where the machine stands the bathroom pass builds its column round
  it, with a dryer on it at the top budget, in any room (`fitBathrooms`, [decor.md](decor.md)) — the
  stacked washer-dryer Nini allows; a laundry closet is not built.
  In a kitchen it stands by its water (`washerWater`: the pipes marked on the plan, else the run's ends
  and middle), and a kitchen with neither — a studio's kitchen half no run fitted — is passed over for
  the balcony. It is not drawn there where it would stand in the fridge's door. Where the door, the fridge's floor, the corner kept for the run's leg or the table
  leaves no wall nearer, it stands up to 2.6 m from the run, still in the kitchen half.
- **A closet** of any size gets its wardrobes; one too narrow for the narrowest (1.17 m) a shallow
  cupboard, 80 × 38 cm, on an end wall clear of its door (`CLOSET_CUPBOARD_M`).
- **The kitchen run keeps 1.2 m of working floor** in front of it (`KITCHEN_CIRCULATION_M`, a
  keepout once the run stands): the table and its chairs go beyond it, the table as far from the
  run as the room allows — the short wall of a long kitchen (`placeCentre`). The run already takes
  the longest wall and the fridge the run's end (`beside`, +40).
- **The armchair beside the sofa is turned 45° towards the TV** (`placeRelative`): at either end of
  the sofa, a little ahead of its front, turned in; it keeps 80 cm from the dining table and its
  chairs (`ARMCHAIR_DINING_GAP_M`). The old rule (facing the sofa across the room) is the fallback.
  The layout's boxes are the turned footprint's bounding box (`boxFor`), exact at right angles.
- **The sofa faces the TV, not a window**: a sofa spot whose wall ahead has a window where the TV
  would hang scores 14 less. **The TV unit leaves 60 cm before the coffee table**
  (`TV_UNIT_CLEAR_M`); with no spot that does, there is no TV unit (and so no TV).
- **A bookcase stands beside or behind the sofa** (+8 behind, +4 beside), never on the TV's wall in
  its line of sight (−20). **A wardrobe stands beside the bed** (+6 on a side wall), never facing it
  from its foot (−20), and every bedroom has one, whatever its size — smaller where it must be
  (the bedroom's ladder, below).
- **Windows by style** (`windowDressing` in `rules.ts`, `LayoutOptions.styleId`): the program's
  curtain is a roller blind (`blind`, an archetype of the curtain's slot — sized to its window,
  `quantityFor` one a window) in a Modern or Industrial flat and in every kitchen, bathroom and
  toilet (the kitchen's and the bathroom's programs list a blind), full-length curtains otherwise.
  A blind hangs on the wall over its window, 5 cm wider each side (`BLIND_OVERLAP_M`), its cassette
  10 cm over the head (`BLIND_OVER_HEAD_M`, under the ceiling), let down a third of the way
  (`BLIND_LOWERED`), so the room keeps its daylight; it is drawn stretched to that size
  (`fitToItem` measures a curtain's slot per axis). A room with no window draws nothing for either.
  The AI designer is asked about the window dressing the engine laid (`laidSlots`). The blinds are
  code-built models (`pnpm models:blinds`, [../3d-assets.md](../3d-assets.md)).
  **Once everything stands, the windows are dressed clear of the furniture** (`dressWindows`,
  `lib/design/layout/curtains.ts`, last in `generateScene` and after the AI check): a curtain laid
  22.5 cm past its window each side (`CURTAIN_OVERLAP_M`) is drawn in on a side where a wardrobe, a
  bookcase, joinery or the wall's end leaves less, never short of the window itself. What still
  stands in one — a corner lamp, a plant, a bed (its nightstands and rug with it), an armchair, a bookcase — is moved
  about 15 cm off the window's wall so the curtain falls behind it, else to the nearest free place
  on its wall (a lamp or a plant: any wall), with no doorway, kept-clear floor or piece taken; a
  calculation's pick and a locked piece stay. A chest, a sofa or a TV unit no taller than the sill
  stands before the curtain, as does a bed along the wall that is no bunk. The whole-flat check counts
  `curtain_into_piece`. *Left:* 12 in 792 flats (2 in the baseline): a wardrobe in the
  corner in front of the window (#389), a bunk along a narrow room's window (#375, #381) and one
  armchair have no free floor to move to, and the window stays covered.
- **A Scandinavian flat has nothing whose main colour is black** (`styleRejects`, `styleGuide.ts`):
  the matcher draws from the rest of a kind (all of it if every candidate is black), the AI designer
  is not offered it; the swap list still is.
- **A picture hangs at gallery height**: its middle at 150 cm on a free wall, its bottom 25 cm over
  a bed or a sofa under it (`aboveHeightM: 0`, `aboveGapM: 0.25` on the artwork; `settledElevation`
  keeps the gap once the product's size is known).

## Generating is random

The same plan generated twice gives two flats. `generate` draws a fresh seed (`randomSeed`) and
`generateScene` draws everything from it — but not as one stream through the flat: **each room
draws each stage from a stream of its own**. `rngStreams(seed)` gives, for a key, a stream seeded
from a hash of the seed and the key (`streamRng`: the same however many numbers other keys draw and
in whatever order they are asked for; asking for a key again carries on its stream), and
`roomStreams(streams, stage)` names a stage's per-room streams: `layout:<room>` (the room's
placement and decor), `match:<room>` (its products, the kitchen run's material or unit),
`match:<room>:way-out:<slot>` (a slot's way out, below), `bathroom:<room>` (its taps, bath mixer
and dryer) and `finish:<room>` (its floor and walls). A studio's halves each lay out and match from
a stream of their own, keyed by the half's name (`partName`: `p0`, `p1`, as its pieces' ids carry
it) — `layout:<studio>:p0`, `match:<studio>:p1`; the matcher tells a slot's half by the half that
laid it (`partOfId`, from the id; `partAt`, where it was laid, only for a piece with no half in its
id) — so a change in the kitchen half leaves the living half's draw as it was. The engine, the matcher and
the bathroom pass take them as `roomRng` beside their `rng` (which the tests and other callers
still pass: one stream for everything they lay out); everything else that lays out or matches
(adding a piece, a swap, a change of style) passes neither and is deterministic, so a person who
swaps one product does not have the rest of the flat jump around.

So a change in one room — a piece more or less, a wall moved, the room retyped, a door added —
leaves every other room's draws as they were, and a change in one half of a studio the other
half's. When it once drew from one stream, a room that drew
one number more re-drew every room after it, and every count of `pnpm audit:generation` moved in
rooms a fix never touched. What still reads another room is not a draw, and is meant to:

- the matcher's "a product already placed in another room is drawn a third as often"
  (`usedByKind`) reads the rooms matched before, in the plan's order — a balcony's products are not
  counted;
- with a budget, the budget level is estimated over the whole flat (`budgetLevel`) and the flat is
  held to it as a whole (below);
- the one floor and wall through the flat are the lead room's draw (`withFlatFinish`,
  `flatFinishRoom`: the largest living room or studio);
- the washing machine goes to the hall, the kitchen or the balcony only when no bathroom laid one out
  (`layoutPlan`; in a hall or a kitchen that placement draws nothing, a balcony is laid again round it
  from its own stream);
- the flat hangs one door and one window product through it, for all its openings' widths
  (`withOpeningProducts`), and the partitions the app adds, the entrance's sight and the wiring
  read the plan as a whole.

- **The budget is the whole flat's** (`matchProducts` with `budgetGel`, `lib/design/budget/budget.ts`;
  what the pieces cost is `furnitureCost`, a made-to-measure kitchen by its façade). A flat that
  costs no more as drawn stays as drawn, and no budget changes nothing. Over it, the same draws are
  made again (`replayed`) under a cap, in this order: (1) each slot from the cheaper part of the
  style's own products, the largest part that lands within the budget (`Frugality.share`, found by
  halving), decor from less of it than a room's own pieces; (2) the style's cheapest still too dear,
  another style's product in the slots where it saves the most, as few as it takes
  (`Frugality.saving`), a TV then of any size; (3) in generation alone (`giveUpDecor`), decor given
  up, the least missed first — prints, stools, plants, the bed's rug, floor lamps, armchairs, rugs,
  dressers, bookcases — and what still fits taken back (`withoutDecor`); never a curtain, a lamp or
  what a room is for. A budget no flat reaches gets the cheapest one. What is bought after the
  matcher (taps, a bath's mixer, a kitchen's leg, the hall's mirror, the calculation's picks) is
  taken off what the matcher may spend and the flat furnished again (`layOutFlat`, `BUDGET_TRIES`).
  Joinery and wall decor are not furniture lines and are not counted.
- **Placement** (`LayoutOptions.rng` / `roomRng`): a piece against a wall goes to any spot scoring within
  `SPOT_SPREAD` (10) of the best — another wall of similar merit, another stretch of the same
  wall — the better the likelier (`pickNearBest`); a fixture's pull to its pipe (up to +40) is
  far above the spread, so a toilet stays by the sewer. A corner piece takes any corner nearly as
  empty as the emptiest, a wall-hung piece any wall wide enough (the longer the likelier), the
  kitchen run any long-enough wall when the plan shows no water point.
- **Decor comes and goes** (`OPTIONAL_DECOR`): a print 80 %, a plant 70 %, a floor lamp 95 % (the
  owner wants more of them: bedrooms from 12 m² and offices from 9 m² have one in their program too),
  an armchair or a bookshelf 75 %, a dresser 80 %, a rug 85 % (under the bed 80 %), curtains
  90 %, a roller blind 95 % — of the rooms they would fit in. The pieces a room is for (a bed, a sofa, a toilet) are
  always laid out.
- **Products** (`MatchOptions.rng` / `roomRng`, `generationWeight`): each slot's product is drawn from
  **every** candidate of its kind with a model — the style's own ten times as likely as an
  untagged one (a kindred tag three times), one whose colour is of the style guide's palette a
  third more and whose name or tags carry one of its materials a quarter more (`guideFit`,
  `lib/design/designer/styleGuide.ts`), a price that suits the budget level up to half again
  as likely, one much wider than its slot a seventh, one already placed in another room a third.
  None is ever zero in the draw (`pnpm audit:studio-products` lists, per kind, how many there are
  and which rooms generate them) — but what is filtered out before it never appears: another
  style's big piece while one of the style's own fits (below), what a slot can hold (`slotPool`), a
  kind no program lays out, a product too big for any slot. About 160 of the 934 furniture products did not appear in 1,080
  generated flats ([generation-audit.md](generation-audit.md#c-products-that-can-never-appear)). A
  product that does not fit gives way to another draw (`weightedOrder`). Still one product per
  kind per room.
- **Floors and walls** (`generatedFinish`, [finishes.md](finishes.md)): drawn from the finishes
  like the style's own for the room — but a balcony's and a closed kitchen's floor is the style's
  own whenever the catalogue has it (decision 6).
- **The kitchen run** is made to measure in a drawn material, or about a third of the time a
  shop's unit that fits the run (90–100 % of its length) — taken by its kind, not its name
  (decision 9), when it has a run's shape: worktop-high, a cabinet's depth, 1.8 m or longer, not
  tall units alone (`KIND_BOUNDS`, `lib/design/products/plausibility.ts` — the library files ovens, hobs,
  range cookers and coffee machines under the same kind). In the 792 fixture flats 27 of 858 runs
  are a shop's, of seven products ([generation-audit.md](generation-audit.md), P1).
- **Products that cannot be their kind** are never generated (`kindPool` → `isPlausibleForGeneration`:
  a 30 cm floor lamp, a 2 m door mat, a vase as a print, a TV unit over 90 cm tall, which put the TV at 2 m (the whole-flat check's `tv_too_high`: its middle over 1.45 m) — [catalog.md](../catalog.md#what-generation-refuses)). **The wall cabinets**
  (`kitchen_wall`, in the kitchen's program after the run and the fridge) hang over it: `placeAbove` puts them on
  the run's wall, as long as the run, shortened (to three quarters or half of it, no shorter than
  60 cm) and slid along it to keep a window or a door clear — so a wide window over the middle of
  the run leaves it with none, though a stretch beside the window is clear (an open test in
  `generationRandom.test.ts`) — and on the longest clear wall when the room has no run; made to measure in the run's
  material's wall version, none over a shop's run ([../budget.md](../budget.md#kitchens-a-shops-units-or-made-to-measure-libdesignkitchents)).

The seed is kept in the generation record (`GenerationRecord.seed`) — how a flat is drawn again
from it is in [overview.md](overview.md#generation-versions-and-undo).

## Layout fallbacks that keep rooms furnished (`layout/engine/`, `matcher.ts`)

- **A kitchen's fallbacks** (`kitchenLayout`, Nini's decision 3.5 —
  [design-rules.md](design-rules.md#the-fourth-round-generation-decisions-nini-23-nov-2026)). The
  kitchen is laid as it always was, with its draw; it is judged by `kitchenRank`: how many of its
  must-haves it has — the run (the made-to-measure run is one piece with its sink, its hob and the
  oven under it, `kitchenRunZones`), the fridge and, in a kitchen of its own, a dining table or an
  island, all of one importance — then its worktop, the run and the leg it turns round its corner
  measured before the flat is matched (`kitchenWorktopM` in `kitchenCorner.ts`, the corner pass's own
  search), against `KITCHEN_RUN_M` (2 from 1.8 m, 1 from 1.5 m). Where it lacks a must-have or its
  worktop is short of 1.8 m, her fallbacks are tried in her order, each laid with no draw: **the run
  on another wall** (`KitchenFallback.runEdge`, every wall of 1.2 m or more); **the fridge stood
  first**, on a wall of its own, the run then stopping short of it (`fridgeFirst`: the program with
  the fridge before the run, whose `leaveFor` is then dropped); **a shorter run with the fridge hard
  beside it** (`shorter`: every 15 cm from the longest down to 1.2 m, each slid along the wall from
  either corner then every 10 cm, the fridge at the run's one end or its other first — the fridge's
  room is its width and 2 cm, the pieces a centimetre apart and off the wall's ends, so a 1.98 m wall
  takes a 1.2 m run and a 72 cm fridge; the full-wall tries also take 1.5 and 1.2 m); **a compact
  two-seat table** (`smallTable`, with each of those and alone: the table and chairs laid in a kitchen
  of any size, a table for four tried first, then `COMPACT_TABLE_SIDES_M` — 80 then 70 cm square —
  against a wall turned a quarter so its two seats face each other along it, looked for with a
  chair's floor free either side (`COMPACT_SEAT_M`), else one, else — a kitchen's last — one in
  front of the table, hard against what takes the wall's floor (`flushSpots`: the gap is often the
  table's own size), never a table no chair sits at: `placeCompactTable`). A fallback is kept only when it ranks above what the kitchen had, takes none
  of its pieces (`keepsEveryPiece`, kind by kind) and leaves the worktop no shorter than the room's
  least (1.5 m, a studio's kitchen half 1.2 m — a 1.2 m run with a 1.4 m leg is 2.6 m of worktop)
  where it was longer; the first level that gives the kitchen everything ends the ladder. A studio's
  kitchen half is held to its table too (stage 6, below: in front of the kitchen, at any size of the
  half; where the half has no floor for one, the living half lays it). Her fifth fallback, the L's leg under a window, is the corner pass's
  already (a sill at the worktop or above); her sixth, an island, is laid only where its 1.2 m ring
  fits (17 m² and the geometry; none in the fixtures). In 792 flats: kitchens without a table
  160 → 24 (all #408's), studios without a fridge 48 → 24 (#384's kitchen half, three doors and a
  window: the studio's line, stage 6), studios without a run 24 (#386, the line on the front door);
  L-shaped kitchens 180 → 248, kitchens whose run and leg come to under 1.8 m 48 → 40 (straight runs
  under 1.8 m 152 → 192: a shorter run turning its corner); no room lost a piece. #408's 6.5 m²
  kitchen keeps its 1.68 m run and 1.79 m leg and no fridge: with the fridge beside a 1.2 m run the
  fridge stands in the leg's working floor, and 1.2 m of worktop is a studio's alone.
- **A balcony is furnished** (`BALCONY_PROGRAM`, Nini's decision 3.6) — a program of the layout's
  own, whatever the balcony's size; the shelf's balcony (`ROOM_PROGRAMS.balcony`, an armchair and
  plants, what the starting catalogue's studio room was made from) stays as it was. A compact table
  (`roomPiece`: the dining table as `COMPACT_TABLE_SIDES_M`, against a wall, `prefer: 'opposite-door'`)
  with its chairs facing each other along the wall — two where the balcony's shorter side is 1.5 m or
  more (`BALCONY_TWO_SEATS_M`), one on a narrower balcony (`balconySeats`) — then two planters in its
  corners, off its door's clear floor and across none of its windows or doors (`cornerCoversOpening`;
  a railing is no window: the light comes in over it). The matcher holds a balcony's table, and a
  kitchen's two-seat one, to a product no larger than the slot (`compactTable`: its longer side the
  slot's and 5 cm at most, `COMPACT_TABLE_SLACK_M`, so its chairs sit where the layout kept their
  floor), a step none of whose products is one offering none — another style's bistro table rather
  than the style's own for six; a balcony's chairs are café chairs (`BALCONY_CHAIR_MAX_M`: 60 × 55 cm,
  1 m high at most — no bench, lounge chair or bar stool, where the kind has any). What a balcony
  takes is not counted as used elsewhere (`usedByKind`): the rooms' tables, chairs and plants are drawn
  as with no balcony. In 792 flats every balcony has its table (56 had plants, 616 nothing): 360 with
  two chairs, 312 with one; no catalogue product says it is for outdoors.

- **A bedroom's bed, nightstands and wardrobe are laid out together** (`layoutBedroom`, Nini's
  decision 3.2 — [design-rules.md](design-rules.md#the-fourth-round-generation-decisions-nini-23-nov-2026)).
  A room under 11 m² takes a single bed (`SINGLE_BED_UNDER_M2`, `resolveVariant`). The
  bed is tried by its ladder (`bedRungs`), in her order: the 1.6 m double with its head on a wall,
  the 1.4 m double (`NARROW_DOUBLE_BED_M`), each with **its long side on a wall**
  (`placeBedAlongWall`: 2 cm off the wall, under a window whose sill clears the mattress —
  `BED_SIDE_HEIGHT_M`, 60 cm — never along a door, best with its head in a corner with no window
  behind the headboard, its open side 60 cm free, away from the door and out of its sight; its one
  nightstand stands on the free side, as `placeRelative` finds the wall side shut), then the single
  head on a wall and along one. With each bed, its nightstands as always, then the wardrobe: the
  usual one (a niche, else 1.8 m narrowed to 1.44 and 1.17), else a compact one 1.0 or 0.8 m wide,
  else a shallow one 38 cm deep, 1.2–0.8 m wide (`SMALLER_WARDROBES_M`); where none stands, one
  nightstand in place of two (either side), else none. The first bed with which the wardrobe and a
  nightstand stand is taken — a double "fits" when its essentials do, else the single — then the
  first with its wardrobe (a must), the first with a nightstand, the first bed at all (the bed comes
  first); with no bed, the wardrobe alone. A 1.6 m double that keeps one nightstand gives way to the
  1.4 m one where that keeps both (her 1.4 m double ranks before one nightstand). The room's door
  zone, her first fallback, is decision 12's (above). The first try is the room as it was always
  laid out, with the room's draw; every fallback is laid at its best spot with no draw, so the room's
  decor is drawn from the same numbers whichever bed it got (and a wardrobe in a room under the
  archetype's 8 m², where none was laid before, is laid without a draw too). The essentials come
  first in the program, so the chest of drawers, the rug, the lamps, the plant and the stool are laid
  round them. Over the 792 audit flats: every bedroom has its bed (96 had none) and its wardrobe (100
  had none), 26 have no nightstand (165); 192 doubles in rooms of 9–11 m² are singles by the 11 m²
  rule; the fixtures' doubles all stand 1.6 m head on (the 1.4 m and side-on rungs are exercised by
  the unit tests), 68 singles stand along a wall. Where the single's nightstand would take the only
  wardrobe's floor (#389's 6.27 m² bedroom, open on two sides) the wardrobe wins.

- Storage against a wall, the three-seat sofa and the desk (`NARROWABLE`) retry at 80 % and
  65 % of their default width when
  the full width finds no wall — and the matcher then scores down products wider than the slot
  they were given, so a 2 m cabinet is not dropped into a 1.2 m gap beside a door.
- A centred relative item (TV unit, coffee table) is nudged sideways in growing steps before
  giving up; the spot dead ahead of the sofa is usually a door keepout.
- **A piece that fits its wall may stand on it** (`bestAlongWalls`): a wall as long as the piece
  is wide is tried, corner to corner (`sampleAlong`). A wall used to have to be 25 cm longer than
  the piece — a number no rule asks for — so a 1.84 m wall refused a 1.6 m bed (#388's bedroom had
  none), and a hall, a short kitchen wall and a 2.72 m wall for a 2.7 m corner sofa were passed
  over the same way. The same search finds the first spot of a piece a person adds
  (`placeAdditional`), so that too may now be a wall exactly the piece's width.
- A `fill` ring of dining chairs skips a seat that hits a wall instead of ending the ring. **Every
  chair stands a little under its table** — its seat `DINING_CHAIR_TUCK_M` (12 cm) under the
  edge, from the chair's own depth (`seatSlots`): a ring standing clear of the edge looked set out
  for a photograph — and tucks in further when the room is tight (10 or 18 cm more), tested
  against everything but the table. **A desk chair stands with its seat under the desk** too
  (`gapM` −0.18, tested against everything but the desk). `tucksUnder` in `relations.ts` names
  each chair that slides under a top (`TUCKING_SLOTS`), the top read off the chair's own rule (its
  `to`); the matcher lets the products of such a chair and its
  top overlap (below), and the studio lets a chair stand under its table or desk for the same
  reason ([studio.md](studio.md#direct-manipulation-libdesignmanipulatets)).

## One product per kind per room

Within one room, every slot of a kind gets the same product (six matching dining chairs) —
unless that product does not fit one of the slots, which then gets the next that does
(`placeFitting`, below; a pair of nightstands is then made one again where a product fits both,
`pairsAlike`);
the next room gets the next-best product of the same style tier — generating, another draw, a
product already used three times less likely — so a flat with five pendants hangs five
different lamps. The swap panel lists every candidate for the slot,
matching style first, each with its photo.

## The big pieces in the flat's style, with a way out (`matching/candidates.ts` → `slotSteps`)

A flat's kitchen, sofas, beds, bath, wardrobes and dining table are its style's own
(`STRICT_STYLE_KINDS`, the rulebook's K-15 and Y-7): where the catalogue has any product of the
kind tagged with the style, the slot is drawn from those alone (`kindPool`). When **none of them
fits the slot** — Vintage's one corner sofa is 4.17 × 3.47 m; a style's doubles may all be wider
than the wardrobe beside the bed's slot allows — the slot is not left empty with the room arranged
round it (the owner's decision of 16 Nov 2026). It is offered, in this order, and the first product
that fits takes it:

1. the style's own products of the slot's kind, as drawn (the pick, the draw, the next that fits);
2. for a corner sofa, the style's own **three-seat sofas** (`SMALLER_KIND`);
3. the other styles' products of the slot's kind, **the nearest style first** (`styleAffinity` 1 —
   a kindred tag — before 0);
4. for a corner sofa, the other styles' three-seats.

A double bed takes steps 1 and 3 first, and **a single bed only after every style's doubles**
(`SMALLER_KIND`, `SMALLER_LAST`: a double of another style before a single; Nini's last fallback,
"a single bed when no double fits"). The passes are the outer loop, so a single that keeps a door's
way and a radiator's floor clear is taken before a double that only stands in them. The single beds
generation takes are ones a grown-up sleeps in — 80 cm wide and 1.8 m long or more (`KIND_BOUNDS`):
of the six filed single, a 54 × 122 cm one is not to scale, a 1.31 × 1.66 m daybed is a sofa's length
and a 1.97 m × 85 cm day bed is modelled sideways (RB5); the bed's slot is laid as high as a headboard
(1.05 m), so it is never put under a window sill the catalogue's singles (1.2–1.6 m at the head)
would block. What a slot can hold (`slotPool`) and what the style keeps out of a flat
(`styleRejects`: nothing black in a Scandinavian one) hold at every step. **A product of another
kind makes the piece that kind**: a three-seat in a corner sofa's slot is a `sofa_3seat` in the
`sofa` slot — its label, its swap list and its box are a three-seat's — standing with its back on
the wall the slot's back was on, and the coffee table is measured off it as off any real sofa
(`settledPosition`). The TV unit stays on the wall the engine found for the slot, so behind a
three-seat the screen is the corner sofa's depth further off (the rule check may say so).

**A kind the catalogue has no product of takes another kind's only where the two are the same
thing** — a short table of facts in the matcher (`FILED_AS`, `matching/candidates.ts`), today one line: the bedroom's rug is
laid as `rug_bed` — under the bed — and the catalogue's rugs are all `rug`, so it is given a rug,
and is a `rug` from then on (at the size and place it was laid; its swap list is the rugs). Filling
the same slot (`kindsOfSlot` in `catalog.ts`, what the shelf groups a room's kinds by) does not
make two kinds the same: a blind's slot never takes a curtain (it would be squeezed to the blind's
size), a single bed's never a double, an open shelf's never a bookcase — with no product of its own
kind such a slot stays empty, as does the hall's `shoe_cabinet`, which has no product at all. Where
the kind has products of its own it keeps to them.

Generating, a way out is drawn like the slot's own (`weightedOrder`), but with a draw of its own
(generating a flat, the slot's own stream, `match:<room>:way-out:<slot>`; given one `rng`, a stream
begun from its last number): the pieces matched after it get the products they would have had, and
a flat whose own pieces all fit is the flat it was.

## Who belongs to whom (`lib/design/layout/relations.ts`)

Every question of what goes with what is answered in one module, read off the archetypes' placement
rules where they mean the same thing. They are different questions on purpose:

| Relation | Pieces | Read by |
|---|---|---|
| arranged off (`arrangedOff`) — cannot stand without it | the table below | `withoutOrphans` (generation), the whole-flat check |
| laid off (`laidOffSlots`) — every piece its rule names, preferred ones too | the above, and the fridge (run), the wall cabinets (run), a print (bed, sofa) | the AI check's `heldByMove`: a move that would leave one behind is refused |
| measured off (`measuredRule`, `measuredOff`) — `beside` or `gapM` | nightstand (bed), coffee table (sofa), desk chair (desk), bath mixer (bath) | the matcher's `settledPosition` (stood again off the real anchor) and `followsWhenMatched` (not in the anchor's way until then) |
| placed off (`placedOff`) — measured off, not a companion | nightstand, coffee table, desk chair | the AI check: stood by its anchor again after a fix, not in a replaced anchor's way |
| in front (`inFrontOf`) — `gapM` | coffee table (sofa), desk chair (desk) | the AI check's `settleToWalls` and `clearOfDecor` (through `shiftWithFront`): moves with its anchor |
| seated at (`seatedAt`) — which chairs, by hand (`SEATED_SLOTS`); the table, the chair's rule's `to` | dining chairs (table) | the matcher (seated again round the matched table), the AI check (`reseatChairs`) |
| tucks under (`tucksUnder`) — which chairs, by hand (`TUCKING_SLOTS`); the top, the chair's rule's `to` | dining chair under the table, desk chair under the desk | the studio's `blockersFor`, the matcher's `tuckedChair`, the checks |
| companions (`companionId`, `companionsOf`, `hostOf`) — linked by id | tap (basin), dryer (machine), bath mixer (bath), as the bathroom pass builds them | `carryCompanions`, `withJoinery`, `settleToWalls`, the joinery's stretches |

What a move carries is not what a removal takes: a move carries the companions, what rides on the
piece (`carryRiders`) and, in the AI check, what is placed off it; a removal takes what is arranged
off it — the TV unit and the armchair off the sofa, the rug under the coffee table — and nothing that
merely stood on its top. The bath's mixer is measured off its bath but is no "placed off" piece: it
is its bath's companion, carried by its id. Which chairs tuck is not read off the rules: the dining chair is
pushed in by its seat ring, the desk chair by a gap below zero. Which chairs are seated round a table
is not either (the dining chair's rule has no gap or side). In both, only the membership is written
by hand: the piece a chair is seated at or tucks under is its own rule's `to`, so a rule that sets
the chair by another piece takes its partner with it.

### A piece that is gone takes what was arranged off it

A slot no product fits is dropped (`placeableOnly`) — and so is what the engine arranged off it
(`withoutOrphans`): with no sofa there is no coffee table, armchair or TV unit, with no TV unit no
TV, with neither a coffee table nor a sofa no rug; with no bed no nightstands and no rug under it;
with no table no chairs. `generateScene` calls it wherever it drops pieces: after matching (against the
engine's slots, so each piece is read as it was arranged), after the calculation's picks, and
after the designer's check (`reviewedScene`: a TV goes with the unit the check removed).

Which piece is arranged off which is read from the archetypes' own rules (`arrangedOff`), as the
engine applies them:

| Rule | Pieces | With the other piece gone |
|---|---|---|
| `relative` (off its `to`) | coffee table, TV unit, armchair (sofa) · nightstand (bed) · dining chair (table) · desk chair (desk) · bath mixer (bath) | goes — the engine lays it nowhere without it |
| `wall-mounted` with `onlyAbove` | TV (TV unit) · wall cabinets (run) · tap (basin) · dryer (washing machine) | goes |
| a bathroom's or a toilet's mirror | over the basin, else near it (`mirrorNearBasin`), nowhere else | goes |
| `under` (its `to`, else the room's main piece) | rug (coffee table, else the piece the room is laid out round — `mainSlot`: the sofa, an office's desk) · the bedroom's rug (bed) | stays while either stands, goes with both — the engine lays a rug nowhere in a room with neither (never under whatever stands first: a wardrobe, a bookcase) |
| `wall-mounted` with `above`, no `onlyAbove` | a print (bed, sofa) · a hall's mirror (console) | stays — without the piece the engine hangs it on a wall anyway |
| `wall` with `beside` | fridge (run) | stays — without a run it stands on a wall |

Only what was arranged off a piece that **stood and is gone** goes (the nearest of that slot in the
room as laid): a fridge in a kitchen where no run was ever laid is a missing run, not an orphan.
The whole-flat check (`lib/design/layout/sceneAudit.ts`) reads the same function: a piece of the first
three rows standing in a room without the other is counted as an `orphan`.

## The product has to fit the slot (`matching/fit.ts` → `placeFitting`)

The layout engine sizes a slot from the archetype; the product that fills it has its own
size, often bigger. `matchProducts` now takes the rooms and, for every floor-standing slot,
checks the preferred product's real footprint at the slot — nudged inside the room when it
only just pokes out — against the polygon and the other pieces. A product that does not fit
gives way to the next-best that does; when nothing fits — of the slot's own products, then of its
ways out (above) — the slot stays empty. Before this a 3.2 m sofa in a 2.4 m room sat through the
window.

**A product keeps clear what the layout kept clear, wherever one can** (the slot's second test,
tried first): a door's way (`inDoorway`: its clear floor by the room, above), the floor the
layout was told to keep clear (`MatchOptions.keepClear`, which `generateScene` fills with the
layout's own `obstacles` — the strip before each radiator, the columns, the floor behind a
partition; under a towel rail, only for a product that reaches up to the rail's bottom) and, for anything but the kitchen's own furniture (the run, the wall cabinets, the
island, the fridge), the working floor in front of a kitchen run (`KITCHEN_CIRCULATION_M`,
`workingFloor`), and what the layout keeps clear round a piece (`keptRound`, as the layout's
`stand` keeps it: a WC's 40 cm either side of its centre, `WC_SIDE_M`, as deep as the WC — not its
cistern's box besides —, an island's 1.2 m all round, `ISLAND_CLEAR_M`) — a product stands in no
other's, has none in its own, and its own is inside the room. The engine keeps all of that free of its slots, but a product is rarely its slot's
size — a third of the double beds placed are over a quarter wider — and the fit test knew only the
room, the windows and the pieces. So each slot is gone through four times (`fitPasses`): first
only a product that also keeps those clear, through every step of the slot's order (above:
another style's bed that keeps out of a door's way before the style's own that stands in it); when
none does, by the room, the windows and the pieces alone; and when none does either, the two
again as the matcher had them, each piece its own box and nothing kept round a WC or an island —
what the layout kept clear first, then the room and the pieces alone — so that no room loses a
piece for it, and one none of whose products keeps out of a tray still keeps a door's way where it
did. A floor lamp and a plant (`SPARED`) are never given by the tries that leave the door out: the
room goes without. **Every piece is the floor it takes once generation has built round it** (`builtFloor`) in
the first two: a shower its tray and glass
(`floorTaken`), not the column at its back — both a shower in a product's way and a shower product
tested itself — and a WC with its back on a wall the box of its concealed cistern behind it too
(`WC_BOX_DEPTH_M`, which `wcBoxes` builds behind every WC and which stands the WC that much further
out, `clearOfDecor`). The fit test measured the column and the WC as matched: a WC across a
narrow bathroom from the shower was pushed into the tray by its box (or, where that push was
refused, stood inside its own box). A WC that fits only into a tray still stands there in the last
passes rather than not at all. A calculator pick is fitted as built too (`fitPick` passes
`asBuilt`): it stands in no shower's tray and clear of a WC's box, and its careful pass keeps what is
kept round a WC or an island — a pick never stands in another object (Nini's decision 13, below).
**The AI designer's
pick is held to the same** (`MatchOptions.picks`): a pick that fits its slot only by standing in a
door's way, on keep-clear floor or on a run's working floor gives way to a product that keeps them
clear — the room's other candidates, then the slot's ways out — and takes the slot only when no
product does. The rugs and the
curtains are sized to the room by the layout and take any product. **A door mat and a hanging
lamp** are in no piece's way either, but have a size of their own (`liesWithinRoom`): the mat
takes the first product that lies inside its room — its edge by the door, eased in like any piece
— and the lamp the first that hangs within the room where it is hung; with none that does, the
one drawn. (The catalogue files five of six door mats 2.03 × 1.27 m and a cluster of lamps
3.16 × 3.96 m.) The mat is not tested for the door's way: the layout lays it inside the front door. On the fixture flats this took the floor pieces within 90 cm of a door from 146 to 25
in 360 flats (the 25: kitchen runs and their legs, and chairs seated round a table, which have no
other place to stand). With the door's clear floor by room (23 Nov) it is 51 in 792 flats, all
dining chairs and a few nightstands: a chair re-seated round a smaller real table where none of
its table's seats keeps clear stands in the way in the last passes (`fitPasses`).

**What hangs on a wall at its own size** (`hangFitting`: a print, a mirror) is tested too, by the
wall (`hangFault`, `lib/design/layout/hanging.ts`): between the wall's two ends (edges in line are one
wall), under the ceiling, across no door, window or archway, and in nothing that hangs or stands
there. Over a bed, a sofa, a basin or a console every product is tried centred first, then moved
along up to 30 cm (`HANG_OFF_ANCHOR_M`); a print none of which hangs there (a four-poster) goes to
the nearest free place on that wall, a mirror stays with its basin or console. On a free wall each
is moved along to the nearest place it fits. When none fits, nothing hangs. The bathroom pass
holds a wall tap and a bath's wall mixer to the same test (a 78 cm waterfall panel beside a window
gives way to a narrower one, else to one moved along inside the basin's or the bath's width), the hall's full-height mirror is no wider than its stretch, and the AI check's
swap of a hung piece is dropped where it would fail it. The whole-flat check counts
`hung_past_wall` (through the next wall or the ceiling) and `hung_across_opening`.

**The other pieces are the ones that stand**: those already matched at the size they got, those
still to be matched at their archetype's. A slot that got no product is not there — it is in no
later piece's way, nothing is measured off it and nothing hangs clear of it (`settled` holds the
matched pieces only; a chair's turn at its table is counted off every slot gone through, `seen`).
A countertop basin the matcher lifted to washing height still takes its floor for the pieces
matched after it — the bathroom pass builds its vanity there: a shower cabin wider than its slot
stood under one, no vanity could be built and the basin hung in the air.

**Two pieces may touch by 2 cm, and a chair the engine tucked under its table may stand under
it by half its depth** (`tuckedChair`, with the studio's pair rule `tucksUnder`). A seat the
engine pushed in (above) overlaps its table's slot by up to 15 cm, and with every pair held to
the 2 cm the matcher found no product for the table nor for the chairs tucked under it:
`generate` dropped them (`placeableOnly`) and left the other chairs round empty floor, and
where the tuck was only 3 cm it took a far smaller table that cleared it (0.8 × 0.8 in a
1.6 × 0.9 slot). Half the chair is its seat under the table's top and its back clear of it:
a table product bigger than its slot reaches no further over the chair than that, while a
deeper chair in the same place — its seat further in, its back further out — still fits and
the six chairs stay a set. Only the engine's tucks count, read off the slots as laid out
(`slots`): a chair it seated clear of the table keeps the table to the 2 cm, as before.
Letting any chair and table overlap freely, as the studio does for a person, let bigger table
products stand over chairs the engine had seated clear — some chairs all but wholly under —
and changed the table in 53 local rooms where the engine had tucked no chair.

## A calculator pick that fits nowhere (`placeFurniturePicks`, `lib/design/layout/pickFit.ts`)

A furniture pick from the calculator is the person's choice: never replaced by another product,
never resized, and — Nini's decision 13 ([design-rules.md](design-rules.md#the-fourth-round-generation-decisions-nini-23-nov-2026))
— never out of its room or in another object. `placeFurniturePicks` (`applyFurniturePicks` is its
items alone) puts each pick into the laid-out flat after the bathroom, hall and bedroom passes and
the corner kitchens, in her order, each step tried only when the one before has no place:

A dining table picked for a **living room** with no slot of its own for one can end up against the
sofa (`diningCluster`), between it and the TV (`inTheView`) or nowhere. The lounge is then laid out again round a place kept for it
(`tablePlaces` in `generateScene.ts`: along the walls, off the doors' ways, the sofa, the TV, its unit
and the coffee table all still laid, the table out of the sitting group and the view), up to eight places
furnished whole and the best kept: only pieces that make way for a pick (`yieldsToPick`) may go,
the fewest, and no piece put in a door's way nor the TV off the sofa where another place avoids it.
The place is chosen with the engine's own products, so the AI designer's slots stay those it was
briefed with. The pick then tries that place first (`PickOptions.reserved`).
  The table is tried hard in a corner first. "Crowds" (`crowds`) means nearer the sofa than a 73 cm way
  past it, or before the screen: the 1.2 m a laid table keeps is more than a small room has beside a
  3 m one, so the audit still notes `clustered` there. No other pick, nor what moves for one, takes the
  kept floor (`ReservedPlace.floor`); a picture or a rug may be lost to it, at a dearer cost than a lamp.

0. **Its slot, else its kind's spot** — the room's slot of its kind (or its slot kind) through the
   matcher's fit test (`fitPick` → `placeFitting` as built), else the spot its kind's rule gives it
   at its own size (`placeAdditional`). Clear of the joinery built so far (a wall of wardrobe, a
   vanity, a column, a bath's box — `decorFootprint`, but what was built for the piece it replaces),
   a WC with its cistern's box in front of it (`builtFloor`); a door mat or a hanging lamp only where
   it lies or hangs within the room.
1. **Another place in the room** (`pickPoses`): its back to every stretch of every wall, every 10 cm
   (the walls before a room separator's open line), the nearest the slot first; a bed, a desk or a
   table its long side to a wall too; a table, an armchair or a chair on the free floor as well.
2. **The room's secondary pieces make way** (generation only): a place where only pieces that give
   way stand (`yieldsToPick`: laid by the engine, on the floor, nobody's choice — not a pick, not
   placed in the studio, not locked or pinned — not what the room is for, `pickKeeps`: the bed, the
   wardrobe, the sofa, the TV unit, the kitchen, the bathroom's fixtures, the desk, a kitchen's or a
   studio's dining table; nor a piece a pick in the room is arranged off), the fewest and least
   important first (100 + the archetype's priority each). Each is then moved to a free spot in the
   room (its kind's rule first), else given a smaller product of its kind — the closest in look, the
   largest first, eight tried — at its place or a free spot, else taken out (what was arranged off it
   goes with it, `withoutOrphans`). The same is done to what the engine placed off the piece a pick
   replaced that cannot be seated again beside it (the nightstands of a wider bed).
3. **Another room of the same type** (`plan.rooms`, the largest first), steps 0–2 again there; the
   piece carries `pickedFor` — the room it was picked for — so the studio can say so, and a pick put
   in again counts for that room (`holds`), not placed twice.
4. **Left out of the 3D**: its slot keeps the style's piece, and the outcome is `unplaced` —
   `generateScene` keeps those in `generation.unplacedPicks` (`unplacedPicksOf`), the studio lists
   them ([studio.md](studio.md#the-calculators-picks-in-the-studio)). Every pick stays in the
   calculation's list and summary, where picks are priced and ordered from.

Steps 0–2 keep a door's way and the kept-clear floor clear first in the pick's room, then in the
others of its type, and only then all of it again by the room and the pieces alone — a door's way
is part of where a piece can go. Even then every door still opens and the room is walked through
(`doorsUsable`: decision 12's swing, way in and way on), else the pick is left out and listed. Whole-flat fixtures picked in the catalogue (a WC, a pendant) go
into every slot of their kind through steps 0–2 in that slot's room; a room with no place keeps the
style's piece, and one no slot in the flat could take is left out (`roomId` null). Picks applied
to a flat already laid out (`applyPendingPicks` in the studio) keep the floor `generateScene` keeps
clear (`keptClear`) and the joinery, but skip step 2 and only *move* what was placed off a replaced
piece — the flat is the person's, and a save that swaps or removes their pieces is refused on a plan
without the catalogue (`sceneGuard`). The tidy-up after generation does not push a pick to a wall
(`settleToWalls` skips them): pushed, a free-standing pick went into the joinery there.

Measured on the fixture plans (264 flats — 33 plans × 4 styles × 2 draws — each room picking half
its floor pieces again in a random product of their kind, 3,489 picks, and one piece of a kind it
had no slot for, 1,527 picks; the scratch script is not in the repo): picks out of the room 373 → 0,
in another piece 302 → 0, in a shower's tray 77 → 0, in joinery 121 → 0; dropped without a word
228 → 0. Of the slot picks: 2,175 in their slot, 725 elsewhere in the room (474 at their kind's spot,
251 turned or along another wall), 54 with the room's pieces making way, 29 in another room, 171
left out (335 the room already held). Of the picks with no slot: 903 at their kind's spot, 283 along
another wall, 58 with pieces making way, 44 in another room, 227 left out. Generated pieces given up
for picks: 140 moved, 51 smaller, 28 taken out. A pick on a door's clear floor (the last pass):
slot picks 103 → 69, no-slot picks 36 → 100 — the no-slot picks that stood out of the room or in a
piece before now stand, some only there. `pnpm audit:generation --seeds 6` (no picks) is unchanged.

## Pieces measured from the real products (`settledPosition`, `settledElevation`)

The engine lays a room out with the archetypes' sizes; the products that fill the slots have their
own. The matcher re-measures every piece from the product it got, so the room still looks arranged:

- **A piece with its back on a wall keeps it there** (`backOnWall`): a deeper wardrobe does not poke
  into the wall, a shallower bed does not stand off it. It used to keep the slot's centre, so a
  product shallower than the archetype stood away from the wall by the difference. A corner piece
  (the shower) is taken back to the wall it turned its back to.
- **Pieces placed off another are measured from both pieces' sizes** — the `relative` rule's
  `beside`, `gapM` and `toWall`: a nightstand stands beside the bed's head, its back in line with the
  bed's (on the wall), 4 cm off the bed's side (`beside`); the coffee table 42 cm of clear floor off
  the sofa's front (`gapM`); the desk chair 18 cm under the desk (`gapM` −0.18); the TV unit against
  the wall the sofa faces when that leaves 1.5–4.2 m of floor between them (`toWall`), else 3 m off
  as before — a spot whose wall is clear of windows up to 1.5 m (`TV_TOP_M`, `blocksWindow`) first,
  since the TV hangs over it; one under a window only when no other fits. The engine places them so with the archetypes' sizes (`relativeSpots`), the matcher
  again with the products' (`settledPosition`, from the anchor as matched). The nightstand rule used
  to be "5 cm behind the bed's centre, 1.06 m to the side": every nightstand stood by the middle of
  the bed. A piece still to be matched that follows this one (the nightstands of a bed being matched)
  is not in its way: they move to it once it is matched — a wider bed used to be refused because the
  nightstands at the archetype's positions were in its way.
- **A double bed takes the middle of the wall furthest from the door**, with room for a nightstand
  each side (+14 for a spot whose 55 cm each side, at the head, is in the room, off every opening on
  that wall and clear of everything already placed — a door's swing included; a stronger pull to the
  middle — 20 points at the middle, falling off to the ends — and a narrower draw than other
  pieces get — `BED_SPREAD`, 3 points: another wall of the same merit, or within about 25 cm of the
  middle, rather than another stretch of the same wall; a bed drawn 50–80 cm off the middle left a
  wider real bed room for one nightstand). The "opposite the door" preference used to score each spot's own distance from the door,
  so the far corner beat the middle of the wall and left room for one nightstand; and the free-side
  test looked only at the wall's own openings, so a door on the side wall pushed a bed to 45 cm off
  the far wall, and that side's nightstand had to be a narrower one.
- **A big piece leaves room to walk past it** (a bed, a sofa, a wardrobe: `isLargeSize`): a spot that
  would leave 15–60 cm between its long side and the room's edge — what the studio flags amber
  (`tightSpots`) — scores 16 less than it would, so it is taken only when nothing better is left.
- **Both nightstands are one product** (`pairsAlike`, after matching; `PAIRED_SLOTS`): when the
  room's product did not fit one side and that side got another, each product the pair got is tried
  on both — the one most of it has first, then the narrowest — and the first that fits both, each
  beside the bed, takes the pair. The designer's check replaces both or neither (`applyReviewFixes`).
  **A nightstand that found no room beside the real bed is tried again once the room stands**
  (`completePairs`, before `pairsAlike`): matched before the pieces laid after it, it was refused by
  their slots at the archetypes' sizes — a bed wider than its slot stands its nightstand into the
  floor lamp's or the plant's slot in the corner, whose product then turns out 11 cm wide. The
  pair's product first, then the slot's others from the narrowest, through the same passes; with
  none that fits beside the bed among the pieces as matched, the side stays without. Nothing is
  drawn for it, so no other piece changes.
  **A room's dining chairs are one product too**: once its first chair is placed, a seat that chair
  does not fit is left empty rather than given another — a step stool stood among six dining chairs.
  A piece the check replaces is re-measured as the matcher would (`settledPosition`): a wider fridge
  against the end of the run, not 2 cm under its wall cabinets.
- **The kitchen run takes a wall with no window first** (2.2 m or longer; the water point, when the
  plan has one, still decides): the wall cabinets and the backsplash need the wall over the worktop,
  and a run under a window had them shortened round it or none at all. **A shop's unit is taken for
  the run only when it is shaped like one** — at least 1.8 m long, 55–72 cm deep, 85 cm high or more
  (a range cooker filed under kitchen units, 166 × 67 × 80 cm, was taken for the whole kitchen) —
  and stands with its back on the run's wall at its own depth.
- **A short run turns the corner** (`fitKitchenCorners`, `lib/design/layout/kitchenCorner.ts`, after the
  bathroom, hall and bedroom passes): a made-to-measure run under 2.6 m standing in a corner whose
  next wall is free gets a leg along it and wall cabinets over the leg, furniture copied from the run's — an L-shaped kitchen
  ([../budget.md](../budget.md#a-corner-l-shaped-kitchen-libdesignkitchencornerts)). The leg and
  the run stretched into its corner keep off the floor a radiator keeps clear — the very strips the
  layout stood the run clear of: `generateScene` reads them off the plan once (`radiatorKeepouts`,
  by where the radiator stands) and hands the same ones to the layout as obstacles and to the pass
  (`fitKitchenCorners`' last argument; `radiatorFloor` in `kitchenCorner.ts`). The pass is fitted
  in the rooms under their ceilings and must not read the strips again from those: a radiator
  nobody set the sections of is as long as its room's height asks, so under a lowered ceiling the
  strip came out a section shorter than the one the layout and the check use. The pass used to
  read each radiator by the room id stored on it, as a 90 cm square: one whose id named a room the
  plan no longer had was no obstacle, and #408's leg stood on its strip on every draw. A corner a
  person makes by hand in the studio keeps off the same strips (`radiatorObstacles(plan)`, the
  store's `setKitchenCorner` and `setKitchenLegLength`). A piece beside the run on its wall — the
  fridge at its end — up to 16 cm deeper than the run (`IN_LINE_M`) does not count as standing in
  the leg's working floor: that is how a 1.6-1.8 m wide kitchen has a 1.25 m run, a leg and a fridge
  (its worktop else measured 1.25 m, under the 1.5 m it is held to, and the fridge was given up).
  Still with no fridge: some 2.0 × 2.5 m kitchens with the door in the middle of the short wall.
- **A small kitchen goes on one wall**: the run, the fridge at its end, the wall cabinets over the
  run. The run tries first to start in one corner and leave the other end of the wall for the fridge
  (`leaveFor: 'fridge'` — the fridge's width and 8 cm, clear of openings and door swings), and only
  then runs the whole wall as before; the fridge (placed next, `beside: 'kitchen_run'`) scores +40
  hard against an end of the run on its wall, backs in line, 2 cm off it; the wall cabinets come
  after the fridge in the program, so they hang over the run alone — and only over a run: where a
  window or a door leaves no place over it there are none (`onlyAbove`), never cupboards on a bare
  wall across the room (the whole-flat check's `cabinets_no_run`). The matcher keeps a real fridge
  of another width against the run's end (`settledPosition`). The cabinets used to be placed before
  the fridge, which then stood at the run's end under them.
- **A TV over the TV unit** (`tv`, after the unit in the living room's program; `onlyAbove`, so
  none where the room has no unit): laid out on the unit's wall, centred over it, its middle at
  1.05 m (seated eye level, the design rules' `TV_CENTRE_M`), as wide as a 65" TV — or, where the sofa's distance asks a larger one (`tvInchesFor`), as wide as that, first — and no wider than the unit — smaller (85 %, 70 %) and slid along the
  unit when that would cover a window beside it (a unit running past a window had no TV at all).
  The wall is the edge behind the unit and the edges that run on from it in line (`wallRun`,
  `lib/design/plan/planGeometry.ts`): one wall drawn as two edges is one wall, the TV may hang across
  the joint, and a window or a door in either edge is in its way — measured against the one edge
  nearest the unit's middle, a TV over a unit that stood across the joint "ran past the wall's
  end" and the unit was left without one. The same holds for whatever else is hung over a piece
  (`placeAbove`: the wall cabinets, a mirror, a print).
  Over a unit standing free in the room (its back to no wall — a big room's sofa faces a wall too
  far off for the unit to stand against) the slot is on the unit's top, and only a TV on a stand
  fills it.
  **The TV's size by the sofa's distance** (Nini's decision 1, agreed 23 Nov; `tvInchesFor` in
  rules.ts, `tvsForDistance` in the matcher): about 55″ at 2.5 m, 65″ at 3 m, 75″ at 3.5 m, between
  them in step (20″ a metre, on below 2.5 m and up to 4.2 m) and the largest from 4.2 m, measured
  from the sofa's middle to the TV's. The matcher takes the smallest size at least as large as that
  among the TVs the slot takes — by weight, not by filter (the others ×10⁻⁶, a score 1000 lower), so
  another size is still tried where the one asked for does not fit, and the draw takes as many
  numbers as it always did. A TV's size is read off its name (`55"`), else its width (`tvInches`:
  2.24 cm an inch — the retro TV 60 cm wide is a 27″). The fixture catalogue's TVs are 50″, 55″ and
  65″: from about 2.55 m every TV is a 65″.
  Matched, only a TV no wider than its slot (none rather than one across the window); one on its
  own stand (deeper than 12 cm, `onStand`) **stands on the unit's top**, in the middle of it front
  to back, and only one no wider than the unit (`slotPool`); a flat one **hangs on the wall over it**, its back where the unit's back is,
  12 cm clear of its top (`settledElevation`, `hungPosition`). A standing TV moves with its unit
  (`shiftWithFront`), and a TV on the wall is hung on a slab behind it, not inside it
  (`clearOfDecor`). The studio's swap hangs or stands a TV again for the new product (`rehung`).
- **Pieces on a wall hang over their piece** (`wall-mounted` with `above`): the wall cabinets over
  the run (`stretch`: as long as it), the mirror over the basin — or over the hallway's console — its
  middle at 1.55 m, a print over the bed or the sofa, its middle at 1.45 m; each at least 15 cm over
  the piece's top, its own width, centred on it. With none of those pieces, any clear wall as before.
  **Nothing hangs into what stands below it** (`hangsIntoFloorPiece`): a mirror used to hang 45 cm
  off the floor over the washing machine. **Nor into what already hangs under it on its wall**
  (`hungClearOfHung`): a piece whose slot was laid over another hung piece hangs its own gap over
  that piece's top — a print laid over the TV was hung 25 cm over the unit, inside the TV standing
  on it — and stays where it was when that would take it through the ceiling. The AI check's swap
  hangs its piece the same way (`rehungClear`); the studio's own swap keeps `rehung`.
- **The height of a hung piece comes from the product and its rule** (`settledElevation`), never
  from the piece it replaces (a wall mirror swapped in for a floor mirror stood on the floor with
  it): a mirror's middle at 1.5 m, a print's at the rule's height (1.45 m over a bed or a sofa),
  each clear of anything standing below by 12 cm; a mirror as tall as a person and deep enough to
  stand (a floor mirror on its stand) stands on the floor, a flat one hangs 30 cm off it
  (`hungPosition` keeps its back on the wall at its depth). A basin too short to stand (countertop,
  wall-hung, under `COUNTERTOP_BASIN_MAX_M`) is lifted, its top at a basin's height (`BASIN_TOP_M`, 85 cm). **A hanging lamp hangs from the ceiling by its own
  length**, its bottom no lower than 1.9 m (1.45 m over a table): every pendant used to hang at
  2.25 m whatever its length, so a 0.9 m one went through the ceiling; the slot takes only lamps
  short enough (`slotPool`) — and, where any of them is, one whose bottom also hangs clear of what
  stands under it by 12 cm (`MATCHED_ABOVE_GAP_M`): a lamp hung into a canopy bed 2.45 m tall
  gives way to a shorter one. With none that clears, the shortest of the lamps that hang (a 2.7 m
  room over a canopy bed leaves 13 cm). Of those that clear, a large lamp where one hangs and small
  ones where two or three will hang down a long table (`pendantSizing`); the pendant hangs over what
  it lights — the dining table, the island, the coffee table, the bed's middle — and what hangs from
  the ceiling is matched last, over the table as bought (Nini's decision 10b:
  [technical-and-fittings.md](technical-and-fittings.md), `lib/design/technical/ceilingLights.ts`).
- **No tall product stands across a window** (`blocksWindow`, `lib/design/layout/manipulate.ts`: a piece
  with its back to the window's wall, taller than the sill by 5 cm, across its width): the matcher
  passes over one (a wardrobe for a dresser slot under a window), and a shop's kitchen unit with
  wall cabinets is not taken for a run under a window.
- **Dining chairs sit round the table as matched** (`seatsAtTable`, on `seatSlots` with the real
  table): each chair at **its own seat** — the one that answers to the seat the engine gave it
  round the table as laid: on the same side of the table, the nearest along it (`seatingAt`,
  `seatPlace`; of two as near, the one nearer the middle, so two chairs laid before a 1.2 m table
  take the middle two seats of a 2.4 m one). The engine seats no chair where a wall or a piece is
  behind the seat, so the chairs it laid say which sides of the table can be sat at; the n-th chair
  taking the n-th seat sent every other chair of a table against a wall to the wall's side, where
  it did not fit, and the room lost it. A chair whose own seat is not there (a real table too
  shallow for a seat at its ends, or with fewer along a side) or does not fit tries the seats that
  are no chair's, in the table's order, and sits at the first where it fits; a chair with no seat
  left to try goes — six chairs used to stand round a 0.8 m round table. A seat is 60 cm of table
  edge (`DINING_SEAT_M`). Chairs still to be seated are in neither the table's nor one another's
  way, and a re-seated chair counts as tucked in (its seat 12 cm under the edge). A bigger table no
  longer gives way to the chairs round its slot.
- **Tidied once everything stands** (`designStore.generate`, after the decor is fitted; again
  after the AI check — `lib/design/designer/aiProposal.ts`): every piece the engine stands against a wall
  back against it (`settleToWalls`, with what stands in front of it — the desk chair, the coffee
  table — moved the same, each tested as the solid it is on the floor and kept inside its own room:
  a step square to a wall drawn a hair off square is taken back into the room's bounds; a piece
  that travels with its host, a bath's floor mixer, stays by its bath); nothing standing in built decor (`clearOfDecor`: moved off it by the
  decor's depth, `decorDepth`); the lamps and ceiling points under a cove's lowered panel hung from
  it (`underCeilingDecor`).
- **What a slot can hold** (`slotPool`, before the draw): a basin that stands on the floor (60 cm or
  taller — a countertop basin needs a counter the flat has not got; the library also files taps and
  mixer panels under the kind), and in a bathroom or toilet a mirror that hangs flat and is no taller
  than 1.2 m; a WC's slot takes no bidet (`isBidet` — the library files two under toilets, and a small
  bathroom's shorter WC drew the shorter of them: 48 → 76 in 792 flats, now 0). **A hall's mirror** is the full-height one (`isFullHeightMirror`: 1.4 m or taller, flat,
  no wider than 90 cm) only where the wall under its slot is free from the floor up; over the
  console, or anything else standing there (`standingBelow`), it is one that hangs clear of the
  piece's top and under the ceiling (`settledElevation` says where each would hang) — and when the
  catalogue has none that does, the mirror it would have had. The hall pass hangs the full-height
  mirror across from the wardrobe it builds ([design-rules.md](design-rules.md), E-8). The swap list
  still offers the rest.

## Nothing stands through a wall

Every spot a layout rule tries is judged by `fitsInRoom`, which is `boxInPolygon`
(`lib/design/plan/planGeometry.ts`): every corner of the piece's box in the room's outline, and no edge
of the outline running through the box (a wall it only touches does not count: 5 mm of slack,
`wallsEnterBox`). This covers the wall, the wall run, the centre, the corner, the pieces placed
off another (the TV unit, the coffee table, the chairs round a table), the rug under a piece and
any free floor. The matcher checks a product's real footprint at its slot the same way
(`placeFitting` → `footprintInRoom`). Corners alone let the end of a partial wall stand inside a
box whose four corners were all on the floor. In test project #219 the living room's TV unit,
placed 3 m off the sofa and nudged sideways, stood on the tip of a diagonal partial wall with the
rug under it; with the wall test it takes the next spot along. The corners are still tested
exactly. Giving them the same slack as the walls let pieces into spots just past the outline
that the engine never took, and changed the layout of about a hundred local rooms; comparing
every local plan before and after, the wall test alone changed only #219's living room and its
copy.

The box judged is exact at a right angle on both sides of that test: the engine's `boxFor`
squares the rotation, and the studio's and the matcher's `footprintOf` squares its cosine and
sine (`Math.cos(-Math.PI / 2)` is 6e-17, not 0), so a piece the engine placed is judged by the
numbers the engine judged it by. The noise put a bed the engine had pushed flush into a corner
at −π/2 1e-16 m past the wall, and the studio outlined it red; wherever a product stood flush
against a wall, or touched a neighbour by exactly the 2 cm allowed, it also decided the
matcher's choice between two products.

**The matcher's product is in its room flush against any wall** (`footprintInRoom`, the studio's
test too: `boxInPolygon` a nanometre in from the box's sides). A product that pokes out of its
slot is eased back inside the room's box (`clampInsideRoom`), which leaves it exactly on the
wall, and the exact corner test's ray cast counts a point on an east or south wall (the larger x
or z) as outside and one on a west or north wall as inside — so on two sides of every room a
product that only just fitted gave way to a next-best: a smaller plant in the corner, another
wardrobe or dresser. Laid out again with the nanometre, the local plans in the four styles
changed 993 product choices, 911 of them on an east or south wall (mostly plants, then
wardrobes, dressers, bookshelves and toilets), in 307 of 312 project-and-style runs; 15 slots
that had been left empty got a product, and none lost one. The engine's own spots are unchanged:
it keeps the exact test — so of the two spots hard in the corners at a wall's ends, the engine
never takes the one on an east or south wall. Giving `fitsInRoom` the nanometre was measured on
the generation fixtures (16 Nov 2026, 120 flats) and not done: the layout is greedy, and the
newly allowed corners gain four showers and two studio runs but cost a bathroom its basin and
mirror (#381 r8: the basin takes the corner by its pipe and leaves the WC no way past), another
its mirror (#407: a mirror as wide as a basin hard in the corner is "past the wall's end" by a
rounding error), five nightstands and three wardrobes — it waits for the rooms' own rules of who
gives way ([generation-audit.md](generation-audit.md), RB6).

## Tight passages (`lib/design/layout/clearance.ts`)

`tightSpots` flags a piece a person could not get past: a big piece (≥ 0.8 m², ≥ 1.2 m
long) with less than 60 cm between its long side and a wall, two big pieces less than 35 cm
apart, or anything within 30 cm of a doorway's inside point. Small things (chairs, a
nightstand), the short ends of big ones, floating pieces, and pieces that touch or all but
touch — a gap under 15 cm (`NO_PASSAGE_M`) is nobody's way through (a desk stood 6 cm off its wall
in front of a wall panel was flagged) — do not count; the first version flagged half the flat. The gap to a wall is measured to the room's bounding
box, and a doorway's inside point is 45 cm into the room. Rooms a room separator divides are
judged as one floor (`openFloor`; `tightSpotsByItem` takes each floor once). The box is the
floor's, so a separator is no wall to be squeezed against, and two pieces facing each other
across the line are a passage like any other. The viewer draws an amber outline
around every flagged item and a generic warning floats above the tray. It is a warning, not a
rule: the layout is still saved as arranged.

## Tests

`tests/unit/design/studioComposition.test.ts` (stage 6: the line generation may place and the
person's kept, the candidate lines, a studio's kitchen placed by its water and off its front door
with its run, fridge, table, sofa and a TV on a wall, the chosen line written onto the plan and the
same whatever the seed, a studio's sofa never a corner one, `diningCluster`, a living room's dining
zones, `zonesReached`),
`tests/unit/design/pickFit.test.ts` (decision 13: a pick stood elsewhere in its room before
anything moves, the bookshelf making way for a long sofa and never the wardrobe or the desk, nothing
moved in the studio, another bedroom taking the bed its own room has no place for — `pickedFor`, not
placed twice — and none of another type, what gives way, every other place in a room, the studio's
statuses, the scene's schema keeping both records, and a real plan's flat with every piece picked
again in the largest product of its kind: no pick out of its room or in another piece),
`tests/unit/design/bathroomFallbacks.test.ts` (a small bathroom's fallbacks: the shower across the
end of a narrow room with its glass in front only, a smaller WC and a compact basin, a 70 × 90 shower
last and named by the check, a roomy bathroom without either, the mirror near a basin under a window,
the WC and the basin kept where the door leaves no shower; the must-haves' order, `wetRank`; a WC's
slot takes no bidet),
`tests/unit/design/showerGlass.test.ts` (the tray found from the piece, the glass off the walls
and round the matched column, following the shower, resized with its wall side kept),
`tests/unit/design/autoPartitions.test.ts` (the entrance screen run to the corner, a free one, none
into a hall or a shallow room, none run on into a window, a door or an archway — shorter, then a
shallower lobby, then turned, then none — a screen stopped short of an open line with a way through
of 90 or 80 cm, an en-suite's lobby, nothing added twice and the floor behind a screen that stands — the entrance's and the
en-suite's — kept free when the flat is laid out again; the fixture plans altered to qualify
generated with their screens),
`tests/unit/design/styleRules.test.ts` (the flat's one floor and wall, an open kitchen and a
floor chosen by hand; no black in a Scandinavian flat; a picture's height; blinds or curtains by
style and room, a blind's size and height, sold one a window),
`tests/unit/design/matcher.test.ts` (same product per kind per room, rotation between rooms,
fit with rooms, not through the end of a partial wall, the model filter, a product flush in each
corner of a room, a chair tucked under its table — both get products, no table over more than
half the chair, a chair seated clear still in the table's way),
`tests/unit/design/matcherStyle.test.ts` (a slot none of the style's own fits: a three-seat of the
style in a corner sofa's slot, then the nearest other style's, a double bed's another style's double
before a single and a single only where no double fits, no single that is not to scale, no
black in a Scandinavian flat's way out, the same product for the same seed where an own one fits; a
kind with no product takes its slot's other kinds'),
`tests/unit/design/matcherFit.test.ts` (a slot that got no product in nothing's way; a door's
way, the keep-clear floor and a run's working floor kept clear wherever a product does, and the
piece kept where none does; a door mat and a hanging lamp within the room; the chairs of a table
against a wall at their own seats, at a free one where theirs is not there or does not fit),
`tests/unit/design/relations.test.ts` (which piece each kind is arranged off, what goes with a
piece that is gone and what stays, a generated room whose sofa or bed no product fits; each
relation's members, read from the one source),
`tests/unit/design/hallLiving.test.ts` (the hall's mirror over the console and the full-height one
on a free wall or across from the built wardrobe),
`tests/unit/design/autoLayout.test.ts` (`boxInPolygon` — the gap of a U, touching a wall — `wallRun`
— edges in line joined, a corner and a left-out edge ending the wall — and
nothing of a layout standing through a wall, on project 219's corner),
`tests/unit/design/layoutRules.test.ts` (the rules a room is laid out by, each on a small room: a
living room open onto the next room has its TV unit on a wall with the whole of its back, on every
draw, and one with no wall for it keeps its unit; a TV hangs across the joint of a wall drawn as
two edges, clear of a window in the next edge; a 1.6 m bed on a 1.84 m wall (`placeAdditional`); the washing machine in
the hall, else in a studio's kitchen half, none in a flat with no bathroom — in a kitchen off the
floor its corner is then built on, and kept where the kitchen has no other wall for it),
`tests/unit/design/kitchenBalconyFallbacks.test.ts` (Nini's decisions 3.5 and 3.6: a kitchen's rank;
the 2.6 × 4.2 m kitchen's run on another wall so a table for four fits; a shorter run with the fridge
hard beside it; a two-seat table against a wall in a kitchen under 10 m², the worktop never under
1.5 m; a kitchen that has everything laid as before; the washing machine on a balcony against a wall
where the flat has no hall or kitchen, in the hall before it; a balcony's compact table, two chairs
facing each other along a wall off the door's floor and planters off its window, one chair on a narrow
balcony; the matcher's compact table of another style and café chairs),
`tests/unit/design/bedroomLadder.test.ts` (a single under 11 m², never under a sill; the bed's
ladder in Nini's order; the 1.6 m double kept where it fits, the 1.4 m one where it keeps both
nightstands, the double along a wall with its one nightstand on the free side, a single in a room of
11 m² or more no double fits with its essentials; the wardrobe compact, shallow, in a room under
8 m², taking a nightstand's floor in #389's bedroom; the essentials laid first; the single beds
generation takes),
`tests/unit/design/placementSettle.test.ts` (nightstands beside the bed's head, laid out and with a
wider real bed; a shallower wardrobe kept on its wall; the bathroom mirror over the basin at eye level
and only standing basins; a floor mirror standing; the desk chair under the desk; room to walk past a
double bed and one product for both nightstands; a small kitchen on one wall; a TV on or over its
unit), `tests/unit/design/clearance.test.ts` (a piece 6 cm off its wall is no passage),
`tests/unit/design/studio.test.ts` (`layoutRoom` for studio
parts), `tests/unit/design/studioLayout.test.ts` (project 26's studio: `partRoom`'s open line and
moved openings; over 30 seeds nothing hung on the line, the TV unit on a wall of its half and
never on the line, the TV clear of the windows; a window
across the line known to both halves, nothing tall over it in either, dressed once; a sliver
of it past the line no opening), `tests/unit/design/manipulate.test.ts` (`placeAdditional` with real sizes; the engine's
chair tucked under its table and its bed flush in a corner at −π/2, both let stand by the studio),
`tests/unit/design/clearance.test.ts`, `tests/unit/design/shelfRooms.test.ts`,
`tests/unit/design/generationRandom.test.ts` (a stream per key the same whatever else is drawn;
the same seed the same flat and seeds apart different flats; a room retyped or resized leaving
every other room's pieces, products and finishes as they were, a window in a studio's kitchen half
leaving its living half's pieces and products as they were; the seed recorded and kept by the
save schema; the audit's seed of its own per fixture plan, so a room id two plans share draws two
streams; every piece inside its room, a bed in every bedroom, every sofa drawn over 400
generations and the style's own most often, the best without an `rng`; drawn finishes in their
category and wetness, kept by `withStyleFinishes` until the room is retyped). The sample flat
(`lib/design/samplePlan`, an ordinary 150 m² apartment) run through `layoutPlan` is the manual check for the layout as a
whole. `lib/design/products/matcher.ts` and `lib/design/products/matching/` are in the coverage gate.

## Known gaps

- **Floor still short before a piece** (792 audit flats): 75 basins under 45 cm (small bathrooms, the
  WC opposite), 51 fridges under 60 cm (#407's 6.4 m² kitchen and #385's studio in every draw), 41
  shop wardrobes at 35–50 cm from the bed.
- **A TV to the side of its sofa** (24 of 396 audit flats, `sofa_tv_off_axis`, from 72; #384's studio and
  #408): no unit of any size fits straight across without a dining chair or the unit itself given up. A TV
  hung there with no unit comes after the side wall, as in Nini's order.
- **Half a room's corners take no piece** (`fitsInRoom`): a piece hard in a corner comes out a rounding
  error past two of the room's four walls. `fitsToCorner` allows for it for the bathroom's fixtures and the
  TV unit alone — given to every piece, more of them stood in curtains (5 → 18) and doors' ways (17 → 27).
- **A studio's washing machine by the table**: with no wall nearer its run it stands up to 2.6 m from
  it (#386, #393).
- **A small bathroom whose door leaves no floor for a shower stays without one**: #381 r8, #384 r1
  (a 1.46 m door swinging in), #385 r3 and #386 r6 (short by 1–5 cm beside a 72–76 cm door's leaf) —
  84 of the 108 bathrooms without a shower or bath in 792 fixture flats, the other 24 one room 36 cm
  wide (#389 r4). Nini's last resort, a sliding or outward-opening door, is not built (the layout does
  not change doors); nor her corner basin (the catalogue has none) or a curtain instead of glass.
- **A chair re-seated round its real table may stand on a door's clear floor** (`fitPasses`' last
  passes keep the piece where no seat keeps clear): 48 of the 51 floor pieces in a door's way in
  792 fixture flats, 24 of them in one kitchen (#359, every draw), where the 90 cm zone lets the
  table stand nearer the door than the 95 cm did. Which seat gives way is the owner's (decision 13's kind of
  ladder).
- **A calculator pick may stand on a door's clear floor or a radiator's strip** where only the last
  pass (the room and the pieces alone) has a place for it, before it would be left out: 169 of 4,283
  picks placed in 264 fixture flats on a door's floor, 32 on a strip. Whether a pick should rather be
  left out (or moved to another room) than stand there is the owner's. A pick that moves still leaves
  what was built or hung for the piece it replaced at its old slot (the joinery, a rug under it, the
  TV over it), and a pick applied in the studio only moves what was placed off the piece it replaced
  — one that cannot be moved stays in its way ([project-flow.md](../project-flow.md#18-known-gaps)).
- **The generation audit of 16 Nov 2026** ([generation-audit.md](generation-audit.md)) lists what
  the engine and the matcher leave out, where they clash and what they can never place, measured on
  1,080 generated flats. Its ticked items are fixed (the matcher's: a way out of the strict style,
  what goes with a dropped piece, a kind with no product, what the layout kept clear, the hall's
  mirror, the door mat and the hanging lamp, the chairs' own seats); the rest is open.
- **A studio laid out as one space keeps some of what it would rather not** (stage 6): its dining
  table stands in its sitting group (`clustered`) in 66 of 240 fixture studios — mostly a kitchen
  part too shallow for a table and a way behind the sofa (#389, #392: the table before the kitchen,
  the sofa's back to it within 1.2 m) and #385, whose kitchen by the water has no floor for a table;
  #386's kitchen by its water is in what the front door sees (`kitchen_faces_entrance`, 24), and
  #389's and #384's run stands within 1 m of the front door (40). The composition is scored on the
  layout's slots, so a product the matcher chooses larger (a 1.04 m deep coffee table before #384's
  balcony doors) can still stand in a door's swing. An island that is also the dining table is never
  laid (no island is ever matched, below); a fridge built into the run (a tall unit at its end or
  under the counter, her fourth) needs a joinery piece the kitchen maker does not have — the fridge
  is the shop's, hard beside the run (stage 4). Choosing the composition costs about 100–400 ms a
  studio (42 layouts without a draw, each living half's zones within), a studio flat about 0.5 s.
- **A floor lamp may stand under a TV wider than its unit**: the matcher takes the screen the sofa's
  distance asks for over a unit narrowed to 1.2 m, and a lamp product larger than its slot grows
  beside the unit's end under it — the matcher does not test a floor piece against a TV hung over it
  (`everyRoom.test.ts` allows it on its L-shaped living room).
- **A kitchen's island, peninsula, counter and tall unit** (Nini, decision 3.5): an island is laid
  only where its 1.2 m ring fits and is never matched — no island product fits its slot (the six that
  pass are 1.87–4.81 m, or carry a sink or a hob) and the kitchen maker has no island material; a
  peninsula, a breakfast or bar counter and the separate tall unit for the oven and the microwave
  need a joinery piece the made-to-measure kitchen does not have (the run is one piece). #408's
  6.5 m² kitchen has no fridge (the fallbacks above). No balcony furniture is outdoor-rated (the
  catalogue says none is).
- **Only TVs of the home electronics are placed.** The library files a few appliances under
  kinds that do not fit them — coffee machines, a built-in oven and range cookers as
  `kitchen_run` — and there is no kind for a soundbar, speakers or a microwave; a kitchen's
  appliances are the run's own.
- A model's real footprint (`footprintMasks`) is known only once the 3D view has loaded that
  file in this session; the 2D board still draws every piece as its box, and the layout
  engine, the matcher's fit check and the tight-passage warning all use the box.
