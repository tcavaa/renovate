# CLAUDE.md — RenovationRoom (ROOMIT)

Entry point for AI sessions. It gives the overview, the commands and the rules that apply
everywhere, and an index of the topic documents under `docs/` that hold the detail. **Read the
topic documents for the area you are about to change before changing it.**

## What this app is

A Georgian-language home renovation platform (not yet shipped). Two products share one engine,
and both work on **projects** — a named row the person makes on a hub (`/calculator`,
`/design`); every step lives inside one (`/calculator/<id>/…`, `/design/<id>/…`, signed in
only), and a project can have both halves.

1. **Renovation calculator** — home condition → rooms (drawn or uploaded) → materials and labour
   from an editable rate book → each room's floor (one product or two sharing it) and walls (the
   whole room or wall by wall) and products for the flat → furniture → a cost summary that can
   be ordered.
2. **Design Studio** — eight steps: plan upload or blank sheet → the existing flat on a CAD-like
   2D board → technical setup → style test → a furnished **Three.js** model built from **real,
   purchasable partner products** → sockets and lighting → finishes → the budget → the brigade.

The differentiator: every object in the 3D scene is a real SKU with a price and a shop. The
platform earns from subscriptions (Free, Premium, Professional — the plan decides what a person
may do) and a commission on every partner order. UI copy is Georgian first,
with English and Russian. The brand is **ROOMIT** — "Play. Before we ROOMIT." (the name, the
tagline and the verb "Roomit" — putting a piece into a room — stay English in every language);
the motto is გეგმე. გამოთვალე. გააკეთე. (Plan. Calculate. Build.). It was რემონტი.ge /
RenovateGE until 27 Oct 2026 and PLAYCE until 13 Nov 2026 — the look and the palette are in
[docs/ui-design-system.md](docs/ui-design-system.md).

## Production is not public yet

**https://renovatege.vercel.app/** (Vercel + Supabase, deployed from `main`) is production, but
it has not been released to users: no real customers, no real data. Testing there is fine —
make test projects, orders and uploads, and change its database (Supabase) when a task needs it;
nothing real is affected. The owner signs in there themselves (no passwords typed by an agent
on a hosted site). Revisit this section before the launch.

**Local development uses the same database and storage.** The owner's `.env.local` points at
Supabase (`DATABASE_URL` through the pooler, `STORAGE_DRIVER=supabase`) — there is no local
database. So `pnpm dev` on this machine, every script (`db:migrate`, the seeds, `models:seed`)
and every test project made locally change what renovatege.vercel.app shows. Never run
`db:push` or a destructive seed without meaning it for production. Vitest needs no database.

**Production's products are the team's.** They are curated in admin (styles assigned, products
deleted, names and prices changed): no deployment seeds the catalogue (`scripts/vercel-build.mjs`
runs migrations only), and `models:seed`, `textures:stock` and `db:seed` refuse a database that is
not on this machine without `--production` (`scripts/lib/productionGuard.ts`) — they would bring
deleted products back and overwrite the team's edits. Products a release needs come in a migration
that inserts them and skips existing ones (`ON CONFLICT ("slug") DO NOTHING`).

## Stack

Next.js 16 App Router (Turbopack) · React 19 · TypeScript strict · PostgreSQL (Supabase) +
Drizzle ORM (node-postgres) · Supabase Storage (direct uploads) · pnpm 9 · Tailwind 3 +
Radix-based components, lucide-react · Zustand + `persist` (three stores per project) · Zod ·
NextAuth v5 beta (Credentials, optional Google/Facebook; JWT; seven roles) · three /
@react-three/fiber 9 / @react-three/drei 10 · i18n `ka` / `en` / `ru` · Vitest + Playwright ·
Sentry (`@sentry/nextjs`, off without a DSN) · hosting: Vercel (functions in `fra1`) + Supabase
([docs/operations.md](docs/operations.md)). Details: [docs/architecture.md](docs/architecture.md).

## Commands

> **Never run `pnpm build` while `pnpm dev` is running, and never `rm -rf .next`.** They share
> `.next`; building over a live dev server, or deleting the directory under it, leaves it
> serving static files but 404-ing every page, with nothing in the terminal to say why. Stop the
> dev server first; restart it to recover. To build beside a live dev server:
> `NEXT_DIST_DIR=.next-build pnpm build`.

