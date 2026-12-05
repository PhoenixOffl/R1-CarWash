import os
import re
from flask import Flask, render_template, request, redirect, send_file, url_for, session
import psycopg
from database import create_tables, get_connection
from pricing import CAR_SERVICES, CAR_PACKAGES, BIKE_PACKAGES
from auth import auth_bp, login_required
from dotenv import load_dotenv

load_dotenv()

app = Flask(__name__)

app.secret_key = os.environ.get("SECRET_KEY")

if not app.secret_key:
    raise RuntimeError("SECRET_KEY environment variable is not configured.")

app.config["AUTH_USERNAME"] = os.environ.get("AUTH_USERNAME", "")
app.config["AUTH_PASSWORD_HASH"] = os.environ.get("AUTH_PASSWORD_HASH", "")

app.register_blueprint(auth_bp)

create_tables()



@app.route("/")
@login_required
def home():
    return render_template(
        "index.html",
        car_services=CAR_SERVICES,
        car_packages=CAR_PACKAGES,
        bike_packages=BIKE_PACKAGES
    )



@app.route("/dashboard")
@login_required
def dashboard():
    from datetime import date, timedelta

    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    next_week_start = week_start + timedelta(days=7)
    month_start = today.replace(day=1)

    connection = get_connection()

    try:
        # Actual invoices remain separately countable.
        total_invoices = connection.execute("""
            SELECT COUNT(*) AS count
            FROM invoices
        """).fetchone()["count"]

        actual_sales_count = connection.execute("""
            SELECT COUNT(*) AS count
            FROM invoices
            WHERE payment_status != 'CANCELLED'
        """).fetchone()["count"]

        historical_count = connection.execute("""
            SELECT COUNT(*) AS count
            FROM loyalty_visits
            WHERE visit_type = 'historical_paid'
              AND is_cancelled = FALSE
        """).fetchone()["count"]

        actual_sales = connection.execute("""
            SELECT COALESCE(SUM(grand_total), 0) AS total
            FROM invoices
            WHERE payment_status != 'CANCELLED'
        """).fetchone()["total"] or 0

        historical_sales = connection.execute("""
            SELECT COALESCE(SUM(historical_amount), 0) AS total
            FROM loyalty_visits
            WHERE visit_type = 'historical_paid'
              AND is_cancelled = FALSE
        """).fetchone()["total"] or 0

        total_sales = float(actual_sales) + float(historical_sales)
        total_sales_count = actual_sales_count + historical_count

        actual_received = connection.execute("""
            SELECT COALESCE(SUM(payment_received), 0) AS total
            FROM invoices
            WHERE payment_status != 'CANCELLED'
        """).fetchone()["total"] or 0

        total_received = float(actual_received) + float(historical_sales)

        total_pending = connection.execute("""
            SELECT COALESCE(SUM(balance_due), 0) AS total
            FROM invoices
            WHERE payment_status != 'CANCELLED'
        """).fetchone()["total"] or 0

        # Invoice dates and historical visit dates are stored as ISO dates.
        weekly_invoice = connection.execute("""
            SELECT
                COALESCE(SUM(grand_total), 0) AS total,
                COUNT(*) AS count
            FROM invoices
            WHERE payment_status != 'CANCELLED'
              AND invoice_date >= %s
              AND invoice_date < %s
        """, (week_start.isoformat(), next_week_start.isoformat())).fetchone()

        weekly_history = connection.execute("""
            SELECT
                COALESCE(SUM(historical_amount), 0) AS total,
                COUNT(*) AS count
            FROM loyalty_visits
            WHERE visit_type = 'historical_paid'
              AND is_cancelled = FALSE
              AND visit_date >= %s
              AND visit_date < %s
        """, (week_start.isoformat(), next_week_start.isoformat())).fetchone()

        weekly_sales = float(weekly_invoice["total"] or 0) + float(weekly_history["total"] or 0)
        weekly_sales_count = int(weekly_invoice["count"] or 0) + int(weekly_history["count"] or 0)

        monthly_invoice = connection.execute("""
            SELECT
                COALESCE(SUM(grand_total), 0) AS total,
                COUNT(*) AS count
            FROM invoices
            WHERE payment_status != 'CANCELLED'
              AND invoice_date >= %s
              AND invoice_date <= %s
        """, (month_start.isoformat(), today.isoformat())).fetchone()

        monthly_history = connection.execute("""
            SELECT
                COALESCE(SUM(historical_amount), 0) AS total,
                COUNT(*) AS count
            FROM loyalty_visits
            WHERE visit_type = 'historical_paid'
              AND is_cancelled = FALSE
              AND visit_date >= %s
              AND visit_date <= %s
        """, (month_start.isoformat(), today.isoformat())).fetchone()

        monthly_sales = float(monthly_invoice["total"] or 0) + float(monthly_history["total"] or 0)
        monthly_sales_count = int(monthly_invoice["count"] or 0) + int(monthly_history["count"] or 0)

    finally:
        connection.close()

    return render_template(
        "dashboard.html",
        total_invoices=total_invoices,
        total_sales_count=total_sales_count,
        total_sales=total_sales,
        total_received=total_received,
        total_pending=total_pending,
        weekly_sales=weekly_sales,
        weekly_sales_count=weekly_sales_count,
        monthly_sales=monthly_sales,
        monthly_sales_count=monthly_sales_count
    )

@app.route("/invoices")
@login_required
def invoices():

    connection = get_connection()

    invoice_rows = connection.execute(
        "SELECT * FROM invoices ORDER BY id DESC"
    ).fetchall()

    invoices = []

    for invoice in invoice_rows:

        invoice_data = dict(invoice)

        service_rows = connection.execute(
            """
            SELECT service_name
            FROM invoice_items
            WHERE invoice_number = %s
            ORDER BY id
            """,
            (invoice["invoice_number"],)
        ).fetchall()

        service_names = [
            row["service_name"]
            for row in service_rows
            if row["service_name"]
        ]

        invoice_data["service"] = ", ".join(service_names)

        # Mark only invoices explicitly linked to a loyalty wash.
        loyalty_visit = connection.execute(
            """
            SELECT 1
            FROM loyalty_visits
            WHERE invoice_number = %s
            LIMIT 1
            """,
            (invoice["invoice_number"],)
        ).fetchone()

        loyalty_redemption = connection.execute(
            """
            SELECT 1
            FROM loyalty_redemptions
            WHERE invoice_number = %s
            LIMIT 1
            """,
            (invoice["invoice_number"],)
        ).fetchone()

        loyalty_card = connection.execute(
            """
            SELECT 1
            FROM loyalty_cards
            WHERE customer_phone = %s
              AND status = 'active'
              AND start_date::date <= CURRENT_DATE
              AND expiry_date::date >= CURRENT_DATE
            LIMIT 1
            """,
            (invoice["customer_phone"],)
        ).fetchone()

        invoice_data["has_loyalty_card"] = bool(loyalty_card)
        invoice_data["is_loyalty_invoice"] = bool(
            loyalty_visit or loyalty_redemption
        )

        invoice_data["is_historical"] = False
        invoices.append(invoice_data)

    historical_rows = connection.execute("""
        SELECT
            v.historical_reference,
            v.visit_date,
            v.historical_amount,
            v.vehicle_category,
            v.service_name,
            v.notes,
            v.is_cancelled,
            c.customer_name,
            c.customer_phone,
            c.vehicle_number
        FROM loyalty_visits v
        JOIN loyalty_cards c ON c.id = v.loyalty_card_id
        WHERE v.visit_type = 'historical_paid'
        ORDER BY v.visit_date DESC, v.id DESC
    """).fetchall()

    for row in historical_rows:
        historical = dict(row)
        historical.update({
            "invoice_number": historical["historical_reference"] or "HIST",
            "invoice_date": historical["visit_date"],
            "grand_total": historical["historical_amount"] or 0,
            "vehicle_category": historical["vehicle_category"] or "",
            "service": historical["service_name"] or "",
            "payment_method": "Historical record",
            "payment_status": (
                "CANCELLED" if historical["is_cancelled"] else "HISTORICAL"
            ),
            "has_loyalty_card": True,
            "is_loyalty_invoice": False,
            "is_historical": True,
        })
        invoices.append(historical)

    invoices.sort(
        key=lambda item: str(item.get("invoice_date") or ""),
        reverse=True
    )

    print("INVOICE HISTORY:", [
        (i["invoice_number"], i["service"]) for i in invoices
    ])

    connection.close()

    return render_template(
        "invoices.html",
        invoices=invoices
    )

