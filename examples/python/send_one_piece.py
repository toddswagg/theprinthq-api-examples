#!/usr/bin/env python3
"""Send one piece from a CRM. POST /v1/orders with `to` returns a recipient."""

from printhq import (
    SAMPLE,
    api,
    ensure_front_template,
    ensure_sender_address,
    idempotency_key,
    load_config,
    print_json,
    recipient_from_to_order,
    run_example,
)


def main() -> None:
    config = load_config()
    ensure_sender_address(config)
    template = ensure_front_template(config)

    contact = dict(SAMPLE["crm_contact"])
    contact["metadata"] = {**contact.get("metadata", {}), "trigger": "crm.contact.created"}

    created = api(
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
    recipient = recipient_from_to_order(created)
    print_json(
        "Created piece",
        {
            "recipient_id": recipient.get("id"),
            "order_id": recipient.get("order_id"),
            "status": recipient.get("status"),
            "mail_date": recipient.get("mail_date"),
        },
    )

    recipients = api(config, "GET", f"/v1/orders/{recipient['order_id']}/recipients")
    print_json("Recipients on this order", recipients.get("data") or recipients)
    print(f"\nCancel until the cutoff with POST /v1/recipients/{recipient['id']}/cancel")


if __name__ == "__main__":
    run_example(main)
