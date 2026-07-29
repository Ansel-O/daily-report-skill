import { todayKey, dayDir, ensureDayDirs, TEMPLATE_PATH } from "./lib/paths.mjs";
import {
  ensureConfig,
  ensureDailyTemplate,
  consumeTemplateNotice,
  loadState,
  saveState,
} from "./lib/config.mjs";
import {
  installScheduler,
  startForegroundWatcher,
} from "./lib/scheduler.mjs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { t } from "./lib/i18n.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function main() {
  const args = process.argv.slice(2);
  const localeIndex = args.indexOf("--locale");
  const requestedLocale =
    localeIndex >= 0 && args[localeIndex + 1] ? args[localeIndex + 1] : undefined;
  const config = ensureConfig({ locale: requestedLocale });
  ensureDailyTemplate(config.locale);
  const dateKey = todayKey();
  ensureDayDirs(dateKey);

  const state = loadState();
  state.active = true;
  state.dateKey = dateKey;
  state.privacyManual = false;
  state.privacyUntil = null;
  state.hourSaved = {};
  state.lastHash = null;
  state.lastHashWidth = null;
  state.lastHashHeight = null;
  state.startedAt = new Date().toISOString();
  saveState(state);

  const dailyTemplateNotice = consumeTemplateNotice("daily");

  let scheduler;
  try {
    scheduler = installScheduler(config.schedulerTaskName, config.intervalMinutes);
  } catch (e) {
    scheduler = { ok: false, error: String(e.message || e) };
  }

  let watcher = { ok: false };
  try {
    if (config.foregroundWatch !== false) {
      watcher = startForegroundWatcher();
    }
  } catch (e) {
    watcher = { ok: false, error: String(e.message || e) };
  }

  // Immediate first capture — hide console so we don't steal focus
  const cap = spawnSync(process.execPath, [path.join(__dirname, "capture.mjs")], {
    encoding: "utf8",
    windowsHide: true,
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        dateKey,
        dayDir: dayDir(dateKey),
        intervalMinutes: config.intervalMinutes,
        foregroundPollSeconds: config.foregroundPollSeconds ?? 3,
        titleMode: config.titleMode,
        locale: config.locale,
        template: {
          path: TEMPLATE_PATH,
          firstUseNotice: dailyTemplateNotice
            ? t(config.locale, "start.templateCreated", { path: TEMPLATE_PATH })
            : null,
        },
        scheduler,
        watcher,
        firstCapture: (() => {
          try {
            return JSON.parse((cap.stdout || "").trim().split("\n").pop() || "{}");
          } catch {
            return { raw: cap.stdout, stderr: cap.stderr };
          }
        })(),
        hint: t(config.locale, "start.hint"),
      },
      null,
      2
    )
  );
}

main();
