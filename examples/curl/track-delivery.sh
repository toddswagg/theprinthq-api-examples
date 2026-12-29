#!/usr/bin/env bash
# Track an order and its pieces. Prefer webhooks in production.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

ORDER_ID="${PRINTHQ_ORDER_ID:-}"
if [[ -z "$ORDER_ID" ]]; then
  ORDER_ID="$(api GET "/v1/orders?limit=1" | python3 -c 'import json,sys; rows=json.load(sys.stdin).get("data") or [];
print(rows[0]["id"] if rows else "")')"
fi
if [[ -z "$ORDER_ID" ]]; then
  echo "No orders found. Create one first, or set PRINTHQ_ORDER_ID." >&2
  exit 1
fi

api GET "/v1/orders/${ORDER_ID}" | python3 -m json.tool
RECIPIENTS="$(api GET "/v1/orders/${ORDER_ID}/recipients?limit=25")"
printf '%s\n' "$RECIPIENTS" | python3 -m json.tool
RECIPIENT_ID="${PRINTHQ_RECIPIENT_ID:-}"
if [[ -z "$RECIPIENT_ID" ]]; then
  RECIPIENT_ID="$(printf '%s' "$RECIPIENTS" | python3 -c 'import json,sys; rows=json.load(sys.stdin).get("data") or [];
print(rows[0]["id"] if rows else "")')"
fi
if [[ -n "$RECIPIENT_ID" ]]; then
  api GET "/v1/recipients/${RECIPIENT_ID}" | python3 -m json.tool
  api GET "/v1/recipients/${RECIPIENT_ID}/scans" | python3 -m json.tool
fi
