#!/usr/bin/env node
/**
 * Track an order and its pieces. Prefer webhooks in production; polling is fine for a first look.
 */
import { api, loadConfig, printJson, runExample } from "./lib.js";

await runExample(async () => {
  const config = loadConfig();

  let orderId = config.orderId;
  if (!orderId) {
    const orders = await api(config, "GET", "/v1/orders", { query: { limit: 1 } });
    orderId = orders.data?.[0]?.id;
    if (!orderId) {
      throw new Error("No orders found. Create one first, or set PRINTHQ_ORDER_ID.");
    }
  }

  const order = await api(config, "GET", `/v1/orders/${orderId}`);
  printJson("Order", {
    id: order.id,
    status: order.status,
    mail_date: order.mail_date,
    mailed_quantity: order.mailed_quantity,
    design_check: order.design_check,
  });

  const recipients = await api(config, "GET", `/v1/orders/${orderId}/recipients`, {
    query: { limit: 25 },
  });
  printJson(
    "Pieces",
    (recipients.data || []).map((row) => ({
      id: row.id,
      status: row.status,
      tracking: row.tracking,
    })),
  );

  const recipientId = config.recipientId || recipients.data?.[0]?.id;
  if (recipientId) {
    const piece = await api(config, "GET", `/v1/recipients/${recipientId}`);
    printJson("One piece", {
      id: piece.id,
      status: piece.status,
      tracking: piece.tracking,
    });
    const scans = await api(config, "GET", `/v1/recipients/${recipientId}/scans`);
    printJson("USPS scans", scans);
  }
});
