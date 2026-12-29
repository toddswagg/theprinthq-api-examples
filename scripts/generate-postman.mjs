#!/usr/bin/env node
/**
 * Rebuild the Postman v2.1 collection and environment from openapi/openapi.json.
 * Run: npm run generate:postman
 */
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(readFileSync(join(ROOT, "openapi/openapi.json"), "utf8"));

const IDEMPOTENT = new Set();
for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    if (!op || typeof op !== "object") continue;
    if ((op.parameters || []).some((param) => param.name === "Idempotency-Key")) {
      IDEMPOTENT.add(`${method.toUpperCase()} ${path}`);
    }
  }
}

function firstSentence(text) {
  if (!text) return "";
  return text.replace(/\s+/g, " ").trim().split(/(?<=\.)\s/)[0];
}

const SAMPLE_CONTACT = {
  first_name: "Avery",
  last_name: "Chen",
  company: "Northwind Dental",
  mail_address_line1: "1840 Maple Avenue",
  mail_city: "Portland",
  mail_state: "OR",
  mail_zip: "97205",
  metadata: { crm_contact_id: "crm-10041", lead_source: "website-form" },
};

function sanitize(value) {
  if (typeof value === "string") {
    return value
      .replaceAll("Whitfield Realty Group", "Northwind Dental Group")
      .replaceAll("Whitfield Realty", "Northwind Dental")
      .replaceAll("Bayshore Realty", "Northwind Dental")
      .replaceAll("Bayshore Dental Group", "Harbor Pine Cafe")
      .replaceAll("Dana Whitfield-Reyes", "Avery Chen")
      .replaceAll("Dana Whitfield", "Avery Chen")
      .replaceAll("Whitfield-Reyes", "Chen")
      .replaceAll("Whitfield", "Chen")
      .replaceAll("Maria Alvarez", "Avery Chen")
      .replaceAll("dana@example.com", "avery.chen@example.com")
      .replaceAll("Zillow FSBO list", "website-form")
      .replaceAll("property_address", "appointment_type")
      .replaceAll("property_street", "clinic_name")
      .replaceAll("listing_price", "offer_code")
      .replaceAll("Tampa just listed, September", "Portland welcome list")
      .replaceAll("Tampa just-listed, September", "Portland welcome mailing")
      .replaceAll("Just sold, South Tampa", "Northwind welcome postcard")
      .replaceAll("just-sold farming postcard", "welcome postcard")
      .replaceAll("just sold in 9 days", "booked a cleaning")
      .replaceAll("Homeowners within a half mile of 4120 W Bay Ave.", "Patients due for a six-month checkup.")
      .replaceAll("4120 W Bay Ave", "1840 Maple Avenue")
      .replaceAll("3302 W San Nicholas St", "1840 Maple Avenue")
      .replaceAll("4417 W Bay Villa Ave", "92 Cedar Street")
      .replaceAll("401 E Jackson St", "1200 Market Street")
      .replaceAll("whitfieldrealty.com", "example.com")
      .replaceAll("hooks.whitfieldrealty.com", "example.com")
      .replaceAll("$685,000", "checkup")
      .replaceAll("cash offer", "thank-you note")
      .replaceAll("Tampa office", "Head office")
      .replaceAll("South Tampa", "Portland");
  }
  if (Array.isArray(value)) return value.map(sanitize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [sanitize(key), sanitize(item)]));
  }
  return value;
}

function exampleForOperation(path, method, schema) {
  if (method === "post" && path === "/v1/orders") {
    return {
      front_template_id: "{{templateId}}",
      mail_class: "first_class",
      description: "Sample order",
      to: SAMPLE_CONTACT,
    };
  }
  if (method === "patch" && path === "/v1/orders/{id}") {
    return { description: "Updated sample order" };
  }
  if (method === "post" && path === "/v1/sender_addresses") {
    return {
      label: "Head office",
      name: "Front desk",
      company: "Northwind Dental",
      line1: "1200 Market Street",
      city: "Portland",
      state: "OR",
      zip: "97201",
    };
  }
  return sanitize(exampleFromSchema(schema) || {});
}

