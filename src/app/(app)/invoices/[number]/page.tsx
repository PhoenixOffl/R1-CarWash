import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db } from "@/db/client";
import { invoiceItems, invoices } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import InvoiceActions from "./InvoiceActions";

export const dynamic = "force-dynamic";
const rs = (n: number) => `₹${Math.round(n)}`;

export default async function InvoicePage({ params }: { params: Promise<{ number: string }> }) {
  const s = await requireSession();
  const { number } = await params;
  const [inv] = await db.select().from(invoices).where(eq(invoices.invoiceNumber, number)).limit(1);
  if (!inv) notFound();
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceNumber, number));
  const cancelled = inv.paymentStatus === "CANCELLED";
  const subtotal = items.reduce((t, i) => t + i.price, 0);
  const statusClass = inv.paymentStatus === "PAID" ? "paid" : inv.paymentStatus === "UNPAID" ? "unpaid" : cancelled ? "cancelled" : "partial";
  return (
    <>
      <article className="inv">
        <div className="inv-header">
          <div>
            <h1 className="inv-name"><span className="brand-r">R</span>1 CAR WASH</h1>
            <div className="inv-sub">PREMIUM CARE, PERFECT FINISH</div>
            <div className="inv-company">
              <strong>9500651089</strong> &nbsp;•&nbsp; @r1carwash_official &nbsp;•&nbsp; <span style={{ whiteSpace: "nowrap" }}>8:00 AM – 9:00 PM</span><br />
              85/2 DINNUR, Denkanikottai Rd, Amman Nagar,<br /> Hosur, Tamil Nadu – 635 110
            </div>
          </div>
          <div className="inv-title">
            <h2>INVOICE</h2>
            <div className="inv-meta">
              <div><strong>Invoice</strong> {inv.invoiceNumber}</div>
              <div><strong>Date</strong> {inv.invoiceDate}</div>
            </div>
          </div>
        </div>

        <div className="inv-details">
          <div className="inv-card">
            <div className="inv-card-title">Bill To</div>
            <div className="inv-row"><span className="l">Customer</span><span className="v">{inv.customerName}</span></div>
            <div className="inv-row"><span className="l">Phone</span><span className="v">{inv.customerPhone || "—"}</span></div>
            <div className="inv-row"><span className="l">Vehicle</span><span className="v">{inv.vehicleCategory}</span></div>
            <div className="inv-row"><span className="l">Vehicle No.</span><span className="v">{inv.vehicleNumber || "—"}</span></div>
          </div>
          <div className="inv-card">
            <div className="inv-card-title">Payment Status</div>
            <div className="inv-row"><span className="l">Pay Mode</span><span className="v">{inv.paymentMethod}</span></div>
            <div className="inv-row"><span className="l">Paid</span><span className="v">{rs(inv.paymentReceived)}</span></div>
            <span data-testid="invoice-status" className={`inv-status ${statusClass}`}>{inv.paymentStatus}</span>
          </div>
        </div>

        <div className="inv-table-wrap">
          <table className="inv-table">
            <thead><tr><th className="c">#</th><th style={{ width: "45%" }}>Service</th><th className="rt">Rate (₹)</th><th className="c">Qty</th><th className="rt">Amount (₹)</th></tr></thead>
            <tbody>{items.map((i, n) => (
              <tr key={i.id}><td className="c">{n + 1}</td><td className="svc">{i.serviceName}</td><td className="rt">{rs(i.price)}</td><td className="c">1</td><td className="rt">{rs(i.price)}</td></tr>))}</tbody>
          </table>
        </div>

        <div className="inv-bottom">
          <div className="inv-notes"><b>Notes</b>Please check your vehicle before leaving.<br />Thank you for choosing R1 Car Wash.</div>
          <div className="inv-totals">
            <div className="inv-tr"><span>Subtotal</span><strong>{rs(subtotal)}</strong></div>
            <div className="inv-tr"><span>Discount</span><strong>{rs(inv.discount)}</strong></div>
            <div className="inv-tr grand"><span>TOTAL</span><span>{rs(inv.grandTotal)}</span></div>
            <div className="inv-tr"><span>Amount Paid</span><strong>{rs(inv.paymentReceived)}</strong></div>
            <div className="inv-tr balance"><span>BALANCE DUE</span><span>{rs(inv.balanceDue)}</span></div>
          </div>
        </div>

        <div className="inv-footer"><b>Thank you for choosing R1 Car Wash!</b><small>PREMIUM CARE • PERFECT FINISH</small></div>
      </article>
      <div className="inv-actions no-print">
        <InvoiceActions number={number} canEdit={s.role === "admin" && !cancelled} />
      </div>
    </>
  );
}
