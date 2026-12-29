#!/usr/bin/env python3
"""Create a webhook and verify PrintHQ-Signature on incoming events."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from printhq import api, load_config, print_json, run_example

SEEN: set[str] = set()


def header_value(headers, name: str) -> str:
    target = name.lower()
    for key, value in headers.items():
        if key.lower() == target:
            return value
    return ""


def verify_signature(raw_body: bytes, headers, secret: str) -> bool:
    timestamp = header_value(headers, "PrintHQ-Timestamp")
    received = header_value(headers, "PrintHQ-Signature")
    if not timestamp or not secret:
        return False
    expected = hmac.new(secret.encode(), f"{timestamp}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, received)


class Handler(BaseHTTPRequestHandler):
    secret = ""

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        if not verify_signature(raw, self.headers, self.secret):
            self.send_response(401)
            self.end_headers()
            self.wfile.write(b'{"error":"invalid_signature"}')
            return
        event = json.loads(raw.decode())
        event_id = event.get("id")
        if event_id and event_id in SEEN:
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"duplicate")
            return
        if event_id:
            SEEN.add(event_id)
        print(f"Verified {event.get('event')} {event_id or '(no id)'} status={((event.get('data') or {}).get('status'))}")
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, format: str, *args) -> None:  # noqa: A003
        return


def main() -> None:
    config = load_config()
    created = api(
        config,
        "POST",
        "/v1/webhooks",
        body={
            "url": config["webhook_url"],
            "events": [
                "order.paid",
                "order.shipped",
                "order.delivered",
                "order.design_check_updated",
                "recipient.mailed",
                "recipient.delivered",
                "recipient.returned",
                "recipient.failed",
            ],
        },
    )
    print_json(
        "Webhook created. Store the secret; it is shown on create.",
        {"id": created.get("id"), "url": created.get("url"), "events": created.get("events"), "secret": created.get("secret")},
    )
    secret = config["webhook_secret"] or created.get("secret") or ""
    if os.environ.get("PRINTHQ_WEBHOOK_LISTEN") == "true":
        Handler.secret = secret
        server = HTTPServer(("127.0.0.1", config["webhook_port"]), Handler)
        print(f"Listening on http://127.0.0.1:{config['webhook_port']}")
        print(f"When you are done, delete it with DELETE /v1/webhooks/{created['id']}")
        server.serve_forever()
        return
    api(config, "POST", f"/v1/webhooks/{created['id']}/test")
    print("Sent a webhook.test event. Set PRINTHQ_WEBHOOK_LISTEN=true to verify deliveries locally.")
    if os.environ.get("PRINTHQ_KEEP_WEBHOOK") == "true":
        print(f"Kept webhook {created['id']}. Delete it later with DELETE /v1/webhooks/{created['id']}")
        return
    api(config, "DELETE", f"/v1/webhooks/{created['id']}")
    print(f"Deleted webhook {created['id']}.")


if __name__ == "__main__":
    run_example(main)
