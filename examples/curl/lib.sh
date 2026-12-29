#!/usr/bin/env bash
# Shared helpers for curl examples. Keys come from the environment only.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export ROOT
PRINTHQ_API_BASE="${PRINTHQ_API_BASE:-https://app.theprinthq.com}"
PRINTHQ_API_BASE="${PRINTHQ_API_BASE%/}"

if [[ -z "${PRINTHQ_API_KEY:-}" ]]; then
  echo "Set PRINTHQ_API_KEY in the environment. Do not hardcode keys." >&2
  exit 1
fi

if [[ "${PRINTHQ_API_KEY}" == live_* && "${PRINTHQ_ALLOW_LIVE:-}" != "true" ]]; then
  echo "Refusing a live_ API key. Use a test_ key, or set PRINTHQ_ALLOW_LIVE=true to opt in." >&2
  exit 1
fi

if [[ "${PRINTHQ_API_KEY}" != test_* && "${PRINTHQ_API_KEY}" != live_* ]]; then
  echo "PRINTHQ_API_KEY must start with test_ or live_." >&2
  exit 1
fi

idempotency_key() {
  python3 - <<'PY'
import uuid
print(uuid.uuid4())
PY
}

json_get() {
  python3 -c 'import json,sys; data=json.load(sys.stdin); path=sys.argv[1].split(".");
cur=data
for p in path:
    if p=="": continue
    if isinstance(cur, list):
        cur=cur[int(p)]
    else:
        cur=cur.get(p) if isinstance(cur, dict) else None
    if cur is None:
        break
print("" if cur is None else cur)' "$1"
}

api() {
  local method="$1"
  local path="$2"
  local body="${3:-}"
  local idem="${4:-}"
  local args=(
    -sS
    -X "$method"
    "${PRINTHQ_API_BASE}${path}"
    -H "Authorization: Bearer ${PRINTHQ_API_KEY}"
    -H "Accept: application/json"
  )
  if [[ -n "$body" ]]; then
    args+=(-H "Content-Type: application/json" --data "$body")
  fi
  if [[ -n "$idem" ]]; then
    args+=(-H "Idempotency-Key: ${idem}")
  fi
  local response http_code
  response="$(curl "${args[@]}" -w $'\n%{http_code}')"
  http_code="${response##*$'\n'}"
  response="${response%$'\n'*}"
  if [[ "$http_code" -lt 200 || "$http_code" -ge 300 ]]; then
    echo "$method $path failed ($http_code): $response" >&2
    exit 1
  fi
  printf '%s' "$response"
}

ensure_sender_address() {
  local listed
  listed="$(api GET /v1/sender_addresses)"
  local existing
  existing="$(printf '%s' "$listed" | python3 -c 'import json,sys; rows=json.load(sys.stdin).get("data") or [];
print(next((r["id"] for r in rows if not r.get("archived_at")), rows[0]["id"] if rows else ""))')"
  if [[ -n "$existing" ]]; then
    printf '%s' "$listed" | python3 -c 'import json,sys; rows=json.load(sys.stdin).get("data") or [];
print(json.dumps(next((r for r in rows if not r.get("archived_at")), rows[0])))'
    return
  fi
  api POST /v1/sender_addresses '{
    "label": "Head office",
    "name": "Front desk",
    "company": "Northwind Dental",
    "line1": "1200 Market Street",
    "city": "Portland",
    "state": "OR",
    "zip": "97201",
    "is_default": true
  }'
}

ensure_front_template() {
  if [[ -n "${PRINTHQ_FRONT_TEMPLATE_ID:-}" ]]; then
    api GET "/v1/templates/${PRINTHQ_FRONT_TEMPLATE_ID}"
    return
  fi
  local document
  document="$(python3 -c 'import json,pathlib,os; print(json.dumps(pathlib.Path(os.environ["ROOT"], "examples/sample-data/welcome-postcard.html").read_text()))')"
  api POST /v1/templates "{
    \"name\": \"Northwind welcome postcard\",
    \"description\": \"Sample front for API examples. Fictional dental office, not a real customer.\",
    \"piece_type\": \"postcard\",
    \"size\": \"4.25x5.5\",
    \"side\": \"front\",
    \"document\": ${document},
    \"required_vars\": [\"first_name\"],
    \"substitutions\": {\"first_name\": \"friend\"}
  }"
}

poll_proof() {
  local proof_id="$1"
  local i proof status
  for i in $(seq 1 20); do
    proof="$(api GET "/v1/proofs/${proof_id}")"
    status="$(printf '%s' "$proof" | json_get status)"
    if [[ "$status" == "completed" || "$status" == "failed" ]]; then
      printf '%s' "$proof"
      return
    fi
    sleep 0.5
  done
  echo "Proof ${proof_id} did not finish in time." >&2
  exit 1
}
