#!/usr/bin/env bash
# Create a webhook and send a test event. Verify signatures with examples/*/webhooks.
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
printf '%s\n' "$CREATED" | python3 -m json.tool
WEBHOOK_ID="$(printf '%s' "$CREATED" | json_get id)"
api POST "/v1/webhooks/${WEBHOOK_ID}/test" | python3 -m json.tool
echo "Store the signing secret. Verify PrintHQ-Signature over timestamp.raw_body with HMAC-SHA256."
