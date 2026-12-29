#!/usr/bin/env node
/**
 * Create a test-mode webhook and receive signed events.
 * Verify PrintHQ-Signature as HMAC-SHA256 of "<timestamp>.<raw body>".
 * webhook.test events have no id.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { api, loadConfig, printJson, runExample } from "./lib.js";

function header(headers, name) {
  const key = Object.keys(headers).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? headers[key] : undefined;
}

export function verifySignature(rawBody, headers, secret) {
  const timestamp = header(headers, "printhq-timestamp");
  const received = header(headers, "printhq-signature") || "";
  if (!timestamp || !secret) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(received));
  return a.length === b.length && timingSafeEqual(a, b);
}

const seen = new Set();

export function startReceiver({ secret, port }) {
  const server = createServer((req, res) => {
    if (req.method !== "POST") {
      res.writeHead(405).end();
      return;
    }
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      if (!verifySignature(rawBody, req.headers, secret)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid_signature" }));
        return;
      }
      const event = JSON.parse(rawBody);
      if (event.id && seen.has(event.id)) {
        res.writeHead(200).end("duplicate");
        return;
      }
      if (event.id) seen.add(event.id);
      console.log(`Verified ${event.event} ${event.id || "(no id)"} status=${event.data?.status ?? ""}`);
      res.writeHead(200).end("ok");
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

const isMain = process.argv[1] && process.argv[1].endsWith("webhooks.js");
if (isMain) {
  await runExample(async () => {
    const config = loadConfig();
    const created = await api(config, "POST", "/v1/webhooks", {
      body: {
        url: config.webhookUrl,
        events: [
          "order.paid",
          "order.shipped",
          "order.delivered",
          "order.design_check_updated",
          "recipient.mailed",
          "recipient.delivered",
          "recipient.returned",
          "recipient.failed",
        ],
      },
    });
    printJson("Webhook created. Store the secret; it is shown on create.", {
      id: created.id,
      url: created.url,
      events: created.events,
      secret: created.secret,
    });

    const secret = config.webhookSecret || created.secret;
    if (process.env.PRINTHQ_WEBHOOK_LISTEN === "true") {
      await startReceiver({ secret, port: config.webhookPort });
      console.log(`Listening on http://127.0.0.1:${config.webhookPort}`);
      console.log(`When you are done, delete it with DELETE /v1/webhooks/${created.id}`);
      return;
    }

    await api(config, "POST", `/v1/webhooks/${created.id}/test`);
    console.log("Sent a webhook.test event. Set PRINTHQ_WEBHOOK_LISTEN=true to verify deliveries locally.");
    if (process.env.PRINTHQ_KEEP_WEBHOOK === "true") {
      console.log(`Kept webhook ${created.id}. Delete it later with DELETE /v1/webhooks/${created.id}`);
      return;
    }
    await api(config, "DELETE", `/v1/webhooks/${created.id}`);
    console.log(`Deleted webhook ${created.id}.`);
  });
}
