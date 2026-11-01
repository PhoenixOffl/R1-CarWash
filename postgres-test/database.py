import os

import psycopg
from psycopg.rows import dict_row


def get_connection():
    """Open a PostgreSQL connection using DATABASE_URL from the environment."""
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL environment variable is not configured.")

    return psycopg.connect(database_url, row_factory=dict_row)


def create_tables():
    """Create the application's empty PostgreSQL schema and apply safe additions."""
    connection = get_connection()

    try:
        connection.execute("""
            CREATE SEQUENCE IF NOT EXISTS r1_invoice_number_seq START WITH 1 INCREMENT BY 1
        """)
        connection.execute("""
            CREATE SEQUENCE IF NOT EXISTS r1_historical_reference_seq
            START WITH 1 INCREMENT BY 1
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS invoices (
                id BIGSERIAL PRIMARY KEY,
                invoice_number TEXT UNIQUE NOT NULL,
                invoice_date TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                customer_phone TEXT,
                vehicle_number TEXT NOT NULL,
                vehicle_category TEXT NOT NULL,
                service TEXT NOT NULL,
                price DOUBLE PRECISION NOT NULL,
                discount DOUBLE PRECISION NOT NULL DEFAULT 0,
                grand_total DOUBLE PRECISION NOT NULL,
                payment_received DOUBLE PRECISION NOT NULL DEFAULT 0,
                balance_due DOUBLE PRECISION NOT NULL DEFAULT 0,
                payment_method TEXT NOT NULL,
                payment_status TEXT NOT NULL,
                loyalty_credit DOUBLE PRECISION NOT NULL DEFAULT 0
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS customers (
                id BIGSERIAL PRIMARY KEY,
                customer_phone TEXT UNIQUE NOT NULL,
                customer_name TEXT NOT NULL
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS invoice_items (
                id BIGSERIAL PRIMARY KEY,
                invoice_number TEXT NOT NULL,
                service_name TEXT NOT NULL,
                price DOUBLE PRECISION NOT NULL,
                quantity INTEGER NOT NULL DEFAULT 1
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS pricing_items (
                id BIGSERIAL PRIMARY KEY,
                vehicle_category TEXT NOT NULL,
                item_name TEXT NOT NULL,
                item_type TEXT NOT NULL,
                regular_price DOUBLE PRECISION,
                selling_price DOUBLE PRECISION NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1,
                UNIQUE (vehicle_category, item_name, item_type)
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS pricing_audit_log (
                id BIGSERIAL PRIMARY KEY,
                pricing_item_id BIGINT,
                vehicle_category TEXT NOT NULL,
                item_name TEXT NOT NULL,
                old_regular_price DOUBLE PRECISION,
                new_regular_price DOUBLE PRECISION,
                old_selling_price DOUBLE PRECISION,
                new_selling_price DOUBLE PRECISION NOT NULL,
                changed_by TEXT NOT NULL DEFAULT 'system',
                changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (pricing_item_id) REFERENCES pricing_items(id)
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_cards (
                id BIGSERIAL PRIMARY KEY,
                card_number TEXT UNIQUE NOT NULL,
                customer_name TEXT NOT NULL,
                customer_phone TEXT NOT NULL,
                vehicle_number TEXT NOT NULL,
                vehicle_category TEXT NOT NULL,
                plan_type TEXT NOT NULL CHECK (plan_type IN ('pay_per_wash', 'prepaid')),
                start_date TEXT NOT NULL,
                expiry_date TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'expired', 'cancelled')),
                previous_paid_visits INTEGER NOT NULL DEFAULT 0,
                prepaid_credits_remaining INTEGER NOT NULL DEFAULT 0,
                history_notes TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_visits (
                id BIGSERIAL PRIMARY KEY,
                loyalty_card_id BIGINT NOT NULL,
                invoice_number TEXT UNIQUE,
                visit_date TEXT NOT NULL,
                visit_type TEXT NOT NULL CHECK (visit_type IN (
                    'historical_paid', 'paid', 'prepaid', 'free_reward'
                )),
                notes TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                service_name TEXT NOT NULL DEFAULT '',
                FOREIGN KEY (loyalty_card_id) REFERENCES loyalty_cards(id)
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_packages (
                id BIGSERIAL PRIMARY KEY,
                loyalty_card_id BIGINT NOT NULL,
                invoice_number TEXT UNIQUE,
                purchase_date TEXT NOT NULL,
                washes_purchased INTEGER NOT NULL DEFAULT 5,
                amount_paid DOUBLE PRECISION NOT NULL,
                discount_amount DOUBLE PRECISION NOT NULL DEFAULT 250,
                credits_remaining INTEGER NOT NULL DEFAULT 5,
                FOREIGN KEY (loyalty_card_id) REFERENCES loyalty_cards(id)
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_redemptions (
                id BIGSERIAL PRIMARY KEY,
                loyalty_card_id BIGINT NOT NULL,
                invoice_number TEXT UNIQUE NOT NULL,
                redemption_type TEXT NOT NULL CHECK (redemption_type IN ('free_reward', 'prepaid')),
                redemption_date TEXT NOT NULL,
                vehicle_number TEXT NOT NULL,
                service_name TEXT NOT NULL,
                FOREIGN KEY (loyalty_card_id) REFERENCES loyalty_cards(id)
            )
        """)

        # Safe additive schema updates for databases created by earlier app versions.
        connection.execute("ALTER TABLE invoices ADD COLUMN IF NOT EXISTS loyalty_credit DOUBLE PRECISION NOT NULL DEFAULT 0")
        connection.execute("ALTER TABLE loyalty_cards ADD COLUMN IF NOT EXISTS history_notes TEXT NOT NULL DEFAULT ''")
        connection.execute("ALTER TABLE loyalty_visits ADD COLUMN IF NOT EXISTS service_name TEXT NOT NULL DEFAULT ''")
        connection.execute("""
            ALTER TABLE loyalty_visits
            ADD COLUMN IF NOT EXISTS is_cancelled BOOLEAN NOT NULL DEFAULT FALSE
        """)
        connection.execute("""
            ALTER TABLE loyalty_visits
            ADD COLUMN IF NOT EXISTS historical_reference TEXT
        """)
        connection.execute("""
            ALTER TABLE loyalty_visits
            ADD COLUMN IF NOT EXISTS historical_amount DOUBLE PRECISION
        """)
        connection.execute("""
            ALTER TABLE loyalty_visits
            ADD COLUMN IF NOT EXISTS vehicle_category TEXT NOT NULL DEFAULT ''
        """)
        connection.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS
            idx_loyalty_visits_historical_reference
            ON loyalty_visits (historical_reference)
            WHERE historical_reference IS NOT NULL
        """)

        # One-time idempotency token for loyalty bills (blocks duplicate submits).
        connection.execute("""
            ALTER TABLE invoices
            ADD COLUMN IF NOT EXISTS bill_token TEXT
        """)
        connection.execute("""
            CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_bill_token
            ON invoices (bill_token)
            WHERE bill_token IS NOT NULL
        """)

        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()