import fs from "node:fs";
import path from "node:path";
import { activityLogPath, screenshotsDir, dayDir, ensureDayDirs } from "./paths.mjs";
import { detectMediaHint } from "./foreground.mjs";
import { t } from "./i18n.mjs";

function readJsonl(logPath) {
  if (!fs.existsSync(logPath)) return [];
  return fs
    .readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

function contextKey(row) {
  return `${row.processName || ""}|${row.category || ""}`;
}

function isAmbient(row) {
  return row.category === "ambient";
}

function isShortInterruptCategory(row) {
  return ["im", "mail", "ambient"].includes(row.category) || row.mediaHint === true;
}

/**
 * Compress raw activity into sessions, then fold short interrupts back into neighbors.
 */
export function buildSessions(
  rows,
  {
    maxSessionMinutes = 15,
    minSessionSeconds = 8,
    shortInterruptSeconds = 90,
  } = {}
) {
  const usable = rows.filter((r) =>
    ["focus", "capture", "unchanged", "privacy"].includes(r.type)
  );
  if (!usable.length) return [];

  const maxGapMs = maxSessionMinutes * 60 * 1000;
  const sessions = [];
  let cur = null;

  function newSession(row, ts) {
    const mediaHint = row.mediaHint === true || detectMediaHint(row.title || "");
    return {
      start: ts,
      end: ts,
      category: row.category,
      processName: row.processName,
      titles: row.title ? [row.title] : [],
      screenshots: row.file ? [row.file] : [],
      privacy: row.type === "privacy" || row.privacy === true,
      mediaHint,
      ambient: isAmbient(row),
      interrupts: [],
      role: "primary",
    };
  }

  function flush() {
    if (!cur) return;
    const dur = (new Date(cur.end).getTime() - new Date(cur.start).getTime()) / 1000;
    if (dur >= minSessionSeconds || cur.screenshots.length) {
      cur.durationSeconds = Math.round(dur);
      sessions.push(cur);
    }
    cur = null;
  }

  for (const row of usable) {
    const ts = row.ts;
    const ck = contextKey(row);
    if (!cur) {
      cur = newSession(row, ts);
      continue;
    }

    const gap = new Date(ts).getTime() - new Date(cur.end).getTime();
    const same = ck === contextKey(cur);

    if (!same || gap > maxGapMs) {
      flush();
      cur = newSession(row, ts);
      continue;
    }

    cur.end = ts;
    if (row.title && !cur.titles.includes(row.title)) {
      cur.titles.push(row.title);
      if (cur.titles.length > 5) cur.titles = cur.titles.slice(0, 3).concat(cur.titles.slice(-2));
    }
    if (row.file && !cur.screenshots.includes(row.file)) cur.screenshots.push(row.file);
    if (row.type === "privacy" || row.privacy) cur.privacy = true;
    if (row.mediaHint || detectMediaHint(row.title || "")) cur.mediaHint = true;
    if (isAmbient(row)) cur.ambient = true;
  }
  flush();

  return foldShortInterrupts(sessions, shortInterruptSeconds);
}

/** Merge brief im/media/ambient blips into surrounding primary work. */
export function foldShortInterrupts(sessions, shortInterruptSeconds = 90) {
  if (sessions.length < 3) return sessions;
  const out = [];
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i];
    const prev = out[out.length - 1];
    const next = sessions[i + 1];
    const short = (s.durationSeconds || 0) <= shortInterruptSeconds;
    const interruptible = isShortInterruptCategory(s) || s.mediaHint || s.ambient;

    if (
      short &&
      interruptible &&
      prev &&
      next &&
      contextKey(prev) === contextKey(next) &&
      !prev.ambient
    ) {
      prev.interrupts.push({
        start: s.start,
        end: s.end,
        category: s.category,
        processName: s.processName,
        durationSeconds: s.durationSeconds,
        mediaHint: s.mediaHint,
        note: "short_interrupt",
      });
      prev.end = next.end;
      prev.durationSeconds = Math.round(
        (new Date(prev.end).getTime() - new Date(prev.start).getTime()) / 1000
      );
      for (const t of next.titles || []) {
        if (!prev.titles.includes(t)) prev.titles.push(t);
      }
      for (const f of next.screenshots || []) {
        if (!prev.screenshots.includes(f)) prev.screenshots.push(f);
      }
      if (next.privacy) prev.privacy = true;
      i += 1; // skip next; merged into prev
      continue;
    }
    out.push(s);
  }
  return out;
}

