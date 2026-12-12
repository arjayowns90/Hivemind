// Descriptors are data supplied by HiveMind or the host, never executable
// plugins loaded from an untrusted project. Earlier markers take precedence.
import fs from 'node:fs';
import path from 'node:path';

export const PROJECT_DETECTORS = [
  { id: 'unity', marker: 'ProjectSettings/ProjectSettings.asset', name: /^\s*productName:\s*(.+?)\s*$/m,
    launch: /\bUnity(?:\.exe)?\s+(?:-batchmode|-projectPath)\b/i,
    kind: 'unity', label: 'Unity editor job', request: /\b(unity|batchmode|build|compile)\b/i },
  { id: 'unreal', extension: '.uproject', launch: /\b(UnrealEditor(\.exe)?|Build\.bat|RunUAT(\.bat)?)\b/i,
    kind: 'engine_build', label: 'heavy engine build or test run', request: /\b(unreal|ue5|build|compile|cook|package|selftest)\b/i },
  { id: 'blender', extension: '.blend', launch: /\bblender(\.exe)?\b/i,
    kind: 'blender', label: 'Blender job', request: /\b(blender|render|mesh|fbx|glb)\b/i },
  { id: 'node', marker: 'package.json', jsonNames: ['displayName', 'name'], excludePackage: 'hivemind' },
  { id: 'rust', marker: 'Cargo.toml', name: /\[package\][\s\S]*?^\s*name\s*=\s*["']([^"']+)["']/m },
  { id: 'python', marker: 'pyproject.toml', name: /^\s*name\s*=\s*["']([^"']+)["']/m },
  { id: 'go', marker: 'go.mod', name: /^\s*module\s+(?:\S+\/)?([^\s/]+)/m },
  { id: 'hive', marker: 'hive.md' },
  { id: 'git', marker: '.git' },
];

export function detectProject(dir, detectors = PROJECT_DETECTORS) {
  let files;
  for (const spec of detectors) {
    let name;
    if (spec.extension) {
      if (!files) {
        try { files = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name).sort(); }
        catch { files = []; }
      }
      const file = files.find(f => f.toLowerCase().endsWith(spec.extension));
      if (!file) continue;
      name = path.parse(file).name;
    } else {
      if (!spec.marker) continue;
      const file = path.join(dir, spec.marker);
      if (!fs.existsSync(file)) continue;
      if (spec.name || spec.jsonNames) {
        try {
          const stat = fs.statSync(file);
          if (stat.isFile() && stat.size <= 2 * 1024 * 1024) {
            const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
            if (spec.jsonNames) {
              const meta = JSON.parse(text);
              if (spec.excludePackage && meta.name?.toLowerCase() === spec.excludePackage) continue;
              name = spec.jsonNames.map(key => meta[key]).find(v => typeof v === 'string' && v.trim());
            } else name = text.match(spec.name)?.[1];
          }
        } catch { /* A marker with unreadable metadata still identifies the root. */ }
      }
    }
    return { type: spec.id, name: name?.trim().replace(/^['"]|['"]$/g, '').trim() || path.basename(dir) };
  }
  return null;
}

export function detectEngineLaunch(command, detectors = PROJECT_DETECTORS) {
  const match = detectors.find(d => d.launch?.test(command));
  return match ? { kind: match.kind || match.id, label: match.label || match.id } : null;
}

export function requestedEngineLaunch(input, kind, detectors = PROJECT_DETECTORS) {
  return detectors.some(d => (d.kind || d.id) === kind && d.request?.test(input));
}
