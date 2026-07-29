/**
 * Ensure foreground watcher is running. Safe to invoke from Task Scheduler often:
 * if a live watcher pid exists, exit; otherwise spawn watch-foreground detached.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import {
  nodeBin,
  watchScriptPath,
  watcherPidPath,
  readWatcherPid,
  isPidAlive,
  watcherHealthStatus,
} from "./lib/scheduler.mjs";
import { SKILL_ROOT, ensureDataDirs } from "./lib/paths.mjs";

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

function main() {
  ensureDataDirs();
  const existing = readWatcherPid();
  if (existing && isPidAlive(existing)) {
    const health = watcherHealthStatus(existing);
    if (health.fresh) {
      console.log(
        JSON.stringify({ ok: true, alreadyRunning: true, pid: existing, health })
      );
      return;
    }
    try {
      process.kill(existing);
      sleepSync(300);
    } catch {
      /* process ended between checks */
    }
  }

  const child = spawn(nodeBin(), [watchScriptPath()], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    cwd: SKILL_ROOT,
  });
  child.unref();

  for (let i = 0; i < 40; i++) {
    sleepSync(100);
    const pid = readWatcherPid();
    if (pid && isPidAlive(pid)) {
      console.log(JSON.stringify({ ok: true, started: true, pid }));
      return;
    }
  }

  // Last resort: record spawn pid (watcher also writes its own)
  try {
    fs.writeFileSync(watcherPidPath(), String(child.pid), "utf8");
  } catch {
    /* ignore */
  }
  console.log(JSON.stringify({ ok: true, started: true, pid: child.pid, pidSource: "spawn" }));
}

main();
