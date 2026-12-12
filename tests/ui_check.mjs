// UI render check: hosts app/dist/panel.html in an iframe, bridges MCP Apps JSON-RPC to the REAL server.mjs over stdio.
// usage: node tests/ui_check.mjs <gen1|gen2> <out.png>   (isolated HIVEMIND_CONFIG_DIR; needs Microsoft Edge/Chrome)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = process.argv[2] || 'gen2';
const outPng = path.resolve(process.argv[3] || `ui_${profile}.png`);
const width = Number(process.argv[4]) || 1500;
const height = Number(process.argv[5]) || 950;
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-ui-'));
const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(root, 'server.mjs')], env: { ...process.env, HIVEMIND_CONFIG_DIR: cfg, HIVEMIND_TEST: "1", HIVEMIND_CODEX_SESSIONS_DIR: path.join(cfg, "sessions") } });
const client = new Client({ name: 'ui-check', version: '1' });
await client.connect(transport);
await client.callTool({ name: 'app_apply_ui_profile', arguments: { profile } });
const first = await client.callTool({ name: 'usage_status', arguments: {} });

const hostHtml = `<!doctype html><meta charset=utf-8><body style="margin:0"><iframe id=f src="/panel.html" style="width:${width}px;height:${height}px;border:0"></iframe><pre id=result></pre>
<script>
const errors=[]; const log=[];
window.addEventListener('message', async (ev)=>{ const m=ev.data; if(!m||m.jsonrpc!=='2.0') return; const f=document.getElementById('f').contentWindow; if(ev.source!==f) return;
  const reply=(result)=>f.postMessage({jsonrpc:'2.0',id:m.id,result},'*');
  if(m.method==='ui/initialize'){ reply({protocolVersion:m.params.protocolVersion,hostInfo:{name:'check',version:'1'},hostCapabilities:{serverTools:{},logging:{}},hostContext:{theme:'dark',displayMode:'inline'}}); }
  else if(m.method==='tools/call'){ log.push(m.params.name); const r=await (await fetch('/rpc',{method:'POST',body:JSON.stringify(m.params)})).json(); reply(r); }
  else if(m.id!==undefined){ reply({}); }
  else if(m.method==='ui/notifications/initialized'){ f.postMessage({jsonrpc:'2.0',method:'ui/notifications/tool-result',params:window.FIRST},'*'); }
});
window.FIRST=__FIRST__;
const fr=document.getElementById('f');
fr.addEventListener('load',()=>{ const w=fr.contentWindow; w.addEventListener('error',e=>errors.push('error: '+e.message)); w.addEventListener('unhandledrejection',e=>errors.push('rejection: '+(e.reason&&e.reason.message||e.reason)));
  const ce=w.console.error.bind(w.console); w.console.error=(...a)=>{errors.push('console.error: '+a.join(' '));ce(...a)}; });
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{ await wait(2500); const d=fr.contentDocument; const out={};
  out.title=d.title; out.url=d.URL;
  const toggle=()=>d.querySelector('.hm-qd-toggle');
  const metrics=[...d.querySelectorAll('.hm-system-metrics')].find(el=>el.getClientRects().length);
  out.metrics=metrics?.innerText;
  out.metricsPlacement=metrics?.closest('.hm-sidebar-foot')?.querySelector('[data-nav=models]')===metrics?.nextElementSibling;
  out.initiallyCollapsed=toggle()?.getAttribute('aria-expanded')==='false'&&!d.querySelector('#qd-prompt');
  out.viewport=[d.documentElement.clientWidth,d.documentElement.scrollWidth];
  out.overflow=[...d.querySelectorAll('.hm-metric-label,.hm-view-controls')].filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className);
  out.overlay=!!d.querySelector('vite-error-overlay,nextjs-portal,webpack-dev-server-client-overlay');
  document.title='overview';
  await wait(1300);
  toggle()?.click(); await wait(300);
  out.quickDispatch=!!d.querySelector('.hm-quick-dispatch');
  out.focused=d.activeElement?.id==='qd-prompt';
  const input=d.getElementById('qd-prompt'); if(input){ input.value='smoke dispatch from UI'; input.dispatchEvent(new Event('input',{bubbles:true})); await wait(200); d.querySelector('[data-action="qd-effort"][data-effort="high"]')?.click(); await wait(300);
    d.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    out.closed=!d.querySelector('#qd-prompt');
    d.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,shiftKey:true,bubbles:true}));
    out.preserved=d.getElementById('qd-prompt')?.value==='smoke dispatch from UI';
    d.querySelector('[data-action="qd-queue"]')?.click(); await wait(1500); out.dispatchStatus=d.querySelector('.hm-qd-status')?.textContent; }
  if(d.querySelector('#qd-prompt'))toggle()?.click();
  const gear=d.querySelector('[data-action="open-project-settings"]'); if(gear){ gear.click(); await wait(1500); out.scoutRow=!!d.querySelector('.hm-wf-scout'); out.scoutTitle=d.querySelector('.hm-wf-scout .hm-wf-title')?.textContent;
    const t=d.querySelector('[data-action="toggle-scout"]'); out.scoutTogglesDisabledWhenOff=t?t.disabled:null; }
  out.errors=errors; out.rpc=log; document.getElementById('result').textContent='RESULT:'+JSON.stringify(out); document.title='done'; })();
</script>`.replace('__FIRST__', JSON.stringify({ content: first.content, structuredContent: first.structuredContent }));

