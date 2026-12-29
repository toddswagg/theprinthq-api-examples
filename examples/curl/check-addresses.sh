#!/usr/bin/env bash
# Optional USPS address check. Print the statuses the API returns.
set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=lib.sh
source ./lib.sh

AUDIENCE="$(ensure_audience "Address check sample" "Fictional contacts used to demonstrate USPS address checks.")"
AUDIENCE_ID="$(json_get "$AUDIENCE" id)"
EXISTING="$(api GET "/v1/audiences/${AUDIENCE_ID}/contacts?limit=1")"
COUNT="$(printf '%s' "$EXISTING" | python3 -c 'import json,sys; print(len(json.load(sys.stdin).get("data") or []))')" \
  || die "Could not read audience contacts."

if [[ "$COUNT" == "0" ]]; then
  CONTACTS="$(python3 - <<'PY'
import json, os, pathlib
rows = json.loads(pathlib.Path(os.environ["ROOT"], "examples/sample-data/recipients.json").read_text())["list"]
print(json.dumps({"contacts": rows}))
PY
)" || die "Could not read the sample mailing list."
  api POST "/v1/audiences/${AUDIENCE_ID}/contacts" "$CONTACTS" >/dev/null
fi

QUOTE="$(api GET "/v1/audiences/${AUDIENCE_ID}/validation_quote")"
printf '%s\n' "$QUOTE" | print_json
CHECKED="$(api POST "/v1/audiences/${AUDIENCE_ID}/validate")"
printf '%s\n' "$CHECKED" | print_json
CONTACTS_OUT="$(api GET "/v1/audiences/${AUDIENCE_ID}/contacts?limit=25")"
printf '%s\n' "$CONTACTS_OUT" | print_json
echo 'An order mails every contact that is not undeliverable. To test a returned piece in test mode, put "return to sender" in mail_address_line1.'
