"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { CATEGORIES } from "@/lib/billing/categories";

import { submitBill } from "./actions";

interface Indicator { cardNumber: string; plan: "pay_per_wash" | "prepaid"; paidVisits: number; creditsRemaining: number; next: "paid" | "prepaid" | "free" }
interface Item { name: string; price: string }

export default function BillForm({ billToken, prices }: { billToken: string; prices: Record<string, Record<string, number>> }) {
  const catalogPrice = (c: string, n: string): number | null => prices[c]?.[n] ?? null;
  const serviceNames = (c: string) => Object.keys(prices[c] ?? {});
  const [name, setName] = useState(""); const [phone, setPhone] = useState("");
  const [plate, setPlate] = useState(""); const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [items, setItems] = useState<Item[]>([{ name: "", price: "" }]);
  const [discount, setDiscount] = useState(""); const [received, setReceived] = useState("");
  const [method, setMethod] = useState("CASH");
  const [indicator, setIndicator] = useState<Indicator | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [done, setDone] = useState<string | null>(null);
  const autoPlate = useRef<string | null>(null), autoCat = useRef<string | null>(null);

  // A typed price wins; otherwise the official price; otherwise 0 (same rule the server applies).
  const priceOf = (i: Item) => i.price !== "" ? (parseFloat(i.price) || 0) : (catalogPrice(category, i.name.trim()) ?? 0);
  const subtotal = items.reduce((s, i) => s + priceOf(i), 0);
  const disc = Math.min(parseFloat(discount) || 0, subtotal);
  const total = Math.max(subtotal - disc, 0);
  const free = indicator?.next === "free", prepaid = indicator?.next === "prepaid";

  // Customer autofill + indicator. The indicator is recomputed from the server on every change,
  // so it can never be stale: no active card means nothing is shown.
  useEffect(() => {
    const id = setTimeout(async () => {
      try {
        const q = new URLSearchParams({ phone, category, plate });
        const r = await fetch(`/api/billing-lookup?${q}`, { cache: "no-store" });
        if (!r.ok) { setIndicator(null); return; }
        const d = await r.json();
        setIndicator(d.indicator ?? null);
        if (d.customer) {
          setName((n) => n || d.customer.name);
          if (d.customer.vehicleNumber && (!plate || plate === autoPlate.current)) { autoPlate.current = d.customer.vehicleNumber; setPlate(d.customer.vehicleNumber); }
          if (d.customer.vehicleCategory && (CATEGORIES as readonly string[]).includes(d.customer.vehicleCategory) && category === (autoCat.current ?? category) && d.customer.vehicleCategory !== category) { autoCat.current = d.customer.vehicleCategory; setCategory(d.customer.vehicleCategory); }
        }
      } catch { setIndicator(null); }
    }, 250);
    return () => clearTimeout(id);
  }, [phone, category, plate]);

  function save() {
    setMsg(null);
    start(async () => {
      const res = await submitBill({
        customerName: name, customerPhone: phone, vehicleNumber: plate, vehicleCategory: category as (typeof CATEGORIES)[number],
        items: items.filter((i) => i.name.trim()).map((i) => ({ name: i.name, price: i.price === "" ? null : parseFloat(i.price) })),
        discount: parseFloat(discount) || 0, paymentReceived: prepaid || free ? 0 : (received === "" ? total : parseFloat(received) || 0),
        paymentMethod: method, billToken,
      });
      if (res.ok) { setDone(res.result.invoiceNumber); setMsg({ ok: true, text: `Saved ${res.result.invoiceNumber}` + (res.result.treatment === "free_reward" ? " (free reward wash)" : res.result.treatment === "prepaid_credit" ? " (1 prepaid credit used)" : "") }); }
      else setMsg({ ok: false, text: res.error });
    });
  }

  return (
    <div className="r-narrow" style={{ margin: "0 auto" }}>
      {indicator && (
        <div className="r-notice">
          <span data-testid="lc-indicator" className="lc-badge" style={{ marginLeft: 0, marginRight: 8 }}>LC</span>
          Card {indicator.cardNumber}: {free ? "this wash is FREE (6th wash)" : prepaid ? `1 prepaid credit will be used (${indicator.creditsRemaining} left)` : `${indicator.paidVisits} of 5 paid washes. Pay in full to count this wash`}
        </div>)}
      <label className="r-field"><span>Customer Phone</span><input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} inputMode="numeric" placeholder="Enter phone number" className="r-input" /></label>
      <label className="r-field"><span>Customer Name</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Enter customer name" className="r-input" /></label>
      <label className="r-field"><span>Vehicle Number</span><input value={plate} onChange={(e) => { autoPlate.current = null; setPlate(e.target.value.toUpperCase()); }} placeholder="Example: TN 70 AB 1234" autoCapitalize="characters" spellCheck={false} autoComplete="off" className="r-input" /></label>
      <label className="r-field"><span>Vehicle Category</span><select value={category} onChange={(e) => { autoCat.current = null; setCategory(e.target.value); }} className="r-input">{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      <datalist id="r1-services">{serviceNames(category).map((n) => <option key={n} value={n} />)}</datalist>
      <div className="r-field">
        <span className="r-label">Services</span>
        {items.map((it, i) => (
          <div key={i} className="r-service-row">
            <input placeholder="Select or type service" list="r1-services" value={it.name} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} className="r-input" />
            <input placeholder={String(catalogPrice(category, it.name.trim()) ?? "Price ₹")} aria-label="Price" inputMode="decimal" value={it.price} onChange={(e) => setItems(items.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} className="r-input r-price" />
            {items.length > 1 && <button type="button" className="r-btn r-btn-sm" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove service">Remove</button>}
          </div>))}
        <button type="button" onClick={() => setItems([...items, { name: "", price: "" }])} className="r-btn r-add">+ Add service</button>
      </div>
      <label className="r-field"><span>Payment Method</span><select value={prepaid ? "PREPAID" : free ? "LOYALTY REWARD" : method} disabled={prepaid || free} onChange={(e) => setMethod(e.target.value)} className="r-input">
        {["CASH", "UPI", "CARD"].map((m) => <option key={m}>{m}</option>)}{(prepaid || free) && <option>{prepaid ? "PREPAID" : "LOYALTY REWARD"}</option>}</select></label>
      <label className="r-field"><span>Discount (₹)</span><input value={discount} onChange={(e) => setDiscount(e.target.value)} inputMode="decimal" placeholder="Enter discount amount" className="r-input" /></label>
      <label className="r-field"><span>Payment Received (₹)</span><input value={prepaid || free ? "0" : received} placeholder={String(total)} disabled={prepaid || free} onChange={(e) => setReceived(e.target.value)} inputMode="decimal" className="r-input" /></label>
      <div className="r-total">Total: ₹{free ? 0 : total.toFixed(2)}</div>
      <button onClick={save} disabled={pending || !!done} className="r-btn r-btn-red r-btn-block">{pending ? "Saving…" : "Generate Bill"}</button>
      {msg && <p role="status" className={msg.ok ? "r-ok" : "r-bad"} style={{ marginTop: 16 }}>{msg.text}{done && <> · <button type="button" style={{ textDecoration: "underline", background: "none", border: 0, cursor: "pointer", font: "inherit", color: "inherit" }} onClick={() => window.location.reload()}>New bill</button></>}</p>}
    </div>
  );
}
