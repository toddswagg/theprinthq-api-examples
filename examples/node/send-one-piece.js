#!/usr/bin/env node
/**
 * Send one piece from a CRM, form, or Zapier-style event.
 * Recommended call: POST /v1/orders with `to`, one card per request.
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
await ensureSenderAddress(config);
const template = await ensureFrontTemplate(config);

const contact = {
  ...SAMPLE.crm_contact,
  metadata: {
    ...SAMPLE.crm_contact.metadata,
    trigger: "crm.contact.created",
  },
};

const order = await api(config, "POST", "/v1/orders", {
  idempotency: idempotencyKey("crm-piece"),
  body: {
    front_template_id: template.id,
    mail_class: "first_class",
    description: "One postcard from the CRM",
    to: contact,
  },
});

printJson("Created piece", {
  order_id: order.id,
  status: order.status,
  mail_date: order.mail_date,
});

const recipients = await api(config, "GET", `/v1/orders/${order.id}/recipients`);
printJson("Recipients on this order", recipients.data || recipients);

if (recipients.data?.[0]?.id) {
  console.log(`\nCancel until the cutoff with POST /v1/recipients/${recipients.data[0].id}/cancel`);
}
