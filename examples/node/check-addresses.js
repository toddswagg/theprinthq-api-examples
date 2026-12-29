#!/usr/bin/env node
/**
 * Check addresses on a saved list.
 * Every order is also checked with USPS before print, so this step is optional.
 */
import { SAMPLE, api, loadConfig, printJson } from "./lib.js";

const config = loadConfig();
const audience = await api(config, "POST", "/v1/audiences", {
  body: {
    name: "Address check sample",
    description: "Fictional contacts used to demonstrate USPS address checks.",
  },
});
await api(config, "POST", `/v1/audiences/${audience.id}/contacts`, {
  body: {
    contacts: [
      ...SAMPLE.list,
      {
        first_name: "Casey",
        last_name: "Morgan",
        mail_address_line1: "1 Incomplete",
        mail_city: "Portland",
        mail_state: "OR",
        mail_zip: "00000",
      },
    ],
  },
});

const quote = await api(config, "GET", `/v1/audiences/${audience.id}/validation_quote`);
printJson("Address-check quote (amounts come from the API)", quote);

const checked = await api(config, "POST", `/v1/audiences/${audience.id}/validate`);
printJson("Audience after validation", {
  id: checked.id,
  validation_state: checked.validation_state,
  counts: checked.counts,
});

const contacts = await api(config, "GET", `/v1/audiences/${audience.id}/contacts`, {
  query: { limit: 25 },
});
printJson(
  "Contact validation",
  (contacts.data || []).map((row) => ({
    id: row.id,
    name: [row.first_name, row.last_name].filter(Boolean).join(" "),
    mail_address_line1: row.mail_address_line1,
    validation_status: row.validation_status,
  })),
);
