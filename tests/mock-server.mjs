import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function id(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 24)}`;
}

export function startMockServer() {
  const requests = [];
  const state = {
    sender: null,
    templates: new Map(),
    orders: new Map(),
    proofs: new Map(),
    audiences: new Map(),
    recipients: new Map(),
    webhooks: new Map(),
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/__requests") {
      json(res, 200, { data: requests });
      return;
    }
    const raw = await readBody(req);
    let body = null;
    if (raw) {
      try {
        body = JSON.parse(raw);
      } catch {
        body = raw;
      }
    }
    requests.push({
      method: req.method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      headers: req.headers,
      body,
      raw,
    });

    const auth = req.headers.authorization || "";
    const publicGet =
      req.method === "GET" &&
      (url.pathname === "/v1/templates/design_prompts" ||
        url.pathname.startsWith("/v1/templates/fonts/"));
    if (!publicGet && !auth.startsWith("Bearer ")) {
      json(res, 401, { title: "Unauthorized", status: 401, code: "unauthorized" });
      return;
    }

    const { method } = req;
    const path = url.pathname;

    if (method === "GET" && path === "/v1/account") {
      json(res, 200, { id: "acc_sample", name: "Northwind Dental", mode: "test", checks_new_designs: false });
      return;
    }
    if (method === "GET" && path === "/v1/sender_addresses") {
      json(res, 200, { data: state.sender ? [state.sender] : [], next_url: null, previous_url: null });
      return;
    }
    if (method === "POST" && path === "/v1/sender_addresses") {
      state.sender = { id: id("sad"), object: "sender_address", ...body, archived_at: null };
      json(res, 201, state.sender);
      return;
    }
    if (method === "POST" && path === "/v1/templates") {
      const template = { id: id("tmpl"), object: "template", piece_type: body?.piece_type || "postcard", ...body };
      state.templates.set(template.id, template);
      json(res, 201, template);
      return;
    }
    const templateGet = path.match(/^\/v1\/templates\/([^/]+)$/);
    if (method === "GET" && templateGet) {
      json(res, 200, state.templates.get(templateGet[1]) || { id: templateGet[1], object: "template", name: "Saved template" });
      return;
    }
    if (method === "GET" && path === "/v1/templates/design_prompts") {
      json(res, 200, { data: [] });
      return;
    }
    if (method === "POST" && path === "/v1/orders") {
      const orderId = id("ord");
      const recipientId = id("rcp");
      const status = body?.records ? "paid" : "draft";
      const order = {
        id: orderId,
        object: "order",
        status,
        description: body?.description,
        front_template_id: body?.front_template_id,
        mail_class: body?.mail_class,
        mail_date: "2026-12-30",
        recipient_count: body?.records?.length || 1,
        mailed_quantity: 0,
        design_check: null,
      };
      const recipient = {
        id: recipientId,
        object: "recipient",
        order_id: orderId,
        status: "pending",
        first_name: body?.to?.first_name || body?.records?.[0]?.first_name || "Avery",
        tracking: { status: "pending" },
      };
      state.orders.set(orderId, order);
      state.recipients.set(recipientId, recipient);
      json(res, 201, order);
      return;
    }
    if (method === "GET" && path === "/v1/orders") {
      json(res, 200, { data: [...state.orders.values()], next_url: null, previous_url: null });
      return;
    }
    const orderGet = path.match(/^\/v1\/orders\/([^/]+)$/);
    if (method === "GET" && orderGet) {
      json(res, 200, state.orders.get(orderGet[1]) || { id: orderGet[1], object: "order", status: "paid" });
      return;
    }
    const orderRecipients = path.match(/^\/v1\/orders\/([^/]+)\/recipients$/);
    if (method === "GET" && orderRecipients) {
      const rows = [...state.recipients.values()].filter((row) => row.order_id === orderRecipients[1]);
      json(res, 200, { data: rows, next_url: null, previous_url: null });
      return;
    }
    const orderProofs = path.match(/^\/v1\/orders\/([^/]+)\/proofs$/);
    if (method === "POST" && orderProofs) {
      const proof = { id: id("prf"), object: "proof", status: "processing", order_id: orderProofs[1] };
      state.proofs.set(proof.id, proof);
      const order = state.orders.get(orderProofs[1]);
      if (order) order.status = "proofs_ready";
      json(res, 202, proof);
      return;
    }
    const proofGet = path.match(/^\/v1\/proofs\/([^/]+)$/);
    if (method === "GET" && proofGet) {
      const proof = state.proofs.get(proofGet[1]) || { id: proofGet[1], object: "proof" };
      proof.status = "completed";
      json(res, 200, proof);
      return;
    }
    const orderQuote = path.match(/^\/v1\/orders\/([^/]+)\/quote$/);
    if (method === "GET" && orderQuote) {
      json(res, 200, {
        quantity: 3,
        unit_price_cents: 0,
        total_cents: 0,
        shortfall_cents: 0,
      });
      return;
    }
    const orderSubmit = path.match(/^\/v1\/orders\/([^/]+)\/submit$/);
    if (method === "POST" && orderSubmit) {
      const order = state.orders.get(orderSubmit[1]) || { id: orderSubmit[1], object: "order" };
      order.status = "paid";
      state.orders.set(order.id, order);
      json(res, 200, order);
      return;
    }
    if (method === "POST" && path === "/v1/audiences") {
      const audience = {
        id: id("aud"),
        object: "audience",
        validation_state: "none",
        counts: { total: 0, pending: 0, deliverable: 0, corrected: 0, undeliverable: 0, mailable: 0 },
        ...body,
        contacts: [],
      };
      state.audiences.set(audience.id, audience);
      json(res, 201, audience);
      return;
    }
    const audienceContacts = path.match(/^\/v1\/audiences\/([^/]+)\/contacts$/);
    if (method === "POST" && audienceContacts) {
      const audience = state.audiences.get(audienceContacts[1]);
      const contacts = (body?.contacts || []).map((row) => ({
        id: id("ctc"),
        object: "contact",
        validation_status: "pending",
        ...row,
      }));
      if (audience) {
        audience.contacts = contacts;
        audience.counts.total = contacts.length;
        audience.counts.pending = contacts.length;
      }
      json(res, 201, { data: contacts });
      return;
    }
    if (method === "GET" && audienceContacts) {
      const audience = state.audiences.get(audienceContacts[1]);
      json(res, 200, { data: audience?.contacts || [], next_url: null, previous_url: null });
      return;
    }
    const validationQuote = path.match(/^\/v1\/audiences\/([^/]+)\/validation_quote$/);
    if (method === "GET" && validationQuote) {
      json(res, 200, { mailing_pending: 4, mailing_charge_cents: 0, total_charge_cents: 0 });
      return;
    }
    const validate = path.match(/^\/v1\/audiences\/([^/]+)\/validate$/);
    if (method === "POST" && validate) {
      const audience = state.audiences.get(validate[1]) || { id: validate[1] };
      audience.validation_state = "completed";
      for (const contact of audience.contacts || []) {
        contact.validation_status = contact.mail_zip === "00000" ? "undeliverable" : "deliverable";
      }
      audience.counts = {
        total: (audience.contacts || []).length,
        pending: 0,
        deliverable: (audience.contacts || []).filter((c) => c.validation_status === "deliverable").length,
        corrected: 0,
        undeliverable: (audience.contacts || []).filter((c) => c.validation_status === "undeliverable").length,
        mailable: (audience.contacts || []).filter((c) => c.validation_status !== "undeliverable").length,
      };
      json(res, 200, audience);
      return;
    }
    const recipientGet = path.match(/^\/v1\/recipients\/([^/]+)$/);
    if (method === "GET" && recipientGet) {
      json(res, 200, state.recipients.get(recipientGet[1]) || { id: recipientGet[1], object: "recipient", status: "mailed", tracking: {} });
      return;
    }
    const scans = path.match(/^\/v1\/recipients\/([^/]+)\/scans$/);
    if (method === "GET" && scans) {
      json(res, 200, { data: [], refresh_failed: false });
      return;
    }
    if (method === "POST" && path === "/v1/webhooks") {
      const webhook = {
        id: id("wh"),
        object: "webhook",
        url: body?.url,
        events: body?.events,
        enabled: true,
        secret: "whsec_test_example_secret",
      };
      state.webhooks.set(webhook.id, webhook);
      json(res, 201, webhook);
      return;
    }
    const webhookTest = path.match(/^\/v1\/webhooks\/([^/]+)\/test$/);
    if (method === "POST" && webhookTest) {
      json(res, 200, { id: id("evt"), event: "webhook.test" });
      return;
    }

    json(res, 404, { title: "Not Found", status: 404, code: "not_found", path });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        server,
        port,
        baseUrl: `http://127.0.0.1:${port}`,
        requests,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}
