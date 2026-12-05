"use client";
import { useActionState, useState } from "react";
import { login } from "./actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, undefined);
  const [show, setShow] = useState(false);
  return (
    <div className="r-login-body">
      <main className="r-login-wrap">
        <header className="r-login-brand"><span className="brand-r">R</span>1 CAR WASH<small>PREMIUM CARE, PERFECT FINISH</small></header>
        <section className="r-login-card" aria-labelledby="login-title">
          <h1 id="login-title">Welcome back</h1>
          <p className="r-login-sub">Sign in to manage your business.</p>
          {state?.error && <div role="alert" className="r-login-error">{state.error}</div>}
          <form action={action}>
            <div className="r-login-group">
              <label htmlFor="username">Username</label>
              <div className="r-login-input"><input id="username" name="username" defaultValue={state?.username} placeholder="Enter your username" autoComplete="username" required autoFocus /></div>
            </div>
            <div className="r-login-group">
              <label htmlFor="password">Password</label>
              <div className="r-login-input">
                <input id="password" name="password" type={show ? "text" : "password"} placeholder="Enter your password" autoComplete="current-password" required />
                <button type="button" className="r-login-toggle" aria-pressed={show} aria-controls="password" onClick={() => setShow((v) => !v)}>{show ? "HIDE" : "SHOW"}</button>
              </div>
            </div>
            <button type="submit" disabled={pending} className="r-login-submit">{pending ? "SIGNING IN…" : "SIGN IN →"}</button>
          </form>
          <p className="r-login-note">Authorized access only</p>
        </section>
        <p className="r-login-foot">R1 CAR WASH · HOSUR, TAMIL NADU</p>
      </main>
    </div>
  );
}