function exampleFromSchema(schema, depth = 0) {
  if (!schema || depth > 6) return undefined;
  const resolved = schema.$ref
    ? schema.$ref.replace("#/components/schemas/", "")
    : null;
  const node = resolved ? spec.components.schemas[resolved] : schema;
  if (!node) return undefined;
  if (node.example !== undefined) return node.example;
  if (node.default !== undefined) return node.default;
  if (node.enum) return node.enum[0];
  if (node.allOf) {
    return node.allOf.reduce((acc, part) => ({ ...acc, ...exampleFromSchema(part, depth + 1) }), {});
  }
  if (node.type === "object" || node.properties) {
    const out = {};
    const required = new Set(node.required || []);
    for (const [key, value] of Object.entries(node.properties || {})) {
      if (required.has(key) || value.example !== undefined) {
        const example = exampleFromSchema(value, depth + 1);
        if (example !== undefined) out[key] = example;
      }
    }
    return out;
  }
  if (node.type === "array") return [exampleFromSchema(node.items, depth + 1)].filter((item) => item !== undefined);
  if (node.type === "integer" || node.type === "number") return 1;
  if (node.type === "boolean") return true;
  if (node.type === "string") return node.format === "uri" ? "https://example.com" : "string";
  return undefined;
}

function pathToPostman(path) {
  return path.replace(/\{([^}]+)\}/g, ":$1");
}

function pathVariables(path) {
  return [...path.matchAll(/\{([^}]+)\}/g)].map((match) => ({
    key: match[1],
    value: `{{${match[1] === "id" ? guessIdVar(path) : match[1]}}}`,
  }));
}

function guessIdVar(path) {
  if (path.includes("/orders")) return "orderId";
  if (path.includes("/audiences")) return "audienceId";
  if (path.includes("/templates")) return "templateId";
  if (path.includes("/webhooks")) return "webhookId";
  if (path.includes("/recipients")) return "recipientId";
  if (path.includes("/proofs")) return "proofId";
  if (path.includes("/sender_addresses")) return "senderAddressId";
  if (path.includes("/campaigns")) return "campaignId";
  if (path.includes("/triggers")) return "triggerId";
  return "resourceId";
}

function requestItem(path, method, op) {
  const urlPath = pathToPostman(path);
  const query = (op.parameters || [])
    .filter((param) => param.in === "query")
    .map((param) => ({
      key: param.name,
      value: param.schema?.example !== undefined ? String(param.schema.example) : "",
      description: firstSentence(param.description),
      disabled: !param.required,
    }));
  const headers = [{ key: "Accept", value: "application/json" }];
  if (IDEMPOTENT.has(`${method.toUpperCase()} ${path}`)) {
    headers.push({
      key: "Idempotency-Key",
      value: "{{$guid}}",
      description: "Unique per distinct request. Repeating the same key returns the original result.",
    });
  }
  const json = op.requestBody?.content?.["application/json"];
  const multipart = op.requestBody?.content?.["multipart/form-data"];
  let body;
  if (json) {
    headers.push({ key: "Content-Type", value: "application/json" });
    const example = exampleForOperation(path, method, json.schema);
    body = { mode: "raw", raw: JSON.stringify(example, null, 2), options: { raw: { language: "json" } } };
  } else if (multipart) {
    body = {
      mode: "formdata",
      formdata: Object.keys(multipart.schema?.properties || { file: {} }).map((key) => ({
        key,
        type: key === "file" ? "file" : "text",
        src: key === "file" ? [] : undefined,
        value: key === "file" ? undefined : "",
      })),
    };
  }

  const noAuth = Array.isArray(op.security) && op.security.length === 0;
  const item = {
    name: op.summary || `${method.toUpperCase()} ${path}`,
    request: {
      method: method.toUpperCase(),
      header: headers,
      url: {
        raw: `{{baseUrl}}${urlPath}${query.filter((q) => !q.disabled).length ? `?${query.filter((q) => !q.disabled).map((q) => `${q.key}=${q.value}`).join("&")}` : ""}`,
        host: ["{{baseUrl}}"],
        path: urlPath.split("/").filter(Boolean),
        query,
        variable: pathVariables(path),
      },
      description: [op.summary, op.description].filter(Boolean).join("\n\n"),
    },
    response: [],
  };
  if (body) item.request.body = body;
  if (noAuth) item.request.auth = { type: "noauth" };
  return item;
}