@app.route("/customers")
@login_required
def customers():

    connection = get_connection()

    customers = connection.execute(
        """
        SELECT
            c.customer_name,
            c.customer_phone,
            COALESCE(inv.total_visits, 0) +
                COALESCE(hist.total_visits, 0) AS total_visits,
            COALESCE(inv.total_spent, 0) +
                COALESCE(hist.total_spent, 0) AS total_spent,
            EXISTS (
                SELECT 1
                FROM loyalty_cards lc
                WHERE lc.customer_phone = c.customer_phone
                AND lc.status = 'active'
                AND lc.start_date::date <= CURRENT_DATE
                AND lc.expiry_date::date >= CURRENT_DATE
            ) AS has_loyalty_card
        FROM customers c
        LEFT JOIN (
            SELECT customer_phone,
                   COUNT(*) AS total_visits,
                   COALESCE(SUM(grand_total), 0) AS total_spent
            FROM invoices
            WHERE payment_status != 'CANCELLED'
            GROUP BY customer_phone
        ) inv ON inv.customer_phone = c.customer_phone
        LEFT JOIN (
            SELECT lc.customer_phone,
                   COUNT(*) AS total_visits,
                   COALESCE(SUM(lv.historical_amount), 0) AS total_spent
            FROM loyalty_visits lv
            JOIN loyalty_cards lc ON lc.id = lv.loyalty_card_id
            WHERE lv.visit_type = 'historical_paid'
              AND lv.is_cancelled = FALSE
            GROUP BY lc.customer_phone
        ) hist ON hist.customer_phone = c.customer_phone
        ORDER BY c.customer_name
        """
    ).fetchall()

    connection.close()

    return render_template(
        "customers.html",
        customers=customers
    )

@app.route("/customer-by-phone/<phone>")
@login_required
def customer_by_phone(phone):
    from datetime import date

    connection = get_connection()
    try:
        customer = connection.execute(
            """
            SELECT customer_name, customer_phone
            FROM customers
            WHERE customer_phone = %s
            """,
            (phone,)
        ).fetchone()

        if customer is None:
            return {"found": False, "has_loyalty": False, "loyalty_cards": []}

        latest_invoice = connection.execute(
            """
            SELECT vehicle_number, vehicle_category
            FROM invoices
            WHERE customer_phone = %s
            ORDER BY invoice_date DESC, id DESC
            LIMIT 1
            """,
            (phone,)
        ).fetchone()

        cards = connection.execute(
            """
            SELECT id, card_number, plan_type, status, expiry_date,
                   start_date, vehicle_number, vehicle_category,
                   prepaid_credits_remaining, previous_paid_visits
            FROM loyalty_cards
            WHERE customer_phone = %s
            ORDER BY id DESC
            """,
            (phone,)
        ).fetchall()

        card_list = []
        today = date.today().isoformat()

        for row in cards:
            card = dict(row)

            if card["status"] == "active" and (
                card["expiry_date"] < today or card["start_date"] > today
            ):
                card["status"] = "expired"

            # A card whose free reward was redeemed is COMPLETED (same rule the
            # loyalty pages use). It no longer qualifies for loyalty billing.
            reward_done = connection.execute(
                """
                SELECT 1 FROM loyalty_redemptions
                WHERE loyalty_card_id = %s AND redemption_type = 'free_reward'
                LIMIT 1
                """,
                (card["id"],)
            ).fetchone()
            if card["status"] == "active" and reward_done and int(card["previous_paid_visits"] or 0) == 0:
                card["status"] = "completed"

            card["free_wash_eligible"] = bool(
                card["status"] == "active"
                and card["plan_type"] == "pay_per_wash"
                and int(card["previous_paid_visits"] or 0) >= 5
            )

            card_list.append(card)

        eligible_card = next(
            (card for card in card_list if card["free_wash_eligible"]),
            None
        )

        has_active_loyalty = any(
            card["status"] == "active" for card in card_list
        )

        return {
            "found": True,
            "customer_name": customer["customer_name"],
            "customer_phone": customer["customer_phone"],
            "vehicle_number": (
                latest_invoice["vehicle_number"] if latest_invoice else ""
            ) or "",
            "vehicle_category": (
                latest_invoice["vehicle_category"] if latest_invoice else ""
            ) or "",
            "has_loyalty": has_active_loyalty,
            "has_free_wash_eligible": eligible_card is not None,
            "free_wash_card": eligible_card,
            "loyalty_cards": card_list,
            "loyalty_card": card_list[0] if card_list else None
        }
    finally:
        connection.close()

@app.route("/customer/<phone>")
@login_required
def customer_details(phone):
    connection = get_connection()

    try:
        customer = connection.execute(
            """
            SELECT *
            FROM customers
            WHERE customer_phone = %s
            """,
            (phone,)
        ).fetchone()

        if customer is None:
            return "Customer not found", 404

        vehicles = connection.execute(
            """
            SELECT DISTINCT vehicle_number
            FROM invoices
            WHERE customer_phone = %s
              AND payment_status != 'CANCELLED'
              AND vehicle_number != ''
            ORDER BY vehicle_number
            """,
            (phone,)
        ).fetchall()

        invoices = connection.execute(
            """
            SELECT *
            FROM invoices
            WHERE customer_phone = %s
              AND payment_status != 'CANCELLED'
            ORDER BY id DESC
            """,
            (phone,)
        ).fetchall()

        # Include historical paid washes in the existing invoice history.
        invoices = [dict(row) for row in invoices]

        historical_rows = connection.execute("""
            SELECT
                v.historical_reference,
                v.visit_date,
                v.historical_amount,
                v.service_name,
                c.vehicle_number
            FROM loyalty_visits v
            JOIN loyalty_cards c ON c.id = v.loyalty_card_id
            WHERE c.customer_phone = %s
              AND v.visit_type = 'historical_paid'
            ORDER BY v.visit_date DESC, v.id DESC
        """, (phone,)).fetchall()

        for row in historical_rows:
            historical = dict(row)
            amount = float(historical["historical_amount"] or 0)

            invoices.append({
                "invoice_number": historical["historical_reference"] or "HIST",
                "invoice_date": historical["visit_date"],
                "vehicle_number": historical["vehicle_number"] or "",
                "service": historical["service_name"] or "",
                "grand_total": amount,
                "payment_method": "Historical paid",
                "payment_status": "PAID"
            })
        loyalty_cards = connection.execute(
            """
            SELECT *
            FROM loyalty_cards
            WHERE customer_phone = %s
            ORDER BY id DESC
            """,
            (phone,)
        ).fetchall()

        loyalty_visits = {}
        for card in loyalty_cards:
            loyalty_visits[card["id"]] = connection.execute(
                """
                SELECT visit_date, visit_type, invoice_number, notes, historical_amount, historical_reference, service_name
                FROM loyalty_visits
                WHERE loyalty_card_id = %s
                ORDER BY visit_date DESC, id DESC
                """,
                (card["id"],)
            ).fetchall()

        return render_template(
            "customer_details.html",
            customer=customer,
            invoices=invoices,
            vehicles=vehicles,
            loyalty_cards=loyalty_cards,
            loyalty_visits=loyalty_visits
        )

    finally:
        connection.close()


