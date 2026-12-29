#!/usr/bin/env python3
"""Optional USPS address check on a saved audience. Orders are checked again before print."""

from printhq import SAMPLE, api, load_config, print_json

config = load_config()
audience = api(
    config,
    "POST",
    "/v1/audiences",
    body={
        "name": "Address check sample",
        "description": "Fictional contacts used to demonstrate USPS address checks.",
    },
)
contacts = list(SAMPLE["list"]) + [
    {
        "first_name": "Casey",
        "last_name": "Morgan",
        "mail_address_line1": "1 Incomplete",
        "mail_city": "Portland",
        "mail_state": "OR",
        "mail_zip": "00000",
    }
]
api(config, "POST", f"/v1/audiences/{audience['id']}/contacts", body={"contacts": contacts})

quote = api(config, "GET", f"/v1/audiences/{audience['id']}/validation_quote")
print_json("Address-check quote (amounts come from the API)", quote)

checked = api(config, "POST", f"/v1/audiences/{audience['id']}/validate")
print_json(
    "Audience after validation",
    {"id": checked.get("id"), "validation_state": checked.get("validation_state"), "counts": checked.get("counts")},
)

listed = api(config, "GET", f"/v1/audiences/{audience['id']}/contacts", query={"limit": 25})
print_json(
    "Contact validation",
    [
        {
            "id": row.get("id"),
            "name": " ".join(part for part in [row.get("first_name"), row.get("last_name")] if part),
            "mail_address_line1": row.get("mail_address_line1"),
            "validation_status": row.get("validation_status"),
        }
        for row in listed.get("data") or []
    ],
)
