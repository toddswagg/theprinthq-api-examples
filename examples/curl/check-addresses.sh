#!/usr/bin/env bash
# Optional USPS address check. Orders are checked again before print.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

AUDIENCE_ID="$(api POST /v1/audiences '{
  "name": "Address check sample",
  "description": "Fictional contacts used to demonstrate USPS address checks."
}' | json_get id)"

CONTACTS="$(python3 - <<'PY'
import json, os, pathlib
rows = json.loads(pathlib.Path(os.environ["ROOT"], "examples/sample-data/recipients.json").read_text())["list"]
rows.append({
    "first_name": "Casey",
    "last_name": "Morgan",
    "mail_address_line1": "1 Incomplete",
    "mail_city": "Portland",
    "mail_state": "OR",
    "mail_zip": "00000",
})
print(json.dumps({"contacts": rows}))
PY
)"
api POST "/v1/audiences/${AUDIENCE_ID}/contacts" "$CONTACTS" >/dev/null
api GET "/v1/audiences/${AUDIENCE_ID}/validation_quote" | python3 -m json.tool
api POST "/v1/audiences/${AUDIENCE_ID}/validate" | python3 -m json.tool
api GET "/v1/audiences/${AUDIENCE_ID}/contacts?limit=25" | python3 -m json.tool
