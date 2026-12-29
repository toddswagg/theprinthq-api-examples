#!/usr/bin/env bash
# Shared helpers for curl examples. Keys come from the environment only.

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
export ROOT
PRINTHQ_API_BASE="${PRINTHQ_API_BASE:-https://app.theprinthq.com}"
PRINTHQ_API_BASE="${PRINTHQ_API_BASE%/}"
TEMPLATE_NAME="Northwind welcome postcard"

die() {
  echo "$*" >&2
  exit 1
}

if [[ -z "${PRINTHQ_API_KEY:-}" ]]; then
  die "Set PRINTHQ_API_KEY in the environment. Do not hardcode keys."
fi

if [[ "${PRINTHQ_API_KEY}" == live_* && "${PRINTHQ_ALLOW_LIVE:-}" != "true" ]]; then
  die "Refusing a live_ API key. Use a test_ key, or set PRINTHQ_ALLOW_LIVE=true to opt in."
fi

if [[ "${PRINTHQ_API_KEY}" != test_* && "${PRINTHQ_API_KEY}" != live_* ]]; then
  die "PRINTHQ_API_KEY must start with test_ or live_."
fi

idempotency_key() {
  python3 -c 'import uuid; print(uuid.uuid4())' || die "Could not generate an Idempotency-Key."
}

json_get() {
  local json path
  if [[ $# -eq 1 ]]; then
    path="$1"
    json="$(cat)"
  else
    json="$1"
    path="$2"
  fi
  printf '%s' "$json" | python3 -c '
import json, sys
try:
    data = json.load(sys.stdin)
except Exception:
    sys.stderr.write("Could not parse JSON response.\n")
    sys.exit(1)
path = sys.argv[1].split(".")
cur = data
for part in path:
    if part == "":
        continue
    if isinstance(cur, list):
        cur = cur[int(part)]
    elif isinstance(cur, dict):
        cur = cur.get(part)
    else:
        cur = None
    if cur is None:
        break
print("" if cur is None else cur)
' "$path" || die "Could not read ${path} from the API response."
}

print_json() {
  python3 -c '
import json, sys
raw = sys.stdin.read()
if not raw.strip():
    sys.exit(0)
try:
    print(json.dumps(json.loads(raw), indent=2))
except Exception:
    sys.stderr.write("Could not parse JSON response.\n")
    sys.exit(1)
' || die "Could not print the API response as JSON."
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
  if ! response="$(curl "${args[@]}" -w $'\n%{http_code}')"; then
    die "$method $path failed: could not reach ${PRINTHQ_API_BASE}."
  fi
  http_code="${response##*$'\n'}"
  response="${response%$'\n'*}"
  if [[ "$http_code" -lt 200 || "$http_code" -ge 300 ]]; then
    local detail
    detail="$(printf '%s' "$response" | python3 -c '
import json, sys
raw = sys.stdin.read()
try:
    data = json.loads(raw)
    print(data.get("detail") or data.get("title") or raw)
except Exception:
    print(raw)
')"
    die "$method $path failed ($http_code): $detail"
  fi
  printf '%s' "$response"
}

ensure_sender_address() {
  local listed existing
  listed="$(api GET /v1/sender_addresses)"
  existing="$(printf '%s' "$listed" | python3 -c '
import json, sys
rows = json.load(sys.stdin).get("data") or []
active = [r for r in rows if not r.get("archived_at")]
chosen = next((r for r in active if r.get("is_default")), active[0] if active else None)
print(chosen["id"] if chosen else "")
')" || die "Could not read sender addresses."
  if [[ -n "$existing" ]]; then
    printf '%s' "$listed" | python3 -c '
import json, sys
rows = json.load(sys.stdin).get("data") or []
active = [r for r in rows if not r.get("archived_at")]
chosen = next((r for r in active if r.get("is_default")), active[0] if active else None)
print(json.dumps(chosen))
' || die "Could not read the existing sender address."
    return
  fi
  api POST /v1/sender_addresses '{
    "label": "Head office",
    "name": "Front desk",
    "company": "Northwind Dental",
    "line1": "1200 Market Street",
    "city": "Portland",
    "state": "OR",
    "zip": "97201"
  }'
}

ensure_front_template() {
  if [[ -n "${PRINTHQ_FRONT_TEMPLATE_ID:-}" ]]; then
    api GET "/v1/templates/${PRINTHQ_FRONT_TEMPLATE_ID}"
    return
  fi
  local listed existing document
  listed="$(api GET "/v1/templates?search=Northwind%20welcome%20postcard&limit=100")"
  existing="$(printf '%s' "$listed" | python3 -c '
import json, sys
rows = json.load(sys.stdin).get("data") or []
print(next((r["id"] for r in rows if str(r.get("name","")).lower() == "northwind welcome postcard"), ""))
')" || die "Could not search templates."
  document="$(python3 -c 'import json, pathlib, os; print(json.dumps(pathlib.Path(os.environ["ROOT"], "examples/sample-data/welcome-postcard.html").read_text()))')" \
    || die "Could not read the sample postcard HTML."
  if [[ -n "$existing" ]]; then
    api GET "/v1/templates/${existing}"
    return
  fi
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

ensure_audience() {
  local name="$1"
  local description="$2"
  local listed existing encoded
  encoded="$(python3 -c 'import urllib.parse, sys; print(urllib.parse.quote(sys.argv[1]))' "$name")" \
    || die "Could not encode the audience name."
  listed="$(api GET "/v1/audiences?search=${encoded}&limit=100")"
  existing="$(printf '%s' "$listed" | python3 -c '
import json, sys
name = sys.argv[1].lower()
rows = json.load(sys.stdin).get("data") or []
print(next((r["id"] for r in rows if str(r.get("name","")).lower() == name), ""))
' "$name")" || die "Could not search audiences."
  if [[ -n "$existing" ]]; then
    api GET "/v1/audiences/${existing}"
    return
  fi
  api POST /v1/audiences "{
    \"name\": $(python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$name"),
    \"description\": $(python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$description"),
    \"tags\": [\"sample\"]
  }"
}

