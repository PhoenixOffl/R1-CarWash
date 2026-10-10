import sqlite3

DATABASE = "r1_carwash.db"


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
                payment_status TEXT NOT NULL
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

        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()
