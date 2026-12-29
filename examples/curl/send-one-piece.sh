#!/usr/bin/env bash
# Send one piece from a CRM. POST /v1/orders with `to` returns a recipient.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

ensure_sender_address >/dev/null
TEMPLATE_ID="$(ensure_front_template | json_get id)"
CONTACT="$(python3 - <<'PY'
import json, os, pathlib
contact = json.loads(pathlib.Path(os.environ["ROOT"], "examples/sample-data/recipients.json").read_text())["crm_contact"]
contact.setdefault("metadata", {})["trigger"] = "crm.contact.created"
print(json.dumps(contact))
PY
)" || die "Could not read the sample CRM contact."

CREATED="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"One postcard from the CRM\",
  \"to\": ${CONTACT}
}" "$(idempotency_key)")"
RECIPIENT_ID="$(json_get "$CREATED" id)"
ORDER_ID="$(json_get "$CREATED" order_id)"
OBJECT="$(json_get "$CREATED" object)"
if [[ "$OBJECT" != "recipient" || -z "$ORDER_ID" ]]; then
  die "POST /v1/orders with to should return a recipient with order_id."
fi
echo "Created recipient $RECIPIENT_ID on order $ORDER_ID"
printf '%s\n' "$CREATED" | print_json
RECIPIENTS="$(api GET "/v1/orders/${ORDER_ID}/recipients")"
printf '%s\n' "$RECIPIENTS" | print_json
echo "Cancel until the cutoff with POST /v1/recipients/${RECIPIENT_ID}/cancel"
