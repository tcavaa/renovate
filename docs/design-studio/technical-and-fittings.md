# Technical setup, fittings, radiators, doors and windows

Everything in the flat that is not furniture or a finish: technical points (water, drains,
panel, gas, radiators, AC, extractors, boiler, heating pipe) and the checks of step 3 (the works among them);
sockets, switches and lights (the electrical layer); radiators bought by the section; the
panel, boiler, air conditioners, hoods and fans and floor drains bought one per point; doors and
windows as editable openings and as products; a balcony's railings. Read this before touching
`lib/design/technical/technical.ts`, `autoTechnical.ts`, `technicalRates.ts`, `electrical.ts`,
`radiators.ts`, `equipment.ts`, `openings.ts`, `lib/design3d/buildStructure.ts`, the
fitting/opening cards, or the technical step.

Related: [overview.md](overview.md) (step order: the technical step moves for renovations;
what the flat already has) · [plan-board.md](plan-board.md) (points and openings on the board)
· [3d-engine.md](3d-engine.md) (models in 3D) · [../budget.md](../budget.md) (how they are
priced) · [../3d-assets.md](../3d-assets.md) (`models:fixtures`, `models:radiators`,
`models:equipment`, `models:photos`) · [../calculator.md](../calculator.md) (phases and labour keys).

## Key files

