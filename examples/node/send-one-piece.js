#!/usr/bin/env node
/**
 * Send one piece from a CRM, form, or Zapier-style event.
 * Recommended call: POST /v1/orders with `to`, one card per request.
 * The response is a recipient (`rcp_…`) with `order_id`.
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
  await ensureSenderAddress(config);
  const template = await ensureFrontTemplate(config);

  const contact = {
    ...SAMPLE.crm_contact,
    metadata: {
      ...SAMPLE.crm_contact.metadata,
      trigger: "crm.contact.created",
    },
  };

  const created = await api(config, "POST", "/v1/orders", {
    idempotency: idempotencyKey("crm-piece"),
    body: {
      front_template_id: template.id,
      mail_class: "first_class",
      description: "One postcard from the CRM",
      to: contact,
    },
  });
  const recipient = recipientFromToOrder(created);

  printJson("Created piece", {
    recipient_id: recipient.id,
    order_id: recipient.order_id,
    status: recipient.status,
    mail_date: recipient.mail_date,
  });

  const recipients = await api(config, "GET", `/v1/orders/${recipient.order_id}/recipients`);
  printJson("Recipients on this order", recipients.data || recipients);
  console.log(`\nCancel until the cutoff with POST /v1/recipients/${recipient.id}/cancel`);
});
