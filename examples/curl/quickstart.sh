#!/usr/bin/env bash
# Quickstart: return address, sample postcard, one CRM-style piece.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

echo "Account"
api GET /v1/account | python3 -m json.tool

echo "Sender address"
ensure_sender_address | python3 -m json.tool

TEMPLATE="$(ensure_front_template)"
TEMPLATE_ID="$(printf '%s' "$TEMPLATE" | json_get id)"
echo "Front template: $TEMPLATE_ID"

CONTACT="$(python3 -c 'import json,os,pathlib; print(json.dumps(json.loads(pathlib.Path(os.environ["ROOT"], "examples/sample-data/recipients.json").read_text())["crm_contact"]))')"
ORDER="$(api POST /v1/orders "{
  \"front_template_id\": \"${TEMPLATE_ID}\",
  \"mail_class\": \"first_class\",
  \"description\": \"CRM welcome card\",
  \"to\": ${CONTACT}
}" "$(idempotency_key)")"
printf '%s\n' "$ORDER" | python3 -m json.tool
echo "Nothing is charged on a to call. Pieces that share a design and mail date join one order, paid at the 1 PM Pacific cutoff."
