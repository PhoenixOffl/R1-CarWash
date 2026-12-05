CREATE SEQUENCE "public"."r1_historical_reference_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE SEQUENCE "public"."r1_invoice_number_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "customers" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"customer_phone" text NOT NULL,
	"customer_name" text NOT NULL,
	CONSTRAINT "customers_customer_phone_unique" UNIQUE("customer_phone")
);
--> statement-breakpoint
CREATE TABLE "invoice_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"invoice_number" text NOT NULL,
	"service_name" text NOT NULL,
	"price" double precision NOT NULL,
	"quantity" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"invoice_number" text NOT NULL,
	"invoice_date" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_phone" text,
	"vehicle_number" text NOT NULL,
	"vehicle_category" text NOT NULL,
	"service" text NOT NULL,
	"price" double precision NOT NULL,
	"discount" double precision DEFAULT 0 NOT NULL,
	"grand_total" double precision NOT NULL,
	"payment_received" double precision DEFAULT 0 NOT NULL,
	"balance_due" double precision DEFAULT 0 NOT NULL,
	"payment_method" text NOT NULL,
	"payment_status" text NOT NULL,
	"loyalty_credit" double precision DEFAULT 0 NOT NULL,
	"bill_token" text,
	"created_by" bigint,
	CONSTRAINT "invoices_invoice_number_unique" UNIQUE("invoice_number")
);
--> statement-breakpoint
CREATE TABLE "loyalty_cards" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"card_number" text NOT NULL,
	"customer_name" text NOT NULL,
	"customer_phone" text NOT NULL,
	"vehicle_number" text NOT NULL,
	"vehicle_category" text NOT NULL,
	"plan_type" text NOT NULL,
	"start_date" text NOT NULL,
	"expiry_date" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"previous_paid_visits" integer DEFAULT 0 NOT NULL,
	"prepaid_credits_remaining" integer DEFAULT 0 NOT NULL,
	"history_notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "loyalty_cards_card_number_unique" UNIQUE("card_number"),
	CONSTRAINT "loyalty_cards_plan_check" CHECK ("loyalty_cards"."plan_type" IN ('pay_per_wash','prepaid')),
	CONSTRAINT "loyalty_cards_status_check" CHECK ("loyalty_cards"."status" IN ('active','expired','cancelled','completed'))
);
--> statement-breakpoint
CREATE TABLE "loyalty_packages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"loyalty_card_id" bigint NOT NULL,
	"invoice_number" text,
	"purchase_date" text NOT NULL,
	"washes_purchased" integer DEFAULT 5 NOT NULL,
	"amount_paid" double precision NOT NULL,
	"discount_amount" double precision DEFAULT 250 NOT NULL,
	"credits_remaining" integer DEFAULT 5 NOT NULL,
	CONSTRAINT "loyalty_packages_invoice_number_unique" UNIQUE("invoice_number")
);
--> statement-breakpoint
CREATE TABLE "loyalty_redemptions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"loyalty_card_id" bigint NOT NULL,
	"invoice_number" text NOT NULL,
	"redemption_type" text NOT NULL,
	"redemption_date" text NOT NULL,
	"vehicle_number" text NOT NULL,
	"service_name" text NOT NULL,
	CONSTRAINT "loyalty_redemptions_invoice_number_unique" UNIQUE("invoice_number"),
	CONSTRAINT "loyalty_redemptions_type_check" CHECK ("loyalty_redemptions"."redemption_type" IN ('free_reward','prepaid'))
);
--> statement-breakpoint
CREATE TABLE "loyalty_visits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"loyalty_card_id" bigint NOT NULL,
	"invoice_number" text,
	"visit_date" text NOT NULL,
	"visit_type" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"service_name" text DEFAULT '' NOT NULL,
	"is_cancelled" boolean DEFAULT false NOT NULL,
	"historical_reference" text,
	"historical_amount" double precision,
	"vehicle_category" text,
	CONSTRAINT "loyalty_visits_invoice_number_unique" UNIQUE("invoice_number"),
	CONSTRAINT "loyalty_visits_type_check" CHECK ("loyalty_visits"."visit_type" IN ('historical_paid','paid','prepaid','free_reward'))
);
--> statement-breakpoint
CREATE TABLE "pricing_audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"pricing_item_id" bigint,
	"vehicle_category" text NOT NULL,
	"item_name" text NOT NULL,
	"old_regular_price" double precision,
	"new_regular_price" double precision,
	"old_selling_price" double precision,
	"new_selling_price" double precision NOT NULL,
	"changed_by" text DEFAULT 'system' NOT NULL,
	"changed_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pricing_items" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"vehicle_category" text NOT NULL,
	"item_name" text NOT NULL,
	"item_type" text NOT NULL,
	"regular_price" double precision,
	"selling_price" double precision NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"is_active" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "pricing_items_vehicle_category_item_name_item_type_unique" UNIQUE("vehicle_category","item_name","item_type")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"display_name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'staff' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username"),
	CONSTRAINT "users_role_check" CHECK ("users"."role" IN ('staff','admin'))
);
--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_packages" ADD CONSTRAINT "loyalty_packages_loyalty_card_id_loyalty_cards_id_fk" FOREIGN KEY ("loyalty_card_id") REFERENCES "public"."loyalty_cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_redemptions" ADD CONSTRAINT "loyalty_redemptions_loyalty_card_id_loyalty_cards_id_fk" FOREIGN KEY ("loyalty_card_id") REFERENCES "public"."loyalty_cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_visits" ADD CONSTRAINT "loyalty_visits_loyalty_card_id_loyalty_cards_id_fk" FOREIGN KEY ("loyalty_card_id") REFERENCES "public"."loyalty_cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_audit_log" ADD CONSTRAINT "pricing_audit_log_pricing_item_id_pricing_items_id_fk" FOREIGN KEY ("pricing_item_id") REFERENCES "public"."pricing_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_invoice_items_invoice" ON "invoice_items" USING btree ("invoice_number");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_invoices_bill_token" ON "invoices" USING btree ("bill_token") WHERE "invoices"."bill_token" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_invoices_phone" ON "invoices" USING btree ("customer_phone");--> statement-breakpoint
CREATE INDEX "idx_loyalty_cards_phone" ON "loyalty_cards" USING btree ("customer_phone");