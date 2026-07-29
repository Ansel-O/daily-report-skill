/** Build sessions.md / pick shots without ending the day. */
import { todayKey } from "./lib/paths.mjs";
import { ensureConfig } from "./lib/config.mjs";
import { writeDaySummary } from "./lib/sessions.mjs";

const config = ensureConfig();
const args = process.argv.slice(2);
const dateIdx = args.indexOf("--date");
const dateKey =
  dateIdx >= 0 && args[dateIdx + 1] ? args[dateIdx + 1] : todayKey();
const baked = writeDaySummary(dateKey, config);
console.log(JSON.stringify({ ok: true, locale: config.locale, dateKey, ...baked, sessionCount: baked.sessions.length }, null, 2));
