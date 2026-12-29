#!/usr/bin/env bash
# Verify a captured webhook. Usage:
#   PRINTHQ_WEBHOOK_SECRET=... PRINTHQ_TIMESTAMP=... PRINTHQ_SIGNATURE=... ./verify-webhook.sh body.json
set -euo pipefail

die() {
  echo "$*" >&2
  exit 1
}

if [[ -z "${PRINTHQ_WEBHOOK_SECRET:-}" || -z "${PRINTHQ_TIMESTAMP:-}" || -z "${PRINTHQ_SIGNATURE:-}" ]]; then
  die "Set PRINTHQ_WEBHOOK_SECRET, PRINTHQ_TIMESTAMP and PRINTHQ_SIGNATURE."
fi
BODY_FILE="${1:-}"
if [[ -z "$BODY_FILE" ]]; then
  die "Pass the raw body file."
fi

python3 - "$BODY_FILE" <<'PY'
import hashlib, hmac, os, sys
secret = os.environ["PRINTHQ_WEBHOOK_SECRET"].encode()
timestamp = os.environ["PRINTHQ_TIMESTAMP"]
received = os.environ["PRINTHQ_SIGNATURE"]
raw = open(sys.argv[1], "rb").read()
expected = hmac.new(secret, f"{timestamp}.".encode() + raw, hashlib.sha256).hexdigest()
if hmac.compare_digest(expected, received):
    print("signature ok")
else:
    raise SystemExit("invalid signature")
PY
