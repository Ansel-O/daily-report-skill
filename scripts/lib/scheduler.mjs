import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import os from "node:os";
import {
  SKILL_ROOT,
  DATA_ROOT,
  WATCHER_HEALTH_PATH,
  ensureDataDirs,
} from "./paths.mjs";

export function nodeBin() {
  return process.execPath;
}

export function captureScriptPath() {
  return path.join(SKILL_ROOT, "scripts", "capture.mjs");
}

export function watchScriptPath() {
  return path.join(SKILL_ROOT, "scripts", "watch-foreground.mjs");
}

export function ensureWatcherScriptPath() {
  return path.join(SKILL_ROOT, "scripts", "ensure-watcher.mjs");
}

export function hiddenCaptureVbsPath() {
  return path.join(DATA_ROOT, "run-capture-hidden.vbs");
}

export function hiddenWatcherVbsPath() {
  return path.join(DATA_ROOT, "run-watcher-hidden.vbs");
}

export function watcherPidPath() {
  return path.join(DATA_ROOT, "watcher.pid");
}

export function watcherTaskName() {
  return "daily-report-watcher";
}

export function isPidAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function readWatcherPid() {
  const p = watcherPidPath();
  if (!fs.existsSync(p)) return null;
  const pid = Number(fs.readFileSync(p, "utf8").trim());
  return Number.isFinite(pid) && pid > 0 ? pid : null;
}

export function readWatcherHealth() {
  if (!fs.existsSync(WATCHER_HEALTH_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(WATCHER_HEALTH_PATH, "utf8"));
  } catch {
    return null;
  }
}

export function watcherHealthStatus(pid = readWatcherPid(), maxAgeMs = 150_000) {
  const health = readWatcherHealth();
  const updatedAtMs = health?.updatedAt ? new Date(health.updatedAt).getTime() : NaN;
  const ageMs = Number.isFinite(updatedAtMs) ? Math.max(0, Date.now() - updatedAtMs) : null;
  const pidMatches = Boolean(pid && health?.pid === pid);
  return {
    health,
    ageSeconds: ageMs == null ? null : Math.round(ageMs / 1000),
    fresh: Boolean(pidMatches && ageMs != null && ageMs <= maxAgeMs),
    pidMatches,
  };
}

