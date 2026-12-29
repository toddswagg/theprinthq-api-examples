import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const TEMPLATE_NAME = "Northwind welcome postcard";
export const AUDIENCE_NAME = "Northwind welcome list";
export const ADDRESS_AUDIENCE_NAME = "Address check sample";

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
  const rows = (listed.data || []).filter((row) => !row.archived_at);
  const existing = rows.find((row) => row.is_default) || rows[0];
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
    },
  });
}

async function findByName(config, path, name) {
  const listed = await api(config, "GET", path, { query: { search: name, limit: 100 } });
  return (listed.data || []).find((row) => String(row.name || "").toLowerCase() === name.toLowerCase());
}

export async function ensureFrontTemplate(config) {
  if (config.frontTemplateId) {
    return api(config, "GET", `/v1/templates/${config.frontTemplateId}`);
  }
  const existing = await findByName(config, "/v1/templates", TEMPLATE_NAME);
  const body = {
    name: TEMPLATE_NAME,
    description: "Sample front for API examples. Fictional dental office, not a real customer.",
    piece_type: "postcard",
    size: "4.25x5.5",
    side: "front",
    document: POSTCARD_HTML,
    required_vars: ["first_name"],
    substitutions: { first_name: "friend" },
  };
  if (existing) return api(config, "GET", `/v1/templates/${existing.id}`);
  return api(config, "POST", "/v1/templates", { body });
}

export async function ensureAudience(config, name, description) {
  const existing = await findByName(config, "/v1/audiences", name);
  if (existing) return existing;
  return api(config, "POST", "/v1/audiences", {
    body: { name, description, tags: ["sample"] },
  });
}

export function recipientFromToOrder(created) {
  if (created?.object === "recipient" && created.order_id) return created;
  throw new Error(
    "POST /v1/orders with `to` should return a recipient with order_id. " +
      `Got object=${created?.object ?? "unknown"} id=${created?.id ?? "none"}.`,
  );
}

export async function pollProof(config, proofId, { attempts = 90, delayMs = 1000 } = {}) {
  for (let i = 0; i < attempts; i += 1) {
    const proof = await api(config, "GET", `/v1/proofs/${proofId}`);
    if (proof.status === "completed" || proof.status === "failed") {
      assertProofOk(proof);
      return proof;
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new Error(`Proof ${proofId} did not finish in time.`);
}

export function assertProofOk(proof) {
  if (!proof || proof.status === "failed") {
    const issues = (proof?.issues || [])
      .map((issue) => issue.message || issue.detail || issue.code || JSON.stringify(issue))
      .join("; ");
    throw new Error(`Proof ${proof?.id || ""} failed${issues ? `: ${issues}` : "."}`);
  }
  const blocking = (proof.issues || []).filter((issue) => issue.severity === "error");
  if (blocking.length) {
    throw new Error(
      `Proof ${proof.id} has print errors: ${blocking
        .map((issue) => issue.message || issue.code)
        .join("; ")}`,
    );
  }
}

const PAID_STATUSES = new Set([
  "paid",
  "processing",
  "composing",
  "print_ready",
  "in_production",
  "shipped",
  "delivered",
]);
const FAILED_STATUSES = new Set(["failed", "cancelled"]);

export async function pollRecordsOrder(config, orderId, { attempts = 90, delayMs = 1000 } = {}) {
  for (let i = 0; i < attempts; i += 1) {
    const order = await api(config, "GET", `/v1/orders/${orderId}`);
    if (PAID_STATUSES.has(order.status)) return order;
    if (FAILED_STATUSES.has(order.status)) {
      throw new Error(
        `Records order ${orderId} ${order.status}${order.failure_reason ? `: ${order.failure_reason}` : "."}`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  throw new Error(`Records order ${orderId} was not paid in time.`);
}

export async function ensureOrderProof(config, orderId) {
  const latest = await api(config, "GET", `/v1/orders/${orderId}/proofs/latest`);
  if (latest?.status === "processing") return pollProof(config, latest.id);
  if (latest?.status === "completed" && !latest.outdated) {
    assertProofOk(latest);
    return latest;
  }
  const created = await api(config, "POST", `/v1/orders/${orderId}/proofs`);
  return pollProof(config, created.id);
}

export function printJson(label, value) {
  console.log(`\n${label}`);
  console.log(JSON.stringify(value, null, 2));
}

export async function runExample(main) {
  try {
    await main();
  } catch (error) {
    console.error(error.message || error);
    process.exit(1);
  }
}
