# The plan: walls, rooms and the 2D board

The plan's model (walls are lines, rooms are the faces they enclose), room separators that
divide an open space into rooms, the partition walls a black frame builds, studio rooms split in
two, and the 2D drawing board both products use. Read this before touching
`lib/design/plan/walls.ts`, `separators.ts`, `partitions.ts`, `drawing.ts`, `studio.ts`,
`components/plan/` or the plan actions of the design store (`store/design/plan.ts`, `rooms.ts`, `openings.ts`).

Related: [overview.md](overview.md) · [plan-reading.md](plan-reading.md) (where uploaded rooms
come from) · [technical-and-fittings.md](technical-and-fittings.md) (doors and windows on the
board) · [finishes.md](finishes.md) (what the board draws of finishes) ·
[../calculator.md](../calculator.md) (the calculator's plan step uses this board with its own
store) · [../ui-design-system.md](../ui-design-system.md) (the full-window board steps).

## The rulebook's board rules (6 Nov 2026)

With the dimensions layer on, every inner wall shows its length (`isInteriorWall`); a selected
window or door, or one being placed or dragged, shows its distances to its wall's ends
(`drawOpeningOffsets`); a window or door within 15 cm of one of its kind on an opposite wall snaps into
line with it (`alignAcross` in `lib/design/plan/openings.ts`). The beam is "რიგელი" in Georgian, and the
hallway type reads "დერეფანი / ჰოლი" ([design-rules.md](design-rules.md#the-third-round-the-rulebook-nini-6-nov-2026)).

## Key files

| File | Responsibility |
|---|---|
| `lib/design/plan/walls.ts` | walls ⇄ rooms: `roomsFromWalls`, `wallsFromRooms`, `ensureWalls`, `rebuildRooms`, junction splitting, room clusters and moves, clash tests |
| `lib/design/plan/drawing.ts` | snapping (junction → wall → axis → alignment → grid), hit tests, `snapRoomMove`, `snapRectangle`, `snapWallOffset`, `pressMoves` (whether a press with the select tool takes hold of what it landed on, or a drag from there slides the view) |
| `lib/design/plan/separators.ts` | room separators: the partial walls the app draws one on from (`partialWallIn`, `withPartialWallSeparators`), the type a room cut off takes (`withSplitRoomTypes`), deleting one (`withoutWall`), a room's card (`joinRoom`, `divideAlongPartialWall`), `openNeighbours` |
| `lib/design/plan/partitions.ts` | the partition walls a renovation builds and the ones already standing (`partitionWalls`, `partitionWall`, `partitionArea`), a balcony's walls that always stand (`standsAlready`, `standingWallIds`), the calculator's board (`boardPartitionCounts`), `buildsPartitions` |
| `lib/design/plan/studio.ts` | a studio room split into two parts (`effectiveSplit`, `studioParts`) |
| `lib/design/plan/roomNames.ts` | the names the app gives rooms: a kind's name, numbered only when the flat has several (`withRoomNames`, `nextRoomName`, `isAutoRoomName`, `readingOrder`) |
| `lib/design/plan/planGeometry.ts` | edges, inward normals, wall segments, areas — the geometry every consumer works against; `wallEdges` / `isOpenEdge` / `wallPerimeterM` (a room's edges that are walls, not on a separator); `openFloor` / `floorWalls` (the rooms joined across separators, and what holds a piece in on them); `boxInPolygon` / `wallsEnterBox` (a box inside a room: corners in, no wall through — the layout engine, the matcher and the studio) |
| `lib/design/types.ts` | `FloorPlan`, `Room`, `Wall`, `Column`, `Beam`, `Opening`, … |
| `components/plan/PlanEditor.tsx` | the canvas board: its public props, tools and API, and the component that puts `editor/` together; the plan is changed only through callbacks to the store |
| `components/plan/editor/useBoardPointer.ts`, `selectTool.ts`, `drawTools.ts`, `openingTools.ts`, `paintTool.ts`, `gestures.ts` | the pointer: whose an event is, then each tool's press and hover, and what a held press does as it moves (`moveGesture`) and when it is let go (`dropGesture`) |
| `components/plan/editor/hitTest.ts`, `geometry.ts`, `snap.ts` | what is under the pointer and the cursor for it; small pure geometry; `snapPoint` at the view's zoom |
| `components/plan/editor/useBoardView.ts`, `useBoardKeys.ts`, `useCarriedPiece.ts`, `useSketch.ts` | fit / focus / zoom / resize and the page's `PlanEditorApi`; the keyboard; the piece on the pointer; the state of what is being drawn or dragged |
| `components/plan/editor/drawBoard.ts`, `board.ts` | one frame of the sheet, layer by layer, from a `BoardScene`; the types and constants the pieces share |
| `components/plan/PlanWorkspace.tsx` | the board wired to a store (the studio's by default, or the calculator's), with toolbar, hint line and undo keys |
| `components/plan/PlanToolbar.tsx` | tool tiles, wall shape and thickness, kinds, layers (`PlanToolTiles`, `PlanViewControls` on the full-window steps) |
| `components/plan/ElementInspector.tsx`, `RoomsPanel.tsx` | edit the selected element; the rooms list and typed rooms |
| `components/plan/draw.ts` | plain canvas drawing routines (rooms, walls, openings, chains, finishes) — shared with the PDF export |
| `components/plan/palette.ts`, `icons.ts` | the board's colours (`EDITOR`: black walls, white floors, red doors, green railings, a black frame's walls still to build grey, dashed separators), room-type swatches for the lists, origin and system colours; one icon per technical system and electrical kind |
| `components/plan/sheet.ts` | `drawPlanSheet`: the plan as an architect's sheet (rooms, solid walls, openings, labels, chains) — the PDF page and the project cards' picture (`PlanDrawing`) |
| `components/plan/planPdfExport.ts` | the plan as an A4 PDF, and its lighting sheet (`lightingPlan`, `components/plan/lightingSheet.ts`) |
| `lib/design/plan/planSync.ts`, `hooks/useCalculatorPlan.ts` | keep the calculator's rooms in step with its board |

## Walls are lines; rooms are what they enclose (`lib/design/plan/walls.ts`)

The plan's source of truth is `plan.walls`: centreline segments with a thickness (10 / 12 /
15 / 20 / 25 cm offered, any value stored), an optional height and material, and an
`origin` (`existing` / `user` / `generated`). `roomsFromWalls` splits the walls at every
junction (crossings, T-junctions, ends that stop a hair short — `NODE_TOL_M`), prunes dead
ends, traces the faces of the planar graph (at each junction take the first edge clockwise
from the one arrived along; faces with positive area are rooms) and offsets each face
inwards by half of each wall's thickness — so a room's `polygon` is still the inner floor
every downstream module already understands, and `room.wallIds` says which wall each edge
lies on. Rooms keep their identity across edits: a re-derived face takes over the previous
room whose centroid it contains (ids, names, types, heights, doors re-projected by world
position). `wallsFromRooms` goes the other way for plans that arrive as polygons (the
CV parser, the calculator, old saves; the Claude reader builds its walls itself — `planGrid`): facing edges of neighbours merge into one wall
as thick as the gap between them, exterior edges get the default thickness outside, and
vertices are moved onto the crossings of the centrelines so the graph is watertight.
**A wall runs from junction to junction and no further** (`splitAtJunctions`). A plan built
from polygons is one wall per line of the flat, so the partition between four rooms came back
as a single wall: selecting it selected all of it and dragging it moved every room along it.
Every wall is cut where another meets it — in `wallsFromRooms`, in `rebuildRooms` after every
edit, and in `ensureWalls`, so a plan drawn before the rule existed is put right on load. A wall
with no length is dropped there too: project 371 carried one 479 m from the flat, and the board,
fitting every wall, showed a plan 489 m wide with the flat a dot somewhere off the sheet.

**Walls never fuse into each other.** Every collinear wall that touched used to be unioned,
so a room drawn against its neighbours dissolved into them — four walls became one
eleven-metre wall running under three rooms, and from then on there was no such thing as
*this room's* wall. `addWalls` now only drops the stretches a wall of the same thickness
already covers (drawing over one twice); everything else is added as drawn. `innerPolygon`
therefore merges a *run* of equally thick walls into one room edge — one side of a room is
routinely two walls end to end, its neighbour's and then its own, and treating that as two
edges gave the room a phantom vertex, an extra wall index and a finish that stopped halfway
along a flat wall.

**Rooms that share a wall are one body, and nothing is ever pulled apart** (`roomCluster`).
For a while a room could be dragged away from its neighbour — the wall between them was
*split*, the original staying and a copy leaving — and every version of that came back broken:
a room with a side missing, a stub left on the neighbour, and, pushed back, two walls six
centimetres apart on what had been one line, which the wall graph cuts into slivers and jogs.
Nobody needed it (a flat is moved as a flat), so it is gone: a drag takes the closure of the
grabbed rooms under "has a wall in common", and **Ctrl+Z is the way back** from a room pushed
up against the wrong neighbour. `wallsForMove(plan, roomIds)` is what travels, worked out once
when the drag begins: the cluster's walls, the partitions and stubs standing inside those
rooms, and any free wall hanging off them (a half-drawn room on the side of the flat goes with
the flat) unless it also touches a room that stays. `moveRooms` shifts those, the columns and
beams standing in the moved rooms, and hands the previous rooms to `rebuildRooms` already
shifted so identity survives; the store's `moveRooms` takes the furniture, fittings, technical
points and painted zones of the whole cluster along, to the millimetre like the walls.

**Pushed together means one wall between them.** Where a travelling wall lands on the line of
a wall that stayed, the stretch the two have in common is kept once — the wall that was there
stands for both, *whatever its thickness* (`uncoveredPieces(…, anyThickness)`; a wall being
*drawn* still only gives way to one of its own thickness) — and the traveller keeps what
sticks out past it. That shared wall is also what makes them one body from then on. What two
parallel walls may never do is stand half inside each other (`wallsClash`: off each other's
line, closer than their bodies plus `WALL_CLEARANCE_M`, overlapping along their length); the
board snaps so that it does not happen by accident and refuses the drop when it would happen
anyway — a room pushed into a gap a hand too narrow for it.

**Which walls are a room's is asked of the geometry, not of `wallIds`.** `room.wallIds` names
one wall per *edge*, and walls are cut at every junction — so a side that a neighbour covers
only half of is two walls, and only the first is named. `wallsBoundingRoom(walls, room)` sweeps
every wall and keeps the ones running parallel to an edge, half a thickness outside it,
overlapping it along its length — all of them, however the side was cut. The cluster, the move
and the store's `removeRoom` all ask it (deleting a room used to leave the unnamed half of a
side standing as a stub). `orphanWallSegments` has the mirror-image rule: a wall piece is
measured against a room side's *line*, because a side is routinely longer than the piece
behind it — measured to the piece, every such piece read as free-standing and the 3D view stood
a second wall inside the room's own.

