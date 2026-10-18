import sqlite3
import os

DATABASE = os.environ.get("R1_DATABASE", "r1_carwash.db")

def get_connection():
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    return connection


def create_tables():
    connection = get_connection()

    try:
        # Existing invoices table — preserve all records
        connection.execute("""
            CREATE TABLE IF NOT EXISTS invoices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                invoice_number TEXT UNIQUE NOT NULL,
                invoice_date TEXT NOT NULL,
                customer_name TEXT NOT NULL,
                customer_phone TEXT,
                vehicle_number TEXT NOT NULL,
                vehicle_category TEXT NOT NULL,
                service TEXT NOT NULL,
                price REAL NOT NULL,
                discount REAL NOT NULL DEFAULT 0,
                grand_total REAL NOT NULL,
                payment_received REAL NOT NULL DEFAULT 0,
                balance_due REAL NOT NULL DEFAULT 0,
                payment_method TEXT NOT NULL,
                payment_status TEXT NOT NULL,
                loyalty_credit REAL NOT NULL DEFAULT 0
            )
        """)

        # Existing customers table — preserve all records
        connection.execute("""
            CREATE TABLE IF NOT EXISTS customers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                customer_phone TEXT UNIQUE NOT NULL,
                customer_name TEXT NOT NULL
            )
        """)

        # Existing invoice items table — preserve historical prices
        connection.execute("""
            CREATE TABLE IF NOT EXISTS invoice_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                invoice_number TEXT NOT NULL,
                service_name TEXT NOT NULL,
                price REAL NOT NULL,
                quantity INTEGER NOT NULL DEFAULT 1
            )
        """)

        # New centralized pricing table
        connection.execute("""
            CREATE TABLE IF NOT EXISTS pricing_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                vehicle_category TEXT NOT NULL,
                item_name TEXT NOT NULL,
                item_type TEXT NOT NULL,
                regular_price REAL,
                selling_price REAL NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                is_active INTEGER NOT NULL DEFAULT 1,
                UNIQUE (vehicle_category, item_name, item_type)
            )
        """)

        # New price-change history table
        connection.execute("""
            CREATE TABLE IF NOT EXISTS pricing_audit_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                pricing_item_id INTEGER,
                vehicle_category TEXT NOT NULL,
                item_name TEXT NOT NULL,
                old_regular_price REAL,
                new_regular_price REAL,
                old_selling_price REAL,
                new_selling_price REAL NOT NULL,
                changed_by TEXT NOT NULL DEFAULT 'system',
                changed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (pricing_item_id)
                    REFERENCES pricing_items(id)
            )
        """)

        # Loyalty cards registered for customers
        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_cards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                card_number TEXT UNIQUE NOT NULL,
                customer_name TEXT NOT NULL,
                customer_phone TEXT NOT NULL,
                vehicle_number TEXT NOT NULL,
                vehicle_category TEXT NOT NULL,
                plan_type TEXT NOT NULL
                    CHECK (plan_type IN ('pay_per_wash', 'prepaid')),
                start_date TEXT NOT NULL,
                expiry_date TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'expired', 'cancelled')),
                previous_paid_visits INTEGER NOT NULL DEFAULT 0,
                prepaid_credits_remaining INTEGER NOT NULL DEFAULT 0,
                history_notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        """)

        # Record every loyalty visit, including verified historical visits
        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_visits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                loyalty_card_id INTEGER NOT NULL,
                invoice_number TEXT UNIQUE,
                visit_date TEXT NOT NULL,
                visit_type TEXT NOT NULL
                    CHECK (visit_type IN (
                        'historical_paid',
                        'paid',
                        'prepaid',
                        'free_reward'
                    )),
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (loyalty_card_id)
                    REFERENCES loyalty_cards(id)
            )
        """)

        # Track prepaid package purchases and their payments
        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_packages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                loyalty_card_id INTEGER NOT NULL,
                invoice_number TEXT UNIQUE,
                purchase_date TEXT NOT NULL,
                washes_purchased INTEGER NOT NULL DEFAULT 5,
                amount_paid REAL NOT NULL,
                discount_amount REAL NOT NULL DEFAULT 250,
                credits_remaining INTEGER NOT NULL DEFAULT 5,
                FOREIGN KEY (loyalty_card_id)
                    REFERENCES loyalty_cards(id)
            )
        """)

        # Track each reward or prepaid wash redemption
        connection.execute("""
            CREATE TABLE IF NOT EXISTS loyalty_redemptions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                loyalty_card_id INTEGER NOT NULL,
                invoice_number TEXT UNIQUE NOT NULL,
                redemption_type TEXT NOT NULL
                    CHECK (redemption_type IN ('free_reward', 'prepaid')),
                redemption_date TEXT NOT NULL,
                vehicle_number TEXT NOT NULL,
                service_name TEXT NOT NULL,
                FOREIGN KEY (loyalty_card_id)
                    REFERENCES loyalty_cards(id)
            )
        """)

                # Safely add prepaid loyalty credit to existing invoices.
        invoice_columns = {
            row["name"]
            for row in connection.execute(
                "PRAGMA table_info(invoices)"
            ).fetchall()
        }
        if "loyalty_credit" not in invoice_columns:
            connection.execute("""
                ALTER TABLE invoices
                ADD COLUMN loyalty_credit REAL NOT NULL DEFAULT 0
            """)

        # Safely add history_notes to existing loyalty databases
        loyalty_columns = {
            row["name"]
            for row in connection.execute(
                "PRAGMA table_info(loyalty_cards)"
            ).fetchall()
        }

        if "history_notes" not in loyalty_columns:
            connection.execute("""
                ALTER TABLE loyalty_cards
                ADD COLUMN history_notes TEXT NOT NULL DEFAULT ''
            """)

        # Safely add service names to existing loyalty visit history.
        visit_columns = {
            row["name"]
            for row in connection.execute(
                "PRAGMA table_info(loyalty_visits)"
            ).fetchall()
        }

        if "service_name" not in visit_columns:
            connection.execute("""
                ALTER TABLE loyalty_visits
                ADD COLUMN service_name TEXT NOT NULL DEFAULT ''
            """)

        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()