/** Windows: schtasks must not launch a visible console (it steals focus + pollutes screenshots). */
export function writeHiddenCaptureVbs() {
  ensureDataDirs();
  const node = nodeBin().replace(/"/g, '""');
  const script = captureScriptPath().replace(/"/g, '""');
  const vbs = [
    `Set sh = CreateObject("WScript.Shell")`,
    `sh.Run """${node}"" ""${script}""", 0, False`,
    ``,
  ].join("\r\n");
  const p = hiddenCaptureVbsPath();
  fs.writeFileSync(p, vbs, "utf8");
  return p;
}

/**
 * Hidden launcher for ensure-watcher (idempotent). Scheduled every few minutes so a
 * dead watcher self-heals; must run under Task Scheduler (not Agent Job Object).
 */
export function writeHiddenWatcherVbs() {
  ensureDataDirs();
  const node = nodeBin().replace(/"/g, '""');
  const script = ensureWatcherScriptPath().replace(/"/g, '""');
  const cwd = SKILL_ROOT.replace(/"/g, '""');
  const vbs = [
    `Set sh = CreateObject("WScript.Shell")`,
    `sh.CurrentDirectory = "${cwd}"`,
    `sh.Run """${node}"" ""${script}""", 0, False`,
    ``,
  ].join("\r\n");
  const p = hiddenWatcherVbsPath();
  fs.writeFileSync(p, vbs, "utf8");
  return p;
}

function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const t = Date.now() + ms;
    while (Date.now() < t) {
      /* spin */
    }
  }
}

export function installScheduler(taskName, intervalMinutes) {
  const platform = os.platform();
  if (platform === "win32") return installWindows(taskName, intervalMinutes);
  if (platform === "darwin") return installMac(taskName, intervalMinutes);
  throw new Error(`Unsupported platform: ${platform}`);
}

export function uninstallScheduler(taskName) {
  const platform = os.platform();
  if (platform === "win32") return uninstallWindows(taskName);
  if (platform === "darwin") return uninstallMac(taskName);
  throw new Error(`Unsupported platform: ${platform}`);
}

function installWindows(taskName, intervalMinutes) {
  const vbs = writeHiddenCaptureVbs();
  const tr = `wscript.exe //B "${vbs}"`;
  try {
    execFileSync("schtasks", ["/Delete", "/TN", taskName, "/F"], { stdio: "ignore" });
  } catch {
    /* not exists */
  }
  execFileSync(
    "schtasks",
    [
      "/Create",
      "/TN",
      taskName,
      "/TR",
      tr,
      "/SC",
      "MINUTE",
      "/MO",
      String(intervalMinutes),
      "/F",
    ],
    { stdio: "pipe" }
  );
  return { ok: true, platform: "win32", taskName, command: tr, hidden: true };
}

function uninstallWindows(taskName) {
  try {
    execFileSync("schtasks", ["/Delete", "/TN", taskName, "/F"], { stdio: "pipe" });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
}

function launchAgentPath(taskName) {
  return path.join(os.homedir(), "Library", "LaunchAgents", `com.diyfactory.${taskName}.plist`);
}

function installMac(taskName, intervalMinutes) {
  const seconds = Math.max(60, intervalMinutes * 60);
  const plistPath = launchAgentPath(taskName);
  const script = captureScriptPath();
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.diyfactory.${taskName}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${nodeBin()}</string>
    <string>${script}</string>
  </array>
  <key>StartInterval</key>
  <integer>${seconds}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${path.join(DATA_ROOT, "launchd.out.log")}</string>
  <key>StandardErrorPath</key>
  <string>${path.join(DATA_ROOT, "launchd.err.log")}</string>
</dict>
</plist>
`;
  fs.mkdirSync(path.dirname(plistPath), { recursive: true });
  fs.writeFileSync(plistPath, plist, "utf8");
  try {
    execFileSync("launchctl", ["unload", plistPath], { stdio: "ignore" });
  } catch {
    /* ignore */
  }
  execFileSync("launchctl", ["load", plistPath], { stdio: "pipe" });
  return { ok: true, platform: "darwin", plistPath };
}

function uninstallMac(taskName) {
  const plistPath = launchAgentPath(taskName);
  try {
    execFileSync("launchctl", ["unload", plistPath], { stdio: "ignore" });
  } catch {
    /* ignore */
  }
  if (fs.existsSync(plistPath)) fs.unlinkSync(plistPath);
  return { ok: true, plistPath };
}

/**
 * Start long-running foreground watcher.
 * On Windows, do NOT spawn as a child of the Agent/shell Job Object — that process
 * is killed when the parent command exits. Launch via schtasks + hidden VBS instead
 * (same pattern as baseline capture). Task is MINUTE/5 + ensure-watcher (idempotent).
 */
export function startForegroundWatcher() {
  stopForegroundWatcher();
  ensureDataDirs();

  if (os.platform() === "win32") {
    const vbs = writeHiddenWatcherVbs();
    const taskName = watcherTaskName();
    const tr = `wscript.exe //B "${vbs}"`;
    try {
      execFileSync("schtasks", ["/Delete", "/TN", taskName, "/F"], { stdio: "ignore" });
    } catch {
      /* not exists */
    }
    execFileSync(
      "schtasks",
      ["/Create", "/TN", taskName, "/TR", tr, "/SC", "MINUTE", "/MO", "5", "/F"],
      { stdio: "pipe" }
    );
    execFileSync("schtasks", ["/Run", "/TN", taskName], { stdio: "pipe" });

    let pid = null;
    for (let i = 0; i < 50; i++) {
      sleepSync(100);
      pid = readWatcherPid();
      if (pid && isPidAlive(pid)) {
        return { ok: true, pid, platform: "win32", via: "schtasks", taskName };
      }
    }
    return {
      ok: false,
      platform: "win32",
      error: "watcher did not write a live pid (check Task Scheduler / run-watcher-hidden.vbs)",
      taskName,
    };
  }

  const child = spawn(nodeBin(), [watchScriptPath()], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: SKILL_ROOT,
  });
  child.unref();

  let pid = null;
  for (let i = 0; i < 40; i++) {
    sleepSync(100);
    pid = readWatcherPid();
    if (pid && isPidAlive(pid)) {
      return { ok: true, pid, platform: os.platform(), via: "spawn" };
    }
  }
  fs.writeFileSync(watcherPidPath(), String(child.pid), "utf8");
  return { ok: true, pid: child.pid, platform: os.platform(), via: "spawn", pidSource: "parent" };
}

export function stopForegroundWatcher() {
  const pid = readWatcherPid();
  let stopped = false;
  if (pid) {
    try {
      process.kill(pid);
      stopped = true;
    } catch {
      /* already dead */
    }
  }
  try {
    if (fs.existsSync(watcherPidPath())) fs.unlinkSync(watcherPidPath());
  } catch {
    /* ignore */
  }
  if (os.platform() === "win32") {
    try {
      execFileSync("schtasks", ["/End", "/TN", watcherTaskName()], { stdio: "ignore" });
    } catch {
      /* ignore */
    }
    try {
      execFileSync("schtasks", ["/Delete", "/TN", watcherTaskName(), "/F"], { stdio: "ignore" });
    } catch {
      /* ignore */
    }
  }
  return { ok: true, stopped, pid };
}
