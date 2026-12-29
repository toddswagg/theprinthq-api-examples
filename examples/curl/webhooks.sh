#!/usr/bin/env bash
# Create a webhook, send a test event, then delete it unless PRINTHQ_KEEP_WEBHOOK=true.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

WEBHOOK_URL="${PRINTHQ_WEBHOOK_URL:-https://example.com/webhooks/printhq}"
CREATED="$(api POST /v1/webhooks "{
  \"url\": \"${WEBHOOK_URL}\",
  \"events\": [
    \"order.paid\",
    \"order.shipped\",
    \"order.delivered\",
    \"order.design_check_updated\",
    \"recipient.mailed\",
    \"recipient.delivered\",
    \"recipient.returned\",
    \"recipient.failed\"
  ]
}")"
printf '%s\n' "$CREATED" | print_json
WEBHOOK_ID="$(json_get "$CREATED" id)"
TEST="$(api POST "/v1/webhooks/${WEBHOOK_ID}/test")"
printf '%s\n' "$TEST" | print_json
echo "Store the signing secret. Verify PrintHQ-Signature over timestamp.raw_body with HMAC-SHA256."
echo "webhook.test events have no id."
if [[ "${PRINTHQ_KEEP_WEBHOOK:-}" == "true" ]]; then
  echo "Kept webhook ${WEBHOOK_ID}. Delete it later with DELETE /v1/webhooks/${WEBHOOK_ID}"
  exit 0
fi
api DELETE "/v1/webhooks/${WEBHOOK_ID}" >/dev/null
echo "Deleted webhook ${WEBHOOK_ID}."
