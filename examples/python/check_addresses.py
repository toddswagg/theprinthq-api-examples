#!/usr/bin/env python3
"""Optional USPS address check. Print the statuses the API returns."""

from printhq import ADDRESS_AUDIENCE_NAME, SAMPLE, api, ensure_audience, load_config, print_json, run_example


def main() -> None:
    config = load_config()
    audience = ensure_audience(
        config,
        ADDRESS_AUDIENCE_NAME,
        "Fictional contacts used to demonstrate USPS address checks.",
    )
    existing = api(config, "GET", f"/v1/audiences/{audience['id']}/contacts", query={"limit": 1})
    if not (existing.get("data") or []):
        api(config, "POST", f"/v1/audiences/{audience['id']}/contacts", body={"contacts": SAMPLE["list"]})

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
    print(
        '\nAn order mails every contact that is not undeliverable. To test a returned piece in test mode, put "return to sender" in mail_address_line1.'
    )


if __name__ == "__main__":
    run_example(main)