@app.route("/delete-invoice/<invoice_number>")
@login_required
def delete_invoice(invoice_number):
    connection = get_connection()
    try:
        historical = connection.execute("""
            SELECT id
            FROM loyalty_visits
            WHERE visit_type = 'historical_paid'
              AND historical_reference = %s
              AND is_cancelled = FALSE
        """, (invoice_number,)).fetchone()

        if historical:
            connection.execute("""
                UPDATE loyalty_visits
                SET is_cancelled = TRUE
                WHERE id = %s
            """, (historical["id"],))
            connection.commit()
            return redirect("/invoices")

        linked_loyalty = connection.execute("""
            SELECT 1 FROM loyalty_visits WHERE invoice_number = %s
            UNION ALL
            SELECT 1 FROM loyalty_redemptions WHERE invoice_number = %s
            LIMIT 1
        """, (invoice_number, invoice_number)).fetchone()

        if linked_loyalty:
            return (
                "This invoice has loyalty activity. Cancellation is blocked "
                "until loyalty reversal support is available.",
                409
            )

        connection.execute("""
            UPDATE invoices
            SET payment_status = 'CANCELLED'
            WHERE invoice_number = %s
        """, (invoice_number,))
        connection.commit()
        return redirect("/invoices")
    finally:
        connection.close()



@app.route("/invoice/<invoice_number>")
@login_required
def view_invoice(invoice_number):
    connection = get_connection()

    try:
        invoice = connection.execute(
            "SELECT * FROM invoices WHERE invoice_number = %s",
            (invoice_number,)
        ).fetchone()

        if invoice is not None:
            service_rows = connection.execute(
                """
                SELECT service_name, price, quantity
                FROM invoice_items
                WHERE invoice_number = %s
                ORDER BY id
                """,
                (invoice_number,)
            ).fetchall()

            service_items = [
                {
                    "service": row["service_name"],
                    "price": row["price"],
                    "quantity": row["quantity"]
                }
                for row in service_rows
            ]

            data = dict(invoice)
            data["loyalty_credit"] = data.get("loyalty_credit", 0)

        else:
            historical = connection.execute(
                """
                SELECT
                    v.historical_reference,
                    v.visit_date,
                    v.historical_amount,
                    v.vehicle_category,
                    v.service_name,
                    v.is_cancelled,
                    c.customer_name,
                    c.customer_phone,
                    c.vehicle_number
                FROM loyalty_visits v
                JOIN loyalty_cards c ON c.id = v.loyalty_card_id
                WHERE v.visit_type = 'historical_paid'
                  AND v.historical_reference = %s
                """,
                (invoice_number,)
            ).fetchone()

            if historical is None:
                return "Invoice not found", 404

            data = {
                "invoice_number": historical["historical_reference"],
                "invoice_date": historical["visit_date"],
                "customer_name": historical["customer_name"],
                "customer_phone": historical["customer_phone"],
                "vehicle_number": historical["vehicle_number"],
                "vehicle_category": historical["vehicle_category"] or "",
                "service": historical["service_name"] or "",
                "payment_method": "Historical paid",
                "price": float(historical["historical_amount"] or 0),
                "discount": 0,
                "loyalty_credit": 0,
                "grand_total": float(historical["historical_amount"] or 0),
                "payment_received": float(historical["historical_amount"] or 0),
                "balance_due": 0,
                "payment_status": (
                    "CANCELLED" if historical["is_cancelled"] else "PAID"
                ),
            }

            service_items = [{
                "service": data["service"],
                "price": data["grand_total"],
                "quantity": 1
            }]

    finally:
        connection.close()

    return render_template(
        "bill.html",
        invoice_number=data["invoice_number"],
        invoice_date=data["invoice_date"],
        customer_phone=data["customer_phone"],
        customer_name=data["customer_name"],
        vehicle_number=data["vehicle_number"],
        vehicle=data["vehicle_category"],
        service=data["service"],
        service_items=service_items,
        payment=data["payment_method"],
        price=data["price"],
        discount=data["discount"],
        subtotal=data["price"],
        loyalty_credit=data["loyalty_credit"],
        grand_total=data["grand_total"],
        payment_received=data["payment_received"],
        balance_due=data["balance_due"],
        payment_status=data["payment_status"]
    )

@app.route("/edit-invoice/<invoice_number>", methods=["GET", "POST"])
@login_required
def edit_invoice(invoice_number):

    connection = get_connection()

    invoice = connection.execute(
        "SELECT * FROM invoices WHERE invoice_number = %s",
        (invoice_number,)
    ).fetchone()

    if invoice is None:
        historical = connection.execute("""
            SELECT v.id, v.historical_reference, v.historical_amount,
                   v.vehicle_category, v.service_name, v.is_cancelled,
                   c.id AS card_id, c.customer_name, c.customer_phone,
                   c.vehicle_number
            FROM loyalty_visits v
            JOIN loyalty_cards c ON c.id = v.loyalty_card_id
            WHERE v.visit_type = 'historical_paid'
              AND v.historical_reference = %s
        """, (invoice_number,)).fetchone()

        if historical is None:
            connection.close()
            return "Invoice not found", 404

        if historical["is_cancelled"]:
            connection.close()
            return "This historical record has been cancelled.", 409

        if request.method == "POST":
            names = [name.strip() for name in request.form.getlist("serviceNames[]")]
            raw_prices = request.form.getlist("servicePrices[]")

            if not names or len(names) != len(raw_prices) or any(not name for name in names):
                connection.close()
                return "Provide at least one valid service and price.", 400

            try:
                prices = [float(value or 0) for value in raw_prices]
                if any(price < 0 for price in prices):
                    raise ValueError
            except (TypeError, ValueError):
                connection.close()
                return "Prices must be valid non-negative amounts.", 400

            service = ", ".join(names)
            amount = sum(prices)

            connection.execute("""
                UPDATE loyalty_visits
                SET service_name = %s, historical_amount = %s
                WHERE id = %s
                  AND visit_type = 'historical_paid'
                  AND is_cancelled = FALSE
            """, (service, amount, historical["id"]))

            connection.execute("""
                UPDATE loyalty_cards
                SET customer_name = %s, customer_phone = %s,
                    vehicle_number = %s
                WHERE id = %s
            """, (
                request.form.get("customerName", "").strip(),
                request.form.get("customerPhone", "").strip(),
                request.form.get("vehicleNumber", "").strip().upper(),
                historical["card_id"]
            ))

            connection.commit()
            connection.close()
            return redirect("/invoice/" + invoice_number)

        historical_invoice = {
            "invoice_number": invoice_number,
            "customer_name": historical["customer_name"],
            "customer_phone": historical["customer_phone"],
            "vehicle_number": historical["vehicle_number"],
            "vehicle_category": historical["vehicle_category"] or "",
            "discount": 0,
            "payment_received": float(historical["historical_amount"] or 0)
        }
        service_items = [{
            "service_name": historical["service_name"] or "",
            "price": float(historical["historical_amount"] or 0),
            "quantity": 1
        }]

        connection.close()
        return render_template(
            "edit_invoice.html",
            invoice=historical_invoice,
            service_items=service_items
        )

    if invoice["payment_status"] == "CANCELLED":
        connection.close()
        return redirect("/invoice/" + invoice_number)

    linked_loyalty = connection.execute(
        """
        SELECT 1 FROM loyalty_visits WHERE invoice_number = %s
        UNION ALL
        SELECT 1 FROM loyalty_redemptions WHERE invoice_number = %s
        LIMIT 1
        """,
        (invoice_number, invoice_number)
    ).fetchone()
    if linked_loyalty:
        connection.close()
        return (
            "This invoice has loyalty activity. Editing is blocked until "
            "loyalty reversal support is available.",
            409
        )

    service_items = connection.execute(
        """
        SELECT service_name, price, quantity
        FROM invoice_items
        WHERE invoice_number = %s
        ORDER BY id
        """,
        (invoice_number,)
    ).fetchall()

    if request.method == "POST":

        customer_name = request.form.get("customerName")
        customer_phone = request.form.get("customerPhone")
        vehicle_number = request.form.get("vehicleNumber")

        service_names = request.form.getlist("serviceNames[]")
        service_prices = request.form.getlist("servicePrices[]")

        discount = float(request.form.get("discount") or 0)
        payment_received = float(
            request.form.get("paymentReceived") or 0
        )

        if discount < 0:
            discount = 0

        if payment_received < 0:
            payment_received = 0

        subtotal = 0

        for service_price in service_prices:
            subtotal += float(service_price or 0)

        if discount > subtotal:
            discount = subtotal

        grand_total = subtotal - discount

        if payment_received > grand_total:
            payment_received = grand_total

        balance_due = grand_total - payment_received

        if balance_due <= 0:
            payment_status = "PAID"
        elif payment_received > 0:
            payment_status = "PARTIALLY PAID"
        else:
            payment_status = "UNPAID"

        service = ", ".join(service_names)

        connection.execute(
            """
            UPDATE invoices
            SET
                customer_name = %s,
                customer_phone = %s,
                vehicle_number = %s,
                service = %s,
                price = %s,
                discount = %s,
                grand_total = %s,
                payment_received = %s,
                balance_due = %s,
                payment_status = %s
            WHERE invoice_number = %s
            """,
            (
                customer_name,
                customer_phone,
                vehicle_number,
                service,
                subtotal,
                discount,
                grand_total,
                payment_received,
                balance_due,
                payment_status,
                invoice_number
            )
        )

        connection.execute(
            """
            DELETE FROM invoice_items
            WHERE invoice_number = %s
            """,
            (invoice_number,)
        )

        for i in range(len(service_names)):

            connection.execute(
                """
                INSERT INTO invoice_items (
                    invoice_number,
                    service_name,
                    price,
                    quantity
                )
                VALUES (%s, %s, %s, %s)
                """,
                (
                    invoice_number,
                    service_names[i],
                    float(service_prices[i] or 0),
                    1
                )
            )

        connection.commit()

        connection.close()

        return redirect("/invoice/" + invoice_number)

    connection.close()

    return render_template(
        "edit_invoice.html",
        invoice=invoice,
        service_items=service_items
    )


