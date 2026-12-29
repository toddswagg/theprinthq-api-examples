#!/usr/bin/env python3
"""Mail a list with POST /v1/orders and `records`, then show the reusable audience path."""

from printhq import (
    AUDIENCE_NAME,
    SAMPLE,
    api,
    ensure_audience,
    ensure_front_template,
    ensure_order_proof,
    ensure_sender_address,
    idempotency_key,
    load_config,
    poll_records_order,
    print_json,
    run_example,
)


def main() -> None:
    config = load_config()
    ensure_sender_address(config)
    template = ensure_front_template(config)

    order = api(
        config,
        "POST",
        "/v1/orders",
        idempotency=idempotency_key("list"),
        body={
            "front_template_id": template["id"],
            "mail_class": "first_class",
            "description": "Welcome list, one call",
            "records": SAMPLE["list"],
        },
    )
    print_json(
        "List order",
        {
            "id": order.get("id"),
            "status": order.get("status"),
            "mail_date": order.get("mail_date"),
            "recipient_count": order.get("recipient_count"),
        },
    )

    paid_list = poll_records_order(config, order["id"])
    print_json(
        "Records order after automatic proof and payment",
        {"id": paid_list.get("id"), "status": paid_list.get("status"), "mail_date": paid_list.get("mail_date")},
    )

    audience = ensure_audience(config, AUDIENCE_NAME, "Reusable sample audience for later mailings.")
    existing = api(config, "GET", f"/v1/audiences/{audience['id']}/contacts", query={"limit": 1})
    if not (existing.get("data") or []):
        api(config, "POST", f"/v1/audiences/{audience['id']}/contacts", body={"contacts": SAMPLE["list"]})
    reusable = api(
        config,
        "POST",
        "/v1/orders",
        idempotency=idempotency_key("audience"),
        body={
            "front_template_id": template["id"],
            "mail_class": "first_class",
            "description": "Welcome list from a saved audience",
            "audience_id": audience["id"],
        },
    )
    ensure_order_proof(config, reusable["id"])
    quote = api(config, "GET", f"/v1/orders/{reusable['id']}/quote")
    print_json(
        "Audience order quote",
        {"order_id": reusable["id"], "quantity": quote.get("quantity"), "total_cents": quote.get("total_cents")},
    )
    paid = api(
        config,
        "POST",
        f"/v1/orders/{reusable['id']}/submit",
        idempotency=idempotency_key("audience-submit"),
    )
    print_json("Audience order submitted", {"id": paid.get("id"), "status": paid.get("status")})


if __name__ == "__main__":
    run_example(main)
