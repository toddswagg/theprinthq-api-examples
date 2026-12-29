#!/usr/bin/env bash
# Send one piece from a CRM. Recommended: POST /v1/orders with `to`.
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
)"

ORDER="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"One postcard from the CRM\",
  \"to\": ${CONTACT}
}" "$(idempotency_key)")"
ORDER_ID="$(printf '%s' "$ORDER" | json_get id)"
echo "Created order $ORDER_ID"
printf '%s\n' "$ORDER" | python3 -m json.tool
api GET "/v1/orders/${ORDER_ID}/recipients" | python3 -m json.tool
