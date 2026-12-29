# ThePrintHQ API examples

ThePrintHQ is a direct mail API that prints and mails postcards, letters, pressure seals, and real-pen handwritten cards for any business. Your software sends a design and recipients, you review a proof, the order is paid from a prepaid balance, and each piece is tracked to the mailbox.

This repository is a developer starting point: a quickstart, ready-to-run examples in curl, Node.js, and Python, MCP connection notes, and a Postman collection generated from the public OpenAPI spec.

- Site: [https://theprinthq.com](https://theprinthq.com)
- API reference: [https://app.theprinthq.com/docs](https://app.theprinthq.com/docs)
- OpenAPI spec: [https://app.theprinthq.com/docs-json](https://app.theprinthq.com/docs-json)
- MCP connector: [https://app.theprinthq.com/v1/mcp](https://app.theprinthq.com/v1/mcp)
- Plain-language map for AI tools: [https://app.theprinthq.com/llms.txt](https://app.theprinthq.com/llms.txt)

A snapshot of the public spec lives in [`openapi/openapi.json`](openapi/openapi.json). Current per-piece prices come from `GET /v1/products` or `GET /v1/orders/{id}/quote`. This repo does not hardcode them.

## Which call to use

The public API map recommends two paths:

| You have | Call |
| --- | --- |
| One card at a time from a CRM, Zapier, or a form | `POST /v1/orders` with `to`, one card per call. Calls that share a design and mail date before the 1 PM Pacific cutoff join one order, paid at that cutoff. Nothing is charged on the call. |
| A list you already have | `POST /v1/orders` with `records` (up to 500) or `audience_id`. |

A trigger (`POST /v1/triggers/{id}/pieces`) does the same one-at-a-time job after a one-time setup.

Every mailing is checked with USPS before it prints. An optional `POST /v1/audiences/{id}/validate` checks a saved list first.

## Quickstart

1. [Create an account](https://app.theprinthq.com/login) and add a **test** API key under **API keys**. Test mode prints nothing and charges nothing.
2. Copy [`.env.example`](.env.example) and export the values. Keys come from the environment only.

```bash
export PRINTHQ_API_KEY=test_your_key_here
export PRINTHQ_API_BASE=https://app.theprinthq.com
```

3. Run the quickstart. It reuses a fictional return address and postcard when they already exist, then sends one piece with `to`. `POST /v1/orders` with `to` returns a recipient (`rcp_…`) and its `order_id`.

```bash
# curl
bash examples/curl/quickstart.sh

# Node.js 18+
node examples/node/quickstart.js

# Python 3.10+
python3 examples/python/quickstart.py
```

Examples refuse a `live_` key unless you set `PRINTHQ_ALLOW_LIVE=true`. Use that opt-in only when you intend to print and charge real mail.

`POST /v1/orders` and `POST /v1/orders/{id}/submit` send an `Idempotency-Key` so a retry cannot create or pay twice.

## Examples

Sample recipients are fictional businesses and households. They are not real customer data.

| Flow | curl | Node.js | Python |
| --- | --- | --- | --- |
| Send one piece from a CRM | [`examples/curl/send-one-piece.sh`](examples/curl/send-one-piece.sh) | [`examples/node/send-one-piece.js`](examples/node/send-one-piece.js) | [`examples/python/send_one_piece.py`](examples/python/send_one_piece.py) |
| Mail a list | [`examples/curl/mail-a-list.sh`](examples/curl/mail-a-list.sh) | [`examples/node/mail-a-list.js`](examples/node/mail-a-list.js) | [`examples/python/mail_a_list.py`](examples/python/mail_a_list.py) |
| Check addresses | [`examples/curl/check-addresses.sh`](examples/curl/check-addresses.sh) | [`examples/node/check-addresses.js`](examples/node/check-addresses.js) | [`examples/python/check_addresses.py`](examples/python/check_addresses.py) |
| Track delivery | [`examples/curl/track-delivery.sh`](examples/curl/track-delivery.sh) | [`examples/node/track-delivery.js`](examples/node/track-delivery.js) | [`examples/python/track_delivery.py`](examples/python/track_delivery.py) |
| Receive and verify webhooks | [`examples/curl/webhooks.sh`](examples/curl/webhooks.sh) | [`examples/node/webhooks.js`](examples/node/webhooks.js) | [`examples/python/webhooks.py`](examples/python/webhooks.py) |

Mail-a-list uses `records` first. That create call returns a `draft`; the API then proofs and pays the order automatically, so the example polls `GET /v1/orders/{id}` until the order is paid or clearly failed. The reusable `audience_id` path still proofs, quotes, and submits. If a proof fails, the example stops and prints the proof issues.

The sample postcard uses `"Liberation Sans"` and the layout rules in the [published design prompts](https://app.theprinthq.com/v1/templates/design_prompts?format=markdown).

Track delivery polls `GET /v1/orders/{id}`, the order’s recipients, one piece, and its USPS scans. The API reference also lets you subscribe a webhook or poll `GET /v1/orders/{id}`.

Address-check examples print each contact’s `validation_status` from the API. The public docs do not define a sample address that always comes back undeliverable. To test a returned piece in test mode, the API reference says to put `return to sender` in `mail_address_line1`.

### Webhooks

Create a webhook with a test key to receive events for that key’s mode. The [API and webhooks guide](https://app.theprinthq.com/guides/api-and-webhooks) says webhooks created on the dashboard page receive events from live orders, and that a test webhook is created through the API with a test key.

Each delivery includes:

- `PrintHQ-Timestamp`: Unix seconds
- `PrintHQ-Signature`: hex HMAC-SHA256 of `<timestamp>.<raw body>`, keyed with the webhook secret

Verify the raw body before parsing JSON, compare in constant time, answer `2xx` within 10 seconds, and skip an event `id` you have already processed. A `webhook.test` event has no `id`.

The webhook examples delete the endpoint they create after sending `webhook.test`. Set `PRINTHQ_KEEP_WEBHOOK=true` to keep it, or `PRINTHQ_WEBHOOK_LISTEN=true` to leave it in place while a local receiver runs. Delete a kept webhook with `DELETE /v1/webhooks/{id}`.

```bash
# Create a webhook, send webhook.test, then delete it
bash examples/curl/webhooks.sh

# Verify a captured body
PRINTHQ_WEBHOOK_SECRET=... PRINTHQ_TIMESTAMP=... PRINTHQ_SIGNATURE=... \
  bash examples/curl/verify-webhook.sh body.json

# Listen locally (Node)
PRINTHQ_WEBHOOK_LISTEN=true node examples/node/webhooks.js
```

## MCP

See [`mcp/README.md`](mcp/README.md). Add `https://app.theprinthq.com/v1/mcp` to your AI app, then sign in or send an API key in the `Authorization` header.

## Postman

Import:

- [`postman/ThePrintHQ.postman_collection.json`](postman/ThePrintHQ.postman_collection.json)
- [`postman/ThePrintHQ.postman_environment.json`](postman/ThePrintHQ.postman_environment.json)

Set `apiKey` in the environment. Leave `allowLive` as `false` unless you intend to use a live key. Start with the **Getting started** folder, then use the grouped public operations. Getting started reuses an existing sender and sample template, saves `order_id` from a `to` recipient, and deletes the webhook it creates. After a `records` create, poll the order until it is paid.

Regenerate both files from the checked-in spec:

```bash
npm install
npm run generate:postman
```

To refresh the spec first, download [https://app.theprinthq.com/docs-json](https://app.theprinthq.com/docs-json) over `openapi/openapi.json`.

## Tests

Tests start a local mock server, run every example against it, and validate each request against the OpenAPI schema. They do not call authenticated ThePrintHQ endpoints.

```bash
npm install
npm test
```

## Design checks

A new design you made yourself is checked by prepress before its first live print. `GET /v1/account` reports `checks_new_designs`. Test mode does not apply that check. If it applies, tell the customer: “Our prepress team checks a new design before its first print. You still approve your proof first.”

## License

[MIT](LICENSE)
