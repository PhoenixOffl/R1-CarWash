import { desc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { customers, invoices } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import { loadCards, showsIndicator } from "@/lib/loyalty/queries";

export const dynamic = "force-dynamic";
const label = { active: "Active", completed: "Completed", expired: "Expired", inactive: "Inactive" } as const;

export default async function CustomerDetails({ params }: { params: Promise<{ phone: string }> }) {
  await requireSession();
  const { phone } = await params;
  const [c] = await db.select().from(customers).where(eq(customers.customerPhone, phone)).limit(1);
  if (!c) notFound();
  const inv = await db.select().from(invoices).where(eq(invoices.customerPhone, phone)).orderBy(desc(invoices.id));
  const cards = await loadCards(db, [phone]);
  const anyActive = cards.some(showsIndicator);
  const spent = inv.filter((i) => i.paymentStatus !== "CANCELLED").reduce((t, i) => t + i.paymentReceived, 0);
  const visits = inv.filter((i) => i.paymentStatus !== "CANCELLED").length;
  const plates = [...new Set(inv.map((i) => i.vehicleNumber).filter(Boolean))];
  return (
    <>
      <div className="r-profile">
        <h2>{c.customerName}{anyActive && <span data-testid="lc-indicator" className="lc-badge" style={{ marginLeft: 0 }} title="Active loyalty card">LC</span>}</h2>
        <div className="r-info">
          <div className="r-info-item"><span className="r-info-label">Phone number</span><span className="r-info-value">{c.customerPhone}</span></div>
          <div className="r-info-item"><span className="r-info-label">Total visits</span><span className="r-info-value">{visits}</span></div>
          <div className="r-info-item"><span className="r-info-label">Total spent</span><span className="r-info-value r-red">₹{spent.toFixed(2)}</span></div>
        </div>
        <h3 className="r-section-title">Vehicles</h3>
        {plates.length ? <ul className="r-chips">{plates.map((v) => <li key={v}>{v}</li>)}</ul> : <p className="r-muted">No vehicles registered.</p>}
      </div>

      <section className="r-panel">
        <h2>Loyalty</h2>
        {cards.length === 0 ? <p className="r-muted">No loyalty cards.</p> : (
          <ul style={{ margin: 0, padding: 0, listStyle: "none", fontSize: 14, lineHeight: 2 }}>{cards.map((k) => (
            <li key={k.id} data-card-status={k.effective}>
              <Link href={`/loyalty/${k.cardNumber}`} style={{ fontWeight: 800, color: "#111" }}>{k.cardNumber}</Link> · {k.vehicleNumber} ({k.vehicleCategory}) · {k.plan === "prepaid" ? "Prepaid" : "Pay-per-wash"} · {label[k.effective]}
              {showsIndicator(k) && <span className="lc-badge">LC</span>}
              {showsIndicator(k) && ` · ${k.paidVisits} of 5 paid washes${k.plan === "prepaid" ? `, ${k.creditsRemaining} credits left` : ""}`}
            </li>))}</ul>)}
      </section>

      <section className="r-panel">
        <h2>Invoice History</h2>
        {inv.length === 0 ? <p className="r-muted">No invoice history found for this customer.</p> : (
          <div className="r-table-wrap"><table className="r-table">
            <thead><tr><th>Invoice</th><th>Date</th><th>Vehicle</th><th>Service</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>{inv.map((i) => (<tr key={i.id}>
              <td data-label="Invoice"><Link href={`/invoices/${i.invoiceNumber}`}>{i.invoiceNumber}</Link></td><td data-label="Date">{i.invoiceDate}</td><td data-label="Vehicle">{i.vehicleNumber || "-"}</td><td data-label="Service">{i.service}</td><td data-label="Total">₹{i.grandTotal.toFixed(2)}</td><td data-label="Status" className="r-status">{i.paymentStatus}</td></tr>))}</tbody></table></div>)}
      </section>
      <div style={{ textAlign: "center", marginTop: 25 }}><Link href="/customers" className="r-btn">← Back to Customers</Link></div>
    </>
  );
}
