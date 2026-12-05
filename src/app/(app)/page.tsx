import { randomUUID } from "node:crypto";
import { requireSession } from "@/lib/auth/session";
import { db } from "@/db/client";
import { getPriceList } from "@/lib/pricing/priceList";
import BillForm from "./BillForm";

export const dynamic = "force-dynamic";
export default async function BillingPage() {
  await requireSession();
  return <BillForm billToken={randomUUID()} prices={await getPriceList(db)} />;
}
