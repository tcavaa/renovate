# Audit checklist (open items)

The working list from `codebase-audit-combined.md` (the combined first + second audit, at
`a58cca8e`), re-checked against the code on 6 Oct 2026. Items already fixed are not listed here
— they are in the **Done log** at the bottom with their commits. Tick an item (`[x]`) and move it
to the Done log in the same commit that fixes it. IDs are the audit's (C = critical, P = first
audit, S/SEC/PAY = security, N/NX = Next.js, M = memory, R = refactor, numbers = roadmap rows).

Related: [roadmap.md](roadmap.md) (product work and known gaps) · [testing.md](testing.md).

## Full audit, 24 Dec 2026

The whole flow run in the app (projects #427: a plan image to a generated flat and its budget;
#428: the calculator's six steps, then the same flat in 3D), ten plan images read, 1,000+ generated
flats measured, the code read for security, duplication and speed. **Seen** = run or measured,
**read** = found in the code only. What is fixed is in the Done log. Items already listed elsewhere are left out.

### Critical
- [ ] **A5 (seen)** Small rooms lose what they are for: no WC in 0.9–1.2 × 1.2–1.4 m toilets, no bed
  in 2.0 × 2.6–2.8 m bedrooms. `doorKeepouts` (`autoLayout.ts:3261`) never relaxes the door's zone;
  decision 12's last clause says it should.

### High
- [ ] **A8 (seen)** The furniture budget hardly works: at 15,000 ₾ the mean flat costs 43,891 ₾, with no
  budget 44,769 ₾; the AI's offer is drawn at a fixed `'balanced'` (`aiDesign.ts:493`, `aiReview.ts:308`).
- [ ] **A10 (seen)** Pictures and mirrors wider than their wall go through it (93 in 792 flats, up to
  1.55 m; `matcher.ts:904`); no check looks at hung pieces.
- [ ] **A11 (seen)** Shop wardrobes that cannot open: 306 of 1,103 under 50 cm from the bed.
- [ ] **A12 (seen)** No standing room after matching: 105 of 792 basins under 45 cm, 122 of 648 fridges
  under 60 cm.
- [ ] **A13 (seen)** Kitchens 1.6–1.8 m wide have no fridge (36 of 36).
- [ ] **A14 (read)** One paid plan's credit can be used by several payments at once
  (`app/api/payments/flitt/route.ts:42`, `lib/plans/server.ts:309`).
- [ ] **A15 (read)** Deleting and remaking a project resets its generation cap; no daily or global cap
  (`designJob.ts:152`, `rateLimit.ts:106`).
- [ ] **A16 (seen)** The plan reader's doubts never reach the person: `lowConfidence`, its notes and its
  disagreement with the printed sizes are dropped in `PlanUploadCard.tsx`; plans with no sizes come
  out far too small (4 m² bedrooms).
- [ ] **A17 (seen)** Every page, sign-in too, downloads the design engine (about 160 KB gzipped:
  `StoreOwnerGuard` → `projectSync` → the stores).
- [ ] **A18 (seen)** Every autosave reads the whole project row, versions too, up to about 1.9 MB
  (`projectSave.ts:112`, `loadForSteps.ts:21`, `designJobRows.ts:27`).

### Medium
- [ ] **A19 (seen)** With no technical step the budget leaves out heating, plumbing, the boiler and the
  panel and says nothing; the calculator's board gives a 144 m² flat 6 sockets.
- [ ] **A20 (seen)** Curtains run through wardrobes and bookcases (about 20 cm, three places in #427);
  curtains are never tested against furniture.
- [ ] **A21 (seen)** A washing machine boxed in the living room beside the table, away from any water (#427).
- [ ] **A22 (seen)** Wall cabinets on a wall with no kitchen run (`kitchen_wall` has no `onlyAbove`).
- [ ] **A23 (seen)** A TV hung at 1.83–2.01 m over a tall unit (the rule is 1.05 m).
- [ ] **A24 (seen)** An AI answer whose every choice is invalid is accepted and recorded as the AI's,
  with no log (`aiDesign.ts:804`).
- [ ] **A25 (read)** The room check is told to move a sofa or TV it is not allowed to move
  (`aiReview.ts:350`); its note then tells the person to fix it by hand (#428: 4.9 m from a 50" TV).
- [ ] **A26 (seen)** A picked sofa is labelled "our choice" and carries `origin: 'style'` when the design
  chose the same product; what protects a pick reads `origin` (`pickFit.ts:82`).
- [ ] **A27 (read)** Rates switched off in admin are still charged (`pricing.ts:431,711`).
- [ ] **A28 (seen)** With no doors drawn, an entrance door for every room (8,100 ₾); partitions charged
  through doorways (`partitions.ts:118`).
- [ ] **A29 (read)** A deleted product blocks saving every project that uses it.
- [ ] **A30 (read)** A customer can delete a project a brigade is working on (`projects/[id]/route.ts:55`).
- [ ] **A32 (read)** A failed settings read can put default prices back (`settings.ts:52,68`).
- [ ] **A33 (read)** A plan upgrade can lose paid value (about 81 ₾, `planPurchase`).
- [ ] **A34 (read)** `parse-plan`'s first read has no deadline (killed at 300 s, then the weaker reader
  with no word), the second look can start with no time to finish, and the route skips `handle()`.
- [ ] **A35 (read)** Dragging a fitting rebuilds its ghost and the shadow map on every move.
- [ ] **A36 (seen)** Bay and diagonal walls are read as rectangles; the size table ("13.8 x 7.0m") is unused.

### Low, visual and wording
- [ ] **A37 (seen)** The 2D board's dimension labels cover each other and the rooms' names; "მ" and "m" mixed.
- [ ] **A38 (seen)** "6 × არსებული სახლი" (6 × existing house) for 6 rooms: `style/page.tsx:250` and the
  design's budget page use the step's name.
- [ ] **A39 (seen)** With ten rooms the studio's room list runs under the tray: the last cannot be seen.
- [ ] **A40 (seen)** Fractions of pieces: 1.41 curtains, 61.43 electrical points (LED metres counted as points).
- [ ] **A41 (seen)** The dialogue before generation lists technical points in a flow with no technical step.
- [ ] **A42 (read)** `formatM2` prints "მ²" in English (23 files; `formatM2L` exists); labour rates lose their unit.
- [ ] **A43 (read)** Default delivery 50 ₾ in the sheet, "free" on the product page; 50 ₾ delivery on a 0 % floor share.
- [ ] **A44 (read)** `DESIGN_PROMPT` asks Scandinavian for black accents, against the rules.
- [ ] **A45 (read)** Partner registration not in a transaction; reset tokens usable twice at once; bad
  JSON answers 500; no index on `orders.project_id` and `checkouts.project_id`.

### Structure and duplication
- [ ] **A46** Four copies of the Claude call (`aiPlan`, `planCheck`, `aiDesign`, `aiReview`): one
  `lib/ai/claude.ts` (`structuredAnswer` is its first part).
- [ ] **A47** Rules stated twice with different numbers: dining to sofa 1.0 and 1.2 m, door width 0.85
  and 0.9, railing 1.0 and 1.05, ceiling 2.7 and 2.8.
- [ ] **A48** Copied UI: `CatalogBrowser`/`FinishCatalog`, `FixturePanel`/`OpeningPanel`,
  `OrderEditor`/`PartnerOrderView`, `StoreForm`/`WorkerForm`; `round2` twenty times; about 17 dead exports.
- [ ] **A49** `lib/design` is one folder of 104 files (39k lines): plan, layout, ai, technical, rules,
  finishes, pricing. `lib/` imports stores and components; `lib/design` and `lib/calculator` import each other.

## Top 10 by urgency

1. [x] **Editor data loss** (state §11, 1.8): calculator board sockets not in the autosave
   signature (`CalculatorAutosave.tsx` vs `saveProject.ts`) + a "signature ⊇ payload" test; a
   project over the localStorage quota silently loses its local copy (`lib/flow/storage.ts`);
   two tabs share one dirty flag (no `storage` listener); a 401 during autosave shows as a
   generic error.
2. [x] **Undo integrity, the cheap part** (P4, P5, 1.8): one commit per slider gesture
   (`SwapPanel`, `FixturePanel`, `ElementInspector` → `placeItem`); pin version 01 (the 13th
   version evicts it and `ensureExistingVersion` wipes history); `restoreVersion` snapshots
   `styleId`; `locked` enforced in store actions (drag, mirror, delete ignore it today);
   `resizeRoom`'s polygon-only path mutating shared rooms.
3. [ ] **Abuse and cost limits** (P2 rest, S7, 1.1): require a session (or a daily global cap)
   for `parse-plan` (Claude spend) and the plan upload; per-user limits and a concurrency cap
   (semaphore/worker) on GLB uploads (`app/api/design/models`, `upload/model`); IPv6 bucketed
   by /64. (The client address and the file bodies were settled by the move — Done log.)
4. [ ] **Go-live paperwork and a real bug** (2.8): privacy policy names Sentry and Anthropic and
   says who sees projects (brigades, staff); **account deletion fails (500) when the user has a
   project** — fix it or stop promising it; real company name/code/address
   (`footer.*` in `lib/i18n`); confirm the PCI SAQ level with Flitt (likely A-EP: script
   integrity per 6.4.3 / 11.6.1).
5. [x] **Persistence out of the hot path** (R3, P6, perf #2/#4, 2.4): a debounced `StateStorage`
   (flush on `pagehide`); versions to their own endpoint + IndexedDB, lazy-loaded, out of every
   autosave body and the step RSC payload; projected columns in `GET /api/projects`; UI/session
   fields out of the persisted store. *Done: debounced storage, versions only on change,
   projected `GET /api/projects`. Left (moved below): versions still in the step's RSC payload
   (N1) and in the local cache — a versions endpoint + IndexedDB, lazily loaded.*
6. [x] **3D failure modes** (P10, 3.1): an error boundary around `<Viewer3D>` that keeps trays and
   2D usable; a WebGL probe with a translated fallback (not a 45 s spinner); evict failed
   textures (render black next time); reset the Draco loader after a failure; redraw on
   context restore; reset `sceneShownWhole` per project.
7. [x] **Re-render storms** (P8, R4, perf #1a/#1b/#3, 2.5): atomic selectors + `useShallow` on the
   studio, design plan/technical and calculator plan pages and `PlanWorkspace`; a stable
   `useDesignActions()`; `memo(Viewer3D)` with stable handlers; `shadowMap.autoUpdate = false`
   with `needsUpdate` on change.
8. [x] **Small security batch** (1.7, 5.2): `GET /api/checkout` answers 401 before the owner
   check (`null === null` matches owner-less projects — S20); CSV formula escaping in the revenue
   export (S12); Origin check or JSON content-type in `handle()` (S18); bounds on calculator
   `rooms` / `floorM2 ≥ 0` / `specs` / render `camera` (S16); asset URLs overwritten from the
   catalogue on save (S14); `cpanel.yml`'s manual trigger runs CI first.
9. [x] **Visible Next.js bugs** (N2, N3, NX-6, 2.10): time-zone hydration mismatches
   (`formatDateTime` with `Asia/Tbilisi` via `Intl`); `next/image` refusing partner image hosts
   (allow them or `unoptimized`); an invalid date param crashes `/admin/payments`.
10. [x] **Dead code and repo hygiene** (§6, R8, 1.10): `.gitignore` misses
    `public/uploads/products/own-*` (4 files committed — untrack them); remove `RoomForm`/`RoomList`,
    `useWorkers`, `usePlatformFees` + `GET /api/settings`, `GET /api/design/projects`, `types/*`,
    unused `skeleton`/`accordion`, the `layout.ts` legacy (keep `findFreeSpot`), the dead 3D
    symbols, `FLITT_TEST_SECRET` duplicate; unused deps `react-hook-form`, `@hookform/resolvers`,
    `@radix-ui/react-tabs`; an unused-locals lint rule; CLAUDE.md still lists React Hook Form.
    *Done in two rounds (also `nanoid`, `buildScene()`, `photo`/`highlight`, `cylinder`, 36 unused
    i18n keys; then the `'openings'` edit mode, the night glass tint and nine unused
    `MaterialRole`s, `onSelectOpening`, `POST /api/calculator/materials`, `GET /api/workers`,
    `peek`/`cachedIds`, the `serverActions` config). The `'guest'` owner branch is not dead:
    older versions wrote it and testers' browsers may hold it — it goes with `legacy.ts`.*

## Parked by decision (not to do now)

- [ ] **Server-owned hinge** (C1, R0, 2.1) — decided 6 Oct 2026: the empty start ("start from
  scratch") is free by design. Still open if wanted later: the save routes accept
  `calculated`/`generated` without a `project_payments` row (devtools bypass), a missing
  `progress` counts as done, the fee area is the client's `floorM2` (can be negative), no delta
  charge when the flat grows.
- [ ] **Flitt go-live** (C2, 1.4) — waits for the merchant id: refuse the public sandbox in
  production unless opted in; `test_mode` on `project_payments` (or delete the sandbox rows at
  launch — [payments.md](payments.md#known-gaps)); revenue excludes test payments; a scheduled
  reconciliation sweep; own-item payments in revenue.

## Everything else still open

### Editor and state
- [ ] Command funnel `apply(command)` + transactional patch-based history; ~20 actions bypass
  history (`setWorks`, `setExisting`, `lockItem`, `applyPendingPicks`, `setStyle`, `ensure*`…);
  write the "undo restores the pre-state" property test first (R1, 2.6)
- [ ] Split the design store by lifecycle: document / session / sync / versions / calculator board (R2)
- [x] Read-time row shims removed: `fromSevenSteps` and the `steps` marker, progress guessed from
  status, the old-pick migration and cart keys, room walls read off the board, the board rescue,
  per-pick `excluded` flags (`liftFlags`), the old work keys, `RETIRED_RATE_KEYS` (rows deleted by
  migration 0027); a save without progress is no longer "calculated"
- [ ] Validate DB JSON on read (`lib/projects/saved.ts` casts; `json<T>()` returns a string as `T`
  on a parse failure) (R7, 2.9)
- [ ] Editor shortcuts change the document behind open dialogs (ST-3); Escape/✕ closes the
  non-modal payment dialogue during 3-D Secure, reopening makes a new Flitt order (NX-7)
- [ ] Item/room/wall caps only in the server schema — enforce in the client with a message (perf #17)
- [x] Remove `lib/flow/legacy.ts`, the persisted stores' old-version migrations and the `'guest'`
  owner branch (no compatibility with older app versions is kept — no real data yet)

### 3D
- [ ] Decompose `Viewer3D` (1,705 lines): scene groups + id→object registries, camera rig,
  frame scheduler, tool objects with pure gesture cores (wall-offset parity with 2D — 3D skips
  `snapWallOffset`), overlay layer excluded from photos (R5, 3.2, 3.3)
- [ ] Split the studio page (1,412 lines) and `PlanEditor` (1,685) (R4, 3.7)
- [ ] BVH + rAF-throttled hover; no handlers in `ProjectViewer` (perf #6, 4.2)
- [ ] Per-room shells + material-slot paint (perf #7, 4.3); instanced/batched furniture,
  selective shadows (perf #5, 4.4)
- [ ] GLB/texture LRU, KTX2, device-adaptive DPR and shadow size (M1, PF-6, 4.5)
- [ ] Memory leftovers M2–M7 (dead renderers, ghost boxes, wall-drag ghost, equipment group
  disposal, texture release timer); electrical preview rebuilt per pointermove (perf #11)
- [ ] Interaction: no highlight for selected non-items; fittings on a cut-away wall still
  pickable; a refused fitting move leaves the object displaced; Shift uses `event.key`;
  Space/arrows `preventDefault`ed globally; photos include editor overlays
- [ ] Touch: pointer-id tracking, pinch on the board, walk-mode touch controls (PF-5, 3.5)
- [ ] Shared 3D helpers; `ModelUploader` uses `modelPreview` (fixes the admin turntable leak) (R9)
- [ ] Benchmark scene at 50/150/500 items (4.1)

### Next.js and delivery
- [x] Versions out of the step RSC payload and the local cache: their own endpoint
  (`GET /api/projects/[id]/versions`), fetched by the studio, the version actions waiting for them
  (`versionsLoaded`); no IndexedDB — a version kept and not yet saved is lost on an offline reload
- [ ] Step HTML inlines the whole row; rate book from the server layout; server-side resume
  `redirect()` (N1, 2.11)
- [ ] Dictionary split by area (N4); nothing static, `ORDER BY RAND()` on the landing (N5);
  bundle leaks via `ProjectCardMenu` and `lineName → PlanToolbar` (N7); `cache()` `auth()` and
  seed `SessionProvider` (N9) (2.12)
- [ ] Error boundaries for admin / partner / (auth) (N8)
- [ ] Nonce CSP; Flitt's CSP widening only on payment pages (N10, NX-5, S10)
- [ ] Lazy-load Sentry Replay, trim tracing on public routes (perf #15, NX-3, 4.6)
- [ ] Rate-book defaults stick after a failed fetch (N11); English-only titles on terms/privacy/refund (NX-8); small items
  (favicon, robots/sitemap, `server-only` guards — also on `lib/payments/service.ts`) (N13)
- [ ] GLB processing in a worker/queue (perf #13, 4.7)

### Security and accounts
- [ ] `MAIL_DRIVER=smtp` required in production (now only a startup warning) (S11)
- [ ] Account enumeration and targeted lockout: dummy bcrypt, progressive delay or captcha,
  lockout by e-mail + IP (S13, 5.4); anonymous bookings mail partners (S17)
- [ ] Commission fields reach customers (S15)
- [ ] Seeded `@remonti.ge` accounts — confirm the domain is ours (S8)
- [ ] `drizzle-orm` < 0.45.2 (identifier SQLi advisory, not reachable); one shared brigade
  password (S19)
- [ ] Storage quotas per user; EXIF stripping; CC BY credits (5.5)

### Tests and operations
- [ ] `lib/finance/orders.ts` (4%), `report.ts`, `notify.ts`, `settings.ts` tested and in the gate (P11)
- [ ] e2e in CI with PostgreSQL and a stubbed Flitt; specs for the calculator payment, checkout, profile (5.1)
- [ ] Scene-building invariants and the demand-render contract tested (`buildScene` 35%,
  `buildStructure` 28%, `modelLoader` 16%)

### Duplicates and types (do when touching the area)
- [x] Admin `dateRange()` helper (was 3 copies) — done with top 10 #9
- [ ] Payment enums, `BuildMaterial` and technical/electrical kinds from one `as const` array each
- [ ] Own-item "free or paid" rule in one function (3 routes)
- [ ] Label helpers out of `PlanToolbar`, generic fields out of `ElementInspector`; budget line
  keys built and parsed in `lib/design/ticks.ts`; fit-to-view ×3; one client envelope type
- [ ] `noUncheckedIndexedAccess` for `lib/design`, `lib/design3d`; typed i18n lookups

## Done log

| Done | Audit IDs | Commit |
|---|---|---|
| cPanel build only from pushes to this repo's `main`; token kept from install/build; actions SHA-pinned; CI read-only | S1/P3, 1.2 (all but "CI before the manual trigger") | `57ae5957` |
| Sentry: explicit `dataCollection` (`satisfies`-typed), log/event scrubbing, genAI capture off, Replay blocks Flitt's form, own `/monitoring` route (DSN-pinned, body only, capped, rate-limited), `enableLogs` removed, production `MAIL_DRIVER=log` warns | C4, SEC-2/NX-4, NX-1, GAP1-2, PAY-14 (Sentry side), 1.3 | `c0f5784e` |
| Opening twins paired by ids, else mutual nearest; displaced halves repaired on load | C3, 1.5, test #5 | `c6001781` |
| Rate limiter keys on the last `X-Forwarded-For` hop | S2 key (cPanel check still open — top 10 #3) | `34dc503b` |
| Open redirect; social sign-in needs a vouched e-mail; `users.session_version` ends sessions after a reset or admin password; `next` 16.3.8, nodemailer, nanoid, mysql2; `pnpm audit --prod --audit-level critical` in CI | S4, S5, S6, S9 (but drizzle), 2.7, 1.7 (part) | `9b034c52` |
| Nullable timestamps `NULL DEFAULT NULL` (migration 0026), reproduced and fixed on MariaDB 10.6; a test refuses bare timestamps | OPS-4, 1.9 | `fd9aaa6e` |
| Autosave watches exactly what the save sends (board sockets were missed) + a guard test; storage-full, signed-out and 401 on the banner; another tab's clean mark no longer clears this tab's unsaved work | top 10 #1 (state §11, 1.8, test #4 in part) | `7ea4d94d` |
| Undo: a slider drag is one step; version 01 never evicted; style in the snapshot and `setStyle` one step; locks in the store and the 3D drag; `lockItem` undoable; wall-less `resizeRoom` no longer mutates history | top 10 #2 (P4, P5 in part, 1.8) | `d1090928` |
| Persistence: debounced store writes (one per 400 ms burst, flushed on pagehide), versions sent only when changed, projected `GET /api/projects` | top 10 #5 (R3 in part, P6 in part, perf #2/#4 in part) | `b769566d` |
| 3D failures: WebGL probe + error boundary (`ViewerGuard`), redraw on context restore, failed textures retried, failed Draco decoder replaced, loading screen per flat | top 10 #6 (P10, 3.1) | `86ec03bb` |
| Re-render storms: stable `useDesignActions` + shallow picks on the editor pages and `PlanWorkspace`, `memo(Viewer3D)`, shadow map only on scene changes | top 10 #7 (P8, R4 in part, perf #1a/#1b/#3) | `30db0c1a` |
| Security batch: `GET /api/checkout` 401 first, cross-site writes refused in `handle()`, CSV formula escaping, bounded save payloads, catalogue asset URLs on reprice, manual cPanel publish runs CI | top 10 #8 (S12, S14, S16, S18, S20, 1.7 rest) | `cc2a767f` |
| Visible Next.js bugs: dates in Tbilisi time on both sides, partner pictures shown as they are, validated `dateRange()` in the admin lists | top 10 #9 (N2, N3, NX-6, 2.10) | `e99d1ecf` |
| Dead code: old room form/list, dead hooks and routes, `types/*`, rectangle editor (`findFreeSpot` kept), dead 3D symbols and exports, 36 i18n keys, 4 unused deps; unused-vars lint rule; own-item uploads ignored | top 10 #10 (§6, R8 in part, 1.10) | `caf52323` |
| Dead code, second round: the viewer's openings mode, night glass tint and 9 material roles, `onSelectOpening`, `POST /api/calculator/materials`, `GET /api/workers`, `peek`/`cachedIds`, `serverActions` | top 10 #10 rest | `7a49cd93` |
| Versions out of the step payload and the browser copy (`GET /api/projects/[id]/versions`, `versionsLoaded`, `versionsSerial`); old-version compatibility dropped: `legacy.ts`, the `'guest'` owner, both stores' migrations; the cached copy validated on load | #5 rest, R7 in part, legacy removal | `c251ba0f` |
| Payments: approval + half in one transaction, reversal revokes and is never re-approved, conditional writes, 30-day unsettled check, zero fee passes, callback size cap + rate limits, constant-time signatures, `service.ts` tested (89%) and gated | C7, C8, PAY-9/10/11, R10 (part), 1.6, 2.2/2.3 (payments part), test #1 | `ffc60f92` |
| The move to Vercel and Supabase (code on `vercel-supabase`, waiting for approval): rate limits and the login lockout in Postgres (`rate_limits`), shared by every instance, the client address from Vercel's edge | top 10 #3 (S2 client-address check) | `3e59d74b` |
| Files go straight to storage — no route takes a file body; an upload is claimed once, by its maker, within 30 minutes, its real size and bytes checked, the staged copy deleted | top 10 #3 (bodies before `formData()`), N12 | `3e59d74b` |
| `/models` and `/textures` from Vercel's CDN, uploads from Supabase's (a year's `Cache-Control`) | perf #14; the static `/uploads` headers and the cPanel `RemoveHandler` (from the N10 line — the nonce CSP stays open) | `3e59d74b` |
| Deploys on Vercel: immutable deployments with instant rollback, logs in Vercel's runtime logs (no files to rotate), the migrator and drizzle-kit on `DATABASE_SSL` / `DATABASE_SSL_CA` (`lib/db/ssl.ts`) | 5.3 | `3e59d74b` |
| Sanitary picks bought by what they are; a trade's estimate kept until every room has its points; plan lines grouped within the snap; a scale bar read; the AI's check keeps what a room is for; checkout and order edits under a lock; edited quantities let go with their pick; Claude calls on Opus 5.6 | A1–A4, A6, A7, A9, A31 | `PENDING1` |
