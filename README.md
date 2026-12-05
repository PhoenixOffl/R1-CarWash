# R1 Car Wash: billing and loyalty (Next.js + TypeScript + Postgres)

Rebuild of the Flask app. Admin and billing side only; public site and booking come later.
**Nothing here touches the live Flask app or its database.**

## Rules implemented (confirmed by the owner, 2 Nov 2026)
- Active loyalty card for the customer + vehicle => the bill is always a loyalty bill (no normal billing).
- Pay-per-wash progress counts only on a fully paid wash. Prepaid uses exactly one credit (payment ignored, method PREPAID).
- 5 paid washes, the 6th is free, both plans. Historical washes count. Free wash => zero invoice, card completed, LC hidden.
- One active card per vehicle. Same customer may hold cards for different vehicles.
- Cards expire 6 months after start, or when the free wash is taken.
- LC indicator shows ONLY while a card is active (billing screen, customers list, customer details, cards list).
- Loyalty invoices are editable/cancellable (admin): the card effect is reversed and re-applied atomically.
- Staff: bill, register cards, view invoices/customers/cards. Admin: also edit/cancel, historical edits, dashboard, users.

## Where things are
- `src/lib/loyalty/rules.ts` pure rules (31 tests). `queries.ts` the one place that decides LC visibility.
- `src/lib/billing/createBill.ts` create / edit / cancel with loyalty reversal, one transaction each.
- `src/lib/loyalty/register.ts` card registration, historical washes. `src/lib/dashboard/stats.ts`. `src/lib/users/manage.ts`.
- `src/db/schema.ts` same tables/columns as Flask (data loads as-is) + `users`, `invoice_audit`, `invoices.bill_token`.
- `scripts/create-user.mts` first admin. `scripts/import-from-flask.mts` data import (dry run by default).

## Run
```
cp .env.example .env.local        # set DATABASE_URL and SESSION_SECRET (32+ chars)
npx drizzle-kit migrate           # create tables (drizzle/*.sql)
npx tsx scripts/create-user.mts admin "<password 8+>" admin "Your Name"
npm run dev
```
## Test
`npm test` runs pure tests. With a throwaway Postgres: `TEST_DATABASE_URL=postgres://... npm test`
(the integration tests TRUNCATE tables: never point this at real data).

## Import your real data (do this on a COPY first)
```
SOURCE_DATABASE_URL=<old> DATABASE_URL=<new, empty> npx tsx scripts/import-from-flask.mts          # dry run + checks
SOURCE_DATABASE_URL=<old> DATABASE_URL=<new, empty> npx tsx scripts/import-from-flask.mts --apply
```
Read the CHECK lines: cards already given a free wash, vehicles with 2 active cards, mismatched visit counts.

## Done (all tested: 125 automated tests + 7 browser suites)
Login (staff/admin, lockout after 5 wrong passwords), billing with LC indicator and price-list service picker, invoices (view/print/search),
admin edit/cancel with loyalty reversal, customers, loyalty cards (register, historical washes, edit/cancel), dashboard, users, price list + audit,
data import script, historical washes in the invoice list, loyalty summary on the dashboard. Production build and lint are clean.
Deployment and cut-over steps: `docs/DEPLOY.md`.

## Not built yet
Deployment to a host (guide written, not yet done), public website, online booking.

## Look and feel
The screens follow the old Flask app's design (Montserrat, red/black, hamburger menu, mobile bottom nav, card-style tables on phones). Shared styles live in `src/app/globals.css` (classes starting `r-`, `inv-`) and the header/nav in `src/components/Chrome.tsx`. The login page and invoice use a text wordmark. To use your logo images later, put them in `public/` and swap them into `src/app/login/page.tsx` and `src/app/(app)/invoices/[number]/page.tsx`.
