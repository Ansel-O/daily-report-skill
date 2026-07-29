/**
 * Foreground watcher with dwell confirmation + optional event screenshots.
 * Poll often; only commit after stable dwell; event shot on context change (cooldown).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  ensureDayDirs,
  todayKey,
  activityLogPath,
  SKILL_ROOT,
  WATCHER_HEALTH_PATH,
} from "./lib/paths.mjs";
import {
  ensureConfig,
  loadConfig,
  loadState,
  saveState,
  isPrivacyOn,
  appendJsonl,
} from "./lib/config.mjs";
import {
  createForegroundReader,
  isCaptureNoise,
  isAmbientCategory,
} from "./lib/foreground.mjs";
import { watcherPidPath } from "./lib/scheduler.mjs";

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function writeOwnPid() {
  fs.writeFileSync(watcherPidPath(), String(process.pid), "utf8");
}

function writeHealth(health) {
  const tmp = `${WATCHER_HEALTH_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(
    tmp,
    JSON.stringify({ pid: process.pid, updatedAt: new Date().toISOString(), ...health }, null, 2),
    "utf8"
  );
  fs.renameSync(tmp, WATCHER_HEALTH_PATH);
}

function titleKey(fg) {
  return `${fg.processName}\0${fg.title}\0${fg.category}`;
}

function contextKey(fg) {
  // Ignore title churn inside same app (browser typing, etc.)
  return `${fg.processName}\0${fg.category}`;
}

function triggerEventCapture() {
  const script = path.join(SKILL_ROOT, "scripts", "capture.mjs");
  const child = spawn(process.execPath, [script, "--reason", "event"], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: SKILL_ROOT,
  });
  child.unref();
}

async function main() {
  writeOwnPid();
  ensureConfig();
  const foreground = createForegroundReader();
  let pending = null; // { fg, since, titleK }
  let lastCommittedTitleK = null;
  let lastCommittedContextK = null;
  let lastForegroundSuccessAt = null;
  let consecutiveErrors = 0;
  let lastError = null;
  let nextHeartbeatAt = 0;

  const heartbeat = (extra = {}) => {
    writeOwnPid();
    writeHealth({
      lastLoopAt: new Date().toISOString(),
      lastForegroundSuccessAt,
      consecutiveErrors,
      lastError,
      foregroundHelperPid: foreground.pid,
      ...extra,
    });
    nextHeartbeatAt = Date.now() + 60_000;
  };

  const shutdown = () => {
    try {
      heartbeat({ status: "stopping" });
    } catch {
      /* best effort */
    }
    foreground.close();
    process.exit(0);
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  heartbeat({ status: "starting" });

  while (true) {
    let pollMs = 3000;
    try {
      const config = loadConfig();
      pollMs = Math.max(1000, (config.foregroundPollSeconds ?? 3) * 1000);
      const dwellMs = Math.max(1000, (config.dwellSeconds ?? 10) * 1000);
      const state = loadState();
      const now = new Date();
      const dateKey = todayKey(now);

      if (!state.active || state.dateKey !== dateKey) {
        pending = null;
        if (Date.now() >= nextHeartbeatAt) heartbeat({ status: "idle", active: false, dateKey });
        await sleep(pollMs);
        continue;
      }

      const fg = await foreground.get();
      const firstForegroundSuccess = !lastForegroundSuccessAt;
      if (fg.processName === "unknown") {
        consecutiveErrors += 1;
        lastError = "foreground_query_failed";
      } else {
        lastForegroundSuccessAt = new Date().toISOString();
        consecutiveErrors = 0;
        lastError = null;
      }
      if (firstForegroundSuccess || Date.now() >= nextHeartbeatAt) {
        heartbeat({
          status: fg.processName === "unknown" ? "degraded" : "running",
          active: true,
          dateKey,
        });
      }
      if (isCaptureNoise(fg)) {
        await sleep(pollMs);
        continue;
      }

      const tK = titleKey(fg);
      const cK = contextKey(fg);

      if (!pending || pending.titleK !== tK) {
        pending = { fg, since: Date.now(), titleK: tK, contextK: cK };
        await sleep(pollMs);
        continue;
      }

      if (Date.now() - pending.since < dwellMs) {
        await sleep(pollMs);
        continue;
      }

      // Stable long enough → commit once per title identity
      if (tK === lastCommittedTitleK) {
        await sleep(pollMs);
        continue;
      }

      const privacy = isPrivacyOn(state, now);
      ensureDayDirs(dateKey);
      const title = config.titleMode === "category-only" ? "" : fg.title || "";
      appendJsonl(activityLogPath(dateKey), {
        ts: now.toISOString(),
        dateKey,
        type: "focus",
        category: fg.category,
        processName: fg.processName,
        title,
        screenshot: false,
        privacy,
        mediaHint: Boolean(fg.mediaHint),
        dwellSeconds: config.dwellSeconds ?? 10,
      });

      const contextChanged =
        lastCommittedContextK != null && cK !== lastCommittedContextK;
      lastCommittedTitleK = tK;
      lastCommittedContextK = cK;

      // Event screenshot: new task context, not privacy/ambient, cooldown
      if (
        config.eventScreenshot !== false &&
        contextChanged &&
        !privacy &&
        !isAmbientCategory(fg.category)
      ) {
        const cooldownMs = (config.eventScreenshotCooldownSeconds ?? 60) * 1000;
        const last = state.lastSavedAt ? new Date(state.lastSavedAt).getTime() : 0;
        if (Date.now() - last >= cooldownMs) {
          triggerEventCapture();
        }
      }
    } catch (error) {
      consecutiveErrors += 1;
      lastError = String(error?.message || error).slice(0, 300);
      try {
        heartbeat({ status: "error" });
      } catch {
        /* keep looping */
      }
    }
    await sleep(pollMs);
  }
}

main();
