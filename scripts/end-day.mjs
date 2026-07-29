import path from "node:path";
import {
  todayKey,
  dayDir,
  screenshotsDir,
  activityLogPath,
  REPORTS_DIR,
  TEMPLATE_PATH,
  templateAssetPath,
} from "./lib/paths.mjs";
import {
  ensureConfig,
  ensureDailyTemplate,
  consumeTemplateNotice,
  loadState,
  saveState,
} from "./lib/config.mjs";
import {
  uninstallScheduler,
  stopForegroundWatcher,
  readWatcherPid,
  watcherHealthStatus,
} from "./lib/scheduler.mjs";
import { writeDaySummary } from "./lib/sessions.mjs";
import fs from "node:fs";
import { t } from "./lib/i18n.mjs";

function main() {
  const config = ensureConfig();
  ensureDailyTemplate(config.locale);
  const dailyTemplateNotice = consumeTemplateNotice("daily");
  const dateKey = todayKey();
  const state = loadState();
  const watcherHealth = watcherHealthStatus(readWatcherPid());
  state.active = false;
  state.endedAt = new Date().toISOString();
  saveState(state);

  let scheduler;
  try {
    scheduler = uninstallScheduler(config.schedulerTaskName);
  } catch (e) {
    scheduler = { ok: false, error: String(e.message || e) };
  }

  const watcher = stopForegroundWatcher();

  const baked = writeDaySummary(dateKey, config);
  const template = fs.existsSync(TEMPLATE_PATH)
    ? TEMPLATE_PATH
    : templateAssetPath(config.locale, "daily");
  const shotCount = fs.existsSync(screenshotsDir(dateKey))
    ? fs.readdirSync(screenshotsDir(dateKey)).filter((f) => /\.(jpg|jpeg|png)$/i.test(f)).length
    : 0;

  console.log(
    JSON.stringify(
      {
        ok: true,
        locale: config.locale,
        dateKey,
        dayDir: dayDir(dateKey),
        activityLog: activityLogPath(dateKey),
        sessionsSummary: baked.summaryPath,
        sessionsJson: baked.jsonPath,
        screenshotsDir: screenshotsDir(dateKey),
        screenshotCount: shotCount,
        sessionCount: baked.sessions.length,
        analyzeCandidates: baked.analyzeCandidates,
        counts: baked.counts,
        template,
        templateNotice: dailyTemplateNotice
          ? t(config.locale, "start.templateCreated", { path: TEMPLATE_PATH })
          : null,
        reportPath: path.join(REPORTS_DIR, `${dateKey}.md`),
        scheduler,
        watcher,
        watcherHealth: {
          healthyAtEnd: watcherHealth.fresh,
          ageSeconds: watcherHealth.ageSeconds,
          lastLoopAt: watcherHealth.health?.lastLoopAt ?? null,
          lastForegroundSuccessAt:
            watcherHealth.health?.lastForegroundSuccessAt ?? null,
          consecutiveErrors: watcherHealth.health?.consecutiveErrors ?? null,
          lastError: watcherHealth.health?.lastError ?? null,
        },
        next: [
          t(config.locale, "end.next.sessions"),
          t(config.locale, "end.next.candidates"),
          t(config.locale, "end.next.draft"),
          t(config.locale, "end.next.expand"),
        ],
      },
      null,
      2
    )
  );
}

main();