const server = http.createServer(async (req, res) => {
  if (req.url === '/panel.html') { res.setHeader('content-type', 'text/html'); return res.end(fs.readFileSync(path.join(root, 'app/dist/panel.html'))); }
  if (req.url === '/rpc') {
    if (req.headers.origin !== 'http://127.0.0.1:' + server.address().port) { res.writeHead(403); return res.end(); }
    let b = ''; for await (const c of req) b += c;
    const p = JSON.parse(b);
    try { const r = await client.callTool({ name: p.name, arguments: p.arguments || {} }); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(r)); }
    catch (e) { return res.end(JSON.stringify({ isError: true, content: [{ type: 'text', text: String(e.message) }] })); }
  }
  res.setHeader('content-type', 'text/html'); res.end(hostHtml);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-'));
const port = 9300 + Math.floor(Math.random() * 500);
if (!edge) throw new Error('Edge or Chrome is required for this optional browser check');
const proc = spawn(edge, ['--headless=new', '--disable-gpu', '--disable-gpu-shader-disk-cache', '--no-first-run', '--disable-background-networking', `--user-data-dir=${udd}`, `--remote-debugging-port=${port}`, '--window-size=' + width + ',' + height, 'about:blank'], { stdio: ['ignore','ignore','pipe'], windowsHide: true });
let browserLog = '', step = 'startup';
proc.stderr.on('data', chunk => { browserLog = (browserLog + chunk).slice(-700); });
async function abort(message) {
  console.error(message, step, browserLog);
  proc.kill();
  server.close();
  await client.close();
  process.exit(1);
}
setTimeout(() => abort('Timed out waiting for the browser'), 45000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
proc.on('exit', code => { if (code) abort('Browser exited with code ' + code); });
let targets;
for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch { /* wait */ } await sleep(250); }
const page = targets?.find((t) => t.type === 'page');
if (!page) await abort('Browser startup failed');
step = "connecting";
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let n = 0; const pending = new Map(); const consoleErrs = [];
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') consoleErrs.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); else if (m.method === 'Runtime.consoleAPICalled' && ['error','warning'].includes(m.params.type)) consoleErrs.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ')); });
const send = (method, params = {}) => new Promise((r) => { step = method; const id = ++n; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
let result = null;
let captured = false;
for (let i = 0; i < 60; i++) { await sleep(500); const r = await send('Runtime.evaluate', { expression: "document.title==='overview'?'overview':document.title==='done'?document.getElementById('result').textContent:''" }); if (r.result?.result?.value === 'overview') {
  if (!captured) {
    const snap = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outPng, Buffer.from(snap.result.data, 'base64'));
    captured = true;
  }
  continue;
} if (r.result?.result?.value) { result = r.result.result.value; break; } }
const out = result ? JSON.parse(result.replace(/^RESULT:/, '')) : { error: 'timeout' };
out.cdpErrors = consoleErrs.slice(0,5).map(e=>e.slice(0,400));
console.log(JSON.stringify(out, null, 1));
if (captured) console.log('screenshot', outPng);
const passed = captured && out.initiallyCollapsed && out.quickDispatch && out.focused && out.closed && out.preserved &&
  (profile === 'gen1' || width <= 860 || out.metricsPlacement) && !out.overflow?.length &&
  out.metrics?.includes('VRAM') && !out.errors?.length && !out.overlay && out.dispatchStatus?.includes('Queued');
proc.kill(); server.close(); await client.close(); process.exit(passed ? 0 : 1);