```bash
pnpm dev                # next dev on :3000
pnpm build / pnpm start # production build / serve on :3000
pnpm type-check         # tsc --noEmit — run before declaring work done
pnpm lint               # eslint . (flat config, eslint.config.mjs)
pnpm test               # Vitest: tests/unit + tests/integration (no DB needed)
pnpm test:coverage      # the same with the coverage gate (vitest.config.mts)
pnpm test:watch
pnpm test:parser        # CV floor-plan parser on synthetic plans — after touching planParser
pnpm test:solver        # dimension labels + plan solver, no API key — after touching the Claude reader
pnpm test:e2e           # Playwright against :3000 (needs a database; not in CI)
pnpm plan:diagnose <plan.png>             # stage-by-stage report of the CV path on one plan
pnpm plan:ai <plan.png> [--save r.json] [--overlay o.png]   # the Claude path on one plan; --replay r.json needs no key

pnpm db:generate        # drizzle-kit generate after a schema change → commit the migration
pnpm db:migrate         # apply pending migrations (production deployments run it themselves)
pnpm db:push            # local experiments only (interactive; hangs in a non-interactive shell)
pnpm db:studio
pnpm db:seed            # categories, stores, products, workers, admin (local only; --production to force)
pnpm db:seed:design     # partner stores + design categories (no furniture — see models:seed)
pnpm db:seed:rates      # local tidy-up: writes the default rate book in (never needed in production)
pnpm db:seed:workers    # worker profiles, portfolios, reviews; recomputes their ratings
pnpm db:seed:partners   # portal logins per active store/worker (PARTNER_PASSWORD or printed once);
                        # also creates the platform_settings row
pnpm db:seed:teams      # brigades and their logins (TEAM_PASSWORD or printed once)
pnpm db:backfill-translations  # en/ru names for rows that only have Georgian

pnpm assets:extract     # renders/textures from the partner 3D asset drop
pnpm models:convert [--only=a,b]   # partner OBJ → GLB + manifest
pnpm models:stock [--inspect] [--only=…]   # CC0 stock furniture
pnpm models:fixtures    # sockets, switches, lamps, doors, windows
pnpm models:radiators   # the four radiator designs (one section each)
pnpm models:railings    # the balcony railing (one metre module, not a product)
pnpm models:blinds      # the roller blinds (one per product; migration 0013 seeds them)
pnpm models:equipment [--only=…]   # panels, boilers, ACs, hoods, fan, drain, TV/data sockets, TVs (CC0/CC BY downloads)
pnpm models:kitchens    # a kitchen run per kitchen material (one CC BY kitchen, re-textured)
pnpm models:kitchen-walls   # the made-to-measure wall cabinets per material (made from boxes)
pnpm models:photos      # product photos rendered from those models (Playwright's Chromium)
pnpm models:colors [--force]   # read each model's colours into the manifests
pnpm models:compress [--dry-run]   # WebP textures + Draco geometry where it pays (every models:* runs it last)
pnpm models:seed        # the catalogue made to match the model manifests (local only; --production to force)
pnpm textures:stock     # floor/wall finish textures → surface products (local only; --production to force)
pnpm textures:colors [--force]   # each finish's colours read off its texture (the colour filter)
pnpm textures:webp [--dry-run]   # every JPEG/PNG finish texture in public/textures as WebP (normal maps at 90)
pnpm photos:webp [--dry-run]     # the seed pictures in public/uploads/products and /furniture as WebP (uploads convert on arrival)
pnpm uploads:cleanup [--dry-run]   # plan uploads no project references (the daily cron does it in production)
pnpm uploads:optimize-models [--dry-run]   # the upload recipe over models stored before it
pnpm audit:studio-products [--out r.md]    # read-only: which products the studio can place, generate, lay as finishes
pnpm audit:catalog-kinds [--out r.md]      # read-only, no DB: products whose sizes or name cannot be their kind (the team's list)
pnpm audit:generation [--seeds n] [--examples] [--flat '#412/modern/1'] [--write-baseline]   # whole flats from the fixture plans, each checked as a whole — after touching generation
pnpm pdf:worker         # re-copy pdf.js's worker into public/vendor after upgrading pdfjs-dist
pnpm draco:decoder      # re-copy three's Draco decoder into public/vendor/draco after upgrading three
```

