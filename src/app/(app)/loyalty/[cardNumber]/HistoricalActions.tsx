"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelHistoricalAction, editHistoricalAction } from "../actions";

export default function HistoricalActions({ reference, cardNumber, service, amount }: { reference: string; cardNumber: string; service: string; amount: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [svc, setSvc] = useState(service); const [amt, setAmt] = useState(String(amount));
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); if (r.ok) { setOpen(false); router.refresh(); } else setErr(r.error ?? "Failed"); });
  return (
    <span style={{ whiteSpace: "nowrap" }}>
      {open ? <>
        <input aria-label="Service" value={svc} onChange={(e) => setSvc(e.target.value)} className="r-input" style={{ display: "inline-block", width: 130, padding: "6px 8px", minHeight: 0, fontSize: 13 }} />
        <input aria-label="Amount" value={amt} onChange={(e) => setAmt(e.target.value)} inputMode="decimal" className="r-input" style={{ display: "inline-block", width: 80, padding: "6px 8px", minHeight: 0, fontSize: 13, marginLeft: 6 }} />
        <span className="r-actions" style={{ display: "inline-flex", marginLeft: 8 }}>
          <button disabled={pending} onClick={() => run(() => editHistoricalAction(reference, cardNumber, svc, parseFloat(amt) || 0))}>Save</button>
          <button onClick={() => setOpen(false)}>Close</button></span></> : <span className="r-actions" style={{ display: "inline-flex" }}>
        <button onClick={() => setOpen(true)}>Edit</button>
        <button disabled={pending} className="danger" onClick={() => { if (confirm(`Cancel ${reference}? It will stop counting toward the card.`)) run(() => cancelHistoricalAction(reference, cardNumber)); }}>Cancel</button></span>}
      {err && <span role="alert" className="r-bad" style={{ marginLeft: 8 }}>{err}</span>}
    </span>
  );
}