@app.route("/generate-bill", methods=["POST"])
@login_required
def generate_bill():
    from datetime import date

    customer_name = request.form.get("customerName", "").strip()
    customer_phone = request.form.get("customerPhone", "").strip()
    vehicle_number = request.form.get("vehicleNumber", "").strip()
    vehicle = request.form.get("vehicle", "").strip()

    services = request.form.getlist("services[]")
    submitted_prices = request.form.getlist("prices[]")

    payment = request.form.get("payment", "").strip()

    try:
        discount = float(request.form.get("discount") or 0)
        payment_received = float(
            request.form.get("paymentReceived") or 0
        )
    except (ValueError, TypeError):
        return "Invalid discount or payment amount.", 400

    if not customer_name:

        return "Customer name is required.", 400

    if vehicle not in (
        "Hatchback", "Sedan/LUV", "SUV/MUV", "Premium Cars", "Bike"
    ):
        return "Please select a valid vehicle category.", 400

    if not payment:
        return "Please select a payment method.", 400

    if discount < 0 or payment_received < 0:
        return "Amounts cannot be negative.", 400

    # Build the official price lookup for the selected vehicle.
    official_prices = {}

    if vehicle in CAR_SERVICES:
        official_prices.update(CAR_SERVICES[vehicle])

        # Support the existing name in the invoice form.
        if "Interior Cleaning" in official_prices:
            official_prices["Full Interior Cleaning"] = (
                official_prices["Interior Cleaning"]
            )

        for package_name, package_data in CAR_PACKAGES[vehicle].items():
            official_prices[package_name] = package_data["price"]

    elif vehicle == "Bike":
        for package_name, package_data in BIKE_PACKAGES.items():
            official_prices[package_name] = package_data["selling_price"]

    # Prepare invoice items. Manual prices are allowed.
    service_items = []
    subtotal = 0.0

    for index, service_name in enumerate(services):
        service_name = service_name.strip()

        # Ignore unused blank service rows.
        if not service_name:
            continue

        submitted_price = (
            submitted_prices[index].strip()
            if index < len(submitted_prices)
            else ""
        )

        if submitted_price:
            try:
                item_price = float(submitted_price)
            except (ValueError, TypeError):
                return f"Invalid price for {service_name}.", 400
        else:
            # Use the official price when available.
            # An unlisted service with no price defaults to zero.
            item_price = float(official_prices.get(service_name, 0))

        if item_price < 0:
            return "Service prices cannot be negative.", 400

        service_items.append({
            "service": service_name,
            "price": item_price,
        })

        subtotal += item_price

    if not service_items:
        return "Please select at least one service or package.", 400

    # Discounts may reduce the invoice total to zero. Loyalty credit is applied
    # only after validating the registered card inside the DB transaction.
    discount = min(discount, subtotal)
    pre_loyalty_total = round(subtotal - discount, 2)
    loyalty_credit = 0.0
    grand_total = pre_loyalty_total

    # Payment cannot exceed the final invoice total.
    payment_received = min(payment_received, grand_total)
    balance_due = round(grand_total - payment_received, 2)

    if balance_due <= 0:
        payment_status = "PAID"
    elif payment_received > 0:
        payment_status = "PARTIALLY PAID"
    else:
        payment_status = "UNPAID"

    service_names = [item["service"] for item in service_items]
    service = ", ".join(service_names)
    price = round(subtotal, 2)
    invoice_date = date.today().isoformat()

    connection = get_connection()

    try:
        # Determine loyalty on the server from the customer's phone AND the
        # exact vehicle. Never trust stale hidden fields to select a reward.
        today_iso = date.today().isoformat()
        loyalty_usage = "normal"
        redeem_free_wash = False
        loyalty_card = None
        bill_token = request.form.get("billToken", "").strip()

        def normalize_vehicle(value):
            return re.sub(r"[^A-Z0-9]", "", str(value or "").upper())

        if customer_phone:
            locked_cards = connection.execute(
                """
                SELECT * FROM loyalty_cards
                WHERE customer_phone = %s
                ORDER BY id DESC
                FOR UPDATE
                """,
                (customer_phone,)
            ).fetchall()

            matching_cards = []
            for card in locked_cards:
                card_start = str(card["start_date"])[:10]
                card_expiry = str(card["expiry_date"])[:10]
                reward_done = connection.execute(
                    """
                    SELECT 1 FROM loyalty_redemptions
                    WHERE loyalty_card_id = %s AND redemption_type = 'free_reward'
                    LIMIT 1
                    """,
                    (card["id"],)
                ).fetchone()
                if reward_done and int(card["previous_paid_visits"] or 0) == 0:
                    continue  # reward completed for the current cycle

                if (
                    card["status"] == "active"
                    and card_start <= today_iso
                    and card_expiry >= today_iso
                    and card["vehicle_category"] == vehicle
                    and normalize_vehicle(card["vehicle_number"])
                    == normalize_vehicle(vehicle_number)
                ):
                    matching_cards.append(card)

            # Priority: free reward first, then an eligible prepaid credit
            # (only when no payment was received), then ordinary pay-per-wash.
            reward_card = next(
                (
                    card for card in matching_cards
                    if card["plan_type"] == "pay_per_wash"
                    and int(card["previous_paid_visits"] or 0) >= 5
                ),
                None
            )

            prepaid_card = next(
                (
                    card for card in matching_cards
                    if card["plan_type"] == "prepaid"
                    and int(card["prepaid_credits_remaining"] or 0) > 0
                ),
                None
            )

            paid_card = next(
                (
                    card for card in matching_cards
                    if card["plan_type"] == "pay_per_wash"
                    and int(card["previous_paid_visits"] or 0) < 5
                ),
                None
            )

            if reward_card:
                loyalty_card = reward_card
                loyalty_usage = "free_reward"
                redeem_free_wash = True
            elif prepaid_card and pre_loyalty_total > 0:
                loyalty_card = prepaid_card
                loyalty_usage = "prepaid"
                payment_received = 0.0
                payment = "PREPAID"
            elif paid_card:
                loyalty_card = paid_card
                loyalty_usage = "paid_loyalty"

        # The backend selection is authoritative. A missing, expired, inactive,
        # or vehicle-mismatched card leaves this as a normal invoice.
        # Duplicate protection for loyalty transactions (double-click, refresh,
        # back button). The token is stored on the invoice behind a unique
        # index, so even two simultaneous submits cannot both succeed.
        saved_bill_token = (
            bill_token if loyalty_usage != "normal" and bill_token else None
        )
        if saved_bill_token:
            already_billed = connection.execute(
                "SELECT 1 FROM invoices WHERE bill_token = %s",
                (saved_bill_token,)
            ).fetchone()
            if already_billed:
                connection.rollback()
                return "This invoice was already submitted. Reload the page to start a new one.", 409

        if redeem_free_wash:
            if len(service_items) != 1:
                connection.rollback()
                return "Select exactly one service for the free wash.", 400

            service_items = [{
                "service": "Free Reward Wash",
                "price": 0.0
            }]
            service_names = ["Free Reward Wash"]
            service = "Free Reward Wash"
            subtotal = 0.0
            price = 0.0
            discount = 0.0
            pre_loyalty_total = 0.0
            loyalty_credit = 0.0
            grand_total = 0.0
            payment_received = 0.0
            balance_due = 0.0
            payment = "LOYALTY REWARD"
            payment_status = "PAID"

        elif loyalty_usage == "prepaid" and loyalty_card:
            loyalty_credit = pre_loyalty_total
            grand_total = round(pre_loyalty_total - loyalty_credit, 2)
        if redeem_free_wash:
            payment_received = 0.0
            balance_due = 0.0
            payment_status = "PAID"
        else:
            payment_received = min(payment_received, grand_total)
            balance_due = round(grand_total - payment_received, 2)
            if balance_due <= 0:
                payment_status = "PAID"
            elif payment_received > 0:
                payment_status = "PARTIALLY PAID"
            else:
                payment_status = "UNPAID"

        # Save or update the customer.
        if customer_phone:
            connection.execute(
                """
                INSERT INTO customers (customer_phone, customer_name)
                VALUES (%s, %s)
                ON CONFLICT(customer_phone)
                DO UPDATE SET customer_name = excluded.customer_name
                """,
                (customer_phone, customer_name),
            )

        # Generate the next invoice number.
        next_number = connection.execute(
            "SELECT nextval('r1_invoice_number_seq') AS number"
        ).fetchone()["number"]
        invoice_number = f"R1-{next_number:06d}"

        # Save invoice totals.
        connection.execute(
            """
            INSERT INTO invoices (
                invoice_number,
                invoice_date,
                customer_name,
                customer_phone,
                vehicle_number,
                vehicle_category,
                service,
                price,
                discount,
                grand_total,
                payment_received,
                balance_due,
                payment_method,
                payment_status,
                loyalty_credit,
                bill_token
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                invoice_number,
                invoice_date,
                customer_name,
                customer_phone,
                vehicle_number,
                vehicle,
                service,
                price,
                discount,
                grand_total,
                payment_received,
                balance_due,
                payment,
                payment_status,
                loyalty_credit,
                saved_bill_token,
            ),
        )

        # Save the actual regular prices charged on this invoice.
        for item in service_items:
            connection.execute(
                """
                INSERT INTO invoice_items (
                    invoice_number,
                    service_name,
                    price,
                    quantity
                )
                VALUES (%s, %s, %s, %s)
                """,
                (
                    invoice_number,
                    item["service"],
                    item["price"],
                    1,
                ),
            )

        # Apply prepaid credit exactly once, or record a fully paid pay-per-wash.
        # The card row is locked (FOR UPDATE) above, so credits and progress
        # cannot be changed by two bills at once; billToken blocks replays.
        if loyalty_usage == "prepaid" and loyalty_card:
            credit_update = connection.execute(
                """
                UPDATE loyalty_cards
                SET prepaid_credits_remaining = prepaid_credits_remaining - 1
                WHERE id = %s AND prepaid_credits_remaining > 0
                """,
                (loyalty_card["id"],)
            )

            if credit_update.rowcount != 1:
                connection.rollback()
                return "Prepaid credit could not be deducted. No invoice was saved.", 409

            # Count this prepaid wash toward loyalty reward progress.
            connection.execute(
                """
                UPDATE loyalty_cards
                SET previous_paid_visits = previous_paid_visits + 1
                WHERE id = %s
                """,
                (loyalty_card["id"],)
            )

            connection.execute(
                """
                INSERT INTO loyalty_visits
                    (loyalty_card_id, invoice_number, visit_date, visit_type,
                     notes, service_name)
                VALUES (%s, %s, %s, 'prepaid', %s, %s)
                """,
                (
                    loyalty_card["id"], invoice_number, invoice_date,
                    "Prepaid loyalty credit applied",
                    service
                )
            )
            connection.execute(
                """
                INSERT INTO loyalty_redemptions
                    (loyalty_card_id, invoice_number, redemption_type,
                     redemption_date, vehicle_number, service_name)
                VALUES (%s, %s, 'prepaid', %s, %s, %s)
                """,
                (loyalty_card["id"], invoice_number, invoice_date,
                 vehicle_number, service)
            )
        elif redeem_free_wash and loyalty_card:
            reference = "LR-" + __import__("uuid").uuid4().hex[:12].upper()

            connection.execute(
                """
                INSERT INTO loyalty_visits
                    (loyalty_card_id, invoice_number, visit_date, visit_type,
                     notes, service_name)
                VALUES (%s, %s, %s, 'free_reward', %s, %s)
                """,
                (
                    loyalty_card["id"], invoice_number, invoice_date,
                    "Complimentary wash. Reference: " + reference,
                    service
                )
            )

            connection.execute(
                """
                INSERT INTO loyalty_redemptions
                    (loyalty_card_id, invoice_number, redemption_type,
                     redemption_date, vehicle_number, service_name)
                VALUES (%s, %s, 'free_reward', %s, %s, %s)
                """,
                (
                    loyalty_card["id"], invoice_number, invoice_date,
                    vehicle_number, service
                )
            )

            connection.execute(
                """
                UPDATE loyalty_cards
                SET previous_paid_visits = 0
                WHERE id = %s
                """,
                (loyalty_card["id"],)
            )

        elif (
            loyalty_card
            and loyalty_card["plan_type"] == "pay_per_wash"
            and payment_status == "PAID"
        ):
            connection.execute(
                """
                INSERT INTO loyalty_visits
                    (loyalty_card_id, invoice_number, visit_date, visit_type,
                     notes, service_name)
                VALUES (%s, %s, %s, 'paid', %s, %s)
                """,
                (
                    loyalty_card["id"], invoice_number, invoice_date,
                    "Fully paid loyalty wash",
                    service
                )
            )
            connection.execute(
                """
                UPDATE loyalty_cards
                SET previous_paid_visits = previous_paid_visits + 1
                WHERE id = %s
                """,
                (loyalty_card["id"],)
            )

        connection.commit()

    except psycopg.errors.UniqueViolation as error:
        connection.rollback()
        if error.diag.constraint_name == "idx_invoices_bill_token":
            return "This invoice was already submitted. Reload the page to start a new one.", 409
        raise

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()

    return render_template(
        "bill.html",
        invoice_number=invoice_number,
        invoice_date=invoice_date,
        customer_phone=customer_phone,
        customer_name=customer_name,
        vehicle_number=vehicle_number,
        vehicle=vehicle,
        service=service,
        service_items=service_items,
        payment=payment,
        price=price,
        discount=discount,
        subtotal=price,
        loyalty_credit=loyalty_credit,
        grand_total=grand_total,
        payment_received=payment_received,
        balance_due=balance_due,
        payment_status=payment_status,
    )

@app.route("/loyalty")
@login_required
def loyalty():
    connection = get_connection()

    try:
        cards = connection.execute("""
            SELECT *
            FROM loyalty_cards
            ORDER BY id DESC
        """).fetchall()

        return render_template(
            "loyalty/register.html",
            cards=cards,
            car_services=CAR_SERVICES,
            car_packages=CAR_PACKAGES,
            bike_packages=BIKE_PACKAGES
        )
    finally:
        connection.close()




@app.route("/loyalty/dashboard")
@login_required
def loyalty_dashboard():
    connection = get_connection()
    try:
        today = __import__("datetime").date.today().isoformat()
        stats = {
            "total": connection.execute(
                "SELECT COUNT(*) AS count FROM loyalty_cards"
            ).fetchone()["count"],
            "active": connection.execute(
                "SELECT COUNT(*) AS count FROM loyalty_cards WHERE status = 'active' AND expiry_date >= %s",
                (today,)
            ).fetchone()["count"],
            "expired": connection.execute(
                "SELECT COUNT(*) AS count FROM loyalty_cards WHERE status = 'expired' OR expiry_date < %s",
                (today,)
            ).fetchone()["count"],
            "pay_per_wash": connection.execute(
                "SELECT COUNT(*) AS count FROM loyalty_cards WHERE plan_type = 'pay_per_wash'"
            ).fetchone()["count"],
            "prepaid": connection.execute(
                "SELECT COUNT(*) AS count FROM loyalty_cards WHERE plan_type = 'prepaid'"
            ).fetchone()["count"],
        }
        recent_visits = connection.execute("""
            SELECT v.visit_date, v.visit_type, v.invoice_number,
                   c.card_number, c.customer_name, c.vehicle_number
            FROM loyalty_visits v
            JOIN loyalty_cards c ON c.id = v.loyalty_card_id
            ORDER BY v.visit_date DESC, v.id DESC
            LIMIT 10
        """).fetchall()
        return render_template(
            "loyalty/dashboard.html",
            stats=stats,
            recent_visits=recent_visits,
            active_page="dashboard"
        )
    finally:
        connection.close()


@app.route("/loyalty/invoices")
@login_required
def loyalty_invoices():
    connection = get_connection()
    try:
        card_filter = request.args.get("card_number", "").strip().upper() or None

        card_details = None
        if card_filter:
            card_details = connection.execute("""
                SELECT *
                FROM loyalty_cards
                WHERE UPPER(card_number) = %s
            """, (card_filter,)).fetchone()
        cards = connection.execute("""
            SELECT *
            FROM loyalty_cards
            ORDER BY LOWER(customer_name), id DESC
        """).fetchall()

        completed_reward_rows = connection.execute("""
            SELECT DISTINCT lr.loyalty_card_id
            FROM loyalty_redemptions lr
            JOIN loyalty_cards lc ON lc.id = lr.loyalty_card_id
            WHERE lr.redemption_type = 'free_reward'
              AND COALESCE(lc.previous_paid_visits, 0) = 0
        """).fetchall()

        completed_reward_card_ids = {
            row["loyalty_card_id"] for row in completed_reward_rows
        }
        visits = connection.execute("""
            SELECT v.visit_date, v.visit_type, v.invoice_number, v.notes,
                   v.service_name,
                   v.historical_amount,
                   v.historical_reference,
                   v.is_cancelled,
                   COALESCE(i.grand_total, v.historical_amount) AS invoice_amount,
                   i.payment_status AS invoice_status,
                   c.card_number, c.customer_name, c.customer_phone,
                   c.vehicle_number
            FROM loyalty_visits v
            JOIN loyalty_cards c ON c.id = v.loyalty_card_id
            LEFT JOIN invoices i ON i.invoice_number = v.invoice_number
            WHERE (CAST(%s AS TEXT) IS NULL OR UPPER(c.card_number) = %s)
            ORDER BY v.visit_date DESC, v.id DESC
        """, (card_filter, card_filter)).fetchall()

        redemptions = connection.execute("""
            SELECT r.redemption_date, r.redemption_type, r.invoice_number,
                   r.vehicle_number, r.service_name,
                   c.card_number, c.customer_name
            FROM loyalty_redemptions r
            JOIN loyalty_cards c ON c.id = r.loyalty_card_id
            WHERE (CAST(%s AS TEXT) IS NULL OR UPPER(c.card_number) = %s)
            ORDER BY r.redemption_date DESC, r.id DESC
        """, (card_filter, card_filter)).fetchall()

        return render_template(
            "loyalty/invoices.html",
            card_details=card_details,
            visits=visits,
            redemptions=redemptions,
            cards=cards,
            completed_reward_card_ids=completed_reward_card_ids,
            card_filter=card_filter,
            active_page="invoices"
        )
    finally:
        connection.close()


@app.route("/loyalty/<string:card_number>/redeem-free-wash", methods=["POST"])
@login_required
def redeem_free_wash(card_number):
    from datetime import date
    import uuid

    connection = get_connection()

    try:
        

        card = connection.execute(
            """
            SELECT id, card_number, customer_name, customer_phone,
                   vehicle_number, vehicle_category, plan_type,
                   previous_paid_visits, status, start_date, expiry_date
            FROM loyalty_cards
            WHERE card_number = %s
            FOR UPDATE
            """,
            (card_number.upper(),)
        ).fetchone()

        if card is None:
            connection.rollback()
            return "Loyalty card not found.", 404

        today = date.today().isoformat()

        if card["plan_type"] != "pay_per_wash":
            connection.rollback()
            return "Free rewards are only available for pay-per-wash cards.", 400

        if (
            card["status"] != "active"
            or card["start_date"] > today
            or card["expiry_date"] < today
        ):
            connection.rollback()
            return "This loyalty card is not currently active.", 400

        if int(card["previous_paid_visits"] or 0) < 5:
            connection.rollback()
            return "Five paid washes are required before redeeming a free wash.", 400

        next_number = connection.execute(
            "SELECT nextval('r1_invoice_number_seq') AS number"
        ).fetchone()["number"]
        invoice_number = f"R1-{next_number:06d}"

        service = "Free Reward Wash"
        reference = "LR-" + uuid.uuid4().hex[:12].upper()

        connection.execute(
            """
            INSERT INTO invoices (
                invoice_number, invoice_date, customer_name, customer_phone,
                vehicle_number, vehicle_category, service, price, discount,
                grand_total, payment_received, balance_due, payment_method,
                payment_status, loyalty_credit
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                invoice_number, today, card["customer_name"],
                card["customer_phone"], card["vehicle_number"],
                card["vehicle_category"], service, 0, 0, 0, 0, 0,
                "LOYALTY REWARD", "PAID", 0
            )
        )

        connection.execute(
            """
            INSERT INTO invoice_items (
                invoice_number, service_name, price, quantity
            )
            VALUES (%s, %s, %s, %s)
            """,
            (invoice_number, service, 0, 1)
        )

        connection.execute(
            """
            INSERT INTO loyalty_redemptions (
                loyalty_card_id, invoice_number, redemption_type,
                redemption_date, vehicle_number, service_name
            )
            VALUES (%s, %s, 'free_reward', %s, %s, %s)
            """,
            (
                card["id"], invoice_number, today,
                card["vehicle_number"], service
            )
        )

        connection.execute(
            """
            INSERT INTO loyalty_visits (
                loyalty_card_id, invoice_number, visit_date, visit_type,
                notes, service_name
            )
            VALUES (%s, %s, %s, 'free_reward', %s, %s)
            """,
            (
                card["id"], invoice_number, today,
                f"Complimentary wash. Reference: {reference}",
                service
            )
        )

        connection.execute(
            """
            UPDATE loyalty_cards
            SET previous_paid_visits = 0
            WHERE id = %s
            """,
            (card["id"],)
        )

        connection.commit()

        return redirect(url_for(
            "loyalty_customer_details",
            card_number=card["card_number"]
        ))

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()