Admin login after seeding: `ADMIN_EMAIL` (default `admin@remonti.ge`) / `ADMIN_PASSWORD` from
`.env.local`; with no password set the seed generates one and prints it once. Local development
needs a Postgres (`DATABASE_URL`, default `postgresql://localhost:5432/renovate_ge`; `pnpm
db:migrate` then the seeds). `node_modules` may be absent in a fresh cloud checkout — `pnpm
install` before running anything.

## Rules that apply everywhere

1. **Every user-facing string goes through `lib/i18n`** — add the key to `ka.ts`, `en.ts` and
   `ru.ts` (`Dictionary` comes from `ka.ts`, so a missing key is a type error). Catalogue data
   is rendered through `localizedName` / `localizedText`.
2. **Business logic lives in `lib/` as pure, isomorphic functions**; components render only.
   Geometry builders and the layout engine stay free of React and `window`; Three.js/R3F code is
   `'use client'` and dynamically imported with `ssr: false`.
3. **The server never trusts a client's prices**: both save routes and the checkout reprice from
   the catalogue. **Orders are made from budget lines** (`orderedLines` / `orderedPickLines`),
   never re-derived from the scene or the picks.
4. **Never build or parse keys and URLs by hand**: selection keys through
   `lib/calculator/quantities.ts`, budget line keys through `lib/design/budget/ticks.ts`, step URLs
   through `lib/calculator/steps.ts` / `lib/design/steps.ts`.
