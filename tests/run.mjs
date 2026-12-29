import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startMockServer } from "./mock-server.mjs";
import { validateAll } from "./openapi-validate.mjs";
import { verifySignature } from "../examples/node/webhooks.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function run(command, args, env, cwd = ROOT) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const failures = [];
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`ok  ${name}`))
    .catch((error) => {
      failures.push(`${name}: ${error.message}`);
      console.error(`fail  ${name}: ${error.message}`);
    });
}

await check("live keys are refused without opt-in", async () => {
  const result = await run("node", ["examples/node/quickstart.js"], {
    PRINTHQ_API_KEY: "live_should_refuse",
    PRINTHQ_ALLOW_LIVE: "false",
    PRINTHQ_API_BASE: "http://127.0.0.1:9",
  });
  assert(result.code !== 0, "expected live key refusal");
  assert(/Refusing a live_/.test(result.stderr + result.stdout), result.stderr || result.stdout);
});

await check("missing API key is refused", async () => {
  const result = await run("python3", ["quickstart.py"], { PRINTHQ_API_KEY: "" }, join(ROOT, "examples/python"));
  assert(result.code !== 0, "expected missing key failure");
});

await check("webhook signatures verify", async () => {
  const secret = "whsec_test_example_secret";
  const raw = JSON.stringify({ id: "evt_1", event: "order.paid", data: { status: "paid" } });
  const timestamp = "1798568815";
  const signature = createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex");
  assert(verifySignature(raw, { "printhq-timestamp": timestamp, "printhq-signature": signature }, secret), "valid signature rejected");
  assert(!verifySignature(raw, { "printhq-timestamp": timestamp, "printhq-signature": "00" }, secret), "invalid signature accepted");
});

await check("Python webhook headers are case-insensitive", async () => {
  const result = await run(
    "python3",
    [
      "-c",
      `
from webhooks import verify_signature
import hashlib, hmac
secret = "whsec_test_example_secret"
raw = b'{"event":"webhook.test","data":{"message":"This is a test event from PrintHQ."}}'
timestamp = "1798568815"
signature = hmac.new(secret.encode(), f"{timestamp}.".encode() + raw, hashlib.sha256).hexdigest()
assert verify_signature(raw, {"Printhq-Timestamp": timestamp, "Printhq-Signature": signature}, secret)
assert verify_signature(raw, {"PRINTHQ-TIMESTAMP": timestamp, "PRINTHQ-SIGNATURE": signature}, secret)
print("ok")
`,
    ],
    {},
    join(ROOT, "examples/python"),
  );
  assert(result.code === 0, result.stderr || result.stdout);
});

await check("sample postcard follows published font rules", async () => {
  const html = readFileSync(join(ROOT, "examples/sample-data/welcome-postcard.html"), "utf8");
  assert(html.includes('"Liberation Sans"'), "postcard must set Liberation Sans");
  assert(!/Times New Roman/i.test(html), "postcard should not use Times New Roman");
  assert(html.includes("position: absolute"), "postcard boxes must be absolutely positioned");
  const cta = html.match(/\.cta \{[^}]*top:\s*([0-9.]+)in[^}]*height:\s*([0-9.]+)in/);
  assert(cta, "postcard CTA box is missing");
  assert(Number(cta[1]) + Number(cta[2]) <= 2.655, "CTA overlaps the opposite address band");
});

