# Deploying the new R1 app (and switching over from Flask)

Keep the Flask app running for real billing until the last step. Nothing below changes it.

## 1. Create a NEW Neon database (do not reuse the Flask one)
Neon dashboard > create a new project or a new branch/database called `r1-new`. You will have two connection strings:
- **Direct** (no `-pooler` in the host): use for migrations and the import.
- **Pooled** (`-pooler` in the host): use for the running app.

## 2. Create the tables
```
DATABASE_URL="<direct string>" npx drizzle-kit migrate
```
(applies `drizzle/0000_init.sql`, `0001_invoice_audit.sql`, `0002_login_failures.sql`)

## 3. First admin
```
DATABASE_URL="<direct string>" npx tsx scripts/create-user.mts admin "<a strong password, 8+ chars>" admin "Your Name"
```

## 4. Rehearse the data import on a COPY
In Neon, make a branch of your live Flask database (a copy, never the live one). Then:
```
SOURCE_DATABASE_URL="<copy of old>" DATABASE_URL="<direct new>" npx tsx scripts/import-from-flask.mts
```
Read the CHECK lines (cards already given a free wash, vehicles with two active cards, mismatched visit counts) and fix the data in the
OLD copy or decide what to do, then repeat. When it looks right it is safe to run with `--apply` against the empty new database.
To redo a rehearsal, reset the new database (drop and recreate the branch, re-run steps 2 and 3).

## 5. Host the app (Vercel is the simplest; any Node host works)
Environment variables (Production):
- `DATABASE_URL` = the **pooled** Neon string
- `SESSION_SECRET` = a random string, 32+ characters (`openssl rand -base64 48`). Changing it signs everyone out.
Build command `npm run build`, start `npm start`. Put it behind HTTPS (Vercel does this).

## 6. Cut over (do this when the shop is closed)
1. Stop billing in Flask. Note the last invoice number.
2. Fresh new database (steps 2 and 3), then final import: `... import-from-flask.mts --apply` using the **live** Flask database as the source.
3. Check: invoice count and totals match (the script prints MATCH), open a few customers and cards, bill one test wash and cancel it.
4. Share the new address with staff and create their logins in Users. Keep Flask read-only for a week as a fallback.
Invoice numbers continue from where Flask stopped (R1-00000N+1).

## Backups and safety
- Neon keeps point-in-time history; also export a copy regularly (`pg_dump "<direct string>" > backup.sql`).
- Never commit `.env*` files. Rotate the database password and SESSION_SECRET if either was ever shared.
- Do not run the automated tests against real data: they TRUNCATE tables. Only use `TEST_DATABASE_URL` with a throwaway database.