@app.route("/loyalty/<string:card_number>")
@login_required
def loyalty_customer_details(card_number):
    connection = get_connection()
    try:
        card = connection.execute("""
            SELECT *
            FROM loyalty_cards
            WHERE card_number = %s
        """, (card_number.upper(),)).fetchone()

        if card is None:
            return "Loyalty card not found", 404

        visits = connection.execute("""
            SELECT
                v.visit_date,
                v.visit_type,
                v.invoice_number,
                v.service_name,
                v.notes,

                v.historical_amount,
                v.is_cancelled,
                i.grand_total AS invoice_amount,
                i.payment_status AS invoice_status
            FROM loyalty_visits v
            LEFT JOIN invoices i
                ON i.invoice_number = v.invoice_number
            WHERE v.loyalty_card_id = %s
            ORDER BY v.visit_date DESC, v.id DESC
        """, (card["id"],)).fetchall()

        redemptions = connection.execute("""
            SELECT
                redemption_date,
                redemption_type,
                invoice_number,
                vehicle_number,
                service_name
            FROM loyalty_redemptions
            WHERE loyalty_card_id = %s
            ORDER BY redemption_date DESC, invoice_number DESC
        """, (card["id"],)).fetchall()

        payment_summary = connection.execute("""
            SELECT
                COALESCE(SUM(
                    CASE
                        WHEN v.visit_type = 'paid'
                         AND i.payment_status = 'PAID'
                        THEN i.payment_received
                        ELSE 0
                    END
                ), 0) AS amount_paid,
                COALESCE(SUM(
                    CASE
                        WHEN v.visit_type = 'prepaid'
                         AND i.payment_status != 'CANCELLED'
                        THEN i.loyalty_credit
                        ELSE 0
                    END
                ), 0) AS service_credit_value
            FROM loyalty_visits v
            LEFT JOIN invoices i
                ON i.invoice_number = v.invoice_number
            WHERE v.loyalty_card_id = %s
        """, (card["id"],)).fetchone()

        prepaid_summary = connection.execute("""
            SELECT COUNT(*) AS credits_used
            FROM loyalty_redemptions
            WHERE loyalty_card_id = %s
              AND redemption_type = 'prepaid'
        """, (card["id"],)).fetchone()

        package_summary = connection.execute("""
            SELECT
                amount_paid,
                discount_amount,
                washes_purchased,
                purchase_date
            FROM loyalty_packages
            WHERE loyalty_card_id = %s
            ORDER BY id DESC
            LIMIT 1
        """, (card["id"],)).fetchone()

        reward_summary = connection.execute("""
            SELECT COUNT(*) AS paid_washes
            FROM loyalty_visits v
            JOIN invoices i
                ON i.invoice_number = v.invoice_number
            WHERE v.loyalty_card_id = %s
              AND v.visit_type = 'paid'
              AND i.payment_status = 'PAID'
        """, (card["id"],)).fetchone()
        return render_template(
            "loyalty/customer_details.html",
            card=card,
            visits=visits,
            redemptions=redemptions,
            payment_summary=payment_summary,
            prepaid_summary=prepaid_summary,
            package_summary=package_summary,
            reward_summary=reward_summary,
            active_page="customers",
            loyalty_header_title="CUSTOMER DETAILS"
        )
    finally:
        connection.close()