`ensureWalls` is what `setPlan` and `openSaved` call. Every wall edit in the store —
`addWall`, `offsetWall` (sideways along `wallNormal`, connected walls follow),
`moveWallNode`, `resizeWall` (a typed length; the far end and whatever meets it follow),
`removeWall`, `updateWall` — ends in the store's `withWalls`: `rebuildRooms` (split the walls
at every junction, re-derive the rooms, set the bounds), then the store's `reconcile`, which
re-homes furniture whose room merged away, refits the finishes and measures them again on
the rooms as they now stand (`fitToPlan`, `keepChosen`) and re-projects the electrical points.
`orphanWallSegments` are the pieces of wall that bound no room; the 3D view draws them as
free-standing walls. Tested in `tests/unit/design/walls.test.ts`; touching rooms from an
old calculator layout lose half a thickness on the shared wall, by design.

## Room separators (`lib/design/plan/separators.ts`)

**A room separator (ოთახის გამყოფი) divides an open space into rooms without being a wall** —
an architect's room separation line. It is a `Wall` with `separator: true` and no thickness,
drawn with the wall tool's third shape and edited exactly like a wall: in runs, corner by
corner, with every snap; selected, dragged sideways, its ends dragged, lengthened in the
inspector, deleted, undone. It bounds rooms in the wall graph like any wall, so each side of it
is a room of its own with its own type, name and area — a kitchen and the living room it opens
onto are two rooms. But nothing stands along it: `roomsFromWalls` records the edges it gives a
room as open (`PlanRoom.open`), and everything that measures, finishes or hangs things on walls
asks `wallEdges` / `wallPerimeterM` instead of the whole outline — the wall area (the estimate's
plaster and paint, the style's and the calculator's wall finishes, the calculator's walls one by
one, where an open edge measures 0), the skirting and cornice, doors and windows (never placed
on one, and `deriveOpenings` hangs no door between two rooms a separator divides — they are
open onto each other, and neither counts as sealed in), sockets, radiators, the technical
points, the paint brush, and the layout engine's furniture against a wall, along a run or on
the wall. It is never a partition (`partitionArea`), never built in 3D (`planEdgeWalls` and
`buildRoomScene` skip open edges), and on the board it is a dashed line drawn under the walls it
ends against. Furniture stands over it: for placing things and for the tight-passage warning,
the rooms it divides are one floor (`openFloor` — see
[studio.md](studio.md#direct-manipulation-libdesignmanipulatets)). `addWalls` keeps a wall and a separator from standing on one line: a separator
gives way to any wall, and a wall drawn over a separator takes its place. Where a wall runs on
in line as a separator the 6 cm jog between their faces belongs to the wall (`innerPolygon`).

**A partial wall is carried on by the app** (`withPartialWallSeparators`). A wall that runs into
a room from its side and stops short — the stub of a partition that leaves the way through
open — closes no room (the graph prunes it as a dead end), so the room it stands in stayed one
room. `partialWallIn` finds it: square to the plan, at least `MIN_PARTIAL_WALL_M` long, against
the room's side at one end and open at the other, its line crossing the room once past the free
end without leaving a side too small (the studio line's own rule, `clampT`). In a living room, a
kitchen or a studio (`DIVIDED_BY_PARTIAL_WALL`) the app draws a separator from the free end
straight across to the far wall's centreline, `origin: 'generated'`. The pass runs in the
store's `reconcile` after every edit of the rooms and on a plan taken in (`setPlan`) — not when a
saved plan opens, because the calculator reads its rooms off the board only on its plan step.
**Once drawn, a separator is a line of the plan like any other**: it starts on the wall's free
end, so dragging that end — off square too — takes the separator's end along, as a junction
drag takes every wall end on it. (The first version drew the app's separators afresh after
every edit, and a partial wall dragged off square lost its separator.) The app takes one of its
own away only when it no longer carries a wall on (`carriesWallOn`: its start is no longer the
end of exactly one wall — the wall deleted, a partition drawn on from that end, the end dragged
onto the far side so the separator shrinks to nothing), and gives a partial wall with nothing
carrying it on a new one; the same plan comes back when nothing changed. A separator the person
drags or resizes becomes theirs (`markUser`: `'user'`), and the app never takes it away.

**What the new room is** (`withSplitRoomTypes`): a room that is new after an edit and has a room
from before across an open edge takes its type and height from it — off a living room or a studio
a kitchen, off a kitchen a living room, off anything else the same kind. The room that kept the
old room's identity (the face its centroid falls in) keeps its type.

A room new after an edit with no room before it is guessed by its area (`guessType`): under 1.2 m² a
closet (no WC fits), under 4 m² a bathroom, else a bedroom.

**One room or two is the person's call.** Deleting a separator (`withoutWall`, the store's
`removeWall`) joins the rooms, and the room that makes is kept whole (`PlanRoom.keepWhole`) for as
long as a partial wall stands in it, or the app would only draw the separator back; the flag goes
by itself when the wall does. A room's card (`RoomFields` → `SeparatorField`) says it: a room with
an open edge offers "ერთ ოთახად გაერთიანება" (`joinRoom`: every separator along it taken away, kept
whole), and a room a partial wall stands in offers "გამყოფით გაყოფა" (`divideAlongPartialWall`: a
separator of the person's own along the wall, whatever the room's type). The store's
`setRoomWhole(roomId, whole)` is both.

## The partition walls a black frame builds (`lib/design/plan/partitions.ts`)

Phase 1 of a renovation builds the partition walls (`wall_build`, 45 + 45 ₾/m²), and a black
frame is the home state that runs it (`buildsPartitions`). A partition is a wall with a room on
both sides — a partial wall has *its* room on both sides — or one standing free; a wall with a
room on one side only is the building's own and is never priced. Which it is is asked of the
geometry, a hand's breadth past each face at the wall's middle (`roomSides`): asking which rooms a
wall *bounds* called a partial wall the building's own, since it runs on into the corner of the
room it stands in. Some partitions of a black frame are up already, so a wall can be marked
**already built** (`Wall.built`): the wall card asks "კედლის აშენება — ასაშენებელია / უკვე
აშენებულია" with the wall's m² (`WallBuildingField`, shown instead of the origin row whenever the
estimate builds walls — `wallBuilding` on the pages, from the home state and, in the design, the
ticked works); an outer wall says it is not priced; a separator is not a wall at all. **On the
board of such an estimate a wall still to build is grey and every wall that stands is black**
(`wallsToBuild`, `EDITOR.wallToBuild`): the building's outer walls always, a balcony's walls, and
a partition marked built — so black means built, as it does on a white frame's board, where every
wall is. The legend over the area plate says so: grey "ასაშენებელი", black "აშენებული". `partitionArea` sums the partitions not built, at each wall's own
height, less the doors and archways in them (a door between two rooms is on both, half counted from
each); the studio prices from it (`priceScene`), and the calculator from its own board
(`boardPartitionCounts`, which `boardCounts` passes on with the board's doors — see
[../calculator.md](../calculator.md)).

**A balcony's walls always stand** (`standsAlready`: the room type `balcony`). They are the
building's whatever state the flat is in, so a wall with a balcony on either side — its outer
walls and the one onto the flat alike — is never a partition to build: `partitionWall` marks it
`balcony: true`, `partitionArea` leaves it out as it leaves out a built wall, the board of a
black frame draws it black with the built ones (it is not in `wallsToBuild`), and its card says
"აივნის კედელი — უკვე დგას, ფასში არ შედის" instead of asking (`standingWallIds`). A window may
go in the wall between the balcony and the flat, cut in both rooms like a door
([technical-and-fittings.md](technical-and-fittings.md#doors-and-windows-are-editable-libdesignopeningsts)). Where the balcony is open, the person
draws a railing along the wall instead ([technical-and-fittings.md](technical-and-fittings.md#balcony-railings)): the wall is gone
there, floor to ceiling.

**The partitions the app adds when it lays a flat out** (`lib/design/plan/autoPartitions.ts`): a screen
in front of a front door that opens into the living room, a lobby in front of an en-suite's door —
ordinary walls of the plan (10 cm plasterboard, `origin: 'generated'`, ids `partition-entry-…` /
`partition-ensuite-…`; one turned square to the entrance wall ends in `-turned`), each joined to one
wall at most so the room stays whole (`keepWhole`), never into a window, a door or an archway of the
wall it joins (`openingAt` — then shorter, 20 cm clear of it, else a shallower lobby, else turned,
else none) nor on to a room separator's open line (it stops short with a way through of 90 cm, 80
where 90 would leave the door uncovered). See [layout-and-matching.md](layout-and-matching.md).

**A shower's glass is drawn as thin walls of glass** (`drawShowerGlass`, on the board and the plan
PDF): its tray dashed, and a pale blue pane its thickness to scale on each side of the tray off
the walls. It is not a wall of the plan — the shower would have become a room — but the shower's
own (`lib/design/layout/shower.ts`), so it moves with the shower and is sized on its card.

## A studio is one room in two parts (`lib/design/plan/studio.ts`)

`studio` (სტუდიო) is a room type for an open plan — most often a kitchen and a living room.
It is one room (one outline, one set of walls and doors) with a straight dividing line across
it: `room.split = { axis, t, parts }`, the line at right angles to `axis` at the fraction `t`
of the room's extent, `parts[0]` the lower side. Stored as a fraction so it travels with the
room when it is moved or resized; `roomsFromWalls` keeps it. Giving a room the type sets the
default (`withStudioSplit` in the store: across the longer side, the kitchen ~35 %); a studio
without one reads `effectiveSplit` the same way. `studioParts` clips the outline into the two
parts and measures each one's floor and **its share of the room's walls** (the line is not a
wall). On the board the line is dashed and can be dragged (`divider-drag`, 5 cm grid, 1 cm
with Shift, neither part under 1.5 m² or a tenth of the room, whichever is smaller —
`MIN_PART_AREA_M2`; `onSplitRoom`); each half is drawn in its own type's
tint and labelled with its type and m²; a click on a half picks it out
(`designStore.selectedRoomPart`). The inspector's `StudioSplitFields` sets each part's type
and area, turns the line and swaps the parts. **Generation places the line** where it is the app's
(`lineIsTheApps`: none, the first line, or one a generation placed — `RoomSplit.chosen`): the
kitchen part by the water, the front door and the windows, chosen by laying the studio out each
way and scoring it as one space (`composeStudios` in `lib/design/studioLayout`, Nini's decision 3.4;
[layout-and-matching.md](layout-and-matching.md)), the line written onto the plan the generation
returns. A line the person drags, turns, swaps or re-types is theirs (`personsSplit` drops the mark
— `splitRoom`, `turned`, `swapped`, `withPartType`, `withFirstArea`) and generation keeps it. The estimate prices the parts
(`Room.parts`, filled by `calculatorRoomsFromPlan` / `planToCalculatorRooms`; `expandStudios`
in the engine, a default 35 / 65 split — `DEFAULT_FIRST_SHARE` — for a studio saved without
them): the kitchen
half's floor tiled, the living half's laid, points and radiators by each part's type, the
doors and the partitions by the room. The layout furnishes each part with its own type's
program (`layoutRoom`), the automatic technical points go on the walls of the part they serve,
and the furniture shelf opens a studio as the half picked out. Both take a part as a room of its
own (`partRoom`): its outline, the line and the room's separators as open edges, and the room's
doors and windows on its own edges — each whole to the part its middle is in, and one that
reaches across the line to the other part as well, as the stretch on that part's wall
(`Opening.reachesIn`: in the way there, dressed and counted by the part that has it; a stretch
of 5 cm or less is no opening to that part — `ONTO_WINDOW_M`;
[layout-and-matching.md](layout-and-matching.md)). Not done: the 3D view draws
no line on the floor, and the kitchen half's default floor is the room's (as any kitchen's).
`tests/unit/design/studio.test.ts`.

## The 2D board (`components/plan/PlanEditor.tsx`, `components/plan/editor/`)

**How it is put together.** `PlanEditor` makes the refs, calls the hooks **in the order their
effects must run** (carried piece, view, API, wheel, keys, tool change, drawing, resize) and
hands the pointer a `Board`: the elements on the sheet, what may be moved, the tool in hand, the
sketch in progress and the refs. A `Board` is one render's and is never kept; what outlives a
render reads `callbacks.current`. The refs and state setters the hooks are given are stable for the component's
life, so naming them in the dependency arrays (ESLint asks for it) runs nothing again.

(On the full-screen steps the board runs under everything, its toolbar floating over it —
see "The board steps are the whole window" in [../ui-design-system.md](../ui-design-system.md).)

**The board reads like an architect's plan**: black walls, white floors, red doors, blue
windows (`EDITOR` in `palette.ts`; `drawRoom`, `drawWall`, `drawOpening`). A room's type is its
label, not a tint — the rooms panel and a studio's part fields keep a swatch per type — and the
room picked out is a pale warm tint with the dashed outline. A room separator is a dashed black
line; in a black frame a wall still to build is grey. The PDF (`planPdfExport`) and the project
cards' and page's picture (`PlanDrawing`) draw the same way, through one `drawPlanSheet`. **The floors stay white paper** wherever the plan
is read rather than dressed: the room finishes are the `zones` layer, off on the existing-flat
and technical steps, the calculator's board and the project page's viewer, and on in the
studio's 2D view only while the finishes tray is open. The existing-flat and technical steps'
layers menu offers the sockets, switches and lights too (`electrical`, "ელექტრო და განათება"),
so a wired flat's board can be read without them.

One canvas, one tool in hand: `select`, `wall` — **one tile with three shapes: a
square, a line and a room separator**, in that order; the tile is called ოთახი and picks the
square up first (a flat is mostly drawn as rooms), and the tile again while drawing keeps the
shape in hand (`room` is the square: a rectangle whose inside is exactly what
was drawn, four walls around it; `divider` draws separators in runs exactly as `wall` draws
walls, dashed while drawn, through `onAddSeparator`), `door` / `window` / `archway` (dropped on
the nearest wall edge, the usual twin logic) and `railing` (drawn along a balcony's outer wall
— below), `column`, `beam`, `technical`, `electrical`, `zone`. **The four opening tools are one
tile, "კარ-ფანჯარა"** (`OPENING_TOOLS`, `isOpeningTool`): the tile opens with **no kind in
hand** (`openings`: the sheet selects, the hint asks what goes in the wall) and keeps whichever
kind is picked, its icon that kind's, and while it is open the kinds — კარი, ფანჯარა, ღიობი,
მოაჯირი — sit in one row along the bottom of the board in the middle, under the hint
(`OpeningKindPicker` in `PlanToolOptions`; a kind clicked again is put down, and so does
Escape — at once, whatever was selected, the row staying; Escape again closes it:
`PlanWorkspace`'s `escape`, on every board); the studio's build tray shows the
same row beside its tiles. Both plan steps (the design's and the calculator's) and the studio
offer all four.

**A railing is drawn like a wall, along one** (`editor/openingTools.ts`, the sketch's `draftRailing`). Over a wall the
tool shows the spot it would start from — green on a balcony's outer wall, red anywhere else;
a press there and a drag along the wall draws it to where the pointer is let go, or a click
and a second click do the same, the railing following the pointer between them with its length
on a plate. The ends snap onto the wall's corners within reach, else to the 5 cm grid (1 cm with
Shift); a railing shorter than `MIN_RAILING_M` is dropped, one the plan would not take
(`railingFits`: not a balcony, a wall another room stands behind) is refused with its own
message (`onRefused('railing')`) — one over a door with another (`'onRailing'`), which a door,
window or opening dropped or dragged onto a railing gets too, its preview red there
([technical-and-fittings.md](technical-and-fittings.md#balcony-railings)) — and Escape or a
right click gives up one half drawn. It goes
in through the store's `addRailing` and is the selection afterwards. The
toolbar and the studio's build tray both leave `room` and `divider` out of the tile row and
offer them as the wall tool's shapes; the shape and the thickness (none for a separator) sit
side by side in one compact row. **There is no pan tool** (no გადაწევა tile): the select tool
slides the view (below), so a hand tile would have nothing to do. A rail left with nothing to
choose between is not drawn (`PlanToolTiles` shows nothing for a single tool), and the studio's
build tray is select, the drawing tile, doors & windows, column and beam.
`lib/design/plan/drawing.ts` does the snapping — a junction first, then the axis lock (applied
before the wall snap so a T-junction still lands on the axis), then a point on a wall, then
alignment with any junction's x or z, then the 5 cm grid (1 cm with Shift) — and reports the
guides the board draws (the file's own header comment still gives the older order). The select tool drags a wall sideways, its ends as
handles, a door along or onto another wall, columns and points freely, and furniture
footprints with `snapPlacement`; Delete removes the selection.

**The select tool is also the hand.** A press picks what it lands on, exactly one thing, and
takes hold of it when it can move on this board; **a drag from the empty sheet slides the
view**, and so does a drag from anything the board keeps still — a beam, a floor zone, a locked
wall, door or piece of furniture, the structure of a `locked` board (walls, doors and windows,
columns and rooms; the technical and electrical points, the furniture and a studio's line still
move there), rooms while the finishes are chosen (`roomsOnly`) or on a board that does not move
rooms — once the press has picked it. `pressMoves` (`lib/design/plan/drawing.ts`) is the rule, and
the gesture and the cursor both ask it: `grab` over the empty sheet, `grabbing` while the view
slides, `move` over a wall, door or window, column, point or piece that a drag moves and
`pointer` over one it only picks (a room, a zone and a beam keep the plain arrow). A pan the select tool
falls back on starts only once the pointer has travelled a few pixels (`DRAG_THRESHOLD_PX`), so a
press let go where it went down is still a click — and a click on the empty sheet lets go of the
selection, while a drag across it keeps it (the inspector stays open while the person looks
around). Space or the middle button held, and W/A/S/D or the arrows (matched on `event.code`,
like the 3D view), slide the view whatever the tool, and the drawing tools are unchanged by any
of this: a press with them draws.

**Rooms may not lie on top of each other**, drawn (`roomUnderRect`) or dragged
(`polygonsOverlap`, which is an edge-crossing test because a room is not always convex, and
which pulls both outlines in by a hair so two sharing a wall do not count). The wall graph
traces a crossing as a face, so a room dropped on its neighbour came back as slivers with
walls through the middle of them and nothing could be pulled apart again; the preview turns
red and the drop is refused with its own message.

**A room is picked one at a time**: a click picks it (the store's `focusRoomId` and the
selection), a click on the empty sheet lets go of it. There is no rubber band and no
Shift-click to gather several rooms — a drag on the empty sheet is the view's, and a flat moves as
one body anyway. **Walls gather with Shift-click**: with a wall selected, Shift-clicking another
wall adds it to the selection (or takes it out) — `ElementSelection` `{ kind: 'wall', id, ids }`
— and the inspector changes the thickness, height and material of all of them at once
(`updateWalls`, one step of history); Delete removes them all (`removeWalls`). A Shift-press on
the wall in hand still drags it alone. **The thickness** is chips of the standard sizes (10, 12,
15, 20, 25 cm) and **Manual** — a size typed in centimetres, 2 to 100 — for anything else: a
30 cm outside wall, a 50 cm bearing wall, a 3 cm glass screen; a wall already off the standard
sizes opens on it (`ThicknessField`). The room then drags bodily through `moveRooms`, with a live plate saying how
far it has travelled — and every room joined to it comes too (the ghost shows all of them and
their walls; the *selection* stays the room clicked, so Delete takes that room and not the
flat). **A dragged room snaps wall to wall** (`snapRoomMove`): each axis looks for a wall of the
travellers and a parallel wall staying behind whose centrelines the move would bring close, and
closes the distance exactly. A wall that would run *alongside* wins over one that continues it
end to end, which wins over one merely in line across the sheet; the nearest within a kind; a
wall alongside is in reach for as long as the two bodies would overlap, however far the view is
zoomed in. Each snap draws the full-sheet line the two walls now share (and the neighbour's
wall, when it is one) — the "lines room to room" that say what it is squaring up with. A drop
that would still leave a wall half inside another turns the ghost red and is refused with the
same message as a room over a room; both boards show it (the calculator's had no banner, so a
refusal there looked like a drag that had not worked). **Every gesture that changes a size
carries its ruler**: the wall being drawn,
the rectangle being pulled out, a wall dragged sideways (with its offset), a wall stretched
by an end, and the selected or hovered wall — and a wall's length is an input in the
inspector (`resizeWall`), not just a figure. `locked` keeps the structure
pickable but immovable (a drag from it slides the view), and `readOnly` is a board only looked
at — the project page's viewer (`ProjectViewer`): nothing is hovered or picked, and every drag
slides the view. The editor owns only the view (wheel zooms about the pointer; a drag on the
empty sheet, Space or the middle button pans; the view refits on resize until the person moves
it) and the gesture in progress — everything else is the store's, through callbacks. Two buttons
bring a lost view back: one fits the whole plan, one frames what is selected (a wall, a room, a
piece, a door, a point; the whole plan when nothing is — `PlanEditorApi.focus`, on the plan steps'
view controls and the studio's 2D zoom column). `PlanWorkspace`
wires it to the store with the toolbar and the hint line; the design flow's steps 2 and 3,
the studio's 2D view and the calculator's plan step (2) (`useCalculatorPlan` keeps the
calculator's `rooms` read off the plan) all use it. (`EditorTool` also has `zone` and `paint`;
no page currently offers `zone` — [finishes.md](finishes.md#known-gaps).) The transform is exposed on the canvas
as `data-scale` / `data-offset-x/y` for tests. A page that drives the tool (`tool` / `onTool`)
keeps it after a point is set down — uncontrolled, a one-shot tool falls back to "select" —
and may set the tool the sheet works with apart from the one the rail lights (`boardTool`: a
tray of kinds open with none in hand); `onEscape` is the page's Escape once the board has
nothing of its own to end, and `catalog` makes a fitting set down a product at once. The
technical and electrical points are drawn with their icons
([technical-and-fittings.md](technical-and-fittings.md)).

**The board carries too.** A tile clicked or dragged off the studio's shelf goes on the
pointer on the 2D board exactly as in 3D (`PlanEditor.carryingItemId`, wired by
`PlanWorkspace` from the store): the footprint follows the pointer from room to room, dashed
green where it fits and red where it does not, a click sets it down (`onMoveItem`, then
`onCarryPlaced` → `finishCarry`), R turns it (`PlanEditorApi.carryPose`), and Escape is the
page's `cancelCarry`. It used to be stood in the room by itself wherever the layout found a
spot, which read as the shelf placing furniture on its own. Only the walk-through gives a
carry up, since it has no pointer to carry on. **Escape puts every tool down**: the studio's
Escape disarms a fitting or a technical point whatever the view, and the board hands the rest
on through `PlanEditor.onEscape`, which fires only when the board had nothing of its own to
end — a wall or beam run in progress is ended by the first Escape, and the second one drops
the tool (`putToolsDown` in the studio: the build tool back to select, the brush put down).
The board's keys stay out of a dialog open over it (a key whose target is inside
`[role="dialog"]` is left alone, like one typed in a field): Space presses the dialog's button
instead of panning, and Delete does not take the point selected behind it — the technical
step's checks are such a dialog.

**Shift drags a wall alone** (`offsetWallAlone`, `moveWallEnd`). A wall dragged sideways
takes the walls that meet it along (`offsetWall`), and a junction dragged takes every wall
end on it (`moveNode`) — so a wall could not be shortened without its corner, and the whole
room, coming with it. With Shift held at the drop the board asks for the wall alone: the
sideways drag moves only that wall (`onOffsetWall(id, distance, alone)`), the handle drag
only that wall's end (`onMoveNode(from, to, onlyWallId)`), and whatever met it stays where it
was. The corners come apart on purpose; the room they closed is open until the wall is put
back or the neighbours are dragged after it, and Ctrl+Z is the way back. Shift also keeps
its old meanings (the 1 cm grid, the free angle) — it is the board's "precisely, and only
this" key.

**Walls line up across the sheet** (`snapRectangle`, `snapWallOffset`). A rectangle being
drawn and a wall being dragged sideways both pull onto the line of a parallel wall they come
close to — a wall alongside first, then one continuing them end to end, then one merely in
line somewhere else on the sheet — and draw the line the two now share right across the
sheet (`align` guide), the way a dragged room does. That is how two rooms one above the
other get walls on one line and the same width: both sides of the new rectangle land on the
lines of the room above. A dragged wall does not snap onto a wall that runs *alongside* it
(that would stand one wall inside another; the drop refuses it), and Shift's "alone" drag
snaps like any other.

**Corners close on the board** (`wallEndExtensions`). A wall is drawn as a stroked
centreline with butt ends, and two such strokes meeting at an L-corner each stopped at the
node — a square of half a thickness a side was left empty at the outer corner and a hairline
of paper ran between the inner faces. Now every end at which another wall meets at an angle
runs on by half of *that* wall's thickness (to its far face at a corner, harmlessly inside
it at a T); walls in line butt against each other; a free end stays put. The PDF draws the
same.

**The flat's sizes stand outside the plan** (`outerDimensionChains`, `drawOuterDimensions`,
under the `dimensions` layer). Every exterior wall — one with a room on one side and nothing
on the other — contributes its ends to the chain on the side it faces, so a side reads
"3.12 · 5.31" wall by wall with arrowheads and extension lines, and the outer faces of the
walls give the overall width under the bottom chain and the overall depth beside the right
one; a wall with rooms on both sides is interior and in no chain. Each mark is measured the way
an architect's chain is: at a corner, the outer face of the outside wall the corner turns into;
at a step of the outline, the outer face of the wall that steps; where a partition meets the
outside wall, the partition's middle. A chain therefore adds up to the overall size, as a
drawing's does — and the plan reader measures a drawing's chains the same way
([plan-reading.md](plan-reading.md)), so a plan read from a drawing shows its numbers (marks at
wall ends, the convention before, ran from the corner's centreline and fell half a wall short at
each end). The board fits the plan
with a hundred pixels of margin when the layer is on, and a blank sheet opens two and a half
metres in from the corner so the first room's chain is not under the totals plate. The room's
own edge lengths stay inside, as before. **What the rooms wear is the `zones` layer**
(`drawBaseFinishes`): a room's base floor finish as a fill in its product's colour, its base
wall finish as a band along every edge, under the strips, squares and zones — only finishes
somebody chose; the style's own is the room's ordinary paper, although it is a product too
(`isStyleFinish` — [finishes.md](finishes.md)), or a generated flat would be tinted room by room.

Three things the board does *not* do, each a correction from the architect's review: it
never recentres itself after an edit (the view refits only when a different plan arrives —
`designStore.planSerial`, bumped by `setPlan`, `openSaved`, `openBoard`, `reset` and
`startFromCalculator` when the plan actually changed
— and a blank sheet opens at about a hundred square metres with the origin near the top
left); a room rectangle snaps onto the wall that runs *alongside* it, never onto one that
only meets its corner (`snapRectangle` ranks candidates by overlap, and the preview shows
the snapped rectangle while it is dragged — before this a room drawn beside a flat with a
12 cm jog got a doubled wall a hand apart); and Ctrl+Z / Ctrl+Y work on the board itself
(`PlanEditor.onUndo/onRedo`, wired by `PlanWorkspace` unless `keyboardUndo={false}` — the
studio handles the keys page-wide). The sheet's corner shows the flat's total area and
room count (`showTotals`).

## Room names (`lib/design/plan/roomNames.ts`)

**A room is called what it is, and numbered only when the flat has more than one of its
kind**: one kitchen is "სამზარეულო", one living room "მისაღები ოთახი", three bedrooms
"საძინებელი 1", "საძინებელი 2", "საძინებელი 3". The readers used to number every room by its
place in the whole plan, so a flat with one kitchen had "სამზარეულო 4" in it. `withRoomNames`
deals the names the app gave — a type's name, bare or with a number (`isAutoRoomName`) — and
never touches one the person typed, which does not count towards the numbering either (a
bedroom named "ბავშვის ოთახი" beside one generated bedroom leaves that one "საძინებელი").

- **A plan just read** (the CV parser's `buildPlanFromRegions`, Claude's `buildPlanFromReading`)
  numbers a kind in the order a plan is read (`readingOrder`: rows from the top, each row left
  to right; a room joins the row of the highest room whose depth takes in its middle).
- **After that the store deals them again** whenever the rooms or their types change: every
  edit that goes through `reconcile` (a room drawn, typed by size, deleted, merged, moved) and a
  change of type in `updateRoom`. The present numbers keep their order, so a new room of a kind
  takes the last number (`nextRoomName` gives it one past the rest, `roomsFromWalls` names a
  new face with it), the gap a deleted room leaves closes, and the last room of a kind loses its
  number. A name being typed is not renumbered under the cursor — `updateRoom` deals names only
  when the type changed.
- **A saved plan is not renamed when it opens** (`ensureWalls` leaves names alone); its first
  edit through `reconcile` deals them. Names are Georgian in every language, like the rest of
  the plan, and the calculator's rooms take theirs from its board.

`tests/unit/design/roomNames.test.ts` (the screenshot's flat, typed names, gaps, retyping,
reading order, the CV builder), `tests/unit/store/designStore.test.ts` (drawn, deleted and
retyped rooms).

## The plan as a PDF

**The plan leaves as a PDF** (`components/plan/planPdfExport.ts`) — with the design rules' warnings
listed along the foot of the sheet (`PlanPdfOptions.notes`, from `ruleNotes`: ten at most, the rest
counted; the design summary, the calculator's summary and the project page pass them). The board already knows how to
draw a plan — `components/plan/draw` is plain canvas over plain data — so the page is that
drawing (`drawPlanSheet` in `components/plan/sheet.ts`, which the project cards draw with too) at 200 dpi on an A4 sheet with a title block, and the PDF around it is written by
hand. The sheet carries a heading large enough to be read first with a subtitle under it
(the style and the date, or the home's condition), the dimension chains outside the walls
with room reserved for them, every door and window with its width × height
(`drawOpeningSize` — an interior door once, on the half that draws the leaf, not on each of
its twins), the technical points and the fittings, and the furniture footprints with the kind
of each piece (`itemLabel`). **It is black on white**: white rooms, and every wall a solid black
band (`drawWall`'s `solid` — the board's hatch line along a thick wall's middle is left off),
with no finish drawn on the floors. Everything written on the sheet is written at print scale
(`ui: SCALE` on the routines that take it — the room labels, the furniture, the openings'
sizes, the chains): the board's 9–14 px type is a smudge at 200 dpi. The room names go on
last, on a white plate (`drawRoomLabel`, split out of `drawRoom` for that), because a name
drawn first vanished under the bed standing on it; the edge lengths the board writes inside
each room (`dimensions`) are left off the sheet, since the chains carry every size and the
small figures at the walls' middles only collided with the radiators there. A furniture
label is shortened until it fits its piece — turned along a piece deeper than wide — or
left off, on the sheet and on the board alike: a name spilling past the edge read as the
neighbour's. The calculator's summary exports its own board the same way (its plan, its
technical points and fittings, no furniture). A vector page would have meant embedding and subsetting a font
for the Georgian room names, while a JPEG goes into a PDF as it is (`/DCTDecode`). The
cross-reference table is the only fiddly part and `tests/unit/design/planPdfExport.test.ts`
parses the result back with pdf.js; the writer takes a page per image (`pdfOfImages`).

**The lighting sheet** is the PDF's second page when the flat has a light (`PlanPdfOptions.lighting`,
`lightingSheet` in `components/plan/lightingSheet.ts` over `lightingPlan` in
`lib/design/technical/lightingPlan.ts`; the design summary, the calculator's summary and the project page
pass it): the plan with its lights alone — the light points and the lamps among the furniture
(pendants, floor lamps) — over a table of every room's fittings, a row per kind: the fitting, what
it lights (main, accent, furniture, bedside, indirect, decorative — the point's `category`; a
pendant over a table lights the table; the ceiling point a hanging lamp hangs from is that lamp and
is not listed again — `isLampOutlet`), where it is fixed and how high (on the ceiling at the
ceiling's height, on a wall at its height, hanging at its shade's, on the floor at its top), how
many; rows that run past the page are counted. **The board has a Lighting layer** (განათება,
`EditorLayers.lighting`) beside the Electrical one (sockets, switches, TV and data): the lights
show, and can be picked, only with it on.

## Tests

`tests/unit/design/walls.test.ts`, `drawing.test.ts` (snapping, hit tests, and what a press
takes hold of — `pressMoves`), `planDrawing.test.ts`, `studio.test.ts`,
`railings.test.ts` (a balcony's railings and its standing walls),
`separators.test.ts` (partial walls, the app's separators following and leaving, kept whole,
joined and divided from the card, open edges out of every wall measure, no door, no 3D wall,
drawing over a separator), `partitions.test.ts` (inner, outer and partial walls, built walls,
separators, the calculator's board), `roomNames.test.ts`, `planPdfExport.test.ts`,
`tests/unit/design/planSync.test.ts`, `tests/unit/store/designStore.test.ts` (plan actions,
room names, separators through the store with undo).

## Known gaps

- New walls are drawn in the 2D view only; in 3D a wall can be selected, unlocked and
  dragged sideways, not drawn. Rooms are likewise selected and dragged in 2D only. Rooms that
  share a wall cannot be pulled apart by dragging — undo, or delete and redraw, is the way
  back — and a plan saved while detaching still existed may hold two walls a few centimetres
  apart that nothing repairs on load. A door on an outside wall that becomes a shared wall when
  its room is pushed against a neighbour stays one-sided (no twin is cut in the neighbour). Floor
  zones are drawn in 2D (the whole room, one wall, half the floor, a painted tile, a painted
  strip and a painted wall patch all work from 3D). Beams are not obstacles for the layout
  engine.
- The wall graph is rectilinear in practice (angled walls draw and enclose rooms, but the
  room programs, `snapPlacement` and the footprints assume right angles).
- Room separators: the app draws one on only from a partial wall square to the plan whose line
  crosses its room once; a corner piece (`placeInCorner`) and a dragged piece (`snapPlacement`)
  can still stand against an open edge as if it were a wall; deleting a room divided off by a
  separator takes its own outer walls away like any room's (`removeRoom`) — joining it is the
  way back to one room; the 3D view draws no line on the floor where a separator runs; a room
  that becomes a separator's new side is typed by a rule, not asked.
- A studio (one room, two parts) and a separator (two rooms) are two ways of saying one thing;
  the calculator's catalogue gives a studio one floor and one set of walls, while a separator's
  rooms each take their own ([../calculator.md](../calculator.md#known-gaps)).