function gettingStarted() {
  const postcard = readFileSync(join(ROOT, "examples/sample-data/welcome-postcard.html"), "utf8");
  const sample = JSON.parse(readFileSync(join(ROOT, "examples/sample-data/recipients.json"), "utf8"));
  const mk = (name, method, path, description, body, extra = {}) => ({
    name,
    request: {
      method,
      header: [
        { key: "Accept", value: "application/json" },
        ...(body ? [{ key: "Content-Type", value: "application/json" }] : []),
        ...(extra.idempotent ? [{ key: "Idempotency-Key", value: "{{$guid}}" }] : []),
      ],
      url: {
        raw: `{{baseUrl}}${path}`,
        host: ["{{baseUrl}}"],
        path: path.split("/").filter(Boolean),
        variable: [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((match) => ({
          key: match[1],
          value: `{{${match[1]}}}`,
        })),
      },
      description,
      ...(body ? { body: { mode: "raw", raw: JSON.stringify(body, null, 2), options: { raw: { language: "json" } } } } : {}),
      ...(extra.noAuth ? { auth: { type: "noauth" } } : {}),
    },
    event: [
      {
        listen: "test",
        script: {
          type: "text/javascript",
          exec: extra.skipStatus
            ? ["// Status is asserted only when the request is sent."]
            : [
                `pm.test(${JSON.stringify(name + " returns a success status")}, function () {`,
                "  pm.expect(pm.response.code).to.be.within(200, 299);",
                "});",
              ],
        },
      },
    ],
    response: [],
  });

  return {
    name: "Getting started",
    description:
      "A first pass through the public API with a test key. Test mode prints nothing and charges nothing. Save IDs from each response into the environment before the next request.",
    item: [
      {
        name: "1. Fetch design prompts (no API key)",
        request: {
          method: "GET",
          header: [{ key: "Accept", value: "text/markdown" }],
          url: {
            raw: "{{baseUrl}}/v1/templates/design_prompts?format=markdown",
            host: ["{{baseUrl}}"],
            path: ["v1", "templates", "design_prompts"],
            query: [{ key: "format", value: "markdown" }],
          },
          description: "Public print-ready design prompts. No API key needed. Use these before you write HTML.",
          auth: { type: "noauth" },
        },
        event: [
          {
            listen: "test",
            script: {
              type: "text/javascript",
              exec: [
                'pm.test("1. Fetch design prompts returns a success status", function () {',
                "  pm.expect(pm.response.code).to.be.within(200, 299);",
                "});",
              ],
            },
          },
        ],
        response: [],
      },
      mk("2. Retrieve the account", "GET", "/v1/account", "Confirms the key works and shows whether the request is in test or live mode."),
      {
        name: "3. Find an existing sender address",
        request: {
          method: "GET",
          header: [{ key: "Accept", value: "application/json" }],
          url: {
            raw: "{{baseUrl}}/v1/sender_addresses",
            host: ["{{baseUrl}}"],
            path: ["v1", "sender_addresses"],
          },
          description: "Reuse an existing return address. Do not create a new default if the account already has one.",
        },
        event: [
          {
            listen: "test",
            script: {
              type: "text/javascript",
              exec: [
                'pm.test("3. Find an existing sender address returns a success status", function () {',
                "  pm.expect(pm.response.code).to.be.within(200, 299);",
                "});",
                "const json = pm.response.json();",
                "const rows = (json.data || []).filter((row) => !row.archived_at);",
                "const chosen = rows.find((row) => row.is_default) || rows[0];",
                "if (chosen) pm.environment.set('senderAddressId', chosen.id);",
                "else pm.environment.unset('senderAddressId');",
              ],
            },
          },
        ],
        response: [],
      },
      {
        ...mk(
          "4. Create a sender address",
          "POST",
          "/v1/sender_addresses",
          "Creates a return address only when the account has none. The body does not set is_default, so a rerun cannot replace the account default.",
          {
            label: "Head office",
            name: "Front desk",
            company: "Northwind Dental",
            line1: "1200 Market Street",
            city: "Portland",
            state: "OR",
            zip: "97201",
          },
        ),
        event: [
          {
            listen: "prerequest",
            script: {
              type: "text/javascript",
              exec: [
                "if (pm.environment.get('senderAddressId')) {",
                "  pm.execution.skipRequest();",
                "}",
              ],
            },
          },
          {
            listen: "test",
            script: {
              type: "text/javascript",
              exec: [
                'pm.test("4. Create a sender address returns a success status", function () {',
                "  pm.expect(pm.response.code).to.be.within(200, 299);",
                "});",
              ],
            },
          },
        ],
      },
      {
        name: "5. Find the sample postcard template",
        request: {
          method: "GET",
          header: [{ key: "Accept", value: "application/json" }],
          url: {
            raw: "{{baseUrl}}/v1/templates?search=Northwind%20welcome%20postcard&limit=100",
            host: ["{{baseUrl}}"],
            path: ["v1", "templates"],
            query: [
              { key: "search", value: "Northwind welcome postcard" },
              { key: "limit", value: "100" },
            ],
          },
          description:
            "Template names must be unique. Reuse the sample template on reruns instead of creating it again.",
        },
        event: [
          {
            listen: "test",
            script: {
              type: "text/javascript",
              exec: [
                'pm.test("5. Find the sample postcard template returns a success status", function () {',
                "  pm.expect(pm.response.code).to.be.within(200, 299);",
                "});",
                "const json = pm.response.json();",
                "const match = (json.data || []).find((row) => String(row.name || '').toLowerCase() === 'northwind welcome postcard');",
                "if (match) pm.environment.set('templateId', match.id);",
                "else pm.environment.unset('templateId');",
              ],
            },
          },
        ],
        response: [],
      },
      {
        ...mk(
          "6. Create a postcard template",
          "POST",
          "/v1/templates",
          "Creates a sample front if step 5 found none. Reuse an existing sample template unchanged. The HTML uses Liberation Sans and the published postcard print rules. Check a real design with POST /v1/templates/preflight before the first live order.",
          {
            name: "Northwind welcome postcard",
            piece_type: "postcard",
            size: "4.25x5.5",
            side: "front",
            document: postcard,
          },
        ),
        event: [
          {
            listen: "prerequest",
            script: {
              type: "text/javascript",
              exec: [
                "if (pm.environment.get('templateId')) {",
                "  pm.execution.skipRequest();",
                "}",
              ],
            },
          },
          {
            listen: "test",
            script: {
              type: "text/javascript",
              exec: [
                'pm.test("6. Create a postcard template returns a success status", function () {',
                "  pm.expect(pm.response.code).to.be.within(200, 299);",
                "});",
              ],
            },
          },
        ],
      },
      mk(
        "7. Send one piece from a CRM",
        "POST",
        "/v1/orders",
        "Recommended for one-at-a-time mail: POST /v1/orders with `to`. The response is a recipient (`rcp_…`) with `order_id`, not an order. Nothing is charged on this call. Pieces that share a design and mail date join one order, paid at the 1 PM Pacific cutoff.",
        {
          front_template_id: "{{templateId}}",
          mail_class: "first_class",
          description: "CRM welcome card",
          to: sample.crm_contact,
        },
        { idempotent: true },
      ),
      mk(
        "8. Mail a list",
        "POST",
        "/v1/orders",
        "Recommended for a list you already have: POST /v1/orders with `records` (up to 500). The create call returns a draft. The API then proofs and pays that order automatically. Poll GET /v1/orders/{id} until it is paid or clearly failed. Do not start your own proof, quote, or submit on a records order. Look up current prices with GET /v1/products.",
        {
          front_template_id: "{{templateId}}",
          mail_class: "first_class",
          description: "Welcome list",
          records: sample.list,
        },
        { idempotent: true },
      ),
      mk(
        "9. Create an audience for address checks",
        "POST",
        "/v1/audiences",
        "Optional first step before mailing. Every order is also checked with USPS before print.",
        { name: "Address check sample", description: "Fictional contacts for address checks." },
      ),
      mk(
        "10. Track an order",
        "GET",
        "/v1/orders/:orderId",
        "Poll an order, or subscribe a webhook and stop polling. After a `to` call, {{orderId}} is the recipient's order_id.",
      ),
      mk(
        "11. Create a webhook",
        "POST",
        "/v1/webhooks",
        "Returns a signing secret. Verify PrintHQ-Signature as HMAC-SHA256 of `<timestamp>.<raw body>`. A test key creates a webhook for that key's mode. webhook.test events have no id. Delete the webhook when you are done.",
        {
          url: "https://example.com/webhooks/printhq",
          events: ["order.paid", "order.delivered", "recipient.delivered", "recipient.returned"],
        },
      ),
      {
        name: "12. Delete the webhook",
        request: {
          method: "DELETE",
          header: [{ key: "Accept", value: "application/json" }],
          url: {
            raw: "{{baseUrl}}/v1/webhooks/:webhookId",
            host: ["{{baseUrl}}"],
            path: ["v1", "webhooks", ":webhookId"],
            variable: [{ key: "webhookId", value: "{{webhookId}}" }],
          },
          description: "Removes the webhook created in the previous step so a rerun does not leave unused endpoints behind.",
        },
        event: [
          {
            listen: "test",
            script: {
              type: "text/javascript",
              exec: [
                'pm.test("12. Delete the webhook returns a success status", function () {',
                "  pm.expect(pm.response.code).to.be.within(200, 299);",
                "});",
              ],
            },
          },
        ],
        response: [],
      },
    ],
  };
}

const folders = [gettingStarted()];
const tags = spec.tags || [];
const grouped = new Map(tags.map((tag) => [tag.name, { name: tag.name, description: tag.description, item: [] }]));

for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(methods)) {
    if (!op || typeof op !== "object" || method.startsWith("x-")) continue;
    const tag = op.tags?.[0] || "other";
    if (!grouped.has(tag)) grouped.set(tag, { name: tag, description: "", item: [] });
    grouped.get(tag).item.push(requestItem(path, method, op));
  }
}