@app.route("/loyalty/customers")
@login_required
def loyalty_customers():
    connection = get_connection()
    try:
        cards = connection.execute("""
            SELECT
                lc.*,
                GREATEST(
                    COALESCE(lc.previous_paid_visits, 0) - COALESCE(cancelled.cancelled_count, 0),
                    0
                ) AS display_paid_visits
            FROM loyalty_cards lc
            LEFT JOIN (
                SELECT loyalty_card_id, COUNT(*) AS cancelled_count
                FROM loyalty_visits
                WHERE visit_type = 'historical_paid'
                  AND is_cancelled = TRUE
                GROUP BY loyalty_card_id
            ) cancelled ON cancelled.loyalty_card_id = lc.id
            ORDER BY LOWER(lc.customer_name), lc.id DESC
        """).fetchall()

        completed_reward_rows = connection.execute("""
            SELECT DISTINCT lr.loyalty_card_id
            FROM loyalty_redemptions lr
            JOIN loyalty_cards lc ON lc.id = lr.loyalty_card_id
            WHERE lr.redemption_type = 'free_reward'
              AND COALESCE(lc.previous_paid_visits, 0) = 0
        """).fetchall()
        completed_reward_card_ids = {
            row["loyalty_card_id"] for row in completed_reward_rows
        }

        return render_template(
            "loyalty/customers.html",
            cards=cards,
            completed_reward_card_ids=completed_reward_card_ids,
            active_page="customers"
        )
    finally:
        connection.close()


