CREATE TABLE "invoice_audit" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"invoice_number" text NOT NULL,
	"action" text NOT NULL,
	"user_id" bigint,
	"details" jsonb,
	"at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "invoice_audit" ADD CONSTRAINT "invoice_audit_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_invoice_audit_invoice" ON "invoice_audit" USING btree ("invoice_number");