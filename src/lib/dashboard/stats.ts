import { sql } from "drizzle-orm";
import type { Db } from "@/db/client";

export interface DashboardStats {
  totalInvoices: number; totalSalesCount: number; totalSales: number; totalReceived: number; totalPending: number;
  weeklySales: number; weeklySalesCount: number; monthlySales: number; monthlySalesCount: number;
}

/** Monday of the week containing the ISO date. */
export function weekStart(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const addDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Same numbers as the Flask dashboard. Cancelled invoices and cancelled historical washes are excluded;
 *  historical washes count toward sales and money received (their amounts are price-list estimates). */
export async function dashboardStats(db: Db, today: string): Promise<DashboardStats> {
  const ws = weekStart(today), we = addDays(ws, 7), ms = today.slice(0, 8) + "01";
  const rows = await db.execute(sql`
    WITH i AS (SELECT * FROM invoices WHERE payment_status <> 'CANCELLED'),
         h AS (SELECT * FROM loyalty_visits WHERE visit_type = 'historical_paid' AND NOT is_cancelled)
    SELECT
      (SELECT count(*) FROM invoices)::int AS total_invoices,
      ((SELECT count(*) FROM i) + (SELECT count(*) FROM h))::int AS total_sales_count,
      (COALESCE((SELECT sum(grand_total) FROM i), 0) + COALESCE((SELECT sum(historical_amount) FROM h), 0))::float8 AS total_sales,
      (COALESCE((SELECT sum(payment_received) FROM i), 0) + COALESCE((SELECT sum(historical_amount) FROM h), 0))::float8 AS total_received,
      COALESCE((SELECT sum(balance_due) FROM i), 0)::float8 AS total_pending,
      (COALESCE((SELECT sum(grand_total) FROM i WHERE invoice_date >= ${ws} AND invoice_date < ${we}), 0)
        + COALESCE((SELECT sum(historical_amount) FROM h WHERE visit_date >= ${ws} AND visit_date < ${we}), 0))::float8 AS weekly_sales,
      ((SELECT count(*) FROM i WHERE invoice_date >= ${ws} AND invoice_date < ${we}) + (SELECT count(*) FROM h WHERE visit_date >= ${ws} AND visit_date < ${we}))::int AS weekly_sales_count,
      (COALESCE((SELECT sum(grand_total) FROM i WHERE invoice_date >= ${ms} AND invoice_date <= ${today}), 0)
        + COALESCE((SELECT sum(historical_amount) FROM h WHERE visit_date >= ${ms} AND visit_date <= ${today}), 0))::float8 AS monthly_sales,
      ((SELECT count(*) FROM i WHERE invoice_date >= ${ms} AND invoice_date <= ${today}) + (SELECT count(*) FROM h WHERE visit_date >= ${ms} AND visit_date <= ${today}))::int AS monthly_sales_count
  `) as unknown as Record<string, number>[];
  const r = rows[0];
  return { totalInvoices: r.total_invoices, totalSalesCount: r.total_sales_count, totalSales: r.total_sales, totalReceived: r.total_received,
    totalPending: r.total_pending, weeklySales: r.weekly_sales, weeklySalesCount: r.weekly_sales_count,
    monthlySales: r.monthly_sales, monthlySalesCount: r.monthly_sales_count };
}
