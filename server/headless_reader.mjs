#!/usr/bin/env node
// Hivemind Hidden Antigravity Reader (Google-only: G-Opus + Gemini).
// Cross-platform (Windows/macOS/Linux): zero desktop window, zero taskbar icon, zero personal browser profile contact.
// Claude & Fable are read directly from official Claude CLI files.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getConfigDir,
  getHeadlessProfileDir,
  getHeadlessLockPath,
  getBrowserUsageReadPath,
  getBrowserUsageWritePath,
  getProtocolReadPath,
  getSwarmStateReadPath,
  readJsonSafe,
} from "./paths.mjs";
import { findBrowserBinary } from "./platform_probe.mjs";
import { mergeAndSaveUsage, recordGoogleAttempt } from "./browser_bridge.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const READER_SCRIPT_PATH = path.join(HERE, "google_reader.js");
const LOCK_STALE_MS = 2 * 60_000;
const AUTO_FRESH_MS = 2 * 60_000;
const ATTEMPT_BACKOFF_MS = 2 * 60_000;
const ANTIGRAVITY_URL = "https://antigravity.google.com/remote";

let syncInFlight = null;
let activeHeadlessProc = null;

export function findBrowserExe() {
  return findBrowserBinary();
}

export function isHeadlessProfileReady() {
  try {
    return fs.existsSync(path.join(getHeadlessProfileDir(), "Default"));
  } catch {
    return false;
  }
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function acquireCrossProcessLock() {
  const lockPath = getHeadlessLockPath();
  fs.mkdirSync(getConfigDir(), { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockPath, "wx");
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }), "utf8");
      fs.closeSync(fd);
      return () => { try { fs.unlinkSync(lockPath); } catch { /* ignore */ } };
    } catch (err) {
      if (err?.code !== "EEXIST") return null;
      try {
        const info = JSON.parse(fs.readFileSync(lockPath, "utf8"));
        const age = Date.now() - Number(info?.at || 0);
        if (age > LOCK_STALE_MS || !isPidAlive(Number(info?.pid))) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        try { fs.unlinkSync(lockPath); } catch { /* ignore */ }
        continue;
      }
      return null;
    }
  }
  return null;
}

function isGoogleFresh(usagePath, maxAgeMs) {
  try {
    const j = readJsonSafe(usagePath, null);
    const ts = Number(j?.sources?.google || 0);
    return ts > 0 && (Date.now() - ts) < maxAgeMs;
  } catch {
    return false;
  }
}