export function pickShotsFromSessions(sessions, shotDir, maxN = 12) {
  const exists = new Set(
    fs.existsSync(shotDir)
      ? fs.readdirSync(shotDir).filter((f) => /\.(jpg|jpeg|png)$/i.test(f))
      : []
  );
  const picked = [];
  const add = (f) => {
    if (f && exists.has(f) && !picked.includes(f)) picked.push(f);
  };

  const ranked = [...sessions]
    .filter((s) => !s.ambient)
    .sort((a, b) => (b.durationSeconds || 0) - (a.durationSeconds || 0));

  // First cover distinct work categories; a single long browser/editor session
  // should not crowd communication, meetings, office work, etc. out of the sample.
  const coveredCategories = new Set();
  for (const s of ranked) {
    if (picked.length >= maxN) break;
    if (!s.screenshots?.length || coveredCategories.has(s.category)) continue;
    add(s.screenshots[Math.floor(s.screenshots.length / 2)]);
    coveredCategories.add(s.category);
  }

  // Then spread representatives across the whole day instead of consuming the
  // remaining budget from the morning forward.
  const chronological = [...ranked].sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
  );
  const timelineSlots = Math.max(0, maxN - picked.length);
  for (let i = 0; i < timelineSlots && chronological.length; i++) {
    const index =
      timelineSlots <= 1
        ? Math.floor((chronological.length - 1) / 2)
        : Math.round((i * (chronological.length - 1)) / (timelineSlots - 1));
    const s = chronological[index];
    if (s.screenshots?.length) add(s.screenshots[Math.floor(s.screenshots.length / 2)]);
  }

  // Finally add boundary evidence from the longest sessions.
  for (const s of ranked) {
    if (picked.length >= maxN) break;
    if (s.screenshots?.length) add(s.screenshots[0]);
    if (picked.length >= maxN) break;
    if (s.screenshots?.length > 1) add(s.screenshots.at(-1));
  }

  if (picked.length < maxN && exists.size) {
    const byHour = new Map();
    for (const f of [...exists].sort()) {
      const h = f.slice(0, 2);
      if (!byHour.has(h)) byHour.set(h, []);
      byHour.get(h).push(f);
    }
    for (const [, arr] of byHour) {
      if (picked.length >= maxN) break;
      add(arr[0]);
    }
  }

  return picked.slice(0, maxN).map((f) => path.join(shotDir, f));
}

function formatLocalTime(ts) {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return "??:??";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function sessionsToMarkdown(sessions, dateKey, locale = "zh-CN") {
  const lines = [
    `# ${t(locale, "sessions.title", { dateKey })}`,
    ``,
    `> ${t(locale, "sessions.neutralNote")}`,
    ``,
  ];
  if (!sessions.length) {
    lines.push(`_${t(locale, "sessions.empty")}_`);
    return lines.join("\n");
  }
  for (const s of sessions) {
    const mins = Math.max(1, Math.round((s.durationSeconds || 0) / 60));
    const title = (s.titles && s.titles[0]) || "";
    const tags = [];
    if (s.privacy) tags.push(t(locale, "sessions.tagPrivacy"));
    if (s.ambient) tags.push("ambient");
    if (s.mediaHint) tags.push("media?");
    if (s.interrupts?.length) {
      tags.push(t(locale, "sessions.tagInterrupt", { count: s.interrupts.length }));
    }
    if (s.screenshots?.length) {
      tags.push(t(locale, "sessions.tagImage", { count: s.screenshots.length }));
    }
    const tagStr = tags.length ? ` · ${tags.join(" · ")}` : "";
    lines.push(
      `- **${formatLocalTime(s.start)}–${formatLocalTime(s.end)}** (~${mins}m) · \`${s.category}\` / ${s.processName}${tagStr}`
    );
    if (title) {
      lines.push(`  - ${t(locale, "sessions.observation", { title: title.slice(0, 120) })}`);
    }
    if (s.interrupts?.length) {
      for (const ir of s.interrupts.slice(0, 5)) {
        lines.push(
          `  - ${t(locale, "sessions.shortInterrupt", {
            start: formatLocalTime(ir.start),
            end: formatLocalTime(ir.end),
            category: ir.category,
            seconds: ir.durationSeconds,
          })}`
        );
      }
    }
  }
  lines.push(``);
  lines.push(`## ${t(locale, "sessions.guideTitle")}`);
  lines.push(`- ${t(locale, "sessions.guideNote")}`);
  lines.push(``);
  return lines.join("\n");
}

export function writeDaySummary(dateKey, config = {}) {
  ensureDayDirs(dateKey);
  const rows = readJsonl(activityLogPath(dateKey)).map((r) => ({
    ...r,
    mediaHint: r.mediaHint === true || detectMediaHint(r.title || ""),
  }));
  const sessions = buildSessions(rows, {
    maxSessionMinutes: config.sessionMaxMinutes ?? 15,
    minSessionSeconds: config.dwellSeconds ?? 10,
    shortInterruptSeconds: config.shortInterruptSeconds ?? 90,
  });
  const shotDir = screenshotsDir(dateKey);
  const analyzeCandidates = pickShotsFromSessions(
    sessions,
    shotDir,
    config.maxAnalyzeShotsPerDay ?? 12
  );
  const summaryPath = path.join(dayDir(dateKey), "sessions.md");
  const jsonPath = path.join(dayDir(dateKey), "sessions.json");
  fs.writeFileSync(
    summaryPath,
    sessionsToMarkdown(sessions, dateKey, config.locale),
    "utf8"
  );
  fs.writeFileSync(
    jsonPath,
    JSON.stringify({ dateKey, locale: config.locale, sessions }, null, 2),
    "utf8"
  );

  const counts = {
    lines: rows.length,
    sessions: sessions.length,
    captures: rows.filter((r) => r.type === "capture").length,
    focus: rows.filter((r) => r.type === "focus").length,
    privacy: rows.filter((r) => r.type === "privacy").length,
    ambientSessions: sessions.filter((s) => s.ambient).length,
    mediaSessions: sessions.filter((s) => s.mediaHint).length,
    foldedInterrupts: sessions.reduce((n, s) => n + (s.interrupts?.length || 0), 0),
  };

  return {
    summaryPath,
    jsonPath,
    sessions,
    analyzeCandidates,
    counts,
  };
}
