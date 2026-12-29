"""Shared helpers for ThePrintHQ API examples. Keys come from the environment only."""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path
from typing import Any
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = json.loads((ROOT / "examples/sample-data/recipients.json").read_text())
POSTCARD_HTML = (ROOT / "examples/sample-data/welcome-postcard.html").read_text()


class ApiError(RuntimeError):
    def __init__(self, message: str, status: int, body: Any):
        super().__init__(message)
        self.status = status
        self.body = body


def load_config() -> dict[str, Any]:
    api_key = os.environ.get("PRINTHQ_API_KEY")
    if not api_key:
        raise SystemExit("Set PRINTHQ_API_KEY in the environment. Do not hardcode keys.")
    allow_live = os.environ.get("PRINTHQ_ALLOW_LIVE", "").lower() == "true"
    if api_key.startswith("live_") and not allow_live:
        raise SystemExit(
            "Refusing a live_ API key. Use a test_ key, or set PRINTHQ_ALLOW_LIVE=true to opt in."
        )
    if not api_key.startswith("test_") and not api_key.startswith("live_"):
        raise SystemExit("PRINTHQ_API_KEY must start with test_ or live_.")
    return {
        "api_key": api_key,
        "allow_live": allow_live,
        "base_url": os.environ.get("PRINTHQ_API_BASE", "https://app.theprinthq.com").rstrip("/"),
        "front_template_id": os.environ.get("PRINTHQ_FRONT_TEMPLATE_ID", ""),
        "order_id": os.environ.get("PRINTHQ_ORDER_ID", ""),
        "recipient_id": os.environ.get("PRINTHQ_RECIPIENT_ID", ""),
        "webhook_url": os.environ.get(
            "PRINTHQ_WEBHOOK_URL", "https://example.com/webhooks/printhq"
        ),
        "webhook_secret": os.environ.get("PRINTHQ_WEBHOOK_SECRET", ""),
        "webhook_port": int(os.environ.get("PRINTHQ_WEBHOOK_PORT", "8787")),
    }


def idempotency_key(prefix: str = "ex") -> str:
    return f"{prefix}-{uuid.uuid4()}"


def api(
    config: dict[str, Any],
    method: str,
    path: str,
    *,
    body: Any = None,
    idempotency: str | None = None,
    query: dict[str, Any] | None = None,
) -> Any:
    url = config["base_url"] + path
    if query:
        filtered = {k: v for k, v in query.items() if v not in (None, "")}
        if filtered:
            url += "?" + urlencode(filtered)
    headers = {
        "Authorization": f"Bearer {config['api_key']}",
        "Accept": "application/json",
    }
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    if idempotency:
        headers["Idempotency-Key"] = idempotency
    request = Request(url, data=data, headers=headers, method=method)
    try:
        with urlopen(request) as response:
            raw = response.read().decode()
            return json.loads(raw) if raw else None
    except HTTPError as exc:
        raw = exc.read().decode()
        try:
            parsed = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            parsed = {"raw": raw}
        detail = (parsed or {}).get("detail") or (parsed or {}).get("title") or raw
        raise ApiError(f"{method} {path} failed ({exc.code}): {detail}", exc.code, parsed) from exc


def ensure_sender_address(config: dict[str, Any]) -> dict[str, Any]:
    listed = api(config, "GET", "/v1/sender_addresses")
    rows = listed.get("data") or []
    existing = next((row for row in rows if not row.get("archived_at")), rows[0] if rows else None)
    if existing:
        return existing
    return api(
        config,
        "POST",
        "/v1/sender_addresses",
        body={
            "label": "Head office",
            "name": "Front desk",
            "company": "Northwind Dental",
            "line1": "1200 Market Street",
            "city": "Portland",
            "state": "OR",
            "zip": "97201",
            "is_default": True,
        },
    )


def ensure_front_template(config: dict[str, Any]) -> dict[str, Any]:
    if config["front_template_id"]:
        return api(config, "GET", f"/v1/templates/{config['front_template_id']}")
    return api(
        config,
        "POST",
        "/v1/templates",
        body={
            "name": "Northwind welcome postcard",
            "description": "Sample front for API examples. Fictional dental office, not a real customer.",
            "piece_type": "postcard",
            "size": "4.25x5.5",
            "side": "front",
            "document": POSTCARD_HTML,
            "required_vars": ["first_name"],
            "substitutions": {"first_name": "friend"},
        },
    )


def poll_proof(config: dict[str, Any], proof_id: str, attempts: int = 20, delay: float = 0.5) -> dict[str, Any]:
    import time

    for _ in range(attempts):
        proof = api(config, "GET", f"/v1/proofs/{proof_id}")
        if proof.get("status") in {"completed", "failed"}:
            return proof
        time.sleep(delay)
    raise SystemExit(f"Proof {proof_id} did not finish in time.")


def print_json(label: str, value: Any) -> None:
    print(f"\n{label}")
    print(json.dumps(value, indent=2))
