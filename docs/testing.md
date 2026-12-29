# Testing

What is tested, where the tests live, what CI runs, and which command to run after touching
which part. Read this before declaring a change done, and when adding tests.

Related: [architecture.md](architecture.md) (why logic lives in `lib/`) ·
[operations.md](operations.md) (CI and deploy workflows).

## Commands

| Command | What it runs | Needs a DB? |
|---|---|---|
| `pnpm type-check` | `tsc --noEmit` over the whole project (TypeScript strict) | no |
| `pnpm lint` | `eslint .` (flat config, `eslint.config.mjs`) | no |
| `pnpm test` | Vitest: every `tests/**/*.test.ts` (unit + integration) | no — the integration test mocks `@/lib/db` and the session |
| `pnpm test:coverage` | the same with the coverage gate CI enforces | no |
| `pnpm test:watch` | Vitest in watch mode | no |
| `pnpm test:parser` | `scripts/test-plan-parser.ts` — synthetic floor plans through the CV parser | no |
| `pnpm test:solver` | `scripts/test-plan-solver.ts` — dimension labels and the plan solver, no API key | no |
| `pnpm test:e2e` | Playwright (`e2e/`) against `PLAYWRIGHT_BASE_URL` or a dev server on :3000 | **yes** |
| `pnpm audit:catalog-kinds` | `scripts/audit-catalog-kinds.ts` — the team's list of catalogue products that fail their kind's bounds (`KIND_BOUNDS`) or whose name says another kind, from the fixture catalogue; `--out`, `--catalog` ([catalog.md](catalog.md#what-generation-refuses)) | no |
| `pnpm audit:generation` | `scripts/audit-generation.ts` — whole flats generated from real plans with the real catalogue (the fixtures), each checked as a whole; `--examples`, `--flat`, `--write-baseline`, `--alter` (the altered plans made again) ([generation-audit.md](design-studio/generation-audit.md#how-it-is-being-fixed)) | no |

Minimum before calling any change finished: `pnpm type-check`, `pnpm lint`, and `pnpm test`
(or the relevant test files). Add `pnpm test:parser` after touching `lib/design/reading/planParser.ts`
and `pnpm test:solver` after touching `lib/design/reading/planSolver.ts`, `planGrid.ts`, `planInk.ts`, `planAreas.ts`,
`measure.ts` or `aiPlan.ts`.

**After touching anything generation runs** (`generateScene.ts`, the layout engine, the matcher,
the bathroom, hall, bedroom and kitchen-corner passes, the joinery, the wiring, the room programs):
`pnpm audit:generation`. `tests/unit/design/generationInvariants.test.ts` generates the first draw
of every fixture plan in every style (132 flats, about two seconds) and compares what the
whole-flat check finds with `tests/fixtures/generation/baseline.json`: a count that rose fails it —
fix the regression; a count that fell fails it too, until it is recorded with
`pnpm audit:generation --write-baseline` in the same commit (the command refuses to record a
baseline that is worse without `--allow-worse`).

## What CI runs (`.github/workflows/ci.yml`)

On every push to `main` and every pull request — and, through `on: workflow_call`, from the
legacy manual VPS deploy (`deploy.yml`) — one job: install (`--frozen-lockfile`) →
`pnpm audit --prod --audit-level critical` (a critical advisory in a production dependency fails it) →
`pnpm type-check` → `pnpm lint` → `pnpm test -- --coverage` (coverage gate) → `pnpm test:parser`
→ `pnpm test:solver` → `pnpm build`. pnpm 9 drops the `--` and runs `vitest run --coverage`, so
the gate is enforced there exactly as by `pnpm test:coverage` (a threshold forced above the
current figure fails the run). The job sets placeholder environment variables (a `DATABASE_URL`
nothing connects to) so `lib/env.ts` validates without a database. Vercel builds the deployment
itself ([operations.md](operations.md#deploying)); CI does not deploy. **e2e is not run in CI**
(it needs the database): run it locally against a local Postgres, or against the Vercel
deployment with `PLAYWRIGHT_BASE_URL=https://renovatege.vercel.app` (it makes an account and a
project there). Check a workflow change with
`actionlint` before pushing it — it catches what GitHub would only report when the event fires.

## Vitest (`vitest.config.mts`)

- Environment `node`; includes `tests/**/*.test.ts`; `@` resolves to the repo root.
- Test env: `NODE_ENV=test`, `LOG_FILE=false`, `LOG_STDOUT=false`, a test `AUTH_SECRET`.
- **Time limit**: 60 s a test (`testTimeout`), because the tests that lay out whole flats take over
  Vitest's default five seconds with coverage on, on CI's machines. Run `pnpm test:coverage`, not
  only `pnpm test`, to see what CI sees.
- **Coverage gate** (v8; lines/functions/statements 80 %, branches 65 %) over the modules that
  produce money figures or guard the API: `lib/calculator/**`, `lib/design/budget/pricing.ts`,
  `lib/design/products/matcher.ts` and `matching/**`, `lib/finance/money.ts`, `lib/finance/orderFlow.ts`, `lib/payments/flitt.ts`, `lib/payments/service.ts`,
  `lib/account/contact.ts`,
  `lib/storage/uploadKeys.ts`, `lib/api/**`, `lib/auth/**`,
  `app/api/projects/route.ts`, `app/api/design/projects/route.ts` (excluding
  `lib/calculator/constants.ts`, `lib/api/designCatalog.ts`, `lib/api/rateBook.ts`,
  `lib/auth/tokens.ts`). Adding code to those modules means adding tests with it.

## Where the tests are

| Folder | Covers | Topic doc |
|---|---|---|
| `tests/unit/calculator/` | the engine and rate book (`materials`, `rates`), selection keys and quantities, per-room finishes, the layout editor, plan sync (and the windows taken off the walls read off the board), what the board counts (its doors and windows — the sample plan's three and eight) | [calculator.md](calculator.md) |
| `tests/unit/summary/` | `calculatorSheet` (a calculation and a design of the same flat come to the same lines, the shops given back from the catalogue; whole-flat picks on the board; the contingency), the quantity dropdown | [budget.md](budget.md) |
| `tests/unit/design/` | walls, room separators and partial walls, partition walls (built walls, the calculator's board), drawing, plan drawing, studio rooms, room names, openings (and a door in a slanted wall, cut in both rooms on it), balcony railings (and a balcony's standing walls, a window onto it through a thick outer wall cut in both rooms), technical (and its checks), auto technical, electrical (and a room wired by hand kept whole), the ceiling laid out as one (`ceilingLights`: a pendant over what it lights, one large or two or three small down a long table, spots moved off the lamps and never dropped, a ring round the lamp where it hangs), radiators, paint, zones, visible finishes, the style's finish products (each kind of room in its own look, every paint in its migration), trims, pricing, budget, ticks, kitchen, matcher (and a chair the engine tucked under its table, a product flush in any corner), the layout engine (nothing through a wall; a small bathroom's fallbacks — `bathroomFallbacks`: the shower across the end, a compact WC and basin, 70 × 90 last, the mirror near the basin, the must-haves' order, no bidet in a WC's slot), manipulate (and a hung piece turned round to the next wall, furniture over a room separator, every wall alike, chairs tucked under their table, the engine's pieces let stand), clearance, catalogue browser, the finishes browser (tray filters and the finishes catalogue), shelf rooms, the shelf (admin's studio rooms → categories), colours (and colours read off pixels), style quiz, history, daylight, plan PDF export, AI plan reading (against a plan drawn to the pixel, and from a reading alone) and its grid and ink helpers, printed areas (the scale they give, every room fitted to its own, solid blocks, the doorway a reading missed), the game played while a plan is read, from-calculator handoff (and a pick that fits nowhere — `pickFit`: elsewhere in its room, the room's secondary pieces making way, another room of its type, left out and listed, never out of the room or in a piece), custom wall decor (the fit, quantities, budget lines, intents → pieces; over low joinery — `decorOverBuilt`: above a WC's box by default, full height behind it, partly or beside it, clear of the basin, its tap, the mirror and a radiator) and the AI designer's proposal, its validation and its random draws, its check of a furnished flat (what measuring finds, what it may fix, the fixes applied), a bedroom's bed, nightstands and wardrobe laid out together by Nini's ladder (`bedroomLadder`: a single under 11 m², a 1.4 m double, a bed along a wall, a compact or shallow wardrobe, a nightstand given up for it), a living room's lounge by her ladder (`livingRoomLadder`: the TV's size by the sofa's distance, the corner sofa by the room's proportions, a sofa standing free with its back to an open line and the way behind it, a 1.2 m unit beside a door, the unit on a side wall before a TV with no unit, a console behind the sofa), a studio and a living room laid out as one space (`studioComposition`, Nini's 2, 3.3 and 3.4: the line generation may place and the person's kept, the kitchen by the water and off the front door with its run, fridge, table, sofa and a TV on a wall, never a corner sofa in a studio, no clustering — `diningCluster` — a living room's dining zones, a way from the door to each zone, the sofa facing its screen — `sofaFacesScreen` — and a living room scored above with it), a kitchen's fallbacks and a balcony furnished by Nini's decisions 3.5 and 3.6 (`kitchenBalconyFallbacks`: the run on another wall so a table fits, a shorter run with the fridge beside it, a two-seat table, the worktop's 1.5 m, the washing machine on a balcony after the hall, a balcony's compact table, its chairs and planters, the matcher's compact table and café chairs), pieces measured from the real products (nightstands by the bed's head, a piece kept on its wall, the bathroom mirror over the basin, standing basins only, chairs seated round the real table, no print over built decor and no niche over a basin mirror; a chest back on its wall, a bed and a desk with its chair moved off decor, a niche kept off the bath, kitchen tiles behind the run and following it, lamps under a lowered ceiling, tall pieces off windows, pendants hung by their length, the check's moves and decor actions, chairs re-seated round a replaced table, a wall mirror swapped in for a floor mirror hung on the wall; the desk chair under the desk, room to walk past a double bed, one product for both nightstands and the check replacing both, a small kitchen on one wall with the fridge at the run's end and the cabinets over the run alone, a slab backsplash as long as the run, wall cabinets movable over the run but not over the fridge, a TV standing on its unit or hung over it and swapped between the two), laying the flat out (`generateScene`: the store's flat and the server's the same for a seed, the seed recorded and drawing the flat again; the check's fixes and notes), a stream per room (`generationRandom`: a room retyped or resized leaves every other room's draw as it was; the audit's seed of its own for each fixture plan, so rooms sharing an id in two plans do not share a stream), the whole-flat check (`sceneAudit`: what a room ends without, orphans, a TV unit on a separator's line, the shower's tray, a basin in the air, a socket in a radiator, a piece the save route would refuse) and whole flats generated from real plans with the real catalogue held to a baseline and run through the save schema (`generationInvariants`, `tests/fixtures/generation`), every room type the program knows laid out, matched with the style's real products and generated whole on hand-built rooms (an L-shaped living room, windows and doors, a toilet, a balcony, a closet, a storage room) and held to the same check (`everyRoom`), a cabinet's sections (`joinerySections`: none narrower than the save route takes), what a product of a kind can be (`plausibility`: refused or only listed, every style keeping products, the swap list keeping them all), the server's generation job as the style page sees it (a dead job, what the page does with each job — on starting one and on opening the project again), the sample flat (an apartment of about 150 m², every bedroom, the bathroom, the toilet, the office and the living room off the hallway, doors cut in both rooms, every room reachable from the entrance, each balcony railed on three sides), the fitted pieces (`housing`, `fittedStore`: furniture and its column, vanity or box moved either way, joinery resized and kept off doors, furniture and other joinery, decor moved by hand; `kitchenCorner`: the L's leg; `wallClear`: a towel rail off the vanity, a radiator off the bed, an air conditioner off a wall of wardrobe, a socket off joinery; `boilerCabinet`: the balcony's insulated cupboard, a boiler housed in the hall wardrobe's section with no cabinet of its own and given one back) | [design-studio/](design-studio/overview.md) |
| `tests/unit/design3d/` | wall geometry, whose wall a hit is, cornices, the environment, footprints read from a model, glass made plain (`glass`), instanced runs and what their disposal frees (`instancing`), finishes let go when no shell wears them and painted tiles merged per finish (`materials`), the night's lights one per room — a switch keeps their count — and the hanging-lamp key the fittings are memoised on (`nightLights`) | [design-studio/3d-engine.md](design-studio/3d-engine.md) |
| `tests/unit/flow/` | resume, sync lines and pruning, opening a project, save helpers, legacy migration | [project-flow.md](project-flow.md) |
| `tests/unit/projects/` | row helpers (`projectKind`, progress, `picksFromScene`), checkout parts (and which lines are furniture) | [project-flow.md](project-flow.md), [marketplace.md](marketplace.md) |
| `tests/unit/store/` | `calculatorStore`, `designStore` | [calculator.md](calculator.md), [design-studio/studio.md](design-studio/studio.md) |
| `tests/unit/finance/money.test.ts` | fees (and the area a half's fee is charged on), commissions, grouping by store, delivery, order lines from the budget; the bank's commission on a card payment (`withBankFee`) and tetri | [marketplace.md](marketplace.md), [payments.md](payments.md) |
| `tests/unit/account/contact.test.ts` | an order's contact: the account's name and e-mail win, a phone or address typed for the order over the profile's, what is missing is asked, what is kept; addresses | [marketplace.md](marketplace.md), [auth-and-roles.md](auth-and-roles.md) |
| `tests/unit/finance/settings.test.ts` | the platform settings: a save writes only what it was given, a failed read never becomes a save |
| `tests/unit/finance/orderFlow.test.ts`, `materials.test.ts` | order stages, what a partner may do with its order, an edit's facts, what the customer sees changed; the construction materials to their supplier | [marketplace.md](marketplace.md) |
| `tests/unit/api/` | route helpers (envelope, `parseId`, `requireAdmin`, `handle`, rate limiting — the shared sliding window and its fail-open, over an in-memory counter store (`tests/helpers/counterStore.ts`) — `safeCallbackUrl`, repricing), who sees, changes and deletes a product (`productAccess`), the session's claims at sign-in and on every later read — role changes, deactivation, the cache, the password form (`accountClaims`, through the callbacks `auth.ts` registers), account rules, role landing and who may delete (`accounts`), a partner's public face (`publicPartners`), which stored files may be deleted (`uploadKeys`), login lockout (the same counter store), upload byte sniffing, a texture's colours read with sharp (`textureColors`), an uploaded GLB optimized — Draco on the server and meshopt in the browser, a browser-optimized file given Draco and its WebP kept, texture coordinates far outside 0–1 kept within a texel (Draco's bits follow their range), WebP at each map's size, the triangle cap, what is kept as it came (`glbOptimize`), stored models re-optimized in place (`optimizeStored`), finish textures as WebP — a normal map told by its name and kept at a higher quality, the 2048 px cap, what an upload keeps (`textureOptimize`), photos as WebP with their transparency within 1600 px (`imageOptimize`), glass stored plain by the upload recipe (`glbOptimize`) | [auth-and-roles.md](auth-and-roles.md), [operations.md](operations.md), [3d-assets.md](3d-assets.md#uploads-are-optimized) |
| `tests/unit/i18n-scripts.test.ts` | no Cyrillic inside Georgian words in `ka.ts` | [architecture.md](architecture.md#i18n) |
| `tests/integration/auth-routes.test.ts` | partner registration (shop and account together or neither, a name or address taken at the same moment) and the password reset (a link spent once) |
| `tests/integration/bad-json.test.ts` | a body that is not JSON answers 400; no route reads one with a bare `req.json()` |
| `tests/integration/parse-plan-route.test.ts` | the plan reader's route, Claude and the clock mocked: every call's deadline, a read out of time, the second look skipped, who read the plan |
| `tests/integration/project-delete.test.ts` | deleting a project: refused while an order or a booking of it is open, its files only after its row, admin |
| `tests/integration/save-routes.test.ts` | both save routes and project create/rename, with the DB and session mocked: ownership, forged prices, deleted products, revision conflicts, own unconfirmed saves, racing writes, column ownership, per-room quantities, the calculation's sheet in the answer, finishes bought in whole litres, rate limiting | [project-flow.md](project-flow.md) |
| `tests/integration/design-job.test.ts` | the AI designer's generation job (`lib/api/designJob`) with its rows in memory and Claude mocked: the design written not yet laid out and the check's write laid out, each over its own revision; the engine's flat when the designer fails, the flat as laid out when the check fails or never starts, nothing written over a design changed under it, one job at a time within the cap, a dead job settled when read, the plan's locks on a Free account, the check's route refusing an unsigned request | [design-studio/decor.md](design-studio/decor.md#the-ai-designer) |
| `tests/integration/product-routes.test.ts` | `/api/products/[id]` with the DB and session mocked: who may read a hidden product, who may change and who may delete one, a finish's and a moulding's `specs` saved and a bad one refused | [catalog.md](catalog.md) |
| `tests/integration/catalog-delete-routes.test.ts` | `DELETE /api/categories/[id]`, `DELETE /api/stores/[id]` and `POST /api/products/bulk` with the DB and session mocked: deleting is admin's (a store's own products in bulk), the catalogue agent is refused before anything is read, a category with products is kept | [catalog.md](catalog.md) |
| `tests/unit/admin/` | icons: lucide names (every icon found again from its stored name), the studio's own furniture icons, the suggested icons and their three-language search, the drawings sent to the studio; the lists remembered where they were left (session storage, a refusing storage, links that carry their own query), the section crumbs; what a filter button says (tree option names, ranges, periods); a page read by id back in its sorted order (`inIdOrder`) | [categories.md](categories.md), [partners-and-admin.md](partners-and-admin.md) |
| `tests/unit/catalog/` | the category tree (order, paths, subtrees, counts, where a category may go, the code's slugs up the chain, filing by kind) and the starting tree with its migration (`0001_starting_catalogue.sql`) kept in step | [categories.md](categories.md) |
| `tests/unit/db/` | every migration Postgres — no backticks, `FROM DUAL`, `INSERT IGNORE`, `ON DUPLICATE KEY`, `@variables`, `AS CHAR` (the checker shown catching each) — and every file in the journal, in order | [data-model.md](data-model.md#migrations-on-postgres) |
| `tests/unit/uploads/` | direct uploads: a grant's key and limits; a claim once, by its maker, for its route, in time, at the size that arrived, nothing left staged | [uploads.md](uploads.md) |
| `tests/integration/upload-routes.test.ts` | `POST /api/uploads` per kind (who may ask, the plan's rate limit, bad requests), a finishing route's answers (expired claim, a script called a PNG, a URL instead of an id), gzipped bodies and answers | [uploads.md](uploads.md), [operations.md](operations.md#request-and-response-size) |
| `tests/integration/category-tree-routes.test.ts` | the tree's and the studio rooms' routes with the DB and session mocked: last among siblings, three levels, no loops, unique slugs, children kept, exact reorders, the calculator's tabs, rooms' guards | [categories.md](categories.md) |
| `tests/integration/order-routes.test.ts` | `/api/orders/[id]`, `…/confirm`, `…/comments` with the session and the order mocked: the store sees its order only once confirmed, partners never touch lines or delivery and move only along their steps, confirm is staff-only and once, the staff note stays with the platform | [marketplace.md](marketplace.md) |
| `tests/unit/payments/flitt.test.ts` | Flitt's protocol: the documented signing strings, verification (tampered, other key, none), reading an answer, the facts in GEL, the outcome against its payment (order, merchant, amount, currency) | [payments.md](payments.md) |
| `tests/integration/payment-routes.test.ts` | `/api/payments/flitt`, `…/[orderId]`, `…/callback` with the session, the database and the service mocked: a forged callback changes nothing, a signed one settles (JSON, form, wrapped); a payment starts only for its owner at the server's figures, not when paid, free or already a credit; Flitt down is a 502 | [payments.md](payments.md) |
| `tests/unit/legal/legalSections.test.ts` | the terms, privacy and refund pages have every section in three languages, with the company's details filled in | [payments.md](payments.md#what-a-card-taking-site-must-show) |
| `e2e/public.spec.ts` | landing, health, catalogue filters via URL, workers directory redirect, 404, security headers, auth pages, callback URL safety | — |
| `e2e/design-studio.spec.ts` | registers an account, makes a project from the design hub, then the sample flat (`lib/design/samplePlan`) through upload → mode → board → technical (going on through its checks) → style → the warning and the design's fee (the test card) → a furnished studio with a price → summary, and the project reopening where it was left (the brigade step is not visited; the account and project stay in the database) | [design-studio/overview.md](design-studio/overview.md) |

## Writing tests

- Put logic in `lib/` as pure functions and test it there; components are not unit-tested.
- **Generation tests**: give a room real products, not a few typed at the slot's own size —
  `fixtureProducts(kind, style)` and `fixtureProductsFor(roomType, style)` in
  `tests/helpers/generationFixtures.ts` take them from the fixture catalogue as the matcher would.
  Check a scene the test lays out or generates as a whole with `sceneDefects` (`tests/helpers/sceneChecks.ts`:
  the whole-flat check, `lib/design/sceneAudit`, without what a room ends without, the rule
  warnings and the hand-built plan's missing fields): nothing in another piece or a wall, in a
  door's way or a shower's tray, no joinery in one, nothing arranged off a piece that is not there.
  A piece the test needs is expected (`expect(x).toBeDefined()`), never stepped over with
  `if (!x) return`, and a loop over draws counts the draws its branch ran in. A test of a defect
  left in `lib/` (outside the change at hand) is an `it.skip` naming the defect and where it is.
- **The fixture plans** (`tests/fixtures/generation/plans.json`) are the team's test projects as
  drawn, then three altered so the partitions the app adds are built on whole flats
  (`ALTERED_PLANS`: `#393+front` and `#394+front` given the front door their drawing lacks, into a
  studio and a living room of 35 m²; `#373+ensuite`, its bathroom's door moved to a bedroom of
  14.75 m²). `--import` writes them again after the plans it imports; `--alter` after a change to
  `ALTERED_PLANS`.
- Name tests by the behaviour they pin (the existing suites read as sentences); when a bug is
  fixed, pin it with a test next to the related ones.
- Three.js code in `lib/design3d/` can be tested in the `node` environment as long as it does
  not need a WebGL context (see `tests/unit/design3d/`).
- Database-touching modules (`lib/finance/orders.ts`, `report.ts`, `settings.ts`) are exercised
  through routes and e2e, not unit tests.

## Known gaps

- e2e is not run in CI (it needs a database and a running app), and the studio spec stops at the summary: the
  brigade step (8) has no browser test. The studio spec pays the design's fee on its way to the
  studio (the warning, then Flitt's sandbox form and the bank emulator's 3-D Secure — the reason
  `baseURL` is `renovate.localhost`, [payments.md](payments.md#local-development-and-testing));
  nothing in e2e walks the calculator's payment, an own item's, the
  checkout, its thank-you or the profile's details (they were walked through headless by hand).
- Components have no unit tests; the 2D board and the 3D viewer are exercised only by e2e and
  by hand.
