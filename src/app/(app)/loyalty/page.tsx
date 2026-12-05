import { desc, ilike, or } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db/client";
import { loyaltyCards } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import { loadCards, showsIndicator } from "@/lib/loyalty/queries";

export const dynamic = "force-dynamic";
const label = { active: "Active", completed: "Completed", expired: "Expired", inactive: "Inactive" } as const;

export default async function LoyaltyPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireSession();
  const q = ((await searchParams).q ?? "").trim();
  const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
  const rows = await db.select({ phone: loyaltyCards.customerPhone, id: loyaltyCards.id }).from(loyaltyCards)
    .where(q ? or(ilike(loyaltyCards.cardNumber, like), ilike(loyaltyCards.customerName, like), ilike(loyaltyCards.customerPhone, like), ilike(loyaltyCards.vehicleNumber, like)) : undefined)
    .orderBy(desc(loyaltyCards.id)).limit(300);
  const ids = new Set(rows.map((r) => r.id));
  const cards = (await loadCards(db, [...new Set(rows.map((r) => r.phone))])).filter((c) => ids.has(c.id)).sort((a, b) => b.id - a.id);
  const names = new Map((await db.select({ id: loyaltyCards.id, n: loyaltyCards.customerName }).from(loyaltyCards)).map((r) => [r.id, r.n]));
  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 20 }}>
        <form style={{ display: "flex", gap: 8, flex: 1, minWidth: 220 }}><input name="q" defaultValue={q} placeholder="Search card, name, phone or vehicle..." className="r-input" /><button className="r-btn">Search</button></form>
        <Link href="/loyalty/register" className="r-btn r-btn-red">+ Register card</Link>
      </div>
      <div className="r-table-wrap">
        <table className="r-table">
          <thead><tr><th>Card</th><th>Customer</th><th>Vehicle</th><th>Plan</th><th>Progress</th><th>Valid until</th><th>Status</th></tr></thead>
          <tbody>{cards.map((c) => (
            <tr key={c.id}>
              <td data-label="Card"><Link href={`/loyalty/${c.cardNumber}`}>{c.cardNumber}</Link>
                {showsIndicator(c) && <span data-testid="lc-indicator" className="lc-badge" title="Active loyalty card">LC</span>}</td>
              <td data-label="Customer">{names.get(c.id)}</td><td data-label="Vehicle">{c.vehicleNumber}</td><td data-label="Plan">{c.plan === "prepaid" ? "Prepaid" : "Pay-per-wash"}</td>
              <td data-label="Progress">{c.effective === "active" ? `${c.paidVisits} of 5${c.plan === "prepaid" ? ` · ${c.creditsRemaining} credits` : ""}` : "–"}</td>
              <td data-label="Valid until">{c.expiryDate}</td><td data-label="Status" className="r-status">{label[c.effective]}</td></tr>))}
            {cards.length === 0 && <tr className="r-empty"><td colSpan={7}>No cards found.</td></tr>}</tbody>
        </table>
      </div>
    </>
  );
}
