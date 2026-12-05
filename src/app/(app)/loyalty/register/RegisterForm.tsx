"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CATEGORIES } from "@/lib/billing/categories";
import { serviceNames } from "@/lib/pricing/catalog";
import { expiryFromStart } from "@/lib/loyalty/rules";
import { registerCardAction } from "../actions";

const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
interface V { date: string; vehicleCategory: string; serviceName: string }

export default function RegisterForm() {
  const router = useRouter();
  const [f, setF] = useState({ customerName: "", customerPhone: "", cardNumber: "", vehicleNumber: "", vehicleCategory: CATEGORIES[0] as string,
    planType: "pay_per_wash", registrationType: "new", startDate: todayIso(), expiryDate: expiryFromStart(todayIso()), credits: "5", rewardDone: false, notes: "" });
  const [visits, setVisits] = useState<V[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }));
  const isNew = f.registrationType === "new";

  function setType(t: string) {
    set("registrationType", t);
    if (t === "new") { setVisits([]); setF((p) => ({ ...p, registrationType: t, startDate: todayIso(), expiryDate: expiryFromStart(todayIso()), credits: "5", rewardDone: false })); }
  }
  const submit = () => start(async () => {
    setErr(null);
    const r = await registerCardAction({
      customerName: f.customerName, customerPhone: f.customerPhone, cardNumber: f.cardNumber, vehicleNumber: f.vehicleNumber,
      vehicleCategory: f.vehicleCategory as (typeof CATEGORIES)[number], planType: f.planType as "prepaid", registrationType: f.registrationType as "new",
      startDate: f.startDate, expiryDate: f.expiryDate, prepaidCreditsRemaining: parseInt(f.credits, 10) || 0, historicalRewardRedeemed: f.rewardDone,
      historyNotes: f.notes, visits: visits.map((v) => ({ date: v.date, vehicleCategory: v.vehicleCategory as (typeof CATEGORIES)[number], serviceName: v.serviceName })),
    });
    if (r.ok) router.push(`/loyalty/${r.cardNumber}`); else setErr(r.error);
  });

  return (
    <div className="r-narrow" style={{ margin: "0 auto" }}>
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", marginBottom: 20, fontWeight: 600, fontSize: 14 }}>
        {["new", "existing"].map((t) => <label key={t}><input type="radio" name="rt" checked={f.registrationType === t} onChange={() => setType(t)} /> {t === "new" ? "New card" : "Existing card (with history)"}</label>)}
      </div>
      <div className="r-grid2">
        <label className="r-field"><span>Customer name</span><input value={f.customerName} onChange={(e) => set("customerName", e.target.value)} className="r-input" /></label>
        <label className="r-field"><span>Phone</span><input value={f.customerPhone} inputMode="numeric" onChange={(e) => set("customerPhone", e.target.value.replace(/\D/g, "").slice(0, 10))} className="r-input" /></label>
        <label className="r-field"><span>Card number</span><input value={f.cardNumber} onChange={(e) => set("cardNumber", e.target.value.toUpperCase())} className="r-input" /></label>
        <label className="r-field"><span>Vehicle number</span><input value={f.vehicleNumber} onChange={(e) => set("vehicleNumber", e.target.value.toUpperCase())} className="r-input" /></label>
        <label className="r-field"><span>Vehicle category</span><select value={f.vehicleCategory} onChange={(e) => set("vehicleCategory", e.target.value)} className="r-input">{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="r-field"><span>Plan</span><select value={f.planType} onChange={(e) => set("planType", e.target.value)} className="r-input"><option value="pay_per_wash">Pay-per-wash</option><option value="prepaid">Prepaid</option></select></label>
        <label className="r-field"><span>Start date</span><input type="date" value={f.startDate} disabled={isNew} onChange={(e) => set("startDate", e.target.value)} className="r-input" /></label>
        <label className="r-field"><span>Expiry date</span><input type="date" value={f.expiryDate} disabled={isNew} onChange={(e) => set("expiryDate", e.target.value)} className="r-input" /></label>
        {f.planType === "prepaid" && <label className="r-field"><span>Prepaid washes remaining (0 to 5)</span><input value={f.credits} disabled={isNew} inputMode="numeric" onChange={(e) => set("credits", e.target.value)} className="r-input" /></label>}
      </div>
      {isNew && <p className="r-muted" style={{ marginBottom: 18, fontSize: 12 }}>New cards start today and expire six months later.</p>}
      {!isNew && (
        <fieldset style={{ border: "1px solid #ddd", borderRadius: 8, padding: 14, marginBottom: 20 }}>
          <legend style={{ fontWeight: 700, padding: "0 6px" }}>Previous paid washes (up to 5)</legend>
          {visits.map((v, i) => (
            <div key={i} className="r-service-row" style={{ flexWrap: "wrap" }}>
              <input type="date" aria-label="Wash date" value={v.date} onChange={(e) => setVisits(visits.map((x, j) => j === i ? { ...x, date: e.target.value } : x))} className="r-input" style={{ width: "auto", flex: 1, minWidth: 130 }} />
              <select aria-label="Wash category" value={v.vehicleCategory} onChange={(e) => setVisits(visits.map((x, j) => j === i ? { ...x, vehicleCategory: e.target.value, serviceName: serviceNames(e.target.value)[0] } : x))} className="r-input" style={{ width: "auto", flex: 1, minWidth: 130 }}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
              <select aria-label="Wash service" value={v.serviceName} onChange={(e) => setVisits(visits.map((x, j) => j === i ? { ...x, serviceName: e.target.value } : x))} className="r-input" style={{ width: "auto", flex: 1, minWidth: 130 }}>{serviceNames(v.vehicleCategory).map((s) => <option key={s}>{s}</option>)}</select>
              <button type="button" className="r-btn r-btn-sm" aria-label="Remove wash" onClick={() => setVisits(visits.filter((_, j) => j !== i))}>Remove</button>
            </div>))}
          {visits.length < 5 && <button type="button" className="r-btn r-add" style={{ marginBottom: 14 }} onClick={() => setVisits([...visits, { date: "", vehicleCategory: f.vehicleCategory, serviceName: serviceNames(f.vehicleCategory)[0] }])}>+ Add previous wash</button>}
          <label style={{ display: "block", fontSize: 14, margin: "8px 0 14px" }}><input type="checkbox" checked={f.rewardDone} onChange={(e) => set("rewardDone", e.target.checked)} /> The free wash was already given (needs 5 previous washes). This card will be saved as completed.</label>
          <label className="r-field"><span>Notes</span><input value={f.notes} onChange={(e) => set("notes", e.target.value)} className="r-input" /></label>
        </fieldset>)}
      {err && <div role="alert" className="r-error">{err}</div>}
      <button onClick={submit} disabled={pending} className="r-btn r-btn-red r-btn-block">{pending ? "Saving…" : "Register card"}</button>
    </div>
  );
}
