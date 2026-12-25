// OSM + DEM -> public/data/roads.bin : İzmir otoyol/bölünmüş yol ağı
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { ROOT, px, pz, readJSON, loadDEM, encodePNG, Hash } from './lib.mjs';
const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1) + 's', ...a);
const OUT = path.join(ROOT, 'public', 'data'); fs.mkdirSync(OUT, { recursive: true });
const raw = readJSON('roads.json'); const N = new Map(), W = [];
const CL = { motorway: 0, trunk: 1, primary: 2, secondary: 3, motorway_link: 4, trunk_link: 5, primary_link: 6, secondary_link: 7 };
for (const e of raw.elements) if (e.type === 'node') N.set(e.id, { x: px(e.lon), z: pz(e.lat) }); else W.push(e);
const fixName = s => (s || '').replace(/^Izmir/, 'İzmir').replace(/\s+/g, ' ').trim();
const ways = W.filter(w => !/^(no|private)$/.test(w.tags.access || '') && w.tags.area !== 'yes').map(w => {
  const t = w.tags; let ns = w.nodes, ow = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' || (t.highway === 'motorway' && t.oneway !== 'no');
  if (t.oneway === '-1') { ns = [...ns].reverse(); ow = true; }
  const c = CL[t.highway]; let l = parseInt(t.lanes) || 0; if (!l) l = c === 0 ? 3 : c >= 4 ? (ow ? 1 : 2) : 2; if (!ow && l < 2) l = 2; l = Math.min(l, ow ? 5 : 6);
  if (c === 0 && l < 2) l = 2;
  return { ns, c, ow, l, name: fixName(t.name), ref: (t.ref || '').split(';')[0].replace(/\s/g, ''), br: !!t.bridge && t.bridge !== 'no', tu: !!t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage', ly: parseInt(t.layer) || 0, ms: parseInt(t.maxspeed) || 0, rb: t.junction === 'roundabout', dest: t.destination || '' };
});
// ---- çekirdek ağ + kopuk uçları bağlayan ikincil yollar
const isCore = w => w.c !== 3 && w.c !== 7;
const full = new Map(), radj = new Map(); const arc = (m, a, o) => { const l = m.get(a); if (l) l.push(o); else m.set(a, [o]); };
const d2 = (a, b) => Math.hypot(N.get(a).x - N.get(b).x, N.get(a).z - N.get(b).z);
const coreOut = new Map(), coreIn = new Map(); const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
for (const w of ways) for (let i = 1; i < w.ns.length; i++) {
  const a = w.ns[i - 1], b = w.ns[i], d = d2(a, b), co = isCore(w);
  arc(full, a, [b, d, w, i]); arc(radj, b, [a, d, w, i]); if (co) { inc(coreOut, a); inc(coreIn, b); }
  if (!w.ow) { arc(full, b, [a, d, w, i]); arc(radj, a, [b, d, w, i]); if (co) { inc(coreOut, b); inc(coreIn, a); } }
}
const useSeg = new Set(); const coreNodes = new Set([...coreOut.keys(), ...coreIn.keys()]);
const segKey = (w, i) => { w.id ??= segKey.n = (segKey.n || 0) + 1; return w.id * 5000 + i; };
function connect(n, adj, okMap) {
  const D = new Map([[n, 0]]), P = new Map(), Q = [[0, n]];
  while (Q.length) { Q.sort((a, b) => b[0] - a[0]); const [d, u] = Q.pop(); if (d > D.get(u)) continue; if (d > 5000) return false;
    if (u !== n && coreNodes.has(u) && okMap.get(u)) { let v = u; while (v !== n) { const [p, w, i] = P.get(v); if (!isCore(w)) useSeg.add(segKey(w, i)); v = p; } return true; }
    for (const [v, l, w, i] of adj.get(u) || []) { const e = d + l; if (e < (D.get(v) ?? 1e9)) { D.set(v, e); P.set(v, [u, w, i]); Q.push([e, v]); } } }
  return false;
}
// il sınırında biten otoyollara dönüş bağlantısı
const sinks = [...coreIn.keys()].filter(n => !coreOut.get(n)), srcs = [...coreOut.keys()].filter(n => !coreIn.get(n)); let syn = -1; const usedS = new Set(); let turn = 0;
const wayAt = new Map(); for (const w of ways) if (isCore(w)) { wayAt.set('e' + w.ns.at(-1), w); wayAt.set('s' + w.ns[0], w); }
for (const s of sinks) { const w = wayAt.get('e' + s); if (!w || w.c > 2 || Math.hypot(N.get(s).x, N.get(s).z) < 27000) continue; let best = null, bd = 90;
  for (const r of srcs) { if (usedS.has(r)) continue; const w2 = wayAt.get('s' + r); if (!w2 || w2.c > 2) continue; const d = d2(s, r); if (d < bd) { bd = d; best = r; } }
  if (!best) continue; usedS.add(best); turn++; const A = N.get(s), B = N.get(best), pr = N.get(w.ns.at(-2)); let dx = A.x - pr.x, dz = A.z - pr.z; const L = Math.hypot(dx, dz); dx /= L; dz /= L;
  const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2, sx = A.x - mx, sz = A.z - mz, sl = Math.hypot(sx, sz) || 1, R = Math.max(sl, 18), ids = [s];
  const add = (x, z) => { N.set(syn, { x, z }); ids.push(syn--); };
  for (let a = -30; a <= 210; a += 24) { const c = Math.cos(a * Math.PI / 180), q = Math.sin(a * Math.PI / 180); add(mx + sx / sl * R * c + dx * (50 + R * q), mz + sz / sl * R * c + dz * (50 + R * q)); }
  ids.push(best); ways.push({ ns: ids, c: 4 + Math.min(w.c, 2), ow: true, l: 2, name: 'İl Sınırı Dönüşü', ref: '', br: false, tu: false, ly: 0, ms: 50, dest: '' }); inc(coreOut, s); inc(coreIn, best);
}
log('dönüş bağlantısı', turn);
let ok = 0, fail = 0; for (const n of coreNodes) { if (!coreOut.get(n)) connect(n, full, coreOut) ? ok++ : fail++; if (!coreIn.get(n)) connect(n, radj, coreIn) ? ok++ : fail++; }
log('ikincil bağlayıcı', ok, 'bağlanamadı', fail, 'seg', useSeg.size);
// ---- segmentler -> düğüm dereceleri -> kenarlar
const segs = []; for (const w of ways) { let cur = null; for (let i = 1; i < w.ns.length; i++) { const use = isCore(w) || w.id && useSeg.has(w.id * 5000 + i); if (use) { if (!cur) segs.push(cur = { ...w, ns: [w.ns[i - 1]] }); cur.ns.push(w.ns[i]); } else cur = null; } }
const deg = new Map(); for (const s of segs) for (let i = 0; i < s.ns.length; i++) { const n = s.ns[i]; deg.set(n, (deg.get(n) || 0) + (i === 0 || i === s.ns.length - 1 ? 1 : 2)); }
let edges = []; for (const s of segs) { let a = 0; for (let i = 1; i < s.ns.length; i++) if (i === s.ns.length - 1 || deg.get(s.ns[i]) > 2) { const ns = s.ns.slice(a, i + 1); edges.push({ ...s, ns, at: ns.slice(1).map(() => (s.br ? 1 : 0) | (s.tu ? 2 : 0)), lys: ns.slice(1).map(() => s.ly) }); a = i; } }
// SCC
function scc() {
  const adj = new Map(), rev = new Map(); for (const e of edges) { const a = e.ns[0], b = e.ns.at(-1); arc(adj, a, b); arc(rev, b, a); if (!e.ow) { arc(adj, b, a); arc(rev, a, b); } }
  const seen = new Set(), ord = []; for (const s of new Set([...adj.keys(), ...rev.keys()])) { if (seen.has(s)) continue; const st = [[s, 0]]; seen.add(s); while (st.length) { const t = st.at(-1), l = adj.get(t[0]) || []; if (t[1] < l.length) { const v = l[t[1]++]; if (!seen.has(v)) { seen.add(v); st.push([v, 0]); } } else { ord.push(t[0]); st.pop(); } } }
  const comp = new Map(); let c = 0; const sz = []; for (const s of ord.reverse()) { if (comp.has(s)) continue; const st = [s]; comp.set(s, c); let k = 0; while (st.length) { const u = st.pop(); k++; for (const v of rev.get(u) || []) if (!comp.has(v)) { comp.set(v, c); st.push(v); } } sz[c++] = k; }
  let b = 0; sz.forEach((v, i) => { if (v > sz[b]) b = i; }); return n => comp.get(n) === b;
}
const km = l => (l.reduce((s, e) => { for (let i = 1; i < e.ns.length; i++) s += d2(e.ns[i - 1], e.ns[i]); return s; }, 0) / 1000).toFixed(0);
log('kenar', edges.length, km(edges) + 'km'); let inC = scc(); edges = edges.filter(e => inC(e.ns[0]) && inC(e.ns.at(-1)) && e.ns.length > 1); log('SCC sonrası', edges.length, km(edges) + 'km');
// kısa çıkmaz iki yönlüleri buda
for (let k = 0; k < 6; k++) { const dg = new Map(); for (const e of edges) { inc(dg, e.ns[0]); inc(dg, e.ns.at(-1)); } const L = e => { let s = 0; for (let i = 1; i < e.ns.length; i++) s += d2(e.ns[i - 1], e.ns[i]); return s; }; const b = edges.length; edges = edges.filter(e => !((dg.get(e.ns[0]) === 1 || dg.get(e.ns.at(-1)) === 1) && L(e) < 1500)); if (edges.length === b) break; }
// derece-2 birleştirme
function mergeAll() {
  const at = new Map(); for (const e of edges) { arc(at, e.ns[0], e); arc(at, e.ns.at(-1), e); } let m = 0;
  for (const [n, l] of at) { if (l.length !== 2) continue; let [a, b] = l; if (a === b || a.dead || b.dead) continue; if (a.c !== b.c || a.ow !== b.ow || a.l !== b.l || (a.name !== b.name && a.name && b.name) || (a.ref !== b.ref && a.ref && b.ref)) continue;
    const rv = e => { e.ns.reverse(); e.at.reverse(); e.lys.reverse(); };
    if (a.ow) { if (a.ns.at(-1) !== n) [a, b] = [b, a]; if (a.ns.at(-1) !== n || b.ns[0] !== n) continue; } else { if (a.ns.at(-1) !== n) rv(a); if (b.ns[0] !== n) rv(b); if (a.ns.at(-1) !== n || b.ns[0] !== n) continue; }
    if (a.ns[0] === b.ns.at(-1)) continue;
    a.ns = a.ns.concat(b.ns.slice(1)); a.at = a.at.concat(b.at); a.lys = a.lys.concat(b.lys); a.name ||= b.name; a.ref ||= b.ref; a.ms ||= b.ms; a.dest ||= b.dest; b.dead = true; m++;
    const en = b.ns.at(-1), q = at.get(en); const i = q.indexOf(b); if (i >= 0) q[i] = a;
  }
  edges = edges.filter(e => !e.dead); return m;
}
while (mergeAll()); log('birleşik kenar', edges.length, km(edges) + 'km');
// ---- "stroke" oluştur, yumuşat
const nodeIds = [...new Set(edges.flatMap(e => [e.ns[0], e.ns.at(-1)]))], nIdx = new Map(nodeIds.map((n, i) => [n, i])); const NP = nodeIds.map(n => ({ ...N.get(n) }));
edges.forEach((e, i) => { e.i = i; e.a = nIdx.get(e.ns[0]); e.b = nIdx.get(e.ns.at(-1)); });
const ends = NP.map(() => []); const dirAt = (e, s) => { const p = e.ns.map(n => N.get(n)); if (s) p.reverse(); let d = 0, k = 1; for (; k < p.length - 1 && d < 15; k++) d += Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z); const q = p[Math.max(1, k - (k > 1 ? 1 : 0))]; const l = Math.hypot(q.x - p[0].x, q.z - p[0].z) || 1; return [(q.x - p[0].x) / l, (q.z - p[0].z) / l]; };
for (const e of edges) { ends[e.a].push({ e, s: 0, d: dirAt(e, 0) }); ends[e.b].push({ e, s: 1, d: dirAt(e, 1) }); }
for (const l of ends) { const c = []; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const p = l[i], q = l[j]; if (p.e === q.e) continue; if (p.e.ow && q.e.ow && p.s === q.s) continue; const dot = p.d[0] * q.d[0] + p.d[1] * q.d[1]; const an = Math.acos(Math.max(-1, Math.min(1, -dot))) * 57.3; if (an > 40) continue; c.push([an + Math.abs(p.e.c - q.e.c) * 6 + (p.e.name === q.e.name ? 0 : 5) + Math.min(p.e.c, q.e.c) * .5, p, q]); } c.sort((a, b) => a[0] - b[0]); for (const [, p, q] of c) if (!p.mate && !q.mate) { p.mate = q; q.mate = p; } }
const endOf = (e, s) => ends[s ? e.b : e.a].find(x => x.e === e && x.s === s);
const strokes = []; const inS = new Set();
for (const c0 of [0, 1, 2, 3, 4, 5, 6, 7]) for (const e of edges) { if (e.c !== c0 || inS.has(e)) continue; const fwd = [], go = (e0, s, l) => { let x = endOf(e0, s).mate; while (x && !inS.has(x.e)) { inS.add(x.e); l.push([x.e, x.s === 0 ? 1 : 0]); x = endOf(x.e, x.s ^ 1).mate; } }; inS.add(e); const back = []; go(e, 1, fwd); go(e, 0, back); strokes.push([...back.reverse().map(([f, d]) => [f, d ^ 1]), [e, 1], ...fwd]); }
const DS = 4, fixed = NP.map(() => false);
for (const e of edges) { const p = e.ns.map(n => N.get(n)), L = [0]; for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z)); const n = Math.max(2, Math.round(L.at(-1) / DS)); e.dx = new Float64Array(n + 1); e.dz = new Float64Array(n + 1); e.da = new Uint8Array(n + 1); e.dl = new Int8Array(n + 1); let k = 1; for (let i = 0; i <= n; i++) { const s = L.at(-1) * i / n; while (k < p.length - 1 && L[k] < s) k++; const t = (s - L[k - 1]) / (L[k] - L[k - 1] || 1); e.dx[i] = p[k - 1].x + (p[k].x - p[k - 1].x) * t; e.dz[i] = p[k - 1].z + (p[k].z - p[k - 1].z) * t; e.da[i] = e.at[k - 1]; e.dl[i] = e.lys[k - 1]; } e.L0 = L.at(-1); }
const SIG = [22, 16, 11, 9, 8, 8, 7, 7];
for (const st of strokes) {
  const X = [], Z = [], pin = [], ref = []; st.forEach(([e, d], q) => { const n = e.dx.length; for (let k = q ? 1 : 0; k < n; k++) { const i = d ? k : n - 1 - k; X.push(e.dx[i]); Z.push(e.dz[i]); const nd = i === 0 ? e.a : i === n - 1 ? e.b : -1; pin.push(nd >= 0 && fixed[nd]); ref.push(nd); if (nd >= 0) { X[X.length - 1] = NP[nd].x; Z[Z.length - 1] = NP[nd].z; } } });
  const n = X.length, sg = Math.min(...st.map(([e]) => e.ns.length > 0 && e.rb ? 5 : SIG[e.c])), it = Math.ceil(2 * (sg / DS) ** 2); pin[0] = pin[n - 1] = true; const Y = new Float64Array(n), V = new Float64Array(n);
  for (let k = 0; k < it; k++) { for (let i = 1; i < n - 1; i++) { Y[i] = pin[i] ? X[i] : X[i] * .5 + (X[i - 1] + X[i + 1]) * .25; V[i] = pin[i] ? Z[i] : Z[i] * .5 + (Z[i - 1] + Z[i + 1]) * .25; } for (let i = 1; i < n - 1; i++) { X[i] = Y[i]; Z[i] = V[i]; } }
  let o = 0; st.forEach(([e, d], q) => { const m = e.dx.length; for (let k = 0; k < m; k++) { const i = d ? k : m - 1 - k, j = o + k; e.dx[i] = X[j]; e.dz[i] = Z[j]; } o += m - 1; });
  ref.forEach((nd, i) => { if (nd >= 0 && !fixed[nd]) { NP[nd].x = X[i]; NP[nd].z = Z[i]; fixed[nd] = true; } });
}
log('yumuşatıldı', strokes.length, 'hat');
// ---- genişlikler
const LW = [3.65, 3.5, 3.3, 3.3, 3.7, 3.6, 3.5, 3.5], SR = [2.6, 1.7, .7, .6, 1.4, 1.2, .8, .8], SL = [1, .7, .5, .6, .7, .6, .5, .5];
for (const e of edges) { e.lw = LW[e.c]; e.lf = e.ow ? e.l : Math.ceil(e.l / 2); e.lb = e.ow ? 0 : Math.max(1, Math.floor(e.l / 2)); if (!e.ow) { e.hl = e.lb * e.lw + SR[e.c]; e.hr = e.lf * e.lw + SR[e.c]; } else { e.hl = e.l * e.lw / 2 + SL[e.c]; e.hr = e.l * e.lw / 2 + SR[e.c]; } }
// ---- karşı yönleri ayır (bölünmüş yolların çakışmasını önle)
const tan = (e, i) => { const n = e.dx.length, a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), x = e.dx[b] - e.dx[a], z = e.dz[b] - e.dz[a], l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
for (let pass = 0; pass < 2; pass++) {
  const H = new Hash(24); for (const e of edges) if (e.ow && e.c < 3) for (let i = 0; i < e.dx.length; i += 2) H.add(e.dx[i], e.dz[i], [e, i]);
  const push = new Map(); let cnt = 0;
  for (const e of edges) { if (!e.ow || e.c >= 3) continue; const P = new Float64Array(e.dx.length); let any = false; for (let i = 0; i < P.length; i++) { const [tx, tz] = tan(e, i); let bd = 1e9; H.near(e.dx[i], e.dz[i], 24, ([f, j]) => { if (f === e) return; const [ux, uz] = tan(f, j); if (tx * ux + tz * uz > -.85) return; const rx = f.dx[j] - e.dx[i], rz = f.dz[j] - e.dz[i], lat = rx * -tz + rz * tx, lon = Math.abs(rx * tx + rz * tz); if (lon > 6 || lat > 0) return; const need = e.hl + f.hl + .9 + lat; if (-lat < bd) { bd = -lat; P[i] = Math.max(0, Math.min(8, need / 2)); } }); if (P[i] > .05) { any = true; cnt++; } } if (any) push.set(e, P); }
  const nAcc = NP.map(() => [0, 0, 0]); for (const e of edges) { let P = push.get(e); if (P) { for (let k = 0; k < 60; k++) { const q = P.slice(); for (let i = 0; i < P.length; i++) P[i] = q[i] * .5 + .25 * (q[Math.max(0, i - 1)] + q[Math.min(P.length - 1, i + 1)]); } } const w = e.c < 3 ? 4 - e.c : .3; for (const [nd, i] of [[e.a, 0], [e.b, e.dx.length - 1]]) { const [tx, tz] = tan(e, i), v = P ? P[i] : 0; if (!P && e.c >= 3) continue; nAcc[nd][0] += -tz * v * w; nAcc[nd][1] += tx * v * w; nAcc[nd][2] += w; } }
  for (const e of edges) { const P = push.get(e), n = e.dx.length, off = []; for (let i = 0; i < n; i++) { const [tx, tz] = tan(e, i), v = P ? P[i] : 0; off.push([-tz * v, tx * v]); } const A = nAcc[e.a], B = nAcc[e.b], da = A[2] ? [A[0] / A[2] - off[0][0], A[1] / A[2] - off[0][1]] : [0, 0], db = B[2] ? [B[0] / B[2] - off[n - 1][0], B[1] / B[2] - off[n - 1][1]] : [0, 0], bl = Math.max(1, Math.min(n - 1, 15)); for (let i = 0; i < n; i++) { const wa = Math.max(0, 1 - i / bl), wb = Math.max(0, 1 - (n - 1 - i) / bl), sa = wa * wa * (3 - 2 * wa), sb = wb * wb * (3 - 2 * wb); e.dx[i] += off[i][0] + da[0] * sa + db[0] * sb; e.dz[i] += off[i][1] + da[1] * sa + db[1] * sb; } }
  NP.forEach((p, i) => { const A = nAcc[i]; if (A[2]) { p.x += A[0] / A[2]; p.z += A[1] / A[2]; } }); log('ayırma geçişi', pass, cnt);
}
for (const e of edges) { e.dx[0] = NP[e.a].x; e.dz[0] = NP[e.a].z; e.dx[e.dx.length - 1] = NP[e.b].x; e.dz[e.dz.length - 1] = NP[e.b].z; }
// uç teğetleri: eşleşen uçlar aynı teğeti paylaşır
for (const l of ends) for (const p of l) { const e = p.e, n = e.dx.length, i = p.s ? n - 1 : 0, j = p.s ? Math.max(0, n - 2) : Math.min(n - 1, 1); const x = e.dx[j] - e.dx[i], z = e.dz[j] - e.dz[i], q = Math.hypot(x, z) || 1; p.o = [x / q, z / q]; }
for (const l of ends) for (const p of l) { let [x, z] = p.o; if (p.mate) { x -= p.mate.o[0]; z -= p.mate.o[1]; const q = Math.hypot(x, z) || 1; x /= q; z /= q; } const s = p.s ? -1 : 1; p.e[p.s ? 'h1' : 'h0'] = Math.atan2(z * s, x * s); }
// ---- son örnekleme
let tot = 0; for (const e of edges) { const n = e.dx.length, S = new Float64Array(n); for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(e.dx[i] - e.dx[i - 1], e.dz[i] - e.dz[i - 1]); let kmax = 0; const kw = Math.max(1, Math.min(4, n >> 2)), ks = []; for (let i = kw; i < n - kw; i++) { const a = Math.atan2(e.dz[i] - e.dz[i - kw], e.dx[i] - e.dx[i - kw]), b = Math.atan2(e.dz[i + kw] - e.dz[i], e.dx[i + kw] - e.dx[i]); let d = Math.abs(b - a); if (d > Math.PI) d = 2 * Math.PI - d; ks.push(d / ((S[i + kw] - S[i - kw]) / 2 || 1)); } ks.sort((a, b) => a - b); kmax = ks.length ? ks[Math.floor(ks.length * .97)] : 0;
  const step = Math.max(5, Math.min(20, Math.sqrt(8 * .08 / Math.max(kmax, 1e-4)))), m = Math.max(1, Math.round(S[n - 1] / step)); e.len = S[n - 1]; e.x = new Float64Array(m + 1); e.z = new Float64Array(m + 1); e.f = new Uint8Array(m + 1); e.ly = new Int8Array(m + 1); let k = 1; for (let i = 0; i <= m; i++) { const s = e.len * i / m; while (k < n - 1 && S[k] < s) k++; const t = Math.max(0, Math.min(1, (s - S[k - 1]) / (S[k] - S[k - 1] || 1))); e.x[i] = e.dx[k - 1] + (e.dx[k] - e.dx[k - 1]) * t; e.z[i] = e.dz[k - 1] + (e.dz[k] - e.dz[k - 1]) * t; e.f[i] = e.da[t > .5 ? k : k - 1]; e.ly[i] = e.dl[t > .5 ? k : k - 1]; } tot += m + 1; delete e.dx; }
