#!/usr/bin/env node
/**
 * Mail a list you already have.
 * Recommended call: POST /v1/orders with `records` (up to 500).
 * That call saves a new audience and proofs and pays the order for you.
 *
 * To reuse a saved list later, create an audience, add contacts, then
 * POST /v1/orders with `audience_id`, proof, quote, and submit.
 */
import {
  AUDIENCE_NAME,
  SAMPLE,
  api,
  ensureAudience,
  ensureFrontTemplate,
  ensureOrderProof,
  ensureSenderAddress,
  idempotencyKey,
  loadConfig,
  printJson,
  runExample,
} from "./lib.js";

await runExample(async () => {
  const config = loadConfig();
  await ensureSenderAddress(config);
  const template = await ensureFrontTemplate(config);

  const order = await api(config, "POST", "/v1/orders", {
    idempotency: idempotencyKey("list"),
    body: {
      front_template_id: template.id,
      mail_class: "first_class",
      description: "Welcome list, one call",
      records: SAMPLE.list,
    },
  });
  printJson("List order", {
    id: order.id,
    status: order.status,
    mail_date: order.mail_date,
    recipient_count: order.recipient_count,
  });

  if (order.status === "draft" || order.status === "proofs_ready") {
    const finished = await ensureOrderProof(config, order.id);
    printJson("Proof", { id: finished.id, status: finished.status });
    const quote = await api(config, "GET", `/v1/orders/${order.id}/quote`);
    printJson("Quote (amounts come from the API, not this repo)", {
      quantity: quote.quantity,
      unit_price_cents: quote.unit_price_cents,
      total_cents: quote.total_cents,
      shortfall_cents: quote.shortfall_cents,
    });
    const paid = await api(config, "POST", `/v1/orders/${order.id}/submit`, {
      idempotency: idempotencyKey("list-submit"),
    });
    printJson("Submitted", { id: paid.id, status: paid.status });
  }

  const audience = await ensureAudience(
    config,
    AUDIENCE_NAME,
    "Reusable sample audience for later mailings.",
  );
  const existing = await api(config, "GET", `/v1/audiences/${audience.id}/contacts`, {
    query: { limit: 1 },
  });
  if (!(existing.data || []).length) {
    await api(config, "POST", `/v1/audiences/${audience.id}/contacts`, {
      body: { contacts: SAMPLE.list },
    });
  }
  const reusable = await api(config, "POST", "/v1/orders", {
    idempotency: idempotencyKey("audience"),
    body: {
      front_template_id: template.id,
      mail_class: "first_class",
      description: "Welcome list from a saved audience",
      audience_id: audience.id,
    },
  });
  await ensureOrderProof(config, reusable.id);
  const quote = await api(config, "GET", `/v1/orders/${reusable.id}/quote`);
  printJson("Audience order quote", {
    order_id: reusable.id,
    quantity: quote.quantity,
    total_cents: quote.total_cents,
  });
  const paid = await api(config, "POST", `/v1/orders/${reusable.id}/submit`, {
    idempotency: idempotencyKey("audience-submit"),
  });
  printJson("Audience order submitted", { id: paid.id, status: paid.status });
});
