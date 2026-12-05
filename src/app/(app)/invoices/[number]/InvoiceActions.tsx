"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { cancelInvoice } from "../actions";

export default function InvoiceActions({ number, canEdit }: { number: string; canEdit: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <>
      <button onClick={() => window.print()} className="r-btn r-btn-red">Print Invoice</button>
      <Link href="/invoices" className="r-btn r-btn-ghost">All invoices</Link>
      {canEdit && <>
        <Link href={`/invoices/${number}/edit`} className="r-btn">Edit</Link>
        <button disabled={pending} className="r-btn r-btn-red" onClick={() => {
          if (!confirm(`Cancel ${number}? The invoice is kept but marked CANCELLED, and any loyalty effect is reversed.`)) return;
          start(async () => { const r = await cancelInvoice(number); setMsg({ ok: r.ok, text: r.ok ? r.message : r.error }); });
        }}>Cancel invoice</button></>}
      {msg && <span role="status" className={msg.ok ? "r-ok" : "r-bad"}>{msg.text}</span>}
    </>
  );
}
