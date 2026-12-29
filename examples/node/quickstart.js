#!/usr/bin/env node
/**
 * Quickstart: return address, sample postcard, one CRM-style piece.
 * Uses POST /v1/orders with `to`, as api-llms.txt recommends for one-at-a-time mail.
 */
import {
  SAMPLE,
  api,
  ensureFrontTemplate,
  ensureSenderAddress,
  idempotencyKey,
  loadConfig,
  printJson,
} from "./lib.js";

const config = loadConfig();
const account = await api(config, "GET", "/v1/account");
printJson("Account", { id: account.id, name: account.name, mode: account.mode });

const sender = await ensureSenderAddress(config);
printJson("Sender address", { id: sender.id, label: sender.label });

const template = await ensureFrontTemplate(config);
printJson("Front template", { id: template.id, name: template.name, piece_type: template.piece_type });

const order = await api(config, "POST", "/v1/orders", {
  idempotency: idempotencyKey("crm"),
  body: {
    front_template_id: template.id,
    mail_class: "first_class",
    description: "CRM welcome card",
    to: SAMPLE.crm_contact,
  },
});
printJson("Order created from one CRM contact", {
  id: order.id,
  status: order.status,
  mail_date: order.mail_date,
  recipient_count: order.recipient_count,
});
console.log("\nNothing is charged on a `to` call. Pieces that share a design and mail date join one order, paid at the 1 PM Pacific cutoff.");
