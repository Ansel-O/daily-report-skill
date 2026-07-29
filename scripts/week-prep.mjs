import fs from "node:fs";
import path from "node:path";
import {
  ensureDataDirs,
  REPORTS_DIR,
  DATA_ROOT,
  TEMPLATE_WEEK_PATH,
  templateAssetPath,
  todayKey,
} from "./lib/paths.mjs";
import {
  ensureConfig,
  ensureWeekTemplate,
  consumeTemplateNotice,
} from "./lib/config.mjs";
import { t } from "./lib/i18n.mjs";

/** Monday-start week containing `anchor` (local time). */
function weekRange(anchor = new Date()) {
  const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
  const day = d.getDay(); // 0 Sun .. 6 Sat
  const offsetToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setDate(d.getDate() + offsetToMon);
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);
  return { start: mon, end: sun };
}

function toKey(d) {
  return todayKey(d);
}

function eachDateKey(start, end) {
  const keys = [];
  const cur = new Date(start);
  while (cur <= end) {
    keys.push(toKey(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return keys;
}

function main() {
  ensureDataDirs();
  const config = ensureConfig();
  const weekTemplate = ensureWeekTemplate(config.locale);
  const firstUseNotice = consumeTemplateNotice("weekly");
  const args = process.argv.slice(2);
  let anchor = new Date();
  // optional: --date 2026-07-23 or --week 2026-07-21 (any day in week)
  const dateIdx = args.indexOf("--date");
  if (dateIdx >= 0 && args[dateIdx + 1]) {
    const [y, m, d] = args[dateIdx + 1].split("-").map(Number);
    anchor = new Date(y, m - 1, d);
  }

  const { start, end } = weekRange(anchor);
  const keys = eachDateKey(start, end);
  const weekLabel = `${toKey(start)} ~ ${toKey(end)}`;
  const found = [];
  const missing = [];

  for (const key of keys) {
    const p = path.join(REPORTS_DIR, `${key}.md`);
    if (fs.existsSync(p)) found.push({ dateKey: key, path: p });
    else missing.push(key);
  }

  const bundlePath = path.join(DATA_ROOT, "week-bundles", `${toKey(start)}_week.md`);
  fs.mkdirSync(path.dirname(bundlePath), { recursive: true });

  const parts = [
    `# ${t(config.locale, "week.bundleTitle", { weekLabel })}`,
    ``,
    `> ${t(config.locale, "week.bundleNote")}`,
    ``,
  ];

  for (const key of keys) {
    const hit = found.find((f) => f.dateKey === key);
    parts.push(`## ${key}`);
    parts.push(``);
    if (hit) {
      parts.push(fs.readFileSync(hit.path, "utf8").trim());
    } else {
      parts.push(`_${t(config.locale, "week.missingDaily")}_`);
    }
    parts.push(``);
    parts.push(`---`);
    parts.push(``);
  }

  fs.writeFileSync(bundlePath, parts.join("\n"), "utf8");

  const template = fs.existsSync(TEMPLATE_WEEK_PATH)
    ? TEMPLATE_WEEK_PATH
    : templateAssetPath(config.locale, "weekly");
  const outPath = path.join(DATA_ROOT, "reports", `week-${toKey(start)}.md`);

  console.log(
    JSON.stringify(
      {
        ok: true,
        locale: config.locale,
        weekLabel,
        weekStart: toKey(start),
        weekEnd: toKey(end),
        dailyFound: found,
        dailyMissing: missing,
        bundlePath,
        template,
        hasWeekTemplate: fs.existsSync(TEMPLATE_WEEK_PATH),
        templateCreated: weekTemplate.created,
        templateNotice: firstUseNotice
          ? t(config.locale, "week.templateCreated", { path: TEMPLATE_WEEK_PATH })
          : null,
        reportPath: outPath,
        next: [
          t(config.locale, "week.next.customTemplate"),
          t(config.locale, "week.next.readBundle"),
          t(config.locale, "week.next.draft"),
          t(config.locale, "week.next.finalize"),
        ],
      },
      null,
      2
    )
  );
}

main();
