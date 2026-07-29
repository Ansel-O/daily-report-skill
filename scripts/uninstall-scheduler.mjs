import { ensureConfig, loadConfig } from "./lib/config.mjs";
import { uninstallScheduler } from "./lib/scheduler.mjs";

const config = ensureConfig();
const result = uninstallScheduler(config.schedulerTaskName);
console.log(JSON.stringify({ ok: true, ...result }, null, 2));
