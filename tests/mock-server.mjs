import { createServer } from "node:http";
import { randomUUID } from "node:crypto";

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(payload);
}

function empty(res, status) {
  res.writeHead(status);
  res.end();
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

function searchRows(rows, query) {
  const search = (query.search || "").toLowerCase();
  if (!search) return rows;
  return rows.filter((row) => String(row.name || "").toLowerCase().includes(search));
}

export function startMockServer() {
  const requests = [];
  const state = {
    sender: null,
    templates: new Map(),
    orders: new Map(),
    proofs: new Map(),
    latestProofByOrder: new Map(),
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
    const query = Object.fromEntries(url.searchParams.entries());

    if (method === "GET" && path === "/v1/account") {
      json(res, 200, { id: "acc_sample", name: "Northwind Dental", mode: "test", checks_new_designs: false });
      return;
    }
    if (method === "GET" && path === "/v1/sender_addresses") {
      json(res, 200, { data: state.sender ? [state.sender] : [], next_url: null, previous_url: null });
      return;
    }
    if (method === "POST" && path === "/v1/sender_addresses") {
      if (state.sender) {
        json(res, 409, {
          title: "Conflict",
          status: 409,
          detail: "A sender address already exists. Reuse it instead of creating another default.",
          code: "sender_address_exists",
        });
        return;
      }
      if (body?.is_default) {
        json(res, 409, {
          title: "Conflict",
          status: 409,
          detail: "Creating a default sender would replace the account default.",
          code: "sender_default_replaced",
        });
        return;
      }
      state.sender = {
        id: id("sad"),
        object: "sender_address",
        is_default: true,
        ...body,
        archived_at: null,
      };
      json(res, 201, state.sender);
      return;
    }
    if (method === "GET" && path === "/v1/templates") {
      json(res, 200, {
        data: searchRows([...state.templates.values()], query),
        next_url: null,
        previous_url: null,
      });
      return;
    }
    if (method === "POST" && path === "/v1/templates") {
      const name = body?.name || "";
      const clash = [...state.templates.values()].find(
        (row) => String(row.name || "").toLowerCase() === name.toLowerCase(),
      );
      if (clash) {
        json(res, 409, {
          title: "Conflict",
          status: 409,
          detail: "A template with that name already exists.",
          code: "template_name_taken",
        });
        return;
      }
      const template = { id: id("tmpl"), object: "template", piece_type: body?.piece_type || "postcard", ...body };
      state.templates.set(template.id, template);
      json(res, 201, template);
      return;
    }
    const templateOne = path.match(/^\/v1\/templates\/([^/]+)$/);
    if (method === "GET" && templateOne) {
      json(res, 200, state.templates.get(templateOne[1]) || { id: templateOne[1], object: "template", name: "Saved template" });
      return;
    }
    if (method === "PATCH" && templateOne) {
      const current = state.templates.get(templateOne[1]) || { id: templateOne[1], object: "template" };
      const updated = { ...current, ...body };
      state.templates.set(updated.id, updated);
      json(res, 200, updated);
      return;
    }
    if (method === "GET" && path === "/v1/templates/design_prompts") {
      json(res, 200, { data: [] });
      return;
    }
    if (method === "POST" && path === "/v1/orders") {
      const orderId = id("ord");
      const recipientId = id("rcp");
      const order = {
        id: orderId,
        object: "order",
        status: "draft",
        description: body?.description,
        front_template_id: body?.front_template_id,
        mail_class: body?.mail_class,
        mail_date: "2026-12-30",
        recipient_count: body?.records?.length || 1,
        mailed_quantity: 0,
        design_check: null,
        auto_pay: Boolean(body?.records),
        polls: 0,
      };
      const recipient = {
        id: recipientId,
        object: "recipient",
        order_id: orderId,
        status: "pending",
        first_name: body?.to?.first_name || body?.records?.[0]?.first_name || "Avery",
        mail_date: "2026-12-30",
        tracking: { status: "pending" },
      };
      state.orders.set(orderId, order);
      state.recipients.set(recipientId, recipient);
      if (body?.to) {
        json(res, 201, recipient);
        return;
      }
      json(res, 201, order);
      return;
    }
    if (method === "GET" && path === "/v1/orders") {
      json(res, 200, { data: [...state.orders.values()], next_url: null, previous_url: null });
      return;
    }
    const orderGet = path.match(/^\/v1\/orders\/([^/]+)$/);
    if (method === "GET" && orderGet) {
      const order = state.orders.get(orderGet[1]);
      if (!order) {
        json(res, 404, { title: "Not Found", status: 404, code: "not_found" });
        return;
      }
      if (order.auto_pay && order.status !== "paid" && order.status !== "failed") {
        order.polls = (order.polls || 0) + 1;
        order.status = order.polls >= 2 ? "paid" : "proofs_ready";
      }
      json(res, 200, order);
      return;
    }
    const orderRecipients = path.match(/^\/v1\/orders\/([^/]+)\/recipients$/);
    if (method === "GET" && orderRecipients) {
      if (!state.orders.has(orderRecipients[1])) {
        json(res, 404, { title: "Not Found", status: 404, code: "not_found" });
        return;
      }
      const rows = [...state.recipients.values()].filter((row) => row.order_id === orderRecipients[1]);
      json(res, 200, { data: rows, next_url: null, previous_url: null });
      return;
    }
    const latestProof = path.match(/^\/v1\/orders\/([^/]+)\/proofs\/latest$/);
    if (method === "GET" && latestProof) {
      const proofId = state.latestProofByOrder.get(latestProof[1]);
      json(res, 200, proofId ? state.proofs.get(proofId) : null);
      return;
    }
    const orderProofs = path.match(/^\/v1\/orders\/([^/]+)\/proofs$/);
    if (method === "POST" && orderProofs) {
      const order = state.orders.get(orderProofs[1]);
      if (order?.auto_pay) {
        json(res, 409, {
          title: "Conflict",
          status: 409,
          detail: order.status === "paid"
            ? "A paid order cannot be quoted"
            : "A newer proof of this order was requested",
          code: "order_invalid_state",
        });
        return;
      }
      const previousId = state.latestProofByOrder.get(orderProofs[1]);
      if (previousId) {
        const previous = state.proofs.get(previousId);
        if (previous?.status === "processing") {
          previous.status = "failed";
          previous.issues = [{ severity: "error", message: "A newer proof of this order was requested" }];
        }
      }
      const proof = {
        id: id("prf"),
        object: "proof",
        status: "processing",
        order_id: orderProofs[1],
        outdated: false,
        issues: [],
      };
      state.proofs.set(proof.id, proof);
      state.latestProofByOrder.set(orderProofs[1], proof.id);
      if (order) order.status = "proofs_ready";
      json(res, 202, proof);
      return;
    }
    const proofGet = path.match(/^\/v1\/proofs\/([^/]+)$/);
    if (method === "GET" && proofGet) {
      const proof = state.proofs.get(proofGet[1]) || { id: proofGet[1], object: "proof", issues: [] };
      if (proof.status === "processing") proof.status = "completed";
      json(res, 200, proof);
      return;
    }
    const orderQuote = path.match(/^\/v1\/orders\/([^/]+)\/quote$/);
    if (method === "GET" && orderQuote) {
      const order = state.orders.get(orderQuote[1]);
      if (order?.status === "paid") {
        json(res, 409, {
          title: "Conflict",
          status: 409,
          detail: "A paid order cannot be quoted",
          code: "order_invalid_state",
        });
        return;
      }
      const proofId = state.latestProofByOrder.get(orderQuote[1]);
      const proof = proofId ? state.proofs.get(proofId) : null;
      if (!proof || proof.status !== "completed") {
        json(res, 409, {
          title: "Conflict",
          status: 409,
          detail: "The order needs a finished proof of its current design.",
          code: "order_invalid_state",
        });
        return;
      }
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
    if (method === "GET" && path === "/v1/audiences") {
      json(res, 200, {
        data: searchRows([...state.audiences.values()], query),
        next_url: null,
        previous_url: null,
      });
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
    const audienceGet = path.match(/^\/v1\/audiences\/([^/]+)$/);
    if (method === "GET" && audienceGet) {
      json(res, 200, state.audiences.get(audienceGet[1]) || { id: audienceGet[1], object: "audience" });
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
        audience.contacts = [...(audience.contacts || []), ...contacts];
        audience.counts.total = audience.contacts.length;
        audience.counts.pending = audience.contacts.length;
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
      json(res, 200, { mailing_pending: 3, mailing_charge_cents: 0, total_charge_cents: 0 });
      return;
    }
    const validate = path.match(/^\/v1\/audiences\/([^/]+)\/validate$/);
    if (method === "POST" && validate) {
      const audience = state.audiences.get(validate[1]) || { id: validate[1], contacts: [] };
      audience.validation_state = "completed";
      for (const contact of audience.contacts || []) {
        contact.validation_status = "deliverable";
      }
      audience.counts = {
        total: (audience.contacts || []).length,
        pending: 0,
        deliverable: (audience.contacts || []).length,
        corrected: 0,
        undeliverable: 0,
        mailable: (audience.contacts || []).length,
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
    const webhookOne = path.match(/^\/v1\/webhooks\/([^/]+)$/);
    if (method === "DELETE" && webhookOne) {
      state.webhooks.delete(webhookOne[1]);
      empty(res, 204);
      return;
    }
    const webhookTest = path.match(/^\/v1\/webhooks\/([^/]+)\/test$/);
    if (method === "POST" && webhookTest) {
      json(res, 202, {
        id: id("whd"),
        object: "webhook_delivery",
        event_type: "webhook.test",
        attempts: 0,
      });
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
        state,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}
