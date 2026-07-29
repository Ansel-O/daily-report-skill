import fs from "node:fs";
import path from "node:path";
import {
  ensureDayDirs,
  todayKey,
  screenshotsDir,
  activityLogPath,
  CAPTURE_LOCK_PATH,
} from "./lib/paths.mjs";
import {
  loadConfig,
  loadState,
  saveState,
  isPrivacyOn,
  appendJsonl,
  ensureConfig,
} from "./lib/config.mjs";
import {
  capturePrimaryScreenshot,
  hammingBinary,
  isScreenLocked,
} from "./lib/screenshot.mjs";
import { getForegroundApp, isCaptureNoise } from "./lib/foreground.mjs";

function pad(n) {
  return String(n).padStart(2, "0");
}

function stamp(d = new Date()) {
  return `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${String(
    d.getMilliseconds()
  ).padStart(3, "0")}`;
}

function hourKey(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}`;
}

function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    /* brief wait before re-reading foreground */
  }
}

function acquireCaptureLock(staleMs = 120_000) {
  const attempt = () => {
    const fd = fs.openSync(CAPTURE_LOCK_PATH, "wx");
    fs.writeFileSync(fd, `${process.pid}\n${new Date().toISOString()}\n`, "utf8");
    return () => {
      try {
        fs.closeSync(fd);
      } catch {
        /* already closed */
      }
      try {
        fs.unlinkSync(CAPTURE_LOCK_PATH);
      } catch {
        /* already removed */
      }
    };
  };

  try {
    return attempt();
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    try {
      const ageMs = Date.now() - fs.statSync(CAPTURE_LOCK_PATH).mtimeMs;
      if (ageMs > staleMs) {
        fs.unlinkSync(CAPTURE_LOCK_PATH);
        return attempt();
      }
    } catch (retryError) {
      if (retryError?.code === "ENOENT") return attempt();
    }
    return null;
  }
}

function resolveForeground() {
  let fg = getForegroundApp();
  if (isCaptureNoise(fg)) {
    sleepSync(400);
    fg = getForegroundApp();
  }
  return fg;
}

async function main() {
  ensureConfig();
  const releaseLock = acquireCaptureLock();
  if (!releaseLock) {
    console.log(JSON.stringify({ ok: true, skipped: "capture_busy" }));
    return;
  }
  try {
  const config = loadConfig();
  const state = loadState();
  const now = new Date();
  const dateKey = todayKey(now);
  const reasonArg = process.argv.includes("--reason")
    ? process.argv[process.argv.indexOf("--reason") + 1] || "baseline"
    : "baseline";

  const fg = resolveForeground();
  const title =
    config.titleMode === "category-only" ? "" : fg.title || "";

  const baseEvent = {
    ts: now.toISOString(),
    dateKey,
    category: fg.category,
    processName: fg.processName,
    title,
    captureReason: reasonArg,
    mediaHint: Boolean(fg.mediaHint),
  };

  if (isCaptureNoise(fg)) {
    ensureDayDirs(dateKey);
    appendJsonl(activityLogPath(dateKey), {
      ...baseEvent,
      type: "skip",
      reason: "capture_noise",
      screenshot: false,
    });
    console.log(JSON.stringify({ ok: true, skipped: "capture_noise" }));
    return;
  }

  if (!state.active || state.dateKey !== dateKey) {
    appendJsonl(activityLogPath(dateKey), {
      ...baseEvent,
      type: "skip",
      reason: "not_active_today",
    });
    console.log(JSON.stringify({ ok: true, skipped: "not_active_today" }));
    return;
  }

  if (isPrivacyOn(state, now)) {
    ensureDayDirs(dateKey);
    appendJsonl(activityLogPath(dateKey), {
      ...baseEvent,
      type: "privacy",
      screenshot: false,
    });
    console.log(JSON.stringify({ ok: true, skipped: "privacy", category: fg.category }));
    return;
  }

  if (isScreenLocked()) {
    ensureDayDirs(dateKey);
    appendJsonl(activityLogPath(dateKey), {
      ...baseEvent,
      type: "skip",
      reason: "screen_locked",
    });
    console.log(JSON.stringify({ ok: true, skipped: "screen_locked" }));
    return;
  }

  ensureDayDirs(dateKey);
  const fileName = `${stamp(now)}.${config.imageFormat || "jpg"}`;
  const outPath = path.join(screenshotsDir(dateKey), fileName);

  const shot = capturePrimaryScreenshot(outPath, {
    jpegQuality: config.jpegQuality ?? 70,
  });

  // Re-read after the slow OS capture. This preserves a privacy/end-day change
  // that may have happened while the screenshot helper was running.
  const latestState = loadState();
  if (
    !latestState.active ||
    latestState.dateKey !== dateKey ||
    isPrivacyOn(latestState, new Date())
  ) {
    try {
      fs.unlinkSync(shot.filePath);
    } catch {
      /* best effort */
    }
    appendJsonl(activityLogPath(dateKey), {
      ...baseEvent,
      type: isPrivacyOn(latestState, new Date()) ? "privacy" : "skip",
      reason: isPrivacyOn(latestState, new Date()) ? "privacy_during_capture" : "stopped_during_capture",
      screenshot: false,
    });
    console.log(JSON.stringify({ ok: true, skipped: "state_changed_during_capture" }));
    return;
  }

  const sameDimensions =
    latestState.lastHashWidth === shot.width &&
    latestState.lastHashHeight === shot.height;
  const dist = sameDimensions
    ? hammingBinary(latestState.lastHash, shot.hashHex)
    : Number.POSITIVE_INFINITY;
  const unchanged = Number.isFinite(dist) && dist <= (config.hashThreshold ?? 8);
  const hk = hourKey(now);
  latestState.hourSaved = latestState.hourSaved || {};
  const hourHasSaved = Boolean(latestState.hourSaved[hk]);
  const forceHour = config.latestHourForce !== false && !hourHasSaved;

  let saved = true;
  let reason = "captured";

  if (unchanged && !forceHour) {
    saved = false;
    reason = "unchanged";
    try {
      fs.unlinkSync(shot.filePath);
    } catch {
      /* ignore */
    }
  }

  if (saved) {
    latestState.hourSaved[hk] = true;
    latestState.lastSavedAt = now.toISOString();
    // The comparison baseline is the last retained screenshot. Updating it for
    // discarded near-duplicates allows small changes to drift forever unseen.
    latestState.lastHash = shot.hashHex;
    latestState.lastHashWidth = shot.width;
    latestState.lastHashHeight = shot.height;
  }

  // Event cooldown follows retained files; a discarded near-duplicate may retry sooner.
  // lastCaptureAt records every attempt, while lastSavedAt records retained files only.
  if (reasonArg === "event" && saved) {
    latestState.lastEventShotAt = now.toISOString();
  }

  latestState.lastCaptureAt = now.toISOString();
  saveState(latestState);

  appendJsonl(activityLogPath(dateKey), {
    ...baseEvent,
    type: saved ? "capture" : "unchanged",
    screenshot: saved,
    file: saved ? fileName : null,
    hash: shot.hashHex,
    hashDistance: Number.isFinite(dist) ? dist : null,
    width: shot.width,
    height: shot.height,
    forceHour,
  });

  console.log(
    JSON.stringify({
      ok: true,
      saved,
      reason,
      captureReason: reasonArg,
      file: saved ? fileName : null,
      category: fg.category,
      hashDistance: Number.isFinite(dist) ? dist : null,
    })
  );
  } finally {
    releaseLock();
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err.stack || err) }));
  process.exit(1);
});
