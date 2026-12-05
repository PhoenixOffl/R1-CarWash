// Same tables and column names as the Flask app, so existing data loads as-is.
// Dates stay TEXT (ISO) exactly as before. New: users, invoices.bill_token.
import {
  jsonb, bigserial, bigint, boolean, doublePrecision, index, integer, pgSequence,
  pgTable, text, timestamp, uniqueIndex, check, unique,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const invoiceNumberSeq = pgSequence("r1_invoice_number_seq", { startWith: 1, increment: 1 });
export const historicalReferenceSeq = pgSequence("r1_historical_reference_seq", { startWith: 1, increment: 1 });

export const users = pgTable("users", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  username: text("username").notNull().unique(),
  displayName: text("display_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("staff"), // 'staff' | 'admin'
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [check("users_role_check", sql`${t.role} IN ('staff','admin')`)]);

export const invoices = pgTable("invoices", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  invoiceNumber: text("invoice_number").notNull().unique(),
  invoiceDate: text("invoice_date").notNull(),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone"),
  vehicleNumber: text("vehicle_number").notNull(),
  vehicleCategory: text("vehicle_category").notNull(),
  service: text("service").notNull(),
  price: doublePrecision("price").notNull(),
  discount: doublePrecision("discount").notNull().default(0),
  grandTotal: doublePrecision("grand_total").notNull(),
  paymentReceived: doublePrecision("payment_received").notNull().default(0),
  balanceDue: doublePrecision("balance_due").notNull().default(0),
  paymentMethod: text("payment_method").notNull(),
  paymentStatus: text("payment_status").notNull(),
  loyaltyCredit: doublePrecision("loyalty_credit").notNull().default(0),
  billToken: text("bill_token"),
  createdBy: bigint("created_by", { mode: "number" }).references(() => users.id),
}, (t) => [
  uniqueIndex("idx_invoices_bill_token").on(t.billToken).where(sql`${t.billToken} IS NOT NULL`),
  index("idx_invoices_phone").on(t.customerPhone),
]);

export const customers = pgTable("customers", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  customerPhone: text("customer_phone").notNull().unique(),
  customerName: text("customer_name").notNull(),
});

export const invoiceItems = pgTable("invoice_items", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  invoiceNumber: text("invoice_number").notNull(),
  serviceName: text("service_name").notNull(),
  price: doublePrecision("price").notNull(),
  quantity: integer("quantity").notNull().default(1),
}, (t) => [index("idx_invoice_items_invoice").on(t.invoiceNumber)]);

export const pricingItems = pgTable("pricing_items", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  vehicleCategory: text("vehicle_category").notNull(),
  itemName: text("item_name").notNull(),
  itemType: text("item_type").notNull(),
  regularPrice: doublePrecision("regular_price"),
  sellingPrice: doublePrecision("selling_price").notNull(),
  description: text("description").notNull().default(""),
  isActive: integer("is_active").notNull().default(1),
}, (t) => [unique().on(t.vehicleCategory, t.itemName, t.itemType)]);

export const pricingAuditLog = pgTable("pricing_audit_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  pricingItemId: bigint("pricing_item_id", { mode: "number" }).references(() => pricingItems.id),
  vehicleCategory: text("vehicle_category").notNull(),
  itemName: text("item_name").notNull(),
  oldRegularPrice: doublePrecision("old_regular_price"),
  newRegularPrice: doublePrecision("new_regular_price"),
  oldSellingPrice: doublePrecision("old_selling_price"),
  newSellingPrice: doublePrecision("new_selling_price").notNull(),
  changedBy: text("changed_by").notNull().default("system"),
  changedAt: timestamp("changed_at").notNull().defaultNow(),
});

export const loyaltyCards = pgTable("loyalty_cards", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  cardNumber: text("card_number").notNull().unique(),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone").notNull(),
  vehicleNumber: text("vehicle_number").notNull(),
  vehicleCategory: text("vehicle_category").notNull(),
  planType: text("plan_type").notNull(),
  startDate: text("start_date").notNull(),
  expiryDate: text("expiry_date").notNull(),
  status: text("status").notNull().default("active"),
  previousPaidVisits: integer("previous_paid_visits").notNull().default(0),
  prepaidCreditsRemaining: integer("prepaid_credits_remaining").notNull().default(0),
  historyNotes: text("history_notes").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  check("loyalty_cards_plan_check", sql`${t.planType} IN ('pay_per_wash','prepaid')`),
  // Old app allowed active/expired/cancelled; 'completed' is derived, so allow it too.
  check("loyalty_cards_status_check", sql`${t.status} IN ('active','expired','cancelled','completed')`),
  index("idx_loyalty_cards_phone").on(t.customerPhone),
]);

export const loyaltyVisits = pgTable("loyalty_visits", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  loyaltyCardId: bigint("loyalty_card_id", { mode: "number" }).notNull().references(() => loyaltyCards.id),
  invoiceNumber: text("invoice_number").unique(),
  visitDate: text("visit_date").notNull(),
  visitType: text("visit_type").notNull(),
  notes: text("notes").notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  serviceName: text("service_name").notNull().default(""),
  isCancelled: boolean("is_cancelled").notNull().default(false),
  historicalReference: text("historical_reference"),
  historicalAmount: doublePrecision("historical_amount"),
  vehicleCategory: text("vehicle_category"),
}, (t) => [
  check("loyalty_visits_type_check", sql`${t.visitType} IN ('historical_paid','paid','prepaid','free_reward')`),
]);

export const loyaltyPackages = pgTable("loyalty_packages", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  loyaltyCardId: bigint("loyalty_card_id", { mode: "number" }).notNull().references(() => loyaltyCards.id),
  invoiceNumber: text("invoice_number").unique(),
  purchaseDate: text("purchase_date").notNull(),
  washesPurchased: integer("washes_purchased").notNull().default(5),
  amountPaid: doublePrecision("amount_paid").notNull(),
  discountAmount: doublePrecision("discount_amount").notNull().default(250),
  creditsRemaining: integer("credits_remaining").notNull().default(5),
});

export const loyaltyRedemptions = pgTable("loyalty_redemptions", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  loyaltyCardId: bigint("loyalty_card_id", { mode: "number" }).notNull().references(() => loyaltyCards.id),
  invoiceNumber: text("invoice_number").notNull().unique(),
  redemptionType: text("redemption_type").notNull(),
  redemptionDate: text("redemption_date").notNull(),
  vehicleNumber: text("vehicle_number").notNull(),
  serviceName: text("service_name").notNull(),
}, (t) => [check("loyalty_redemptions_type_check", sql`${t.redemptionType} IN ('free_reward','prepaid')`)]);

// Every edit and cancellation is recorded, so nothing is silently lost.
export const invoiceAudit = pgTable("invoice_audit", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  invoiceNumber: text("invoice_number").notNull(),
  action: text("action").notNull(), // 'create' | 'edit' | 'cancel'
  userId: bigint("user_id", { mode: "number" }).references(() => users.id),
  details: jsonb("details"),
  at: timestamp("at").notNull().defaultNow(),
}, (t) => [index("idx_invoice_audit_invoice").on(t.invoiceNumber)]);

// Failed sign-ins, used to lock an account out for a while after repeated wrong passwords.
export const loginFailures = pgTable("login_failures", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  username: text("username").notNull(),
  at: timestamp("at").notNull().defaultNow(),
}, (t) => [index("idx_login_failures_user_at").on(t.username, t.at)]);
