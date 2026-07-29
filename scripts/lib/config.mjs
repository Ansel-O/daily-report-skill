import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import {
  CONFIG_PATH,
  CONFIG_SAMPLE,
  STATE_PATH,
  SKILL_ROOT,
  TEMPLATE_PATH,
  TEMPLATE_WEEK_PATH,
  TEMPLATE_META_PATH,
  templateAssetPath,
  ensureDataDirs,
} from "./paths.mjs";
import {
  DEFAULT_LOCALE,
  normalizeLocale,
  requireLocale,
} from "./i18n.mjs";

const DEFAULTS = {
  locale: DEFAULT_LOCALE,
  intervalMinutes: 10,
  foregroundPollSeconds: 3,
  foregroundWatch: true,
  dwellSeconds: 10,
  shortInterruptSeconds: 90,
  eventScreenshot: true,
  eventScreenshotCooldownSeconds: 60,
  sessionMaxMinutes: 15,
  titleMode: "full",
  retentionDays: 30,
  imageFormat: "jpg",
  jpegQuality: 70,
  hashThreshold: 8,
  latestHourForce: true,
  maxAnalyzeShotsPerDay: 12,
  schedulerTaskName: "daily-report-capture",
};

export function ensureConfig({ locale } = {}) {
  ensureDataDirs();
  if (!fs.existsSync(CONFIG_PATH)) {
    const initial = JSON.parse(fs.readFileSync(CONFIG_SAMPLE, "utf8"));
    initial.locale = locale ? requireLocale(locale) : normalizeLocale(initial.locale);
    writeJsonAtomic(CONFIG_PATH, initial);
  } else if (locale) {
    const current = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
    const nextLocale = requireLocale(locale);
    if (normalizeLocale(current.locale) !== nextLocale) {
      current.locale = nextLocale;
      writeJsonAtomic(CONFIG_PATH, current);
    }
  }
  return readConfig();
}

function sourceHash(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function readTemplateMeta() {
  if (!fs.existsSync(TEMPLATE_META_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(TEMPLATE_META_PATH, "utf8"));
  } catch {
    return {};
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(tmp, filePath);
}

function ensureTemplate(kind, locale, userPath) {
  ensureDataDirs();
  const resolvedLocale = normalizeLocale(locale);
  let samplePath = templateAssetPath(resolvedLocale, kind);
  if (!fs.existsSync(samplePath)) {
    samplePath = templateAssetPath(DEFAULT_LOCALE, kind);
  }
  const meta = readTemplateMeta();
  if (fs.existsSync(userPath)) {
    return { path: userPath, created: false, noticePending: false, locale: resolvedLocale };
  }
  if (!fs.existsSync(samplePath)) {
    return { path: samplePath, created: false, noticePending: false };
  }
  fs.copyFileSync(samplePath, userPath);
  meta[kind] = {
    locale: resolvedLocale,
    source: path.relative(SKILL_ROOT, samplePath).replace(/\\/g, "/"),
    sourceVersion: 1,
    sourceHash: sourceHash(samplePath),
    createdAt: new Date().toISOString(),
    noticePending: true,
  };
  writeJsonAtomic(TEMPLATE_META_PATH, meta);
  return { path: userPath, created: true, noticePending: true, locale: resolvedLocale };
}

export function ensureDailyTemplate(locale = DEFAULT_LOCALE) {
  return ensureTemplate("daily", locale, TEMPLATE_PATH);
}

export function ensureWeekTemplate(locale = DEFAULT_LOCALE) {
  return ensureTemplate("weekly", locale, TEMPLATE_WEEK_PATH);
}

export function consumeTemplateNotice(kind) {
  const meta = readTemplateMeta();
  const item = meta[kind];
  if (!item?.noticePending) return false;
  item.noticePending = false;
  item.noticeShownAt = new Date().toISOString();
  writeJsonAtomic(TEMPLATE_META_PATH, meta);
  return true;
}

function readConfig() {
  const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8"));
  return { ...DEFAULTS, ...raw, locale: normalizeLocale(raw.locale) };
}

export function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) return ensureConfig();
  return readConfig();
}

export function loadState() {
  ensureDataDirs();
  if (!fs.existsSync(STATE_PATH)) {
    return {
      active: false,
      dateKey: null,
      privacyUntil: null,
      privacyManual: false,
      lastHash: null,
      lastCaptureAt: null,
      lastSavedAt: null,
      hourSaved: {},
    };
  }
  return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
}

export function saveState(state) {
  ensureDataDirs();
  writeJsonAtomic(STATE_PATH, state);
}

export function isPrivacyOn(state = loadState(), now = new Date()) {
  if (state.privacyManual) return true;
  if (state.privacyUntil) {
    return new Date(state.privacyUntil).getTime() > now.getTime();
  }
  return false;
}

export function appendJsonl(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, `${JSON.stringify(obj)}\n`, "utf8");
}
