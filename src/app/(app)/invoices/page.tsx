import { and, desc, eq, ilike, or } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db/client";
import { invoices, loyaltyCards, loyaltyVisits } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

interface Row { key: string; ref: string; href: string; date: string; customer: string; vehicle: string; service: string; total: number; status: string; historical: boolean; cancelled: boolean }

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireSession();
  const q = ((await searchParams).q ?? "").trim();
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const inv = await db.select().from(invoices)
    .where(q ? or(ilike(invoices.invoiceNumber, like), ilike(invoices.customerName, like), ilike(invoices.customerPhone, like), ilike(invoices.vehicleNumber, like)) : undefined)
    .orderBy(desc(invoices.id)).limit(300);
  const hist = await db.select({ v: loyaltyVisits, c: loyaltyCards }).from(loyaltyVisits).innerJoin(loyaltyCards, eq(loyaltyCards.id, loyaltyVisits.loyaltyCardId))
    .where(and(eq(loyaltyVisits.visitType, "historical_paid"),
      q ? or(ilike(loyaltyVisits.historicalReference, like), ilike(loyaltyCards.customerName, like), ilike(loyaltyCards.customerPhone, like), ilike(loyaltyCards.vehicleNumber, like)) : undefined))
    .orderBy(desc(loyaltyVisits.id)).limit(300);
  const rows: Row[] = [
    ...inv.map((i): Row => ({ key: `i${i.id}`, ref: i.invoiceNumber, href: `/invoices/${i.invoiceNumber}`, date: i.invoiceDate, customer: i.customerName, vehicle: i.vehicleNumber,
      service: i.service, total: i.grandTotal, status: i.paymentStatus, historical: false, cancelled: i.paymentStatus === "CANCELLED" })),
    ...hist.map(({ v, c }): Row => ({ key: `h${v.id}`, ref: v.historicalReference ?? `HIST-${v.id}`, href: `/loyalty/${c.cardNumber}`, date: v.visitDate, customer: c.customerName, vehicle: c.vehicleNumber,
      service: v.serviceName, total: v.historicalAmount ?? 0, status: v.isCancelled ? "CANCELLED" : "HISTORICAL", historical: true, cancelled: v.isCancelled })),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.ref.localeCompare(a.ref)).slice(0, 300);
  return (
    <>
      <form className="r-search" style={{ display: "flex", gap: 8 }}>
        <input name="q" defaultValue={q} placeholder="Search invoice, customer, phone or vehicle..." className="r-input" />
        <button className="r-btn">Search</button>
      </form>
      <div className="r-table-wrap">
        <table className="r-table">
          <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Vehicle</th><th>Service</th><th className="amount">Total</th><th>Status</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.key} data-historical={r.historical}>
              <td data-label="Invoice">
                <Link href={r.href}>{r.ref}</Link>
                {r.historical && <span className="r-hist">HISTORICAL</span>}
              </td>
              <td data-label="Date">{r.date}</td><td data-label="Customer">{r.customer}</td><td data-label="Vehicle">{r.vehicle}</td><td data-label="Service">{r.service}</td>
              <td data-label="Total" className="amount">₹{r.total.toFixed(2)}{r.historical && <small style={{ display: "block", color: "#815600" }}>Estimated historical amount</small>}</td>
              <td data-label="Status" className="r-status">{r.cancelled ? <span className="r-bad">CANCELLED</span> : r.status}</td></tr>))}
            {rows.length === 0 && <tr className="r-empty"><td colSpan={7}>No invoices found.</td></tr>}</tbody>
        </table>
      </div>
    </>
  );
}
