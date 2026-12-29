#!/usr/bin/env python3
"""Create a webhook and verify PrintHQ-Signature on incoming events."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
from http.server import BaseHTTPRequestHandler, HTTPServer

from printhq import api, load_config, print_json

SEEN: set[str] = set()


def verify_signature(raw_body: bytes, headers: dict[str, str], secret: str) -> bool:
    timestamp = headers.get("PrintHQ-Timestamp") or headers.get("printhq-timestamp")
    received = headers.get("PrintHQ-Signature") or headers.get("printhq-signature") or ""
    if not timestamp or not secret:
        return False
    expected = hmac.new(secret.encode(), f"{timestamp}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, received)


class Handler(BaseHTTPRequestHandler):
    secret = ""

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        headers = {k: v for k, v in self.headers.items()}
        if not verify_signature(raw, headers, self.secret):
            self.send_response(401)
            self.end_headers()
            self.wfile.write(b'{"error":"invalid_signature"}')
            return
        event = json.loads(raw.decode())
        if event.get("id") in SEEN:
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"duplicate")
            return
        SEEN.add(event["id"])
        print(f"Verified {event.get('event')} {event.get('id')} status={((event.get('data') or {}).get('status'))}")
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
        server.serve_forever()
    else:
        api(config, "POST", f"/v1/webhooks/{created['id']}/test")
        print("Sent a webhook.test event. Set PRINTHQ_WEBHOOK_LISTEN=true to verify deliveries locally.")


if __name__ == "__main__":
    main()