assert_proof_ok() {
  local proof="$1"
  printf '%s' "$proof" | python3 -c '
import json, sys
proof = json.load(sys.stdin)
if not proof or proof.get("status") == "failed":
    issues = "; ".join(str(i.get("message") or i.get("detail") or i.get("code") or i) for i in (proof or {}).get("issues") or [])
    sys.stderr.write("Proof %s failed%s\n" % ((proof or {}).get("id", ""), (": " + issues) if issues else "."))
    sys.exit(1)
blocking = [i for i in proof.get("issues") or [] if i.get("severity") == "error"]
if blocking:
    sys.stderr.write("Proof %s has print errors: %s\n" % (proof.get("id"), "; ".join(str(i.get("message") or i.get("code")) for i in blocking)))
    sys.exit(1)
' || exit 1
}

poll_proof() {
  local proof_id="$1"
  local i proof status
  for i in $(seq 1 90); do
    proof="$(api GET "/v1/proofs/${proof_id}")"
    status="$(json_get "$proof" status)"
    if [[ "$status" == "completed" || "$status" == "failed" ]]; then
      assert_proof_ok "$proof"
      printf '%s' "$proof"
      return
    fi
    sleep 1
  done
  die "Proof ${proof_id} did not finish in time."
}

poll_records_order() {
  local order_id="$1"
  local i order status reason
  for i in $(seq 1 90); do
    order="$(api GET "/v1/orders/${order_id}")"
    status="$(json_get "$order" status)"
    case "$status" in
      paid|processing|composing|print_ready|in_production|shipped|delivered)
        printf '%s' "$order"
        return
        ;;
      failed|cancelled)
        reason="$(json_get "$order" failure_reason)"
        die "Records order ${order_id} ${status}${reason:+: $reason}"
        ;;
    esac
    sleep 1
  done
  die "Records order ${order_id} was not paid in time."
}

ensure_order_proof() {
  local order_id="$1"
  local latest status outdated proof_id
  latest="$(api GET "/v1/orders/${order_id}/proofs/latest")"
  if [[ "$latest" != "null" && -n "$latest" ]]; then
    status="$(json_get "$latest" status)"
    outdated="$(json_get "$latest" outdated)"
    proof_id="$(json_get "$latest" id)"
    if [[ "$status" == "processing" ]]; then
      poll_proof "$proof_id"
      return
    fi
    if [[ "$status" == "completed" && "$outdated" != "True" && "$outdated" != "true" ]]; then
      assert_proof_ok "$latest"
      printf '%s' "$latest"
      return
    fi
  fi
  proof_id="$(api POST "/v1/orders/${order_id}/proofs" | json_get id)"
  poll_proof "$proof_id"
}
