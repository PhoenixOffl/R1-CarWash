import { requireSession } from "@/lib/auth/session";
import { DesktopNav, MobileNav, PageHeader, type NavLink } from "@/components/Chrome";
import { logout } from "../login/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const admin = s.role === "admin";
  const main: NavLink[] = [
    { href: "/", label: "New Invoice", short: "New", icon: "＋" },
    ...(admin ? [{ href: "/dashboard", label: "Dashboard", icon: "⌂" }] : []),
    { href: "/invoices", label: "Invoice History", short: "Invoices", icon: "▤" },
    { href: "/customers", label: "Customers", icon: "♙" },
    { href: "/loyalty", label: "Loyalty", icon: "★" },
  ];
  const menu: NavLink[] = [
    { href: "/", label: "Billing", icon: "\u{1F4CB}" },
    { href: "/loyalty", label: "Loyalty", icon: "\u{1F465}" },
    ...(admin ? [{ href: "/pricing", label: "Price list", icon: "₹" }, { href: "/users", label: "Users", icon: "⚙" }] : []),
  ];
  const desktop: NavLink[] = [...main, ...(admin ? [{ href: "/pricing", label: "Prices", icon: "₹" }, { href: "/users", label: "Users", icon: "⚙" }] : [])];
  return (
    <>
      <DesktopNav links={desktop} />
      <MobileNav links={main} />
      <div className="r-container">
        <PageHeader links={menu} who={`${s.name} (${s.role})`} logout={logout} />
        {children}
      </div>
    </>
  );
}
