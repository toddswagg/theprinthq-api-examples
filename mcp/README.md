# Connect an AI app with MCP

ThePrintHQ exposes the same public operations as MCP tools at:

```
https://app.theprinthq.com/v1/mcp
```

Use this when you want Claude, ChatGPT, Grok, or another MCP client to design a piece or call the API for you.

## What the connector can do

- Read print rules, check a design, preview it, and save it as a template.
- With an API key, `find_operation`, `describe_operation`, and `call_operation` reach every public REST operation as that key.
- A connected AI app that signed in with OAuth starts design-only, in live mode, until you allow orders, audiences, campaigns, or billing on the consent screen.
- Paying needs a quote and a confirm token tied to the exact amount.

ChatGPT connects only by signing in from the app. Other clients can use OAuth or an API key.

## Option 1: sign in from the AI app (OAuth)

1. Add `https://app.theprinthq.com/v1/mcp` as a custom connector.
2. When the app asks you to sign in, review the requested access and click **Allow**.
3. The app discovers the sign-in URLs from `https://app.theprinthq.com/.well-known/oauth-protected-resource/v1/mcp`. You do not call `/v1/oauth` yourself.
4. To disconnect, use the dashboard or `DELETE /v1/oauth/grants/{id}`.

OAuth tokens work only against `/v1/mcp`. They act as you, in live mode.

## Option 2: API key

Create a dedicated key so you can revoke the AI app without affecting other integrations. Prefer a `test_` key while you try the connector.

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
- A live key or an OAuth connection can create real mail once orders are allowed.
- Review every proof before you pay.
