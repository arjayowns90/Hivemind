// Bundles ../app/panel.js (+ @modelcontextprotocol/ext-apps) with esbuild
// and inlines ../app/styles.css into ../app/panel.template.html -> ../app/dist/panel.html.
// Usage: node server/build_panel.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, "..", "app");
const ENTRY = path.join(APP, "panel.js");
const TEMPLATE = path.join(APP, "panel.template.html");
const STYLES = path.join(APP, "styles.css");
const OUT = path.join(APP, "dist", "panel.html");

const out = await build({
  entryPoints: [ENTRY],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  minify: true,
  write: false,
  nodePaths: [path.join(HERE, "node_modules")],
  legalComments: "none",
});

const js = out.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const css = fs.existsSync(STYLES)
  ? fs.readFileSync(STYLES, "utf8").replace(/<\/style/gi, "<\\/style")
  : "";

const tpl = fs.readFileSync(TEMPLATE, "utf8");
const html = tpl
  .replace("/*__PANEL_CSS__*/", () => css)
  .replace("/*__PANEL_JS__*/", () => js);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, html, "utf8");
console.log(`panel.html: ${html.length} bytes (css ${css.length}, js ${js.length})`);
