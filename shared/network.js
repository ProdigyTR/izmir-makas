// İzmir yol ağı: yükleme, yüzey sorgusu, şerit geometrisi, rota bulma. Sunucu + istemci + worker ortak kullanır.
// Koordinatlar: x doğu, y yukarı, z güney (metre). Merkez: Konak Saat Kulesi.
export const CLASS = { MOTORWAY: 0, TRUNK: 1, PRIMARY: 2, SECONDARY: 3, MLINK: 4, TLINK: 5, PLINK: 6, SLINK: 7 };
export const F_BRIDGE = 1, F_TUNNEL = 2, F_BARL = 4, F_BARR = 8;
const CELL = 48, OFF = 8192, STRIDE = 16384;
const key = (i, j) => (i + OFF) * STRIDE + (j + OFF);
export const LAT0 = 38.4189, LON0 = 27.1287, KX = 87343, KZ = 111004;
export const lonLat = (lon, lat) => [(lon - LON0) * KX, -(lat - LAT0) * KZ];

export function loadNetwork(ab) {
  const dv = new DataView(ab), jl = dv.getUint32(0, true), M = dv.getUint32(4, true);
  if (dv.getUint32(8, true) !== 0x524d5a49) throw new Error('roads.bin bozuk');
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 12, jl)));
  let o = 12 + jl; const dX = new Int32Array(ab, o, M); o += M * 4; const dZ = new Int32Array(ab, o, M); o += M * 4; const dY = new Int32Array(ab, o, M); o += M * 4;
  const wL = new Uint8Array(ab, o, M); o += M; const wR = new Uint8Array(ab, o, M); o += M; const flag = new Uint8Array(ab, o, M);
  return new Network(meta, M, dX, dZ, dY, wL, wR, flag);
}

