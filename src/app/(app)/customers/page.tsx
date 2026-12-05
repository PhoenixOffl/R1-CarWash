import { desc, ilike, or, sql } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db/client";
import { customers, invoices } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import { loadCards, showsIndicator } from "@/lib/loyalty/queries";

export const dynamic = "force-dynamic";

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireSession();
  const q = ((await searchParams).q ?? "").trim();
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const rows = await db.select({
    phone: customers.customerPhone, name: customers.customerName,
    visits: sql<number>`count(${invoices.id}) filter (where ${invoices.paymentStatus} <> 'CANCELLED')`.mapWith(Number),
    spent: sql<number>`coalesce(sum(${invoices.paymentReceived}) filter (where ${invoices.paymentStatus} <> 'CANCELLED'), 0)`.mapWith(Number),
  }).from(customers).leftJoin(invoices, sql`${invoices.customerPhone} = ${customers.customerPhone}`)
    .where(q ? or(ilike(customers.customerName, like), ilike(customers.customerPhone, like)) : undefined)
    .groupBy(customers.id).orderBy(desc(customers.id)).limit(200);
  // LC badge only for customers with at least one ACTIVE card.
  const active = new Set((await loadCards(db, rows.map((r) => r.phone))).filter(showsIndicator).map((c) => c.customerPhone));
  return (
    <>
      <form className="r-search" style={{ display: "flex", gap: 8 }}>
        <input name="q" defaultValue={q} placeholder="Search customer name or phone..." className="r-input" />
        <button className="r-btn">Search</button>
      </form>
      <div className="r-table-wrap">
        <table className="r-table">
          <thead><tr><th>Customer Name</th><th>Phone</th><th>Total Visits</th><th>Total Spent</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.phone}>
              <td data-label="Customer"><Link href={`/customers/${r.phone}`}>{r.name}</Link>
                {active.has(r.phone) && <span data-testid="lc-indicator" className="lc-badge" title="Active loyalty card">LC</span>}</td>
              <td data-label="Phone">{r.phone}</td><td data-label="Total Visits">{r.visits}</td><td data-label="Total Spent">₹{r.spent.toFixed(2)}</td></tr>))}
            {rows.length === 0 && <tr className="r-empty"><td colSpan={4}>No customers found.</td></tr>}</tbody>
        </table>
      </div>
    </>
  );
}
