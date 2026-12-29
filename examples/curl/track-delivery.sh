#!/usr/bin/env bash
# Track an order and its pieces. Prefer webhooks in production.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

ORDER_ID="${PRINTHQ_ORDER_ID:-}"
if [[ -z "$ORDER_ID" ]]; then
  ORDER_ID="$(api GET "/v1/orders?limit=1" | python3 -c 'import json,sys; rows=json.load(sys.stdin).get("data") or [];
print(rows[0]["id"] if rows else "")')" || die "Could not list orders."
fi
if [[ -z "$ORDER_ID" ]]; then
  die "No orders found. Create one first, or set PRINTHQ_ORDER_ID."
fi

ORDER="$(api GET "/v1/orders/${ORDER_ID}")"
printf '%s\n' "$ORDER" | print_json
RECIPIENTS="$(api GET "/v1/orders/${ORDER_ID}/recipients?limit=25")"
printf '%s\n' "$RECIPIENTS" | print_json
RECIPIENT_ID="${PRINTHQ_RECIPIENT_ID:-}"
if [[ -z "$RECIPIENT_ID" ]]; then
  RECIPIENT_ID="$(printf '%s' "$RECIPIENTS" | python3 -c 'import json,sys; rows=json.load(sys.stdin).get("data") or [];
print(rows[0]["id"] if rows else "")')" || die "Could not read order recipients."
fi
if [[ -n "$RECIPIENT_ID" ]]; then
  PIECE="$(api GET "/v1/recipients/${RECIPIENT_ID}")"
  printf '%s\n' "$PIECE" | print_json
  SCANS="$(api GET "/v1/recipients/${RECIPIENT_ID}/scans")"
  printf '%s\n' "$SCANS" | print_json
fi
