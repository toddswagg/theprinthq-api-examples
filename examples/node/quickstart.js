#!/usr/bin/env node
/**
 * Quickstart: return address, sample postcard, one CRM-style piece.
 * POST /v1/orders with `to` returns a recipient, not an order.
 */
import {
  SAMPLE,
  api,
  ensureFrontTemplate,
  ensureSenderAddress,
  idempotencyKey,
  loadConfig,
  printJson,
  recipientFromToOrder,
  runExample,
} from "./lib.js";

await runExample(async () => {
  const config = loadConfig();
  const account = await api(config, "GET", "/v1/account");
  printJson("Account", { id: account.id, name: account.name, mode: account.mode });

  const sender = await ensureSenderAddress(config);
  printJson("Sender address", { id: sender.id, label: sender.label });

  const template = await ensureFrontTemplate(config);
  printJson("Front template", { id: template.id, name: template.name, piece_type: template.piece_type });

  const created = await api(config, "POST", "/v1/orders", {
    idempotency: idempotencyKey("crm"),
    body: {
      front_template_id: template.id,
      mail_class: "first_class",
      description: "CRM welcome card",
      to: SAMPLE.crm_contact,
    },
  });
  const recipient = recipientFromToOrder(created);
  printJson("Recipient added from one CRM contact", {
    id: recipient.id,
    order_id: recipient.order_id,
    status: recipient.status,
    mail_date: recipient.mail_date,
  });
  console.log("\nNothing is charged on a `to` call. Pieces that share a design and mail date join one order, paid at the 1 PM Pacific cutoff.");
});
