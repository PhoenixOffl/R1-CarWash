"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { updatePrice } from "./actions";

export default function PriceEditor({ prices }: { prices: Record<string, Record<string, number>> }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const key = (c: string, n: string) => `${c}|${n}`;
  const save = (c: string, n: string) => start(async () => {
    const v = draft[key(c, n)]; const r = await updatePrice(c, n, parseFloat(v));
    setMsg({ ok: r.ok, text: r.ok ? `${n} (${c}) updated` : r.error });
    if (r.ok) { setDraft((d) => { const x = { ...d }; delete x[key(c, n)]; return x; }); router.refresh(); }
  });
  return (
    <>
      {Object.entries(prices).map(([cat, items]) => (
        <section key={cat} className="r-panel">
          <h2>{cat}</h2>
          <div className="r-table-wrap"><table className="r-table"><tbody>{Object.entries(items).map(([name, price]) => {
            const k = key(cat, name); const v = draft[k]; const dirty = v !== undefined && v !== "" && parseFloat(v) !== price;
            return (<tr key={k} data-item={k}>
              <td data-label="Service">{name}</td>
              <td data-label="Price (₹)" style={{ width: 170 }}><input aria-label={`Price for ${name} in ${cat}`} inputMode="decimal" value={v ?? String(price)} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} className="r-input" style={{ padding: "8px 10px", minHeight: 0, fontSize: 14 }} /></td>
              <td style={{ width: 90 }}>{dirty && <span className="r-actions" style={{ marginTop: 0 }}><button disabled={pending} onClick={() => save(cat, name)}>Save</button></span>}</td></tr>);
          })}</tbody></table></div>
        </section>))}
      {msg && <p role="status" className={msg.ok ? "r-ok" : "r-bad"} style={{ marginTop: 16 }}>{msg.text}</p>}
    </>
  );
}
