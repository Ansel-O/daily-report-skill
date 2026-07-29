import { ensureConfig, loadState, isPrivacyOn } from "./lib/config.mjs";
import { todayKey, dayDir, screenshotsDir, activityLogPath } from "./lib/paths.mjs";
import {
  isPidAlive,
  readWatcherPid,
  watcherHealthStatus,
} from "./lib/scheduler.mjs";
import fs from "node:fs";

function main() {
  const config = ensureConfig();
  const state = loadState();
  const dateKey = todayKey();
  const shots = fs.existsSync(screenshotsDir(dateKey))
    ? fs.readdirSync(screenshotsDir(dateKey)).filter((f) => /\.(jpg|jpeg|png)$/i.test(f))
    : [];
  const watcherPid = readWatcherPid();
  const watcherAlive = isPidAlive(watcherPid);
  const watcherHealth = watcherHealthStatus(watcherPid);

  console.log(
    JSON.stringify(
      {
        ok: true,
        active: state.active,
        dateKey: state.dateKey,
        privacy: isPrivacyOn(state),
        privacyManual: state.privacyManual,
        privacyUntil: state.privacyUntil,
        locale: config.locale,
        intervalMinutes: config.intervalMinutes,
        titleMode: config.titleMode,
        dayDir: dayDir(dateKey),
        activityLogExists: fs.existsSync(activityLogPath(dateKey)),
        screenshotCount: shots.length,
        lastCaptureAt: state.lastCaptureAt,
        lastSavedAt: state.lastSavedAt,
        watcherPid,
        watcherAlive,
        watcherHealthy: watcherAlive && watcherHealth.fresh,
        watcherHealthAgeSeconds: watcherHealth.ageSeconds,
        watcherLastLoopAt: watcherHealth.health?.lastLoopAt ?? null,
        watcherLastForegroundSuccessAt:
          watcherHealth.health?.lastForegroundSuccessAt ?? null,
        watcherConsecutiveErrors: watcherHealth.health?.consecutiveErrors ?? null,
        watcherLastError: watcherHealth.health?.lastError ?? null,
      },
      null,
      2
    )
  );
}

main();
