// Headless Chrome ile sayfa aç, JS çalıştır, ekran görüntüsü al (bağımlılıksız CDP).
// node tools/shot.mjs URL out.png [--size=1280x720] [--wait="window.READY"] [--eval="js" ...] [--timeout=25000]
// Birden çok kare: --eval ve --shot=dosya.png argümanları verildiği sırada çalışır.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [url, out, ...rest] = process.argv.slice(2); const opt = { size: '1280x720', wait: 'window.READY', timeout: 25000 }, steps = [];
for (const a of rest) { const m = a.match(/^--(\w+)=([\s\S]*)$/); if (!m) continue; if (m[1] === 'eval' || m[1] === 'shot' || m[1] === 'sleep') steps.push(m.slice(1)); else opt[m[1]] = m[2]; }
const [W, H] = opt.size.split('x').map(Number), chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe', dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shot-'));
const p = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, `--window-size=${W},${H}`, '--no-first-run', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms)); let done = false; const kill = c => { if (done) return; done = true; try { p.kill(); } catch { } setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } process.exit(c); }, 400); };
const hard = setTimeout(() => { console.log('ZAMAN AŞIMI'); kill(2); }, +(opt.max || +opt.timeout + 20000));
try {
  const pf = path.join(dir, 'DevToolsActivePort'); for (let i = 0; i < 100 && !fs.existsSync(pf); i++) await sleep(100); await sleep(100); const port = fs.readFileSync(pf, 'utf8').split('\n')[0];
  let tab; for (let i = 0; i < 30 && !tab; i++) { tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); if (!tab) await sleep(100); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); let id = 0; const pend = new Map(); const logs = [];
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { pend.get(d.id)?.(d); pend.delete(d.id); } else if (d.method === 'Runtime.consoleAPICalled') logs.push(`[${d.params.type}] ` + d.params.args.map(a => a.value ?? a.description ?? '').join(' ')); else if (d.method === 'Runtime.exceptionThrown') logs.push('[HATA] ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)); else if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') logs.push('[log] ' + d.params.entry.text + ' ' + (d.params.entry.url || '')); };
  const cmd = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Page.enable'); await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false }); await cmd('Page.navigate', { url });
  const ev = async e => { const r = await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result?.exceptionDetails) return 'HATA: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
  const t0 = Date.now(); let ready = false; while (Date.now() - t0 < +opt.timeout) { if ((await ev(`!!(${opt.wait})`)) === true) { ready = true; break; } await sleep(150); } if (!ready) console.log('UYARI: hazır olmadı');
  const shot = async f => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(f, Buffer.from(r.result.data, 'base64')); console.log('kare', f); };
  for (const [k, v] of steps) { if (k === 'eval') { const r = await ev(v); if (r !== undefined && r !== null) console.log('=>', typeof r === 'string' ? r : JSON.stringify(r)); } else if (k === 'sleep') await sleep(+v); else await shot(v); }
  if (out && out !== '-') { await sleep(150); await shot(out); }
  for (const l of [...new Set(logs)].slice(0, 25)) console.log(l.slice(0, 600)); clearTimeout(hard); kill(0);
} catch (e) { console.log('HATA', e); kill(1); }