await check("Postman collection is v2.1 and grouped", async () => {
  const collection = JSON.parse(readFileSync(join(ROOT, "postman/ThePrintHQ.postman_collection.json"), "utf8"));
  const environment = JSON.parse(readFileSync(join(ROOT, "postman/ThePrintHQ.postman_environment.json"), "utf8"));
  assert(collection.info.schema.includes("v2.1.0"), "collection is not Postman v2.1");
  assert(collection.item[0].name === "Getting started", "missing getting-started folder");
  assert(collection.item.length > 3, "collection is not grouped");
  assert(environment.values.some((row) => row.key === "apiKey"), "environment missing apiKey");
  const dumped = JSON.stringify(collection);
  assert(!/live_[A-Za-z0-9]{8,}/.test(dumped), "collection appears to contain a live key");
  assert(!/\$0\.\d{2}/.test(dumped), "collection appears to hardcode a price");
  const requests = collection.item
    .flatMap((folder) => folder.item || [])
    .flatMap((item) => item.item || [item]);
  const bodies = requests.map((item) => item.request?.body?.raw || "").join("\n");
  assert(!/Whitfield|Zillow|just-listed|property_address/.test(bodies), "collection still has real-estate sample data");
  assert(bodies.includes("Liberation Sans"), "Postman sample postcard is missing Liberation Sans");
  const names = collection.item[0].item.map((item) => item.name);
  assert(names.some((name) => /Find the sample postcard template/.test(name)), "Postman getting started should look up the sample template");
  assert(names.some((name) => /Find an existing sender address/.test(name)), "Postman getting started should look up a sender");
  assert(names.some((name) => /Delete the webhook/.test(name)), "Postman getting started should delete the webhook");
  assert(!names.some((name) => /Update the sample postcard template/.test(name)), "Postman should reuse the sample template unchanged");
  const mailList = collection.item[0].item.find((item) => /Mail a list/.test(item.name));
  assert(/draft/.test(mailList.request.description) && /Poll GET/.test(mailList.request.description), "Postman step 8 should describe records auto-pay");
  for (const item of collection.item[0].item) {
    const events = item.event || [];
    const testExec = events.filter((event) => event.listen === "test").flatMap((event) => event.script?.exec || []).join("\n");
    assert(/pm\.response\.code/.test(testExec), `${item.name} is missing a status assertion`);
  }
  const envKeys = new Set(environment.values.map((row) => row.key));
  const walk = (items) => {
    for (const item of items) {
      if (item.item) walk(item.item);
      const path = item.request?.url?.path || [];
      const variables = item.request?.url?.variable || [];
      for (const segment of path) {
        if (typeof segment === "string" && segment.startsWith(":")) {
          const key = segment.slice(1);
          const defined = variables.some((row) => row.key === key && row.value);
          assert(defined, `${item.name} path variable ${segment} is not defined`);
          const envName = String(variables.find((row) => row.key === key)?.value || "").replace(/[{}]/g, "");
          if (envName) assert(envKeys.has(envName) || envName === key, `${item.name} path variable ${segment} has no environment value`);
        }
      }
    }
  };
  walk(collection.item);
  const orderCreate = requests.find((item) => item.name === "Create an order");
  if (orderCreate?.request?.body?.raw) {
    const body = JSON.parse(orderCreate.request.body.raw);
    const modes = ["audience_id", "to", "records"].filter((key) => body[key] !== undefined);
    assert(modes.length === 1, `Create an order body must send exactly one recipient mode, got ${modes.join(",")}`);
  }
});

const mock = await startMockServer();
const env = {
  PRINTHQ_API_KEY: "test_examples_mock_key",
  PRINTHQ_API_BASE: mock.baseUrl,
  PRINTHQ_ALLOW_LIVE: "false",
  PRINTHQ_WEBHOOK_URL: "https://example.com/webhooks/printhq",
};

const jobs = [
  ["node", ["examples/node/quickstart.js"], ROOT],
  ["node", ["examples/node/send-one-piece.js"], ROOT],
  ["node", ["examples/node/mail-a-list.js"], ROOT],
  ["node", ["examples/node/check-addresses.js"], ROOT],
  ["node", ["examples/node/track-delivery.js"], ROOT],
  ["node", ["examples/node/webhooks.js"], ROOT],
  ["python3", ["quickstart.py"], join(ROOT, "examples/python")],
  ["python3", ["send_one_piece.py"], join(ROOT, "examples/python")],
  ["python3", ["mail_a_list.py"], join(ROOT, "examples/python")],
  ["python3", ["check_addresses.py"], join(ROOT, "examples/python")],
  ["python3", ["track_delivery.py"], join(ROOT, "examples/python")],
  ["python3", ["webhooks.py"], join(ROOT, "examples/python")],
  ["bash", ["examples/curl/quickstart.sh"], ROOT],
  ["bash", ["examples/curl/send-one-piece.sh"], ROOT],
  ["bash", ["examples/curl/mail-a-list.sh"], ROOT],
  ["bash", ["examples/curl/check-addresses.sh"], ROOT],
  ["bash", ["examples/curl/track-delivery.sh"], ROOT],
  ["bash", ["examples/curl/webhooks.sh"], ROOT],
];

