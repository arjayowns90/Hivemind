import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import * as esbuild from 'esbuild';
import { buildMilkdropPresetModule } from './milkdrop_presets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const entry = path.join(__dirname, 'src', 'panel.js');
const cssPath = path.join(__dirname, 'src', 'panel.css');

// Some Windows hosts grant access to the checkout but deny listing its
// ancestors. In that case esbuild's upward package scan cannot even resolve
// the entry file. Resolve imports through Node without scanning parent dirs.
const localModules = {
  name: 'project-local-modules',
  setup(build) {
    const root = path.dirname(__dirname);
    build.onResolve({ filter: /.*/ }, ({ path: id, importer }) => {
      let file;
      if (path.isAbsolute(id)) file = id;
      else if (id.startsWith('.')) file = path.resolve(root, path.dirname(importer), id);
      else file = fileURLToPath(import.meta.resolve(id));
      const relative = path.relative(root, file);
      const dependency = relative.indexOf('node_modules' + path.sep);
      let local = dependency < 0 ? relative : relative.slice(dependency);
      if (local.startsWith('..') || path.isAbsolute(local)) throw new Error('Import outside project: ' + id);
      if (!path.extname(local) && fs.existsSync(path.join(root, local + '.js'))) local += '.js';
      return { path: local.replaceAll(path.sep, '/'), namespace: 'project' };
    });
    build.onLoad({ filter: /.*/, namespace: 'project' }, ({ path: id }) => ({
      contents: fs.readFileSync(path.join(root, id)), loader: id.endsWith('.json') ? 'json' : 'js',
    }));
  },
};

const options = {
  entryPoints: [entry],
  bundle: true,
  format: 'esm',
  charset: 'utf8',
  minify: true,
  // Keep multiline shader strings escaped in the generated HTML.
  supported: { 'template-literal': false },
  write: false,
  plugins: [{
    name: 'milkdrop-presets',
    setup(build) {
      build.onResolve({ filter: /^hivemind:milkdrop-presets$/ }, (args) => ({ path: args.path, namespace: 'hivemind' }));
      build.onLoad({ filter: /.*/, namespace: 'hivemind' }, () => ({ contents: buildMilkdropPresetModule(), loader: 'js' }));
    },
  }],
};
const result = await esbuild.build({ ...options, logLevel: 'silent' }).catch(err => {
  if (process.platform !== 'win32' || !err.errors?.some(e => /Cannot read directory .*Access is denied/i.test(e.text))) throw err;
  return esbuild.build({ ...options, plugins: [...options.plugins, localModules] });
});

const jsBundle = result.outputFiles?.[0]?.text;
if (!jsBundle) {
  throw new Error('esbuild produced no output bundle for app/src/panel.js');
}

const css = fs.readFileSync(cssPath, 'utf8');
const require = createRequire(import.meta.url);
const notices = new Set(['butterchurn', 'butterchurn-presets'].map((name) =>
  fs.readFileSync(path.join(path.dirname(require.resolve(`${name}/package.json`)), 'LICENSE'), 'utf8').trim(),
));

// Pre-paint theme & UI-pref resolver: defaults to system/OS preference until hostContext arrives
// so there is zero flash of the wrong color scheme, palette, or typography.
const prePaintThemeScript = `(function(){try{var m=localStorage.getItem('hivemind_theme_mode');var t=(m==='light'||m==='dark')?m:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;var p=localStorage.getItem('hivemind_palette_theme');if(p&&p!=='amber')document.documentElement.dataset.palette=p;var raw=localStorage.getItem('hivemind_ui_prefs');if(raw){var u=JSON.parse(raw);if(u&&u.density&&u.density!=='balanced')document.documentElement.dataset.density=u.density;if(u&&u.typography&&u.typography!=='sans')document.documentElement.dataset.typo=u.typography;if(u&&u.radius&&u.radius!=='medium')document.documentElement.dataset.radius=u.radius;if(u&&u.animatedBees===false)document.documentElement.classList.add('hm-no-bee-anim');}}catch(e){var d=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=d;document.documentElement.style.colorScheme=d;}})();`;

const html = `<!doctype html>
<html lang="en">
<head>
<!-- Butterchurn and Butterchurn Presets
${[...notices].join('\n\n')}
-->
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
console.log(`Built HiveMind app/dist/panel.html (${Math.round(Buffer.byteLength(html) / 1024)} KiB)`);