log('örnek nokta', tot);
// ---- yükseklik
const dem = loadDEM(); log('DEM hazır');
const G = []; edges.forEach(e => { e.o = G.length; for (let i = 0; i < e.x.length; i++) G.push(0); }); const M = G.length;
const gx = new Float64Array(M), gz = new Float64Array(M), h = new Float64Array(M), Tg = new Float64Array(M), free = new Uint8Array(M), ge = new Int32Array(M), gs = new Float64Array(M), gtx = new Float64Array(M), gtz = new Float64Array(M);
for (const e of edges) { const n = e.x.length; e.ds = e.len / (n - 1); for (let i = 0; i < n; i++) { const k = e.o + i; gx[k] = e.x[i]; gz[k] = e.z[i]; ge[k] = e.i; gs[k] = i * e.ds; const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); let x = e.x[b] - e.x[a], z = e.z[b] - e.z[a]; if (i === 0) { x = Math.cos(e.h0); z = Math.sin(e.h0); } if (i === n - 1) { x = Math.cos(e.h1); z = Math.sin(e.h1); } const l = Math.hypot(x, z) || 1; gtx[k] = x / l; gtz[k] = z / l; free[k] = e.f[i] & 3 ? 1 : 0; Tg[k] = Math.max(2.2, dem(gx[k], gz[k])); } }
const nodeS = NP.map((_, i) => ends[i].map(p => p.e.o + (p.s ? p.e.x.length - 1 : 0)));
const mateK = new Int32Array(M).fill(-1); for (const l of ends) for (const p of l) if (p.mate) { const k = p.e.o + (p.s ? p.e.x.length - 1 : 0); mateK[k] = p.mate.e.o + (p.mate.s ? p.mate.e.x.length - 2 : 1); }
// yayınım: farklı aralıkları dengelemek için zaman adımı ds'e göre
const GMAX = [.05, .06, .075, .08, .07, .07, .075, .08], NSM = [6, 3, 1, 1, 1, 1, 1, 1];
function smooth(v, it, keep) {
  const o = new Float64Array(M);
  for (let q = 0; q < it; q++) {
    for (const e of edges) { const n = e.x.length, r = Math.min(.5, 60 / (e.ds * e.ds)) * .5; for (let i = 1; i < n - 1; i++) { const k = e.o + i; o[k] = v[k] + r * (v[k - 1] + v[k + 1] - 2 * v[k]); } o[e.o] = v[e.o]; o[e.o + n - 1] = v[e.o + n - 1]; }
    for (let i = 0; i < NP.length; i++) { let s = 0, w = 0; for (const p of ends[i]) { const e = p.e, k = e.o + (p.s ? e.x.length - 2 : 1), ww = (e.c === 0 ? 8 : e.c === 1 ? 5 : e.c < 4 ? 3 : .4) / Math.max(5, e.ds); s += v[k] * ww; w += ww; } const k0 = nodeS[i][0], nv = v[k0] + .5 * (s / w - v[k0]); for (const k of nodeS[i]) o[k] = nv; }
    v.set(o); if (keep) keep();
  }
}
// serbest (köprü/tünel) açıklıklar: uçlar arası doğrusal
function fillFree() {
  // düğümlerden geçen açıklıklar için gevşetme: serbest noktalar laplace, diğerleri sabit
  for (let q = 0; q < 1500; q++) { for (const e of edges) { const n = e.x.length; if (q % 2) for (let i = 1; i < n - 1; i++) { const k = e.o + i; if (free[k]) h[k] = (h[k - 1] + h[k + 1]) / 2; } else for (let i = n - 2; i > 0; i--) { const k = e.o + i; if (free[k]) h[k] = (h[k - 1] + h[k + 1]) / 2; } } for (let i = 0; i < NP.length; i++) { const ks = nodeS[i]; if (!ks.every(k => free[k])) continue; let s = 0, w = 0; for (const p of ends[i]) { const ww = p.e.c < 4 ? 1 : .15; s += ww * h[p.e.o + (p.s ? p.e.x.length - 2 : 1)]; w += ww; } for (const k of ks) h[k] = s / w; } }
}
for (const e of edges) { const n = e.x.length; for (const k of [e.o, e.o + n - 1]) { } }
for (let i = 0; i < NP.length; i++) { const t = Math.max(2.2, dem(NP[i].x, NP[i].z)); for (const k of nodeS[i]) { Tg[k] = t; } }
h.set(Tg); smooth(h, 140);
for (let q = 0; q < 700; q++) for (const e of edges) { if (e.c > 1 || (e.c === 1 && q > 220)) continue; const n = e.x.length, r = .45; if (q & 1) for (let i = 1; i < n - 1; i++) { const k = e.o + i; h[k] += r * ((h[k - 1] + h[k + 1]) / 2 - h[k]); } else { for (let i = n - 2; i > 0; i--) { const k = e.o + i; h[k] += r * ((h[k - 1] + h[k + 1]) / 2 - h[k]); } for (const s of [0, 1]) { const k = e.o + (s ? n - 1 : 0), m = mateK[k]; if (m >= 0) { const v = (h[e.o + (s ? n - 2 : 1)] + h[m]) / 2; const nd = s ? e.b : e.a; for (const kk of nodeS[nd]) h[kk] += .4 * (v - h[kk]); } } } }
fillFree();
// viyadük: uzun köprüler araziden yüksek olsun
for (const e of edges) { let i = 0; const n = e.x.length; while (i < n) { if (!(e.f[i] & 1)) { i++; continue; } let j = i; while (j < n && e.f[j] & 1) j++; const L = (j - i) * e.ds; if (L > 160) for (let k = i; k < j; k++) { const d = Math.min(k - i + (i === 0 ? 1e9 : 0), j - 1 - k + (j === n ? 1e9 : 0)) * e.ds, w = Math.min(1, d / 140), y = dem(e.x[k], e.z[k]) + 8 * w * w * (3 - 2 * w); if (h[e.o + k] < y) h[e.o + k] = y; } i = j; } }
Tg.set(h);
// ---- kesişimler
const segH = new Hash(32); for (const e of edges) for (let i = 0; i < e.x.length - 1; i++) { const k = e.o + i; segH.add((gx[k] + gx[k + 1]) / 2, (gz[k] + gz[k + 1]) / 2, k); }
const cross = []; const hw = e => Math.max(e.hl, e.hr);
for (const e of edges) for (let i = 0; i < e.x.length - 1; i++) { const a = e.o + i; segH.near((gx[a] + gx[a + 1]) / 2, (gz[a] + gz[a + 1]) / 2, 22, b => { if (b <= a) return; const f = edges[ge[b]]; if (f === e && Math.abs(a - b) < 4) return;
  const x1 = gx[a], z1 = gz[a], dx = gx[a + 1] - x1, dz = gz[a + 1] - z1, x2 = gx[b], z2 = gz[b], ex = gx[b + 1] - x2, ez = gz[b + 1] - z2, D = dx * ez - dz * ex; if (Math.abs(D) < 1e-6) return; const t = ((x2 - x1) * ez - (z2 - z1) * ex) / D, u = ((x2 - x1) * dz - (z2 - z1) * dx) / D; if (t < 0 || t > 1 || u < 0 || u > 1) return;
  const j = b - f.o; const nearNode = (e.a === f.a || e.a === f.b || e.b === f.a || e.b === f.b) && ([[e.a, i * e.ds], [e.b, e.len - i * e.ds]].some(([n, d]) => (n === f.a && Math.max(d, j * f.ds) < 40) || (n === f.b && Math.max(d, f.len - j * f.ds) < 40))); if (nearNode) return;
  const la = e.ly[i] + (e.ly[i] === 0 ? (e.f[i] & 1 ? .5 : 0) - (e.f[i] & 2 ? .5 : 0) : 0), lb = f.ly[j] + (f.ly[j] === 0 ? (f.f[j] & 1 ? .5 : 0) - (f.f[j] & 2 ? .5 : 0) : 0); let top = la > lb ? a : lb > la ? b : 0, sure = la !== lb; if (!top) top = e.c <= f.c ? a : b; const bot = top === a ? b : a; cross.push({ top, bot, sure, sin: Math.abs(D) / Math.hypot(dx, dz) / Math.hypot(ex, ez) }); }); }
