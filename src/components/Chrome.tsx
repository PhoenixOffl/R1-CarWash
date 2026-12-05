"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export interface NavLink { href: string; label: string; icon: string; short?: string }

function isActive(path: string, href: string) {
  if (href === "/") return path === "/";
  return path === href || path.startsWith(href + "/");
}

const TITLES: [string, string][] = [
  ["/invoices", "INVOICE HISTORY"], ["/customers", "CUSTOMERS"], ["/loyalty/register", "LOYALTY — REGISTER"],
  ["/loyalty", "LOYALTY"], ["/dashboard", "DASHBOARD"], ["/pricing", "PRICE LIST"], ["/users", "USERS"],
];
function titleFor(path: string) {
  if (path === "/") return "NEW INVOICE";
  if (/^\/invoices\/[^/]+\/edit/.test(path)) return "EDIT INVOICE";
  if (/^\/invoices\/[^/]+/.test(path)) return "INVOICE";
  if (/^\/customers\/[^/]+/.test(path)) return "CUSTOMER DETAILS";
  if (/^\/loyalty\/(?!register)[^/]+/.test(path)) return "LOYALTY CARD";
  return TITLES.find(([p]) => isActive(path, p))?.[1] ?? "";
}

export function DesktopNav({ links }: { links: NavLink[] }) {
  const path = usePathname();
  return (
    <nav className="r-navbar" aria-label="Main navigation">
      {links.map((l) => <Link key={l.href} href={l.href} className={isActive(path, l.href) ? "active" : ""}>{l.label}</Link>)}
    </nav>
  );
}

export function MobileNav({ links }: { links: NavLink[] }) {
  const path = usePathname();
  return (
    <nav className="r-mobile-nav" aria-label="Main navigation">
      {links.map((l) => (
        <Link key={l.href} href={l.href} className={isActive(path, l.href) ? "active" : ""}>
          <span className="nav-icon" aria-hidden="true">{l.icon}</span><span className="nav-label">{l.short ?? l.label}</span>
        </Link>))}
    </nav>
  );
}

export function PageHeader({ links, who, logout }: { links: NavLink[]; who: string; logout: () => void | Promise<void> }) {
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path; // closes by itself when the page changes
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenAt((cur) => ((typeof v === "function" ? v(cur === path) : v) ? path : null));
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpenAt(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpenAt(null); btn.current?.focus(); } };
    document.addEventListener("click", click); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("click", click); document.removeEventListener("keydown", key); };
  }, [open]);
  const title = titleFor(path);
  return (
    <header className="r-header">
      <h1 className="r-brand"><span className="brand-r">R</span><span className="brand-one">1</span> <span className="brand-name">CAR WASH</span>{title && <> — {title}</>}</h1>
      <div className="r-menu-wrap" ref={wrap}>
        <button ref={btn} type="button" className="r-menu-button" aria-label={open ? "Close navigation menu" : "Open navigation menu"} aria-expanded={open} aria-controls="r1-menu" onClick={() => setOpen((o) => !o)}>
          <span className="menu-line" /><span className="menu-line" /><span className="menu-line" />
        </button>
        <div className={"r-menu" + (open ? " open" : "")} id="r1-menu">
          <div className="menu-who">{who}</div>
          {links.map((l) => <Link key={l.href} href={l.href}><span className="menu-item-icon" aria-hidden="true">{l.icon}</span><span>{l.label}</span></Link>)}
          <div className="r-menu-divider" />
          <form action={logout} style={{ margin: 0 }}>
            <button type="submit" className="logout-option"><span className="menu-item-icon" aria-hidden="true">➜</span><span>Logout</span></button>
          </form>
        </div>
      </div>
    </header>
  );
}
