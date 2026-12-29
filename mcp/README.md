# Connect an AI app with MCP

ThePrintHQ exposes the same public operations as MCP tools at:

```
https://app.theprinthq.com/v1/mcp
```

Use this when you want Claude, ChatGPT, Grok, or another MCP client to design a piece or call the API for you.

## What the connector can do

- Read print rules, check a design, preview it, and save it as a template.
- With an API key, `find_operation`, `describe_operation`, and `call_operation` reach every public REST operation as that key.
- A sign-in from an AI app currently gets design access only. The consent screen has no way to add orders, audiences, campaigns, or billing.
- For orders, audiences, and campaigns, use an API key.

ChatGPT connects only by signing in from the app, so it stays design-only. Other clients can use OAuth for design, or an API key for the rest of the API.

## Option 1: sign in from the AI app (OAuth)

1. Add `https://app.theprinthq.com/v1/mcp` as a custom connector.
2. When the app asks you to sign in, review the requested access and click **Allow**.
3. The app discovers the sign-in URLs from `https://app.theprinthq.com/.well-known/oauth-protected-resource/v1/mcp`. You do not call `/v1/oauth` yourself.
4. To disconnect, use the dashboard or `DELETE /v1/oauth/grants/{id}`.

OAuth tokens work only against `/v1/mcp`. They act as you, in live mode, and currently stay design-only.

## Option 2: API key

Use an API key when the AI app needs orders, audiences, or campaigns. Create a dedicated key so you can revoke the AI app without affecting other integrations. Prefer a `test_` key while you try the connector.

In clients that let you set headers:

```
Authorization: Bearer test_your_key_here
```

Keep the key in the client’s secret store or in `PRINTHQ_API_KEY`. Do not paste a live key into a shared prompt. Examples in this repo refuse `live_` keys unless `PRINTHQ_ALLOW_LIVE=true`.

## Design without MCP

You can also design without connecting an app:

1. Download prompts: `GET https://app.theprinthq.com/v1/templates/design_prompts?format=markdown` (no API key).
2. Paste a prompt into any chat and describe the piece.
3. Check the HTML with `POST /v1/templates/preflight`.
4. Save it with `POST /v1/templates`.

## Safety

- Test keys print nothing and charge nothing.
- A live key can create real mail.
- Review every proof before you pay.
