#!/usr/bin/env bash
# Mail a list with POST /v1/orders and `records`, then a reusable audience_id order.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

ensure_sender_address >/dev/null
TEMPLATE_ID="$(ensure_front_template | json_get id)"
RECORDS="$(python3 -c 'import json,os,pathlib; print(json.dumps(json.loads(pathlib.Path(os.environ["ROOT"], "examples/sample-data/recipients.json").read_text())["list"]))')"

ORDER="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"Welcome list, one call\",
  \"records\": ${RECORDS}
}" "$(idempotency_key)")"
ORDER_ID="$(printf '%s' "$ORDER" | json_get id)"
STATUS="$(printf '%s' "$ORDER" | json_get status)"
echo "List order $ORDER_ID status=$STATUS"
printf '%s\n' "$ORDER" | python3 -m json.tool

if [[ "$STATUS" == "draft" || "$STATUS" == "proofs_ready" ]]; then
  PROOF_ID="$(api POST "/v1/orders/${ORDER_ID}/proofs" | json_get id)"
  poll_proof "$PROOF_ID" | python3 -m json.tool
  api GET "/v1/orders/${ORDER_ID}/quote" | python3 -m json.tool
  api POST "/v1/orders/${ORDER_ID}/submit" "" "$(idempotency_key)" | python3 -m json.tool
fi

AUDIENCE_ID="$(api POST /v1/audiences '{
  "name": "Northwind welcome list",
  "description": "Reusable sample audience for later mailings.",
  "tags": ["welcome", "sample"]
}' | json_get id)"
api POST "/v1/audiences/${AUDIENCE_ID}/contacts" "{\"contacts\": ${RECORDS}}" >/dev/null

REUSABLE="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"Welcome list from a saved audience\",
  \"audience_id\": \"${AUDIENCE_ID}\"
}" "$(idempotency_key)")"
REUSABLE_ID="$(printf '%s' "$REUSABLE" | json_get id)"
PROOF_ID="$(api POST "/v1/orders/${REUSABLE_ID}/proofs" | json_get id)"
poll_proof "$PROOF_ID" >/dev/null
api GET "/v1/orders/${REUSABLE_ID}/quote" | python3 -m json.tool
api POST "/v1/orders/${REUSABLE_ID}/submit" "" "$(idempotency_key)" | python3 -m json.tool