async function runJobs(label) {
  for (const [command, args, cwd] of jobs) {
    await check(`${label}${command} ${args.join(" ")}`, async () => {
      const before = mock.requests.length;
      const result = await run(command, args, env, cwd);
      if (result.code !== 0) {
        throw new Error((result.stderr || result.stdout).slice(0, 2000));
      }
      const fresh = mock.requests.slice(before);
      assert(fresh.length > 0, "example made no requests");
      const invalid = validateAll(fresh);
      if (invalid.length) {
        throw new Error(JSON.stringify(invalid, null, 2));
      }
      for (const request of fresh) {
        if (request.method === "POST" && request.path === "/v1/orders") {
          assert(request.headers["idempotency-key"], "POST /v1/orders missing Idempotency-Key");
        }
        if (request.method === "POST" && /\/submit$/.test(request.path)) {
          assert(request.headers["idempotency-key"], "submit missing Idempotency-Key");
        }
        if (request.method === "GET" && /^\/v1\/orders\/rcp_/.test(request.path)) {
          throw new Error(`treated a recipient id as an order id: ${request.path}`);
        }
        if (request.method === "PATCH" && /^\/v1\/templates\//.test(request.path)) {
          throw new Error("examples should reuse an existing sample template unchanged");
        }
        if (request.method === "POST" && request.path === "/v1/sender_addresses" && request.body?.is_default) {
          throw new Error("examples should not replace the account default sender");
        }
      }
    });
  }
}

await runJobs("");
await runJobs("rerun ");

await check("to-order mock returns a recipient", async () => {
  const created = mock.requests.filter((row) => row.method === "POST" && row.path === "/v1/orders" && row.body?.to);
  assert(created.length > 0, "no to-order requests captured");
});

await check("curl prints a readable API error", async () => {
  const result = await run("bash", ["examples/curl/quickstart.sh"], {
    ...env,
    PRINTHQ_API_BASE: "http://127.0.0.1:9",
  });
  assert(result.code !== 0, "expected curl failure");
  assert(!/Traceback/.test(result.stderr + result.stdout), result.stderr || result.stdout);
  assert(/failed/.test(result.stderr + result.stdout), result.stderr || result.stdout);
  assert(!/Could not parse JSON response/.test(result.stderr + result.stdout), result.stderr || result.stdout);
});

await check("mail-a-list polls records orders instead of proofing them", async () => {
  const recordsCreates = mock.requests.filter((row) => row.method === "POST" && row.path === "/v1/orders" && row.body?.records);
  assert(recordsCreates.length > 0, "no records orders captured");
  const recordsIds = [...mock.state.orders.values()].filter((order) => order.auto_pay).map((order) => order.id);
  for (const orderId of recordsIds) {
    const proofed = mock.requests.some((row) => row.method === "POST" && row.path === `/v1/orders/${orderId}/proofs`);
    assert(!proofed, `records order ${orderId} should not be proofed by the example`);
  }
});

await check("failed proof stops with a clear error", async () => {
  mock.state.proofs.set("prf_failed", {
    id: "prf_failed",
    object: "proof",
    status: "failed",
    issues: [{ severity: "error", message: "A newer proof of this order was requested" }],
  });
  const { pollProof } = await import("../examples/node/lib.js");
  let message = "";
  try {
    await pollProof(
      { apiKey: env.PRINTHQ_API_KEY, baseUrl: mock.baseUrl },
      "prf_failed",
      { attempts: 1, delayMs: 1 },
    );
  } catch (error) {
    message = error.message;
  }
  assert(/failed/.test(message) && /newer proof/.test(message), message || "expected proof failure");
});

await mock.close();

if (failures.length) {
  console.error(`\n${failures.length} failed`);
  process.exit(1);
}
console.log(`\n${jobs.length * 2 + 10} checks passed`);
