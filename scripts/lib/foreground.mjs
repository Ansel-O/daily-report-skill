import fs from "node:fs";
import { execFileSync, spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DATA_ROOT, SKILL_ROOT, ensureDataDirs } from "./paths.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const FALLBACK_RULES = [
  { category: "ambient", patterns: [/cloudmusic/i, /spotify/i, /qqmusic/i, /kugou/i, /kuwo/i, /itunes/i, /music/i, /vlc/i, /foobar/i] },
  { category: "editor", patterns: [/code/i, /cursor/i, /devenv/i, /idea/i, /webstorm/i, /sublime/i, /notepad\+\+/i, /vim/i, /emacs/i, /zed/i, /codex/i] },
  { category: "terminal", patterns: [/windows.?terminal/i, /wt\.exe/i, /powershell/i, /pwsh/i, /cmd\.exe/i, /iterm/i, /terminal/i, /alacritty/i, /hyper/i] },
  { category: "browser", patterns: [/chrome/i, /msedge/i, /firefox/i, /safari/i, /brave/i, /opera/i, /arc/i] },
  { category: "im", patterns: [/dingtalk|钉钉/i, /wechat|weixin|微信/i, /feishu|lark|飞书/i, /slack/i, /teams/i, /discord/i, /telegram/i, /qq/i] },
  { category: "mail", patterns: [/outlook/i, /mail/i, /thunderbird/i] },
  { category: "meeting", patterns: [/zoom/i, /tencentmeeting|wemeet/i, /webex/i, /teams/i] },
  { category: "design", patterns: [/figma/i, /photoshop|illustrator/i, /sketch/i, /canva/i] },
  { category: "office", patterns: [/winword|excel|powerpnt|wps|pages|numbers|keynote|onenote/i] },
];

const DEFAULT_MEDIA_HOSTS = [/youtube/i, /youtu\.be/i, /bilibili/i, /youku/i, /iqiyi/i, /netflix/i];
let categoryCache = { key: null, value: null };

function categoriesPaths() {
  return {
    user: path.join(DATA_ROOT, "categories.json"),
    sample: path.join(SKILL_ROOT, "categories.sample.json"),
  };
}

function loadCategoryConfig() {
  ensureDataDirs();
  const { user, sample } = categoriesPaths();
  if (!fs.existsSync(user) && fs.existsSync(sample)) {
    try {
      fs.copyFileSync(sample, user);
    } catch {
      /* ignore */
    }
  }
  const key = [sample, user]
    .map((p) => {
      try {
        return `${p}:${fs.statSync(p).mtimeMs}`;
      } catch {
        return `${p}:missing`;
      }
    })
    .join("|");
  if (categoryCache.key === key) return categoryCache.value;

  let base = null;
  let custom = null;
  try {
    if (fs.existsSync(sample)) base = JSON.parse(fs.readFileSync(sample, "utf8"));
  } catch {
    base = null;
  }
  try {
    if (fs.existsSync(user)) custom = JSON.parse(fs.readFileSync(user, "utf8"));
  } catch {
    custom = null;
  }
  const value = base || custom ? { ...(base || {}), ...(custom || {}) } : null;
  categoryCache = { key, value };
  return value;
}

