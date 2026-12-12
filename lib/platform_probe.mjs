// Cross-platform binary detection for claude, codex, and Chromium/Chrome/Edge
// across win32, darwin, and linux. Never throws if binaries or directories are missing.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CACHE_TTL_MS = 30_000;
const MISSING_CLI_CACHE_TTL_MS = 5 * 60_000;
let cachedProbe = null;
let cachedAt = 0;

function fileExists(p) {
  if (!p || typeof p !== "string") return false;
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function findInPath(names, accept = () => true) {
  const cmd = process.platform === "win32" ? "where" : "which";
  for (const name of names) {
    try {
      const out = execFileSync(cmd, [name], {
        encoding: "utf8",
        timeout: 3000,
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      });
      for (const line of out.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed && fileExists(trimmed) && accept(trimmed)) return trimmed;
      }
    } catch {
      // not found in PATH
    }
  }
  return null;
}

function findNewestExe(rootDir, exeName, maxDepth = 5, visit = null) {
  if (!rootDir) return null;
  let best = null;
  const target = exeName.toLowerCase();
  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full, depth + 1);
      } else if (e.isFile() && e.name.toLowerCase() === target) {
        try {
          if (visit) { visit(full); continue; }
          const mt = fs.statSync(full).mtimeMs;
          if (!best || mt > best.mt) best = { full, mt };
        } catch { /* ignore */ }
      }
    }
  }
  walk(rootDir, 0);
  return best?.full || null;
}

function collectUnixExtraCandidates(home, binName) {
  const dirs = [
    path.join(home, ".volta", "bin"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".asdf", "shims"),
    path.join(home, ".local", "share", "mise", "shims"),
  ];
  if (process.env.NVM_BIN) dirs.unshift(process.env.NVM_BIN);
  const nvmVersionsDir = path.join(home, ".nvm", "versions", "node");
  try {
    const vers = fs.readdirSync(nvmVersionsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
      .reverse();
    for (const v of vers) {
      dirs.push(path.join(nvmVersionsDir, v, "bin"));
    }
  } catch { /* no nvm dir */ }
  return dirs.map((d) => path.join(d, binName));
}

export function findClaudeBinary() {
  if (fileExists(process.env.HIVEMIND_CLAUDE_PATH)) return path.resolve(process.env.HIVEMIND_CLAUDE_PATH);

  const home = os.homedir();
  if (process.platform === "win32") {
    const localApp = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
    const newest = findNewestExe(path.join(localApp, "Claude-Data"), "claude.exe", 5);
    if (newest) return newest;
    const candidates = [
      path.join(home, ".local", "bin", "claude.exe"),
      path.join(localApp, "Programs", "claude", "claude.exe"),
      path.join(home, ".claude", "local", "claude.exe"),
      path.join(appData, "npm", "claude.cmd"),
    ];
    for (const c of candidates) if (fileExists(c)) return c;
    return findInPath(["claude.exe", "claude.cmd"]);
  }

  const fromPath = findInPath(["claude"]);
  if (fromPath) return fromPath;

  const unixCandidates = [
    ...(process.platform === "darwin"
      ? ["/opt/homebrew/bin/claude", "/usr/local/bin/claude"]
      : ["/usr/local/bin/claude", "/usr/bin/claude"]),
    path.join(home, ".local", "bin", "claude"),
    path.join(home, ".claude", "local", "claude"),
    path.join(home, ".npm-global", "bin", "claude"),
    ...collectUnixExtraCandidates(home, "claude"),
  ];

  for (const c of unixCandidates) if (fileExists(c)) return c;
  return null;
}

// The sandbox copy lacks Codex's companion executables. Treat it as a
// last resort even if it occurs first in PATH or is the configured override.
export function findWindowsCodexBinary({
  home = os.homedir(),
  localApp = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"),
  appData = process.env.APPDATA || path.join(home, "AppData", "Roaming"),
  override = process.env.HIVEMIND_CODEX_PATH,
  search = findInPath,
} = {}) {
  const sandbox = candidate => /(?:^|[\\/])\.sandbox-bin[\\/]/i.test(candidate);
  // An explicit full binary is a user pin (also used by isolated runners).
  if (fileExists(override) && !sandbox(override)) return path.resolve(override);
  let best = null, fallback = null;
  const consider = candidate => {
    if (!candidate) return false;
    try {
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        if (sandbox(candidate)) fallback ??= candidate;
        else if (!best || stat.mtimeMs > best.time) best = { file: candidate, time: stat.mtimeMs };
      }
    } catch { /* missing, or removed during upgrade */ }
    return false; // keep enumerating PATH, including npm shims after an exe
  };
  consider(override);
  for (const dir of [path.join(localApp, "OpenAI", "Codex", "bin"), path.join(home, ".codex", "bin")]) {
    findNewestExe(dir, "codex.exe", 4, consider);
  }
  consider(path.join(appData, "npm", "codex.cmd"));
  consider(path.join(home, ".codex", "plugins", ".plugin-appserver", "codex.exe"));
  consider(path.join(home, ".codex", ".sandbox-bin", "codex.exe"));
  consider(search(["codex.exe", "codex.cmd"], consider));
  return best?.file ?? fallback;
}

