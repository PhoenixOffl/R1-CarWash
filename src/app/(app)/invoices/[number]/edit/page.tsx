import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { db } from "@/db/client";
import { invoiceItems, invoices } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import EditForm from "./EditForm";

export const dynamic = "force-dynamic";

export default async function EditPage({ params }: { params: Promise<{ number: string }> }) {
  await requireSession("admin");
  const { number } = await params;
  const [inv] = await db.select().from(invoices).where(eq(invoices.invoiceNumber, number)).limit(1);
  if (!inv) notFound();
  if (inv.paymentStatus === "CANCELLED") redirect(`/invoices/${number}`);
  const items = await db.select().from(invoiceItems).where(eq(invoiceItems.invoiceNumber, number));
  const loyalty = inv.paymentMethod === "PREPAID" || inv.paymentMethod === "LOYALTY REWARD";
  return <EditForm number={number} name={inv.customerName} method={inv.paymentMethod} received={inv.paymentReceived}
    discount={inv.discount} items={items.map((i) => ({ name: i.serviceName, price: String(i.price) }))} loyalty={loyalty} />;
}
