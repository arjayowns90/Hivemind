import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const esbuildBin = path.join(rootDir, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe');
const entry = path.join(__dirname, 'src', 'panel.js');
const cssPath = path.join(__dirname, 'src', 'panel.css');

const jsBundle = execFileSync(esbuildBin, [entry, '--bundle', '--format=esm', '--minify'], {
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
});

const css = fs.readFileSync(cssPath, 'utf8');

// Pre-paint theme resolver: defaults to system/OS preference until hostContext arrives
// so there is zero flash of the wrong color scheme.
const prePaintThemeScript = `(function(){try{var m=localStorage.getItem('hivemind_theme_mode');var t=(m==='light'||m==='dark')?m:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;var p=localStorage.getItem('hivemind_palette_theme');if(p&&p!=='amber')document.documentElement.dataset.palette=p;}catch(e){var d=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=d;document.documentElement.style.colorScheme=d;}})();`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>HiveMind</title>
<script>${prePaintThemeScript}</script>
<style>${css}</style>
</head>
<body>
<div id="app"><div class="loading-state">Connecting to HiveMind…</div></div>
<script type="module">${jsBundle}</script>
</body>
</html>`;

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'panel.html'), html, 'utf8');
console.log(`Built HiveMind app/dist/panel.html (${Math.round(html.length / 1024)} KB)`);
