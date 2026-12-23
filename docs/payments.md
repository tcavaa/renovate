# Payments: Flitt card payments, the bank commission, transactions

How the platform takes money by card: through **Flitt** (Tpay LLC, a Georgian payment service
provider) with its **embedded** checkout — the card form inside our own dialogue, no redirect.
What is paid by card today: **a plan** — Premium or Professional for a month or a year
([subscriptions.md](subscriptions.md)) — and on Professional **a piece of one's own furniture**
(a GLB or a photo) and **a render** past the month's free ones. (Until 20 October 2026 each half
paid a per-m² fee before its hinge; those payments' rows stay, none is started any more.) Partner goods and
brigades are still paid to the partners ([marketplace.md](marketplace.md)). Read this before
touching `lib/payments/`, the payment routes, `CardPayment` / `FlittCheckout`, the hinge or
own-item dialogues' payment step, `/admin/payments`, the payment settings, the legal pages, or
the CSP in `next.config.mjs`.

Related: [marketplace.md](marketplace.md) (the fees, what a paid half unlocks, revenue) ·
[catalog.md](catalog.md#a-persons-own-furniture) (own furniture) ·
[data-model.md](data-model.md) (`payments`, `payment_events`, `project_payments`,
`platform_settings`) · [operations.md](operations.md) (environment, CSP, the callback's firewall) ·
[partners-and-admin.md](partners-and-admin.md) (admin lists, settings).

Source of the protocol: Flitt's documentation (docs.flitt.com; bundled in Flitt's
`flitt-integration-skill`, `source_md/docs/`) — `getting-started/embedded.md`,
`api/embedded-custom.md`, `api/create-order.md`, `api/order-parameters.md`,
`api/building-signature.md`, `api/callbacks.md`, `api/order-status.md`, `api/testing.md`.

## Key files

| File | Responsibility |
|---|---|
| `lib/payments/flitt.ts` | the protocol, pure (`node:crypto`): `signatureString` / `flittSignature` / `verifyFlittSignature`, `flittResponseOf` (the API wraps in `response`, a callback posts bare), `flittOutcome` (is this answer about *this* payment — order, merchant, amount, currency), `flittFacts` (the card, the money in GEL, the bank's references), `storedPayload`, `cardLast4`; the test merchant's constants |
| `lib/payments/flittApi.ts` | the two calls: `createCheckoutToken` (`POST /api/checkout/token`) and `fetchOrderStatus` (`POST /api/status/order_id`, signature checked); `flittConfig()` from the environment; `FlittError` |
| `lib/payments/service.ts` | the `payments` rows: `startCardPayment`, `settleCardPayment` (once-only approval, facts, `fulfil`), `refreshCardPayment`, `settleRecentPayments`, `recordFlittEvent`; the own item's credit (`ownItemCredit`, `claimOwnItemCredit`, `releaseOwnItemCredit`, `spendOwnItemCredit`); `CardPaymentView` |
| `lib/finance/payments.ts` | a half's quote (`paymentQuote`), `recordHalfPayment` (the `project_payments` row an approved half writes), `halfPayment`, `paymentsOf`, `projectFees` |
| `lib/finance/money.ts` | `withBankFee(amount, pct)` → `{ amount, bankFeePct, bankFee, total }`, `toTetri` |
| `app/api/payments/flitt/route.ts` | `POST` — start a payment: `{ purpose: 'subscription', plan, period }`, `{ purpose: 'own_item' }` or `{ purpose: 'render' }` → the token, the charge (a subscription's `offer` too: new / renew / upgrade, the price and the credit); or `{ free }` / `{ credit }` when there is nothing to pay; `PLAN_LOWER` (409) for a lower plan than the one in force, `PLAN_CHANGED` (409) for a covered upgrade another tab bought meanwhile, `PLAN_REQUIRED` (402) for an own item or a render below Professional |
| `app/api/payments/flitt/[orderId]/route.ts` | `GET` — the payment as Flitt has it now (asked when unsettled); the payer or admin |
| `app/api/payments/flitt/callback/route.ts` | `POST` — Flitt's server-to-server result; no session, the signature is the proof |
| `app/api/payments/own-item/route.ts` | `GET` — what adding an own item costs this person now, whether they hold a paid credit, and whether their plan has own items (`allowed`) |
| `app/api/payments/route.ts` | `GET ?projectId=` — what each half paid and what it would cost (the summaries) |
| `components/payments/FlittCheckout.tsx` | Flitt's `checkout.js` + CSS from pay.flitt.com, mounted with the token; `success` / `error` / `ready` |
| `components/payments/CardPayment.tsx` | the card step: starts the payment, the bill (price · bank commission · total) beside Flitt's form, verifies with the server, retries; `keepOpenOutside` |
| `components/plans/SubscribeDialog.tsx`, `components/studio/OwnModelDialog.tsx`, `components/design/PhotoDialog.tsx` | the three dialogues that pay: a plan, an own item, a render |
| `app/admin/payments/page.tsx`, `[id]/page.tsx`, `components/admin/PaymentStatusBadge.tsx` | the admin's transactions and one transaction with every Flitt answer |
| `components/admin/SettingsForm.tsx` | the own item's price and the bank commission, with a worked example |
| `app/(main)/terms`, `privacy`, `refund`, `lib/legal.ts`, `components/layout/Footer.tsx`, `PaymentMarks.tsx`, `public/payments/` | what a card-taking site must show (below) |
| `lib/validations/payment.schema.ts` | `startPaymentSchema`, `orderIdSchema` |

## The flow

```
dialogue (a plan: "buy" · own item: "pay and add" · render: "pay and request")
  → POST /api/payments/flitt { purpose, plan?, period? }
      settleRecentPayments  — an unsettled payment of the same thing is asked about first
      paid / free / credit  → no form: the dialogue goes on
      startCardPayment      — payments row (status created), amount + bank fee = total,
                              POST pay.flitt.com/api/checkout/token (signed) → token
  → CardPayment: bill on the left, FlittCheckout(token) on the right
      the person pays (3-D Secure in Flitt's window over the page)
      checkout.js "success" — only a hint
  → GET /api/payments/flitt/<orderId>  (up to 8 × 1.5 s)
      refreshCardPayment → POST pay.flitt.com/api/status/order_id (signed both ways)
      settleCardPayment  → payment_events row; approved once; fulfil:
                           a subscription → its subscriptions row (activateSubscription)
                           an own item or a render → a credit its upload spends
  → approved: the plan is on · the upload (POST /api/design/models) · the render (POST /api/design/renders)

Flitt → POST /api/payments/flitt/callback (signed) → settleCardPayment — whichever comes first
```

**The server is the only judge of "paid".** The browser's `success` makes the dialogue ask the
server; the server asks Flitt (`/api/status/order_id`, signature verified) or has had the
signed callback; `flittOutcome` then requires the same order id, our merchant, and — for an
approval — the exact amount in tetri and the currency, or nothing is unlocked (logged as an
error). Signatures are compared in constant time.

### Settling

`settlementFor(current, next)` (`lib/payments/flitt.ts`, pure) says what a matching answer does:

| From → to | What happens |
|---|---|
| created / processing / declined / expired → **approved** | `approve`: the payment approved **and** what it paid for unlocked (the half's `project_payments` row) in one transaction. If the record fails, nothing is approved: the callback is answered 500 and Flitt calls again, and the dialogue's status check settles it too. A half another payment already paid keeps the first, and this one is logged for a refund — the approval stands, the money was taken. |
| approved → **reversed** | `reverse`: the money went back, so what it unlocked is taken back in the same transaction — the half's `project_payments` row is deleted (it is no longer paid, nor revenue), an own item's credit not yet spent is marked spent. A model already made from a credit stays. |
| created / processing → created, processing, declined, expired | `status`: written. |
| approved or reversed → anything else | `facts`: only the card's and the money's facts (a partial refund's `reversal_amount` keeps the payment approved). **A reversed payment never comes back**: a replayed or late "approved" once re-approved it and unlocked the half again. |

Every write is conditional on the status it was decided from (`status NOT IN ('approved',
'reversed')`), so a callback and a status check racing each other approve and fulfil once, and a
late "processing" never overwrites an approval. `tests/unit/payments/service.test.ts` drives
`settleCardPayment` through an in-memory database: approve once, wrong amount, late processing,
reversal and a replayed approval, a half paid twice, a failed record rolled back and settled
by the next answer, the own item's credit (claim, release, revoked by a reversal), a start's
figures in tetri, a refused start, the status check, and the unsettled payments of days before.

**Nothing is charged twice by a lost confirmation.** Every start first asks Flitt about the
person's unsettled payments of the same purpose (and project) from the last **30 days**
(`settleRecentPayments`): one paid in a tab closed before the form answered — with no callback
to tell us, as on a developer's machine — is found approved and the dialogue says "already
paid" instead of opening a new form. (The window was two hours: a person who came back the next
day was charged again.) Flitt answers "expired" for the rest, which settles them. A half paid
twice anyway (two tabs, two cards) keeps the first `project_payments` row; the second payment
is logged for a refund. **A plan paid for twice** needs none: each payment buys time for the money
it took, an upgrade's credit counting for the first to settle only
([subscriptions.md](subscriptions.md#buying-a-plan-prepaid-no-auto-renew)).

**Nothing to charge**: an own item or a render admin made free (price 0) answers `{ free: true }`
with no order at Flitt; so does an upgrade whose price the lower plan's unused part covers whole
— bought there and then (`activateFreeUpgrade`), once: a second click answers `PLAN_CHANGED` (409).
A credit already paid for answers `{ credit: true }`.

**The callback** (`server_callback_url`, `NEXT_PUBLIC_APP_URL/api/payments/flitt/callback`)
is sent only when the app's URL is reachable — never for localhost, `*.localhost`, `*.test`.
Flitt posts JSON (or a form, if the merchant's portal says so), expects a 200, retries after
2 s, 1 min, 5 min, 10 min, 1 h and 1 day otherwise, follows no redirect, and comes from
54.154.216.60 and 3.75.125.89. A verified callback is answered 200 even when it does not
match its payment (asking again would not change it — it is logged); a bad signature is 400
and changes nothing (kept in `payment_events` with `signatureValid` false when it names one of
our orders, by our order-id format). A body over 32 KB is not read (Flitt's are a few hundred
bytes), and the callback is rate-limited per address (`RATE_RULES.paymentCallback`, 600 per
10 minutes — a 429 is retried by Flitt); the dialogue's status checks are too
(`RATE_RULES.paymentStatus`, 120 per 10 minutes), since each may ask Flitt. A production server
whose `NEXT_PUBLIC_APP_URL` is not a public URL gets no callbacks and says so in its log at
start.

## The protocol (what is signed)

`signature` = SHA-1, lower-case hex, of the payment key followed by every parameter that has a
value, in the alphabetical order of their names, joined by `|`; an empty parameter adds
nothing (not even its `|`), a zero is a value, `signature` and `response_signature_string`
(the test mode's hint, with the key masked) are never part of it. UTF-8 throughout — the order
description is Georgian. Requests are `{ "request": { … } }`, answers `{ "response": { … } }`;
`response_status` is whether the request was processed, `order_status` is the payment
(`created`, `processing`, `approved`, `declined`, `expired`, `reversed`). Amounts are integer
tetri. **Flitt's documented sample hashes do not match its own sample strings**; the strings are
pinned in the tests, and the hash was proved on the sandbox (a wrong one is error 1014, and the
status answers verify).

The token request carries `merchant_id`, our `order_id` (`remonti-<calc|des|own>-<time>-<hex>`
— the test merchant is shared by everyone who tries it, so never a bare row id), `order_desc`
(Georgian/English/Russian by the person's language), `amount`, `currency` GEL, `lang`,
`lifetime` 3600 s, `server_callback_url` when reachable, `sender_email`. The embedded form is
then opened with `params: { token }` only — the amount, currency and language are the order's.

## The bank commission

`platform_settings.bankFeePct` (admin, default **2.2 %** — Flitt's published rate for Georgian
cards; international cards are 2.5 %) is added **on top** and shown as a line of its own:
`withBankFee(221.96, 2.2)` = 221.96 + 4.88 = **226.84 ₾** charged. The `payments` row keeps the
price (`amount`), the rate, the commission and the `total`; the half's `project_payments.amount`
is the platform's fee alone (what the revenue report counts). Flitt's own `show_fee` is not
used — the commission is ours to show.

## Own items

Own items are Professional's ([subscriptions.md](subscriptions.md)). `platform_settings.ownItemPrice`
(admin, default **10 ₾**; 0 makes it free) for each one, a GLB model or a photo. The dialogue reads `GET /api/payments/own-item` when it opens: the price line under the
form, and "pay and add · 10,22 ₾" instead of "add". Paying first renders the tile's photo off
the turntable, then the card step; the approval is a **credit**, and the upload
(`POST /api/design/models`) claims one before storing anything (`claimOwnItemCredit`: an update
that matches only an unclaimed row, so two uploads cannot share one), gives it back if the
upload fails (`releaseOwnItemCredit`), and records the product on it once made. A credit left
over (a failed upload, a closed tab) is spent by the next upload without paying again — the
dialogue says so. No credit → 402 `PAYMENT_REQUIRED`. A photo costs the same and waits under
"my items" until a model is made for it.

## Renders

Professional's: each render takes one of the month's three free ones (`plan_usage`), and past
them `platform_settings.renderPrice` (admin, default **7 ₾**; 0 makes them free). The photo
dialogue says which; "pay and request" is the card step (purpose `render`), whose approval is a
credit like an own item's — `POST /api/design/renders` claims it before storing the photo and
gives it back if the render is not queued.

## The dialogue (`CardPayment`)

- **Two columns**: the dialogue's heading, the bill, the test-mode note, the secure-payment note
  and "back" on the left; Flitt's form on the right (stacked on a phone). The dialogue widens to
  56 rem for it and needs no scrolling on a laptop; Flitt's own amount block is hidden
  (`show_amount: false`) — the bill says it, the pay button still carries it.
- **Not modal while the form is up.** Flitt's SDK puts 3-D Secure — the bank's page, in an
  iframe — in a window of its own on `<body>`, outside the dialogue. A Radix modal sets
  `pointer-events: none` on the body (the bank's "Continue" could not be pressed) and pulls the
  focus back from the bank's code field. So the two dialogues pass `modal={false}`, draw their
  backdrop themselves (`DialogContent backdrop` — inside the dialogue's own portal, under the
  content; a separate portal landed on top of it and blurred the dialogue) and keep open on an
  outside click (`keepOpenOutside`). Switching `modal` remounts Radix's content: harmless for the
  hinge (its state is above the content); the own-item dialogue renders the tile's photo before
  the card step and brings the turntable back after it.
- One payment per attempt (React's development double-mount would make two orders), a new one
  on "try again"; a form not ready in 20 s says so; on `localhost` a note says where to open
  the app instead (below).
- The form's "I accept the terms" links to `/terms` (`offerta_url`); `methods: ['card']`, Google
  Pay always, Apple Pay on https only.

## Local development and testing

- **Flitt refuses to serve its form to a page on `localhost` or `127.0.0.1`**: its CDN answers the
  gateway iframe (`/latest/checkout-v2/index.html?origin=…`) with a 403, and the form spins for
  ever. Any other name works — **open the app at `http://renovate.localhost:3000`** (browsers
  resolve every `*.localhost` to the machine; no hosts file). The live site is unaffected. Sign in
  again on that host (cookies are per host).
- **Apple Pay on http**: Flitt's SDK always loads Apple's SDK, which throws "Trying to start an
  Apple Pay session from an insecure document" off https. Off https `FlittCheckout` puts an inert
  `text/plain` script with Apple's URL in the page first; Flitt skips a wallet script the page
  already has and finds no Apple Pay. Nothing changes on https.
- **Sandbox**: without `FLITT_MERCHANT_ID` / `FLITT_SECRET_KEY` the platform uses Flitt's public
  test merchant (1549901, key `test`). Nothing is charged; the form shows "test mode" and fills
  in a test card. Cards (`api/testing.md`): **4444 5555 6666 1111** (approve, 3-D Secure — the
  bank emulator's "Continue"), 4444 5555 1111 6666 (approve, no 3DS), 4444 1111 6666 5555
  (decline, 3DS), 4444 1111 5555 6666 (decline, no 3DS); any expiry and CVV.
- No callback reaches a developer's machine: the status check settles every payment there.
- Headless Chrome works (Playwright `channel: 'chrome'`); cross-origin iframes need
  `--disable-features=IsolateOrigins,site-per-process` for their requests to show.

## Configuration

`FLITT_MERCHANT_ID`, `FLITT_SECRET_KEY` (both or neither — `lib/env.ts` refuses half a pair),
`FLITT_TEST_MODE` (`true` until Flitt has switched the merchant live; the test merchant is never
live). The rows record `testMode`. Content Security Policy (`next.config.mjs`): pay.flitt.com for
scripts, styles, fonts and requests; Google Pay's and Apple Pay's hosts; **`frame-src https:` and
`form-action https:`** — 3-D Secure is any bank's page, posted from our document into an iframe;
`Permissions-Policy: payment=(self "https://pay.flitt.com" "https://pay.google.com")`.

## Admin

- **`/admin/settings`**: the plans' prices (a month and a year of each) and, under "card
  payments", the own item's and the render's prices and the bank commission, with a month of
  Professional worked out on a card ("{fee} + {bank} = {total}").
- **`/admin/users/[id]` → plan**: grant a plan for some months at no charge, or end every
  subscription ([subscriptions.md](subscriptions.md)).
- **`/admin/payments` (Transactions, its own section — admin only)**: every payment — order
  (id and Flitt's order id), the user (#id, name, e-mail), what for (calculation / design fee with
  the project, own item with the item or "paid, not uploaded yet"), the card (masked, type,
  method), charged (fee + commission), **actual amount**, **reversal amount**, status (+ test),
  **Flitt's order time** and ours. Filters in the URL (search by order id, e-mail, card, RRN,
  Flitt payment id, project id; status; purpose; test/live; dates); the line above sums the
  approved ones of the filter: charged, of which bank commission, returned.
- **`/admin/payments/[id]`**: every column, and **every answer Flitt gave** — each callback and
  status check whole (`payment_events.payload`: all of Flitt's parameters as received, less the
  signing hint, `additional_info` decoded), with its signature verdict and time.

## What a card-taking site must show

Flitt's docs list no website requirements (its FAQ: a site is not even mandatory; "an active TBC
bank account is required"); what Georgian acquirers and the card schemes review — and what is
on the site now — is: terms of service with the paid
services, prices in GEL, payment and delivery of the service; a privacy policy covering card
data; a refund policy; the legal entity's name, identification code and legal address with a
phone and an e-mail; the card schemes' marks and a secure-payment note. On the site:
`/terms` (10 sections), `/privacy` (7, "payment data" among them), **`/refund`** (6), the footer's
"secure card payments — Flitt" with Visa, Mastercard, Apple Pay and Google Pay (Flitt's own
artwork, `public/payments/`, viewBoxes trimmed), the refund link, and the company line in the
footer and on `/contact`. **The company's name, code and address are placeholders** —
`footer.company_name`, `company_id`, `legal_address` in `lib/i18n/{ka,en,ru}.ts` (`lib/legal.ts`
fills them into the pages); the phone and e-mail in `footer` too.

## Going live

1. A merchant at portal.flitt.com (needs a TBC business account); its site URL; its merchant id and
   payment key (Technical settings) into `FLITT_MERCHANT_ID` / `FLITT_SECRET_KEY` on the server.
2. The company details in the three dictionaries; the legal texts reviewed by a lawyer.
3. Flitt reviews the site and switches the merchant live → `FLITT_TEST_MODE=false`.
4. `NEXT_PUBLIC_APP_URL` the public https URL (the callback); the two Flitt IPs allowed if a firewall
   sits in front.
5. Apple Pay on the web (`api/applepay-web.md`): register every domain the button shows on, ask
   Flitt support for `apple-developer-merchantid-domain-association.txt`, serve it at
   `/.well-known/apple-developer-merchantid-domain-association`, and have Flitt activate the domain
   (not done yet — until then Apple Pay simply does not appear).

## Tests

- `tests/unit/payments/flitt.test.ts` — the documented signing strings (request and callback),
  verification (tampered, other key, none), reading answers, the facts in GEL, the outcome
  against its payment (order, merchant, amount, currency, unknown status, a decline). In the
  coverage gate.
- `tests/unit/payments/service.test.ts` — settling (above), in the coverage gate with `flitt.ts`.
- `tests/unit/finance/money.test.ts` — `withBankFee`, `toTetri`.
- `tests/integration/payment-routes.test.ts` — the callback (signed / forged / form / wrapped /
  garbage), the start (401, 400, a plan at its price, an upgrade less its credit and one the
  credit covers, a lower plan refused, own item and render prices / credit / free, both
  Professional's, Flitt down → 502), an oversized callback, the status (payer,
  others, bad ids).
- `tests/unit/legal/legalSections.test.ts` — every section in three languages, the company filled in.
- Walked through on the sandbox (headless Chrome at `renovate.localhost`): a design fee and two own
  items paid through 3-D Secure, the half recorded, the design generated, the item uploaded on its
  credit, the admin pages (1 Oct 2026); Premium bought through 3-D Secure on 20 Oct 2026.

## Known gaps

- **Refunds are made in Flitt's portal**, not from the admin: there is no reversal call
  (`api/create-reversal.md`) yet; a reversal shows up through the callback or the next status.
- Subscriptions, own items and renders are not in the **revenue report** (only the halves' old
  fees are); the transactions page has them.
- **Payments that never finish** stay `created` until their payer starts the same payment again
  (then Flitt is asked, within 30 days — a subscription asks about the person's unsettled
  subscriptions of any plan); there is no scheduled sweep. Harmless and filterable,
  except one approved at Flitt whose callback failed and whose payer never comes back: the
  admin's transaction page shows it `created` until someone asks Flitt.
- **Sandbox rows look like real ones** in `project_payments` and the revenue report (the
  `payments` row says `testMode`). At go-live, delete the test payments' `project_payments`
  rows (`reference` = a `payments.order_id` with `test_mode` = 1) — those projects' halves then
  ask to be paid like any other.
- **A partial refund** stays `approved` with its `reversal_amount`; the revenue report still
  counts the half's whole fee.
- The **company details are placeholders** until the business fills them in.
- A photo own item is paid for (10 ₾) before anything turns photos into models.
- Apple Pay's domain association file is not served yet (Going live, step 5).
- Partner goods are still paid to partners directly — no split payments (`api/split.md`) yet.
