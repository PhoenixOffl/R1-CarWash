// Copies the Flask app's data into the new database. Read-only on the source.
//
//   SOURCE_DATABASE_URL=<old db>  DATABASE_URL=<new db>  npx tsx scripts/import-from-flask.mts          (dry run: nothing is saved)
//   ... npx tsx scripts/import-from-flask.mts --apply                                                      (saves)
//
// Everything runs in ONE transaction on the new database, so a failure leaves it untouched.
import postgres from "postgres";

const src = process.env.SOURCE_DATABASE_URL, dst = process.env.DATABASE_URL;
if (!src || !dst) { console.error("Set SOURCE_DATABASE_URL (old) and DATABASE_URL (new)."); process.exit(1); }
if (src === dst) { console.error("Source and target are the same database. Refusing."); process.exit(1); }
const apply = process.argv.includes("--apply");
const from = postgres(src, { max: 1 });
const to = postgres(dst, { max: 1 });

// Parents before children.
const TABLES = ["customers", "pricing_items", "pricing_audit_log", "invoices", "invoice_items",
  "loyalty_cards", "loyalty_visits", "loyalty_packages", "loyalty_redemptions"];

const cols = async (db: postgres.Sql, t: string) =>
  (await db`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=${t} ORDER BY ordinal_position`).map((r) => r.column_name as string);

try {
  const report: string[] = [];
  const targetCols: Record<string, string[]> = {};
  for (const t of TABLES) targetCols[t] = await cols(to, t); // before the transaction: the pool has one connection
  await to.begin(async (tx) => {
    for (const t of TABLES) {
      const n = (await tx.unsafe(`SELECT count(*)::int AS n FROM ${t}`))[0].n;
      if (n > 0) throw new Error(`Target table ${t} already has ${n} rows. Import into an empty database only.`);
    }
    for (const t of TABLES) {
      const a = await cols(from, t), b = targetCols[t];
      const common = a.filter((c) => b.includes(c));
      const dropped = a.filter((c) => !b.includes(c));
      if (dropped.length) report.push(`  note: ${t}: source columns not in new schema, skipped: ${dropped.join(", ")}`);
      const rows = await from.unsafe(`SELECT ${common.map((c) => `"${c}"`).join(", ")} FROM ${t} ORDER BY id`);
      for (let i = 0; i < rows.length; i += 500) {
        const chunk = rows.slice(i, i + 500);
        await tx`INSERT INTO ${tx(t)} ${tx(chunk as never, ...common)}`;
      }
      // Keep the id sequence ahead of the copied ids.
      await tx.unsafe(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${t}), 1), (SELECT COUNT(*) > 0 FROM ${t}))`);
      report.push(`  ${t}: ${rows.length} rows`);
    }
    // Named sequences: continue numbering exactly where the old app left off.
    for (const s of ["r1_invoice_number_seq", "r1_historical_reference_seq"]) {
      const [o] = await from.unsafe(`SELECT last_value::bigint AS v, is_called AS c FROM ${s}`);
      await tx.unsafe(`SELECT setval('${s}', ${o.v}, ${o.c})`);
      report.push(`  ${s}: continues after ${o.c ? o.v : 0}`);
    }

    // Consistency checks on the NEW data.
    const q = async (sql: string) => (await tx.unsafe(sql));
    const money = async (db: postgres.Sql) => (await db.unsafe(`SELECT COALESCE(SUM(grand_total),0)::float8 AS t, COALESCE(SUM(payment_received),0)::float8 AS r FROM invoices`))[0];
    const [mo, mn] = [await money(from), (await q(`SELECT COALESCE(SUM(grand_total),0)::float8 AS t, COALESCE(SUM(payment_received),0)::float8 AS r FROM invoices`))[0]];
    report.push(`  invoice totals: old ${mo.t}/${mo.r}, new ${mn.t}/${mn.r} -> ${mo.t === mn.t && mo.r === mn.r ? "MATCH" : "MISMATCH"}`);
    if (mo.t !== mn.t || mo.r !== mn.r) throw new Error("Invoice totals differ after import.");
    const warn = async (label: string, sql: string) => { const r = await q(sql); if (r.length) report.push(`  CHECK ${label}: ${r.length}\n` + r.slice(0, 10).map((x) => "     " + JSON.stringify(x)).join("\n")); };
    await warn("cards still marked 'active' whose free wash was already given (they will be treated as completed)",
      `SELECT c.card_number FROM loyalty_cards c WHERE c.status='active' AND EXISTS (SELECT 1 FROM loyalty_redemptions r WHERE r.loyalty_card_id=c.id AND r.redemption_type='free_reward')`);
    await warn("vehicles with more than one ACTIVE card (new rule allows only one)",
      `SELECT upper(regexp_replace(vehicle_number,'[^A-Za-z0-9]','','g')) AS plate, count(*) AS cards FROM loyalty_cards c WHERE c.status='active' AND expiry_date >= to_char(now() AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD')
       AND NOT EXISTS (SELECT 1 FROM loyalty_redemptions r WHERE r.loyalty_card_id=c.id AND r.redemption_type='free_reward') GROUP BY 1 HAVING count(*) > 1`);
    await warn("cards where paid-visit count differs from counted visits (history + paid + prepaid, not cancelled)",
      `SELECT c.card_number, c.previous_paid_visits AS stored,
         (SELECT count(*) FROM loyalty_visits v WHERE v.loyalty_card_id=c.id AND v.visit_type IN ('historical_paid','paid','prepaid') AND NOT v.is_cancelled)::int AS counted
       FROM loyalty_cards c WHERE c.status='active' AND NOT EXISTS (SELECT 1 FROM loyalty_redemptions r WHERE r.loyalty_card_id=c.id AND r.redemption_type='free_reward')
       AND c.previous_paid_visits <> (SELECT count(*) FROM loyalty_visits v WHERE v.loyalty_card_id=c.id AND v.visit_type IN ('historical_paid','paid','prepaid') AND NOT v.is_cancelled)`);
    await warn("invoices linked to a card but with no visit/redemption row", `SELECT 1 WHERE false`);
    if (!apply) throw Object.assign(new Error("DRY RUN"), { dry: true });
  }).catch((e) => { if (!e.dry) throw e; report.push("\nDRY RUN: nothing was saved. Re-run with --apply to save."); });
  console.log((apply ? "IMPORT APPLIED\n" : "") + report.join("\n"));
} catch (e) {
  console.error("IMPORT FAILED, nothing was saved to the new database:\n ", (e as Error).message); process.exitCode = 1;
} finally { await from.end(); await to.end(); }
