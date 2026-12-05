import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db/client";
import { customers, invoices } from "@/db/schema";
import { getSession } from "@/lib/auth/session";
import { indicatorFor } from "@/lib/loyalty/queries";
import { desc } from "drizzle-orm";

// Used by the billing form: customer autofill + the LC indicator.
export async function GET(req: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const u = new URL(req.url);
  const phone = u.searchParams.get("phone") ?? "";
  const category = u.searchParams.get("category") ?? "";
  const plate = u.searchParams.get("plate") ?? "";
  let customer: { name: string; vehicleNumber: string; vehicleCategory: string } | null = null;
  if (/^\d{10}$/.test(phone)) {
    const [c] = await db.select().from(customers).where(eq(customers.customerPhone, phone)).limit(1);
    if (c) {
      const [last] = await db.select().from(invoices).where(eq(invoices.customerPhone, phone)).orderBy(desc(invoices.id)).limit(1);
      customer = { name: c.customerName, vehicleNumber: last?.vehicleNumber ?? "", vehicleCategory: last?.vehicleCategory ?? "" };
    }
  }
  const indicator = category && plate ? await indicatorFor(db, phone, category, plate) : null;
  return NextResponse.json({ customer, indicator }, { headers: { "Cache-Control": "no-store" } });
}
