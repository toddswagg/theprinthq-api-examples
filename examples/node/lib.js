import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export const SAMPLE = JSON.parse(
  readFileSync(join(ROOT, "examples/sample-data/recipients.json"), "utf8"),
);
export const POSTCARD_HTML = readFileSync(
  join(ROOT, "examples/sample-data/welcome-postcard.html"),
  "utf8",
);

export function loadConfig() {
  const apiKey = process.env.PRINTHQ_API_KEY;
  if (!apiKey) {
    throw new Error("Set PRINTHQ_API_KEY in the environment. Do not hardcode keys.");
  }
  const allowLive = String(process.env.PRINTHQ_ALLOW_LIVE || "").toLowerCase() === "true";
  if (apiKey.startsWith("live_") && !allowLive) {
    throw new Error(
      "Refusing a live_ API key. Use a test_ key, or set PRINTHQ_ALLOW_LIVE=true to opt in.",
    );
  }
  if (!apiKey.startsWith("test_") && !apiKey.startsWith("live_")) {
    throw new Error("PRINTHQ_API_KEY must start with test_ or live_.");
  }
  return {
    apiKey,
    allowLive,
    baseUrl: (process.env.PRINTHQ_API_BASE || "https://app.theprinthq.com").replace(/\/$/, ""),
    frontTemplateId: process.env.PRINTHQ_FRONT_TEMPLATE_ID || "",
    orderId: process.env.PRINTHQ_ORDER_ID || "",
    recipientId: process.env.PRINTHQ_RECIPIENT_ID || "",
    webhookUrl: process.env.PRINTHQ_WEBHOOK_URL || "https://example.com/webhooks/printhq",
    webhookSecret: process.env.PRINTHQ_WEBHOOK_SECRET || "",
    webhookPort: Number(process.env.PRINTHQ_WEBHOOK_PORT || 8787),
  };
}

export function idempotencyKey(prefix = "ex") {
  return `${prefix}-${randomUUID()}`;
}

export async function api(config, method, path, { body, idempotency, query } = {}) {
  const url = new URL(path, `${config.baseUrl}/`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }
  const headers = {
    Authorization: `Bearer ${config.apiKey}`,
    Accept: "application/json",
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (idempotency) headers["Idempotency-Key"] = idempotency;

  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (!response.ok) {
    const detail = data?.detail || data?.title || text || response.statusText;
    const error = new Error(`${method} ${path} failed (${response.status}): ${detail}`);
    error.status = response.status;
    error.body = data;
    throw error;
  }
  return data;
}

export async function ensureSenderAddress(config) {
  const listed = await api(config, "GET", "/v1/sender_addresses");
  const existing = (listed.data || []).find((row) => !row.archived_at) || listed.data?.[0];
  if (existing) return existing;
  return api(config, "POST", "/v1/sender_addresses", {
    body: {
      label: "Head office",
      name: "Front desk",
      company: "Northwind Dental",
      line1: "1200 Market Street",
      city: "Portland",
      state: "OR",
      zip: "97201",
      is_default: true,
    },
  });
}

export async function ensureFrontTemplate(config) {
  if (config.frontTemplateId) {
    return api(config, "GET", `/v1/templates/${config.frontTemplateId}`);
  }
  return api(config, "POST", "/v1/templates", {
    body: {
      name: "Northwind welcome postcard",
      description: "Sample front for API examples. Fictional dental office, not a real customer.",
      piece_type: "postcard",
      size: "4.25x5.5",
      side: "front",
      document: POSTCARD_HTML,
      required_vars: ["first_name"],
      substitutions: { first_name: "friend" },
    },
  });
}

export async function pollProof(config, proofId, { attempts = 20, delayMs = 500 } = {}) {
  for (let i = 0; i < attempts; i += 1) {
    const proof = await api(config, "GET", `/v1/proofs/${proofId}`);
    if (proof.status === "completed" || proof.status === "failed") return proof;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new Error(`Proof ${proofId} did not finish in time.`);
}

export function printJson(label, value) {
  console.log(`\n${label}`);
  console.log(JSON.stringify(value, null, 2));
}