log('üst/alt geçit kesişimi', cross.length, 'belirsiz', cross.filter(c => !c.sure).length);
// ---- aynı kottaki örtüşmeler (katılım/ayrılım, yan yana)
const ptH = new Hash(24); for (let k = 0; k < M; k++) ptH.add(gx[k], gz[k], k);
const cpl = []; const adjN = NP.map(() => new Set()); edges.forEach(e => { adjN[e.a].add(e.i); adjN[e.b].add(e.i); });
const related = (e, f) => { for (const n of [e.a, e.b]) { if (adjN[n].has(f.i)) return true; for (const q of adjN[n]) { const g = edges[q]; if (adjN[g.a].has(f.i) || adjN[g.b].has(f.i)) return true; } } return false; };
const relC = new Map(); const rel = (e, f) => { const k = e.i * 1e5 + f.i; let v = relC.get(k); if (v === undefined) relC.set(k, v = related(e, f)); return v; };
for (let k = 0; k < M; k++) { const e = edges[ge[k]]; const best = new Map(); ptH.near(gx[k], gz[k], 30, j => { const f = edges[ge[j]]; if (f === e) return; const rx = gx[j] - gx[k], rz = gz[j] - gz[k], lon = Math.abs(rx * gtx[k] + rz * gtz[k]), lat = Math.abs(-rx * gtz[k] + rz * gtx[k]); if (lon > 12 || Math.abs(gtx[k] * gtx[j] + gtz[k] * gtz[j]) < .75) return; const b = best.get(f.i); if (!b || lon < b[0]) best.set(f.i, [lon, lat, j]); });
  for (const [fi, [, lat, j]] of best) { const f = edges[fi], gap = lat - hw(e) - hw(f), i = k - e.o, jj = j - f.o; if ((e.f[i] & 2) !== (f.f[jj] & 2)) continue; const dl = e.ly[i] - f.ly[jj]; if (dl !== 0 && !rel(e, f)) continue; if (dl !== 0 && gap > -3) continue; if (gap > 9) continue; if (e.c < f.c) continue; if (gap > 0 && !((e.c < 4 && f.c < 4))) continue; const eq = e.c === f.c; cpl.push(k, j, gap < 0 ? (eq ? .5 : .8) : .12); } }
