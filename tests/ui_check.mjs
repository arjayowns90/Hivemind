// UI render check: hosts app/dist/panel.html in an iframe, bridges MCP Apps JSON-RPC to the REAL server.mjs over stdio.
// usage: node tests/ui_check.mjs <gen1|gen2> <out.png>   (isolated HIVEMIND_CONFIG_DIR; needs Microsoft Edge/Chrome)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = process.argv[2] || 'gen2';
const outPng = path.resolve(process.argv[3] || `ui_${profile}.png`);
const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-ui-'));
const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(root, 'server.mjs')], env: { ...process.env, HIVEMIND_CONFIG_DIR: cfg } });
const client = new Client({ name: 'ui-check', version: '1' });
await client.connect(transport);
await client.callTool({ name: 'app_apply_ui_profile', arguments: { profile } });
const first = await client.callTool({ name: 'usage_status', arguments: {} });

const hostHtml = `<!doctype html><meta charset=utf-8><body style="margin:0"><iframe id=f src="/panel.html" style="width:1500px;height:950px;border:0"></iframe><pre id=result></pre>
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
  out.quickDispatch=!!d.querySelector('.hm-quick-dispatch');
  const input=d.getElementById('qd-prompt'); if(input){ input.value='smoke dispatch from UI'; input.dispatchEvent(new Event('input',{bubbles:true})); await wait(200); d.querySelector('[data-action="qd-effort"][data-effort="high"]')?.click(); await wait(300);
    d.querySelector('[data-action="qd-queue"]')?.click(); await wait(1500); out.dispatchStatus=d.querySelector('.hm-qd-status')?.textContent; }
  const gear=d.querySelector('[data-action="open-project-settings"]'); if(gear){ gear.click(); await wait(1500); out.scoutRow=!!d.querySelector('.hm-wf-scout'); out.scoutTitle=d.querySelector('.hm-wf-scout .hm-wf-title')?.textContent;
    const t=d.querySelector('[data-action="toggle-scout"]'); out.scoutTogglesDisabledWhenOff=t?t.disabled:null; }
  out.errors=errors; out.rpc=log; document.getElementById('result').textContent='RESULT:'+JSON.stringify(out); document.title='done'; })();
</script>`.replace('__FIRST__', JSON.stringify({ content: first.content, structuredContent: first.structuredContent }));

const server = http.createServer(async (req, res) => {
  if (req.url === '/panel.html') { res.setHeader('content-type', 'text/html'); return res.end(fs.readFileSync(path.join(root, 'app/dist/panel.html'))); }
  if (req.url === '/rpc') {
    let b = ''; for await (const c of req) b += c;
    const p = JSON.parse(b);
    try { const r = await client.callTool({ name: p.name, arguments: p.arguments || {} }); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(r)); }
    catch (e) { return res.end(JSON.stringify({ isError: true, content: [{ type: 'text', text: String(e.message) }] })); }
  }
  res.setHeader('content-type', 'text/html'); res.end(hostHtml);
});
await new Promise((r) => server.listen(0, r));
const url = `http://127.0.0.1:${server.address().port}/`;
import { spawn } from 'node:child_process';
const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find((p) => fs.existsSync(p));
const udd = fs.mkdtempSync(path.join(os.tmpdir(), 'edge-'));
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${udd}`, `--remote-debugging-port=${port}`, '--window-size=1500,960', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 40; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch { /* wait */ } await sleep(250); }
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let n = 0; const pending = new Map(); const consoleErrs = [];
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') consoleErrs.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') consoleErrs.push('console.error: ' + m.params.args.map((a) => a.value ?? a.description).join(' ')); });
const send = (method, params = {}) => new Promise((r) => { const id = ++n; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 950, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
let result = null;
for (let i = 0; i < 60; i++) { await sleep(500); const r = await send('Runtime.evaluate', { expression: "document.title==='done'?document.getElementById('result').textContent:''" }); if (r.result?.result?.value) { result = r.result.result.value; break; } }
const out = result ? JSON.parse(result.replace(/^RESULT:/, '')) : { error: 'timeout' };
out.cdpErrors = consoleErrs;
console.log(JSON.stringify(out, null, 1));
const shot = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(outPng, Buffer.from(shot.result.data, 'base64'));
console.log('screenshot', outPng);
proc.kill(); server.close(); await client.close(); process.exit(0);