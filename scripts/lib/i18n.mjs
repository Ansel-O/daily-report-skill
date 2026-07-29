import zhCN from "./locales/zh-CN.mjs";
import zhTW from "./locales/zh-TW.mjs";
import en from "./locales/en.mjs";

export const DEFAULT_LOCALE = "zh-CN";
export const SUPPORTED_LOCALES = ["zh-CN", "zh-TW", "en"];

const CATALOGS = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  en,
};

const ALIASES = new Map([
  ["zh-cn", "zh-CN"],
  ["zh-hans", "zh-CN"],
  ["zh", "zh-CN"],
  ["cn", "zh-CN"],
  ["简体", "zh-CN"],
  ["簡體", "zh-CN"],
  ["zh-tw", "zh-TW"],
  ["zh-hant", "zh-TW"],
  ["tw", "zh-TW"],
  ["繁体", "zh-TW"],
  ["繁體", "zh-TW"],
  ["en", "en"],
  ["en-us", "en"],
  ["en-gb", "en"],
  ["english", "en"],
]);

export function normalizeLocale(value, fallback = DEFAULT_LOCALE) {
  if (!value) return fallback;
  return ALIASES.get(String(value).trim().toLowerCase()) || fallback;
}

export function requireLocale(value) {
  const raw = String(value || "").trim();
  const locale = ALIASES.get(raw.toLowerCase());
  if (!locale) {
    throw new Error(`Unsupported locale: ${raw}. Expected one of ${SUPPORTED_LOCALES.join(", ")}`);
  }
  return locale;
}

export function catalogFor(locale) {
  return CATALOGS[normalizeLocale(locale)] || CATALOGS[DEFAULT_LOCALE];
}

export function t(locale, key, vars = {}) {
  const catalog = catalogFor(locale);
  const fallback = CATALOGS[DEFAULT_LOCALE];
  const template = catalog[key] ?? fallback[key] ?? key;
  return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (match, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
  );
}