log('eş kot bağı', cpl.length / 3);
const CLR = 6.4, PULL = [.004, .007, .014, .014, .01, .01, .012, .014];
function constraints(cp = true) {
  if (cp) for (let i = 0; i < cpl.length; i += 3) { const k = cpl[i], j = cpl[i + 1]; if (Math.abs(h[j] - h[k]) < 7) h[k] += (h[j] - h[k]) * cpl[i + 2]; }
  for (const c of cross) { const v = CLR - (Math.min(h[c.top], h[c.top + 1]) - Math.max(h[c.bot], h[c.bot + 1])); if (v <= 0) continue; const et = edges[ge[c.top]], eb = edges[ge[c.bot]], i = c.top - et.o, j = c.bot - eb.o; let rt = .85; if (eb.f[j] & 2 || eb.ly[j] < 0) rt = .15; else if (!(et.f[i] & 1)) rt = .5; if (h[c.bot] < 2.5) rt = 1;
    const mv = (e, i0, a, half) => { const n = e.x.length, r = Math.ceil((half + 45) / e.ds); for (let q = Math.max(0, i0 - r); q <= Math.min(n - 1, i0 + 1 + r); q++) { const d = Math.max(0, (q < i0 ? i0 - q : q > i0 + 1 ? q - i0 - 1 : 0) * e.ds - half); const w = Math.max(0, 1 - d / 45); h[e.o + q] += a * w * w * (3 - 2 * w); } };
    mv(et, i, v * rt * .5, hw(eb) / Math.max(.35, c.sin)); mv(eb, j, -v * (1 - rt) * .5, hw(et) / Math.max(.35, c.sin)); }
  for (let i = 0; i < NP.length; i++) { const l = nodeS[i]; let s = 0, w = 0; for (const p of ends[i]) { const ww = p.e.c < 4 ? 4 - p.e.c : .3; s += ww * h[p.e.o + (p.s ? p.e.x.length - 1 : 0)]; w += ww; } s /= w; for (const k of l) h[k] = s; }
  for (const e of edges) { const n = e.x.length, g = GMAX[e.c] * e.ds; for (let i = 1; i < n; i++) { const k = e.o + i, d = h[k] - h[k - 1]; if (d > g) { const v = (d - g) * .5; h[k] -= v; h[k - 1] += v; } else if (d < -g) { const v = (-d - g) * .5; h[k] += v; h[k - 1] -= v; } } for (let i = n - 1; i > 0; i--) { const k = e.o + i, d = h[k] - h[k - 1]; if (d > g) { const v = (d - g) * .5; h[k] -= v; h[k - 1] += v; } else if (d < -g) { const v = (-d - g) * .5; h[k] += v; h[k - 1] -= v; } } }
  for (let k = 0; k < M; k++) if (h[k] < 1.6) h[k] = 1.6;
}
for (let q = 0; q < 260; q++) { smooth(h, 2); for (let k = 0; k < M; k++) if (!free[k]) h[k] += PULL[edges[ge[k]].c] * (Tg[k] - h[k]); constraints(); }
for (let q = 0; q < 12; q++) { smooth(h, 3); constraints(); } smooth(h, 4);
{ let bad = 0, worst = 9; for (const c of cross) { const g = Math.min(h[c.top], h[c.top + 1]) - Math.max(h[c.bot], h[c.bot + 1]); if (g < 5) bad++; worst = Math.min(worst, g); } let mg = 0, over = 0; for (const e of edges) for (let i = 1; i < e.x.length; i++) { const g = Math.abs(h[e.o + i] - h[e.o + i - 1]) / e.ds; mg = Math.max(mg, g); if (g > .095) over++; } log('açıklık<5m', bad, 'en kötü', worst.toFixed(2), 'maks eğim', mg.toFixed(3), '>%10', over); }
if (process.argv.includes('--egim')) { const by = {}; const w = []; for (const e of edges) { let m = 0, mi = 0, c = 0; for (let i = 1; i < e.x.length; i++) { const g = Math.abs(h[e.o + i] - h[e.o + i - 1]) / e.ds; if (g > .1) c++; if (g > m) { m = g; mi = i; } } (by[e.c] ??= [0, 0]); by[e.c][0] += c; by[e.c][1] += e.x.length; if (m > .15) w.push([m, e, mi]); } console.log(by); w.sort((a, b) => b[0] - a[0]); for (const [m, e, i] of w.slice(0, 25)) console.log(m.toFixed(2), 'c' + e.c, e.name, 'len', e.len.toFixed(0), 'i', i, 'f', e.f[i], 'h', h[e.o + i - 1].toFixed(1), h[e.o + i].toFixed(1), 'Tg', Tg[e.o + i].toFixed(1), 'uç', ends[e.a].length, ends[e.b].length); const near = w.filter(([m, e, i]) => cross.some(c => ge[c.top] === e.i || ge[c.bot] === e.i)).length; console.log('kesişimli', near, '/', w.length); }
// ---- genişlik geçişleri + bariyer bayrakları
const wl = new Float32Array(M), wr = new Float32Array(M); for (const e of edges) { const n = e.x.length; for (let i = 0; i < n; i++) { wl[e.o + i] = e.hl; wr[e.o + i] = e.hr; } for (const s of [0, 1]) { const p = endOf(e, s); if (!p.mate) continue; const f = p.mate.e, same = p.mate.s !== p.s; const fl = same ? f.hl : f.hr, fr = same ? f.hr : f.hl; for (let i = 0; i < n; i++) { const d = (s ? n - 1 - i : i) * e.ds, w = Math.max(0, 1 - d / 70), t = w * w * (3 - 2 * w), k = e.o + i; if (fl > e.hl) wl[k] = Math.max(wl[k], e.hl + (fl - e.hl) * t); if (fr > e.hr) wr[k] = Math.max(wr[k], e.hr + (fr - e.hr) * t); } } }
const discs = NP.map((p, i) => { const l = ends[i]; const un = l.filter(q => !q.mate).length; let r = 0; if (l.length === 1) r = 13; else if (un) { const mx = Math.max(...l.map(q => hw(q.e))); const nonLink = l.filter(q => !q.mate && q.e.c < 4).length; r = nonLink ? mx : 0; } return r; });
const flag = new Uint8Array(M); for (const e of edges) for (let i = 0; i < e.x.length; i++) flag[e.o + i] = e.f[i] & 3;
const segPt = (k, x, z) => { const dx = gx[k + 1] - gx[k], dz = gz[k + 1] - gz[k], L2 = dx * dx + dz * dz || 1; let t = ((x - gx[k]) * dx + (z - gz[k]) * dz) / L2; if (t < -.02 || t > 1.02) return null; const l = Math.sqrt(L2); return { t, lat: ((x - gx[k]) * -dz + (z - gz[k]) * dx) / l, y: h[k] + (h[k + 1] - h[k]) * t }; };
const inside = (x, z, y, self, m = .15) => { let r = false; segH.near(x, z, 30, k => { if (r || ge[k] === self) return; const q = segPt(k, x, z); if (!q || Math.abs(q.y - y) > 2.6) return; const w0 = q.lat < 0 ? wl[k] + (wl[k + 1] - wl[k]) * q.t : wr[k] + (wr[k + 1] - wr[k]) * q.t; if (Math.abs(q.lat) < w0 - m) r = true; }); return r; };
const discH = new Hash(40); discs.forEach((r, i) => { if (r) discH.add(NP[i].x, NP[i].z, i); });
let nb = 0; for (const e of edges) for (let i = 0; i < e.x.length; i++) { const k = e.o + i; for (const s of [-1, 1]) { const w = s < 0 ? wl[k] : wr[k], x = gx[k] - gtz[k] * w * s, z = gz[k] + gtx[k] * w * s; let ins = inside(x, z, h[k], e.i); if (!ins) discH.near(x, z, 30, n => { if (Math.hypot(x - NP[n].x, z - NP[n].z) < discs[n] - .15 && Math.abs(h[nodeS[n][0]] - h[k]) < 2.6) ins = true; }); if (!ins) { flag[k] |= s < 0 ? 4 : 8; nb++; } } }
log('bariyer', nb, '/', M * 2);
// ---- sinyalizasyon
const sig = readJSON('signals.json').elements.map(e => ({ x: px(e.lon), z: pz(e.lat) })); const sH = new Hash(60); sig.forEach(s => sH.add(s.x, s.z, s));
const signals = []; NP.forEach((p, i) => { const l = ends[i]; const un = l.filter(q => !q.mate && q.e.c < 4 && !q.e.rb); if (!un.length || l.length < 3) return; let near = false; sH.near(p.x, p.z, 38, s => { if (Math.hypot(s.x - p.x, s.z - p.z) < 38) near = true; }); if (near) signals.push(i); });
const cl = signals.map(() => -1); let nc = 0; signals.forEach((n, i) => { if (cl[i] >= 0) return; const st = [i]; cl[i] = nc; while (st.length) { const a = NP[signals[st.pop()]]; signals.forEach((m, j) => { if (cl[j] < 0 && Math.hypot(a.x - NP[m].x, a.z - NP[m].z) < 55) { cl[j] = nc; st.push(j); } }); } nc++; });
log('ışıklı kavşak', signals.length, 'küme', nc);
// ---- çıktı
const names = [''], nm = new Map([['', 0]]); const sid = s => { if (!nm.has(s)) { nm.set(s, names.length); names.push(s); } return nm.get(s); };
const meta = { v: 1, names, nodes: NP.flatMap((p, i) => [Math.round(p.x * 100), Math.round(p.z * 100)]), discs: discs.map(r => +r.toFixed(1)), signals, clusters: cl, edges: edges.map(e => [e.a, e.b, e.c, e.lf, e.lb, sid(e.name), sid(e.ref), e.ms || 0, e.x.length, +e.h0.toFixed(4), +e.h1.toFixed(4), +e.len.toFixed(2), sid(e.dest), e.rb ? 1 : 0]), lw: LW };
const js = Buffer.from(JSON.stringify(meta)); const pad = (4 - js.length % 4) % 4; const X = new Int32Array(M), Zi = new Int32Array(M), Y = new Int32Array(M), wL = new Uint8Array(M), wR = new Uint8Array(M);
for (const e of edges) { let ax = 0, az = 0, ay = 0; for (let i = 0; i < e.x.length; i++) { const k = e.o + i, a = Math.round(gx[k] * 100), b = Math.round(gz[k] * 100), c = Math.round(h[k] * 100); X[k] = a - ax; Zi[k] = b - az; Y[k] = c - ay; ax = a; az = b; ay = c; wL[k] = Math.min(255, Math.round(wl[k] * 10)); wR[k] = Math.min(255, Math.round(wr[k] * 10)); } }
const hd = Buffer.alloc(12); hd.writeUInt32LE(js.length + pad, 0); hd.writeUInt32LE(M, 4); hd.writeUInt32LE(0x524d5a49, 8);
const bin = Buffer.concat([hd, js, Buffer.alloc(pad, 32), Buffer.from(X.buffer), Buffer.from(Zi.buffer), Buffer.from(Y.buffer), Buffer.from(wL.buffer), Buffer.from(wR.buffer), Buffer.from(flag.buffer)]);
fs.writeFileSync(path.join(OUT, 'roads.bin'), bin); log('roads.bin', (bin.length / 1e6).toFixed(2) + 'MB', 'gz', (zlib.gzipSync(bin).length / 1e6).toFixed(2) + 'MB');
// önizleme
{ const S = 1400, r = [-85000, 100000, -100000, 65000], im = new Uint8Array(S * S * 3).fill(18), col = [[80, 160, 255], [255, 170, 60], [200, 200, 200], [120, 120, 120], [90, 220, 160], [90, 220, 160], [90, 220, 160], [120, 120, 120]]; for (let k = 0; k < M - 1; k++) { if (ge[k] !== ge[k + 1]) continue; const c = col[edges[ge[k]].c]; for (let t = 0; t < 1; t += .2) { const x = Math.round((gx[k] + (gx[k + 1] - gx[k]) * t - r[0]) / (r[1] - r[0]) * S), y = Math.round((gz[k] + (gz[k + 1] - gz[k]) * t - r[2]) / (r[3] - r[2]) * S); if (x >= 0 && y >= 0 && x < S && y < S) im.set(c, (y * S + x) * 3); } } fs.writeFileSync(path.join(ROOT, 'tools', 'cache', 'onizleme.png'), encodePNG(S, S, im)); }
