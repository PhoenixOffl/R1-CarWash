import { desc } from "drizzle-orm";
import { db } from "@/db/client";
import { pricingAuditLog } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import { getPriceList } from "@/lib/pricing/priceList";
import PriceEditor from "./PriceEditor";

export const dynamic = "force-dynamic";
export default async function PricingPage() {
  await requireSession("admin");
  const prices = await getPriceList(db);
  const log = await db.select().from(pricingAuditLog).orderBy(desc(pricingAuditLog.id)).limit(30);
  return (
    <>
      <p className="r-muted" style={{ marginBottom: 6 }}>Changes apply to new bills. Existing invoices and recorded historical washes keep their amounts.</p>
      <PriceEditor prices={prices} />
      <section className="r-panel">
        <h2>Recent changes</h2>
        <div className="r-table-wrap"><table className="r-table"><thead><tr><th>When</th><th>Category</th><th>Service</th><th>Old</th><th>New</th><th>By</th></tr></thead>
          <tbody>{log.map((l) => <tr key={l.id}><td data-label="When">{l.changedAt.toISOString().slice(0, 16).replace("T", " ")}</td><td data-label="Category">{l.vehicleCategory}</td><td data-label="Service">{l.itemName}</td><td data-label="Old">₹{l.oldSellingPrice}</td><td data-label="New">₹{l.newSellingPrice}</td><td data-label="By">{l.changedBy}</td></tr>)}
            {log.length === 0 && <tr className="r-empty"><td colSpan={6}>No changes yet.</td></tr>}</tbody></table></div>
      </section>
    </>
  );
}