function rulesFromConfig(cfg) {
  if (!cfg || typeof cfg !== "object") return FALLBACK_RULES;
  const rules = [];
  for (const [category, names] of Object.entries(cfg)) {
    if (category === "mediaHosts" || !Array.isArray(names)) continue;
    const patterns = names.map((n) => new RegExp(String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    rules.push({ category, patterns });
  }
  return rules.length ? rules : FALLBACK_RULES;
}

function mediaHostPatterns(cfg) {
  if (Array.isArray(cfg?.mediaHosts)) {
    return cfg.mediaHosts.map((n) => new RegExp(String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
  }
  return DEFAULT_MEDIA_HOSTS;
}

export function categorizeApp(processName = "", title = "") {
  const cfg = loadCategoryConfig();
  const rules = rulesFromConfig(cfg);
  for (const rule of rules) {
    if (rule.patterns.some((p) => p.test(processName))) return rule.category;
  }
  for (const rule of rules) {
    if (rule.patterns.some((p) => p.test(title))) return rule.category;
  }
  return "other";
}

export function detectMediaHint(title = "") {
  const cfg = loadCategoryConfig();
  const hosts = mediaHostPatterns(cfg);
  return hosts.some((p) => p.test(title));
}

export function isAmbientCategory(category = "") {
  return category === "ambient";
}

/** Skip our own capture/watch consoles so they don't pollute logs/screenshots. */
export function isCaptureNoise(fg = {}) {
  const proc = fg.processName || "";
  const title = fg.title || "";
  const blob = `${proc} ${title}`;
  if (/capture\.mjs|watch-foreground\.mjs|ensure-watcher\.mjs|run-capture-hidden\.vbs|run-watcher-hidden\.vbs/i.test(blob)) return true;
  if (/^(wscript|cscript)$/i.test(proc)) return true;
  if (/^(node|cmd)$/i.test(proc) && /daily-report|capture\.mjs|watch-foreground/i.test(blob)) {
    return true;
  }
  return false;
}

function runPs(script) {
  const wrapped = `$ProgressPreference = 'SilentlyContinue'\n[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n${script}`;
  const encoded = Buffer.from(wrapped, "utf16le").toString("base64");
  return execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    { encoding: "buffer", windowsHide: true }
  );
}

function foregroundWindowsScript(persistent = false) {
  const readOnce = `
$h = [FG]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 1024
[void][FG]::GetWindowText($h, $sb, $sb.Capacity)
$procId = [uint32]0
[void][FG]::GetWindowThreadProcessId($h, [ref]$procId)
$name = ''
try { $name = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch {}
$utf8 = New-Object System.Text.UTF8Encoding $false
$titleB64 = [Convert]::ToBase64String($utf8.GetBytes($sb.ToString()))
$procB64 = [Convert]::ToBase64String($utf8.GetBytes($name))
Write-Output ("FGB64=" + $procB64 + "|" + $titleB64)
`;
  return `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class FG {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
}
"@
${persistent ? `while ([Console]::In.ReadLine() -ne $null) {${readOnce}}` : readOnce}
`;
}

function decodePsOutput(buf) {
  const utf8 = buf.toString("utf8").replace(/^\uFEFF/, "");
  if (!/\uFFFD/.test(utf8) && !/Ã.|Â./.test(utf8)) return utf8.trim();
  try {
    return new TextDecoder("gbk").decode(buf).trim();
  } catch {
    return utf8.trim();
  }
}

export function getForegroundApp() {
  const platform = os.platform();
  if (platform === "win32") return getForegroundWindows();
  if (platform === "darwin") return getForegroundMac();
  return { processName: "unknown", title: "", category: "other", mediaHint: false };
}

/**
 * Watcher-oriented reader. Windows keeps one hidden PowerShell process so Add-Type
 * is paid once; capture.mjs keeps using the one-shot API because it runs rarely.
 */
export function createForegroundReader({ timeoutMs = 2500 } = {}) {
  if (os.platform() !== "win32") {
    return {
      get: async () => getForegroundApp(),
      close() {},
      get pid() {
        return null;
      },
    };
  }

  let child = null;
  let buffer = "";
  let pending = null;

  const finish = (value) => {
    if (!pending) return;
    clearTimeout(pending.timer);
    const resolve = pending.resolve;
    pending = null;
    resolve(value);
  };

  const stopChild = () => {
    const current = child;
    child = null;
    buffer = "";
    if (current && !current.killed) {
      try {
        current.kill();
      } catch {
        /* already gone */
      }
    }
  };

  const fail = () => {
    finish(packFg("unknown", ""));
    stopChild();
  };

  const onLine = (line) => {
    const match = line.match(/^FGB64=([^|]*)\|(.*)$/);
    if (!match) return;
    finish(packFg(b64ToUtf8(match[1]) || "unknown", b64ToUtf8(match[2])));
  };

  const startChild = () => {
    if (child && !child.killed) return;
    const wrapped = `$ProgressPreference = 'SilentlyContinue'\n[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n${foregroundWindowsScript(true)}`;
    const encoded = Buffer.from(wrapped, "utf16le").toString("base64");
    child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }
    );
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) onLine(line.trim());
    });
    child.once("error", fail);
    child.once("exit", fail);
  };

  return {
    get() {
      if (pending) return Promise.resolve(packFg("unknown", ""));
      startChild();
      return new Promise((resolve) => {
        const timer = setTimeout(fail, timeoutMs);
        pending = { resolve, timer };
        try {
          child.stdin.write("GET\n");
        } catch {
          fail();
        }
      });
    },
    close() {
      finish(packFg("unknown", ""));
      stopChild();
    },
    get pid() {
      return child?.pid ?? null;
    },
  };
}

function b64ToUtf8(b64) {
  if (!b64) return "";
  try {
    return Buffer.from(b64, "base64").toString("utf8");
  } catch {
    return "";
  }
}

function packFg(processName, title) {
  const category = categorizeApp(processName, title);
  return {
    processName,
    title,
    category,
    mediaHint: detectMediaHint(title),
  };
}

function getForegroundWindows() {
  try {
    const raw = decodePsOutput(runPs(foregroundWindowsScript(false)));
    const match = raw.match(/FGB64=([^|]*)\|(.*)/);
    const processName = b64ToUtf8(match?.[1]) || "unknown";
    const title = b64ToUtf8(match?.[2]);
    return packFg(processName, title);
  } catch {
    return packFg("unknown", "");
  }
}

function getForegroundMac() {
  try {
    const script = `
tell application "System Events"
  set p to first application process whose frontmost is true
  set n to name of p
  set t to ""
  try
    set t to name of front window of p
  end try
  return n & tab & t
end tell`;
    const out = execFileSync("osascript", ["-e", script], { encoding: "utf8" }).trim();
    const [processName, title = ""] = out.split("\t");
    return packFg(processName || "unknown", title);
  } catch {
    return packFg("unknown", "");
  }
}
