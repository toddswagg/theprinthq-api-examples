#!/usr/bin/env python3
"""Send one piece from a CRM. Recommended: POST /v1/orders with `to`."""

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
ensure_sender_address(config)
template = ensure_front_template(config)

contact = dict(SAMPLE["crm_contact"])
contact["metadata"] = {**contact.get("metadata", {}), "trigger": "crm.contact.created"}

order = api(
    config,
    "POST",
    "/v1/orders",
    idempotency=idempotency_key("crm-piece"),
    body={
        "front_template_id": template["id"],
        "mail_class": "first_class",
        "description": "One postcard from the CRM",
        "to": contact,
    },
)
print_json("Created piece", {"order_id": order.get("id"), "status": order.get("status"), "mail_date": order.get("mail_date")})

recipients = api(config, "GET", f"/v1/orders/{order['id']}/recipients")
print_json("Recipients on this order", recipients.get("data") or recipients)
rows = recipients.get("data") or []
if rows:
    print(f"\nCancel until the cutoff with POST /v1/recipients/{rows[0]['id']}/cancel")
