// Project manager & hive.md store for Hivemind v1.0.
// - Manages projects.json (activePath, recent, trustedProjects)
// - Native OS folder picker (win32 PowerShell, darwin osascript, linux zenity/kdialog)
// - Auto-creates clean starter hive.md; auto-detects planned.md without EVER writing to planned.md
// - Parses Plan File, Benchmarks, Custom Commands, Queen Notes, and active wave checkboxes
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getProjectsPath, readJsonSafe, writeJsonAtomic, writeTextAtomic } from "./paths.mjs";

const execFileAsync = promisify(execFile);
const MAX_RECENT = 20;
const PLAN_FILE_RE = /^[\w .\/\\-]{1,120}\.md$/;

function normalizeKey(p) {
  const resolved = path.resolve(String(p || ""));
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function emptyProjectsStore() {
  return {
    schemaVersion: 1,
    activePath: null,
    recent: [],
    trustedProjects: {},
  };
}

function readProjectsRaw() {
  const j = readJsonSafe(getProjectsPath(), null);
  if (!j || typeof j !== "object") return emptyProjectsStore();
  return {
    schemaVersion: 1,
    activePath: typeof j.activePath === "string" && j.activePath.trim() ? path.resolve(j.activePath) : null,
    recent: Array.isArray(j.recent) ? j.recent.filter((x) => typeof x === "string" && x.trim()).map((x) => path.resolve(x)) : [],
    trustedProjects: j.trustedProjects && typeof j.trustedProjects === "object" && !Array.isArray(j.trustedProjects) ? { ...j.trustedProjects } : {},
  };
}

function writeProjectsRaw(store) {
  writeJsonAtomic(getProjectsPath(), store);
  return store;
}

function assertValidDirectory(folderPath) {
  if (!folderPath || typeof folderPath !== "string" || !folderPath.trim()) {
    throw new Error("Project folder path is required.");
  }
  const resolved = path.resolve(folderPath.trim());
  let st;
  try {
    st = fs.statSync(resolved);
  } catch {
    throw new Error(`Project folder does not exist: ${resolved}`);
  }
  if (!st.isDirectory()) {
    throw new Error(`Path is not a directory: ${resolved}`);
  }
  return resolved;
}

function buildStarterHiveMd(folderName, hasPlanned) {
  const planFile = hasPlanned ? "planned.md" : "hive.md";
  const lines = [
    `# Hivemind Project — ${folderName}`,
    "",
    `- **Project Name:** ${folderName}`,
    `- **Plan File:** ${planFile}`,
    "",
    "## Benchmarks",
    "- Keep builds green with zero regressions",
    "- Verify changed code paths with automated tests",
    "",
    "## Custom Commands",
    "<!-- Commands listed here require one-time user trust approval in Hivemind before agents run them. -->",
    "- Test:",
    "- Build:",
    "",
    "## Model Overrides",
    "- Default Worker Effort: inherit",
    "- Codex Lightning: inherit",
    "",
    "## Queen Notes",
    "- Add architecture decisions, constraints, and review checklists here.",
    "",
  ];
  if (!hasPlanned) {
    lines.push(
      "## Wave 1 — Getting Started (ACTIVE)",
      "- [ ] Outline your first tasks here (or point Plan File to planned.md)",
      "",
    );
  }
  return lines.join("\n");
}

function extractSectionLines(md, headingName) {
  const lines = String(md || "").split(/\r?\n/);
  const re = new RegExp(`^##\\s+${headingName}\\s*$`, "i");
  const out = [];
  let active = false;
  for (const line of lines) {
    if (/^#{1,2}\s/.test(line)) {
      active = re.test(line.trim());
      continue;
    }
    if (!active) continue;
    const trimmed = line.trim();
    if (!trimmed || /^<!--.*-->$/.test(trimmed)) continue;
    out.push(trimmed);
  }
  return out;
}

function stripBullet(line) {
  return String(line || "").replace(/^(?:[-*+]|\d+[.)])\s+/, "").trim();
}