@app.route("/loyalty/register", methods=["POST"])
@login_required
def register_loyalty_card():
    from datetime import date
    from calendar import monthrange
    import json

    customer_name = request.form.get("customer_name", "").strip()
    customer_phone = request.form.get("customer_phone", "").strip()
    card_number = request.form.get("card_number", "").strip().upper()
    vehicle_number = request.form.get("vehicle_number", "").strip().upper()
    vehicle_category = request.form.get("vehicle_category", "").strip()
    plan_type = request.form.get("plan_type", "").strip()
    registration_type = request.form.get("registration_type", "new").strip()
    start_date = request.form.get("start_date", "").strip()
    expiry_date = request.form.get("expiry_date", "").strip()
    history_notes = request.form.get("history_notes", "").strip()

    previous_visit_dates_raw = request.form.get(
        "previous_visit_dates", ""
    ).strip()
    previous_visit_details_raw = request.form.get(
        "previous_visit_details", ""
    ).strip()

    historical_reward_redeemed = (
        request.form.get("historical_reward_redeemed") == "yes"
    )


    if not all([
        customer_name, customer_phone, card_number, vehicle_number,
        vehicle_category, plan_type, start_date, expiry_date
    ]):
        return "Please complete all required fields.", 400

    allowed_categories = {
        "Hatchback", "Sedan/LUV", "SUV/MUV", "Premium Cars", "Bike"
    }

    if vehicle_category not in allowed_categories:
        return "Invalid vehicle category.", 400

    if plan_type not in {"pay_per_wash", "prepaid"}:
        return "Invalid loyalty plan.", 400

    if registration_type not in {"new", "existing"}:
        return "Invalid registration type.", 400

    if not customer_phone.isdigit() or len(customer_phone) != 10:
        return "Enter a valid 10-digit mobile number.", 400


    try:
        start = date.fromisoformat(start_date)
        expiry = date.fromisoformat(expiry_date)
    except ValueError:
        return "Enter valid start and expiry dates.", 400

    if expiry <= start:
        return "Expiry date must be after the start date.", 400

    # Parse each historical wash and validate its date, category and service.
    try:
        previous_visit_details = json.loads(
            previous_visit_details_raw or "[]"
        )
    except (ValueError, TypeError):
        return "Invalid historical wash details.", 400

    if not isinstance(previous_visit_details, list):
        return "Invalid historical wash details.", 400

    if len(previous_visit_details) > 5:
        return "Enter no more than five previous paid washes.", 400

    if any(
        not isinstance(item, dict)
        or not isinstance(item.get("date"), str)
        or not isinstance(item.get("vehicle_category"), str)
        or not isinstance(item.get("service_name"), str)
        for item in previous_visit_details
    ):
        return "Each historical wash needs a date, vehicle category and service/package.", 400

    previous_visit_dates = [
        item.strip()
        for item in previous_visit_dates_raw.splitlines()
        if item.strip()
    ]

    detail_dates = [item["date"].strip() for item in previous_visit_details]

    if previous_visit_dates != detail_dates:
        return "Historical wash dates and details do not match. Review each entry.", 400

    if any(
        not item["date"].strip()
        or not item["vehicle_category"].strip()
        or not item["service_name"].strip()
        for item in previous_visit_details
    ):
        return "Complete the date, vehicle category and service/package for every historical wash.", 400

    if len(previous_visit_dates) > 5:
        return "Enter no more than five previous paid-wash dates.", 400

    try:
        previous_visit_dates = [
            date.fromisoformat(item)
            for item in previous_visit_dates
        ]
    except ValueError:
        return "Use YYYY-MM-DD for every previous paid-wash date.", 400

    allowed_historical_categories = {
        "Hatchback", "Sedan/LUV", "SUV/MUV", "Premium Cars", "Bike"
    }

    for item in previous_visit_details:
        category = item["vehicle_category"].strip()
        service_name = item["service_name"].strip()

        if category not in allowed_historical_categories:
            return "Invalid vehicle category in historical wash details.", 400

        if category == "Bike":
            valid_services = set(BIKE_PACKAGES.keys())
        else:
            valid_services = (
                set(CAR_SERVICES.get(category, {}).keys())
                | set(CAR_PACKAGES.get(category, {}).keys())
            )

        if service_name not in valid_services:
            return "The selected historical service/package is not valid for its vehicle category.", 400

    if len(set(previous_visit_dates)) != len(previous_visit_dates):
        return "Duplicate previous wash dates are not allowed.", 400

    if previous_visit_dates != sorted(previous_visit_dates):
        return "Enter previous wash dates in chronological order.", 400

    if any(
        visit_date > date.today()
        or visit_date < start
        or visit_date > expiry
        for visit_date in previous_visit_dates
    ):
        return "Previous wash dates must fall within the card's valid dates and cannot be in the future.", 400

    # Previous paid-wash dates and reward history apply to both plans.

    if historical_reward_redeemed and len(previous_visit_dates) != 5:
        return "Record five previous paid washes before marking the sixth-wash reward as redeemed.", 400

    if registration_type == "new":
        if start != date.today():
            return "For a new card, the start date must be today.", 400

        target_month = start.month + 6
        target_year = start.year + (target_month - 1) // 12
        target_month = (target_month - 1) % 12 + 1

        expected_expiry = date(
            target_year,
            target_month,
            min(start.day, monthrange(target_year, target_month)[1])
        )

        if expiry != expected_expiry:
            return "New loyalty cards must expire six months after their start date.", 400

        if previous_visit_dates or historical_reward_redeemed:
            return "New cards cannot have previous washes or a redeemed reward.", 400


    # Store paid-wash progress for both loyalty plans.
    # A redeemed sixth-wash reward starts the next cycle at zero.
    previous_paid_visits = (
        0 if historical_reward_redeemed else len(previous_visit_dates)
    )

    connection = get_connection()

    try:
        existing_card = connection.execute(
            "SELECT id FROM loyalty_cards WHERE card_number = %s",
            (card_number,)
        ).fetchone()

        if existing_card:
            return "That loyalty card number is already registered.", 409

        connection.execute("""
            INSERT INTO customers (customer_phone, customer_name)
            VALUES (%s, %s)
            ON CONFLICT(customer_phone)
            DO UPDATE SET customer_name = excluded.customer_name
        """, (customer_phone, customer_name))

        cursor = connection.execute("""
            INSERT INTO loyalty_cards (
                card_number, customer_name, customer_phone,
                vehicle_number, vehicle_category, plan_type,
                start_date, expiry_date, status,
                previous_paid_visits, prepaid_credits_remaining,
                history_notes
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
        """, (
            card_number,
            customer_name,
            customer_phone,
            vehicle_number,
            vehicle_category,
            plan_type,
            start_date,
            expiry_date,
            "active" if expiry >= date.today() else "expired",
            previous_paid_visits,
            0,
            history_notes
        ))

        card_id = cursor.fetchone()["id"]

        # Record the prepaid five-wash package payment once.
        if plan_type == "prepaid":
            if vehicle_category == "Bike":
                normal_wash_price = BIKE_PACKAGES["Basic Wash"]["selling_price"]
            else:
                normal_wash_price = CAR_SERVICES[vehicle_category]["Wash"]

            package_base_amount = round(normal_wash_price * 5, 2)
            package_discount = 250.0
            package_amount_paid = round(
                package_base_amount - package_discount, 2
            )

            if package_amount_paid <= 0:
                raise ValueError("Invalid prepaid package amount.")

            connection.execute("""
                INSERT INTO loyalty_packages (
                    loyalty_card_id,
                    invoice_number,
                    purchase_date,
                    washes_purchased,
                    amount_paid,
                    discount_amount,
                    credits_remaining
                )
                VALUES (%s, NULL, %s, 5, %s, %s, 0)
            """, (
                card_id,
                date.today().isoformat(),
                package_amount_paid,
                package_discount
            ))

        # Record each verified historical paid wash without charging credits.
        for visit_date, visit_detail in zip(
            previous_visit_dates, previous_visit_details
        ):
            category = visit_detail["vehicle_category"].strip()
            service_name = visit_detail["service_name"].strip()

            if category == "Bike":
                historical_amount = BIKE_PACKAGES[service_name]["selling_price"]
            elif service_name in CAR_SERVICES.get(category, {}):
                historical_amount = CAR_SERVICES[category][service_name]
            else:
                historical_amount = CAR_PACKAGES[category][service_name]["price"]

            connection.execute("""
                INSERT INTO loyalty_visits (
                    loyalty_card_id, invoice_number, visit_date,
                    visit_type, notes, service_name, historical_reference,
                    historical_amount, vehicle_category
                )
                VALUES (
                    %s, NULL, %s, 'historical_paid', %s, %s,
                    'HIST-' || LPAD(
                        nextval('r1_historical_reference_seq')::TEXT,
                        4, '0'
                    ),
                    %s, %s
                )
            """, (
                card_id,
                visit_date.isoformat(),
                "Historical paid wash; amount estimated from configured price.",
                service_name,
                historical_amount,
                category
            ))

        # Preserve the reward-redemption information without inventing
        # a redemption date when the historical date is unknown.
        if historical_reward_redeemed:
            reward_note = (
                "Historical sixth-wash reward was already redeemed; "
                "redemption date not provided."
            )
            history_notes = (
                f"{history_notes}\n{reward_note}".strip()
            )

            connection.execute("""
                UPDATE loyalty_cards
                SET history_notes = %s
                WHERE id = %s
            """, (history_notes, card_id))

        connection.commit()
        return redirect(url_for(
            "loyalty_customer_details",
            card_number=card_number
        ))

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