export function findCodexBinary() {
  if (process.platform === "win32") return findWindowsCodexBinary();
  if (fileExists(process.env.HIVEMIND_CODEX_PATH)) return path.resolve(process.env.HIVEMIND_CODEX_PATH);

  const home = os.homedir();
  const fromPath = findInPath(["codex"]);
  if (fromPath) return fromPath;

  const unixCandidates = [
    ...(process.platform === "darwin"
      ? ["/opt/homebrew/bin/codex", "/usr/local/bin/codex"]
      : ["/usr/local/bin/codex", "/usr/bin/codex"]),
    path.join(home, ".local", "bin", "codex"),
    path.join(home, ".npm-global", "bin", "codex"),
    ...collectUnixExtraCandidates(home, "codex"),
  ];

  for (const c of unixCandidates) if (fileExists(c)) return c;
  return null;
}

export function findBrowserBinary() {
  if (fileExists(process.env.HIVEMIND_CHROME_PATH)) return path.resolve(process.env.HIVEMIND_CHROME_PATH);

  const home = os.homedir();
  if (process.platform === "win32") {
    const localApp = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    const prog = process.env.PROGRAMFILES || "C:\\Program Files";
    const prog86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
    const candidates = [
      path.join(prog, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(prog86, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(localApp, "Google", "Chrome", "Application", "chrome.exe"),
      path.join(prog86, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(prog, "Microsoft", "Edge", "Application", "msedge.exe"),
      path.join(localApp, "Chromium", "Application", "chrome.exe"),
    ];
    for (const c of candidates) if (fileExists(c)) return c;
    return findInPath(["chrome.exe", "msedge.exe", "chromium.exe"]);
  }

  if (process.platform === "darwin") {
    const candidates = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      path.join(home, "Applications", "Google Chrome.app", "Contents", "MacOS", "Google Chrome"),
    ];
    for (const c of candidates) if (fileExists(c)) return c;
    return findInPath(["google-chrome", "chromium"]);
  }

  const fromPath = findInPath([
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "microsoft-edge",
    "microsoft-edge-stable",
  ]);
  if (fromPath) return fromPath;

  const linuxCandidates = [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
    "/usr/bin/microsoft-edge",
  ];
  for (const c of linuxCandidates) if (fileExists(c)) return c;
  return null;
}

export function resolveCmdJsTarget(cmdPath) {
  if (!cmdPath || !/\.(cmd|bat)$/i.test(cmdPath)) return null;
  try {
    const st = fs.statSync(cmdPath);
    if (!st.isFile() || st.size > 32_768) return null;
    const content = fs.readFileSync(cmdPath, "utf8");
    const dir = path.dirname(cmdPath);
    const re = /"%(?:~dp0|dp0%?)\\?([^"\r\n]+?\.(?:m|c)?js)"/ig;
    let m;
    while ((m = re.exec(content)) !== null) {
      const candidate = path.resolve(dir, m[1].replace(/^[\\/]+/, ""));
      if (fileExists(candidate)) return candidate;
    }
  } catch { /* ignore */ }
  return null;
}

function quoteWinCmdArg(arg) {
  const s = String(arg ?? "");
  if (/[\r\n\0]/.test(s)) {
    throw new Error("Invalid control character in CLI argument");
  }
  if (s === "") return '""';
  const escaped = s
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, "$1$1")
    .replace(/%/g, "%%");
  return `"${escaped}"`;
}

/**
 * Cross-platform CLI spawner safe under Node 22+ Windows .cmd/.bat hardening.
 * Resolves npm .cmd shims to their JS entrypoint via process.execPath when possible,
 * else invokes cmd.exe /d /s /c with safely quoted arguments so spawn() never throws EINVAL.
 */
function cliInvocation(binPath, args) {
  if (!binPath || typeof binPath !== "string") {
    throw new Error("CLI binary path is required");
  }
  const argList = Array.isArray(args) ? args.map((a) => String(a)) : [];
  if (process.platform === "win32" && /\.(cmd|bat)$/i.test(binPath)) {
    const jsTarget = resolveCmdJsTarget(binPath);
    if (jsTarget) {
      return [process.execPath, [jsTarget, ...argList], {}];
    }
    const comspec = process.env.ComSpec || "cmd.exe";
    const cmdLine = [binPath, ...argList].map(quoteWinCmdArg).join(" ");
    return [comspec, ["/d", "/s", "/c", `"${cmdLine}"`], { windowsVerbatimArguments: true }];
  }
  return [binPath, argList, {}];
}

export function spawnCli(binPath, args = [], opts = {}) {
  const [executable, argv, platformOpts] = cliInvocation(binPath, args);
  return spawn(executable, argv, { windowsHide: true, ...opts, ...platformOpts });
}

export function execCliSync(binPath, args = [], opts = {}) {
  const [executable, argv, platformOpts] = cliInvocation(binPath, args);
  return execFileSync(executable, argv, { windowsHide: true, ...opts, ...platformOpts });
}

export function clearProbeCache() {
  cachedProbe = null;
  cachedAt = 0;
}

export function probePlatform({ force = false } = {}) {
  const now = Date.now();
  if (!force && cachedProbe) {
    const anyMissing = !cachedProbe.claude?.installed || !cachedProbe.codex?.installed;
    const ttl = anyMissing ? MISSING_CLI_CACHE_TTL_MS : CACHE_TTL_MS;
    if (now - cachedAt < ttl) return cachedProbe;
  }
  const claudePath = findClaudeBinary();
  const codexPath = findCodexBinary();
  const browserPath = findBrowserBinary();
  cachedProbe = {
    os: process.platform,
    claude: { installed: Boolean(claudePath), path: claudePath || null },
    codex: { installed: Boolean(codexPath), path: codexPath || null },
    browser: { installed: Boolean(browserPath), path: browserPath || null },
  };
  cachedAt = now;
  return cachedProbe;
}