5. **Schema changes** go `lib/db/schema.ts` → `pnpm db:generate` → a committed migration;
   payloads get a Zod schema in `lib/validations/`. Decimals are strings: `Number()` before
   arithmetic, `String()` before insert. **A migration is Postgres and runs while the previous
   deployment still serves** (production deployments migrate before they build): add first, drop
   later. Queries take `asc`/`desc` from `lib/db/order.ts`, `.returning()` for ids, `ilike` for
   searches — [docs/data-model.md](docs/data-model.md#migrations-on-postgres).
6. **API routes** use `handle()` / `ok()` / `fail()` and the guards in `lib/api/route.ts`,
   answer `{ data, error }`, and `safeParse` every JSON body.
7. **Every object in the studio is a GLB** with a manifest entry; only the architecture is built
   from the plan. Keyboard shortcuts match `event.code`, never `event.key`.
8. **The app must work without any API key**: Claude is optional — it reads plans and, as the
   AI designer, proposes the generated flat (products, finishes, wall decor) — and without it the
   CV parser and the engine do the same work; card payments fall back to Flitt's public sandbox
   merchant ([docs/payments.md](docs/payments.md)).
9. Tailwind theme tokens only; money through `formatGEL()`, areas through `formatM2L()` (`lib/i18n/labels.ts`), dates
   through `formatDateTime()` or a `toLocale…` call with `{ timeZone: TIME_ZONE }` (Tbilisi, on
   both sides — `lib/utils.ts`); pictures through `@/components/ui/image`, never optimized
   (`/_next/image` is billed on Vercel). **Files never go through a function**: the browser sends
   them to storage and the route claims the upload ([docs/uploads.md](docs/uploads.md)).
10. **Before calling a change done**: `pnpm type-check`, `pnpm lint`, `pnpm test` (plus
    `test:parser` / `test:solver` when the plan pipeline changed, `audit:generation` when
    generation did), and update the docs (below).

## Documentation index

Read the documents for the area you are changing before you change it. When a task spans
several areas, read each one's document and follow the "Related" links at its top. The
documents are ordinary Markdown links (not auto-loaded) so a session reads only what it needs.

| Document | What it covers | Read it when |
|---|---|---|
| [docs/architecture.md](docs/architecture.md) | layers, directory map, routes, state, i18n, API and coding conventions, Next 16 notes | finding where something lives; any cross-cutting change; adding a route, store or string |
| [docs/data-model.md](docs/data-model.md) | every table and column, Postgres rules (jsonb, decimals, time zones, case, NULL order), migrations on Postgres, Drizzle pitfalls | touching `lib/db/`, a query, a column or a payload |
| [docs/auth-and-roles.md](docs/auth-and-roles.md) | sign-in, the seven roles and what each may do, account management (create, role and link, deactivate, password), a person's own details (name, phone, default address), the per-request account re-check, proxy / page / API guards, lockout, tokens | adding a route or admin page; anything checking `session.user`; `/admin/users`; `/profile?view=account` |
| [docs/project-flow.md](docs/project-flow.md) | projects: hubs, creation, the gate, per-project stores, caches, revisions and conflicts, autosave, resume, locks, the calculator ↔ 3D handoff, the project page | `lib/flow/`, `store/projectScope.ts`, the hubs, save routes, step URLs, `ProjectGate` |
| [docs/calculator.md](docs/calculator.md) | the calculator's six steps, the estimate engine, the rate book, phases and home states, per-room finishes, selection keys | `lib/calculator/`, `lib/summary/`, `store/calculatorStore.ts`, `app/(main)/calculator/`, `/admin/rates` |
| [docs/budget.md](docs/budget.md) | the shared summary sheet, `priceScene`, ticks and quantity edits, baskets and delivery, kitchens (a corner / L-shaped one too), trades | either summary page, `lib/design/budget/pricing.ts`, `ticks.ts`, `kitchen.ts`, `kitchenCorner.ts`, anything that makes order lines |
| [docs/marketplace.md](docs/marketplace.md) | fees (paid at each half's hinge) and commissions, checkout (materials · reserve · furniture, the contact and address, the construction-materials supplier), the platform's review and confirmation of store orders, partners' order steps and comments, brigade bookings, revenue and settings | `lib/finance/`, `lib/account/`, `lib/teams/`, the payment step, checkout/booking dialogues, anything that reads or changes an order, revenue |
| [docs/subscriptions.md](docs/subscriptions.md) | the plans (Free, Premium, Professional) and what each unlocks (admin's plan matrix, `plan_config`), buying (prepaid, renew, upgrade with credit), project and render allowances, where a plan is enforced (routes, the studio's locks in the browser and the save route's `sceneGuard`), the upgrade dialogue, `/pricing`, the profile's plan, admin's grant | `lib/plans/`, `usePlan` / `usePlanGate`, `components/plans/`, anything that should be locked on a plan, the hinge dialogue |
| [docs/payments.md](docs/payments.md) | card payments through Flitt (embedded, sandbox now): the protocol and signatures, starting and settling a payment, the callback, the bank commission, the own item's price and credit, the two-column payment dialogue and 3-D Secure, local testing (`renovate.localhost`), the admin's transactions, the legal pages a card-taking site must show, going live | `lib/payments/`, `/api/payments/**`, `CardPayment` / `FlittCheckout`, the hinge or own-item payment, `/admin/payments`, the payment settings, the CSP, `/terms` `/privacy` `/refund` |
| [docs/partners-and-admin.md](docs/partners-and-admin.md) | partner self-registration and approval, the partner portal (a store's products and analytics, a brigade's profile), the role-cut admin dashboard, admin sections and URL-driven lists (the filter bar, lists remembered where they were left, breadcrumbs), bulk actions, brigade and worker pages | `app/admin/`, `app/partner/`, registration, `/teams`, `/workers` |
| [docs/catalog.md](docs/catalog.md) | products, stores, the product form, public catalogue and product page, own furniture, what the public may see | product/store routes, `ProductForm`, `/catalog`, the design catalogue |
| [docs/categories.md](docs/categories.md) | the one category tree (parents, three levels, icons, order, catalogue/calculator switches, 3D kinds), the starting tree and its migration, the studio's rooms that arrange the furniture shelf, the admin's tree and rooms pages | `lib/catalog/`, `lib/design/products/shelf.ts`, `/admin/categories/**`, category or studio-room routes, the catalogue sidebar, the studio's tray and catalogue modal, seeds that make categories |
| [docs/3d-assets.md](docs/3d-assets.md) | model and texture pipelines, file conventions, `models:seed` | `scripts/` pipelines, `public/models/`, GLB uploads, manifests |
| [docs/design-studio/overview.md](docs/design-studio/overview.md) | the eight design steps, their order, modes, state, styles, generation, versions and undo | **start here for any design-studio task** |
| [docs/design-studio/plan-board.md](docs/design-studio/plan-board.md) | walls ⇄ rooms, studio rooms, the 2D board, snapping, room moves, dimensions, plan PDF | `lib/design/plan/walls.ts`, `drawing.ts`, `studio.ts`, `components/plan/` |
| [docs/design-studio/plan-reading.md](docs/design-studio/plan-reading.md) | plan upload, the CV parser, the Claude reader and solver, door inference | `planParser`, `aiPlan`, `planSolver`, `measure`, the upload/parse routes |
| [docs/design-studio/layout-and-matching.md](docs/design-studio/layout-and-matching.md) | archetypes, room programs, automatic layout, product matching and fit, tight passages | `catalog.ts`, `autoLayout.ts`, `layout/engine/`, `matcher.ts`, `products/matching/`, `clearance.ts`, `generate` |
| [docs/design-studio/studio.md](docs/design-studio/studio.md) | the 3D studio page: trays, shelf, catalogue modal, carrying, dragging, swapping, hanging, photos, what is fitted to a piece (its card's button, the kitchen's corner switch) | the studio page, `components/studio/`, `manipulate.ts`, carry/swap actions, `SwapPanel` |
| [docs/design-studio/3d-engine.md](docs/design-studio/3d-engine.md) | `lib/design3d/` and `Viewer3D`: scene building, walls, models, lighting, the Three.js gotchas | anything that draws in 3D |
| [docs/design-studio/decor.md](docs/design-studio/decor.md) | custom wall decor built in code (slats, slabs, mouldings, niches, light, panels, cladding, murals, tiles): the fit, quantities and budget lines, decor materials, 3D, the decor card (materials, resizing, moving by hand); **furniture and the joinery built for it** kept together (a machine's column, a basin's vanity, a WC's box — `housing.ts`, `fitted.ts`); **the AI designer** at generation — a job on the server that finishes with the page closed (route, brief, schema, validation, fallback, cost) — and its check of every room after | `lib/design/decor/`, `lib/design/layout/fitted.ts`, `lib/design3d/decor.ts`, `aiDesign.ts`, `aiReview.ts`, `aiProposal.ts`, `generateScene.ts`, `lib/api/designJob.ts`, `/api/design/ai-generate`, `/api/design/ai-review`, `DecorPanel`, decor materials |
| [docs/design-studio/design-rules.md](docs/design-studio/design-rules.md) | the owner's interior design rules brief and the decisions on it: `lib/design/rules/rules.ts` (heights, gaps, door widths, the kitchen run's zones), `ruleChecks.ts` (warnings, radiator strips), the five stages and what each built | any height, clearance, placement rule or rule warning; sockets, switches, radiators, the boiler, water points, ceilings, layout rules, styles |
| [docs/design-studio/generation-audit.md](docs/design-studio/generation-audit.md) | the audit of design generation (16 Nov 2026): the pipeline, where the rules live, what each room gets, what 1,080 measured flats showed (missing pieces, clashes, products that never appear), the AI designer against the engine, contradictions, duplicated code — a checklist of open items and the order to fix them in | before changing the layout engine, the matcher, a room's program or the AI designer; before writing the per-room rules in; tick an item in the commit that fixes it |
| [docs/design-studio/ai-layout-plan.md](docs/design-studio/ai-layout-plan.md) | the AI interior designer's plan — **phase 1 built** (see decor.md), the rules module, layout intent and evaluation still planned | before any work on AI layout, product or finish choice |
| [docs/design-studio/material-variants.md](docs/design-studio/material-variants.md) | one 3D model in several looks: `specs.variants`, the form's editor and turntable preview, the item card's swatches, the look on the model in 3D, pricing, the save route's check, cleanup | `lib/design/products/variants.ts`, `variantMaterials.ts`, `VariantsEditor`, the item card's swatches, anything that builds an item's product snapshot |
| [docs/design-studio/finishes.md](docs/design-studio/finishes.md) | floor/wall finishes, the paint brush, zones, skirting and cornices | `surfaces.ts`, `paint.ts`, `zones.ts`, `trims.ts`, the finishes tray |
| [docs/design-studio/technical-and-fittings.md](docs/design-studio/technical-and-fittings.md) | technical points and works, sockets/switches/lights, radiators, the equipment and the boiler's cupboard, automatic placement (in a furnished flat it reads the furniture and decor first), doors and windows | `technical.ts`, `electrical.ts`, `radiators.ts`, `autoTechnical.ts`, `wallClear.ts`, `boilerCabinet.ts`, `openings.ts`, the technical step |
| [docs/ui-design-system.md](docs/ui-design-system.md) | tokens, type, corners, motion, step-flow components, full-window board steps | any visual change; `components/flow/`, `components/ui/`, `globals.css` |
| [docs/operations.md](docs/operations.md) | where it runs (Vercel + Supabase), environment, logs, Sentry, health, deploying | `lib/env.ts`, `lib/log.ts`, `lib/sentry.ts`, the instrumentation files, `lib/db/index.ts`, `vercel.json`, `scripts/vercel-build.mjs`, `deploy/`, workflows, `next.config.mjs` |
| [docs/uploads.md](docs/uploads.md) | direct uploads: the browser to storage, the sign and claim routes, kinds and limits, the browser's own pass, the storage drivers (Supabase, local), cleaning up | `lib/uploads/`, `lib/storage/`, `app/api/uploads/**`, any route or component that takes a file |
| [docs/testing.md](docs/testing.md) | test commands, what CI runs, the coverage gate, where each area's tests are | before declaring work done; adding tests |
| [docs/audit-checklist.md](docs/audit-checklist.md) | the codebase audit's open items, top 10 by urgency, and a done log with commits | picking the next audit fix; tick the item and move it to the done log in the fixing commit |
| [docs/roadmap.md](docs/roadmap.md) | **next tasks**: bugs found and not fixed, planned features, links to every area's known gaps | planning work, "what's next", before starting a feature |

Other files: `README.md` (user-facing setup, partly out of date), `AI_FEATURE_PLAN.md` (the
original 2D→3D research, historical — the shipped design is in the docs above).

**Example — a calculator task** (say, a new work phase or a change to per-room floor picks):
read [docs/calculator.md](docs/calculator.md) first; then [docs/budget.md](docs/budget.md) if
the summary sheet or its lines change, [docs/project-flow.md](docs/project-flow.md) if saving,
steps, locks or resuming are involved, [docs/design-studio/overview.md](docs/design-studio/overview.md)
if the studio prices the same phase (it reuses the engine through `lib/design/budget/pricing.ts`),
[docs/data-model.md](docs/data-model.md) if a column or payload changes, and
[docs/testing.md](docs/testing.md) for the tests to run. Afterwards, update
`docs/calculator.md` (and any of those you touched) and, if something is left undone,
`docs/roadmap.md`.

## Keeping the documentation current

These rules are part of every task, not a separate chore.

1. **Read before you change.** Read the topic documents for the area (the index above) before
   editing code there, and trust the code over the document when they disagree — then fix the
   document.
2. **Update in the same task.** When a change alters behaviour, architecture, an interface, a
   business rule, a data shape or a documented workflow, update the matching topic document in
   the same commit. If it touches several areas, update each area's document.
3. **Record big changes and next tasks in the docs, not in chat.** A significant change (a new
   feature, a reworked flow, a new rule or pitfall) is written into its topic document as the
   current behaviour. Work that is left unfinished, planned next, or a bug found and not fixed
   goes into [docs/roadmap.md](docs/roadmap.md) (one line, linked) with its detail in the topic
   document's "Known gaps"; remove both when the work is done. Small changes that do not affect
   anything documented need no documentation edit.
4. **New major feature → new document.** Add a topic document under `docs/` (or
   `docs/design-studio/` for the studio), with purpose, key files, flow, rules, tests and known
   gaps, and add a row to the index above.
5. **Keep links and paths true.** When files move or are renamed, update every document that
   names them (search `docs/` and this file for the old path).
6. **Describe the current implementation.** Keep the reasons and the pitfalls that explain *why*
   the code is the way it is, but no dated change logs — git has the history.
7. **Verify, don't assume.** Check a claim against the source before writing it; when you find a
   stale statement while working, correct it. Mark anything you could not verify as such.
8. **Keep this file short.** Detail belongs in the topic documents; this file holds the overview,
   the commands, the global rules and the index.

# Important Notes for AI Assistants

### Commit & PR Rules
- Do NOT include "Co-Authored-By" lines in commit messages
- Do NOT include "Generated with Claude Code" in PR descriptions