| File | Responsibility |
|---|---|
| `lib/design/technical/technical.ts` | `TECHNICAL_KINDS`, `technicalElevation`, `WORK_ITEMS` / `WORK_STAGES` / `normalizeWorks`, `effectivePhases`, the step's checks (`TECHNICAL_CHECKS`, `technicalChecks`, `uncheckedTechnical`, `technicalCheckFrom`), `technicalAnchors`, `technicalSuggestions` |
| `lib/design/rules/rules.ts` | the design rules' numbers (heights, gaps, door widths, the boiler's rooms) and `kitchenRunZones` — [design-rules.md](design-rules.md) |
| `lib/design/rules/ruleChecks.ts` | `ruleViolations` (a blocked radiator, one up to its sill, a boiler off an outside wall or by a shower or a bath, a narrow door) and `radiatorKeepouts` |
| `lib/design/technical/wallClear.ts` | what stands in front of a wall (`wallBlocks`), the clear stretches at a height (`clearOf`), the nearest spot (`nearestClear`) — what the automatic placements read in a furnished flat |
| `lib/design/technical/boilerCabinet.ts` | a boiler's cabinet: its size by room (a balcony's from floor to ceiling), its façade, its materials (the thermal one outdoors), `withBoilerCabinets` |
| `lib/design/technical/autoTechnical.ts` | `suggestTechnical` — water, drains, extractors, gas, AC, one panel and one boiler placed by a fitter's rules (the technical step's automatic-placement check and the studio's technical tray; `origin: 'user'`) |
| `lib/design/plan/existing.ts` | what the flat already has (`EXISTING_KEYS`, `defaultExistingForHomeState`) — [overview.md](overview.md#what-the-flat-already-has-libdesignexistingts) |
| `lib/design/technical/technicalRates.ts` | estimate prices and labour keys: `ELECTRICAL_LABOUR` (`electric_point`), `TECHNICAL_RATES` (`plumbing_install`, `radiator_mount`, `heating_piping`, `ac_install`, `extractor_install`), `OPENING_ESTIMATE_GEL`, `ENTRANCE_DOOR_GEL`, `TRIM_INSTALL_DEFAULT_GEL` |
| `lib/design/technical/electrical.ts` | sockets, switches, lights: `standardElectrical` (what every room gets), `suggestElectrical` (that and the furniture's), `placeElectrical`, `reprojectElectrical`, `slideAlongWall`, `fittingClashes`, fixture products (`FIXTURE_PRODUCT_KIND`, `withFixtureProducts`, `fixtureCandidates`, `fixtureQuantity`, and `wallLampFits`: a wall lamp stands out at most 45 cm in a WC, bathroom, hall, closet or storage and a third of the shorter side elsewhere — for the style's lamp and for one picked for the whole flat, in both halves) |
| `lib/design/technical/ceilingLights.ts` | the ceiling laid out as one (Nini's decision 10b): what a pendant lights (`pendantSurface`), how many hang there (`pendantCount`) and of what size (`pendantClass`, `pendantSizing` — the matcher's), the layout's and generation's hanging (`hangPendantSlots`, `hangPendants`), and the spots moved off the lamps (`relayRow`, `shiftRow`, `ringAround`, `scaleRing`, `pushClear` — what the wiring's `composeCeiling` uses) |
| `lib/design/plan/boardPicks.ts` | `dressBoard`: a product chosen for the whole flat on every door, window, radiator or fitting of its kind (the calculator's `boardWithPicks`, the design's `applyBoardPicks`) |
| `lib/design/technical/radiators.ts` | sections per room, `suggestRadiators`, radiator products (`withRadiatorProducts`, `radiatorCandidates`), a radiator as it hangs on its wall (`radiatorBody`, `radiatorWallBlocks`) |
| `lib/design/technical/equipment.ts` | the points that are equipment (`EQUIPMENT_KINDS`), what each is bought as (`equipmentProductKind`: an extractor is a cooker hood in a kitchen, a fan elsewhere), `equipmentCandidates`, `withEquipmentProduct(s)`, `equipmentSignature` |
| `lib/design/plan/openings.ts` | doors and windows: move, update, remove, add, twins (`alignTwins`, `withOpeningTwins`, `mirrorHinge` / `mirrorSwing`, `leafOnOtherSide`; the room behind found at the wall's own thickness — `WallThickness`), `moveOpeningToWall`, products (`openingProductKind`, `withOpeningProducts`, `openingCandidates`), `countDoors` (an interior door's two halves once — what the doors phase hangs, in the studio and on the calculator's board), `countWindows` (what the calculator buys a window for the whole flat for); a balcony's railings (`railingFits`, `holdsRailings`, `cornerMargin`, `MIN_RAILING_M`, `RAILING_HEIGHT_RANGE_M`) |
| `lib/design/plan/planGeometry.ts` → `openingSpanUp`, `openingWallArea`, `isPassage` | how far up its wall an opening's gap runs (a railing's to the top), what it takes off the wall, whether people walk through it (a door or an archway) |
| `lib/design3d/railingManifest.ts`, `buildScene.ts` → `attachRailing` | the railing's model (generated by `pnpm models:railings`) and its modules in the gap |
| `lib/design/plan/planGeometry.ts` → `deriveOpenings` | doors inferred for a plan read by the CV parser ([plan-reading.md](plan-reading.md)) |
| `lib/design3d/buildStructure.ts` | fittings (`buildElectrical` / `buildFitting`), radiators (`buildRadiators`), equipment (`buildEquipment`), `lightsFrom` |
| `lib/design3d/buildScene.ts` → `buildOpeningTrim` / `attachOpeningModel` | door and window models in their holes |
| `lib/design3d/fixtureManifest.ts`, `radiatorManifest.ts`, `equipmentManifest.ts` | the generated model lists (`FIXTURE_MODELS`, `RADIATOR_MODELS`, `EQUIPMENT_MODELS`) |
| `components/studio/FixturePanel.tsx`, `OpeningPanel.tsx`, `ProductPanel.tsx` | the selected fitting's and opening's cards; the product at their top and the drawer of alternatives they share |
| `components/plan/ElementInspector.tsx`, `components/plan/icons.ts` | editing a point or opening on the board; one icon per system |
| `app/(main)/design/[id]/technical/page.tsx` | step 3 of a finished home or a design only: the board with the kinds as tiles, the selected point, the checks' card and the hints; going on opens the checks. A renovation does the same in the studio's Technical section ([studio.md](studio.md)) |
| `components/design/TechnicalChecks.tsx` | the step's checks: `TechnicalChecksDialog` (the modal over the plan), `TechnicalChecksCard` (the card on the step), `useTechnicalChecks` |

## Technical setup (`lib/design/technical/technical.ts`), electrical (`lib/design/technical/electrical.ts`)

Technical points (`water_supply` — cold water, blue — and `water_hot` — hot water, red — `sewer`, `floor_drain`, `electrical_panel`, `gas`,
`radiator`, `ac_unit`, `extractor`, `boiler`, `heating_pipe`) live in `plan.technical` with
the works checklist (`WORK_ITEMS`, keyed to the calculator's phases; `effectivePhases`
replaces the home state's phase list when works are ticked — `calculateMaterials` /
`calculateWorkerCosts` take the override as their last argument).
`technicalAnchors` feeds the layout engine (`LayoutOptions.anchors`): a fixture scores up
to +40 for standing near the point it needs, and a kitchen run takes the wall the water
comes to; `LayoutOptions.obstacles` keeps furniture off the columns. `technicalSuggestions`
is the hint list on step 3 (a shower or bath far from the sewer or a drain; a WC, a washer or
the kitchen's sink end more than 2 m from the sewer, which stands for the plumbing shaft
(`far_from_shaft`); a sink, kitchen run or washer more than 2.2 m from the water, hot or cold; a
bathroom with no floor drain or sewer; a radiator — not a towel rail — on an interior wall; no extractor in a bathroom
or toilet). **One table per question:** which pieces are fed water is `COLD_WATER_SLOTS` /
`HOT_WATER_SLOTS` (`rules.ts`, from `WATER_NEEDS` and the kitchen run) — the layout draws the same
pieces to the pipes (`TECHNICAL_KINDS[*].attracts`) but the WC, drawn to the sewer, and adds the
island; the hints check a shower and a bath by their drain, a WC by its shaft and the rest by the
water. Which rooms are heated is `isHeatedRoom` (`radiators.ts`); which points a room gets is
`BY_ROOM` (`autoTechnical.ts`) — a kind no longer carries a list of rooms of its own. The design's
wet rooms are `WET_ROOM_TYPES` (a bathroom and a toilet — a table of its own, today the members of
the calculator's `BATH_ROOM_TYPES`; read by `isWetRoomType`), the calculator's rooms with water
`WATER_ROOM_TYPES` (those and the kitchen — a calculator room's `isWetRoom` flag, a name kept for
its stored rows). A sewer serves every piece fed water (`COLD_WATER_SLOTS`). The calculator's plan-less counts (`ROOM_POINTS`)
give a toilet and a hall no radiator where `suggestRadiators` heats both
([generation-audit.md](generation-audit.md), X9 — the owner's to settle). `suggestTechnical`
(`lib/design/technical/autoTechnical.ts`) places the water, drains, extractors, gas, air conditioning, one
panel and one boiler by a fitter's rules at a click, all `origin: 'user'` — and **one button**
("ავტომატური განლაგება") does it and hangs the radiators too, as one step of history
(`designStore.placeTechnical`: `suggestTechnical` then `suggestRadiators`, the check counted), on
the technical step, in the studio's Technical section, in the checks dialog and on the
calculator's board; the radiators have no button or check of their own. **The boiler** goes where
the owner put it on 29 Oct 2026 (`boilerSpot`, `BOILER_ROOMS`): in the hall by the entrance, in
the cupboard with the technical things — a hall at least 1.4 m wide (`BOILER_HALL_MIN_WIDTH_M`)
with 80 cm of wall clear of its doors (`BOILER_CUPBOARD_M`), the cupboard's middle as near the
front door as that stretch allows; else on the balcony, enclosed in a cupboard, on an outside wall
where it can; else in the bathroom, on a wall clear of its door and window and 60 cm from the
shower and the bath (`BOILER_WET_CLEAR_M`), the spot farthest from them; a flat with none of these
keeps the old order (a utility room with an outside wall, the kitchen, a studio). Off an outside
wall the check reminds the person to confirm the flue (a shaft or a coaxial flue), the ventilation
and the electrics (`boiler_not_exterior`), and a boiler within 60 cm of a shower or a bath is
flagged (`boiler_by_bath`). On the balcony and after it, the boiler — and any point with no
fixture to go by — is put in the middle of the widest stretch of its wall clear of doors, windows
and railings (10 cm round each, 50 cm at least — `CLEAR_WALL_M`); a wall with no such stretch only
when no wall has one, and never a railing. A balcony whose outside walls are railings gets its
boiler on the flat's wall beside its door — it used to be hung in the middle of the railing.
**A bathroom's heater is a heated towel rail** (`suggestRadiators`, `TOWEL_RAIL_*` in
`lib/design/rules/rules.ts`): a radiator point with `towelRail: true`, 48 × 120 cm, its bottom 60 cm off
the floor, in the middle of the longest stretch of wall clear of the door and the window; one
piece (`radiatorSections` is 1), drawn from its own model (`/models/radiators/towel-rail.glb`,
`TOWEL_RAIL_MODEL`, written by `pnpm models:radiators` outside the sections so it is never sold as
one), never given a radiator product (`withRadiatorProducts` skips it), priced as the radiator
estimate. **Radiators on the board** are drawn as they hang — a bar along the wall as long as
their sections and as deep as they stand, its fins marked (`drawRadiatorBody`), under the point's
disc. **A kitchen run's** water and waste go to the end its sink is taken to be at,
its gas and its hood to the hob (`kitchenRunZones`, [design-rules.md](design-rules.md#the-rules-module-libdesignrulests)).
A corner kitchen's leg (`PlacedItem.legOf`) is part of its run: it has no sink and no hob, so it
gets no water, drain, gas or hood of its own however long it is, the kitchen's sockets and spots
are placed by the run, and the step's hints measure the run.
The step's hints also list what the design rules find (`ruleViolations`: furniture in front of
a radiator, a radiator reaching within 10 cm of its sill, a boiler off an outside wall or by a shower or a bath, a door
narrower than 80 cm — 70 cm into a bathroom or toilet).

**Water is two kinds, a point per pipe** (the brief's sanitary plan, `WATER_NEEDS` in
`lib/design/rules/rules.ts`): cold (`water_supply`, blue) and hot (`water_hot`, red) are two tiles side by
side in every technical tray, and the automatic placement puts them at every fixture, on the wall
behind it — a basin, a shower, a bath and the kitchen's sink (at the run's sink end) cold and hot,
a WC, a washing machine and the run's dishwasher cold, each at its outlet's height (basin 55 cm,
kitchen sink 50, shower 1 m, bath 75 cm, WC 20, washer 90, dishwasher 30). A pair stands 15 cm
apart, hot on the left and cold on the right as one faces the wall. A room not furnished yet
(the technical step comes before the studio) gets its sink's pair — a kitchen's or a bathroom's —
or a toilet room's WC cold, where its one water point used to go. The boiler gets a cold inlet
and a hot outlet 15 cm under it. A point of the kind already within 50 cm and 20 cm of the height
counts as placed, so pressing it again adds nothing and a WC's pipe does not swallow the basin's
beside it. Each point is a plumbing point in the budget (`TECHNICAL_RATES`). A bidet has no piece
in the app yet, so it has no water of its own. **A washing machine drains wherever it stands**: a
room with one gets a sewer point at it when it has none — the hall, where the layout stands the
machine when the bathroom has no room for it, used to get the cold water and no drain. Nothing is fixed to a
room separator's open edge — not these points, not a socket or switch (`wallSpotNear`,
`suggestElectrical`), not a radiator (`radiatorWallSpot`, `suggestRadiators`), not a door or a
window (`nearestWall`, `addOpening`): they all go by `wallEdges`
([plan-board.md](plan-board.md#room-separators-libdesignseparatorsts)). The step offers the kinds as a tray of low chips that is always
on screen, each its icon beside its name (`components/plan/icons.ts` is the one icon per
system, shared with the toolbar and the inspector; between `lg` and `xl`, where the band along
the bottom is narrow, only the icon, the name on hover): none is in hand at first, a chip arms
the point tool with that kind and stays armed until it is clicked again, and a click on a point
already placed picks it up instead of stacking another. **The tray's head places them by the
rules at a click** — "ავტომატური განლაგება" (`placeTechnical`: the points, then the radiators in
the catalogue's radiator) — says what that did in its hint line, and counts as having looked at
the check of the same name (`markTechnicalChecked`). The works checklist is four collapsible groups by the stage the works take the
house through (`WORK_STAGES`: old renovation → black frame, black → white frame, white →
green, green → moving in), each with an all / none toggle — one of the step's checks (below).
Every action that adds points (`addTechnicalPoint`, `suggestTechnical`, `suggestRadiators`)
keeps the rest of `plan.technical` — the works, what the flat already has, the choices, the
checks. They used to rebuild it from the points and the works, so placing a point or hanging
the radiators quietly dropped what the flat already has and the floor and ceiling choices.

**On the 2D board each point is its icon** — the one its tile and the inspector show
(`TECHNICAL_ICON` / `ELECTRICAL_ICON`, `components/plan/icons.ts`) — white on a disc in its
colour: a technical point in its system's (`TECHNICAL_COLOR`), a fitting in its family's
(power, a switch, data, a light — a light that is on with its rays, a strip or a furniture
light along its length). `strokeIcon` (`components/plan/iconPaths.ts`) draws a lucide icon on a
canvas from the shapes its component renders; where they cannot be read it falls back to the
letters the board used to write. The board, the studio's 2D view and every plan PDF draw them
alike.

Sockets, switches and lights are `scene.electrical` (`ElectricalPoint`: kind, wall +
position, height, outlets, on/off, a lighting `category`), in two parts, at the heights of the
design rules (`lib/design/rules/rules.ts`, [design-rules.md](design-rules.md)).
**A bare room's sockets.** A room with nothing in it but a hanging lamp gets about the general
sockets its furniture would bring (`BARE_ROOM_SOCKETS`: living room 4, bedroom and office 3, kitchen
5, studio 7, hallway 1), no two within a metre — what the calculator's board places. A furnished
room gets one general socket (a living room or a studio two) and the rest from its furniture.

**The standard fittings** (`standardElectrical`, decided by the room alone): one main light per
room, in the middle of its floor (`roomMiddle`: the area's own centre, `polygonCentroid` — where the
furniture's hanging lamp is hung too — not the mean of the outline's corners; where that centre
falls outside a thin L, the middle of the room's widest stretch across it there) — a hallway one every 3 m or nearer, evenly spaced down its middle (`hallLightSpots`,
`HALL_LIGHT_SPACING_M`; the owner: one light is not enough for a hallway) — a 105 cm switch on the handle side of every door, 20 cm from the opening (about 15 cm from
the frame) — and in a room entered through a room separator alone, on a wall at either end of the
separator, 20 cm from it, the first end unless its spot is taken (`separatorEnds`, past the end of
a partial wall to the wall beyond); a room with no door and no separator — a plan whose doors were
never drawn — has its light and no switch — general 45 cm sockets on the long walls of the rooms people live in, off the walls
the switches are on; a hallway 4 m or longer is switched from both ends — the door switches
nearest its two ends become a **two-way** pair (`switch_two_way`), or a two-way switch is added on
the wall at the far end. **The furniture's** (`suggestElectrical` = the standard ones + these):
bedside double sockets 10 cm over that side's nightstand within 45–75 cm, 35 cm with none
(`bedsideSocketHeight`), and the reading lamps (centred over the nightstand, none past the wall's
end when the bed stands against the side wall); in a bedroom a 90 cm two-way switch by each side
of a double bed (the open side of a single one), the door's switch joining the pair; the
kitchen by `kitchenRunZones` — three double sockets at 105 cm over the 90 cm worktop (the prep
zone, the coffee zone past the hob, one more in the longer), 30 cm sockets behind the dishwasher,
the oven and the hob's ignition, the hood's at 215 cm over the hob, one at 170 cm in the wall
cabinets for the under-cabinet light, the light itself, and the fridge's at 40 cm — and **the
kitchen's main light is a row of spots over the working floor** (`kitchenSpots`: one every 90 cm
of the run, never nearer than 10 cm in front of the worktop's edge, `KITCHEN_SPOT_*`), replacing
the room's one ceiling light (a studio keeps it for its living half): the owner's three layers,
apart from each other — the
pendant or pendants over the table or the island (furniture, `hangPendants` — below), the spots over
the run, the light under the wall cabinets. **An industrial bedroom's main light is a track** of three cylinder spots across the
room's middle, square to the bed (`TRACK_SPOTS`); `suggestElectrical` takes the style for it. An
industrial spot or ceiling light whose name says cylinder, tube or track goes first
(`fixtureCandidates`); a desk's
sockets 10 cm over the desktop; 170 cm high sockets and the television and data points by the TV
— each TV unit, sofa, desk and basin of the room its own, a second sofa as the first;
**a bathroom basin's socket** at 110 cm, 20 cm past the basin's edge, on the side out of the splash
zone (`SPLASH_ZONE_M`, 60 cm from a bath or a shower's tray — `splashBlocks` reads the same
`inSplashZone` the rule check does), sliding along the wall out of it where both sides are in one —
only a wall that is in the zone from end to end leaves it beside the basin, and `socket_in_splash`
says so — and the mirror's light at 195 cm over the basin; **a washing machine's socket** behind
it at 30 cm like the other appliances' (`APPLIANCE_SOCKET_M`), in whatever room it stands — two
outlets with a dryer on it, on the nearest wall when it stands off every wall (the wall its tap is
put on), and out of a splash zone: where its wall has no spot out of one it gets none rather than
one in it.
A two-way switch is bought as its own product kind (`switch_two_way`) — an estimate until the
catalogue has one — and drawn with the switch's models. **A lamp's colour temperature**: a lamp
product whose `specs.cct` is in its room's range (warm 2700–3000 K in living rooms and bedrooms,
neutral 3500–4000 K in kitchens and offices — `roomLightK`) goes before one of the same style
outside it, one that does not say between (`fixtureCandidates(kind, catalog, style, roomType)`,
`withFixtureProducts(…, rooms)`). The calculator's board places the standard ones — it has no
furniture — so a design of the same flat has exactly the calculator's fittings plus what its
furniture brings ([../calculator.md](../calculator.md)). **A room the person has wired by hand is
kept whole** (`wiredByHand`): every point in a room holding one that is not `'generated'` —
theirs and the app's alike — stays as it is, and the room is not filled in again; the other
rooms are wired afresh. (It used to keep only the person's points, so adding one socket cost a
room its light and its switches.) `generate` runs it over the points it knows the origin of —
the design's, or the calculation's carried in; points from before origins were recorded go.
`placeElectrical` snaps a hand-placed point to the nearest wall; `reprojectElectrical`
follows moved walls; `slideAlongWall` moves one along the wall it is on (the card's
slider and its 5 cm nudges).

**Placed by the standards at a click** (`placeByStandards(catalog)`, one step of the history):
the technical points (`suggestTechnical`), the radiators (`suggestRadiators`, each given the
style's radiator product and its sections), the standard fittings (`standardElectrical` +
`withFixtureProducts`) and, with a catalogue, every door and window a product
(`withOpeningProducts`). It returns how many of each went in. The calculator's plan step offers
it (its "ტექნიკური" card, and the question on "გამოთვლის დაწყება"); `ensureBoardProducts`
(no history) gives the board's doors, windows, radiators and fittings their products once the
catalogue is in (`useCalculatorBoardProducts`).

**The wiring reads its wall first.** Every fitting `suggestElectrical` and `standardElectrical`
fix to a wall goes through `makeOnWall` → `clearSpotOnWall`: where it is wanted when that spot is
clear, else the nearest spot along the same wall that is — its middle 8 cm or more from a door or a
window that is in the wall at its height, off every radiator and towel rail (5 cm past each end;
`radiatorBody` in `lib/design/technical/radiators.ts` is the one measure of a radiator on its wall — the
sections' length about the point, from its bottom to its top — which the strip kept clear in front
of it is made from too), a hair off the plates already on that wall and off the wall's ends. So a
fitting is moved, not lost: a run under a window keeps its hood's socket and all its worktop
sockets, beside the window; a bedside socket wanted where a radiator hangs is beside the radiator.
Only a wall with no clear spot at all (a balcony's railing) gets nothing. **The switch** is on the
door's handle side, 20 cm from the opening — unless its spot there is taken (the middle of the
plate is past the wall's end, in or within 8 cm of another door or a window, on a radiator, or on
joinery or tall furniture, 5 cm round each): then on the other side when its spot there is free,
and with neither free on the side whose clear spot is nearer. A free spot keeps its side though
the plate has to move a hair off what is beside it — the switch does not go behind the open door
for a mirror 9 cm from its middle. The plate's edge is a centimetre or more from the corner (5 cm
to its middle) and never past the wall's end; how much further from a corner it should be is not a
rule yet (Known gaps). A general socket also keeps off a kitchen run
and a wardrobe however low they are (`HIDES_A_SOCKET` — nobody reaches behind base units), besides
the joinery and the furniture 1.2 m or taller: it goes beside them or to the room's next long wall,
and a kitchen whose long walls are all units has none (its worktop's sockets are its sockets). The
sockets placed *for* a piece — bedside, the TV's, the desk's, the worktop's — stay with their piece
unless a radiator, an opening or another plate is at their spot. The light under the wall cabinets
is in the cabinets, not on the wall: it goes where they are whatever is behind them. Generation
and the studio's own "wire it" (`designStore.suggestElectrical`) both hand the wiring the furniture
and the decor, so neither puts a switch or a socket inside built joinery.

**The ceiling laid out as one** (Nini, 23 Nov 2026, decision 10b; `lib/design/technical/ceilingLights.ts`).
**A hanging lamp hangs centred over what it lights** (`pendantSurface`, by the type of the room or
the studio's half): a kitchen's dining table, else its island; a living room's dining table, else
its coffee table; a bedroom's bed — its middle — unless the bed stands taller than a lamp may come
down to (`PENDANT_BOTTOM_M` 1.9 m less the 12 cm a hung piece keeps over another: a four-poster),
when the lamp hangs in the middle of the room; an office, a kitchen with no table, anything else: the
middle of the room. The layout hangs the program's one pendant there once the room is laid out
(`hangPendantSlots` — a living room's dining table comes after its pendant in the program), the
matcher matches what hangs from the ceiling last, over the table as bought (`pendantRehung`), and
generation hangs the lamps as matched (`hangPendants`, in `layOutFlat` and again after the AI
designer's check moves or swaps pieces, `reviewedScene`). **One pendant is a large one; over a long
dining table or island, two or three small ones**: from 1.4 m two, from 1.8 m three
(`PENDANT_PAIR_FROM_M`, `PENDANT_TRIO_FROM_M` — 1.4 m is where a table seats six: two lamps 70 cm
apart, three 60 cm, the end ones 30–35 cm in from the ends), evenly down its length, the same small
lamp each (`-g2`, `-g3` after the first lamp's id), turned along the table. The matcher's pendant
slot prefers, of the lamps that hang clear (head height, what stands under them), the large ones —
round, 45 cm to 1 m across (`PENDANT_LARGE_M`) — where one hangs, the small ones — round, 12–40 cm
(`PENDANT_SMALL_M`) — where two or three will (`pendantSizing`); a lamp of neither size (a linear
chandelier, a bulb filed 5 cm across) hangs alone. Where no lamp clears what stands under it, the
shortest that hang (the least into a canopy). The AI designer's pendant pick goes through the same
`slotPool` (it is offered only lamps of the size its slot takes, `pickPool`) and the same hanging.

**Which lights a room keeps.** A kitchen: the lamps over its table or island, the row of spots over
the run, the light under the wall cabinets — no ceiling light of its own. A living room, a bedroom or
an office: its hanging lamp is its main light (below), with the ring of spots round it in a
Scandinavian, Modern or Vintage room of 10 m² or more; an industrial bedroom its track. A living room
with a dining table: the lamp lights the table, and the room keeps its ceiling light (and ring) over
the sitting area — two zones. Never a ceiling light beside a hanging lamp, never a spot under one.

**No spot under a lamp: spots are moved, never dropped** (`composeCeiling`, which finishes every
room `suggestElectrical` and `standardElectrical` wire). A spot keeps 30 cm clear of a shade's edge
(`SPOT_PENDANT_GAP_M`; a shade counts as 20 cm across at least). The figures the wiring laid are
moved as figures: **a row** (a kitchen's) is laid again either side of the lamps it runs under,
mirrored about their middle — half its spots each side, an odd row gaining one, within the row's own
length (`relayRow`); where that would leave it fewer (three lamps down an island take most of the
row), the row is moved whole, square to itself, up to 60 cm away from the worktop first
(`shiftRow`, `SPOT_ROW_SHIFT_M`); **a track** (an industrial bedroom's) is one rail and is only ever
moved whole; **a ring** round a main light that became a lamp's outlet is laid round the lamp where
it hangs, at the room's quarters from it and 30 cm off the walls, symmetric (`ringAround`), and a
ring a lamp is in the way of is drawn in or out about its middle (`scaleRing`). What no figure
clears is pushed just off the shade (`pushClear`). The whole-flat check counts a spot under a lamp
(`spot_under_pendant`) and a lamp more than 10 cm off the middle of what it lights
(`pendant_off_surface`); both are held at zero.

**One main light, not two.** A room's hanging lamp is furniture (an item of slot `pendant`, bought
as the item); the wiring puts the main ceiling light in the middle of the room: the two used to be
listed and bought side by side. In `composeCeiling` a lamp that is the room's own light — over a
coffee table or a bed — takes the room's main ceiling light, the one nearest it wherever it hangs;
a lamp over a dining table or an island (the table's own layer) or over nothing takes a ceiling
light only within 50 cm of it (`LAMP_OUTLET_NEAR_M`, the distance at which the 3D view draws only
the point's rose). The point becomes that lamp's **outlet** (under the middle lamp of two or three):
a `light_ceiling` point exactly where the lamp hangs, marked as one
(`ElectricalPoint.lampOutlet`, kept by the save schema), with no product. A spot never becomes an
outlet. `isLampOutlet(point,
items)` is the one test of it — a marked ceiling point carrying no product at which a `pendant` of
its room hangs within 50 cm. It goes by what hangs there, not by which lamp the point was made
for: generating again numbers the lamps anew, and a room whose wiring is kept (one fitting edited
by hand) has the new lamp at its old outlet. The lighting plan lists the lamp and not the point,
the budget buys no lamp for the point and still counts it as a point the electrician wires
(`priceScene`), the product chosen for every ceiling light of the flat is not put on it
(`dressBoard`), the whole-flat check reports any other ceiling point at a hanging lamp as a second
main light (`two_main_lights`), and `withFixtureProducts` — which is why it takes the furniture —
gives it no product while the lamp hangs there. Take the lamp away or move it off and the point is
an ordinary ceiling light again: `withFixtureProducts` gives it the catalogue's lamp like any other
fitting (the studio's `ensureFixtureProducts`, the next wiring or generation), and until then it is
an estimate. A lamp the person picks for the outlet in its panel is put on it
(`withFixtureProduct`): the point is then a light of its own, with the hanging lamp beside it by
their choice. A lamp over the dining table leaves the room its own ceiling light.

**Two fittings may not hold the same piece of wall** (`fittingClashes`). The rule is about
plates, not points: two argue only when their footprints overlap *both* along the wall and
in height, so a switch at 105 cm still sits directly above a socket at 45 cm while two
sockets a centimetre apart do not. A bought fitting is measured by its real `sizeM`, an
estimate by the plate it would have (`fittingFootprintM`: a double socket twice a single's
width, a strip as long as it was drawn); two on different walls are measured across the
room, which catches the pair that meet inside a corner. Placing, dropping and dragging all
go through it, and a refusal raises the studio's banner rather than looking like a click
that did nothing. Before this a socket dropped on a socket went in regardless — the second
plate sunk inside the first, invisible, unselectable, and paid for twice in the budget.

**A technical point's height can depend on its room** (`technicalElevation`). Every kind
has one usual height — a socket is a socket whatever the ceiling — except the air
conditioner, which is hung from the ceiling down: `technicalElevation('ac_unit', room)` is the
ceiling less the fitter's `AC_CEILING_GAP_M` (18 cm, the middle of the 15–20 cm rule) and the
unit's own `AC_UNIT_HEIGHT_M` (30 cm), floored at `AC_MIN_ELEVATION_M` (1.8 m) so a low ceiling
does not bring it to head height (`TECHNICAL_KINDS.ac_unit.defaultElevationM`, 2.1 m, is only
the fallback with no room). Placing a point takes that height, and so does re-kinding one —
a socket turned into an air conditioner used to stay at 45 cm off the floor. It stays
editable, and the inspector says where the number came from. The unit is drawn in 3D as the
product it is bought as (below: equipment), its bottom at that height.

**Every fitting is a product**, like every piece of furniture. `FIXTURE_PRODUCT_KIND` maps
a point's kind to the `model3dKind` a product carries — the four socket kinds are one
`socket` product (a double socket is two of it, `fixtureQuantity`), `switch`, `socket_tv`,
`socket_data`, and one kind per light — and `withFixtureProducts` / `withFixtureProduct`
give a point the catalogue's best product of that kind (`fixtureCandidates`: the style's
first, the cheapest next) as a `SceneProduct` with its size (`sizeM`). The store attaches
them wherever points are made or re-kinded (`addElectricalPoint`, `suggestElectrical`,
`generate`, `changeElectricalKind`), the studio gives one to every fitting still without
(`ensureFixtureProducts` — a TV or data point placed before those sockets were sold, say), and
`setElectricalProduct` swaps one; a point whose kind has no product yet stays an estimate
(`ELECTRICAL_MATERIAL_GEL`). The TV and data sockets are Lumina's, their models under
`/models/equipment/` framed as fittings, which `buildFitting` draws as it draws
`/models/fixtures/`. The budget prices a
bought fitting as a real line (`product-<id>`, folded across points) and the rest by kind;
the electrician's labour is per point either way. The admin product form offers the
fixture kinds (⚡) next to the archetypes; `FIXTURE_CATEGORY_SLUGS` (sockets & switches,
lighting) are part of the design catalogue, and `pnpm models:seed` writes one product per
entry of `public/models/fixtures/manifest.json` that carries a `product` (photo from the
source, store Lumina). The furniture shelf leaves fixture kinds out (`isFixtureProductKind`).

In 3D each point is one group standing at its spot (`buildFitting`) holding a model and
nothing else: the product's own model when it has one (a file under `/models/fixtures` is
framed as a fixture already — back on the wall, top on the ceiling — and anything else, a
partner's upload, is scaled to `sizeM` and turned to the wall by `reframe`), else the
kind's default from `public/models/fixtures` (the first entry of `FIXTURE_MODELS` with that
kind: the EU socket, the switch, the industrial wall lamp, the bulb on a cord, the flush
spot, one photoscanned tube for the strips, stretched to the point's length). **Nothing in
the studio is drawn by hand any more** — no plates, roses, cords, rings or bars — so the
group is empty for the beat the file takes to arrive; the same goes for doors and windows
(below). A double socket is two of the same plate side by side, drawn as one instanced run
(`lib/design3d/instancing.ts`); fittings cast no shadow of their own (they sit on their wall); a ceiling point under a
hanging lamp from the catalogue shows only the rose (`role: 'rose'`, a flush light); the
ghost that rides on the pointer while a fitting is dragged in is the same model in one
translucent material; a light that is on has the materials named for the light (`light`,
`lamp`, `bulb`, `glow`, `led`, `tube`, `shade`, `emiss`) glowing, copied for that instance so the
cached file's materials stay untouched. `pnpm models:fixtures` writes the files from Poly
Haven (CC0: the industrial wall lamp and sconce, the glass globe pendant, the fluorescent
tube) and poly.pizza (Quaternius, Kenney and reelpersen CC0, the rest CC-BY 3.0 credited in
the manifest: two sockets, two switches, a brass sconce, a pendant, a disc lamp, the flush
light that is both the rose and the recessed spot, a square spot) — two or three products
per kind so the card has something to swap to — and `pnpm models:photos` renders each
one's product photo from the model itself (a transparent PNG under `uploads/furniture`,
lit and framed like the studio; the sources' own thumbnails sit on garish gradients). From dusk
the lights that are on light their room — one point light per room, the room's switched-on
fittings merged, kept at zero while they are all off so a switch never changes the number of lights
three compiles into its shaders (`nightLights`; with no light on anywhere each room is lent a lamp);
by day a light that is on only glows — a dozen point lights cost a third of the frame for a glow
the sun drowns ([3d-engine.md](3d-engine.md), gotcha 22). The glass of the industrial wall lamp
and the glass globe pendant is drawn as plain transparency (gotcha 20). With
one room in focus, the other rooms' fittings, lights and tight-passage outlines are left out
along with their furniture. The selected fitting's card in the studio (`FixturePanel`) is
the furniture card's twin: photo, price and shop (or the estimate), the kind as a dropdown,
height with presets, the slider along the wall, outlets, on/off, and "შეცვალე პროდუქტი" —
every product of that kind — in the drawer along the bottom.

## The step's checks (`components/design/TechnicalChecks.tsx`)

The answers the budget is counted from are the part of the journey people skip, and every one
left at its default is a guess in the estimate — a flat with no pipes marked is priced as
though it needed no plumbing. They used to be cards down the side of the board, easy to scroll
past; now they are **checks** (`TECHNICAL_CHECKS`, in the order they are asked): the automatic
placement, the works, how the floor and the ceiling are done (the `WorkChoicesPicker`), what the
flat already has. A renovation is asked all four — "how it is done" only while the laminate or
the ceiling is among its works — and a design-only project the first two (`technicalChecks`).
The automatic placement is one check for the points and the radiators: its button places both
(`placeTechnical`), "გეგმაზე ახლა" (on the plan now) counts each kind placed, and under it every
heated room's area, heat demand and the sections it wants against what hangs there
(`RadiatorRooms`).

- **Going on asks first.** The step's "next" (the bar's and the narrow screen's `StepNav`)
  opens `TechnicalChecksDialog` on the first check not looked at yet (`uncheckedTechnical`),
  and only when every one has been does it go on. The modal sits over the plan with a light
  backdrop (`DialogContent`'s `overlayClassName`): the checks down its left, the one in view lit
  up and the rest marked with their number or a tick and one line of where each stands (points
  and radiators placed, works ticked, the two choices, things ticked); what the check
  asks on the right; back, the count looked at, and next along the bottom.
- **A check counts once it was looked at** — something in it changed (the automatic placement
  pressed, a work or a tick or a choice changed), or the person went on
  from it. `markTechnicalChecked` keeps the keys in `plan.technical.checked`, so they are saved
  with the project (`technicalSetupSchema.checked`) and the modal does not come back on a later
  visit once all are done. "Next" goes to the following check; after the last, to the first
  still waiting; when none is, it does the modal's `finish` — on to the next step (labelled with
  it) when going on opened it, back to the plan ("მზადაა") when the card did.
- **The card on the step** (`TechnicalChecksCard`, in the panel down the right) lists the checks
  with where each stands and opens any one of them; its button walks through what is left, or
  all of them again. The panel keeps the selected point's inspector above it and the hints
  (`technicalSuggestions`) under it.
- **`?check=<key>` opens the step on a check** (`technicalCheckHref` builds it,
  `technicalCheckFrom` reads it; the URL is put back to the bare step once it is open): the
  studio's technical tray links "რა სამუშაოებია საჭირო?" to the works this way.

The kitchen's main light is a row of spots along the run through the middle of the floor in front
of it (halfway to the table when its pendant is on that line) — the kitchen's own floor: a
studio's kitchen half (`studioParts`), never the middle of the whole studio, which is in the
living half; and where the room is not a rectangle, the shallowest floor the run has before it, so
an L-shaped kitchen's row is inside the room from end to end (`kitchenSpots`: the middle is
measured from each spot's place on the run to the wall behind and the floor's edge ahead, and a
row that still cannot be whole in the room hugs the worktop). The light under the wall cabinets is set into
their underside at their real height and length (the rulebook, K-13 and K-14). A kitchen's cooker
hood is a round one first, then a thick one (`equipmentCandidates`).

The boiler goes into the hall wardrobe's boiler section when the generation built one
(`housedBoilerSpot`, `lib/design/layout/hall.ts`; `suggestTechnical` takes the decor) and takes no cabinet of
its own there (`cabinet: null`, `housed`) — the wardrobe is its cupboard (the rulebook, E-4).

**A boiler already hanging where the hall wardrobe is built** (Nini, 23 Nov 2026, decision 5 —
`fitHall`): where it hangs in the front hall on the stretch of wall the wardrobe takes, in a hall
wide enough for its cupboard (`BOILER_HALL_MIN_WIDTH_M`), the wardrobe takes it in — a ventilated
`boiler` section of its own at the boiler's real position (`BOILER_SECTION_M`, 65 cm, or the
boiler's width and 10 cm either side when wider; a bit of wall under 30 cm beside it joined to it),
the wardrobe run on along its stretch to reach it, the coats (80 cm at least, by the door where they
fit) and the shoes (60 cm) either side or both on one side with a plain cupboard on the other, in the
wardrobe's material — and that boiler's own cabinet comes off (`withHousedBoiler`: `cabinet: null`,
`housed: true`), so there is one enclosure and one charge: no cabinet line in the budget, the section
bought with the wardrobe's façade, no cupboard drawn in 3D. A separate cupboard stays where the
section would cost the essential storage (the coats' and the shoes' room no longer fit beside it) or
the access (the boiler half off the stretch, a shallow wardrobe in a hall under 1.4 m), and for a
cabinet the person chose (`cabinetChosen`); the wardrobe is then built clear of that cupboard
(`clearOfBoilers` — a hall with no stretch left long enough keeps its coat rack and shoe cabinet).
Never a section where no boiler hangs. A boiler marked `housed` that a later generation builds no
section round gets the first cabinet for its room back; a cabinet the person took off (null, not
`housed`) stays off. The boiler's card says it is in the hall wardrobe's section
(`boilerCabinetHoused`); a material picked there clears `housed`.

**In a furnished flat the automatic placements read the furniture and the decor first**
(`lib/design/technical/wallClear.ts`, the owner's notes of 13 Nov 2026 — a towel rail had been hung through a
vanity). A wall is read as blocks (`wallBlocks`): every piece standing within 45 cm of it, from its
bottom to its top (each as the floor it takes, `floorTaken` — a shower as its tray and glass), every
piece of joinery, box or niche wall, and the slats and panels flat on it — but what stands before no
wall (`NOT_IN_THE_WAY` in `lib/design/products/kinds.ts`: a rug, a door mat, a curtain — `LIES_FLAT` — and a pendant). The joinery reads a wall the same
way (`freeStretch`: the same list, the same floor of each piece, the same test of what stands in
front of a wall, `alongWall`, with its own depth for the reach), and leaves out besides what hangs
over it or rides on a piece (`OVER_JOINERY`: a picture, a mirror, anything hung over 1.2 m, a tap,
a bath's mixer, the dryer), which a fitting is kept off; each caller keeps its own margin round an
opening (5 cm for the joinery, its own for each fitting). The stretches clear of the doors and windows have the blocks that
reach into a band of height taken out of them (`clearOf`), and a point goes to the nearest one that
holds it (`nearestClear`). So a towel rail hangs clear of the vanity, its mirror and the washer's
column (`towelRailSpot`); a radiator stays under its window when nothing stands there and otherwise
goes to clear wall — the same wall, then another outside wall, then any (`clearSpot`; with nowhere
clear it goes where it was wanted and the rule check flags it). **A room's radiators are hung
together, and never across a door** — furnished or not: the ones that stay where they are wanted
go up first and the ones that move go clear of them, so two never share a spot; and a radiator
whose spot is across a door, or a window too low for it (a windowless hall with a door in every
wall, where the spot is the middle of its longest wall), slides to the nearest wall beside it.
**Each is placed as the product it will be** when the step knows the style (`suggestRadiators`
takes the `styleId`; both store callers pass it): the radiator its window takes
(`radiatorProductFor`), its length its share of the room's sections at that product's section
width (`radiatorLengthM`), and the room's count from the heat a section of the style's radiator
gives (`radiatorsNeeded` with its `wattsPerSection`, not 170 W) — so a 1.4 m panel is hung clear
of the door beside its window. Where no wall holds that length clear of the doors and the other
radiators, and with no style, it is placed as before: as an 80 cm radiator (`BESIDE_RADIATOR_M`),
each hung one counted as long as the catalogue's longest would be there (`expectedLengthM`) —
and where no wall holds even that, in the middle of the widest stretch between the doors. A panel, a boiler, an air
conditioner or a fan with no fixture to go by takes the widest stretch clear at its height
(`spotFor`, `widestClear`), a wall with none only when no wall has one. **The boiler's cupboard
reads what is already there, in every room it may go to** (`cupboardBlocks`, `cupboardTiers`): it
stands on the floor, so its stretch of wall is clear from the floor to over the boiler — of the
furniture and the joinery at the wall, and of the equipment already hung on it (the panel, an air
conditioner, a fan), which are placed before it — and as wide and as tall as the cupboard round
the boiler the style will buy (`boilerSizeFor`: the first of `equipmentCandidates`, what the point
is then given; `boilerCabinetSize` — the Vintage boiler's cupboard is 1.4 m); `suggestTechnical`
takes the catalogue and the `styleId`, which both store callers pass. With no style it is measured
as a default boiler's (62 cm indoors, 80 cm on a balcony; the hall's 80 cm). In the hall and the
bathroom each strictness in turn (`cupboardTiers`: clear of everything, then of the equipment
alone, then of the openings alone) is tried at the real size and then at a default boiler's
(`tierBySize`), so the cupboard is put through the furniture at its real size only where no stretch
clear of the furniture holds even a default boiler's; where one does, it goes there as it did
before its size was known. On the balcony and elsewhere, the real size first, then the default.
So the room it goes to does not change. In the hall it is still
as near the front door as such a stretch allows, in the bathroom still the spot farthest from the
shower and the bath. A room with no such stretch keeps its boiler: clear of the equipment alone
(never on the panel, though a mirror hangs there), then of the openings alone, as in a bare room.
A general socket takes the
nearest spot to the middle of its wall that no joinery or tall furniture (1.2 m) stands in front
of, and a switch the other side of its door when a wardrobe stands on its spot on the handle side
(`standardFor` — `standardElectrical` and `suggestElectrical` take the items and the decor, and the
generation wires once the joinery stands). A bare room — the calculator's board — is placed exactly
as before. Points already placed are left where they are.

A socket or a switch on a wall covered by decor is drawn on the decor's face (`decorFaceAt`,
`lib/design/decor/layout.ts`; `buildElectrical` takes the flat's decor). A Scandinavian, Modern or
Vintage living room, bedroom or office from 10 m² has four spots round its main ceiling light
(`ringSpots`). Doors laid out take their own kind (interior, entrance) and never glass into a bedroom
or a bathroom (`openingCandidates` with the rooms either side, `isGlassDoor`).

## Radiators are bought by the section (`lib/design/technical/radiators.ts`)

A bathroom's heated towel rail hangs over its WC when it has one — centred on it, its bottom 10 cm
over the WC's half-height box (`towelRailOverWc`; `suggestRadiators` takes the furniture), where the
towels hang when the bathroom has no towel shelf (the rulebook, BA-19); else on the longest clear
wall. **A rail is not a radiator on the floor**: it hangs up the wall, so in its way is only what
stands up into it where it hangs (`radiator_blocked` — a washer's column through it; never the WC
under it), it need not be on an outside wall (no `radiator_not_exterior` hint), and one hung over a
WC (its bottom at `TOWEL_RAIL_OVER_WC_MIN_M`, 90 cm, or higher) takes no floor: generating again
leaves the WC under it. Under a rail hung lower — the usual 60 cm, in a bathroom not furnished yet —
the strip is kept clear of what reaches up to the rail's bottom (`radiatorKeepouts` gives the strip
the rail's bottom, `KeepClear.bottom`; the layout's obstacles and the matcher's keep-clear floor
honour it, `clearsUnder`): a bath 58 cm tall or a stool stands under it, a basin, a vanity or the
washer's column does not. A bathroom laid out another way for that may not lose a piece it has
with the strip kept clear to the ceiling (`laidOutAndMatched` in `generateScene` lays out and
matches the flat both ways and keeps, room by room, the floor under the rail only where the room
keeps every piece — a bath laid under the rail against the basin, where no bath of the style fits,
had cost #405's bathroom its bath). A bathroom's and a toilet's main light is spots, at least three, evenly down its length
(`wetRoomSpots`, [design-rules.md](design-rules.md#the-third-round-the-rulebook-nini-6-nov-2026)).

A radiator is a `technical` point of kind `radiator` that carries a product, and the product
is **one section**: `pnpm models:radiators` writes four designs (a steel panel module, an
aluminium sectional, a cast-iron column, a classic), each a single section framed exactly one
pitch wide with its back on z = 0, and the 3D view repeats it along the wall (`buildRadiators`) as one
instanced run — a draw call per mesh of the section for the whole radiator — with no shadow of its own.
How many sections is arithmetic, not a guess: ~100 W per m² at a 2.7 m ceiling, a fifth more
in a room with two outside walls (`outsideEdges`, from the wall pieces), divided by the
product's `wattsPerSection`, then shared between the radiators in the room and kept between
4 and 14 — above 14 the far end runs cold and the card says to add a second. The technical
step's automatic placement shows the demand per room and hangs radiators with the points (`suggestRadiators`: as many
as the room's sections call for — `ceil(sections / 14)`, at least one — under its widest
windows and never more than it has windows, on the longest outside wall when it has none;
rooms that already have one, unheated rooms (balcony, storage, closet) and rooms under 3.5 m²
are skipped). **Hung by the rules** ([design-rules.md](design-rules.md)): the bottom 12 cm off the
floor, the back 4 cm off the wall (`RADIATOR_FLOOR_GAP_M`, `RADIATOR_WALL_GAP_M`), the top at least
10 cm under the sill — each radiator takes the first product of the candidates that fits under its
window (`radiatorProductFor`, `radiatorHeadroomM`), and a window too low for any radiator (a
floor-length one) has its radiator beside it on the same wall (`besideWindow`). The layout keeps
furniture off a strip 30 cm deep in front of every radiator (`radiatorKeepouts`, passed to
`layoutPlan` as obstacles by `generateScene`; a towel rail hung over a WC has none); curtains may hang there. They are marked `origin: 'user'` because the person asked for them, so a
finished home still costs them. The budget buys the sections and charges `radiator_mount` per
radiator — on the radiator's own line, or inside the heating phase (2) when that phase runs.

## Equipment is bought one per point (`lib/design/technical/equipment.ts`)

The electrical panel, the boiler, the air conditioner, the extractor and the floor drain are
points of the plan like the pipes, but each is also **a thing somebody buys**: a catalogue
product, one piece per point, the way a radiator is one per point by the section. The product
kinds (`model3dKind`) are `electrical_panel`, `boiler`, `ac_unit`, `cooker_hood`,
`bathroom_fan` and `floor_drain` — an extractor is bought as a cooker hood in a kitchen or a
studio (`HOOD_ROOM_TYPES`) and as a fan anywhere else, so the room decides
(`equipmentProductKind`, `pointProductKind`). Their categories are under "საინჟინრო სისტემები"
(Building services) in Materials; the seeded ones are San-Plus's.

- **Which product.** `equipmentCandidates`: products of the kind that have a model, the style's
  own first, then — an air conditioner — the smallest that cools the room (`specs.coverM2`
  against the room's area; a room bigger than any unit takes the biggest), then the catalogue's
  order (`specs.rank`), then the cheapest. `withEquipmentProducts` gives every point without a
  product the best one, and one whose product is of another kind than its room calls for now —
  a bathroom's fan dragged into the kitchen — the right one; a product the catalogue no longer
  lists is kept (the save refuses it). The studio, the technical step and the calculator's
  board run it when the catalogue is in and whenever `equipmentSignature` changes (a point
  added, moved, re-kinded; a room retyped or resized); `placeByStandards` and
  `ensureBoardProducts` include it. Re-kinding a point drops its product (`updateTechnicalPoint`),
  and the new kind takes its own.
- **Choosing another.** The point's inspector lists the candidates (`EquipmentFields` in
  `ElementInspector`) — on the technical step, in the studio and on the calculator's plan step;
  an air conditioner's shows the area each one cools. A point always has one when the catalogue
  has any; leaving it out of the order is the budget's tick (`equipment:<id>`).
- **The hood's height.** A cooker hood hung where a bathroom fan hangs (2.2 m, the extractor's
  default) comes down to `COOKER_HOOD_ELEVATION_M` (1.55 m, 65 cm over the worktop) when it is
  bought; a height somebody set stays.
- **Priced** as a product line of its shop, the same product across points folded
  ([../budget.md](../budget.md)), in place of the point's `TECHNICAL_RATES` estimate; the
  labour (`electric_point` ×4 for a panel, `plumbing_install`, `ac_install`,
  `extractor_install`) is counted as before. A point with no product in the catalogue stays the
  estimate. Saves reprice it from the catalogue at one piece (`repricePlan`).
- **Drawn** by `buildEquipment` (`lib/design3d/buildStructure.ts`): the product's model on the
  point's nearest wall (`radiatorWallSpot`), its bottom at the point's height, its back on the
  plaster, turned to the room, at the product's size (`TechnicalPoint.sizeM`, set from the
  product's centimetres); a drain is set into the floor with its grate a few millimetres proud.
  A point with no product draws the manifest's first model of its kind, as a radiator draws
  the style's. A wall piece that would cover a window or a door on its wall is slid along it to
  the nearest clear spot (`clearOfOpenings` — its height counts: an air conditioner over a
  window head stays) — in 3D only; the point stays where it was put, so the board shows it
  there. The models (twelve, downloaded from CC0 / CC BY / CC BY-SA sources by
  `pnpm models:equipment`) and their credits: [../3d-assets.md](../3d-assets.md#equipment-models-scriptsequipment-modelsts).
- **Where the automatic placement hangs it** (`suggestTechnical`): a bathroom's fan high on the
  outside wall with the window, where the duct goes; a kitchen's hood over the kitchen run, on
  the wall behind it — the hob is on the run — and, with no run placed yet, on the longest wall
  without a window or door (it used to go to the middle of the window wall, and a hood hung
  over the glass). A hood marked before the kitchen was laid out — the calculator's board, the
  technical step — is hung over the run's hob when the flat is generated, and again after the AI
  designer's check (`hoodsOverHobs`); the water, the drain and the gas stay where they were marked.
- **A cooker hood's bottom hangs under the wall cabinets** (`buildEquipment`): left at its usual
  height (`COOKER_HOOD_ELEVATION_M`), it is drawn with its bottom 10 cm below the wall cabinets'
  (`WALL_UNIT_BOTTOM_M`; a hood slimmer than that wholly under them) — at 1.55 m it stood in front
  of their doors. One given a height by hand stays where it is.
- **A whole-flat pick** of equipment in the calculator goes on every point it is bought for
  (`dressBoard`'s `{ equipment }` target).
- **The boiler's ventilated cabinet** (`lib/design/technical/boilerCabinet.ts`, the design rules): the
  boiler is built into a cabinet with louvres, its service access kept, made by the kitchen maker's
  joiner in one of the `boiler-cabinet` materials and priced per m² of façade, its front and two
  sides (`boilerCabinetFacadeM2`), like a made-to-measure kitchen; admin sets each material's price
  in the product form. **Indoors** it stands on the floor and reaches 10 cm over the boiler, the
  boiler's width and 10 cm either side, no deeper than 60 cm (`boilerCabinetSize`); the boiler's
  card has its width, height and height off the floor for the person to change
  (`TechnicalPoint.cabinetSize` — never narrower than the boiler nor through the ceiling), and the
  façade is measured from what they set. **On a balcony** (`isOutdoorCabinet`, the owner's photo of 13 Nov 2026) it
  is a cupboard from the floor to the ceiling, at least 80 cm wide and 45 cm deep, insulated, made in
  the joiner's **thermal** material (`isThermalCabinet`: the slug says so, or `specs.thermal`), which
  goes first there and last indoors (`boilerCabinetCandidates`). Migration
  `0011_boiler_cabinet_materials` writes the three indoor materials and `0016_boiler_cabinet_thermal`
  the insulated one, so a deployment brings them; `pnpm models:seed` keeps them too.
  `withEquipmentProducts` gives every boiler one (`withBoilerCabinets`: the first material for its
  room, measured again when the boiler changes size or room); a material the app gave follows the
  boiler indoors or out, one the person picked stays (`cabinetChosen`). The boiler's card lists the
  materials with what the cabinet comes to and "კარადის გარეშე" (`setBoilerCabinet`; `cabinet: null`
  stays off). A line of its own in the budget, the joiner's order; the save route reprices it by the
  façade it measures for the boiler's room (`repricePlan`, `boilerRoom`). **Drawn in 3D** round the
  boiler (`buildEquipment` → `buildBoilerCupboard`): a tall one (over 1.6 m, and any on a balcony) with a
  filler strip, two leaves below and two above with their handles; a low one a carcass with louvres
  at the top and bottom of its door.
  Picked, it is its boiler's point.

## Doors and windows are editable (`lib/design/plan/openings.ts`)

In the studio's **build** category, with the structure unlocked, every door and window wears a
translucent slab, and dragging a slab slides the opening along its wall (the trim moves live;
the wall's hole follows when the plan commits on release). The selected opening's card
(`OpeningPanel`) and the inspector do the rest. An interior door is two openings, one per
room, because each room builds its own wall; `moveOpening`/`updateOpening`/`removeOpening` keep the twin in step, and `addOpening`
cuts a twin when the chosen wall is shared (and refuses a window there). Writing these tests
found a real bug in `deriveOpenings`: the shared run is measured in plan order but applied in
id order, so when the two disagreed each door landed on the wrong wall of its room.

The same editing exists on the 2D board (`PlanEditor`, see [plan-board.md](plan-board.md)): a press
on a door or window starts a drag that can end along the same wall (`onMoveOpening`) or on
**any wall of any room** (`onMoveOpeningToWall` → `openings.moveOpeningToWall`, which slides
when the wall is the same or its twin's copy and otherwise cuts the opening out and in again
with its size kept, so it gets a new id); the door and window tools drop new openings on the
nearest wall (`nearestWall`: inside a room, the nearest of that room's walls; outside every
room, the nearest wall within reach); a window let go on a shared wall is refused and the
page says so — **unless one side of the wall is a balcony**: a window onto the balcony goes in and
is cut in both rooms like a door (a twin with `connectsToRoomId`, one pair in `countWindows` and
the budget, the model and the sheet's size drawn by one half — `primaryHalf`), and a radiator
under it counts as under an outside window (`technicalSuggestions`).

**The room behind a wall is looked for at that wall's own thickness** (`WallThickness`: the
store, the board and the inspector pass `planWallThickness(plan)` — each edge's
`wallThicknessForEdge` — to `addOpening`, `moveOpeningToWall`, `setOpeningWall` and
`railingFits`). They passed the plan's default (12 cm), and the outer wall a balcony stands
against is often 30–40 cm: the balcony was not found behind it, so a window put in from the room
was cut in the room's half of the wall only (`exterior: true`, no twin) — while the 3D view,
measuring with the wall's own thickness (`planEdgeWalls`), built that wall as two halves, and
the balcony's solid half stood in front of the window: seen from the room, from the balcony
nothing. A door through such a wall had the same fault and was priced as an entrance door.
`withOpeningTwins` (run by `ensureWalls` with `alignTwins`, so on every load) cuts the missing
half of every door, window and archway with a room behind it — and links two lone halves cut at
the same spot from either side — leaving a window between two rooms of the flat alone
(`tests/unit/design/railings.test.ts`).

**The other face of a slanted wall is found like a square one's** (`facingRun` / `edgesParallel`
in `planGeometry.ts`, used by `findSharedRun` — where `deriveOpenings` puts the doors — and by
`twinEdge` in `openings.ts`): two room edges are the two faces of one wall when they run side by
side, either way round, their lines no further apart than the tolerance, overlapping — in any
direction. Both went by the edges' axes (`'x'` for anything nearer the x axis) and measured the
gap as the difference of the start points' z or x, which is the distance between the lines only
when the wall is square: a toilet cut off a bedroom by a diagonal wall got its half of the
bedroom's door in its *outside* wall, whose start shared the diagonal's z, and from the toilet
the diagonal stood solid in the door. `withOpeningTwins` also puts each pair back on one wall
(`onOneWall`): the half on the wall the other room stands behind stays, the other is moved onto
that wall's other face, opposite it (`tests/unit/design/openings.test.ts`, "a door in a slanted
wall").

**How a half finds its twin** (`twinOf`): first by the ids the pair was cut with
(`namedPair`: `deriveOpenings`'s `${a}-${b}-d` ↔ `${b}-${a}-d`, `addOpening`'s
`${a}-${kind}-${stamp}` ↔ `${b}-${a}-d-${stamp}`, `withOpeningTwins`'s `${b}-${a}-d-${id}`);
otherwise — the plan reader's halves, two lone halves `withOpeningTwins` joined — as the nearest
half of the same kind in the other room, and only when this half is the nearest back to it.
It used to take the derived id or *the first opening of the same kind and width* there, so two
0.9 m doors from a living room into an L-shaped hall both took the same half, and
`onOneWall`, on every load, moved that half onto the other door's wall (autosave then kept it);
a slide, resize or removal acted on the wrong door. With the pair known by its ids, a plan
saved in that state is repaired on load: `onOneWall` moves the displaced half back
(`tests/unit/design/openings.test.ts`, "two doors between the same two rooms").

**The two halves of an interior door describe one leaf.** Each room's edge runs the other
way along the shared wall, so the jamb that is `hinge: 'left'` from one room is `'right'`
from the other, and a leaf that swings `'in'` to one room swings `'out'` of the other.
`addOpening` and `deriveOpenings` write the twin mirrored (`mirrorHinge`/`mirrorSwing`),
the store's `updateOpening` mirrors an edited hinge or swing onto the twin, `alignTwins` (run by
`ensureWalls`, so every plan taken in is put right) repairs plans from before, and the half
whose swing is `out` draws no leaf in 2D or 3D (`leafOnOtherSide`) — its twin, swinging
into the room the door opens into, does. Before this both halves hung "left" (the opposite
corners) and both swung "in", and one door showed two leaves. The `ElementInspector` edits the selected opening — width, height, sill,
material, hinge side, swing direction, the open angle shown in 3D — and offers a door, a
window or a plain opening on the selected wall.

**In 3D, `hinge: 'left'` is the jamb at `edge.a` and `swing: 'in'` goes to local +z**, the
same as the 2D board draws them. `edge.facing` puts local +x along the edge towards
`edge.b`, so the left jamb is the pivot at −w/2 and the leaf turns by −angle to come into
the room. The first 3D leaf had both signs the other way — hung from the b-end and
swinging out of its room — and matched the board only by accident of symmetry;
`scratchpad`-style checks with three.js (`pivot.updateMatrixWorld`, then the leaf tip's z)
are the quickest way to be sure of any change here.

**Every door and window is a product**, like every fitting (`lib/design/plan/openings.ts`,
"Doors and windows as products"). `openingProductKind` maps an opening to the
`model3dKind` a product carries — `door`, `entrance_door` (a door on an exterior wall),
`window`; an archway buys nothing — and `withOpeningProducts` gives every door and window
nobody chose a product for the catalogue's best (`openingCandidates`: its own kind first, the
style's before the rest, the cheapest within that), one product per kind through the flat
(`flatOpeningProducts`): every interior door the same door and every window the same window —
of the first rank, the one most of them can take (no glass door into a bedroom or a bathroom),
nearest all their widths together, since the model is stretched to the hole and a size that does
not match is never seen, only bought (a door per width hung doors of two colours in one flat) —
the same product on both halves of an interior door. Only the flat's front door is bought as an entrance door (`frontDoor`: of the doors that
are a way in — `isFrontDoor` in `rules.ts`, the test the entrance's sight bands use: on an outside
wall, not a balcony's — the one in the hall, else the first); any other door on an outside wall is
bought as a door. **Who chose it** is recorded the way a finish's `origin: 'style'` is: the opening
keeps the id of the product the style laid on it (`Opening.styleProductId`, known to the save's
schema). While the product is still that one, it is the style's, and a generation or a load in
another style lays that style's (`isChosenOpeningProduct`); any other product — swapped in the
studio (`setOpeningProduct` clears the mark), put on by the calculation (`applyBoardPicks`), or on
a plan saved before the mark — is somebody's choice and stays through any style while it is of the
opening's family (the swap list's: a person's glass door into a bathroom stays), the chosen half's
product on both halves. The calculation's whole-flat picks go on the same doors (`dressBoard`): an
entrance door on the front door alone (`frontDoor`), a door on every other door, a balcony's door to
the outside among them — on the calculation's sheet and on a design made from it alike. The store attaches them in `generate`, `addOpening` / `dropOpening` and
`updateOpening` (a change of kind drops the product and takes one of the new kind), the
studio's `ensureOpeningProducts` fills in the rest once the catalogue is in (a saved design
from before, a door dropped on the 2D board), and `setOpeningProduct` swaps one on both
halves; `alignTwins` keeps twins agreeing on the product, and its mark, too. An opening keeps its
product, and its mark, across `moveOpeningToWall`. The budget prices a bought door or window as a real line
(`product-<id>`, a pair counted once, folded across openings), named the entrance door when it holds
the flat's front door (`frontDoor`) and a door otherwise, and the rest as estimates
(`openingEstimate`, keyed by `openingEstimateKey`): a window by its area, an interior door apiece,
the front door at the entrance door's price (`ENTRANCE_DOOR_GEL`), and any other door on an outside
wall — a balcony's door out — as a balcony door, a glazed door priced as the windows are (its area
at the window rate times its material: metal-plastic, aluminium or wood — the owner's decision 7),
on a line of its own (`balcony_door`, "საივნის კარი"). Its card (`OpeningPanel`, told which door is
the front door) names it so and offers the windows' materials. The admin product form offers the three kinds (🚪) next to the
archetypes; `OPENING_CATEGORY_SLUGS` (doors, windows) are part of the design catalogue;
the furniture shelf leaves them out (`isOpeningProductKind`).

The studio's card for a selected door or window (`OpeningPanel`) is the fitting card's
twin: photo, price and shop (or the estimate), the kind as a dropdown, width and height,
the sill of a window, hinge, swing and open angle of a door, the material only while it is
an estimate, and "შეცვალე პროდუქტი" in the drawer along the bottom. The structure lock
keeps the hole (kind, size, sill, deletion); what fills it stays editable.

In 3D (`buildOpeningTrim` → `attachOpeningModel`) an opening holds a model and nothing
else — the product's, or the manifest's default for its kind (`FixtureModel.role`: the
white flush door, the two-leaf window, and Kenney's open doorway as the casing of an
archway and of a bare leaf) — stretched to the opening's width and height (its depth in
proportion, never much more than the wall); the hole is bare for the beat the file takes
to arrive. Its panes are made see-through and shadowless as it is mounted (`clearGlazing`,
[3d-engine.md](3d-engine.md) gotcha 30): several window models ship their glass opaque. The only thing drawn by hand is the translucent slab the build mode (structure unlocked)
uses as a handle. `pnpm models:fixtures` frames a door or window centred on the opening, standing
on y = 0, centred in the wall with the room side along +z, and sorts a door into the nodes
`leaf` (hung from x min — `hinge: 'left'`) and `frame`, or `body` for a window or a door
kept as one piece: a source that keeps its parts apart is split by node name, a welded one
by the triangles whose centre lies in an inner box (`leaf: { box }`), a bare leaf (Kenney's
doors) is `leaf: 'all'` and gets the default casing around it at runtime, sized to the
inside of the jambs, and a leaf that hangs from the right in the file is mirrored
(`mirror: true`). **A box rule has to start above the threshold.** The three Quaternius
doors (`door-nordic`, `door-flat`, `entrance-door-classic`) are one welded mesh whose
threshold — a strip the frame's full width, 2.5 cm high — lay inside a box that began at
`y: 0`, so it was sorted into the leaf: the leaf's bounds became the frame's, the runtime
hinge (x min of the leaf) stood at the frame's outer edge 3 cm off the leaf's own, and the
open door showed a gap at its jamb with the threshold swinging out with it. The boxes start
at 1.2 % of the height now (check a re-run's result: the leaf's x extent must be inside the
frame's). What remains is the models' own low-poly shape — the casing is a flat trim on
the wall faces rather than a lined reveal, and the leaf is nearly as deep as a wall — which
only another model fixes. The studio re-hangs the leaf on a pivot at its jamb (the scale on a
group around the leaf, under the pivot, so turning it does not shear it — gotcha 19 in
[3d-engine.md](3d-engine.md)), turns it by the open
angle, and mirrors the whole model for a right-hinged door. Of an interior door's two
halves only the one that draws the leaf places the model, of an archway's the room that
sorts first — except in a single-room view, where the half that is shown draws it
(`twinShown`). Doors: Quaternius (oak with frame, white panelled, white flush, dark
classic entrance, white glazed metal entrance), Kenney (country leaf, red glazed
entrance), Wesley Thompson's classic white (CC-BY); windows: Quaternius two-leaf and grid,
Justin Randall's wooden four-pane (CC-BY), Google's square (CC-BY). All sold by Domus
Interior at made-up prices.

## Balcony railings

**A balcony's open side is a railing (მოაჯირი)**, an opening of kind `railing`. A balcony's walls
stand whatever state the flat is in ([plan-board.md](plan-board.md#the-partition-walls-a-black-frame-builds-libdesignpartitionsts)),
so where one is open — one side, two, three, or a stretch in the middle of a wall — the person
draws the railing along the wall like a wall (the "კარ-ფანჯარა" tile's fourth kind on both plan
steps and in the studio's build tray; [plan-board.md](plan-board.md#the-2d-board-componentsplanplaneditortsx)),
or puts one along a whole outer wall from the wall's card ("მოაჯირი მთელ კედელზე").

- **Where.** Only along a balcony's outer wall (`RAILING_ROOM_TYPES`, `holdsRailings`,
  `railingFits`): the room is a balcony, the edge is a wall and not a room separator, and no room
  stands behind any of the stretch (it is looked at a little in from each end and in the middle,
  `neighbourAt`). `addOpening` refuses anything else, and the board says so. It runs into the
  corners (`cornerMargin` is 0 for it, 15 cm for anything else — `projectToEdge`, `moveOpening`,
  `updateOpening`, the store's re-projection after every wall edit in `reprojectOpenings`, the 3D
  slab drag), at least `MIN_RAILING_M` long; with no width given it runs the whole wall.
- **What it replaces, and what it keeps out.** Drawn over a window or a plain opening on its
  wall, it takes their place — their wall is gone (`addOpening`, `RAILING_REPLACES`). It is not
  drawn over a door (somebody's way in) nor over another railing (`railingFits`). And **nothing
  goes on a railing** (`railingClash`): a door, window or opening put there is refused
  (`addOpening`; with no spot asked for, the free-spot search passes railings by), one slid or
  widened onto it stays where it was (`moveOpening`, `updateOpening`), and so does a railing slid
  or widened onto a door or a window. The board shows the preview red there and says why
  (`onRefused('onRailing')`: "მოაჯირის ადგილას კარი ან ფანჯარა ვერ იქნება"); a door or window
  dragged onto one in 3D goes back to its place. `deriveOpenings` keeps the railings and puts no
  window on a wall that has one.
- **What it is.** Never a product, a door or a window: `openingProductKind` is null, so it has no
  candidates, no whole-flat pick reaches it and `withOpeningProducts` passes it by; `countDoors` /
  `countWindows` do not count it; `priceOpenings` and `openingEstimate` leave it out of the
  budget; its kind cannot be changed, and nothing becomes one (`updateOpening`). Its `heightM` is
  the railing's own (a metre by default, 0.8–1.5 m on its card); `sillM` is 0.
- **What it takes off the wall: the wall, floor to ceiling.** `openingSpanUp` gives a railing's
  gap the wall's whole height, and every measure asks it: the wall's area in both estimates
  (`edgeWallAreaM2`, a studio's parts), a painted strip or patch (`spanAreaM2`, `patchAreaM2`), a
  wall finish repriced (`repriceWall`), the skirting and the cornice (`trimLengthM` — neither
  runs along a railing). Its card shows the figure.
- **What stays off it.** No socket or switch goes over it at any height (`makeOnWall`) and no
  switch beside it (`standardElectrical` hangs one by each *passage* — `isPassage`: a door or an
  archway); a hung piece of equipment slides off it in 3D (`clearOfOpenings`); it is no way through
  for the walk-through (`buildWalkable`), no doorway for the tight-passage warning (`clearance`)
  and for the layout engine only in the way of furniture taller than it (`coversOpening`).
- **Drawn.** On the board: the gap through the wall and a thin green double line with ticks
  (`EDITOR.railing`, `drawOpening`); its length on the PDF sheet. In 3D: the wall is cut from the
  floor to its top — the top of the wall too, and the corner with it when the next side's railing
  runs into that corner, so two railings meet with no post of wall between them — the slab
  running out under the gap (`WallHole.floor`), and the railing model (`RAILING_MODEL`, one metre
  module written by `scripts/railing-models.ts`) repeated along the gap, each module stretched a
  little to fill it and to the railing's height, in the middle of the wall's thickness
  (`attachRailing`, one instanced run for the whole railing). Its card (`OpeningPanel`'s `RailingCard`, the inspector's own section) is
  its length, its height, what it takes off the wall, lock and delete.

## Tests

`tests/unit/design/technical.test.ts` (with the checks each project is asked),
`autoTechnical.test.ts`, `railings.test.ts` (where a railing may stand, what it replaces, what it
takes off the wall, no switch or socket, the corner in 3D), `electrical.test.ts` (the furniture's fittings, and a room wired by hand
kept whole by both suggesters), `wiringRules.test.ts` (the wiring and the points read each other:
no fitting in a radiator, a fitting slid off a door or a window, the basin's and the washer's
sockets out of the splash zone, a towel rail over the WC, a corner kitchen's leg, one main light,
the kitchen's row of spots), `wallClear.test.ts` (what stands in front of a wall; the towel rail,
the radiators — hung together, never across a door — and the fittings in a furnished room),
`radiators.test.ts`, `equipment.test.ts` (what a point is bought
as, the candidates, the plan's equipment kept to its rooms, whole-flat picks, the budget's
lines), `openings.test.ts`,
`tests/unit/summary/calculatorSheet.test.ts` (the standard fittings and a whole-flat pick on
them, as the calculator and the design both price them),
`budget.test.ts` (points, doors and fittings priced, existing),
`tests/unit/store/designStore.test.ts` (the setup kept when points are added, the one button's points and radiators undone as one step, checks recorded
once), `tests/integration/save-routes.test.ts` (forged door, socket, radiator and equipment
prices are refused), `e2e/design-studio.spec.ts` (going on through the checks). The modal and the card
have no tests of their own.

## Known gaps

- **The ceiling as one (decision 10b), what is left.** A kitchen with both a dining table and an
  island hangs its lamps over the table alone. A living room with a dining table lights the table
  with its pendant and keeps its ceiling light over the sitting area, no lamp over the coffee table
  (240 of 504 living rooms in 792 flats); a studio's living half with no coffee table keeps the
  studio's ceiling light beside its lamp (20 of 240). Moving a table in the studio does not move its
  lamps (they are hung again at the next generation; the studio's "wire it" moves only the spots).
  A four-poster in a small bedroom leaves no lamp anywhere in the room that clears it but one a few
  centimetres across (148 of 2,495 lone lamps under 12 cm in 792 flats, all of them so) — the
  catalogue's tall beds under 2.7–2.8 m ceilings. The catalogue's round lamps are few in places:
  Scandinavian has three large ones (45, 65 and 97 cm, the last 1.53 m long and so hung only over a
  table), Vintage three small ones (31–32 cm).
- **A housed boiler outlives its section in the studio.** A boiler the hall wardrobe's section
  houses (`housed`, `cabinet: null`) keeps no cabinet when the person deletes or shortens the
  wardrobe by hand, or drags the boiler out of it: its cabinet comes back only at the next generation
  (`withHousedBoiler`); the card can add one meanwhile. A boiler the person drags onto a wardrobe's
  stretch is not taken in until the flat is generated again.

- **A door between a room and a drawn balcony is an interior door** (`exterior` false: its wall
  is shared with the balcony room), so it is estimated as one (380 ₾), not as a balcony door; only a
  door on an outside wall is (decision 7). Whether the door onto a drawn balcony is glazed too is
  not settled.

- **A cupboard the room has no clear wall for.** In a hall whose walls are furnished the Vintage
  boiler's 1.4 m cupboard can have no clear stretch: it is then placed where a default boiler's
  cupboard was (`tierBySize`), as before its size was known, and the real cupboard runs past its
  wall's end or through the furniture beside it (26 of 120 Vintage flats in the fixtures: 22 past
  a wall's end, 9 through furniture — every one placed so before; 75 before it was measured at its
  size). Ignoring the furniture to hold it at full size instead put 12 of them through a wardrobe
  that the old spot was clear of. Whether such a cupboard should go to the balcony or the bathroom
  instead is the owner's ([generation-audit.md](generation-audit.md), T7). Two radiators moved to the same
  clear wall hang side by side, 5 cm apart: how far apart they should be is not a rule yet.
- **An L-shaped hallway's arm can be unlit**: the hall's lights are a row along the longer side of
  its outline (`hallLightSpots`), each in the middle of the hall's width there, so an arm that no
  light of the row falls in has none. It needs the row laid along the hall's own centre line.
- **A general socket can be behind a low piece** other than a kitchen run or a wardrobe (a bed's
  headboard, a sofa's back): which pieces hide a socket is for the per-room rules.
- **How far a plate keeps from a corner or a frame is not a rule.** A fitting that slides to the
  nearest clear spot stops with its plate's edge a centimetre from the room's corner (137 of 3,543
  switches in 360 generated flats, 39 more within 3 cm; none runs past the wall's end, which 168
  did), and a double plate slid off a door or a window stops with its edge at the opening's edge —
  the 8 cm from an opening are measured to the plate's middle (26 by a door, 12 by a window). A
  room whose door fills its wall has no switch (one 0.77 m² bathroom with a 30 cm door in a 36 cm
  wall — the switch used to be put in the doorway). Each needs a clearance nobody has set.
- **A hanging lamp taken away leaves its outlet bare until the fittings are next gone through.**
  The outlet is a ceiling light again at once — listed, wired, an estimate in the budget — and a
  lamp picked in its panel is put on it, but the catalogue's lamp is given to it by
  `ensureFixtureProducts`, which the studio runs when the catalogue loads or the number of
  fittings without a product changes (`components/studio/useStudioUpkeep.ts`), not when a lamp
  is deleted or moved. Counting there only the fittings that are not a lamp's outlet
  (`isLampOutlet`) would give it at once. The outlet's own panel (`FixturePanel`) shows it as a
  ceiling light with the estimate's price, though the budget charges no lamp for it.

- A check stays looked at whatever happens afterwards: a room drawn on step 2 after the checks
  were gone through is not asked about again (its radiators, say) — the card still shows where
  each check stands and opens it.
- Estimates for pipes, gas and the heating pipe (`lib/design/technical/technicalRates.ts`) are market
  averages, not products — they are the fitters' work. Doors, windows, sockets, switches,
  lamps, radiators and the equipment (panel, boiler, air conditioner, hood or fan, drain) are
  products, and fall back to the estimates only where the catalogue has none of their kind.
  The equipment's labour is still the estimate's (`ac_install`, `extractor_install`, …), not a
  price from the shop that sells it. A radiator's *sections* are counted from the room's heat demand, which is a
  rule of thumb (~100 W/m²) and not a heat-loss calculation: no window area, no glazing, no
  storey, no outside design temperature. A heating engineer's numbers would want all of them.
- The four radiator designs are ours, written in code (`scripts/radiator-models.ts`), not a
  manufacturer's range: the watts per section are plausible, the prices made up. Kitchens are
  measured by the façade at the kitchen maker's price for the material (three seeded, placeholder
  prices) or, with none, at `KITCHEN_RATES` — Tbilisi averages, not a joiner's quote — and only
  the run and the island are measured: a fitted wardrobe is still an off-the-shelf product.
- The equipment's models are strangers' stock, not the partners' range, and some carry a
  maker's logo; their CC BY / CC BY-SA credits are in the manifest and not shown in the app —
  see [../3d-assets.md](../3d-assets.md#known-gaps). A kitchen's extractor placed before hoods
  were hung over the run stays where it was (slid off a window in 3D); moving the point on the
  board puts it over the hob.
- A window with no product falls back to nothing — see [../3d-assets.md](../3d-assets.md#known-gaps).
- Railings: the Claude reader puts a railing on a balcony's open sides when the drawing shows
  them ([plan-reading.md](plan-reading.md)); the CV parser never does, so a balcony read that
  way is drawn open by hand; a room retyped from a balcony
  keeps its railings (the wall stays open); the railing model is one design, ours, in painted
  steel.
