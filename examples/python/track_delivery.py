#!/usr/bin/env python3
"""Track an order and its pieces. Prefer webhooks in production."""

from printhq import api, load_config, print_json, run_example


def main() -> None:
    config = load_config()
    order_id = config["order_id"]
    if not order_id:
        orders = api(config, "GET", "/v1/orders", query={"limit": 1})
        rows = orders.get("data") or []
        if not rows:
            raise SystemExit("No orders found. Create one first, or set PRINTHQ_ORDER_ID.")
        order_id = rows[0]["id"]

    order = api(config, "GET", f"/v1/orders/{order_id}")
    print_json(
        "Order",
        {
            "id": order.get("id"),
            "status": order.get("status"),
            "mail_date": order.get("mail_date"),
            "mailed_quantity": order.get("mailed_quantity"),
            "design_check": order.get("design_check"),
        },
    )

    recipients = api(config, "GET", f"/v1/orders/{order_id}/recipients", query={"limit": 25})
    print_json(
        "Pieces",
        [{"id": row.get("id"), "status": row.get("status"), "tracking": row.get("tracking")} for row in recipients.get("data") or []],
    )

    recipient_id = config["recipient_id"] or ((recipients.get("data") or [{}])[0].get("id"))
    if recipient_id:
        piece = api(config, "GET", f"/v1/recipients/{recipient_id}")
        print_json("One piece", {"id": piece.get("id"), "status": piece.get("status"), "tracking": piece.get("tracking")})
        scans = api(config, "GET", f"/v1/recipients/{recipient_id}/scans")
        print_json("USPS scans", scans)


if __name__ == "__main__":
    run_example(main)
