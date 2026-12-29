#!/usr/bin/env python3
"""Mail a list with POST /v1/orders and `records`, then show the reusable audience path."""

from printhq import (
    SAMPLE,
    api,
    ensure_front_template,
    ensure_sender_address,
    idempotency_key,
    load_config,
    poll_proof,
    print_json,
)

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

if order.get("status") in {"draft", "proofs_ready"}:
    proof = api(config, "POST", f"/v1/orders/{order['id']}/proofs")
    finished = poll_proof(config, proof["id"])
    print_json("Proof", {"id": finished.get("id"), "status": finished.get("status")})
    quote = api(config, "GET", f"/v1/orders/{order['id']}/quote")
    print_json(
        "Quote (amounts come from the API, not this repo)",
        {
            "quantity": quote.get("quantity"),
            "unit_price_cents": quote.get("unit_price_cents"),
            "total_cents": quote.get("total_cents"),
            "shortfall_cents": quote.get("shortfall_cents"),
        },
    )
    paid = api(config, "POST", f"/v1/orders/{order['id']}/submit", idempotency=idempotency_key("list-submit"))
    print_json("Submitted", {"id": paid.get("id"), "status": paid.get("status")})

audience = api(
    config,
    "POST",
    "/v1/audiences",
    body={
        "name": "Northwind welcome list",
        "description": "Reusable sample audience for later mailings.",
        "tags": ["welcome", "sample"],
    },
)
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
proof = api(config, "POST", f"/v1/orders/{reusable['id']}/proofs")
poll_proof(config, proof["id"])
quote = api(config, "GET", f"/v1/orders/{reusable['id']}/quote")
print_json("Audience order quote", {"order_id": reusable["id"], "quantity": quote.get("quantity"), "total_cents": quote.get("total_cents")})
paid = api(
    config,
    "POST",
    f"/v1/orders/{reusable['id']}/submit",
    idempotency=idempotency_key("audience-submit"),
)
print_json("Audience order submitted", {"id": paid.get("id"), "status": paid.get("status")})