function sanitizeProjectName(raw, fallbackName) {
  const clean = String(raw || "")
    .replace(/[\r\n\t\x00-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return clean || fallbackName;
}

function isPathInsideRoot(rootDir, targetPath) {
  let realRoot;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    realRoot = path.resolve(rootDir);
  }
  let realTarget;
  try {
    realTarget = fs.realpathSync(targetPath);
  } catch {
    // Target file may not exist yet; resolve realpath of nearest existing ancestor + remainder
    const relFromResolved = path.relative(path.resolve(rootDir), path.resolve(targetPath));
    if (relFromResolved.startsWith("..") || path.isAbsolute(relFromResolved)) return false;
    let cur = path.dirname(path.resolve(targetPath));
    const tail = [path.basename(targetPath)];
    while (cur && cur !== path.dirname(cur)) {
      if (fs.existsSync(cur)) {
        try {
          realTarget = path.join(fs.realpathSync(cur), ...tail.reverse());
        } catch {
          return false;
        }
        break;
      }
      tail.push(path.basename(cur));
      cur = path.dirname(cur);
    }
    if (!realTarget) realTarget = path.resolve(targetPath);
  }
  const cmpRoot = process.platform === "win32" ? realRoot.toLowerCase() : realRoot;
  const cmpTarget = process.platform === "win32" ? realTarget.toLowerCase() : realTarget;
  const rel = path.relative(cmpRoot, cmpTarget);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

export function validatePlanFileName(rawPlanFile, folderPath) {
  const cleaned = String(rawPlanFile || "").trim().replace(/^`|`$/g, "");
  if (!cleaned) return { ok: false, reason: "Plan File is empty" };
  if (!PLAN_FILE_RE.test(cleaned)) {
    return { ok: false, reason: "Plan File must match /^[\\w .\\/\\\\-]{1,120}\\.md$/" };
  }
  if (cleaned.includes("..") || path.isAbsolute(cleaned) || /^[\\/]/.test(cleaned)) {
    return { ok: false, reason: "Plan File must be a relative path inside the project folder" };
  }
  const root = path.resolve(folderPath);
  const candidate = path.resolve(root, cleaned);
  if (!isPathInsideRoot(root, candidate)) {
    return { ok: false, reason: "Plan File escapes the project folder" };
  }
  return { ok: true, planFile: cleaned, resolvedPath: candidate };
}

export function hashCustomCommands(customCommands) {
  const normalized = (Array.isArray(customCommands) ? customCommands : [])
    .map((c) => String(c || "").trim())
    .filter(Boolean)
    .join("\n");
  return crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
}

function isProjectCommandsTrusted(store, key, commandsHash) {
  const entry = store?.trustedProjects?.[key];
  if (!entry || typeof entry !== "object") return false;
  return entry.trusted === true && typeof entry.commandsHash === "string" && entry.commandsHash === commandsHash;
}

export function parseHiveMd(md, folderPath, hasPlanned = false) {
  const text = String(md || "").replace(/^\uFEFF/, "");
  const fallbackName = sanitizeProjectName(path.basename(path.resolve(folderPath)), "project");
  const nameMatch = text.match(/^\s*[-*]\s+\*\*Project Name:\*\*\s*(.+)$/im);
  const planMatch = text.match(/^\s*[-*]\s+\*\*Plan File:\*\*\s*(.+)$/im);

  const name = sanitizeProjectName(nameMatch?.[1], fallbackName);
  const defaultPlan = hasPlanned ? "planned.md" : "hive.md";
  const rawPlanFile = (planMatch?.[1] || defaultPlan).trim().replace(/^`|`$/g, "");
  const validatedPlan = validatePlanFileName(rawPlanFile, folderPath);
  const planFile = validatedPlan.ok ? validatedPlan.planFile : defaultPlan;

  const benchmarks = extractSectionLines(text, "Benchmarks")
    .map(stripBullet)
    .filter((item) => item && item !== "(none)");

  const customCommands = extractSectionLines(text, "Custom Commands")
    .map(stripBullet)
    .filter((line) => {
      const m = /^([^:]+):\s*(.*)$/.exec(line);
      if (m) return Boolean(m[2].trim());
      return Boolean(line);
    });

  const queenNotes = extractSectionLines(text, "Queen Notes")
    .map(stripBullet)
    .filter(Boolean);

  const modelOverrides = extractSectionLines(text, "Model Overrides")
    .map(stripBullet)
    .filter(Boolean);

  return {
    name,
    planFile,
    benchmarks,
    customCommands,
    commandsHash: hashCustomCommands(customCommands),
    queenNotes,
    modelOverrides,
  };
}

/**
 * Parse active wave and checkbox progress from a markdown plan file (planned.md or hive.md).
 * Prefers a "## Wave ..." section tagged ACTIVE that still has unchecked items, else the first
 * open wave. If no "## Wave ..." headers exist, falls back to counting all markdown checkboxes.
 */
export function parsePlanWave(md) {
  const lines = String(md || "").split(/\r?\n/);
  const waves = [];
  let cur = null;
  let globalDone = 0;
  let globalTotal = 0;

  for (const line of lines) {
    const h = /^##\s+(Wave\b.*)$/i.exec(line);
    if (h) {
      cur = { header: h[1].trim(), done: 0, total: 0 };
      waves.push(cur);
      continue;
    }
    if (/^#{1,2}\s/.test(line)) {
      cur = null;
      continue;
    }
    const m = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/.exec(line);
    if (!m) continue;
    globalTotal++;
    if (m[1] !== " ") globalDone++;
    if (cur) {
      cur.total++;
      if (m[1] !== " ") cur.done++;
    }
  }

  if (waves.length === 0) {
    return {
      ok: true,
      allDone: globalTotal > 0 && globalDone === globalTotal,
      header: null,
      title: null,
      done: globalDone,
      total: globalTotal,
      waves: 0,
      openTasks: Math.max(0, globalTotal - globalDone),
    };
  }

  const open = waves.filter((w) => w.done < w.total);
  const pick = open.find((w) => /\bACTIVE\b/.test(w.header)) || open[0] || null;
  const openTasks = waves.reduce((sum, w) => sum + Math.max(0, w.total - w.done), 0);
  if (!pick) {
    return {
      ok: true,
      allDone: globalTotal > 0 && globalDone === globalTotal,
      header: null,
      title: null,
      done: globalDone,
      total: globalTotal,
      waves: waves.length,
      openTasks: 0,
    };
  }
  const title = pick.header.replace(/\s*\*\(.*?\)\*\s*$/, "").replace(/\s*\(ACTIVE\)\s*$/i, "").replace(/`/g, "").trim();
  return {
    ok: true,
    allDone: false,
    header: pick.header,
    title,
    done: pick.done,
    total: pick.total,
    waves: waves.length,
    openTasks,
  };
}

export function resolvePlanFilePath(folderPath, planFile) {
  const root = path.resolve(folderPath);
  const check = validatePlanFileName(planFile || "hive.md", root);
  if (!check.ok) {
    return path.join(root, "hive.md");
  }
  return check.resolvedPath;
}

/**
 * Strictly read-only loader for <folderPath>/hive.md. Never creates or modifies files on disk.
 */
export function readHiveMdReadOnly(folderPath) {
  const resolved = assertValidDirectory(folderPath);
  const hiveMdPath = path.join(resolved, "hive.md");
  const plannedPath = path.join(resolved, "planned.md");
  const hasPlanned = fs.existsSync(plannedPath);
  const exists = fs.existsSync(hiveMdPath);

  const raw = exists ? fs.readFileSync(hiveMdPath, "utf8") : "";
  const parsed = parseHiveMd(raw, resolved, hasPlanned);
  return {
    ...parsed,
    path: resolved,
    hiveMdPath,
    planFilePath: resolvePlanFilePath(resolved, parsed.planFile),
    hasPlanned,
    exists,
    created: false,
  };
}

/**
 * Load <folderPath>/hive.md or atomically create a clean starter hive.md if missing.
 * Auto-detects planned.md when present WITHOUT EVER writing to planned.md.
 */
export function loadOrCreateHiveMd(folderPath) {
  const resolved = assertValidDirectory(folderPath);
  const hiveMdPath = path.join(resolved, "hive.md");
  const plannedPath = path.join(resolved, "planned.md");
  const hasPlanned = fs.existsSync(plannedPath);

  let created = false;
  if (!fs.existsSync(hiveMdPath)) {
    const starter = buildStarterHiveMd(sanitizeProjectName(path.basename(resolved), "project"), hasPlanned);
    writeTextAtomic(hiveMdPath, starter);
    created = true;
  }

  const raw = fs.readFileSync(hiveMdPath, "utf8");
  const parsed = parseHiveMd(raw, resolved, hasPlanned);
  return {
    ...parsed,
    path: resolved,
    hiveMdPath,
    planFilePath: resolvePlanFilePath(resolved, parsed.planFile),
    hasPlanned,
    exists: true,
    created,
  };
}

export function readProjectPlanWave(folderPath) {
  try {
    const resolved = assertValidDirectory(folderPath);
    const hiveMdPath = path.join(resolved, "hive.md");
    const hasPlanned = fs.existsSync(path.join(resolved, "planned.md"));
    let planFile = hasPlanned ? "planned.md" : "hive.md";
    if (fs.existsSync(hiveMdPath)) {
      const parsed = parseHiveMd(fs.readFileSync(hiveMdPath, "utf8"), resolved, hasPlanned);
      planFile = parsed.planFile;
    }
    const planPath = resolvePlanFilePath(resolved, planFile);
    if (!fs.existsSync(planPath)) {
      return { ok: false, error: `${planFile} not found`, path: planPath, header: null, title: null, done: 0, total: 0, openTasks: 0 };
    }
    const raw = fs.readFileSync(planPath, "utf8").replace(/^\uFEFF/, "");
    return { ...parsePlanWave(raw), path: planPath };
  } catch (e) {
    return { ok: false, error: e.message, path: null, header: null, title: null, done: 0, total: 0, openTasks: 0 };
  }
}

function buildActiveSummary(folderPath, store) {
  try {
    const meta = readHiveMdReadOnly(folderPath);
    const key = normalizeKey(meta.path);
    return {
      name: meta.name,
      path: meta.path,
      planFile: meta.planFile,
      hiveMdPath: meta.hiveMdPath,
      hiveMdExists: meta.exists,
      trustedCommands: isProjectCommandsTrusted(store, key, meta.commandsHash),
      commandsHash: meta.commandsHash,
      benchmarks: meta.benchmarks,
      customCommands: meta.customCommands,
      queenNotes: meta.queenNotes,
    };
  } catch {
    return null;
  }
}

export function getProjectsSnapshot() {
  const store = readProjectsRaw();
  const active = store.activePath ? buildActiveSummary(store.activePath, store) : null;
  const recent = [];
  const seen = new Set();
  const allRecent = active ? [active.path, ...store.recent] : [...store.recent];
  for (const p of allRecent) {
    const key = normalizeKey(p);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (!fs.statSync(p).isDirectory()) continue;
      const hiveMdPath = path.join(p, "hive.md");
      const hasPlanned = fs.existsSync(path.join(p, "planned.md"));
      let name = path.basename(p);
      if (fs.existsSync(hiveMdPath)) {
        const parsed = parseHiveMd(fs.readFileSync(hiveMdPath, "utf8"), p, hasPlanned);
        name = parsed.name;
      }
      const wave = readProjectPlanWave(p);
      recent.push({
        name,
        path: p,
        taskCount: wave.ok ? wave.openTasks : 0,
      });
    } catch {
      // skip missing folder
    }
    if (recent.length >= MAX_RECENT) break;
  }
  return {
    activePath: active ? active.path : null,
    active,
    recent,
  };
}

export function selectProject(folderPath) {
  const meta = loadOrCreateHiveMd(folderPath);
  const store = readProjectsRaw();
  const key = normalizeKey(meta.path);
  store.activePath = meta.path;
  store.recent = [meta.path, ...store.recent.filter((p) => normalizeKey(p) !== key)].slice(0, MAX_RECENT);
  // First-run safety: newly opened projects default to untrusted until explicitly approved.
  if (!(key in store.trustedProjects)) {
    store.trustedProjects[key] = { trusted: false, commandsHash: null };
  }
  writeProjectsRaw(store);
  return getProjectsSnapshot();
}

export function setProjectTrusted(folderPath, trusted) {
  const meta = readHiveMdReadOnly(folderPath);
  const store = readProjectsRaw();
  const key = normalizeKey(meta.path);
  store.trustedProjects[key] = trusted
    ? { trusted: true, commandsHash: meta.commandsHash, updatedAt: new Date().toISOString() }
    : { trusted: false, commandsHash: null, updatedAt: new Date().toISOString() };
  writeProjectsRaw(store);
  return getProjectsSnapshot();
}

/**
 * Cleanly update ## Benchmarks (and optional Plan File) inside <folderPath>/hive.md.
 * NEVER creates, modifies, or overwrites planned.md.
 */
export function saveBenchmarks(folderPath, benchmarks, planFile) {
  const target = folderPath || readProjectsRaw().activePath;
  if (!target) throw new Error("No active project selected.");
  const meta = loadOrCreateHiveMd(target);
  if (!Array.isArray(benchmarks)) throw new Error("benchmarks must be an array of strings.");

  const cleanItems = benchmarks
    .map((b) => String(b ?? "").replace(/[\r\n]+/g, " ").trim())
    .filter(Boolean);

  let text = fs.readFileSync(meta.hiveMdPath, "utf8").replace(/^\uFEFF/, "");

  if (typeof planFile === "string" && planFile.trim()) {
    const check = validatePlanFileName(planFile, meta.path);
    if (!check.ok) {
      throw new Error(`Invalid Plan File '${planFile}': ${check.reason}`);
    }
    const cleanPlan = check.planFile;
    if (/^\s*[-*]\s+\*\*Plan File:\*\*/im.test(text)) {
      text = text.replace(/^(\s*[-*]\s+\*\*Plan File:\*\*).*$/im, (_, prefix) => `${prefix} ${cleanPlan}`);
    } else {
      text = `- **Plan File:** ${cleanPlan}\n` + text;
    }
  }

  const lines = text.split(/\r?\n/);
  const startIdx = lines.findIndex((l) => /^##\s+Benchmarks\s*$/i.test(l.trim()));
  const newBlock = [
    "## Benchmarks",
    ...cleanItems.map((item) => `- ${item}`),
    "",
  ];

  if (startIdx >= 0) {
    let endIdx = lines.length;
    for (let i = startIdx + 1; i < lines.length; i++) {
      if (/^#{1,2}\s/.test(lines[i])) {
        endIdx = i;
        break;
      }
    }
    lines.splice(startIdx, endIdx - startIdx, ...newBlock);
    text = lines.join("\n");
  } else {
    text = text.trimEnd() + "\n\n" + newBlock.join("\n");
  }

  writeTextAtomic(meta.hiveMdPath, text.endsWith("\n") ? text : text + "\n");
  return getProjectsSnapshot();
}

/**
 * Open a native OS folder picker dialog asynchronously so the MCP server never blocks.
 * - win32: PowerShell FolderBrowserDialog (STA, UTF-8 output, TopMost owner form)
 * - darwin: osascript choose folder
 * - linux: zenity or kdialog (checks DISPLAY/WAYLAND_DISPLAY first)
 * Returns { ok: true, path } | { ok: true, cancelled: true } | { ok: false, needsManualPath: true, message }.
 */
export async function pickProjectFolderOS() {
  try {
    if (process.platform === "win32") {
      const ps = [
        "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8",
        "$OutputEncoding = [System.Text.Encoding]::UTF8",
        "Add-Type -AssemblyName System.Windows.Forms",
        "Add-Type -AssemblyName System.Drawing",
        "$owner = New-Object System.Windows.Forms.Form",
        "$owner.TopMost = $true",
        "$owner.ShowInTaskbar = $false",
        "$owner.StartPosition = 'Manual'",
        "$owner.Location = New-Object System.Drawing.Point(-32000, -32000)",
        "$owner.Size = New-Object System.Drawing.Size(1, 1)",
        "$dlg = New-Object System.Windows.Forms.FolderBrowserDialog",
        "$dlg.Description = 'Select Hivemind Project Folder'",
        "$dlg.ShowNewFolderButton = $true",
        "try { $res = $dlg.ShowDialog($owner); if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath } } finally { $dlg.Dispose(); $owner.Dispose() }",
      ].join("; ");
      const { stdout } = await execFileAsync("powershell", ["-NoProfile", "-STA", "-Command", ps], {
        encoding: "utf8",
        timeout: 120_000,
        windowsHide: true,
      });
      const out = String(stdout || "").trim();
      if (!out) return { ok: true, cancelled: true };
      return { ok: true, path: path.resolve(out) };
    }

    if (process.platform === "darwin") {
      try {
        const { stdout } = await execFileAsync("osascript", [
          "-e",
          'POSIX path of (choose folder with prompt "Select Hivemind Project Folder")',
        ], { encoding: "utf8", timeout: 120_000 });
        const out = String(stdout || "").trim();
        if (!out) return { ok: true, cancelled: true };
        return { ok: true, path: path.resolve(out) };
      } catch (err) {
        const msg = String(err?.stderr || err?.message || "");
        if (/-128|User canceled/i.test(msg)) return { ok: true, cancelled: true };
        return { ok: false, needsManualPath: true, message: "Could not open macOS folder picker; enter a folder path manually." };
      }
    }

    // Linux: require a graphical display before spawning zenity/kdialog (headless/SSH/WSL fallback)
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
      return {
        ok: false,
        needsManualPath: true,
        message: "No graphical display detected (headless/SSH/WSL); enter a folder path manually.",
      };
    }

    for (const [cmd, args] of [
      ["zenity", ["--file-selection", "--directory", "--title=Select Hivemind Project Folder"]],
      ["kdialog", ["--getexistingdirectory", process.env.HOME || "."]],
    ]) {
      try {
        const { stdout } = await execFileAsync(cmd, args, { encoding: "utf8", timeout: 120_000 });
        const out = String(stdout || "").trim();
        if (!out) return { ok: true, cancelled: true };
        return { ok: true, path: path.resolve(out) };
      } catch (err) {
        if (err?.code === "ENOENT") continue;
        const stderr = String(err?.stderr || "");
        if (/cannot open display|no display|could not connect to display/i.test(stderr)) {
          return {
            ok: false,
            needsManualPath: true,
            message: "Graphical display unavailable for folder picker; enter a folder path manually.",
          };
        }
        // Exit code 1 in zenity/kdialog means user cancelled.
        if (err?.code === 1 || err?.status === 1) return { ok: true, cancelled: true };
      }
    }
    return {
      ok: false,
      needsManualPath: true,
      message: "No graphical folder picker found (install zenity or kdialog, or enter a folder path manually).",
    };
  } catch (err) {
    return {
      ok: false,
      needsManualPath: true,
      message: err?.message || "Folder picker unavailable; enter a folder path manually.",
    };
  }
}
