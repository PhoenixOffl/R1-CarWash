"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { editInvoice } from "../../actions";

export default function EditForm(p: { number: string; name: string; method: string; received: number; discount: number; items: { name: string; price: string }[]; loyalty: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(p.name);
  const [items, setItems] = useState(p.items);
  const [discount, setDiscount] = useState(String(p.discount));
  const [received, setReceived] = useState(String(p.received));
  const [method, setMethod] = useState(["CASH", "UPI", "CARD"].includes(p.method) ? p.method : "CASH");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await editInvoice(p.number, { customerName: name, discount: parseFloat(discount) || 0, paymentReceived: parseFloat(received) || 0,
      paymentMethod: method, items: items.filter((i) => i.name.trim()).map((i) => ({ name: i.name, price: i.price === "" ? null : parseFloat(i.price) })) });
    setMsg({ ok: r.ok, text: r.ok ? r.message : r.error });
    if (r.ok) router.push(`/invoices/${p.number}`);
  });
  return (
    <div className="r-narrow" style={{ margin: "0 auto" }}>
      {p.loyalty && <div className="r-notice">This is a loyalty invoice. Saving re-checks the card, so the card&apos;s progress and credits stay correct.</div>}
      <label className="r-field"><span>Invoice Number</span><input value={p.number} readOnly className="r-input" /></label>
      <label className="r-field"><span>Customer Name</span><input value={name} onChange={(e) => setName(e.target.value)} className="r-input" /></label>
      <div className="r-field"><span className="r-label">Services and Prices</span>
        {items.map((it, i) => (
          <div key={i} className="r-service-row">
            <input aria-label="Service" value={it.name} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} className="r-input" />
            <input aria-label="Price" inputMode="decimal" value={it.price} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} className="r-input r-price" />
            {items.length > 1 && <button type="button" className="r-btn r-btn-sm" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove service">Remove</button>}
          </div>))}
        <button type="button" onClick={() => setItems([...items, { name: "", price: "" }])} className="r-btn r-add">+ Add service</button></div>
      <label className="r-field"><span>Discount (₹)</span><input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" className="r-input" /></label>
      <label className="r-field"><span>Payment Received (₹)</span><input value={received} onChange={(e) => setReceived(e.target.value)} inputMode="decimal" className="r-input" /></label>
      <label className="r-field"><span>Payment Method</span><select value={method} onChange={(e) => setMethod(e.target.value)} className="r-input">{["CASH", "UPI", "CARD"].map((m) => <option key={m}>{m}</option>)}</select></label>
      {msg && !msg.ok && <div role="alert" className="r-error">{msg.text}</div>}
      <div className="r-grid2" style={{ gap: 12 }}>
        <button onClick={save} disabled={pending} className="r-btn r-btn-red r-btn-block">{pending ? "Saving…" : "Save Changes"}</button>
        <button type="button" onClick={() => router.push(`/invoices/${p.number}`)} className="r-btn r-btn-ghost r-btn-block">Cancel</button>
      </div>
    </div>
  );
}