export class Network {
  constructor(meta, M, dX, dZ, dY, wL, wR, flag) {
    this.M = M; this.flag = flag; this.lw = meta.lw; this.names = meta.names;
    const X = this.X = new Float64Array(M), Z = this.Z = new Float64Array(M), Y = this.Y = new Float32Array(M), wl = this.wl = new Float32Array(M), wr = this.wr = new Float32Array(M), E = this.E = new Int32Array(M), TX = this.TX = new Float32Array(M), TZ = this.TZ = new Float32Array(M);
    let p = 0; this.edges = meta.edges.map((e, i) => {
      const [a, b, c, lf, lb, name, ref, ms, n, h0, h1, len, dest, rb] = e; const r = { i, a, b, c, lf, lb, ow: lb === 0, name: meta.names[name], ref: meta.names[ref], dest: meta.names[dest], ms, o: p, n, h0, h1, len, ds: len / (n - 1), lw: meta.lw[c], rb: !!rb };
      let x = 0, z = 0, y = 0; for (let k = 0; k < n; k++, p++) { x += dX[p]; z += dZ[p]; y += dY[p]; X[p] = x / 100; Z[p] = z / 100; Y[p] = y / 100; wl[p] = wL[p] / 10; wr[p] = wR[p] / 10; E[p] = i; }
      for (let k = 0; k < n; k++) { const q = r.o + k; let tx, tz; if (k === 0) { tx = Math.cos(h0); tz = Math.sin(h0); } else if (k === n - 1) { tx = Math.cos(h1); tz = Math.sin(h1); } else { tx = X[q + 1] - X[q - 1]; tz = Z[q + 1] - Z[q - 1]; } const l = Math.hypot(tx, tz) || 1; TX[q] = tx / l; TZ[q] = tz / l; }
      return r;
    });
    this.nodes = meta.discs.map((d, i) => ({ i, x: meta.nodes[i * 2] / 100, z: meta.nodes[i * 2 + 1] / 100, y: 0, disc: d, out: [], in: [], sig: -1 }));
    for (const e of this.edges) { this.nodes[e.a].y = Y[e.o]; this.nodes[e.b].y = Y[e.o + e.n - 1]; }
    meta.signals.forEach((n, i) => { this.nodes[n].sig = meta.clusters[i]; }); this.signals = meta.signals;
    // yönlü bağlantılar: id = kenar*2 + yön
    this.links = []; for (const e of this.edges) { this.links.push({ id: e.i * 2, e, dir: 0, from: e.a, to: e.b, n: e.lf, len: e.len, next: [] }); this.links.push(e.ow ? null : { id: e.i * 2 + 1, e, dir: 1, from: e.b, to: e.a, n: e.lb, len: e.len, next: [] }); }
    for (const l of this.links) if (l) { this.nodes[l.from].out.push(l); this.nodes[l.to].in.push(l); }
    const hd = (l, end) => { const h = l.dir ? (end ? l.e.h0 : l.e.h1) + Math.PI : (end ? l.e.h1 : l.e.h0); return h; };
    for (const l of this.links) if (l) { const h = hd(l, 1); l.hEnd = h; l.hStart = hd(l, 0); const all = []; for (const k of this.nodes[l.to].out) { if (k.e === l.e) continue; let d = hd(k, 0) - h; d = Math.atan2(Math.sin(d), Math.cos(d)); all.push({ l: k, d }); } const ok = all.filter(q => Math.abs(q.d) < 2.2); l.next = (ok.length ? ok : all).sort((a, b) => Math.abs(a.d) - Math.abs(b.d)); if (!l.next.length) { const r = this.links[l.id ^ 1]; if (r) l.next = [{ l: r, d: Math.PI }]; } }
    // uzamsal dizin (şerit bandı kutusu)
    const cnt = new Map(), per = []; const each = (k, fn) => { const m = Math.max(wl[k], wr[k], wl[k + 1], wr[k + 1]) + 5; const i0 = Math.floor((Math.min(X[k], X[k + 1]) - m) / CELL), i1 = Math.floor((Math.max(X[k], X[k + 1]) + m) / CELL), j0 = Math.floor((Math.min(Z[k], Z[k + 1]) - m) / CELL), j1 = Math.floor((Math.max(Z[k], Z[k + 1]) + m) / CELL); for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) fn(key(i, j)); };
    let tot = 0; for (let k = 0; k < M - 1; k++) if (E[k] === E[k + 1]) each(k, q => { cnt.set(q, (cnt.get(q) || 0) + 1); tot++; });
    this.cells = new Map(); let a = 0; for (const [q, n] of cnt) { this.cells.set(q, [a, a]); a += n; } this.list = new Int32Array(tot); for (let k = 0; k < M - 1; k++) if (E[k] === E[k + 1]) each(k, q => { const c = this.cells.get(q); this.list[c[1]++] = k; });
    this.discCells = new Map(); for (const n of this.nodes) if (n.disc) { const m = n.disc + 3; for (let i = Math.floor((n.x - m) / CELL); i <= Math.floor((n.x + m) / CELL); i++) for (let j = Math.floor((n.z - m) / CELL); j <= Math.floor((n.z + m) / CELL); j++) { const q = key(i, j); const l = this.discCells.get(q); if (l) l.push(n); else this.discCells.set(q, [n]); } }
  }
  /** Kenar üzerinde s konumundaki örnek. out: x,y,z,tx,tz,slope,k,t */
  at(e, s, out = {}) {
    let u = s / e.ds; if (u < 0) u = 0; if (u > e.n - 1) u = e.n - 1; let i = Math.floor(u); if (i > e.n - 2) i = e.n - 2; const t = u - i, k = e.o + i, X = this.X, Z = this.Z, Y = this.Y;
    out.x = X[k] + (X[k + 1] - X[k]) * t; out.z = Z[k] + (Z[k + 1] - Z[k]) * t; out.y = Y[k] + (Y[k + 1] - Y[k]) * t; const tx = this.TX[k] + (this.TX[k + 1] - this.TX[k]) * t, tz = this.TZ[k] + (this.TZ[k + 1] - this.TZ[k]) * t, l = Math.hypot(tx, tz) || 1; out.tx = tx / l; out.tz = tz / l; out.slope = (Y[k + 1] - Y[k]) / e.ds; out.k = k; out.t = t; return out;
  }
  /** Yönlü bağlantı üzerinde s ve yanal kayma ile dünya konumu; yön: gidiş yönü */
  linkAt(l, s, lat, out = {}) { this.at(l.e, l.dir ? l.len - s : s, out); if (l.dir) { out.tx = -out.tx; out.tz = -out.tz; out.slope = -out.slope; } out.x += -out.tz * lat; out.z += out.tx * lat; return out; }
  laneLat(l, i) { const e = l.e; return e.ow ? (i - (l.n - 1) / 2) * e.lw : (i + .5) * e.lw; }
  laneOf(l, lat) { const e = l.e, i = e.ow ? lat / e.lw + (l.n - 1) / 2 : lat / e.lw - .5; return Math.max(0, Math.min(l.n - 1, Math.round(i))); }
  /** (x,z) noktasındaki sürülebilir yüzey. yRef: aracın mevcut yüksekliği (çok katlı kavşaklar) */
  surface(x, z, yRef, out = {}) {
    const q = key(Math.floor(x / CELL), Math.floor(z / CELL)), c = this.cells.get(q); out.inside = false; out.k = -1; out.disc = null; let bestY = -1e9, bd = 1e9; const X = this.X, Z = this.Z, Y = this.Y;
    if (c) for (let u = c[0]; u < c[1]; u++) {
      const k = this.list[u], ax = X[k], az = Z[k], dx = X[k + 1] - ax, dz = Z[k + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const y = Y[k] + (Y[k + 1] - Y[k]) * t; if (yRef !== undefined && Math.abs(y - yRef) > 3) continue;
      const rx = x - ax - dx * t, rz = z - az - dz * t, d = Math.hypot(rx, rz), side = rx * -dz + rz * dx; const w = side < 0 ? this.wl[k] + (this.wl[k + 1] - this.wl[k]) * t : this.wr[k] + (this.wr[k + 1] - this.wr[k]) * t, ex = d - w;
      if (ex <= 0) { if (!out.inside || y > bestY + .02 || (Math.abs(y - bestY) <= .02 && ex < bd)) { bestY = y; bd = ex; out.inside = true; out.k = k; out.t = t; out.y = y; out.lat = side < 0 ? -d : d; out.ex = ex; out.w = w; out.slope = (Y[k + 1] - Y[k]) / Math.sqrt(L2); } }
      else if (!out.inside && ex < bd) { bd = ex; out.k = k; out.t = t; out.y = y; out.lat = side < 0 ? -d : d; out.ex = ex; out.w = w; const l = d || 1; out.nx = -rx / l; out.nz = -rz / l; out.slope = (Y[k + 1] - Y[k]) / Math.sqrt(L2); }
    }
    const dl = this.discCells.get(q); if (dl) for (const n of dl) { if (yRef !== undefined && Math.abs(n.y - yRef) > 3) continue; const rx = x - n.x, rz = z - n.z, d = Math.hypot(rx, rz), ex = d - n.disc; if (ex <= 0) { if (!out.inside) { out.inside = true; out.y = n.y; out.ex = ex; out.disc = n; out.slope = 0; if (out.k < 0) { const e = (n.out[0] || n.in[0]).e; out.k = e.a === n.i ? e.o : e.o + e.n - 2; out.t = 0; out.lat = 0; out.w = n.disc; } } } else if (!out.inside && ex < bd) { bd = ex; out.ex = ex; out.y = n.y; out.nx = -rx / (d || 1); out.nz = -rz / (d || 1); out.disc = n; if (out.k < 0) { const e = (n.out[0] || n.in[0]).e; out.k = e.a === n.i ? e.o : e.o + e.n - 2; out.t = 0; out.lat = 0; out.w = n.disc; } } }
    if (out.k >= 0) { const k = out.k, t = out.t, tx = this.TX[k] + (this.TX[k + 1] - this.TX[k]) * t, tz = this.TZ[k] + (this.TZ[k + 1] - this.TZ[k]) * t, l = Math.hypot(tx, tz) || 1; out.tx = tx / l; out.tz = tz / l; const e = out.e = this.edges[this.E[k]]; out.s = (k - e.o + t) * e.ds; } else out.e = null;
    return out;
  }
  /** Yönü de dikkate alarak en yakın yönlü bağlantı */
  locate(x, z, y, hx, hz) {
    let best = null, bs = 1e9; const c = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!c) return null; const X = this.X, Z = this.Z, Y = this.Y;
    for (let u = c[0]; u < c[1]; u++) { const k = this.list[u], e = this.edges[this.E[k]], ax = X[k], az = Z[k], dx = X[k + 1] - ax, dz = Z[k + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; if (t < -.3 || t > 1.3) continue; t = t < 0 ? 0 : t > 1 ? 1 : t; const yy = Y[k] + (Y[k + 1] - Y[k]) * t; if (y !== undefined && Math.abs(yy - y) > 3) continue; const L = Math.sqrt(L2), lat = ((x - ax) * -dz + (z - az) * dx) / L; const w = lat < 0 ? this.wl[k] : this.wr[k]; if (Math.abs(lat) > w + 2) continue; const co = (dx * hx + dz * hz) / L; let dir = 0, al = co; if (!e.ow) { dir = lat < 0 ? 1 : 0; if (dir) al = -co; }
      const l = this.links[e.i * 2 + dir], ll = dir ? -lat : lat; let sc = Math.abs(ll - (e.ow ? 0 : e.lw * l.n / 2)) + (1 - al) * 14 + (e.c > 3 ? 1.5 : 0); if (sc < bs) { bs = sc; const s = (k - e.o + t) * e.ds; best = { l, s: dir ? e.len - s : s, lat: ll, y: yy, al }; } }
    return best;
  }
  nearest(x, z, R = 300, filter) { let best = null, bd = R; const X = this.X, Z = this.Z; for (let r = 0; r <= Math.ceil(R / CELL); r++) { const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL); for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue; const c = this.cells.get(key(ci + i, cj + j)); if (!c) continue; for (let u = c[0]; u < c[1]; u++) { const k = this.list[u]; const e = this.edges[this.E[k]]; if (filter && !filter(e, k)) continue; const ax = X[k], az = Z[k], dx = X[k + 1] - ax, dz = Z[k + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const d = Math.hypot(x - ax - dx * t, z - az - dz * t); if (d < bd) { bd = d; best = { e, k, t, d, s: (k - e.o + t) * e.ds, x: ax + dx * t, z: az + dz * t, y: this.Y[k] + (this.Y[k + 1] - this.Y[k]) * t }; } } } if (best && bd < r * CELL) break; } return best; }
  /** Noktanın en yakın yol şeridinin kenarına uzaklığı (içerideyse negatif) */
  clearance(x, z) { const c = this.cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!c) return 1e3; let bd = 1e3; const X = this.X, Z = this.Z; for (let u = c[0]; u < c[1]; u++) { const k = this.list[u]; if (this.flag[k] & F_TUNNEL) continue; const ax = X[k], az = Z[k], dx = X[k + 1] - ax, dz = Z[k + 1] - az, L2 = dx * dx + dz * dz || 1; let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const d = Math.hypot(x - ax - dx * t, z - az - dz * t) - Math.max(this.wl[k], this.wr[k]); if (d < bd) bd = d; } return bd; }
  /** Nokta başına imzalı eğrilik (1/m), ±~20 m pencere, sağa + */
  curvature() { if (this._K) return this._K; const K = new Float32Array(this.M), { TX, TZ } = this; for (const e of this.edges) { const w = Math.max(1, Math.round(16 / e.ds)); for (let i = 0; i < e.n; i++) { const a = e.o + Math.max(0, i - w), b = e.o + Math.min(e.n - 1, i + w), cr = TX[a] * TZ[b] - TZ[a] * TX[b], dt = TX[a] * TX[b] + TZ[a] * TZ[b]; K[e.o + i] = Math.atan2(cr, dt) / Math.max(4, (b - a) * e.ds); } } return this._K = K; }
  speedOf(e) { return [118, 88, 60, 50, 62, 55, 45, 40][e.c] / 3.6; }
  limitOf(e) { return e.ms || [130, 90, 70, 50, 60, 50, 50, 50][e.c]; }
  /** A*: başlangıç yönlü bağlantısı + s -> hedef düğüm/bağlantı. Dönüş: {links, len, time} */
  route(startL, startS, goalL, goalS) {
    const goal = this.nodes[goalL.from], H = n => Math.hypot(n.x - goal.x, n.z - goal.z) / 36; const g = new Map(), prev = new Map(), Q = [];
    const push = (f, l) => { Q.push([f, l]); let i = Q.length - 1; while (i) { const p = (i - 1) >> 1; if (Q[p][0] <= Q[i][0]) break; [Q[p], Q[i]] = [Q[i], Q[p]]; i = p; } }; const pop = () => { const r = Q[0], e = Q.pop(); if (Q.length) { Q[0] = e; let i = 0; for (; ;) { let c = i * 2 + 1; if (c >= Q.length) break; if (c + 1 < Q.length && Q[c + 1][0] < Q[c][0]) c++; if (Q[i][0] <= Q[c][0]) break;[Q[i], Q[c]] = [Q[c], Q[i]]; i = c; } } return r; };
    if (startL === goalL && goalS > startS) return { links: [startL], len: goalS - startS, time: (goalS - startS) / this.speedOf(startL.e), startS, goalS };
    g.set(startL.id, (startL.len - startS) / this.speedOf(startL.e)); push(0, startL); const done = new Set();
    while (Q.length) { const [, l] = pop(); if (done.has(l.id)) continue; done.add(l.id); if (l === goalL && prev.has(l.id)) break; const gl = g.get(l.id); for (const { l: k, d } of l.next) { const c = gl + (k === goalL ? goalS : k.len) / this.speedOf(k.e) + (Math.abs(d) > .8 ? 5 : 0) + (this.nodes[l.to].sig >= 0 ? 4 : 0); if (c < (g.get(k.id) ?? 1e12) && !done.has(k.id)) { g.set(k.id, c); prev.set(k.id, l); push(c + H(this.nodes[k.to]), k); } } }
    if (!prev.has(goalL.id)) return null; const links = [goalL]; let l = goalL, guard = 0; do { l = prev.get(l.id); links.push(l); } while (l !== startL && guard++ < 5000); links.reverse(); let len = startL.len - startS + goalS; for (let i = 1; i < links.length - 1; i++) len += links[i].len; return { links, len, time: g.get(goalL.id), startS, goalS };
  }
  /** Rota üzerindeki ilerlemeyi hızlı ölçmek için kümülatif çizgi */
  routeLine(r, step = 12) { const pts = [], o = {}; let acc = 0; r.links.forEach((l, i) => { const a = i === 0 ? r.startS : 0, b = i === r.links.length - 1 ? r.goalS : l.len; const lat = l.e.ow ? 0 : l.e.lw * l.n / 2; const n = Math.max(1, Math.ceil((b - a) / step)); for (let q = i ? 1 : 0; q <= n; q++) { const s = a + (b - a) * q / n; this.linkAt(l, s, lat, o); pts.push({ x: o.x, y: o.y, z: o.z, d: acc + s - a, l, s, tx: o.tx, tz: o.tz }); } acc += b - a; }); return { pts, len: acc }; }
}
/** Trafik ışığı: sunucu saatinden deterministik. axis: yaklaşım yönü. 0 yeşil, 1 sarı, 2 kırmızı */
export function signalState(node, heading, time) { const T = 44, ph = ((time + node.sig * 7.3) % T + T) % T; const a = ((heading % Math.PI) + Math.PI) % Math.PI, ax = Math.min(a, Math.PI - a) < Math.PI / 4 ? 0 : 1; const t = ax ? (ph + T / 2) % T : ph; return t < 18 ? 0 : t < 20.5 ? 1 : 2; }
