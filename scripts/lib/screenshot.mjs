import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function runPs(script) {
  const wrapped = `$ProgressPreference = 'SilentlyContinue'\n${script}`;
  const encoded = Buffer.from(wrapped, "utf16le").toString("base64");
  return execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
    { encoding: "utf8", windowsHide: true, maxBuffer: 20 * 1024 * 1024 }
  ).trim();
}

/**
 * Capture primary monitor. Returns { filePath, hashHex, width, height }
 * hashHex: simple average-hash hex from 8x8 grayscale (via OS helpers).
 */
export function capturePrimaryScreenshot(outPath, { jpegQuality = 70 } = {}) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const platform = os.platform();

  if (platform === "win32") {
    return captureWindows(outPath, jpegQuality);
  }
  if (platform === "darwin") {
    return captureMac(outPath, jpegQuality);
  }
  throw new Error(`Unsupported platform: ${platform}. v0 supports win32 and darwin.`);
}

function captureWindows(outPath, jpegQuality) {
  const abs = path.resolve(outPath).replace(/'/g, "''");
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$screen = [System.Windows.Forms.Screen]::PrimaryScreen
$bounds = $screen.Bounds
$bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$g.Dispose()
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$ep = New-Object System.Drawing.Imaging.EncoderParameters 1
$ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality, [long]${jpegQuality})
$bmp.Save('${abs}', $codec, $ep)

# 8x8 average hash
$tiny = New-Object System.Drawing.Bitmap 8, 8
$gt = [System.Drawing.Graphics]::FromImage($tiny)
$gt.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
$gt.DrawImage($bmp, 0, 0, 8, 8)
$gt.Dispose()
$sum = 0
$vals = @()
for ($y=0; $y -lt 8; $y++) {
  for ($x=0; $x -lt 8; $x++) {
    $c = $tiny.GetPixel($x, $y)
    $gray = [int](0.299*$c.R + 0.587*$c.G + 0.114*$c.B)
    $vals += $gray
    $sum += $gray
  }
}
$avg = [int]($sum / 64)
$bits = ''
foreach ($v in $vals) { if ($v -ge $avg) { $bits += '1' } else { $bits += '0' } }
$tiny.Dispose()
$bmp.Dispose()
Write-Output ("HASHBITS=" + $bits)
Write-Output ("WIDTH=" + $bounds.Width)
Write-Output ("HEIGHT=" + $bounds.Height)
`;
  const out = runPs(script);
  const hash = (out.match(/HASHBITS=([01]{64})/) || [])[1];
  const width = Number((out.match(/WIDTH=(\d+)/) || [])[1] || 0);
  const height = Number((out.match(/HEIGHT=(\d+)/) || [])[1] || 0);
  if (!fs.existsSync(outPath)) {
    throw new Error("Windows screenshot failed: file not created");
  }
  return { filePath: outPath, hashHex: hash || null, width, height };
}

function captureMac(outPath, jpegQuality) {
  const tmpPng = `${outPath}.tmp.png`;
  execFileSync("screencapture", ["-m", "-x", tmpPng], { stdio: "pipe" });
  // Prefer sips to jpeg; keep png if conversion fails
  try {
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", String(jpegQuality), tmpPng, "--out", outPath], {
      stdio: "pipe",
    });
    fs.unlinkSync(tmpPng);
  } catch {
    fs.renameSync(tmpPng, outPath.replace(/\.jpg$/i, ".png"));
  }
  const hash = macAverageHash(outPath);
  return { filePath: outPath, hashHex: hash, width: 0, height: 0 };
}

function macAverageHash(imagePath) {
  const script = `
set img to POSIX file "${imagePath.replace(/"/g, '\\"')}"
-- fallback: empty hash if unavailable
return ""
`;
  try {
    // Use sips + Python if present for hash; else md5 of file as weak stand-in
    const py = `
from PIL import Image
import sys
im = Image.open(sys.argv[1]).convert('L').resize((8,8))
px = list(im.getdata())
avg = sum(px)/64
print(''.join('1' if p>=avg else '0' for p in px))
`;
    try {
      return execFileSync("python3", ["-c", py, imagePath], { encoding: "utf8" }).trim();
    } catch {
      const md5 = execFileSync("md5", ["-q", imagePath], { encoding: "utf8" }).trim();
      // expand to 64-bit-ish binary-looking string from hex (not perceptual, last resort)
      return Buffer.from(md5, "hex")
        .toString("binary")
        .split("")
        .map((c) => c.charCodeAt(0).toString(2).padStart(8, "0"))
        .join("")
        .slice(0, 64)
        .padEnd(64, "0");
    }
  } catch {
    return null;
  }
}

export function hammingBinary(a, b) {
  if (!a || !b || a.length !== b.length) return Number.POSITIVE_INFINITY;
  let d = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
  return d;
}

export function isScreenLocked() {
  if (os.platform() === "win32") {
    try {
      const out = runPs(`
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class L {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder lpClassName, int nMaxCount);
}
"@
$h = [L]::GetForegroundWindow()
$sb = New-Object System.Text.StringBuilder 256
[void][L]::GetClassName($h, $sb, $sb.Capacity)
$sb.ToString()
`);
      // Winlogon / LockApp common classes when locked-ish; also treat empty desktop carefully
      return /LockApp|LogonUI/i.test(out);
    } catch {
      return false;
    }
  }
  if (os.platform() === "darwin") {
    try {
      const out = execFileSync(
        "python3",
        [
          "-c",
          "import Quartz,sys; d=Quartz.CGSessionCopyCurrentDictionary(); sys.exit(0 if d.get('CGSSessionScreenIsLocked',0) else 1)",
        ],
        { stdio: "pipe" }
      );
      return true;
    } catch (e) {
      return e.status === 0;
    }
  }
  return false;
}
