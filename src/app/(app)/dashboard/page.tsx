import { db } from "@/db/client";
import { requireSession } from "@/lib/auth/session";
import { dashboardStats } from "@/lib/dashboard/stats";
import { loyaltyStats } from "@/lib/dashboard/loyaltyStats";
import Link from "next/link";
import { isoToday } from "@/lib/loyalty/queries";

const wash = (n: number) => `${n} ${n === 1 ? "wash" : "washes"}`;
export const dynamic = "force-dynamic";
const inr = (n: number) => "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default async function DashboardPage() {
  await requireSession("admin");
  const today = isoToday();
  const s = await dashboardStats(db, today);
  const l = await loyaltyStats(db, today);
  const cards: [string, string, string?][] = [
    ["Total invoices", String(s.totalInvoices)],
    ["Total sales", inr(s.totalSales), wash(s.totalSalesCount)],
    ["Money received", inr(s.totalReceived)],
    ["Pending balance", inr(s.totalPending)],
    ["This week", inr(s.weeklySales), wash(s.weeklySalesCount)],
    ["This month", inr(s.monthlySales), wash(s.monthlySalesCount)],
  ];
  const Card = ({ k, v, sub }: { k: string; v: string; sub?: string }) => (
    <div className="r-card"><div className="r-card-title">{k}</div><div className="r-card-value" data-stat={k}>{v}</div>{sub && <small>{sub}</small>}</div>);
  return (
    <>
      <div className="r-cards">{cards.map(([k, v, sub]) => <Card key={k} k={k} v={v} sub={sub} />)}</div>
      <h2 className="r-section-title">Loyalty cards</h2>
      <div className="r-cards">{([["Active cards", l.active], ["Ready for a free wash", l.readyForFree], ["Free washes given", l.freeWashesGiven],
        ["Completed", l.completed], ["Expired", l.expired], ["Prepaid washes outstanding", l.prepaidCreditsOutstanding]] as [string, number][]).map(([k, v]) => <Card key={k} k={k} v={String(v)} />)}</div>
      <section className="r-panel"><h2>Expiring in 14 days</h2>
        {l.expiringSoon.length === 0 ? <p className="r-muted">None.</p> : <ul style={{ margin: 0, padding: 0, listStyle: "none", fontSize: 14, lineHeight: 2 }}>{l.expiringSoon.map((c) => (
          <li key={c.cardNumber}><Link href={`/loyalty/${c.cardNumber}`} style={{ fontWeight: 800, color: "#111" }}>{c.cardNumber}</Link> · {c.customer} · {c.vehicle} · {c.expiryDate}</li>))}</ul>}</section>
      <p className="r-muted" style={{ marginTop: 18, fontSize: 12 }}>Historical washes are included in sales and money received, using price-list estimates. Cancelled invoices are excluded.</p>
    </>
  );
}