const tagGroups = spec["x-tagGroups"] || [];
const used = new Set();
for (const group of tagGroups) {
  folders.push({
    name: group.name === "Getting started" ? "Sign-in and account" : group.name,
    description: `Public API operations in the ${group.name === "Getting started" ? "Sign-in and account" : group.name} group.`,
    item: group.tags.map((tag) => {
      used.add(tag);
      return grouped.get(tag);
    }).filter(Boolean),
  });
}
for (const [tag, folder] of grouped) {
  if (!used.has(tag)) folders.push(folder);
}

const collection = {
  info: {
    _postman_id: randomUUID(),
    name: "ThePrintHQ API",
    description:
      "Public ThePrintHQ direct mail API. Prints and mails postcards, letters and handwritten pieces.\n\nUse a test_ key while you build. Live keys print and charge. The collection refuses a live_ key unless the environment variable allowLive is true.\n\nKeys belong in the environment, never in request URLs. Prices are not stored here: call GET /v1/products or GET /v1/orders/{id}/quote.\n\nSpec: https://app.theprinthq.com/docs-json\nDocs: https://app.theprinthq.com/docs",
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  auth: {
    type: "bearer",
    bearer: [{ key: "token", value: "{{apiKey}}", type: "string" }],
  },
  event: [
    {
      listen: "prerequest",
      script: {
        type: "text/javascript",
        exec: [
          "const key = pm.environment.get('apiKey') || pm.collectionVariables.get('apiKey') || '';",
          "const allowLive = String(pm.environment.get('allowLive') || 'false').toLowerCase() === 'true';",
          "if (key.startsWith('live_') && !allowLive) {",
          "  throw new Error('Refusing a live_ API key. Use a test_ key, or set allowLive=true to opt in.');",
          "}",
        ],
      },
    },
    {
      listen: "test",
      script: {
        type: "text/javascript",
        exec: [
          "try {",
          "  const json = pm.response.json();",
          "  if (json && json.id) {",
          "    const path = pm.request.url.getPath();",
          "    if (path.includes('/orders') && json.object === 'order') pm.environment.set('orderId', json.id);",
          "    if (path.includes('/orders') && json.object === 'recipient') {",
          "      pm.environment.set('recipientId', json.id);",
          "      if (json.order_id) pm.environment.set('orderId', json.order_id);",
          "    }",
          "    if (path.includes('/templates') && json.object === 'template') pm.environment.set('templateId', json.id);",
          "    if (path.includes('/audiences') && json.object === 'audience') pm.environment.set('audienceId', json.id);",
          "    if (path.includes('/webhooks') && json.object === 'webhook') pm.environment.set('webhookId', json.id);",
          "    if (path.includes('/sender_addresses')) pm.environment.set('senderAddressId', json.id);",
          "    if (path.includes('/proofs') && json.object === 'proof') pm.environment.set('proofId', json.id);",
          "    if (json.secret) pm.environment.set('webhookSecret', json.secret);",
          "  }",
          "} catch (e) {}",
        ],
      },
    },
  ],
  item: folders,
};

const environment = {
  id: randomUUID(),
  name: "ThePrintHQ",
  values: [
    { key: "baseUrl", value: "https://app.theprinthq.com", enabled: true, type: "default" },
    { key: "apiKey", value: "", enabled: true, type: "secret" },
    { key: "allowLive", value: "false", enabled: true, type: "default" },
    { key: "templateId", value: "", enabled: true, type: "default" },
    { key: "orderId", value: "", enabled: true, type: "default" },
    { key: "audienceId", value: "", enabled: true, type: "default" },
    { key: "webhookId", value: "", enabled: true, type: "default" },
    { key: "webhookSecret", value: "", enabled: true, type: "secret" },
    { key: "recipientId", value: "", enabled: true, type: "default" },
    { key: "proofId", value: "", enabled: true, type: "default" },
    { key: "senderAddressId", value: "", enabled: true, type: "default" },
    { key: "campaignId", value: "", enabled: true, type: "default" },
    { key: "triggerId", value: "", enabled: true, type: "default" },
    { key: "resourceId", value: "", enabled: true, type: "default" },
    { key: "id", value: "", enabled: true, type: "default" },
    { key: "import_id", value: "", enabled: true, type: "default" },
    { key: "contact_id", value: "", enabled: true, type: "default" },
    { key: "field_id", value: "", enabled: true, type: "default" },
    { key: "address_id", value: "", enabled: true, type: "default" },
    { key: "drop_number", value: "1", enabled: true, type: "default" },
    { key: "delivery_id", value: "", enabled: true, type: "default" },
    { key: "version_id", value: "", enabled: true, type: "default" },
    { key: "conversion_id", value: "", enabled: true, type: "default" },
    { key: "page", value: "1", enabled: true, type: "default" },
    { key: "token", value: "", enabled: true, type: "default" },
    { key: "slug", value: "", enabled: true, type: "default" },
    { key: "location_id", value: "", enabled: true, type: "default" },
  ],
  _postman_variable_scope: "environment",
};

writeFileSync(join(ROOT, "postman/ThePrintHQ.postman_collection.json"), JSON.stringify(collection, null, 2) + "\n");
writeFileSync(join(ROOT, "postman/ThePrintHQ.postman_environment.json"), JSON.stringify(environment, null, 2) + "\n");
console.log(`Wrote Postman collection with ${folders.length} top-level folders.`);
