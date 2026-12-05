"use client";
import { useState, useTransition } from "react";
import { addUser, changeRole, resetUserPassword, toggleUser } from "./actions";

interface Row { id: number; username: string; displayName: string; role: "staff" | "admin"; isActive: boolean }
export default function UsersManager({ me, rows }: { me: number; rows: Row[] }) {
  const [f, setF] = useState({ username: "", displayName: "", password: "", role: "staff" as "staff" | "admin" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, okText: string, after?: () => void) => start(async () => {
    const r = await fn(); setMsg({ ok: r.ok, text: r.ok ? okText : r.error ?? "Failed" }); if (r.ok) after?.();
  });
  return (
    <>
      <div className="r-table-wrap">
        <table className="r-table">
          <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((u) => (
            <tr key={u.id} data-user={u.username}>
              <td data-label="Name">{u.displayName}{u.id === me && " (you)"}</td><td data-label="Username">{u.username}</td>
              <td data-label="Role"><select aria-label={`Role for ${u.username}`} value={u.role} disabled={pending} onChange={(e) => run(() => changeRole(u.id, e.target.value as "staff" | "admin"), "Role updated")} className="r-input" style={{ width: "auto", display: "inline-block", padding: "6px 8px", minHeight: 0, fontSize: 14 }}>
                <option value="staff">staff</option><option value="admin">admin</option></select></td>
              <td data-label="Status" className="r-status">{u.isActive ? "Active" : "Deactivated"}</td>
              <td><span className="r-actions" style={{ marginTop: 0 }}>
                <button disabled={pending} onClick={() => { const p = prompt(`New password for ${u.username} (8+ characters):`); if (p) run(() => resetUserPassword(u.id, p), "Password changed"); }}>Reset password</button>
                <button className={u.isActive ? "danger" : ""} disabled={pending} onClick={() => run(() => toggleUser(u.id, !u.isActive), u.isActive ? "User deactivated" : "User reactivated")}>{u.isActive ? "Deactivate" : "Reactivate"}</button></span></td></tr>))}</tbody>
        </table>
      </div>
      <form className="r-panel" onSubmit={(e) => { e.preventDefault(); run(() => addUser(f), "User added", () => setF({ username: "", displayName: "", password: "", role: "staff" })); }}>
        <h2>Add user</h2>
        <div className="r-grid2">
          <label className="r-field"><span>Name</span><input aria-label="Display name" placeholder="Name" value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} className="r-input" /></label>
          <label className="r-field"><span>Username</span><input aria-label="Username" placeholder="Username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} className="r-input" /></label>
          <label className="r-field"><span>Password</span><input aria-label="Password" type="password" placeholder="8+ characters" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className="r-input" /></label>
          <label className="r-field"><span>Role</span><select aria-label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as "staff" | "admin" })} className="r-input"><option value="staff">Staff</option><option value="admin">Admin</option></select></label>
        </div>
        <button disabled={pending} className="r-btn r-btn-red r-btn-block">Add user</button>
      </form>
      {msg && <p role="status" className={msg.ok ? "r-ok" : "r-bad"} style={{ marginTop: 16 }}>{msg.text}</p>}
    </>
  );
}
