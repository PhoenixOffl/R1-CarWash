from flask import Flask, render_template, request, redirect
from database import create_tables, get_connection

app = Flask(__name__)


create_tables()


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/dashboard")
def dashboard():

    connection = get_connection()

    total_invoices = connection.execute(
        "SELECT COUNT(*) AS count FROM invoices"
    ).fetchone()["count"]

    total_sales = connection.execute(
    """
    SELECT COALESCE(SUM(grand_total), 0) AS total
    FROM invoices
    WHERE payment_status != 'CANCELLED'
    """
    ).fetchone()["total"]

    total_received = connection.execute(
    """
    SELECT COALESCE(SUM(payment_received), 0) AS total
    FROM invoices
    WHERE payment_status != 'CANCELLED'
    """
    ).fetchone()["total"]

    total_pending = connection.execute(
    """
    SELECT COALESCE(SUM(balance_due), 0) AS total
    FROM invoices
    WHERE payment_status != 'CANCELLED'
    """
    ).fetchone()["total"]

    connection.close()

    return render_template(
        "dashboard.html",
        total_invoices=total_invoices,
        total_sales=total_sales,
        total_received=total_received,
        total_pending=total_pending
    )


@app.route("/invoices")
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
            WHERE invoice_number = ?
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

        invoices.append(invoice_data)

    print("INVOICE HISTORY:", [(i["invoice_number"], i["service"]) for i in invoices])

    connection.close()

    return render_template(
        "invoices.html",
        invoices=invoices
    )

@app.route("/customers")
def customers():

    connection = get_connection()

    customers = connection.execute(
        """
        SELECT
            c.customer_name,
            c.customer_phone,
            COUNT(i.id) AS total_visits,
            COALESCE(SUM(i.grand_total), 0) AS total_spent
        FROM customers c
        LEFT JOIN invoices i
            ON c.customer_phone = i.customer_phone
            AND i.payment_status != 'CANCELLED'
        GROUP BY c.customer_phone, c.customer_name
        ORDER BY c.customer_name
        """
    ).fetchall()

    connection.close()

    return render_template(
        "customers.html",
        customers=customers
    )

@app.route("/customer-by-phone/<phone>")
def customer_by_phone(phone):

    connection = get_connection()

    customer = connection.execute(
        """
        SELECT customer_name, customer_phone
        FROM customers
        WHERE customer_phone = ?
        """,
        (phone,)
    ).fetchone()

    connection.close()

    if customer is None:
        return {"found": False}

    return {
        "found": True,
        "customer_name": customer["customer_name"],
        "customer_phone": customer["customer_phone"]
    }

@app.route("/customer/<phone>")
def customer_details(phone):

    connection = get_connection()

    customer = connection.execute(
        """
        SELECT *
        FROM customers
        WHERE customer_phone = ?
        """,
        (phone,)
    ).fetchone()

    vehicles = connection.execute(
        """
        SELECT DISTINCT vehicle_number
        FROM invoices
        WHERE customer_phone = ?
          AND payment_status != 'CANCELLED'
          AND vehicle_number != ''
        ORDER BY vehicle_number
        """,
        (phone,)
    ).fetchall() 

    if customer is None:
        connection.close()
        return "Customer not found", 404

    invoices = connection.execute(
        """
        SELECT *
        FROM invoices
        WHERE customer_phone = ?
        AND payment_status != 'CANCELLED'
        ORDER BY id DESC
        """,
        (phone,)
    ).fetchall()

    connection.close()

    return render_template(
        "customer_details.html",
        customer=customer,
        invoices=invoices,
        vehicles=vehicles
    )


@app.route("/delete-invoice/<invoice_number>")
def delete_invoice(invoice_number):

    connection = get_connection()

    connection.execute(
        """
        UPDATE invoices
        SET payment_status = 'CANCELLED'
        WHERE invoice_number = ?
        """,
        (invoice_number,)
    )

    connection.commit()
    connection.close()

    return redirect("/invoices")


@app.route("/invoice/<invoice_number>")
def view_invoice(invoice_number):

    connection = get_connection()

    invoice = connection.execute(
        "SELECT * FROM invoices WHERE invoice_number = ?",
        (invoice_number,)
    ).fetchone()

    service_rows = connection.execute(
        """
        SELECT service_name, price, quantity
        FROM invoice_items
        WHERE invoice_number = ?
        ORDER BY id
        """,
        (invoice_number,)
    ).fetchall()

    service_items = []

    for row in service_rows:
        service_items.append({
            "service": row["service_name"],
            "price": row["price"],
            "quantity": row["quantity"]
        })

    connection.close()

    if invoice is None:
        return "Invoice not found", 404

    return render_template(
        "bill.html",
        invoice_number=invoice["invoice_number"],
        invoice_date=invoice["invoice_date"],
        customer_phone=invoice["customer_phone"],
        customer_name=invoice["customer_name"],
        vehicle_number=invoice["vehicle_number"],
        vehicle=invoice["vehicle_category"],
        service=invoice["service"],
        service_items=service_items,
        payment=invoice["payment_method"],
        price=invoice["price"],
        discount=invoice["discount"],
        subtotal=invoice["price"],
        grand_total=invoice["grand_total"],
        payment_received=invoice["payment_received"],
        balance_due=invoice["balance_due"],
        payment_status=invoice["payment_status"]
    )


