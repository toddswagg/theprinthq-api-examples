#!/usr/bin/env node
/**
 * Create a test-mode webhook and receive signed events.
 * Verify PrintHQ-Signature as HMAC-SHA256 of "<timestamp>.<raw body>".
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { api, loadConfig, printJson } from "./lib.js";

export function verifySignature(rawBody, headers, secret) {
  const timestamp = headers["printhq-timestamp"] || headers["PrintHQ-Timestamp"];
  const received = headers["printhq-signature"] || headers["PrintHQ-Signature"] || "";
  if (!timestamp || !secret) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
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
      if (seen.has(event.id)) {
        res.writeHead(200).end("duplicate");
        return;
      }
      seen.add(event.id);
      console.log(`Verified ${event.event} ${event.id} status=${event.data?.status ?? ""}`);
      res.writeHead(200).end("ok");
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

const isMain = process.argv[1] && process.argv[1].endsWith("webhooks.js");
if (isMain) {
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
  } else {
    await api(config, "POST", `/v1/webhooks/${created.id}/test`);
    console.log("Sent a webhook.test event. Set PRINTHQ_WEBHOOK_LISTEN=true to verify deliveries locally.");
  }
}