function isAttemptBackedOff(usagePath, backoffMs) {
  try {
    const j = readJsonSafe(usagePath, null);
    const lastAttempt = Number(j?.last_attempt_at || 0);
    return lastAttempt > 0 && (Date.now() - lastAttempt) < backoffMs;
  } catch {
    return false;
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForCdp(port, timeoutMs = 12_000, isExited = () => false) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (isExited()) {
      throw new Error("Headless browser exited before CDP became ready");
    }
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`, { cache: "no-store" });
      if (res.ok) return await res.json();
    } catch { /* wait */ }
    await sleep(200);
  }
  throw new Error(`Headless browser CDP did not respond on 127.0.0.1:${port}`);
}

function createCdpClient(wsUrl, connectTimeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const connectTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch { /* ignore */ }
      reject(new Error(`CDP WebSocket connect timeout (${connectTimeoutMs}ms)`));
    }, connectTimeoutMs);
    const failAll = (err) => {
      for (const { reject: rej, timer } of pending.values()) {
        clearTimeout(timer);
        rej(err);
      }
      pending.clear();
    };
    ws.addEventListener("open", () => {
      clearTimeout(connectTimer);
      if (settled) {
        try { ws.close(); } catch { /* ignore */ }
        return;
      }
      settled = true;
      resolve({
        send(method, params = {}, timeoutMs = 20_000) {
          return new Promise((res, rej) => {
            const id = nextId++;
            const timer = setTimeout(() => { pending.delete(id); rej(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
            pending.set(id, { resolve: res, reject: rej, timer });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() { try { ws.close(); } catch { /* ignore */ } },
      });
    });
    ws.addEventListener("message", (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej, timer } = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(timer);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });
    ws.addEventListener("error", (err) => {
      clearTimeout(connectTimer);
      const e = new Error(`CDP WebSocket error: ${err?.message || "connection failed"}`);
      failAll(e);
      if (!settled) {
        settled = true;
        reject(e);
      }
    });
    ws.addEventListener("close", () => {
      clearTimeout(connectTimer);
      const e = new Error("CDP WebSocket closed");
      failAll(e);
      if (!settled) {
        settled = true;
        reject(e);
      }
    });
  });
}

function killProcessTree(pid) {
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 4000 });
    } else {
      try { process.kill(pid, "SIGTERM"); } catch { /* ignore */ }
    }
  } catch { /* already exited */ }
}

/**
 * User-initiated visible sign-in window for Antigravity ONLY (never opens automatically).
 */
export function openHeadlessLogin() {
  const exe = findBrowserExe();
  if (!exe) return { ok: false, error: "Chrome, Chromium, or Edge was not found on this machine." };
  const profileDir = getHeadlessProfileDir();
  fs.mkdirSync(profileDir, { recursive: true });
  const args = [
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1100,800",
    ANTIGRAVITY_URL,
  ];
  try {
    const child = spawn(exe, args, { detached: true, stdio: "ignore" });
    child.on("error", () => { /* non-fatal; avoid crashing MCP server */ });
    child.unref();
  } catch (err) {
    return { ok: false, error: err?.message || "Failed to launch login browser." };
  }
  return {
    ok: true,
    exe,
    profileDir,
    message: "Opened Antigravity sign-in window. Sign in once and close it — future refreshes run silently in the background.",
  };
}

export function shutdownHeadlessSync() {
  if (activeHeadlessProc?.pid) {
    killProcessTree(activeHeadlessProc.pid);
    activeHeadlessProc = null;
  }
}

function isPausedProtocol() {
  try {
    const p = readJsonSafe(getProtocolReadPath(), null);
    if (typeof p?.protocol === "string") {
      return p.protocol === "wind_down" || p.protocol === "end_now";
    }
    const j = readJsonSafe(getSwarmStateReadPath(), null);
    return j?.protocol === "wind_down" || j?.protocol === "end_now";
  } catch {
    return false;
  }
}

export function runHeadlessSync({ usagePath = null, allowUninitialized = false, timed = false } = {}) {
  if (syncInFlight) return syncInFlight;
  const readUsagePath = usagePath || getBrowserUsageReadPath();
  const writeUsagePath = usagePath || getBrowserUsageWritePath();

  syncInFlight = (async () => {
    if (timed && isPausedProtocol()) {
      return { ok: true, skipped: "paused_by_protocol" };
    }
    const exe = findBrowserExe();
    if (!exe) return { ok: false, reason: "browser_not_found" };
    const profileDir = getHeadlessProfileDir();
    if (!allowUninitialized && !isHeadlessProfileReady()) {
      return { ok: false, reason: "profile_not_initialized" };
    }
    if (timed && isGoogleFresh(readUsagePath, AUTO_FRESH_MS)) {
      return { ok: true, skipped: "fresh" };
    }
    if (timed && isAttemptBackedOff(readUsagePath, ATTEMPT_BACKOFF_MS)) {
      return { ok: true, skipped: "backoff" };
    }
    if (!fs.existsSync(READER_SCRIPT_PATH)) {
      return { ok: false, reason: "reader_script_missing" };
    }

    const releaseLock = acquireCrossProcessLock();
    if (!releaseLock) {
      return { ok: true, skipped: "locked_by_other_instance" };
    }

    // Stamp attempt timestamp before launching Chrome so failures back off cleanly.
    try { recordGoogleAttempt(null, writeUsagePath); } catch { /* non-fatal */ }

    const readerScript = fs.readFileSync(READER_SCRIPT_PATH, "utf8");
    fs.mkdirSync(profileDir, { recursive: true });
    let proc = null;
    let exited = false;
    let spawnErr = null;
    let browserClient = null;
    let pageClient = null;

    try {
      const port = await getFreePort();
      const args = [
        "--headless=new",
        "--disable-gpu",
        "--disable-extensions",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--mute-audio",
        "--window-size=1280,900",
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${port}`,
        "about:blank",
      ];

      proc = spawn(exe, args, { stdio: "ignore", windowsHide: true, detached: false });
      activeHeadlessProc = proc;
      proc.on("error", (err) => {
        spawnErr = err;
        exited = true;
      });
      proc.once("exit", () => { exited = true; });

      const ver = await waitForCdp(port, 25_000, () => exited);
      if (spawnErr) throw spawnErr;
      if (ver?.webSocketDebuggerUrl) {
        browserClient = await createCdpClient(ver.webSocketDebuggerUrl, 10_000).catch(() => null);
      }

      const createRes = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(ANTIGRAVITY_URL)}`, { method: "PUT" });
      if (!createRes.ok) throw new Error(`CDP /json/new failed (${createRes.status})`);
      const target = await createRes.json();
      if (!target.webSocketDebuggerUrl) throw new Error("Missing target WebSocket URL");

      pageClient = await createCdpClient(target.webSocketDebuggerUrl, 10_000);
      await pageClient.send("Page.enable");
      await pageClient.send("Runtime.enable");

      const loadDeadline = Date.now() + 14_000;
      while (Date.now() < loadDeadline) {
        try {
          const st = await pageClient.send("Runtime.evaluate", { expression: "document.readyState", returnByValue: true }, 4000);
          if (st?.result?.value === "complete") break;
        } catch { /* navigating */ }
        await sleep(300);
      }
      await sleep(1600);

      const evalRes = await pageClient.send("Runtime.evaluate", {
        expression: readerScript,
        awaitPromise: true,
        returnByValue: true,
      }, 22_000);

      const read = evalRes?.result?.value;
      if (!read || typeof read !== "object") {
        mergeAndSaveUsage({ google_status: "read_failed" }, writeUsagePath);
        return { ok: false, reason: "empty_reader_result" };
      }
      if (!read.ok) {
        mergeAndSaveUsage({ google_status: read.reason || "read_failed" }, writeUsagePath);
        return { ok: false, reason: read.reason || "read_failed" };
      }

      const saved = mergeAndSaveUsage(read, writeUsagePath);
      return {
        ok: saved.ok,
        partial: Boolean(read.partial),
        updatedProviders: saved.updatedCount || 0,
      };
    } catch (err) {
      const reason = err?.message || String(err);
      try { recordGoogleAttempt("sync_error", writeUsagePath); } catch { /* non-fatal */ }
      return { ok: false, reason };
    } finally {
      if (pageClient) pageClient.close();
      if (browserClient) {
        try { await browserClient.send("Browser.close", {}, 3000); } catch { /* ignore */ }
        browserClient.close();
      }
      if (proc && !exited) {
        for (let i = 0; i < 8 && !exited; i++) await sleep(200);
        if (!exited) killProcessTree(proc.pid);
      }
      if (activeHeadlessProc === proc) activeHeadlessProc = null;
      releaseLock();
    }
  })().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

function isSameEntrypoint(argv1, metaUrl) {
  if (!argv1) return false;
  const selfPath = fileURLToPath(metaUrl);
  try {
    const a = fs.realpathSync(argv1);
    const b = fs.realpathSync(selfPath);
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  } catch {
    const a = path.resolve(argv1);
    const b = path.resolve(selfPath);
    return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
  }
}

if (isSameEntrypoint(process.argv[1], import.meta.url)) {
  const mode = process.argv[2] || "sync";
  if (mode === "login") {
    console.log(JSON.stringify(openHeadlessLogin(), null, 2));
  } else {
    const res = await runHeadlessSync({ allowUninitialized: process.argv.includes("--force") });
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  }
}
