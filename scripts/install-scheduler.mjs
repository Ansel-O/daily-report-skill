import { ensureConfig, loadConfig } from "./lib/config.mjs";
import { installScheduler } from "./lib/scheduler.mjs";

const config = ensureConfig();
const result = installScheduler(config.schedulerTaskName, config.intervalMinutes);
console.log(JSON.stringify({ ok: true, ...result, intervalMinutes: config.intervalMinutes }, null, 2));
