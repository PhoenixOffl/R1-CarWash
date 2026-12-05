import { desc, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { loyaltyCards, loyaltyVisits } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import { loadCards, showsIndicator } from "@/lib/loyalty/queries";
import HistoricalActions from "./HistoricalActions";

export const dynamic = "force-dynamic";
const label = { active: "Active", completed: "Completed", expired: "Expired", inactive: "Inactive" } as const;

export default async function CardPage({ params }: { params: Promise<{ cardNumber: string }> }) {
  const s = await requireSession();
  const { cardNumber } = await params;
  const [row] = await db.select().from(loyaltyCards).where(eq(loyaltyCards.cardNumber, cardNumber.toUpperCase())).limit(1);
  if (!row) notFound();
  const card = (await loadCards(db, [row.customerPhone])).find((c) => c.id === row.id)!;
  const visits = await db.select().from(loyaltyVisits).where(eq(loyaltyVisits.loyaltyCardId, row.id)).orderBy(desc(loyaltyVisits.visitDate), desc(loyaltyVisits.id));
  return (
    <>
      <div className="r-profile">
        <h2>{row.cardNumber}{showsIndicator(card) && <span data-testid="lc-indicator" className="lc-badge" style={{ marginLeft: 0 }}>LC</span>}
          <span data-testid="card-status" className="r-muted" style={{ fontSize: 14, fontWeight: 700 }}>{label[card.effective]}</span></h2>
        <div className="r-info">
          <div className="r-info-item"><span className="r-info-label">Customer</span><span className="r-info-value">{row.customerName}<small style={{ display: "block", fontWeight: 600, color: "#777" }}>{row.customerPhone}</small></span></div>
          <div className="r-info-item"><span className="r-info-label">Vehicle</span><span className="r-info-value">{row.vehicleNumber}<small style={{ display: "block", fontWeight: 600, color: "#777" }}>{row.vehicleCategory}</small></span></div>
          <div className="r-info-item"><span className="r-info-label">Plan</span><span className="r-info-value">{row.planType === "prepaid" ? "Prepaid" : "Pay-per-wash"}</span></div>
          <div className="r-info-item"><span className="r-info-label">Valid</span><span className="r-info-value" style={{ fontSize: 15 }}>{row.startDate} to {row.expiryDate}</span></div>
          {card.effective === "active" && <div className="r-info-item"><span className="r-info-label">Progress</span><span className="r-info-value r-red">{card.paidVisits} of 5{card.plan === "prepaid" ? ` · ${card.creditsRemaining} left` : ""}</span></div>}
        </div>
        {row.historyNotes && <p className="r-muted" style={{ whiteSpace: "pre-line", marginTop: 16 }}>{row.historyNotes}</p>}
      </div>
      <section className="r-panel">
        <h2>Washes</h2>
        <div className="r-table-wrap"><table className="r-table">
          <thead><tr><th>Date</th><th>Type</th><th>Service</th><th>Reference</th><th>Amount</th><th /></tr></thead>
          <tbody>{visits.map((v) => (
            <tr key={v.id} style={v.isCancelled ? { opacity: .5, textDecoration: "line-through" } : undefined}>
              <td data-label="Date">{v.visitDate}</td><td data-label="Type">{v.visitType.replace("_", " ")}</td><td data-label="Service">{v.serviceName}</td>
              <td data-label="Reference">{v.invoiceNumber ?? v.historicalReference}</td><td data-label="Amount">{v.historicalAmount != null ? `₹${v.historicalAmount.toFixed(2)}` : ""}</td>
              <td>{s.role === "admin" && v.visitType === "historical_paid" && !v.isCancelled && v.historicalReference &&
                <HistoricalActions reference={v.historicalReference} cardNumber={row.cardNumber} service={v.serviceName} amount={v.historicalAmount ?? 0} />}</td></tr>))}
            {visits.length === 0 && <tr className="r-empty"><td colSpan={6}>No washes yet.</td></tr>}</tbody></table></div>
      </section>
    </>
  );
}
