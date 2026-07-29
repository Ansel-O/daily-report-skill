import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_ROOT = path.resolve(__dirname, "..", "..");
export const DATA_ROOT = path.join(SKILL_ROOT, "data");
export const ASSETS_ROOT = path.join(SKILL_ROOT, "assets");
export const TEMPLATE_ASSETS_ROOT = path.join(ASSETS_ROOT, "templates");
export const CONFIG_SAMPLE = path.join(SKILL_ROOT, "config.sample.json");
export const CONFIG_PATH = path.join(DATA_ROOT, "config.json");
export const STATE_PATH = path.join(DATA_ROOT, "state.json");
export const TEMPLATE_PATH = path.join(DATA_ROOT, "template.md");
export const TEMPLATE_WEEK_PATH = path.join(DATA_ROOT, "template-week.md");
export const TEMPLATE_META_PATH = path.join(DATA_ROOT, "template-meta.json");
export const WATCHER_HEALTH_PATH = path.join(DATA_ROOT, "watcher-health.json");
export const CAPTURE_LOCK_PATH = path.join(DATA_ROOT, "capture.lock");
export const REPORTS_DIR = path.join(DATA_ROOT, "reports");

export function templateAssetPath(locale, kind) {
  const fileName = kind === "weekly" ? "weekly.md" : "daily.md";
  return path.join(TEMPLATE_ASSETS_ROOT, locale, fileName);
}

export function ensureDataDirs() {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
}

export function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function dayDir(dateKey = todayKey()) {
  return path.join(DATA_ROOT, dateKey);
}

export function screenshotsDir(dateKey = todayKey()) {
  return path.join(dayDir(dateKey), "screenshots");
}

export function activityLogPath(dateKey = todayKey()) {
  return path.join(dayDir(dateKey), "activity.jsonl");
}

export function ensureDayDirs(dateKey = todayKey()) {
  ensureDataDirs();
  fs.mkdirSync(screenshotsDir(dateKey), { recursive: true });
  return dayDir(dateKey);
}
