#!/usr/bin/env python3
"""Quickstart: return address, sample postcard, one CRM-style piece."""

from printhq import (
    SAMPLE,
    api,
    ensure_front_template,
    ensure_sender_address,
    idempotency_key,
    load_config,
    print_json,
)

config = load_config()
account = api(config, "GET", "/v1/account")
print_json("Account", {"id": account.get("id"), "name": account.get("name"), "mode": account.get("mode")})

sender = ensure_sender_address(config)
print_json("Sender address", {"id": sender.get("id"), "label": sender.get("label")})

template = ensure_front_template(config)
print_json(
    "Front template",
    {"id": template.get("id"), "name": template.get("name"), "piece_type": template.get("piece_type")},
)

order = api(
    config,
    "POST",
    "/v1/orders",
    idempotency=idempotency_key("crm"),
    body={
        "front_template_id": template["id"],
        "mail_class": "first_class",
        "description": "CRM welcome card",
        "to": SAMPLE["crm_contact"],
    },
)
print_json(
    "Order created from one CRM contact",
    {
        "id": order.get("id"),
        "status": order.get("status"),
        "mail_date": order.get("mail_date"),
        "recipient_count": order.get("recipient_count"),
    },
)
print(
    "\nNothing is charged on a `to` call. Pieces that share a design and mail date join one order, paid at the 1 PM Pacific cutoff."
)
