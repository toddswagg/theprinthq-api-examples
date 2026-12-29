#!/usr/bin/env node
/**
 * Check addresses on a saved list.
 * Every order is also checked with USPS before print, so this step is optional.
 * Print each contact's validation_status from the API. Test mode does not document
 * a sample address that always comes back undeliverable.
 */
import {
  ADDRESS_AUDIENCE_NAME,
  SAMPLE,
  api,
  ensureAudience,
  loadConfig,
  printJson,
  runExample,
} from "./lib.js";

await runExample(async () => {
  const config = loadConfig();
  const audience = await ensureAudience(
    config,
    ADDRESS_AUDIENCE_NAME,
    "Fictional contacts used to demonstrate USPS address checks.",
  );
  const existing = await api(config, "GET", `/v1/audiences/${audience.id}/contacts`, {
    query: { limit: 1 },
  });
  if (!(existing.data || []).length) {
    await api(config, "POST", `/v1/audiences/${audience.id}/contacts`, {
      body: { contacts: SAMPLE.list },
    });
  }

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
  console.log(
    "\nAn order mails every contact that is not undeliverable. To test a returned piece in test mode, put \"return to sender\" in mail_address_line1.",
  );
});
