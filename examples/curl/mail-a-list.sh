#!/usr/bin/env bash
# Mail a list with POST /v1/orders and `records`, then a reusable audience_id order.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

ensure_sender_address >/dev/null
TEMPLATE_ID="$(ensure_front_template | json_get id)"
RECORDS="$(python3 -c 'import json,os,pathlib; print(json.dumps(json.loads(pathlib.Path(os.environ["ROOT"], "examples/sample-data/recipients.json").read_text())["list"]))')" \
  || die "Could not read the sample mailing list."

ORDER="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"Welcome list, one call\",
  \"records\": ${RECORDS}
}" "$(idempotency_key)")"
ORDER_ID="$(json_get "$ORDER" id)"
STATUS="$(json_get "$ORDER" status)"
echo "List order $ORDER_ID status=$STATUS"
printf '%s\n' "$ORDER" | print_json

if [[ "$STATUS" == "draft" || "$STATUS" == "proofs_ready" ]]; then
  ensure_order_proof "$ORDER_ID" | print_json
  api GET "/v1/orders/${ORDER_ID}/quote" | print_json
  api POST "/v1/orders/${ORDER_ID}/submit" "" "$(idempotency_key)" | print_json
fi

AUDIENCE="$(ensure_audience "Northwind welcome list" "Reusable sample audience for later mailings.")"
AUDIENCE_ID="$(json_get "$AUDIENCE" id)"
EXISTING="$(api GET "/v1/audiences/${AUDIENCE_ID}/contacts?limit=1")"
COUNT="$(printf '%s' "$EXISTING" | python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("data") or []))')" \
  || die "Could not read audience contacts."
if [[ "$COUNT" == "0" ]]; then
  api POST "/v1/audiences/${AUDIENCE_ID}/contacts" "{\"contacts\": ${RECORDS}}" >/dev/null
fi

REUSABLE="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"Welcome list from a saved audience\",
  \"audience_id\": \"${AUDIENCE_ID}\"
}" "$(idempotency_key)")"
REUSABLE_ID="$(json_get "$REUSABLE" id)"
ensure_order_proof "$REUSABLE_ID" >/dev/null
api GET "/v1/orders/${REUSABLE_ID}/quote" | print_json
api POST "/v1/orders/${REUSABLE_ID}/submit" "" "$(idempotency_key)" | print_json
