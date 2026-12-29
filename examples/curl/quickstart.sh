#!/usr/bin/env bash
# Quickstart: return address, sample postcard, one CRM-style piece.
# POST /v1/orders with `to` returns a recipient, not an order.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

echo "Account"
ACCOUNT="$(api GET /v1/account)"
printf '%s\n' "$ACCOUNT" | print_json

echo "Sender address"
SENDER="$(ensure_sender_address)"
printf '%s\n' "$SENDER" | print_json

TEMPLATE="$(ensure_front_template)"
TEMPLATE_ID="$(json_get "$TEMPLATE" id)"
echo "Front template: $TEMPLATE_ID"

CONTACT="$(python3 -c 'import json,os,pathlib; print(json.dumps(json.loads(pathlib.Path(os.environ["ROOT"], "examples/sample-data/recipients.json").read_text())["crm_contact"]))')" \
  || die "Could not read the sample CRM contact."
CREATED="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"CRM welcome card\",
  \"to\": ${CONTACT}
}" "$(idempotency_key)")"
OBJECT="$(json_get "$CREATED" object)"
ORDER_ID="$(json_get "$CREATED" order_id)"
if [[ "$OBJECT" != "recipient" || -z "$ORDER_ID" ]]; then
  die "POST /v1/orders with to should return a recipient with order_id."
fi
printf '%s\n' "$CREATED" | print_json
echo "Nothing is charged on a to call. Pieces that share a design and mail date join one order, paid at the 1 PM Pacific cutoff."
