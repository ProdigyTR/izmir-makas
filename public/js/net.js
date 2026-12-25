// Ağ istemcisi: WebSocket, saat eşleme, ölü hesap (dead reckoning) ile araç konumları
import { decodeSnap, encodeClient, TF, FL } from '/shared/protocol.js';
import { MODEL_IDS, CAR, modelInfo, obbOf } from '/shared/cars.js';
const lerpA = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
export class Net {
  constructor() { this.h = {}; this.off = 0; this.rtt = 0; this.ents = new Map(); this.info = new Map(); this.ok = false; this.id = 0; this.samples = []; this.bytes = 0; this.lastSend = 0; this.kbps = 0; }
  on(t, f) { (this.h[t] ||= []).push(f); return this; } emit(t, m) { for (const f of this.h[t] || []) f(m); }
  /** Sunucu saati (ms) */
  now() { return performance.now() + this.off; }
  connect(hello) {
    this.hello = hello; this.closed = false; this.key ||= Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'; const ws = this.ws = new WebSocket(url); ws.binaryType = 'arraybuffer';
    ws.onopen = () => { this.tries = 0; this.samples = []; this.send({ t: 'hello', ...(typeof this.hello === 'function' ? this.hello() : this.hello), key: this.key }); this.ping(); clearInterval(this.pi); let n = 0; this.pi = setInterval(() => { if (n++ < 6 || n % 8 === 0) this.ping(); this.kbps = this.bytes / 1024; this.bytes = 0; }, 1000); setTimeout(() => this.ping(), 200); setTimeout(() => this.ping(), 450); };
    ws.onmessage = e => { if (typeof e.data === 'string') { this.bytes += e.data.length; let m; try { m = JSON.parse(e.data); } catch { return; } this.msg(m); } else { this.bytes += e.data.byteLength; this.snap(decodeSnap(e.data)); } };
    ws.onclose = () => { if (this.ws !== ws) return; clearInterval(this.pi); const was = this.ok; this.ok = false; if (this.closed) return; this.emit('down', { was }); this.tries = (this.tries || 0) + 1; setTimeout(() => { if (!this.closed && this.ws === ws) this.connect(this.hello); }, Math.min(8000, 700 * this.tries)); };
    ws.onerror = () => { };
  }
  close() { this.closed = true; clearInterval(this.pi); this.ws?.close(); }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  ping() { this.send({ t: 'ping', c: performance.now() }); }
  state(s) { if (this.ws?.readyState === 1 && this.ok) this.ws.send(encodeClient(s, this.now())); }
  msg(m) {
    if (m.t === 'pong') { const n = performance.now(), rtt = n - m.c; this.samples.push({ rtt, off: m.s + rtt / 2 - n }); if (this.samples.length > 12) this.samples.shift(); const b = this.samples.reduce((a, c) => c.rtt < a.rtt ? c : a); this.off = b.off; this.rtt = rtt; return; }
    if (m.t === 'welcome') { this.id = m.id; this.ok = true; if (!this.samples.length) this.off = m.time - performance.now(); this.trafOff = m.traf * 1000 - m.time; this.ents.clear(); this.info.clear(); for (const p of m.players) this.info.set(p.id, p); for (const b of m.bots) this.info.set(b.id, { ...b, bot: true }); }
    if (m.t === 'join' || m.t === 'pinfo') { this.info.set(m.p.id, m.p); const e = this.ents.get(m.p.id); if (e) { e.look = null; this.dress(e); } }
    if (m.t === 'leave') { this.info.delete(m.id); this.ents.delete(m.id); } if (m.t === 'bots.on') for (const b of m.list) this.info.set(b.id, { ...b, bot: true }); if (m.t === 'bots.off') for (const id of m.ids) this.info.delete(id);
    this.emit(m.t, m);
  }
  /** Trafik zamanı (sn): trafik ışıkları için */
  traf() { return (this.now() + (this.trafOff || 0)) / 1000; }
  dress(e) { const i = this.info.get(e.id); if (e.kind === 1) { e.car = i?.car || 'egea'; e.model = e.car; e.hex = i?.color || '#cccccc'; e.name = i?.name || '?'; const c = CAR[e.car], b = obbOf(e.car), cg = c.wb * (c.wf - .5); e.cg = cg; e.obb = { ...b, off: b.off - cg }; } else { e.model = MODEL_IDS[e.m] || 'egea'; const c = modelInfo(e.model); e.hex = i?.color || c.colors[e.col % c.colors.length]; e.name = i?.name || null; e.bot = !!i?.bot; e.cg = 0; e.obb = obbOf(e.model); } }
  put(id, kind, s, t, now) {
    let e = this.ents.get(id); const age0 = now - t; if (e && !kind && (e.m !== s.m || e.col !== s.col)) { this.ents.delete(id); e = null; }
    if (!e) { e = { id, kind, m: s.m, col: s.col, ex: 0, ey: 0, ez: 0, eh: 0, x: s.x, y: s.y, z: s.z, h: s.h, vy: 0, bx: 0, bz: 0, bt: 0, born: performance.now(), spin: Math.random() * 6 }; this.ents.set(id, e); this.dress(e); e.fresh = true; }
    else { if (t <= e.t) return e; const dt = (t - e.t) / 1000; e.vy = dt < .6 ? Math.max(-12, Math.min(12, (s.y - e.sy) / dt)) * .5 + e.vy * .5 : 0; const v1 = Math.hypot(s.vx, s.vz), v0 = Math.hypot(e.svx, e.svz); e.ac = dt > .02 && dt < 1.2 ? Math.max(-12, Math.min(kind ? 4 : 6, (v1 - v0) / dt)) * .65 + (e.ac || 0) * .35 : 0; if (Math.abs(e.ac) < .4) e.ac = 0; }
    const px = e.x, py = e.y, pz = e.z, ph = e.h, fr = e.fresh; e.fresh = false; e.sx = s.x; e.sy = s.y; e.sz = s.z; e.sh = s.h; e.svx = s.vx; e.svz = s.vz; e.sw = s.w; e.t = t; e.seen = performance.now(); e.flags = s.flags; e.steer = s.steer || 0; e.rpm = s.rpm; if (e.bt > 0 && (performance.now() - e.bt > 260 || t > e.bs + 15 + this.rtt * .5)) { e.bx = e.bz = 0; e.bt = 0; }
    this.pred(e, now); const dx = px - e.x, dz = pz - e.z; if (fr || dx * dx + dz * dz > 400) { e.ex = e.ey = e.ez = e.eh = 0; } else { e.ex = dx; e.ey = py - e.y; e.ez = dz; e.eh = wrap(ph - e.h); } return e;
  }
  /** Son durumdan şimdiki ana kestirim (hız, boyuna ivme ve dönüş hızı). Ani fren yapan araç öndekinin içine taşınmasın diye ivme de sayılır. */
  pred(e, now) { const a = Math.max(0, Math.min(.65, (now - e.t) / 1000)), w = Math.abs(e.sw) < 1.6 ? e.sw : 0, hw = w * a * .5, c = Math.cos(hw), s = Math.sin(hw), v = Math.hypot(e.svx, e.svz), ac = e.bt > 0 || v < .3 ? 0 : e.ac || 0, ae = ac < 0 ? Math.min(a, v / -ac) : a, k = ac && a > 0 ? (v * ae + .5 * ac * ae * ae) / (v * a) : 1, kv = ac ? Math.max(0, v + ac * a) / v : 1, vx = e.svx + e.bx, vz = e.svz + e.bz; e.x = e.sx + (vx * c - vz * s) * a * k; e.z = e.sz + (vx * s + vz * c) * a * k; e.y = e.sy + e.vy * a; e.h = e.sh + e.sw * a; const c2 = Math.cos(w * a), s2 = Math.sin(w * a); e.vx = (vx * c2 - vz * s2) * kv; e.vz = (vx * s2 + vz * c2) * kv; e.w = e.sw; }
  snap(S) { const now = this.now(); this.snA = performance.now();  for (const p of S.players) if (p.id !== this.id) this.put(p.id, 1, p.state, Math.min(p.time, now), now); for (const t of S.traffic) this.put(t.id, 0, t, Math.min(S.time, now), now); this.snapT = S.time; }
  /** Her karede: konumları güncelle, bayatları sil */
  update(dt) { const now = this.now(), pn = performance.now(), k = Math.exp(-dt * 9); for (const e of this.ents.values()) { if (e.kind ? pn - e.seen > 3500 : (this.snA || pn) - e.seen > 700 || pn - e.seen > 8000) { this.ents.delete(e.id); continue; } this.pred(e, now); e.ex *= k; e.ey *= k; e.ez *= k; e.eh *= k; e.x += e.ex; e.y += e.ey; e.z += e.ez; e.h += e.eh; const sp = e.vx * Math.cos(e.h) + e.vz * Math.sin(e.h); e.u = sp; e.spin = (e.spin + sp / .33 * dt) % (Math.PI * 2); } }
  /** Yerel çarpma tahmini: sunucu onayı gelene kadar itme uygula */
  kick(id, ix, iz) { const e = this.ents.get(id); if (!e) return; const m = e.obb.mass; e.bx += ix / m; e.bz += iz / m; e.bt = performance.now(); e.bs = this.now(); e.t = Math.max(e.t, this.now() - 16); e.sx = e.x - e.ex; e.sz = e.z - e.ez; }
}
export { TF, FL, lerpA, wrap };