@app.route("/edit-invoice/<invoice_number>", methods=["GET", "POST"])
def edit_invoice(invoice_number):

    connection = get_connection()

    invoice = connection.execute(
        "SELECT * FROM invoices WHERE invoice_number = ?",
        (invoice_number,)
    ).fetchone()

    if invoice is None:
        connection.close()
        return "Invoice not found", 404

    if invoice["payment_status"] == "CANCELLED":
        connection.close()
        return redirect("/invoice/" + invoice_number)

    service_items = connection.execute(
        """
        SELECT service_name, price, quantity
        FROM invoice_items
        WHERE invoice_number = ?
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
                customer_name = ?,
                customer_phone = ?,
                vehicle_number = ?,
                service = ?,
                price = ?,
                discount = ?,
                grand_total = ?,
                payment_received = ?,
                balance_due = ?,
                payment_status = ?
            WHERE invoice_number = ?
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
            WHERE invoice_number = ?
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
                VALUES (?, ?, ?, ?)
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
def generate_bill():

    customer_name = request.form.get("customerName")
    customer_phone = request.form.get("customerPhone")
    vehicle_number = request.form.get("vehicleNumber")
    vehicle = request.form.get("vehicle")
    services = request.form.getlist("services[]")
    prices = request.form.getlist("prices[]")
    payment = request.form.get("payment")
    discount = float(request.form.get("discount") or 0)
    payment_received = float(request.form.get("paymentReceived") or 0)

    if discount < 0:
        discount = 0

    if payment_received < 0:
        payment_received = 0

    rates = {

        "Hatchback": {
            "Wash": 550,
            "Wash & Wax": 1199,
            "Interior Cleaning": 2499,
            "Exterior Polish": 4499,
            "A/C Duct Cleaning": 999
        },

        "Sedan/LUV": {
            "Wash": 650,
            "Wash & Wax": 1499,
            "Interior Cleaning": 3499,
            "Exterior Polish": 6499,
            "A/C Duct Cleaning": 1299
        },

        "SUV/MUV": {
            "Wash": 750,
            "Wash & Wax": 1799,
            "Interior Cleaning": 4499,
            "Exterior Polish": 8999,
            "A/C Duct Cleaning": 1599
        },

        "Premium Cars": {
            "Wash": 850,
            "Wash & Wax": 1999,
            "Interior Cleaning": 6999,
            "Exterior Polish": 11999,
            "A/C Duct Cleaning": 1799
        },

        "Bike": {
            "Basic Wash": 150,
            "Foam Wash": 200,
            "Standard Wash + Polish": 250,
            "Premium Wash + Polish + Degreasing + Chain Clean + Chain Lube": 400
        }
    }

    subtotal = 0

    for price in prices:
        subtotal += float(price or 0)

    price = subtotal

    service = ", ".join(services)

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

        # Save invoice to database

    connection = get_connection()

    # Save / update customer
    if customer_phone:
        connection.execute(
            """
            INSERT INTO customers (
                customer_phone,
                customer_name
            )
            VALUES (?, ?)
            ON CONFLICT(customer_phone)
            DO UPDATE SET customer_name = excluded.customer_name
            """,
            (
                customer_phone,
                customer_name
            )
        )

    # Generate next invoice number
    last_invoice = connection.execute(
        "SELECT id FROM invoices ORDER BY id DESC LIMIT 1"
    ).fetchone()

    if last_invoice:
        next_number = last_invoice["id"] + 1
    else:
        next_number = 1

    invoice_number = f"R1-{next_number:06d}"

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
            payment_status
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            invoice_number,
            __import__("datetime").date.today().isoformat(),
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
            payment_status
        )
    )

        # Save individual service items
    for i in range(len(services)):
        connection.execute(
            """
            INSERT INTO invoice_items (
                invoice_number,
                service_name,
                price,
                quantity
            )
            VALUES (?, ?, ?, ?)
            """,
            (
                invoice_number,
                services[i],
                float(prices[i] or 0),
                1
            )
        )

    connection.commit()
    connection.close() 

   
    service_items = []

    for i in range(len(services)):
        service_items.append({
            "service": services[i],
            "price": float(prices[i] or 0)
        })

  
    return render_template(
        "bill.html",
        invoice_number=invoice_number,
        invoice_date=__import__("datetime").date.today().isoformat(),
        customer_phone=customer_phone,
        customer_name=customer_name,
        vehicle_number=vehicle_number,
        vehicle=vehicle,
        service=service,
        service_items=service_items,
        payment=payment,
        price=price,
        discount=discount,
        subtotal=subtotal,
        grand_total=grand_total,
        payment_received=payment_received,
        balance_due=balance_due,
        payment_status=payment_status
        
    )


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)