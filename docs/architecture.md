# Architecture and conventions

How the codebase is laid out, how the parts talk to each other, and the rules every change
follows. Read this when you need to find where something lives, when a change crosses several
features, or before adding a route, a store, a table or a user-facing string.

Related: [data-model.md](data-model.md) (tables) · [auth-and-roles.md](auth-and-roles.md) ·
[project-flow.md](project-flow.md) (projects, stores, saving) · [testing.md](testing.md) ·
[operations.md](operations.md).

## Layers

| Layer | Where | Rule |
|---|---|---|
| Routes and pages | `app/` (App Router) | Server components by default; `'use client'` only where state or the browser is needed. Pages compose components and call `lib/` — no business rules here. |
| API routes | `app/api/**/route.ts` | Wrapped in `handle()` from `lib/api/route.ts`; see "API conventions" below. |
| Components | `components/<area>/` | Render only. Anything worth testing moves to `lib/`. |
| Domain logic | `lib/<area>/` | Pure, isomorphic TypeScript: no React, no `window` (the few browser-only files say so, e.g. `lib/design/reading/planImage.ts`, `lib/design/reading/planPdf.ts`). This is what the unit tests cover. |
| 3D | `lib/design3d/` + `components/design/Viewer3D.tsx` (its parts in `viewer/`) | Three.js scene building is plain three.js in `lib/design3d/`; the React/R3F viewer is client-only and dynamically imported with `ssr: false`. |
| Client state | `store/` (zustand + `persist`) | One set of stores per project — see [project-flow.md §8](project-flow.md#8-one-set-of-stores-per-project-storeprojectscopets). |
| Data hooks | `hooks/` | Fetch-once hooks (`useDesignCatalog`, `useRateBook`, `usePickStores`, `useProducts`/`useCategories`) plus `useAutosave`, `useCalculatorPlan` and `useLatest`. |
| Database | `lib/db/` (Drizzle, PostgreSQL on Supabase) | Schema in `lib/db/schema.ts`, migrations in `lib/db/migrations/` — see [data-model.md](data-model.md). |
| Scripts | `scripts/` (run with `tsx`) | Seeds, migrations, the 3D asset pipelines, plan-reader test harnesses. |
| Tests | `tests/unit`, `tests/integration` (Vitest), `e2e/` (Playwright) | See [testing.md](testing.md). |

## The two products and how the features connect

```
                 ┌──────────── projects (one row, two halves) ─────────────┐
                 │  docs/project-flow.md: hubs, ProjectGate, autosave, revs │
                 └───────┬──────────────────────────────────┬──────────────┘
          calculator half│                                  │design half
  /calculator/<id>/…     ▼                                  ▼   /design/<id>/…
  lib/calculator (engine, rate book)          lib/design (plan, walls, layout, matcher,
  store/calculatorStore + calculator board      pricing) · lib/design3d · store/designStore
          │  "see it in 3D": handOffToDesign ──────────────▶│
          ▼                                                  ▼
  lib/summary/calculatorSheet ──priceScene──▶ BudgetLine[] ◀── lib/design/budget (priceScene)
                                  components/budget/BudgetSheet   (docs/budget.md)
                                         │ orderedLines
                                         ▼
                    lib/finance (checkout, orders, bookings) → partners (docs/marketplace.md)
  fees and own items paid by card: lib/payments → Flitt (docs/payments.md)
  catalogue (products, stores, categories — docs/catalog.md) feeds both: the calculator's
  catalogue step and the studio's matcher (GET /api/design/catalog); 3D files come from
  the asset pipelines (docs/3d-assets.md).
```

- The **calculator engine** (`lib/calculator/materials.ts`) is reused unchanged by the studio
  for materials and labour in a renovation (`mode: 'full'`), and **the studio's pricing is the
  calculator's**: a calculation is its board dressed in its picks, priced by `priceScene`
  (`calculationCost`), so both products count the same flat the same way
  ([calculator.md](calculator.md)).
- The **2D board** (`components/plan/`, `lib/design/plan/walls.ts`) is used by both products: the
  calculator's plan step (with its own store, `useCalculatorPlanStore`) and the design's plan,
  technical and studio steps.
- **Every priced thing ends up as a `BudgetLine`**, and orders are made from those lines —
  never re-derived from the scene or the picks.
- **The server reprices everything** a client sends (both save routes, the checkout).

## Directory map

```
app/
  layout.tsx, not-found.tsx         root layout: locale → LocaleProvider, fonts, session
  (auth)/                           login, register, register/store, register/worker,
                                    forgot-password, reset-password
  (main)/                           the public site (layout with Header/Footer)
    page.tsx                        landing (components/landing/*)
    calculator/page.tsx             calculator hub (ProjectHub)
    calculator/[id]/                one project: layout.tsx (owner check → ProjectGate + autosave),
                                    page.tsx (resume), start/ plan/ materials/ catalog/ furniture/ summary/
    design/page.tsx                 design hub
    design/[id]/                    one project: layout.tsx, page.tsx (resume, carries a calculation in),
                                    start/ plan/ technical/ style/ studio/ summary/ workers/
                                    (studio/ is steps 5 and 6 — ?tool=finishes)
    catalog/, catalog/[slug]        public catalogue and product page
    teams/, teams/[slug]            brigades (public)
    workers/, workers/[id]          switched off (lib/features.ts) — the proxy redirects to /teams
    profile/, profile/projects/[id] the person's projects, renders, own models
    about/ contact/ privacy/ terms/
  admin/                            staff area, one folder per section (dashboard, orders, projects,
                                    products, categories, stores, workers, teams, rates, revenue,
                                    users, settings) — see docs/partners-and-admin.md
  partner/                          partner portal: orders, products (stores), profile (workers,
                                    brigades), projects (a brigade's booked projects, read-only)
  api/                              route handlers (list below)
components/
  ui/          button button-3d card dialog input label select textarea badge image (next/image, never optimized — see below)
               money-row stat-card scroll-row node-icon
  layout/      Header Footer AdminSidebar LanguageSwitcher UserMenu NotFoundContent
  landing/     Hero ProductWall StatsBand StylesRow DesignerSection FinalCta
  motion/      CountUp Marquee RotatingBadge
  flow/        StepStrip StepHeader StepNav SideList EmptyStep StageBrief FlowGuard FlowWorkspace
               HingeDialog (the warning before a half's hinge)
  calculator/  StepIndicator HomeStateSelector MaterialsTable SummaryCard
               WorkChoicesPicker AskFurnitureDialog CalculatorAutosave RoomFinishCards PlanGlyphs
               RoomRow
  plan/        PlanEditor (the 2D board) PlanWorkspace PlanToolbar ElementInspector RoomsPanel
               draw.ts palette.ts icons.ts
               editor/ (PlanEditor's parts: pointer and tools, view, keys, hit test, drawBoard)
  design/      DesignSteps PlanUploadCard StylePicker StyleQuiz GenerationOverlay Viewer3D
               WalkControls ItemCard SwapPanel HoverCard FinishPanel StudioControls FloatingPanel
               PhotoDialog ProductPageLink DesignAutosave TechnicalChecks
               viewer/ (what Viewer3D is made of: SceneContent, a hook a concern, drag/ a file a kind)
  studio/      BuildBar Trays FurnitureTray FurnitureDrawer CatalogBrowser RoomItemsPanel
               FixturePanel OpeningPanel ProductPanel CatalogFilters OwnModelDialog StudioTopBar TutorialOverlay NavHelp
               VersionsPanel dragImage.ts · the studio page's own parts: StudioRooms StudioHints
               StudioRightPanel SelectedItemPanel StudioPlacedList StudioFinishes StudioTechnical
               CatalogChip ClearRoomsDialog, and its hooks (useStudio* useTrayDrag useItemTurning
               useDecorEditing useFittingPlacement usePickRows useWorkspaceFullscreen)
  budget/      BudgetSheet lineName.ts
  projects/    ProjectGate SaveProblemBanner ProjectDetail FoldSection ProjectRenders PlanSketch
               PlanDrawing (the plan as the project cards' picture)
               ProjectViewer (read-only 2D / 3D / walk-through)
               ProjectKindTags OpenIn3dButton CalculateCostsButton OrderProjectButton
               DeleteProjectButton · hub/ (ProjectHub HubShell HubTiles HubRenders HubOrders
               HubModels HubDate ProjectCardMenu HubCachePrune)
  checkout/    CheckoutDialog BookingDialog ContactFields FeePaidNote
  orders/      OrderEditor PartnerOrderView OrderCustomerCard OrderTimeline OrderReviewCard ProjectOrdersReview
               ProjectOrders OrderStatusBadge (OrderStageBadge) useOrderActions.ts
  catalog/     ProductCard ProductGrid CatalogSidebar ProductModelDrawer SortSelect StyleFilter
  admin/       ProductForm (also the partner portal's) ModelUploader ImageUploader StoreForm
               CategoryForm WorkerForm TeamForm AccountForm PartnerApproval RatesTable SettingsForm
               RevenueChart FilterBar AdminList BulkSelect ProductRowActions IconPicker
               CategoryIcon CategoryTree CategoryTabs ShelfRoomList ShelfRoomForm
  auth/ partner/ profile/ teams/ workers/ legal/ contact/ providers/
lib/
  calculator/  the estimate engine, rate book, selection keys, per-room finishes, step URLs
  summary/     calculatorSheet.ts, quantity.ts — the calculator's estimate as BudgetLines
  design/      the studio's logic, a folder an area; at its root what all of them share (types, steps,
               styles, the history, what comes from a calculation)
    plan/        walls ⇄ rooms, openings, separators, partitions, studio halves, the board's drawing
    reading/     a plan's picture or PDF: the CV parser, the Claude reader, the solver, slanted walls
    layout/      automatic layout (autoLayout the flow, engine/ its parts), bathrooms, halls, kitchens, moving and fitting pieces, the whole-flat check
    products/    kinds, archetypes, the matcher (its parts in matching/), looks, colours, the catalogue's wire shape and shelf
    designer/    the AI designer and its check, the generated scene, the style guide
    technical/   technical points, sockets and lights, radiators, equipment, ceilings
    finishes/    floors and walls: surfaces, paint, zones, trims, each room's finishes
    budget/      pricing (`priceScene`), ticks, trades, the furniture budget
    rules/       the design rules' numbers and the warnings read off them
    decor/       wall decor and joinery built in code
  design3d/    three.js scene building, materials, model loading, lighting
  flow/        per-project caches, sync lines, save queue, loaders, resume, legacy migration
  projects/    row ↔ client shapes, hub query, owner check, sheets, checkout parts
  finance/     marketplace money, orders, the fee paid at the hinge (payments), the order flow's
               rules (orderFlow), notifications, revenue report, settings
  account/     a person's contact: the rule an order's contact is built by (contact.ts, pure)
               and its reads and writes (server.ts)
  teams/       brigade queries
  ai/          how the app asks Claude: the client, one streamed call, its answer and its cost
  api/         route helpers (handle, guards), rate limiting, repricing, who sees a product
               (productAccess), what the public sees of a partner (publicPartners), design
               catalogue, rate book
  auth/        roles, account rules, passwords, lockout, tokens, safe callback URLs, social
               providers, account claims (re-read on every session read)
  admin/       admin page guard, URL list state, account links, sidebar counts, icon names,
               the category and studio-room pages' loaders
  catalog/     the category tree (tree.ts, pure), its reads, the studio rooms' links, icon
               drawings for payloads, the starting tree — see docs/categories.md
  partner/     partner portal context, partner analytics, a brigade's booked projects
  db/          schema.ts, index.ts (pool + drizzle), ssl.ts + supabaseCa.ts, order.ts (asc/desc, NULL first), migrations/ (Postgres)
  i18n/        ka.ts (source of the Dictionary type) en.ts ru.ts, client.tsx, server.ts, labels.ts
  storage/     supabase | local drivers (a public area and a private staging one); removing files
               nothing uses (cleanup, uploadKeys); orphan plans (plans.ts)
  uploads/     direct uploads (kinds, claim, direct, browserImage — docs/uploads.md), byte sniffing
               (images, GLB), a texture's colours, GLB optimization (browser + server)
  validations/ zod schemas per payload
  env.ts log.ts email.ts features.ts utils.ts
store/         calculatorStore.ts designStore.ts (put together from the slices in design/)
              projectScope.ts, and what reads and writes them for a
              whole project: openProject, projectSync, saveProject, saveDesign (lib/ imports no store, a lint rule)
hooks/         useAutosave useCalculatorPlan useDesignCatalog usePickStores
               useProjectPayments useAccountContact useProducts (+ useCategories) useRateBook
scripts/       seeds, migrate, 3D/texture pipelines, plan tools (see docs/operations.md, docs/3d-assets.md)
types/         obj2gltf.d.ts (the script's typings); the API envelope is `ApiBody` in lib/api/route.ts
tests/         unit/<area>/*.test.ts, integration/save-routes.test.ts
e2e/           public.spec.ts, design-studio.spec.ts
public/        models/ (partner GLBs + manifest.json, stock/, fixtures/, radiators/), textures/,
               uploads/, samples/plan-2br.png, vendor/pdf.worker.min.mjs
docs/          these documents
proxy.ts auth.ts auth.config.ts next.config.mjs tailwind.config.ts vitest.config.mts
playwright.config.ts drizzle.config.ts vercel.json
instrumentation.ts instrumentation-client.ts sentry.server.config.ts   (Sentry — operations.md)
```

### API routes (`app/api/`)

| Area | Routes |
|---|---|
| Projects | `projects` (GET list, POST the calculation's save) · `projects/create` · `projects/[id]` (GET, PATCH rename, DELETE) · `projects/[id]/versions` (the design's kept versions, fetched by the studio) |
| Design | `design/projects` (the design's save) · `design/catalog` · `design/upload-plan` · `design/parse-plan` · `design/renders`, `design/renders/[id]` · `design/models`, `design/models/[id]` (a person's own furniture) |
| Calculator | `calculator/rates`, `calculator/rates/[id]` |
| Catalogue | `products`, `products/[id]`, `products/bulk` · `categories`, `categories/[id]`, `categories/reorder` · `shelf-rooms`, `shelf-rooms/[id]`, `shelf-rooms/reorder` · `stores`, `stores/[id]`, `stores/[id]/approval` |
| People | `workers` (POST, admin), `workers/[id]`, `workers/[id]/approval` · `teams`, `teams/[id]` · `users`, `users/[id]` · `profile` (the person's own details) |
| Marketplace | `payments` (the fee at the hinge) · `checkout` · `bookings` · `orders/[id]`, `orders/[id]/confirm`, `orders/[id]/comments` · `settings` · `admin/settings` · `admin/revenue/export` |
| Auth | `auth/[...nextauth]` · `auth/register` · `auth/register-partner` · `auth/forgot` · `auth/reset` · `auth/verify` |
| Uploads | `uploads` (a place to send a file — [uploads.md](uploads.md)) · `uploads/staging` (the local driver's stand-in for a signed URL) · `upload` (publishes an image) · `upload/model` (publishes a GLB) |
| Ops | `health` · `cron/cleanup` (Vercel Cron, daily — [operations.md](operations.md#the-pieces)) |

## State management

- **Per-project stores** (`store/projectScope.ts`): the calculator (`renovate-calculator:<id>`),
  the calculator's drawing board (`renovate-calculator-plan:<id>`) and the studio
  (`renovate-design:<id>`), each a zustand store persisted to its own localStorage key and
  reached through the open project. How they are opened, cached, synced and saved is
  [project-flow.md](project-flow.md) §7–§10.
- `store/designStore.ts` is a factory over its storage key; the same factory makes the
  calculator's board. It owns the plan, the scene (furniture, finishes, fittings), history
  and versions, and the carry state. The file itself is the assembly — `commit` and the undo
  grouping, the persist options, `keepCeiling`, the two boards and their hooks; what it holds is
  `store/design/state.ts`, what it does `store/design/actions.ts` (an interface per slice), and
  each slice of actions is a file beside them, listed in
  [design-studio/overview.md](design-studio/overview.md#where-the-state-lives). Import from
  `@/store/designStore`, never from `store/design/`. `store/calculatorStore.ts` owns rooms, home state, picks,
  edits and progress.
- Catalogue-wide data is fetched once per page load and cached at module scope
  (`hooks/useDesignCatalog.ts`, `hooks/useRateBook.ts`).

## i18n

- Three locales: `ka` (primary, default), `en`, `ru` (`lib/i18n/index.ts`). The locale is a
  cookie (`LOCALE_COOKIE`); `getLocale()` / `getT()` in `lib/i18n/server.ts` are async (Next 16
  request APIs).
- **The site offers `ka` and `en` only for now** (`OFFERED_LOCALES`): the language switcher
  (`components/layout/LanguageSwitcher.tsx` — header, sign-in pages, admin and partner sidebars)
  lists those, and `getLocale()` treats a cookie naming any other (`ru` from before) as the
  default. Russian is kept up to date all the same — `ru.ts` still has to match `Dictionary`,
  and the catalogue keeps its Russian names — so offering it again is adding it back to that list.
- `lib/i18n/ka.ts` defines the `Dictionary` type; `en.ts` and `ru.ts` must match it, so a key
  missing from either is a type error. **Every user-facing string goes through the
  dictionaries** — add the key to all three files.
- Server components call `await getT()`; client components call `useT()` / `useLocale()` from
  `lib/i18n/client.tsx`. The root layout picks one dictionary (`lib/i18n/dictionaries.ts`, server
  only) and hands it to `LocaleProvider`, so a visitor downloads one language.
- Label helpers (`lib/i18n/labels.ts`) turn keys into words: `roomTypeLabel`, `homeStateLabel`,
  `phaseLabel`, `styleLabel`, `orderStatusLabel`, `basketLabels`, `apiErrorMessage`, …
- `tests/unit/i18n-scripts.test.ts` fails if a Cyrillic letter appears inside a Georgian word in
  `ka.ts`.

### Catalogue data in three languages

Products, stores and workers carry `nameKa` plus optional `nameEn` / `nameRu` (and the same
for descriptions and bios); categories have `nameRu` next to the existing `nameEn`. Render
them only through `localizedName(locale, row)` / `localizedText(...)` from `lib/i18n/labels.ts`,
which fall back ru → en → ka so a half-translated row still shows something. Product
snapshots stored in scenes and projects carry the three names too, so a saved design reads
correctly in any language. Archetype labels have `labelEn` / `labelRu`
(`archetypeLabel(kind, locale)`); style names and blurbs are dictionary keys. The admin forms
have a "Translations" section; `scripts/lib/translations.ts` holds the seed translations and
`pnpm db:backfill-translations` fills in rows that only have Georgian (3D products get
"archetype + model name", textures a humanised slug). The i18n rule applies to data as well
as UI copy: nothing user-facing is Georgian-only by construction.

## Dates and pictures

- **Every date is shown in Tbilisi time** (`TIME_ZONE` in `lib/utils.ts`): `formatDateTime()`
  (`08.09.2026, 06:45`, assembled from `Intl` parts so both sides write the same string), or a
  `toLocaleDateString` / `toLocaleString` with `{ timeZone: TIME_ZONE }`. The servers run in UTC:
  dates were four hours off on the server's pages and hydration failed on every date in a client
  component. A day label built from a local `new Date(y, m, d)` (a chart's axis) keeps no zone.
- **Pictures go through `@/components/ui/image`**: `next/image` for its layout (`fill`, `sizes`,
  lazy loading), always `unoptimized` — and `next.config.mjs` sets `images.unoptimized` — so the
  picture is served as stored, never through `/_next/image`, which Vercel bills per image. Every
  picture is already a WebP within 1600 px (uploads on arrival, seed pictures by
  `pnpm photos:webp`). A partner's picture URL may be any URL.
- **Admin lists' date filters** go through `dateRange()` (`lib/admin/list.ts`): `YYYY-MM-DD` as
  the whole day in Tbilisi, anything else no bound (an invalid one crashed the payments page).

## API conventions

All shared route vocabulary is in `lib/api/route.ts`:

- Routes export `runtime = 'nodejs'` and `dynamic = 'force-dynamic'`, wrap the handler in
  `handle(label, message, fn)` and answer with `ok(data)` / `fail(error, status)` — always the
  `{ data, error }` envelope (`ApiBody` in `lib/api/route.ts`). Errors the UI translates are
  codes in `API_ERRORS` (`apiErrorMessage` in `lib/i18n/labels.ts` turns them into words).
- `handle` logs every request (route, status, duration) and any exception through `lib/log`
  and answers a generic 500 — never leak internals. It also awaits `ctx.params`, so handlers
  keep the plain `{ params }` shape; `parseId` validates a numeric id.
- `handle` refuses a browser's write from another site first (`crossSiteWrite`, 403): a
  `POST`/`PUT`/`PATCH`/`DELETE` whose `Origin` is not one of the app's hosts (the request's
  `Host`, `X-Forwarded-Host`, `NEXT_PUBLIC_APP_URL`, `AUTH_URL`). No `Origin` — a server, such
  as Flitt's callback — goes through. The session cookie is `SameSite=Lax` and `req.json()`
  reads a `text/plain` body a cross-site form can send; this closes that.
- Repricing (`lib/api/productPrices.ts`) also replaces a snapshot's `imageUrl`, `textureUrl` and
  `model3dUrl` with the catalogue's, so a saved scene opened by staff or a brigade loads only
  our files; and the save schemas bound what a save may carry (room measurements ≥ 0 and
  capped, at most 80 rooms and 600 picks, a product's `specs` ≤ 8 KB, a render's camera two
  points). The revenue CSV's cells go through `csvCell` (a text a spreadsheet would read as a
  formula is shown as text).
- JSON bodies are `safeParse`d with the Zod schema from `lib/validations/` →
  `fail(parsed.error.message, 400)`. The body is read with `readJson` (`lib/api/body.ts`), never a
  bare `req.json()`: one that is not JSON comes back null and is refused as 400, and a gzipped one
  (the two saves can be large) is inflated ([operations.md](operations.md#request-and-response-size)).
  **No route takes a file**: the browser sends it to storage and the route claims the upload by
  its id (`claimUpload`), then validates the bytes (`lib/uploads/sniff.ts`, `glb.ts`) —
  [uploads.md](uploads.md).
- An edit (`PATCH`) takes `patchOf(schema)` (`lib/validations/patch.ts`), never `schema.partial()`:
  Zod 4 fills a missing field's `.default()` in under `.partial()`, so an edit of the name would
  also reset the switches. A record keyed by an enum that need not have every key is
  `z.partialRecord` (`z.record` wants them all).
- Access: `requireSession`, `requireAdmin`, `requireStaff(section)`, `requirePartner`,
  `requireCatalogEditor`, `requireUploader` — which one a route uses is in
  [auth-and-roles.md](auth-and-roles.md#where-access-is-enforced). A project route also checks
  the project is the caller's own.
- Public writes are throttled per IP (`await rateLimited(req, RATE_RULES.…)`, `lib/api/rateLimit.ts`; the counts are in Postgres, shared by every instance).
- Work after the answer (a verification mail, Sentry's flush) goes through `afterResponse` (`lib/api/after.ts`, Next's `after`), never a promise left running — Vercel may freeze the instance the moment it has answered.
- A route that can run long says so: `export const maxDuration = 300` (the plan reader, the model uploads; Vercel's default and Hobby maximum is 300 s).
- Exceptions: `/api/health` answers its own shape; `/api/admin/revenue/export` returns CSV;
  `/api/design/parse-plan` adds `fallback: 'cv'` and a `reason` where Claude did not read the plan; `auth/[...nextauth]` is NextAuth's;
  `/api/payments/flitt/callback` has no session — Flitt's signature is its guard
  ([payments.md](payments.md)).

## Conventions to follow when extending

1. **Every user-facing string goes through `lib/i18n`** — add the key to `ka.ts` *and* `en.ts`
   *and* `ru.ts` (`Dictionary` is derived from `ka.ts`, so a missing key in en/ru is a type error).
2. **Business logic lives in `lib/` as pure functions**; components render only. The 3D geometry
   builders and the layout engine must stay free of React and of `window`.
3. New tables/columns → `lib/db/schema.ts` → `pnpm db:generate` → commit the migration
   ([data-model.md](data-model.md#changing-the-schema)); new payload → `lib/validations/`.
4. Product ↔ material linkage is by **category slug** (`linkedCategorySlug`), not by id.
5. Tailwind theme tokens only ([ui-design-system.md](ui-design-system.md)); headings use
   `font-display`.
6. Money is always rendered with `formatGEL()`; areas with `formatM2L()`.
7. Three.js code must be in `'use client'` components and dynamically imported with
   `ssr: false` — the geometry/layout libs under `lib/` stay isomorphic and testable.
8. Run `pnpm type-check` before considering a change complete.
9. A list of furniture slots or kinds that more than one reader means lives once, under a name
   that says what it is: `lib/design/products/kinds.ts` (a rug and a curtain are `LAID_TO_ANOTHER`, what
   lies flat is `LIES_FLAT`…), and who belongs to whom in `lib/design/layout/relations.ts`. Two lists that
   differ on purpose get two names, each built on the other where it can be; a single comparison
   that reads clearly where it stands ("a TV hangs over its unit") stays a literal.

## Dates in client components

**Date formatting** goes through `formatDateTime` or a `toLocale…` call with
`{ timeZone: TIME_ZONE }` (`lib/utils.ts`; see [Dates and pictures](#dates-and-pictures)):
`toLocaleString` hydrated differently on the server and in the browser and the order editor
was the first to break.

## Next 16 notes (upgraded September 2026)

- Request APIs are async: `getT()` / `getLocale()` in `lib/i18n/server.ts` return promises and
  every server component that uses them is `async`. `params` and `searchParams` arrive as
  promises; the route wrapper `handle()` in `lib/api/route.ts` awaits `ctx.params` so the
  handlers themselves keep the plain `{ params }` shape.
- `proxy.ts` replaced `middleware.ts` (same matcher, same NextAuth guard). The export has to be
  named `proxy` (`export const proxy = auth((request) => …)`); a destructured
  `export const { auth: proxy }` is not detected.
- `pnpm lint` runs `eslint .` with the flat config. The React Compiler rules that
  eslint-config-next 16 adds (`react-hooks/refs`, `set-state-in-effect`, `immutability`,
  `purity`) are errors, and the project has no warnings: keep it so. What they ask for here:
  state that follows a prop or the URL is reset **while rendering**, against the value it was
  last set for (`if (shownPath !== pathname) { setShownPath(pathname); setOpen(false); }`), or
  worked out from what was loaded and for what — not set in an effect; the latest value of a
  prop for a handler that outlives the render comes from `useLatest` (`hooks/useLatest.ts`); a
  ref is named `…Ref` when it is handed to a hook that writes it; three.js objects are changed
  by functions outside the hook (`lib/design3d/live.ts`). `ProjectGate` is the one exception,
  with its reason beside it.
- `revalidateTag(tag, 'max')` — the second argument is required now.
- React Three Fiber 9 configures the renderer asynchronously; anything that waits for the
  first model fetch (tests, screenshots) has to poll rather than assert immediately.
- `pnpm dev` keeps Turbopack's cache on disk (`.next/dev/cache/turbopack`, on by default) and
  never trims it. Over weeks it reached 24 GB (6,500 files; a fresh one after the main pages is
  under 0.4 GB), and every restart then loaded it: the dev server peaked at 16 GB of memory and
  took 109 s over a route that compiles in 0.2 s. When `pnpm dev` grows large or slow, stop it,
  delete `.next/dev/cache/turbopack`, and start it again — never while it runs (see CLAUDE.md).
