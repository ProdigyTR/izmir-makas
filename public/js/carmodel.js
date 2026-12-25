// Araç dış gövdeleri: tamamen prosedürel. Gövde = örtük yüzey (yan/üst/ön eğriler + yuvarlatılmış kesişim), detaylar aynı yüzeye izdüşürülür.
// Sözleşme: createCarVisual(id,{color,finish,quality}) ve getTrafficParts(id,lod). Yerel eksen: +Z ileri, +Y yukarı, +X aracın SOLU; orijin yerde, dingillerin ortası.
import * as THREE from 'three';
import { modelInfo, MODEL_IDS, CAR } from '/shared/cars.js';
import { getShape } from './carshapes.js';
import { atlasRect, atlasTexture, flakeNormal, plateRect, textRect, signRect } from './cartex.js';

const { sqrt, abs, min, max, hypot, cos, sin, PI, atan2, pow, round, ceil, floor } = Math;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sst = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
const MM = 1e-3;

// ---------------------------------------------------------------- eğriler
/** Kırık çizgi + Gauss benzeri yumuşatma → hızlı tablo. k: [[x,y]...] mm; sonuç metre→metre. */
export function curve(k, sig = 40, o = {}) {
  if (typeof k === 'number') { const c = k * MM; return () => c; }
  if (k.length === 1) { const c = k[0][1] * MM; return () => c; }
  k = k.map(p => [p[0] * (o.xs ?? MM), p[1] * MM]).sort((a, b) => a[0] - b[0]);
  if (o.sym) { const m = k.filter(p => p[0] > 1e-6).map(p => [-p[0], p[1]]).reverse(); k = [...m, ...k]; }
  const s = sig * (o.xs ?? MM), pad = 3.2 * s + 1e-4, a = k[0][0] - pad, b = k[k.length - 1][0] + pad, n = o.n || 900, st = (b - a) / (n - 1); let v = new Float64Array(n);
  const sl0 = (k[1][1] - k[0][1]) / (k[1][0] - k[0][0] || 1), e = k.length - 1, sl1 = (k[e][1] - k[e - 1][1]) / (k[e][0] - k[e - 1][0] || 1); let j = 0;
  for (let i = 0; i < n; i++) { const x = a + i * st; if (x <= k[0][0]) v[i] = k[0][1] + (x - k[0][0]) * sl0; else if (x >= k[e][0]) v[i] = k[e][1] + (x - k[e][0]) * sl1; else { while (k[j + 1][0] < x) j++; const t = (x - k[j][0]) / (k[j + 1][0] - k[j][0] || 1); v[i] = lerp(k[j][1], k[j + 1][1], t); } }
  const w = max(1, round(s / st * .98)); if (sig > 0) for (let p = 0; p < 3; p++) { const c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + v[i]; const q = new Float64Array(n); for (let i = 0; i < n; i++) { const h = min(w, i, n - 1 - i); q[i] = (c[i + h + 1] - c[i - h]) / (2 * h + 1); } v = q; }
  const f = x => { let t = (x - a) / st; if (t <= 0) return v[0]; if (t >= n - 1) return v[n - 1]; const i = t | 0; t -= i; return v[i] + (v[i + 1] - v[i]) * t; };
  f.slope = x => (f(x + st * 2) - f(x - st * 2)) / (4 * st); f.max = () => { let m = -1e9; for (const q of v) if (q > m) m = q; return m; }; f.add = c => { for (let i = 0; i < n; i++) v[i] += c; }; return f;
}
const rmax = (a, b, r) => { const u = a + r, v = b + r; return u <= 0 || v <= 0 ? (a > b ? a : b) : sqrt(u * u + v * v) - r; };

// ---------------------------------------------------------------- örtük yüzey
const solids = new Map();
/** Bir model için derlenmiş yüzey fonksiyonları: B gövde, G kabin, U birleşim. Koordinat: (x sol+, y yukarı, d ön tampondan geriye) metre. */
export function solid(id) {
  if (solids.has(id)) return solids.get(id);
  const inf = modelInfo(id), sh = getShape(id), [L, Wd, H] = inf.dim, W2 = Wd / 2, fo = inf.fo, wb = inf.wb, F = wb / 2 + fo;
  const tr = (sh.tire || inf.tire || [.35, .235, 17]), R = tr[0];
  const top = curve(sh.top, sh.ts ?? 45), crown = curve(sh.crown ?? 30, 70), wid = curve(sh.wid, sh.wsm ?? 70), sill = curve(sh.sill ?? 200, 60), sec = curve(sh.sec, sh.ss ?? .7, { xs: .01 }), face = curve(sh.face, sh.fs ?? 14), pf = curve(sh.pf, 45, { sym: 1 }), tail = curve(sh.tail, sh.rs ?? 11), pr = curve(sh.pr, 45, { sym: 1 }), rst = curve(sh.rst ?? 45, 60);
  const rec = sh.rec, cp = sh.cp ?? 2.6, rsb = (sh.rsb ?? 40) * MM, rf = (sh.rf ?? 50) * MM, rr = (sh.rr ?? 45) * MM, fl = (sh.fl || [0, 100, 0, 100]).map(v => v * MM), Ra = (sh.ar || [R * 1000 + 45, R * 1000 + 45]).map(v => v * MM), dw = [fo, fo + wb], sadd = sh.side, tadd = sh.topadd, fadd = sh.fadd, radd = sh.radd;
  const flare = (d, y) => { let s = 0; for (let i = 0; i < 2; i++) { const h = fl[i * 2]; if (!h) continue; const rho = hypot(d - dw[i], y - R), w = fl[i * 2 + 1]; if (rho < Ra[i] + w) s += h * (1 - sst(Ra[i] + w * .12, Ra[i] + w, rho)); } return s; };
  const wAt = (d, y) => { const ys = sill(d), yt = top(d) - crown(d), v = (y - ys) / (yt - ys); return W2 - wid(d) - sec(v) + flare(d, y) + (sadd ? sadd(d * 1e3, y * 1e3, v) * MM : 0); };
  const topAt = (x, d) => { const w = W2 - wid(d); return top(d) - crown(d) * pow(min(1.1, x / w), cp) + (tadd ? tadd(x * 1e3, d * 1e3) * MM : 0); };
  const B = (x, y, d) => {
    x = abs(x); const sl = top.slope(d); let m = rmax((y - topAt(x, d)) / sqrt(1 + sl * sl), x - wAt(d, y), rst(d));
    m = rmax(m, sill(d) - y, rsb); m = rmax(m, face(y) + pf(x) - d + (fadd ? fadd(x * 1e3, y * 1e3) * MM : 0), rf); return rmax(m, d - (L - tail(y) - pr(x) - (rec ? rec[3] * MM * sst(rec[0] + 26, rec[0] - 6, x * 1e3) * sst(rec[1] - 10, rec[1] + 16, y * 1e3) * sst(rec[2] + 10, rec[2] - 16, y * 1e3) : 0) - (radd ? radd(x * 1e3, y * 1e3) * MM : 0)), rr);
  };
  let G = null, U = B, roof = null, gw = null, belt = null, gwAt = null, roofY = null, back = null;
  if (sh.roof) {
    roof = curve(sh.roof, sh.gs ?? 60); const Hr = H - (sh.hx || 0) * MM; roof.add(Hr - roof.max()); belt = curve(sh.belt, 60); gw = curve(sh.gw, 80); const th = curve(sh.th ?? 160, 80), tp = sh.tp ?? 1.3, rc = curve(sh.rcr ?? 35, 80), rg = curve(sh.rg ?? 70, 60), pw = (sh.pw ?? 130) * MM, prr = (sh.prr ?? 60) * MM, mid0 = sh.wt * MM, mid1 = sh.rt * MM, gadd = sh.gadd; back = sh.back ? curve(sh.back, 20) : null; const pb = sh.pb ? curve(sh.pb, 40, { sym: 1 }) : null;
    const gk = sh.gk ?? .02; gwAt = (d, y) => { const b = belt(d), u = (y - b) / (Hr - b); return W2 - gw(d) - (u > 0 ? th(d) * pow(u, tp) : u * gk); };
    roofY = (x, d) => { const xn = min(1.15, x / (W2 - gw(d) - .06)), q = xn * xn, m = sst(mid0, mid1, d); return roof(d - pw * q * (1 - m) + prr * q * m) - rc(d) * q + (gadd ? gadd(x * 1e3, d * 1e3) * MM : 0); };
    const gd0 = sh.roof[0][0] * MM, gd1 = back ? L + .1 : sh.roof[sh.roof.length - 1][0] * MM, thAv = th(L / 2) / (Hr - belt(L / 2)), cs = 1 / sqrt(1 + thAv * thAv);
    G = (x, y, d) => { x = abs(x); const sl = roof.slope(d); let m = rmax((y - roofY(x, d)) / sqrt(1 + sl * sl), (x - gwAt(d, y)) * cs, rg(d)); if (back) m = rmax(m, d - (L - back(y) - (pb ? pb(x) : 0)), (sh.rbk ?? 60) * MM); return max(m, gd0 - d, d - gd1, belt(d) - .3 - y); };
    const bl = curve(sh.bl ?? 12, 50);
    U = (x, y, d) => { const a = B(x, y, d), b = G(x, y, d), k = max(.004, bl(d)), h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * .25; };
    const sm = (p, q) => (x, y, d) => { const a = p(x, y, d), b = q(x, y, d), k = max(.004, bl(d)), h = max(k - abs(a - b), 0) / k; return a - h * h * k * .25; };
    const S = { fB: sm(B, G), fG: sm(G, B) }; G.f = S.fG; B.f = S.fB;
  } else B.f = B;
  const o = { id, inf, sh, L, W2, H, F, fo, wb, R, tr, Ra, dw, B, G, U, top, crown, wid, sill, wAt, topAt, roof, belt, gw, gwAt, roofY, back }; solids.set(id, o); return o;
}
const grad = (f, x, y, d, e = .004) => { const a = f(x + e, y, d) - f(x - e, y, d), b = f(x, y + e, d) - f(x, y - e, d), c = f(x, y, d + e) - f(x, y, d - e), l = 1 / (hypot(a, b, c) || 1); return [a * l, b * l, c * l]; };
/** f işaret değiştirene kadar ilerle, sonra kökü daralt */
function march(f, sg, o, v, tmax, st0 = .004) {
  const at = t => sg * f(o[0] + v[0] * t, o[1] + v[1] * t, o[2] + v[2] * t); let t = 0, a = at(0); if (a >= 0) return 0;
  for (let i = 0; i < 260 && t < tmax; i++) { const nt = t + min(.07, max(-a * .8, st0)), b = at(nt); if (b >= 0) { let t0 = t, t1 = nt, f0 = a, f1 = b; for (let k = 0; k < 7; k++) { const m = k % 3 === 2 ? (t0 + t1) / 2 : t0 + (t1 - t0) * (-f0 / (f1 - f0 || 1e-9)), q = at(m); if (abs(q) < 2e-6) return m; if (q < 0) { t0 = m; f0 = q; } else { t1 = m; f1 = q; } } return (t0 * f1 - t1 * f0) / (f1 - f0 || 1e-9); } t = nt; a = b; } return -1;
}

// ---------------------------------------------------------------- kabuk ağı (yuvarlatılmış kutu topolojisi)
function shell(f, C, R) {
  const P = [], T = [], key = new Map(), inn = (x, y, d) => { const di = clamp(d, C.d0 + C.r0, C.d1 - C.r1), lo = C.lo(di), hi = C.hi(di); let y0 = lo + C.rb, y1 = hi - C.rt; if (y1 < y0) y0 = y1 = (lo + hi) / 2; return [clamp(x, 0, max(0.02, C.xw(di) - C.rx)), clamp(y, y0, y1), di]; };
  const ys = d => { const di = clamp(d, C.d0 + C.r0, C.d1 - C.r1), lo = C.lo(di), hi = C.hi(di); let y0 = lo + C.rb, y1 = hi - C.rt; if (y1 < y0) y0 = y1 = (lo + hi) / 2; return [...R.b.map(t => lo + (y0 - lo) * t), ...R.v.map(v => clamp(lo + v * (hi - lo), y0, y1)), ...R.t.map(t => y1 + (hi - y1) * t)]; };
  const xs = d => { const w = C.xw(clamp(d, C.d0 + C.r0, C.d1 - C.r1)), a = max(.02, w - C.rx); return [...R.xi.map(t => a * t), ...R.xm.map(t => a + (w - a) * t)]; };
  const vert = (x, y, d) => { const i = inn(x, y, d); let v = [x - i[0], y - i[1], d - i[2]]; const l = hypot(...v) || 1; v = v.map(q => q / l); let t = march(f, 1, i, v, 3); if (t < 0) t = l; const p = [i[0] + v[0] * t, i[1] + v[1] * t, i[2] + v[2] * t], k = p.map(q => round(q * 5e4)).join(); let id = key.get(k); if (id === undefined) { id = P.length; P.push(p); key.set(k, id); } return id; };
  const sheet = (n, m, fn) => { const g = []; for (let i = 0; i < n; i++) { g[i] = []; for (let j = 0; j < m; j++) g[i][j] = fn(i, j); } for (let i = 0; i < n - 1; i++) for (let j = 0; j < m - 1; j++) { const a = g[i][j], b = g[i + 1][j], c = g[i + 1][j + 1], e = g[i][j + 1]; const d1 = hypot(P[a][0] - P[c][0], P[a][1] - P[c][1], P[a][2] - P[c][2]), d2 = hypot(P[b][0] - P[e][0], P[b][1] - P[e][1], P[b][2] - P[e][2]); if (d1 <= d2) { if (a !== b && b !== c && a !== c) T.push(a, b, c); if (a !== c && c !== e && a !== e) T.push(a, c, e); } else { if (a !== b && b !== e && a !== e) T.push(a, b, e); if (b !== c && c !== e && b !== e) T.push(b, c, e); } } };
  const cols = R.cols, YS = cols.map(ys), XS = cols.map(xs), W = d => C.xw(clamp(d, C.d0 + C.r0, C.d1 - C.r1)), top = d => { const y = ys(d); return y[y.length - 1]; };
  sheet(cols.length, YS[0].length, (i, j) => vert(W(cols[i]), YS[i][j], cols[i])); const nSide = T.length;
  sheet(cols.length, XS[0].length, (i, j) => vert(XS[i][j], top(cols[i]), cols[i]));
  for (const [on, d] of [[C.front, C.d0], [C.rear, C.d1]]) if (on) { const y = ys(d), x = xs(d); sheet(x.length, y.length, (i, j) => vert(x[i], y[j], d)); }
  if (C.bottom) { const bx = [0, .4, 1]; sheet(cols.length, 3, (i, j) => { const w = W(cols[i]), a = w - C.rx * .5; return vert(a + (w - a) * bx[j], YS[i][0], cols[i]); }); }
  return { P, T, nSide };
}
/** g(p)>=0 olan kısmı tut */
function clip(M, g) {
  const { P } = M, val = P.map(p => { const v = g(p); return abs(v) < 2e-4 ? 0 : v; }), T = [], ek = new Map(); let any = false; for (const v of val) if (v < 0) { any = true; break; } if (!any) return M;
  const cut = (a, b) => { const k = a < b ? a * 1e6 + b : b * 1e6 + a; let id = ek.get(k); if (id !== undefined) return id; let t0 = 0, t1 = 1, f0 = val[a], f1 = val[b], t = .5; const pa = P[a], pb = P[b]; let q; for (let i = 0; i < 6; i++) { t = i === 3 ? (t0 + t1) / 2 : t0 + (t1 - t0) * f0 / (f0 - f1 || 1e-9); q = pa.map((v, n) => lerp(v, pb[n], t)); const v = g(q); if (abs(v) < 1e-5) break; if ((v > 0) === (f0 > 0)) { t0 = t; f0 = v; } else { t1 = t; f1 = v; } } id = P.length; P.push(q); val.push(0); ek.set(k, id); return id; };
  for (let i = 0; i < M.T.length; i += 3) { const v = [M.T[i], M.T[i + 1], M.T[i + 2]], s = v.map(q => val[q]); if (s.every(q => q >= 0)) { if (s.some(q => q > 0)) T.push(...v); continue; } if (s.every(q => q <= 0)) continue; const poly = []; for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3]; if (val[a] >= 0) poly.push(a); if ((val[a] > 0 && val[b] < 0) || (val[a] < 0 && val[b] > 0)) poly.push(cut(a, b)); } for (let k = 1; k < poly.length - 1; k++) T.push(poly[0], poly[k], poly[k + 1]); }
  return { P, T };
}

// ---------------------------------------------------------------- 2B yardımcılar
function sdPoly(p, x, y) { let d = 1e9, s = 1; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const ex = p[j][0] - p[i][0], ey = p[j][1] - p[i][1], wx = x - p[i][0], wy = y - p[i][1], t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-12), 0, 1), bx = wx - ex * t, by = wy - ey * t; d = min(d, bx * bx + by * by); const c1 = y >= p[i][1], c2 = y < p[j][1], c3 = ex * wy > ey * wx; if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s; } return s * sqrt(d); }
/** Köşe yuvarlatma; nokta 3. eleman = kendi yarıçapı */
function roundPoly(p, r, closed = true, seg = 4) {
  const o = [], n = p.length; for (let i = 0; i < n; i++) {
    const b = p[i], a = p[(i + n - 1) % n], c = p[(i + 1) % n], rr = b[2] ?? r; if ((!closed && (i === 0 || i === n - 1)) || !rr) { o.push([b[0], b[1]]); continue; }
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = hypot(...u), lv = hypot(...v), cs = clamp((u[0] * v[0] + u[1] * v[1]) / (lu * lv || 1), -1, 1); if (cs < -.998) { o.push([b[0], b[1]]); continue; }
    const t = min(rr / Math.tan(Math.acos(cs) / 2), lu * .48, lv * .48), s = [b[0] + u[0] / lu * t, b[1] + u[1] / lu * t], e = [b[0] + v[0] / lv * t, b[1] + v[1] / lv * t]; for (let k = 0; k <= seg; k++) { const q = k / seg, i0 = (1 - q) * (1 - q), i1 = 2 * q * (1 - q), i2 = q * q; o.push([s[0] * i0 + b[0] * i1 + e[0] * i2, s[1] * i0 + b[1] * i1 + e[1] * i2]); }
  } return o;
}
function catmull(p, closed, h) { const n = p.length, o = [], g = i => closed ? p[(i + n) % n] : p[clamp(i, 0, n - 1)]; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = g(i - 1), b = g(i), c = g(i + 1), d = g(i + 2), m = max(1, ceil(hypot(c[0] - b[0], c[1] - b[1]) / h)); for (let k = 0; k < m; k++) { const t = k / m, t2 = t * t, t3 = t2 * t; o.push([0, 1].map(q => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3))); } } if (!closed) o.push([p[n - 1][0], p[n - 1][1]]); return o; }
function resample(p, h, closed) { const o = [], n = p.length; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = p[i], b = p[(i + 1) % n], l = hypot(b[0] - a[0], b[1] - a[1]), m = max(1, ceil(l / h - .01)); for (let k = 0; k < m; k++) o.push([lerp(a[0], b[0], k / m), lerp(a[1], b[1], k / m)]); } if (!closed) o.push([p[n - 1][0], p[n - 1][1]]); return o; }
const clipLine = (p, a, b) => { const o = [], ex = b[0] - a[0], ey = b[1] - a[1]; for (let i = 0; i < p.length; i++) { const u = p[i], v = p[(i + 1) % p.length], du = ex * (u[1] - a[1]) - ey * (u[0] - a[0]), dv = ex * (v[1] - a[1]) - ey * (v[0] - a[0]); if (du >= 0) o.push(u); if ((du > 0 && dv < 0) || (du < 0 && dv > 0)) { const t = du / (du - dv); o.push([lerp(u[0], v[0], t), lerp(u[1], v[1], t)]); } } return o; };
const clipHalf = (p, ax, v, s) => { const o = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], da = (a[ax] - v) * s, db = (b[ax] - v) * s; if (da >= 0) o.push(a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); o.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t)]); } } return o; };
/** Çokgeni ızgara hücrelerine böl → [[a,b]...], üçgenler */
function tess(poly, gx, gy) {
  const V = [], T = [], key = new Map(), id = p => { const k = round(p[0] * 2e5) + ',' + round(p[1] * 2e5); let i = key.get(k); if (i === undefined) { i = V.length; V.push([p[0], p[1]]); key.set(k, i); } return i; };
  for (let i = 0; i < gx.length - 1; i++) { let c = clipHalf(clipHalf(poly, 0, gx[i], 1), 0, gx[i + 1], -1); if (c.length < 3) continue; for (let j = 0; j < gy.length - 1; j++) { const q = clipHalf(clipHalf(c, 1, gy[j], 1), 1, gy[j + 1], -1); if (q.length < 3) continue; const ids = []; for (const p of q) { const k = id(p); if (ids[ids.length - 1] !== k) ids.push(k); } if (ids[0] === ids[ids.length - 1]) ids.pop(); if (ids.length < 3) continue; if (ids.length === 3) { T.push(...ids); continue; } if (ids.length === 4 && new Set(ids).size === 4 && convex(ids.map(k => V[k]))) { T.push(ids[0], ids[1], ids[2], ids[0], ids[2], ids[3]); continue; } const pts = ids.map(k => new THREE.Vector2(...V[k])); for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) T.push(ids[t[0]], ids[t[1]], ids[t[2]]); } }
  return { V, T };
}
const sub2 = (M, polys) => { let m = { P: M.V.map(v => [v[0], v[1], 0]), T: M.T }; for (const q of polys) m = clip(m, p => sdPoly(q, p[0], p[1]) + 4); return { V: m.P, T: m.T }; };
const convex = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]); if (abs(z) < 1e-12) continue; if (s && Math.sign(z) !== s) return false; s = Math.sign(z); } return true; };

// ---------------------------------------------------------------- tampon
const colCache = new Map(), col = h => { let c = colCache.get(h); if (!c) { const k = new THREE.Color(h); c = [k.r, k.g, k.b]; colCache.set(h, c); } return c; };
class Buf {
  constructor() { this.p = []; this.n = []; this.c = []; this.u = []; this.m = []; this.h = []; this.i = []; }
  get tris() { return this.i.length / 3; }
  add(P, N, T, s, uv) { // P,N dünya koordinatında
    const o = this.p.length / 3, c = s.c ? col(s.c) : [1, 1, 1], cf = s.cf; for (let k = 0; k < P.length; k++) { this.p.push(...P[k]); this.n.push(...N[k]); const q = cf ? cf(P[k], k) : c; this.c.push(q[0], q[1], q[2]); if (uv) this.u.push(uv[k][0], uv[k][1]); else this.u.push(s.u ?? 0, s.v ?? 0); this.m.push(s.rg ?? .6, s.mt ?? 0); this.h.push(s.ch ?? 0); }
    for (let t = 0; t < T.length; t += 3) { const a = P[T[t]], b = P[T[t + 1]], d = P[T[t + 2]], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2], nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, n0 = N[T[t]], n1 = N[T[t + 1]], n2 = N[T[t + 2]], s2 = nx * (n0[0] + n1[0] + n2[0]) + ny * (n0[1] + n1[1] + n2[1]) + nz * (n0[2] + n1[2] + n2[2]); if (nx * nx + ny * ny + nz * nz < 1e-18) continue; if (s2 >= 0) this.i.push(o + T[t], o + T[t + 1], o + T[t + 2]); else this.i.push(o + T[t], o + T[t + 2], o + T[t + 1]); }
  }
  geo(k = 'pncumh') { if (!this.i.length) return null; const g = new THREE.BufferGeometry(), A = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); A('position', this.p, 3); A('normal', this.n, 3); if (k.includes('c')) A('color', this.c, 3); if (k.includes('u')) A('uv', this.u, 2); if (k.includes('m')) A('rm', this.m, 2); if (k.includes('h')) A('ch', this.h, 1); g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
}
export const CH = { N: 0, DRL: 1, LOW: 2, HIGH: 3, TAIL: 4, BRK: 5, INL: 6, INR: 7, REV: 8, TB: 9, IN: 20 };

/** Yuvarlatılmış kutu (merkezde) */
export function rbox(w, h, d, r, n = 3) { r = min(r, w / 2, h / 2, d / 2); const g = new THREE.BoxGeometry(w, h, d, n * 2 + 1, n * 2 + 1, n * 2 + 1), p = g.attributes.position, m = g.attributes.normal, hw = [w / 2, h / 2, d / 2], seg = n * 2 + 1; const rem = (v, H) => { const t = v / H, i = round((t + 1) / 2 * seg), e = H - r; if (i <= n) return -e - r * (1 - i / n) * 1; if (i >= seg - n) return e + r * (i - (seg - n)) / n; return v; }; for (let i = 0; i < p.count; i++) { const v = [rem(p.getX(i), hw[0]), rem(p.getY(i), hw[1]), rem(p.getZ(i), hw[2])], q = v.map((a, k) => clamp(a, -(hw[k] - r), hw[k] - r)), e = v.map((a, k) => a - q[k]), l = hypot(...e) || 1; p.setXYZ(i, ...q.map((a, k) => a + e[k] / l * r)); m.setXYZ(i, ...e.map(a => a / l)); } return g; }

// ---------------------------------------------------------------- model kurucu
const HSZ = [45, 95, 190, 420], OFF = [2.5, 5, 9, 16];
class Kit {
  constructor(id, lod) { this.id = id; this.lod = lod; this.S = solid(id); const S = this.S; this.L = S.L * 1e3; this.W = S.W2 * 1e3; this.H = S.H * 1e3; this.b = {}; for (const k of ['paint', 'paintB', 'rest', 'restB', 'glass', 'cover', 'lamp', 'lampB', 'tail', 'int']) this.b[k] = new Buf(); this.cuts = []; this.gcuts = []; this.an = { headL: null, tailL: null, exhaust: [], plates: [] }; this.white = atlasRect('white'); }
  buf(n) { if (this.lod >= 2) n = { paintB: 'paint', restB: 'rest', cover: 'rest', lamp: 'rest', lampB: 'rest', int: 'rest' }[n] || n; if (this.lod === 3) n = { glass: 'rest', tail: 'rest' }[n] || n; return this.b[n]; }
  /** izdüşüm: mm giriş, [x,y,d] m çıkış */
  prj(k, a, b, f) {
    const S = this.S; a *= MM; b *= MM; f = f || S.U; let o, v, m; if (k === 'F') { o = [a, b, -.06]; v = [0, 0, 1]; m = 3.6; } else if (k === 'R') { o = [a, b, S.L + .06]; v = [0, 0, -1]; m = 3; } else if (k === 'S') { o = [S.W2 + .12, b, a]; v = [-1, 0, 0]; m = S.W2; } else { o = [a, S.H + .15, b]; v = [0, -1, 0]; m = S.H; }
    const t = march(f, -1, o, v, m, .005); if (t < 0) { const q = [o[0] + v[0] * .4, o[1] + v[1] * .4, o[2] + v[2] * .4]; q.miss = 1; return q; } return [o[0] + v[0] * t, o[1] + v[1] * t, o[2] + v[2] * t];
  }
  /** yerel (x,y,d) ağını tampona yaz; ay: -1 de ekle */
  emit(P, N, T, s, mir, uv) {
    const F = this.S.F, bk = s.b || (s.ch ? (s.ch === CH.TAIL || s.ch === CH.BRK || s.ch === CH.TB ? (this.lod >= 2 ? 'tail' : 'lamp') : 'lamp') : 'rest'), B = this.buf(bk), st = { ...s }; if (!uv && !st.u) { st.u = this.white.cu; st.v = this.white.cv; }
    if (bk === 'paint' || bk === 'paintB') uv = P.map(p => [(p[2] + p[0] * .7) * 5, (p[1] + p[0] * .5) * 5]);
    if (bk === 'tail' && this.lod === 2) st.c = '#ffffff'; if (s.ch === CH.IN) st.ch = CH.INL; if (s.only !== -1) B.add(P.map(p => [p[0], p[1], F - p[2]]), N.map(n => [n[0], n[1], -n[2]]), T, st, uv);
    if (mir) { if (s.ch === CH.IN) st.ch = CH.INR; if (s.tx && uv) uv = uv.map(q => [s.tx.u0 + s.tx.u1 - q[0], q[1]]); B.add(P.map(p => [-p[0], p[1], F - p[2]]), N.map(n => [-n[0], n[1], -n[2]]), T, st, uv); }
  }
  f(on) { return on === 'B' ? this.S.B : on === 'G' ? this.S.G : this.S.U; }
  lines(k, p, h) { // eşit yay uzunluklu ızgara çizgileri
    const out = []; for (const ax of [0, 1]) { let a = 1e9, b = -1e9, m = 0; for (const q of p) { a = min(a, q[ax]); b = max(b, q[ax]); m += q[1 - ax] / p.length; } const n = 24, acc = [0]; let pr = null; const g = []; if ((k === 'F' || k === 'R') && ax === 0 || k === 'T' && ax === 1 || k !== 'S' && ax === 1) { for (let i = 0; i <= n; i++) { const v = lerp(a, b, i / n), q = ax ? this.prj(k, m, v) : this.prj(k, v, m); if (pr) acc.push(acc[i - 1] + min(.3, hypot(q[0] - pr[0], q[1] - pr[1], q[2] - pr[2])) * 1e3); pr = q; } } else for (let i = 1; i <= n; i++) acc.push((b - a) * i / n); const tot = acc[n], c = max(1, ceil(tot / h - .15)); let j = 0; for (let i = 0; i <= c; i++) { const t = tot * i / c; while (j < n - 1 && acc[j + 1] < t) j++; g.push(lerp(a, b, (j + (t - acc[j]) / (acc[j + 1] - acc[j] || 1)) / n)); } g[0] = a - .01; g[c] = b + .01; out.push(g); } return out;
  }
  /** ağ üçgenlerinin izdüşüm listesi (düşük ayrıntı) */
  tl(k, on) {
    const key = k + (on || 'U'); this._tl ||= {}; if (this._tl[key]) return this._tl[key]; const out = [], sg = k === 'F' ? [2, -1] : k === 'R' ? [2, 1] : k === 'S' ? [0, 1] : [1, 1], c = k === 'S' ? [2, 1] : k === 'T' ? [0, 2] : [0, 1];
    for (const [nm, M] of [['B', this.mB], ['G', this.mG]]) { if (!M || (on === 'B' && nm !== 'B') || (on === 'G' && nm !== 'G')) continue; const N = M.N ||= M.P.map(p => grad(this.S.U, ...p)); for (let i = 0; i < M.T.length; i += 3) { const id = [M.T[i], M.T[i + 1], M.T[i + 2]], n = id.reduce((a, q) => a + N[q][sg[0]] * sg[1], 0); if (n < .06) continue; const q = id.map(j => [M.P[j][c[0]] * 1e3, M.P[j][c[1]] * 1e3]); let ar = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]); if (abs(ar) < 1) continue; if (ar < 0) { id.reverse(); q.reverse(); ar = -ar; } out.push({ q, ar, p: id.map(j => M.P[j]), n: id.map(j => N[j]), b: [min(q[0][0], q[1][0], q[2][0]), max(q[0][0], q[1][0], q[2][0]), min(q[0][1], q[1][1], q[2][1]), max(q[0][1], q[1][1], q[2][1])] }); } } return this._tl[key] = out;
  }
  /** yamaları ağ yüzeylerine birebir oturt: batma ve z-çakışması olmaz */
  conf(k, polys, s, off, mir, uvf) {
    const TL = this.tl(k, s.on), ax = k === 'S' ? 0 : k === 'T' ? 1 : 2, FR = (k === 'F' || k === 'R') && s.on !== 'G' && s.w !== 0; let dl = 0;
    if (FR) { let a = 1e9, b = -1e9; for (const p of polys) for (const q of p) { a = min(a, q[1]); b = max(b, q[1]); } const h = this.prj(k, this.W * .3, (a + b) / 2, this.S.B), D = this.wd(k, s); dl = h.miss ? 0 : k === 'F' ? h[2] + D : this.S.L - h[2] + D; }
    const run = (pl, neg) => {
      const P = [], N = [], T = [], U = []; for (const poly of pl) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const q of poly) { a = min(a, q[0]); b = max(b, q[0]); c = min(c, q[1]); d = max(d, q[1]); } const m = [(a + b) / 2, (c + d) / 2]; let ref = null; for (const t of TL) { if (t.b[0] > b || t.b[1] < a || t.b[2] > d || t.b[3] < c) continue; let q = poly; for (let e = 0; e < 3 && q.length > 2; e++) q = clipLine(q, t.q[e], t.q[(e + 1) % 3]); if (q.length < 3) continue;
        if (dl) { const dv = t.p.map(p => k === 'F' ? dl - p[2] : dl - (this.S.L - p[2])); if (dv[0] < 0 && dv[1] < 0 && dv[2] < 0) continue; if (dv[0] < 0 || dv[1] < 0 || dv[2] < 0) { const e = v => { const w1 = ((v[0] - t.q[0][0]) * (t.q[2][1] - t.q[0][1]) - (v[1] - t.q[0][1]) * (t.q[2][0] - t.q[0][0])) / t.ar, w2 = ((t.q[1][0] - t.q[0][0]) * (v[1] - t.q[0][1]) - (t.q[1][1] - t.q[0][1]) * (v[0] - t.q[0][0])) / t.ar; return dv[0] * (1 - w1 - w2) + dv[1] * w1 + dv[2] * w2; }, o = []; for (let i = 0; i < q.length; i++) { const u = q[i], w = q[(i + 1) % q.length], eu = e(u), ew = e(w); if (eu >= 0) o.push(u); if ((eu >= 0) !== (ew >= 0)) { const f = eu / (eu - ew); o.push([lerp(u[0], w[0], f), lerp(u[1], w[1], f)]); } } q = o; if (q.length < 3) continue; } }
        let ar = 0; for (let i = 1; i < q.length - 1; i++) ar += (q[i][0] - q[0][0]) * (q[i + 1][1] - q[0][1]) - (q[i][1] - q[0][1]) * (q[i + 1][0] - q[0][0]); if (abs(ar) < (this.lod > 1 ? 60 : 8)) continue; const bar = v => { const w1 = ((v[0] - t.q[0][0]) * (t.q[2][1] - t.q[0][1]) - (v[1] - t.q[0][1]) * (t.q[2][0] - t.q[0][0])) / t.ar, w2 = ((t.q[1][0] - t.q[0][0]) * (v[1] - t.q[0][1]) - (t.q[1][1] - t.q[0][1]) * (v[0] - t.q[0][0])) / t.ar; return [1 - w1 - w2, w1, w2]; }, cx = q.reduce((o, v) => [o[0] + v[0] / q.length, o[1] + v[1] / q.length], [0, 0]), w = bar(cx), dep = t.p[0][ax] * w[0] + t.p[1][ax] * w[1] + t.p[2][ax] * w[2], hit = this.prj(k, cx[0], cx[1], this.f(s.on)); if (!hit.miss && abs(hit[ax] - dep) > (this.lod > 1 ? .22 : .12)) continue; const o = P.length; for (const v of q) { const g = bar(v), nn = [0, 1, 2].map(i => t.n[0][i] * g[0] + t.n[1][i] * g[1] + t.n[2][i] * g[2]), l = hypot(...nn) || 1; P.push([0, 1, 2].map(i => t.p[0][i] * g[0] + t.p[1][i] * g[1] + t.p[2][i] * g[2] + nn[i] / l * off)); N.push(nn.map(x => x / l)); if (uvf) U.push(uvf(neg ? -v[0] : v[0], v[1])); } if (q.length === 3 || convex(q)) for (let i = 1; i < q.length - 1; i++) T.push(o, o + i, o + i + 1); else for (const r of THREE.ShapeUtils.triangulateShape(q.map(v => new THREE.Vector2(v[0], v[1])), [])) T.push(o + r[0], o + r[1], o + r[2]); } }
      if (!T.length) return; if (neg) for (const v of [...P, ...N]) v[0] = -v[0]; this.emit(P, N, T, s.ch === CH.IN && neg ? { ...s, ch: CH.INR } : s, mir, uvf ? U : null);
    };
    if (mir || k === 'S') { run(polys, false); return; } const hp = polys.map(p => clipHalf(p, 0, 0, 1)).filter(p => p.length > 2), hn = polys.map(p => clipHalf(p, 0, 0, -1)).filter(p => p.length > 2).map(p => p.map(v => [-v[0], v[1]]).reverse()); if (hp.length) run(hp, false); if (hn.length) run(hn, true);
  }
  off(s) { return ((s.off !== undefined && this.lod < 1 ? s.off : [2.5, 4, 9, 26][this.lod]) + (s.z || 0) * [1.2, 2, 4, 7][this.lod] + (this.lod ? (s.hg || 0) * .55 : 0)) * MM; }
  /** ön/arka izdüşümde yan yüzeye uzayan noktaları köşede tut */
  wd(k, s) { return (s.wd ?? this.S.sh['wd' + k] ?? (k === 'F' ? 400 : 270)) * MM; }
  wrap(k, pts, s) {
    if ((k !== 'F' && k !== 'R') || s.on === 'G' || s.w === 0) return pts; const D = this.wd(k, s), L = this.S.L; this._w ||= new Map(); const lim = y => { const q = round(y / 15) * 15, key = k + q + '/' + D; if (this._w.has(key)) return this._w.get(key); const dep = x => { const r = this.prj(k, x, q, this.S.B); return r.miss ? 9 : k === 'F' ? r[2] : L - r[2]; }; const d0 = dep(this.W * .3); let a = this.W * .3, b = this.W; if (dep(b - 8) < d0 + D) a = b; else for (let i = 0; i < 9; i++) { const m = (a + b) / 2; if (dep(m) < d0 + D) a = m; else b = m; } this._w.set(key, a); return a; };
    return pts.map(p => { const l = lim(p[1]); return abs(p[0]) > l ? [Math.sign(p[0]) * l, p[1], ...p.slice(2)] : p; });
  }
  skip(s, sz) { const l = s.l ?? (sz < 60 ? 0 : sz < 170 ? 1 : 2); return this.lod > l; }
  /** çokgen yama. s: {c,rg,mt,ch,b,z(katman),off,r,sm,m(ayna),dep(çanak),l,on,tx(atlas)} */
  p(k, pts, s = {}) {
    const raw = pts; pts = this.wrap(k, pts, s);
    let lo = [1e9, 1e9], hi = [-1e9, -1e9]; for (const q of pts) for (const i of [0, 1]) { lo[i] = min(lo[i], q[i]); hi[i] = max(hi[i], q[i]); } if (this.skip(s, max(hi[0] - lo[0], hi[1] - lo[1]))) return;
    const h = (s.h || HSZ[this.lod]), poly = s.sm ? catmull(pts, true, h * .5) : roundPoly(pts, this.lod > 2 ? 0 : s.r ?? 0, true, this.lod ? this.lod > 1 ? 1 : 2 : 4);
    if (this.lod) { const mir = s.m ?? (k === 'S' || lo[0] >= 0); let uvf = null; if (s.tx) { const r = s.tx; uvf = (a, b) => { let t = (a - lo[0]) / (hi[0] - lo[0]); if (k === 'R') t = 1 - t; return [lerp(r.u0, r.u1, t), lerp(r.v0, r.v1, (b - lo[1]) / (hi[1] - lo[1]))]; }; } this.conf(k, [poly], s, this.off(s), mir, uvf); return poly; }
    const [gx, gy] = this.lines(k, poly, h), M0 = tess(poly, gx, gy), mns = s.mn ? this.cuts.filter(c => c[0] === k).flatMap(c => c[1].some(q => q[0] < -1) ? [c[1]] : [c[1], c[1].map(q => [-q[0], q[1]])]) : s.minus, M = mns && this.lod < 2 ? sub2(M0, mns) : M0, f = this.f(s.on), off = ((s.off ?? OFF[this.lod]) + (s.z || 0) * [1.2, 2.5, 5, 8][this.lod]) * MM, mir = s.m ?? (k === 'S' || lo[0] >= 0), P = [], N = [], miss = []; let T = M.T;
    if (!s.dep && !s.tx && !s.rep && !s.nc) { // köşeye saran yama: gövde üçgenlerine birebir oturt
      const ax = k === 'S' ? 0 : k === 'T' ? 1 : 2; let mn = 1; for (const v of poly) { const q = this.prj(k, v[0], v[1], f); if (q.miss) { mn = 0; break; } mn = min(mn, abs(grad(f, ...q)[ax])); }
      if (mn < .62) {
        const cpl = s.sm ? poly : roundPoly(raw, s.r ?? 0, true, 4); let tr = [cpl]; if (mns && mns.length) {
          const V2 = q => new THREE.Vector2(q[0], q[1]), inn = [], c = [...cpl]; let part = false; for (const h of mns) { const n = h.filter(q => sdPoly(cpl, q[0], q[1]) < -.5).length, o = cpl.some(q => sdPoly(h, q[0], q[1]) < 0); if (n === h.length) { const cx = h.reduce((a, q) => a + q[0], 0) / h.length, cy = h.reduce((a, q) => a + q[1], 0) / h.length, w = Math.max(...h.map(q => abs(q[0] - cx))), t = Math.max(...h.map(q => abs(q[1] - cy))); inn.push(h.map(q => [cx + (q[0] - cx) * (1 - 5 / w), cy + (q[1] - cy) * (1 - 5 / t)])); } else if (n || o) part = true; }
          const orient = (q, w) => (THREE.ShapeUtils.area(q.map(V2)) > 0) === w ? q : [...q].reverse(); tr = [];
          if (part) { const thin = g => g.filter((v, i) => i % 3 === 0 || i === g.length - 1), Q = sub2(tess(poly, gx, gy), mns); for (let i = 0; i < Q.T.length; i += 3) tr.push([Q.V[Q.T[i]], Q.V[Q.T[i + 1]], Q.V[Q.T[i + 2]]]); } else { const o = orient(c, true), hs = inn.map(q => orient(q, false)), all = [o, ...hs].flat(); for (const t of THREE.ShapeUtils.triangulateShape(o.map(V2), hs.map(q => q.map(V2)))) tr.push(t.map(i => all[i])); }
        }
        this.conf(k, tr, s, max(.0018, off), mir); return poly;
      }
    }
    const dep = s.dep ? s.dep * MM : 0, dw = s.dw || 25; for (const v of M.V) { const q = this.prj(k, v[0], v[1], f); if (q.miss) miss[P.length] = 1; const n = grad(f, ...q), o = dep && this.lod < 2 ? off - dep * sst(0, dw, -sdPoly(poly, v[0], v[1])) : off, dr = dep ? (k === 'F' ? [0, 0, -1] : k === 'R' ? [0, 0, 1] : k === 'S' ? [1, 0, 0] : [0, 1, 0]) : n; if (dep) { const u = [dr[0] + n[0] * .8, dr[1] + n[1] * .8, dr[2] + n[2] * .8], l = hypot(...u) || 1; dr[0] = u[0] / l; dr[1] = u[1] / l; dr[2] = u[2] / l; } P.push(dep ? q.map((a, i) => a + n[i] * off + dr[i] * (o - off)) : q.map((a, i) => a + n[i] * o)); N.push(n); }
    if (miss.length) T = drop(T, miss); if (dep) smoothN(P, T, N); let uv = null; if (s.tx) { const r = s.tx, fl = k === 'R'; uv = M.V.map(v => { let t = (v[0] - lo[0]) / (hi[0] - lo[0]); if (fl) t = 1 - t; return [lerp(r.u0, r.u1, t), lerp(r.v0, r.v1, (v[1] - lo[1]) / (hi[1] - lo[1]))]; }); }
    if (s.rep) { const r = s.rep; uv = M.V.map(v => [v[0] / r, v[1] / r]); }
    this.emit(P, N, T, s, mir, uv); return poly;
  }
  /** şerit. w mm; s.hg kabarıklık mm; s.cl kapalı */
  s(k, pts, w, s = {}) {
    if (this.skip(s, s.l === undefined ? 100 : 0)) return; pts = this.wrap(k, pts, s); const h = this.lod ? 1e5 : (s.h || HSZ[this.lod]) * 1.1; let p = s.sm ? catmull(pts, s.cl, this.lod ? 160 : h) : roundPoly(pts, s.r ?? 0, !!s.cl, this.lod ? 2 : 4); p = resample(p, h, s.cl); const n = p.length, f = this.f(s.on), P = [], N = [], T = [], off = ((s.off ?? OFF[this.lod]) + (s.z || 0) * [1.2, 2.5, 5, 8][this.lod]) * MM, hg = (s.hg || 0) * MM, miss = [], EL = [], ER = [], cs = hg && this.lod < 2 ? [[-1, 0, -.8], [-.55, 1, -.35], [.55, 1, .35], [1, 0, .8]] : s.cols && !this.lod ? Array.from({ length: s.cols }, (_, i) => [-1 + 2 * i / (s.cols - 1), hg ? 1 : 0, 0]) : [[-1, hg ? 1 : 0, 0], [1, hg ? 1 : 0, 0]], m = cs.length; let mn = 1e9;
    for (let i = 0; i < n; i++) { const a = p[s.cl ? (i + n - 1) % n : max(0, i - 1)], b = p[s.cl ? (i + 1) % n : min(n - 1, i + 1)], c = p[i], u = [c[0] - a[0], c[1] - a[1]], v = [b[0] - c[0], b[1] - c[1]], lu = hypot(...u) || 1, lv = hypot(...v) || 1, tx = u[0] / lu + v[0] / lv, ty = u[1] / lu + v[1] / lv, l = hypot(tx, ty) || 1, nx = -ty / l, ny = tx / l, d0 = (u[0] || v[0]) / (hypot(u[0], u[1]) ? lu : lv), dt = (u[1] || v[1]) / (hypot(u[0], u[1]) ? lu : lv), mt = min(1.6, 1 / max(.5, abs((hypot(u[0], u[1]) ? u[0] / lu : v[0] / lv) * (tx / l) + (hypot(u[0], u[1]) ? u[1] / lu : v[1] / lv) * (ty / l)))), ww = (Array.isArray(w) ? lerp(w[0], w[1], i / (n - 1)) : w) / 2 * mt; mn = min(mn, c[0]); if (this.lod) { EL.push([c[0] + nx * ww, c[1] + ny * ww]); ER.push([c[0] - nx * ww, c[1] - ny * ww]); continue; }
      for (const q of cs) { const e = [c[0] + nx * ww * q[0], c[1] + ny * ww * q[0]], g = this.prj(k, e[0], e[1], f), gn = grad(f, ...g); let nn = gn; if (g.miss) miss[P.length] = 1; if (q[2]) { const g2 = this.prj(k, e[0] + nx * 3, e[1] + ny * 3, f), t = g2.map((a, i) => a - g[i]), tl = hypot(...t) || 1, sn = q[2]; nn = gn.map((a, i) => a * sqrt(1 - sn * sn * .8) + t[i] / tl * sn * .9); const L = hypot(...nn); nn = nn.map(a => a / L); } P.push(g.map((a, i) => a + gn[i] * (off + hg * q[1]))); N.push(nn); } }
    if (this.lod) { const q = []; for (let i = 0; i < (s.cl ? n : n - 1); i++) { const j = (i + 1) % n; q.push([EL[i], EL[j], ER[j], ER[i]]); } this.conf(k, q, s, this.off(s), s.m ?? (k === 'S' || mn >= -1)); return; }
    const ns = s.cl ? n : n - 1, ok = Array.from({ length: ns }, (_, i) => { const j = (i + 1) % n; for (let q = 0; q < m; q++) { const a = P[i * m + q], b = P[j * m + q]; if (miss[i * m + q] || miss[j * m + q] || hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > .16) return 0; } return 1; });
    if (!s.cl && ns > 6) for (let i = 0; i < ns; i++) if (ok[i]) { let e = i; while (e < ns && ok[e]) e++; if (e - i < 4 && (i > 0 || e < ns)) for (let q = i; q < e; q++) ok[q] = 0; i = e; }
    for (let i = 0; i < ns; i++) if (ok[i]) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = ((i + 1) % n) * m + j; T.push(a, b, b + 1, a, b + 1, a + 1); }
    this.emit(P, N, miss.length ? drop(T, miss) : T, s, s.m ?? (k === 'S' || mn >= -1));
  }
  /** serbest 3B geometri. at:[x,y,d]mm, rot:[x,y,z] rad (dünya ekseni), sc */
  g(geo, s = {}) {
    if (this.lod > (s.l ?? 1)) return; const M = new THREE.Matrix4().compose(new THREE.Vector3(s.at[0] * MM, s.at[1] * MM, this.S.F - s.at[2] * MM), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(s.rot || [0, 0, 0]))), new THREE.Vector3(...(s.sc || [1, 1, 1]))), nm = new THREE.Matrix3().getNormalMatrix(M), p = geo.attributes.position, n = geo.attributes.normal, v = new THREE.Vector3(), P = [], N = [], T = geo.index ? [...geo.index.array] : [...Array(p.count).keys()]; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); P.push(v.toArray()); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N.push(v.toArray()); }
    const bk = s.b || (s.ch ? (this.lod >= 2 && [CH.TAIL, CH.BRK, CH.TB].includes(s.ch) ? 'tail' : 'lamp') : 'rest'), B = this.buf(bk), st = { u: this.white.cu, v: this.white.cv, ...s }; let uv = null; if (bk === 'paint' || bk === 'paintB') uv = P.map(q => [(q[2] + q[0] * .7) * 5, (q[1] + q[0] * .5) * 5]); if (s.tx && geo.attributes.uv) { const r = s.tx; uv = P.map((q, i) => [lerp(r.u0, r.u1, geo.attributes.uv.getX(i)), lerp(r.v0, r.v1, geo.attributes.uv.getY(i))]); }
    if (bk === 'tail' && this.lod === 2) st.c = '#ffffff'; if (s.ch === CH.IN) st.ch = s.at[0] >= 0 ? CH.INL : CH.INR; B.add(P, N, T, st, uv); if (s.m ?? s.at[0] > 1) { if (s.ch === CH.IN) st.ch = CH.INR; B.add(P.map(q => [-q[0], q[1], q[2]]), N.map(q => [-q[0], q[1], q[2]]), T, st, uv); }
  }
  /** gövdeyi köşelerden saran tampon/bant: y merkez, h yükseklik, hg çıkıntı, d1 yan uç (mm, uçtan) */
  bar(front, y, h, hg, d1, s = {}) {
    if (this.lod > (s.l ?? 2)) return; const S = this.S, L = S.L, f = S.B, dd = d => front ? d : L - d, piv = .34, x0 = S.W2 - .34, pts = [], n1 = [7, 4, 2][this.lod], n2 = [14, 7, 3][this.lod], n3 = [7, 3, 1][this.lod], Y = y * MM;
    const hit = (o, v) => { const t = march(f, 1, o, v, 2, .004); return t < 0 ? null : [o[0] + v[0] * t, o[1] + v[1] * t, o[2] + v[2] * t]; };
    for (let i = 0; i < n1; i++) pts.push(hit([x0, Y, dd(lerp(d1 * MM, piv, i / n1))], [1, 0, 0])); for (let i = 0; i <= n2; i++) { const a = i / n2 * PI / 2; pts.push(hit([x0, Y, dd(piv)], [cos(a), 0, (front ? -1 : 1) * sin(a)])); } for (let i = 1; i <= n3; i++) pts.push(hit([x0 * (1 - i / n3), Y, dd(piv)], [0, 0, front ? -1 : 1]));
    const q = pts.filter(Boolean), H = h * MM / 2, G = (hg + [0, 3, 14][this.lod]) * MM, b = this.lod > 1 ? 0 : min(H * .45, G * .5), pr = this.lod > 1 ? [[-.02, -H], [G, -H], [G, H], [-.02, H]] : [[-.012, -H], [G - b, -H], [G, -H + b], [G, H - b], [G - b, H], [-.012, H]], P = [], N = [], T = [];
    const nr = q.map((a, i) => { const u = q[max(0, i - 1)], v = q[min(q.length - 1, i + 1)], tx = v[0] - u[0], tz = v[2] - u[2], l = hypot(tx, tz) || 1; let nx = tz / l, nz = -tx / l; if (nx * (a[0] - x0 * .5) + nz * (a[2] - dd(1.2)) < 0) { nx = -nx; nz = -nz; } return [nx, nz]; });
    for (let j = 0; j < pr.length - 1; j++) { const A = pr[j], B = pr[j + 1], e = hypot(B[0] - A[0], B[1] - A[1]) || 1, no = (B[1] - A[1]) / e, ny = -(B[0] - A[0]) / e, o = P.length; q.forEach((a, i) => { for (const c of [A, B]) { P.push([a[0] + nr[i][0] * c[0], a[1] + c[1], a[2] + nr[i][1] * c[0]]); N.push([nr[i][0] * no, ny, nr[i][1] * no]); } }); for (let i = 0; i < q.length - 1; i++) { const k = o + i * 2, t = [k, k + 1, k + 3, k, k + 3, k + 2]; T.push(...(front ? t : [t[0], t[2], t[1], t[3], t[5], t[4]])); } }
    { const o = P.length; for (const c of pr) { P.push([q[0][0] + nr[0][0] * c[0], q[0][1] + c[1], q[0][2]]); N.push([0, 0, front ? 1 : -1]); } for (let i = 1; i < pr.length - 1; i++) T.push(...(front ? [o, o + i + 1, o + i] : [o, o + i, o + i + 1])); }
    // sarım yönünü normale göre düzelt
    for (let i = 0; i < T.length; i += 3) { const a = P[T[i]], b2 = P[T[i + 1]], c = P[T[i + 2]], u = [b2[0] - a[0], b2[1] - a[1], b2[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], m = N[T[i]]; if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0 !== !!this._wind()) { const t = T[i + 1]; T[i + 1] = T[i + 2]; T[i + 2] = t; } }
    this.emit(P, N, T, s, true);
  }
  _wind() { return false; } // yerel eksen (x,y,d) sol elli: dış yüz negatif çapraz çarpım
  /** silindir: eksen 'x'|'y'|'z' */
  cyl(r, len, s, r2 = r, seg) { const g = new THREE.CylinderGeometry(r2 * MM, r * MM, len * MM, seg || [24, 14, 8, 6][this.lod], 1, !!s.open), ax = s.ax || 'z'; if (ax === 'z') g.rotateX(PI / 2); else if (ax === 'x') g.rotateZ(-PI / 2); this.g(g, s); }
  box(w, h, d, s) { this.g(this.lod > 1 || s.sh ? new THREE.BoxGeometry(w * MM, h * MM, d * MM) : rbox(w * MM, h * MM, d * MM, (s.rd ?? 8) * MM, s.n ?? (this.lod ? 1 : 2)), s); }
  tube(pts, r, s, seg = 24) { const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(p[0] * MM, p[1] * MM, this.S.F - p[2] * MM)), false, 'centripetal'); const g = new THREE.TubeGeometry(c, this.lod ? ceil(seg / 2) : seg, r * MM, this.lod ? 5 : 8, false); this.g(g, { ...s, at: [0, 0, this.S.F * 1e3], m: s.m ?? pts[0][0] > 1 }); }
  pl(w, h, s) { this.g(new THREE.PlaneGeometry(w * MM, h * MM), s); }
  taksi() { return signRect('taksi', 'TAKSİ', '#f7c21a', '#0c0c0c'); }
  sign(k, t, bg, fg, w, h) { return signRect(k, t, bg, fg, w, h); }
  plt() { return plateRect(this.id); }
  /** delik + çanak + (far) cam kapak */
  hole(k, pts, s = {}) { if (this.lod) return this.p(k, pts, { ...s, dep: 0, off: undefined }); const poly = this.p(k, pts, { ...s, off: 0, dep: s.dep ?? 40 }); if (poly) this.cuts.push([k, poly, s.on]); return poly; }
  lamp(k, pts, s = {}) {
    if (this.lod >= 2) { this.p(k, pts, { ...s, c: s.c2 || '#6f7a82', rg: .1, mt: .35, l: 3, dep: 0, b: 'rest', ch: 0 }); return; }
    const o = { r: s.r ?? 6, sm: s.sm, on: s.on }; if (this.lod) { this.p(k, pts, { ...o, c: s.c || '#3a3f44', rg: .12, mt: .6 }); this.s(k, s.sm ? pts : roundPoly(pts, o.r), s.seal || 6, { sm: s.sm, cl: 1, c: '#0a0b0c', rg: .35, l: 1, z: 1, on: s.on }); return; } this.hole(k, pts, { ...o, c: s.c || '#2a2d31', rg: s.rg ?? .25, mt: s.mt ?? .75, dep: s.dep ?? 45, dw: s.dw ?? 18, l: 1 }); this.p(k, pts, { ...o, b: 'cover', c: s.cc || '#dfe8ee', off: 2.5, l: 1 }); if (s.seal !== 0) this.s(k, s.sm ? pts : roundPoly(pts, o.r), s.seal || 6, { sm: s.sm, cl: 1, c: '#0a0b0c', rg: .35, off: 3, l: 1, on: s.on });
  }
  /** far içi mercek: x,y ön görünüş; derinlik dep içeride */
  lens(x, y, r, s = {}) { if (this.lod === 2 && r > 23) { this.p(s.k || 'F', [0, 1, 2, 3, 4, 5].map(i => [x + r * 1.1 * cos(i * 1.047), y + r * 1.1 * sin(i * 1.047)]), { c: '#f2f7fb', rg: .1, mt: .1, l: 2, z: 1 }); return; } if (this.lod > (s.l ?? 1)) return; const k = s.k || 'F', q = this.prj(k, x, y), sg = k === 'F' ? 1 : -1, d = q[2] * 1e3 + sg * (s.dep ?? 18); const at = z => [q[0] * 1e3, q[1] * 1e3, d - sg * z]; if (s.ring !== 0) this.cyl(r * 1.22, 30, { at: at(-14), c: s.ring || '#8d9399', rg: .2, mt: .9 }, r * 1.12); const g = new THREE.SphereGeometry(r * MM, this.lod ? 10 : 18, this.lod ? 5 : 8, 0, PI * 2, 0, PI / 2); g.rotateX(PI / 2 * sg); g.scale(1, 1, .55); this.g(g, { at: at(1), c: s.c || '#e8f1fa', rg: .08, mt: .2, ch: s.ch ?? CH.LOW }); }
  txt(k, cx, cy, h, str, s = {}) { if (this.lod > (s.l ?? 1)) return; const r = textRect(str, s.font), w = h * r.ar; this.p(k, [[cx - w / 2, cy - h / 2], [cx + w / 2, cy - h / 2], [cx + w / 2, cy + h / 2], [cx - w / 2, cy + h / 2]], { c: s.c || '#7b8288', rg: s.rg ?? .3, mt: s.mt ?? .6, tx: r, z: s.z ?? 3, l: 1, m: s.m ?? 0, ...s }); }
  plate(k, y, s = {}) {
    if (this.lod > 2) return; const q = this.prj(k, 0, y), q1 = this.prj(k, 200, y), e = k === 'F' ? 1 : -1, d = (k === 'F' ? min(q[2], q1[2]) : max(q[2], q1[2])) * 1e3 - e * (10 + (s.out || 0)); this.an.plates.push(new THREE.Vector3(0, y * MM, this.S.F - d * MM)); const r = plateRect(this.id), g = new THREE.PlaneGeometry(.52, .112); if (k === 'R') g.rotateY(PI); const rot = [s.tilt || 0, 0, 0];
    if (this.lod < 2) this.g(new THREE.BoxGeometry(.532, .124, .014), { at: [0, y, d + e * 4], c: '#101113', rg: .5, rot, l: 1, m: 0 }); this.g(g, { at: [0, y, d - e * 5], tx: r, c: '#ffffff', rg: .4, rot, l: 2, m: 0 });
  }
}
const drop = (T, m) => { const o = []; for (let i = 0; i < T.length; i += 3) if (!m[T[i]] && !m[T[i + 1]] && !m[T[i + 2]]) o.push(T[i], T[i + 1], T[i + 2]); return o; };
function smoothN(P, T, N) { const S = P.map(() => [0, 0, 0]); for (let i = 0; i < T.length; i += 3) { const a = P[T[i]], b = P[T[i + 1]], c = P[T[i + 2]], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const r = N[T[i]]; if (n[0] * r[0] + n[1] * r[1] + n[2] * r[2] < 0) n = n.map(q => -q); for (const k of [T[i], T[i + 1], T[i + 2]]) for (let j = 0; j < 3; j++) S[k][j] += n[j]; } for (let i = 0; i < P.length; i++) { const l = hypot(...S[i]); if (l > 1e-12) N[i] = S[i].map(q => q / l); } }

// ---------------------------------------------------------------- gövde + kabin
const spread = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
function bodyMesh(K) {
  const { S, lod } = K, sh = S.sh, D = [{ c: 84, m: 9, b: [0, .35, .7], t: [0, .25, .5, .75, 1], xi: 6, xm: [.18, .36, .52, .66, .77, .86, .93, 1], v: 12 }, { c: 27, m: 4, b: [0], t: [0, .55, 1], xi: 2, xm: [.35, .68, .88, 1], v: 4 }, { c: 13, m: 3, b: [0], t: [.0, 1], xi: 1, xm: [.6, 1], v: 4 }, { c: 5, m: 1, b: [0], t: [1], xi: 0, xm: [1], v: 1 }][lod];
  const C = { d0: 0, d1: S.L, r0: (sh.mr0 ?? 320) * MM, r1: (sh.mr1 ?? 300) * MM, rx: .27, rb: .07, rt: .09, lo: S.sill, hi: d => S.top(d) - S.crown(d), xw: d => S.W2 - S.wid(d), front: 1, rear: 1, bottom: lod < 2 };
  const e = t => 1 - pow(1 - t, 1.15), cols = [...spread(0, 1, D.m).map(t => C.d0 + C.r0 * e(t)), ...spread(C.d0 + C.r0, C.d1 - C.r1, D.c).slice(1, -1), ...spread(0, 1, D.m).map(t => C.d1 - C.r1 * e(1 - t))];
  if (lod === 2 && sh.wheels !== 0) { const x = []; for (let i = 0; i < (sh.arn ?? 2); i++) for (const a of [1.05, .82, .42, 0, -.42, -.82, -1.05]) x.push(S.dw[i] + a * S.Ra[i]); const o = cols.filter(d => d < C.d0 + C.r0 || d > C.d1 - C.r1 || !x.some(q => abs(q - d) < .13)); cols.length = 0; cols.push(...[...o, ...x.filter(d => d > C.d0 + C.r0 + .03 && d < C.d1 - C.r1 - .03)].sort((a, b) => a - b)); }
  const vs = (lod < 2 && sh.vs ? sh.vs.filter((v, i) => !lod || i % 2).map(v => v / 100) : []); let v = spread(.14, .9, D.v).filter(a => !vs.some(b => abs(a - b) < (lod ? .09 : .022))); v = [...v, ...vs].sort((a, b) => a - b);
  let M = shell(S.B.f, C, { cols, b: D.b, v, t: D.t, xi: spread(0, 1, max(1, D.xi)).slice(0, D.xi ? undefined : 1), xm: lod === 3 ? [1] : D.xm });
  if (sh.wheels !== 0) for (let i = 0; i < 2; i++) { const ra = S.Ra[i], ex = sh.an?.[i] || 2, ey = sh.ah?.[i] || 1, dw = S.dw[i]; const g = p => p[0] < S.W2 - (sh.ax ?? .42) ? 1 : (ex === 2 && ey === 1 ? hypot(p[2] - dw, p[1] - S.R) : pow(pow(abs(p[2] - dw), ex) + pow(abs(p[1] - S.R) / (p[1] > S.R ? ey : 1), ex), 1 / ex)) - ra; if (lod < 3) M = clip(M, g); }
  return K.mB = M;
}
function bodyShell(K) {
  const { S, lod } = K, sh = S.sh; let M = K.mB; if (S.G) M = clip({ P: [...M.P], T: M.T }, p => p[1] < S.belt(p[2]) - .07 ? 1 : S.G(...p) + (lod < 2 ? .035 : .07)); for (const [k, poly, on] of K.cuts) if (on !== 'G') M = clip(M, p => (k === 'F' ? p[2] > 1.25 : k === 'R' ? p[2] < S.L - 1.25 : k === 'S' ? p[0] < .35 : p[1] < .4) ? 1 : (k === 'S' ? sdPoly(poly, p[2] * 1e3, p[1] * 1e3) : k === 'T' ? sdPoly(poly, p[0] * 1e3, p[2] * 1e3) : sdPoly(poly, p[0] * 1e3, p[1] * 1e3)) * MM + .003);
  if (sh.cutB) M = clip(M, p => sh.cutB(p[0] * 1e3, p[1] * 1e3, p[2] * 1e3) * MM);
  put(K, M, S.U, 'paint');
}
function put(K, M, f, b, s = {}) { const re = new Map(), P = [], T = M.T.map(i => { let k = re.get(i); if (k === undefined) { k = P.length; re.set(i, k); P.push(M.P[i]); } return k; }), N = P.map(p => grad(f, ...p)); if (b[0] === 'p') { if (s.gn) smoothN(P, T, N); } K.emit(P, N, T, { b, ...s }, true); }
function cabinMesh(K) {
  const { S, lod } = K, sh = S.sh; if (!S.G) return; const D = [{ c: 60, b: [0], t: [0, .3, .6, .8, 1], xi: 7, xm: [.3, .55, .75, .9, 1], v: 9 }, { c: 20, b: [0], t: [0, .5, 1], xi: 2, xm: [.4, .75, 1], v: 3 }, { c: 13, b: [0], t: [0, 1], xi: 2, xm: [.6, 1], v: 2 }, { c: 5, b: [0], t: [1], xi: 1, xm: [1], v: 1 }][lod];
  const d0 = sh.roof[0][0] * MM + .06, d1 = S.back ? S.L - sh.back[0][1] * MM : sh.roof[sh.roof.length - 1][0] * MM - .06, n = 300, acc = [0]; for (let i = 1; i <= n; i++) { const a = lerp(d0, d1, (i - 1) / n), b = lerp(d0, d1, i / n); acc.push(acc[i - 1] + hypot(b - a, S.roof(b) - S.roof(a))); } const cols = []; let j = 0; for (let i = 0; i <= D.c; i++) { const t = acc[n] * i / D.c; while (j < n - 1 && acc[j + 1] < t) j++; cols.push(lerp(d0, d1, (j + (t - acc[j]) / (acc[j + 1] - acc[j] || 1)) / n)); } cols[0] = d0; cols[D.c] = d1;
  if (S.back) { const r1 = .22, k = cols.filter(d => d < d1 - r1 - .02), e = spread(0, 1, [6, 3, 2, 1][lod]).map(t => d1 - r1 + r1 * t); cols.length = 0; cols.push(...k, ...e); }
  const C = { d0, d1, r0: .02, r1: S.back ? .22 : .02, rx: .2, rb: .03, rt: .1, lo: d => min(S.belt(d) - .06, S.roof(d) - .16), hi: d => S.roof(d) - .02, xw: d => S.W2 - S.gw(d), front: 0, rear: !!S.back, bottom: 0 };
  let M = shell(S.G.f, C, { cols, b: D.b, v: spread(.12, .86, D.v), t: D.t, xi: spread(0, 1, D.xi), xm: D.xm });
  M = clip(M, p => S.B(...p) + (lod < 2 ? .03 : .06)); 
  return K.mG = M;
}
function cabin(K) {
  const { S, lod } = K, sh = S.sh; let M = K.mG; if (!M) return; M = { P: [...M.P], T: M.T }; if (lod < 1) for (const [k, poly] of K.gcuts) M = clip(M, p => { const n = k === 'S' ? 0 : k === 'F' ? (p[2] < (sh.wt * .7 + sh.rt * .3) * MM ? 0 : 1) : p[2] > (sh.wt * .3 + sh.rt * .7) * MM ? 0 : 1; if (n || (k === 'S' && p[0] < .3)) return 1; return (k === 'S' ? sdPoly(poly, p[2] * 1e3, p[1] * 1e3) : sdPoly(poly, p[0] * 1e3, p[1] * 1e3)) * MM + .006; }); if (lod < 1) for (const [k, poly, on] of K.cuts) if (on !== 'G' && k === 'R') M = clip(M, p => p[2] < S.L - .8 ? 1 : sdPoly(poly, p[0] * 1e3, p[1] * 1e3) * MM + .003);
  if (sh.cutG) M = clip(M, p => sh.cutG(p[0] * 1e3, p[1] * 1e3, p[2] * 1e3) * MM); const rc = sh.roofc; if (!rc) put(K, M, S.U, 'paintB'); else put(K, M, S.U, 'restB', { c: rc, rg: sh.roofrg ?? .12, mt: .1 });
}
/** Ön göğüs perdesi: iç kamerada kaputun altından tekerler görünmesin */
function bulkhead(K) {
  const { S, lod } = K, sh = S.sh; if (!S.G || lod > 1 || sh.noint) return; let d = sh.roof[0][0] * MM - .1; while (d < sh.wt * MM && S.G(0, S.top(d) - S.crown(d) * 0, d) > .05) d += .01; d -= .05; const n = 10, P = [], N = [], T = [], w = S.W2 - .14;
  for (let i = 0; i <= n; i++) { const x = w * (2 * i / n - 1), y = K.prj('T', abs(x) * 1e3, d * 1e3, S.B)[1] - .014; P.push([x, y, d], [x, .24, d]); N.push([0, 0, 1], [0, 0, 1]); if (i < n) { const a = i * 2; T.push(a, a + 1, a + 3, a, a + 3, a + 2, a, a + 3, a + 1, a, a + 2, a + 3); } }
  K.emit(P, N, T, { b: 'rest', c: '#0b0c0d', rg: .95 }, false);
}
/** Kemer dudağı + çamurluk içi + alt tabla */
function arches(K) {
  const { S, lod } = K, sh = S.sh; if (sh.wheels === 0) return; const n = [30, 16, 9, 0][lod]; if (n) for (let i = 0; i < (sh.arn ?? 2); i++) {
    const ra = S.Ra[i], ex = sh.an?.[i] || 2, ey = sh.ah?.[i] || 1, pts = []; for (let k = 0; k <= n; k++) { const a = lerp(-.42, PI + .42, k / n), c = cos(a), s = sin(a); let q = ra; if (ex !== 2 || ey !== 1) { const u = pow(pow(abs(c), ex) + pow(abs(s) / (s > 0 ? ey : 1), ex), 1 / ex); q = ra / u; } const d = S.dw[i] + c * q, y = S.R + s * q; if (y < S.sill(d) + .015) continue; pts.push([d, y, c, s]); }
    if (lod && ex === 2 && ey === 1) { const q = []; for (const p of K.mB.P) if (p[0] > S.W2 - .42 && abs(hypot(p[2] - S.dw[i], p[1] - S.R) - ra) < 3e-4) q.push([p[2], p[1], (p[2] - S.dw[i]) / ra, (p[1] - S.R) / ra, p[0]]); q.sort((a, b) => atan2(a[3], a[2]) - atan2(b[3], b[2])); const w = q.map(p => ({ p, a: atan2(p[3], p[2]) < -PI / 2 ? atan2(p[3], p[2]) + 2 * PI : atan2(p[3], p[2]) })).sort((a, b) => a.a - b.a); if (w.length > 4) { pts.length = 0; for (const e of w) if (!pts.length || hypot(e.p[0] - pts[pts.length - 1][0], e.p[1] - pts[pts.length - 1][1]) > .004) pts.push(e.p); } }
    const xo = pts.map(p => p[4] ?? K.prj('S', p[0] * 1e3, p[1] * 1e3, S.B)[0]), strip = (x0, x1, st, r0 = 0, r1 = 0, nf) => { const P = [], N = [], T = []; pts.forEach((p, k) => { for (const [x, r] of [[x0(k), r0], [x1(k), r1]]) { P.push([x, p[1] + p[3] * r, p[0] + p[2] * r]); N.push(nf ? nf(p) : [0, -p[3], -p[2]]); } if (k) T.push(k * 2 - 2, k * 2, k * 2 + 1, k * 2 - 2, k * 2 + 1, k * 2 - 1); }); K.emit(P, N, T, st, true); };
    const lip = { b: 'paint' }; strip(k => xo[k] + (lod ? 0 : .0015), k => xo[k] - .035, lip); strip(k => xo[k] - .03, k => S.W2 - .46, { c: '#0a0a0b', rg: .95 }, .004, .004);
    if (sh.flr) { const f = sh.flr, w = (f.w || 55) * MM, h = (f.h || 14) * MM, st = { c: f.c || '#1b1d1f', rg: f.rg ?? .75, ...(f.b ? { b: f.b } : {}) }, XO = pts.map(p => { const g = p[1] + p[3] * w, e = p[0] + p[2] * w; return K.prj('S', e * 1e3, max(S.sill(e) + .02, g) * 1e3, S.B)[0]; }); strip(k => xo[k] + h, k => xo[k] - .04, st, -.012, -.012); strip(k => xo[k] + h, k => XO[k] + h * .75, st, -.012, w * .75, () => [1, 0, 0]); strip(k => XO[k] + h * .75, k => XO[k] - .004, st, w * .75, w, p => { const q = 1 / sqrt(2); return [q, p[3] * q, p[2] * q]; }); }
    if (lod < 3) { const c = [], N = [], T = []; pts.forEach((p, k) => { c.push([S.W2 - .46, p[1], p[0]]); N.push([1, 0, 0]); if (k > 1) T.push(0, k - 1, k); }); K.emit(c, N, T, { c: '#060607', rg: 1 }, true); }
  }
  const cs = spread(.05, S.L - .05, [16, 8, 4, 2][lod]), P = [], N = [], T = []; cs.forEach((d, i) => { const q = K.prj('S', d * 1e3, (S.sill(d) + .05) * 1e3, S.B); for (const x of [0, max(.1, min(S.W2 - .1, q[0] - .05))]) { P.push([x, S.sill(d) + (sh.ub ?? 25) * MM, d]); N.push([0, -1, 0]); } if (i) T.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2); }); if (lod < 3) K.emit(P, N, T, { c: '#08090a', rg: 1 }, true);
}
/** Camlar: yan (dlo listesi), ön, arka */
function glazing(K) {
  const { S, lod } = K, sh = S.sh; if (!S.G) return; const hero = lod === 0, gl = { b: 'glass', c: hero ? '#0c1012' : '#0d1114', rg: .05, mt: .0, on: 'G', off: hero ? -1.5 : undefined, r: sh.wr ?? 25, l: 3, nc: 1 }, seal = { c: '#0b0c0d', rg: .5, on: 'G', cl: 1, l: 1, b: 'restB', h: hero ? 32 : undefined, off: hero ? 4.5 : undefined };
  const pane = (k, pts, o = {}) => { const q = K.p(k, pts, { ...gl, ...o }); if (!q) return; K.gcuts.push([k, q]); if (lod < 1 || (lod < 2 && !(k === 'S' && sh.dloB))) K.s(k, q, o.sw ?? 20, { ...seal, cols: k === 'S' ? 2 : 4, ...(o.sc ? { c: o.sc, rg: .15, mt: .9 } : {}) }); };
  for (const w of sh.dlo || []) pane('S', w.p || w, w.p ? w : {}); if (sh.dloB) K.p('S', sh.dloB, { c: '#0a0b0c', rg: .22, on: 'G', b: 'restB', r: sh.wr ?? 25, l: 2, h: hero ? 26 : undefined, off: hero ? 3.5 : 4, minus: K.gcuts.map(g => g[1]) }); if (sh.dloB && hero) K.gcuts.push(['S', roundPoly(sh.dloB, sh.wr ?? 25)]); const edge = (q, dt, sg, pl) => { const [, [xb, yb], [xt]] = q, n = [6, 4, 2, 1][lod], up = []; for (let i = -n; i <= n; i++) { const x = -xt * i / n, u = x / (S.W2 * 1e3 - 200), y = K.prj('T', abs(x), dt + sg * pl * u * u, S.G)[1] * 1e3; up.push([x, y, i === -n || i === n ? undefined : 0]); } return [[-xb, yb], [xb, yb], ...up]; };
  if (sh.ws) pane('F', edge(sh.ws, sh.wst ?? sh.wt - 20, 1, (sh.pw ?? 130) * .7), { m: 0, sw: 26 }); if (sh.rw) pane('R', sh.back ? sh.rw : edge(sh.rw, sh.rwt ?? sh.rt + 60, -1, (sh.prr ?? 60) * .7), { m: 0, sw: sh.rsw ?? 24, ...(sh.rwo || {}) });
}
function interior(K) {
  const { S, lod } = K, sh = S.sh; if (!S.G || lod > 0 || sh.noint) return; const b = 'int', dk = { b, c: '#121315', rg: .85, m: 0 }, st = { b, c: sh.seat || '#1c1d20', rg: .8 }, bl = S.belt(S.L / 2) * 1e3, c0 = S.inf.hp?.cowl[0] ?? 1200, wt = sh.wt, rt = sh.rt, fr = sh.fseat ?? wt + 430, W = K.W;
  { const q = K.prj('T', W - 330, c0 + 200, S.B)[1] * 1e3; K.box(W * 2 - 420, 110, 420, { ...dk, at: [0, min(bl - 60, q - 75), c0 + 390], rd: 40, n: 1 }); } K.box(W * 2 - 300, 40, max(600, (sh.rfl ?? rt) - c0), { ...dk, at: [0, bl - 420, (c0 + (sh.rfl ?? rt)) / 2 + 100] });
  K.g(new THREE.TorusGeometry(.18, .014, 6, 20), { ...dk, at: [370, bl + 10, c0 + 620], rot: [-.35, 0, 0], c: '#0c0d0e' }); for (const x of [370]) { K.box(480, 640, 130, { ...st, at: [x, bl - 90, fr + 130], rot: [-.2, 0, 0], rd: 55, n: 1 }); K.box(260, 170, 90, { ...st, at: [x, bl + 290 - (sh.hrd || 0), fr + 205], rot: [-.15, 0, 0], rd: 40, n: 1 }); K.box(500, 140, 480, { ...st, at: [x, bl - 370, fr - 120], rd: 50, n: 1 }); }
  if (sh.rseat) { K.box(W * 2 - 420, 560, 130, { ...st, m: 0, at: [0, bl - 130, sh.rseat], rot: [-.35, 0, 0], rd: 50, n: 1 }); K.box(230, 130, 80, { ...st, at: [W * .52, bl + 190, sh.rseat + 95], rd: 35, n: 1 }); }
  K.s('S', [[c0 + 200, bl - 60], [rt + 200, bl - 60]], 1, { l: -1 });
}
function mirrors(K) {
  const { S, lod } = K, m = S.sh.mir; if (!m || lod > 2) return; const [x, y, d] = m.at, [w, h, l] = m.sz || [230, 150, 130]; const pt = m.c ? { b: 'restB', c: m.c, rg: m.rg ?? .15, mt: m.mt ?? .1 } : { b: 'paintB' };
  if (lod < 2) { const n = lod ? 2 : 4, g = rbox(w * MM, h * MM, l * MM, (m.rd ?? 55) * MM, n), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const t = p.getX(i) / (w * MM) + .5; p.setZ(i, p.getZ(i) * (1 - .25 * t) - .02 * t); p.setY(i, p.getY(i) * (1 - (m.tp ?? .15) * (1 - t))); } g.computeVertexNormals(); K.g(g, { at: [x + w / 2, y, d], ...pt, rot: [0, m.yaw ?? -.1, 0] }); K.box(w * .84, h * .74, 6, { at: [x + w / 2 - 2, y - 1, d + l / 2 + 1], b: 'restB', c: '#9fb0ba', rg: .03, mt: 1, rd: 3, n: 1 }); K.box(w * .92, h * .86, 8, { at: [x + w / 2 - 2, y - 1, d + l / 2 - 5], b: 'restB', c: '#0c0d0e', rg: .6, rd: 4, n: 1 }); if (m.arm !== 0) K.box(max(60, (m.arm || 90)), 34, 60, { at: [x - (m.arm || 90) / 2 + 30, y - h / 2 + (m.ay ?? 14), d - 5], b: 'restB', c: '#101112', rg: .5, rd: 12, n: 1, rot: [0, 0, m.ar ?? .25] }); if (m.led !== 0) K.box(w * .55, 9, 14, { at: [x + w * .62, y + (m.ly ?? 6), d - l / 2 + 6], b: 'lampB', c: '#f08a1c', rg: .3, ch: CH.IN, rot: [0, -.3, 0], rd: 4, n: 1, l: 0 }); }
  else K.box(w, h, l, { at: [x + w / 2, y, d], ...pt, l: 2 });
}

// ---------------------------------------------------------------- tekerlek (sol taraf; dış yüz +X, eksen X)
const lathe = (B, prof, seg, s, flat) => { // prof: [r,x] listesi; s.cf(i) renk
  for (let i = 0; i < prof.length - 1; i++) { const [r0, x0, st] = prof[i], [r1, x1] = prof[i + 1]; const P = [], N = [], T = [], nr = -(x1 - x0), nx = (r1 - r0), l = hypot(nr, nx) || 1; const sg = prof.sg ?? 1; for (let k = 0; k <= seg; k++) { const a = k / seg * PI * 2, c = cos(a), q = sin(a); P.push([x0, r0 * c, r0 * q], [x1, r1 * c, r1 * q]); const n0 = flat || !prof[i][3] ? [nx / l * sg, nr / l * c * sg, nr / l * q * sg] : [prof[i][3][0], prof[i][3][1] * c, prof[i][3][1] * q], n1 = flat || !prof[i + 1][3] ? [nx / l * sg, nr / l * c * sg, nr / l * q * sg] : [prof[i + 1][3][0], prof[i + 1][3][1] * c, prof[i + 1][3][1] * q]; N.push(n0, n1); if (k) T.push(k * 2 - 2, k * 2 - 1, k * 2 + 1, k * 2 - 2, k * 2 + 1, k * 2); } B.add(P, N, T, { ...s, ...(st || {}) }); }
};
/** kol: [[r, açı, genişlik, x]...], kalınlık th */
function spoke(B, a0, pf, th, face, side, bev = .004) {
  const at = (r, a, s, x) => { const A = a0 + a, c = cos(A), q = sin(A); return [x, r * c - s * q, r * q + s * c]; }; for (let i = 0; i < pf.length - 1; i++) { const a = pf[i], b = pf[i + 1], q = (s0, x0, s1, x1, st, nf) => { const P = [at(a[0], a[1], s0[0], a[3] + x0), at(b[0], b[1], s0[1], b[3] + x0), at(b[0], b[1], s1[1], b[3] + x1), at(a[0], a[1], s1[0], a[3] + x1)]; const n = new THREE.Vector3().subVectors(new THREE.Vector3(...P[1]), new THREE.Vector3(...P[0])).cross(new THREE.Vector3().subVectors(new THREE.Vector3(...P[3]), new THREE.Vector3(...P[0]))).normalize(); const m = a0 + a[1], ref = nf === 0 ? [1, 0, 0] : [.05, -sin(m) * nf, cos(m) * nf]; if (n.x * ref[0] + n.y * ref[1] + n.z * ref[2] < 0) n.negate(); const N = Array(4).fill(n.toArray()); B.add(P, N, [0, 1, 2, 0, 2, 3], st); }, ha = a[2] / 2, hb = b[2] / 2, e = min(bev, ha * .6);
    q([ha - e, hb - e], 0, [-ha + e, -hb + e], 0, face, 0); if (bev) { q([ha - e, hb - e], 0, [ha, hb], -bev, face.bv || face, 0); q([-ha + e, -hb + e], 0, [-ha, -hb], -bev, face.bv || face, 0); } q([ha, hb], -bev, [ha, hb], -th, side, 1); q([-ha, -hb], -bev, [-ha, -hb], -th, side, -1); }
}
/** w: {st,n,c,c2,cap,cal,conc,...}; döner parça + sabit parça (kaliper) tamponları */
export function wheelBufs(tire, w, lod) {
  const [R, tw, inch] = tire, W0 = atlasRect('white'), B = new Buf(), Q = new Buf(), hw = tw / 2, rr = inch * .0127 + .004, seg = lod === 2 && w.sg || [44, 18, 12, 7][lod], uvw = { u: W0.cu, v: W0.cv }, tyre = { c: '#1a1b1c', rg: .88, ...uvw }, rim = { c: w.c || '#b9bdc1', rg: w.rg ?? .28, mt: w.mt ?? .85, ...uvw }, rim2 = { c: w.c2 || w.c || '#b9bdc1', rg: .4, mt: .7, ...uvw }, dk = { c: '#0b0c0d', rg: .9, ...uvw };
  if (lod === 3) { lathe(B, [[0, hw * .9], [rr, hw * .84]], seg, { ...rim, c: w.avg || '#6d7175', mt: .3, rg: .5 }); lathe(B, [[rr, hw * .84], [R, hw * .84], [R, -hw * .8]], seg, tyre); return [B, Q]; }
  const N = (x, y) => { const l = hypot(x, y); return [x / l, y / l]; }, sw = R - rr; if (lod === 2) { const p = [[rr, hw * .84], [rr + sw * .55, hw], [R - .012, hw * .9], [R, hw * .72], [R, -hw * .85]]; lathe(B, p, seg, tyre); }
  else { const g = { ...tyre, c: '#0a0a0b' }, t2 = { ...tyre, c: '#202122' }; const p = [[rr - .002, hw * .80, null, N(1, -.6)], [rr + .008, hw * .90, null, N(1, -.25)], [rr + sw * .30, hw * .985, t2, N(1, .0)], [rr + sw * .36, hw * .992, null, N(1, .05)], [rr + sw * .62, hw, null, N(1, .15)], [R - sw * .16, hw * .965, null, N(.8, .6)], [R - .008, hw * .90, null, N(.45, .9)], [R - .001, hw * .80, null, N(.1, 1)]]; for (const q of lod ? [] : [.45, .0, -.45]) p.push([R, hw * (q + .06), g, [0, 1]], [R - .006, hw * (q + .05), g, [0, 1]], [R - .006, hw * (q - .05), g, [0, 1]], [R, hw * (q - .06), null, [0, 1]]); p.push([R - .001, -hw * .80, null, N(-.1, 1)], [R - .012, -hw * .92, null, N(-.6, .8)], [rr + sw * .4, -hw * .99, null, N(-1, 0)], [rr, -hw * .82, null, N(-1, -.3)]); for (let i = 0; i < p.length; i++) if (!p[i][2]) p[i][2] = tyre; lathe(B, p, seg, tyre); }
  const xf = hw * (w.off ?? .72), lipc = w.lip ? { ...rim, c: w.lip } : rim; // jant
  const bar = [[rr + .006, hw * .86, lipc], [rr - .004, hw * .87, lipc], [rr - .016, hw * .80, { ...rim2 }], [rr - .02, xf - .05, { ...rim2, c: '#3a3d40', rg: .6 }], [rr - .03, -hw * .8, null]]; bar.sg = -1; lathe(B, bar, seg, rim2);
  if (w.disc !== 0 && lod < 2) { const br = rr * (w.br ?? .74), d = [[br, .0], [br * .52, .0]]; d.sg = -1; lathe(B, d, seg, { c: '#8f9396', rg: .32, mt: .95, ...uvw }); const e = [[br * .52, .0], [br * .5, .035], [.02, .035]]; e.sg = -1; lathe(B, e, seg, { c: '#2c2e30', rg: .6, mt: .5, ...uvw }); const e2 = [[br, 0], [br, -.03]]; lathe(B, e2, seg, { c: '#6b6f72', rg: .5, mt: .8, ...uvw }); }
  { const b = [[rr - .02, lod < 2 ? -.04 : xf - .045], [0, lod < 2 ? -.04 : xf - .045]]; b.sg = -1; lathe(B, b, lod < 2 ? seg / 2 : seg, dk); }
  const n = w.n || 5, st = w.st || 'five', th = w.th ?? .028, face = { ...rim, bv: rim2 }, side = { ...rim2, ...(w.sc ? { c: w.sc } : {}) }, hub = w.hub ?? .055, cc = w.conc ?? .02, r1 = rr - .008, xh = xf - cc, X = r => lerp(xh, xf + .004, pow(clamp((r - hub) / (r1 - hub), 0, 1), w.cx ?? 1.6)), sm = lod < 2 ? 1 : 0, rs = !lod ? [0, .25, .5, .75, 1] : lod === 1 ? [0, .5, 1] : [0, 1], put = (a, f) => spoke(B, a, f, th, face, side, lod === 0 || (lod === 1 && n < 8) ? .004 : 0);
  const line = (a, a0, a1, w0, w1, wm, r0 = hub * .75, re = r1) => put(a, (sm ? rs : [0, 1]).map(t => { const r = lerp(r0, re, t); return [r, lerp(a0, a1, t), wm === undefined ? lerp(w0, w1, t) : t < .5 ? lerp(w0, wm, t * 2) : lerp(wm, w1, t * 2 - 1), X(r)]; }));
  for (let i = 0; i < n; i++) { const a = i / n * PI * 2 + PI / 2, s = PI * 2 / n; if (st === 'five') line(a, 0, 0, w.w0 ?? .07, w.w1 ?? .05, w.wm); else if (st === 'twin') { const q = w.dl ?? .16; line(a, -q * 1.4, -q, w.w0 ?? .026, w.w1 ?? .024); line(a, q * 1.4, q, w.w0 ?? .026, w.w1 ?? .024); } else if (st === 'Y') { const rm = lerp(hub, r1, w.sp ?? .45), q = w.dl ?? .3; line(a, 0, 0, w.w0 ?? .045, w.wm ?? .035, undefined, hub * .7, rm + .006); line(a, 0, -q * s, w.wm2 ?? .024, w.w1 ?? .02, undefined, rm, r1); line(a, 0, q * s, w.wm2 ?? .024, w.w1 ?? .02, undefined, rm, r1); } else if (st === 'V') { const q = w.dl ?? .32; line(a, 0, -q * s, w.w0 ?? .03, w.w1 ?? .02); line(a, 0, q * s, w.w0 ?? .03, w.w1 ?? .02); } else if (st === 'turb') { line(a, 0, (w.dl ?? .35) * s, w.w0 ?? .04, w.w1 ?? .06); } else if (st === 'blade') { line(a, -(w.dl ?? .1), w.dl ?? .1, w.w0 ?? .05, w.w1 ?? .12, w.wm); } else if (st === 'cap') { /* jant kapağı */ line(a, 0, 0, w.w0 ?? .06, w.w1 ?? .09, w.wm); } }
  if (st === 'cap' || st === 'steel') { const c = [[r1, xf], [r1 * .78, xf + .006], [r1 * .7, xf + .004]]; c.sg = -1; lathe(B, c, seg, face); const e = [[r1 * (w.dr ?? .45), xh + .012], [0, xh + .02]]; e.sg = -1; lathe(B, e, seg, face); if (st === 'steel') { const q = [[r1 * .8, xf - .012], [r1 * .45, xf - .004], [r1 * .28, xf - .02], [0, xf - .02]]; q.sg = -1; lathe(B, q, seg, face); } }
  const hb = [[hub * 1.15, X(hub) - .004], [hub * .95, xh + .005], [hub * .5, xh + .008], [hub * .5, xh + .012], [0, xh + .013]]; hb.sg = -1; lathe(B, hb, lod ? 10 : 20, face); if (lod < 2) { const cp = [[hub * .47, xh + .0135], [0, xh + .0145]]; cp.sg = -1; lathe(B, cp, 14, { ...rim, c: w.cap || '#15171a', rg: .2, mt: .4 }); }
  if (lod === 0 && w.lug !== 0) for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2 + PI / 2 + PI / 5, r = hub * .78, g = new THREE.CylinderGeometry(.008, .009, .016, 6); g.rotateZ(-PI / 2); g.translate(xh + .004, cos(a) * r, sin(a) * r); const p = g.attributes.position, m = g.attributes.normal; B.add([...Array(p.count).keys()].map(k => [p.getX(k), p.getY(k), p.getZ(k)]), [...Array(p.count).keys()].map(k => [m.getX(k), m.getY(k), m.getZ(k)]), [...g.index.array], { ...rim2, c: '#55595d' }); }
  if (lod < 2 && w.cal) { const br = rr * (w.br ?? .74), ca = w.ca ?? 2.6, g = [], sp = w.cs ?? .55; for (const [x0, x1, r0, r1c] of [[-.05, .036, br * .60, br * 1.06]]) { const P = [], N = [], T = [], m = 6; for (let i = 0; i <= m; i++) { const a = ca + sp * (i / m * 2 - 1), c = cos(a), q = sin(a), k = P.length; const tp = i === 0 || i === m ? .012 : 0; P.push([x1 - tp, r0 * c, r0 * q], [x1 - tp, r1c * c, r1c * q], [x1 - tp, r1c * c, r1c * q], [x0, r1c * c, r1c * q]); N.push([1, 0, 0], [1, 0, 0], [0, c, q], [0, c, q]); if (i) T.push(k - 4, k - 3, k + 1, k - 4, k + 1, k, k - 2, k - 1, k + 3, k - 2, k + 3, k + 2); } Q.add(P, N, T, { c: w.cal, rg: .35, mt: .1, ...uvw }); for (const s of [-1, 1]) { const a = ca + sp * s, c = cos(a), q = sin(a); Q.add([[x0, r0 * c, r0 * q], [x1 - .012, r0 * c, r0 * q], [x1 - .012, r1c * c, r1c * q], [x0, r1c * c, r1c * q]], Array(4).fill([0, -q * s, c * s]), [0, 1, 2, 0, 2, 3], { c: w.cal, rg: .35, mt: .1, ...uvw }); } } }
  return [B, Q];
}
const mirrorGeo = g => { const h = g.clone(), p = h.attributes.position, n = h.attributes.normal, i = h.index.array; for (let k = 0; k < p.count; k++) { p.setX(k, -p.getX(k)); n.setX(k, -n.getX(k)); } for (let k = 0; k < i.length; k += 3) { const t = i[k + 1]; i[k + 1] = i[k + 2]; i[k + 2] = t; } h.computeBoundingSphere(); h.computeBoundingBox(); return h; };

// ---------------------------------------------------------------- montaj
const models = new Map();
function wheelSpec(S, i) { const sh = S.sh, w = sh.wheel || {}, tw = sh.tw ? sh.tw[i] * MM : S.tr[1], t = [S.R, tw, S.tr[2]], trk = (sh.trk || S.inf.trk || [S.W2 * 2 - .26, S.W2 * 2 - .26])[i]; return { t, x: min(trk / 2, S.W2 - tw / 2 - (sh.wi ?? 14) * MM), z: S.F - S.dw[i], w }; }
function build(id, lod) {
  const key = id + lod; if (models.has(key)) return models.get(key); const S = solid(id), K = new Kit(id, lod), sh = S.sh; if (sh.body !== 0) { bodyMesh(K); cabinMesh(K); } glazing(K); if (sh.deco) sh.deco(K, CH); if (sh.ind && lod < 2) { const [x0, y0, x1, y1, w] = sh.ind; K.s('F', [[x0, y0], [x1, y1]], w || 9, { c: '#c9781c', rg: .25, ch: CH.IN, off: lod ? undefined : 2, z: lod ? 2 : 0, l: 1 }); } if (sh.body !== 0) { bodyShell(K); cabin(K); arches(K); bulkhead(K); } interior(K); mirrors(K);
  const wh = [wheelSpec(S, 0), wheelSpec(S, 1)], an = K.an; an.headL ||= new THREE.Vector3(S.W2 - .22, .65, S.F - .1); an.tailL ||= new THREE.Vector3(S.W2 - .2, .8, S.F - S.L + .05); an.top = new THREE.Vector3(0, S.H, 0); const m = { S, K, b: K.b, wh, an, wg: null }; models.set(key, m); return m;
}
let M = null, tex = null;
const hook = (mat, o = {}) => {
  mat.onBeforeCompile = s => {
    if (o.u) s.uniforms.uCh = o.u; const lp = o.lamp; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec2 rm;varying vec2 vRM;${lp ? 'attribute float ch;uniform float uCh[10];varying float vE;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvRM=rm;${lp ? 'vE=uCh[int(ch+.5)];' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vRM;${lp ? 'varying float vE;' : ''}`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vRM.y;');
    if (lp) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vColor.rgb*vE;'); if (o.tail) s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef TONE_MAPPING\nfloat tE=max(.05,toneMappingExposure);\n#else\nfloat tE=1.;\n#endif\ntotalEmissiveRadiance+=vec3(.36,.017,.003)*vColor.r*vColor.r/tE;').replace('#include <color_fragment>', 'diffuseColor.rgb=vec3(.15,.003,.004);');
  }; mat.customProgramCacheKey = () => 'car' + (o.lamp ? 'L' : '') + (o.tail ? 'T' : ''); return mat;
};
function glassHook(m) { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float gsp=max(max(totalSpecular.r,totalSpecular.g),totalSpecular.b);diffuseColor.a=clamp(diffuseColor.a+gsp*.9,0.,1.);outgoingLight=totalDiffuse+totalSpecular/max(diffuseColor.a,.05);\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => 'carglass'; return m; }
function mats() {
  if (M) return M; tex = atlasTexture(); const std = o => new THREE.MeshStandardMaterial(o);
  M = { rest: hook(std({ vertexColors: true, map: tex, alphaTest: .3, envMapIntensity: 1 })), restT: hook(std({ vertexColors: true, map: tex })), glassT: std({ color: '#0b0f12', roughness: .06, metalness: .35, envMapIntensity: 1.1 }), glassH: glassHook(new THREE.MeshPhysicalMaterial({ color: '#0a0f10', roughness: .03, metalness: 0, ior: 1.75, transparent: true, opacity: .62, depthWrite: false, side: THREE.FrontSide })), cover: glassHook(new THREE.MeshPhysicalMaterial({ color: '#e8f0f4', roughness: .03, ior: 1.6, transparent: true, opacity: .07, depthWrite: false })), tailT: hook(std({ vertexColors: true, roughness: .3 }), { tail: 1 }), paintT: std({ color: '#ffffff', roughness: .32, metalness: .15, envMapIntensity: 1 }), int: std({ vertexColors: true, roughness: .85 }) };
  return M;
}
const FIN = { metalik: { roughness: .36, metalness: .62, clearcoat: 1, clearcoatRoughness: .03, flake: .55 }, parlak: { roughness: .42, metalness: .0, clearcoat: 1, clearcoatRoughness: .02, flake: 0 }, mat: { roughness: .55, metalness: .35, clearcoat: 0, clearcoatRoughness: .5, flake: .12 }, inci: { roughness: .3, metalness: .35, clearcoat: 1, clearcoatRoughness: .02, flake: .3 } };

/** Sürülebilir araç görseli. */
/** Kamyon, kamyonet, otobüs: tek model trafik modelidir; aynı sözleşmeyle sarılır */
function heavyVisual(id, o) {
  const S = solid(id), group = new THREE.Group(), own = [], a = getTrafficAnchors(id); group.name = 'car-' + id; let paint, tail; for (const p of getTrafficParts(id, 1)) { let mt = p.material; if (p.role === 'paint') { mt = paint = mt.clone(); own.push(mt); } const q = p.role === 'tail' ? new THREE.InstancedMesh(p.geometry, mt, 1) : new THREE.Mesh(p.geometry, mt); if (p.role === 'tail') { tail = q; q.setMatrixAt(0, new THREE.Matrix4()); q.setColorAt(0, new THREE.Color(.12, .12, .12)); q.frustumCulled = false; } q.name = p.role; q.castShadow = p.role !== 'glass'; q.receiveShadow = true; group.add(q); }
  const V = (v, s = 1) => new THREE.Vector3(v.x * s, v.y, v.z), rear = new THREE.Vector3(0, .6, S.F - S.L), front = new THREE.Vector3(0, .5, S.F), col = new THREE.Color();
  const vis = { id, group, body: group, wheels: [], finish: 'parlak', anchors: { headL: V(a.headL), headR: V(a.headL, -1), tailL: V(a.tailL), tailR: V(a.tailL, -1), exhaust: [new THREE.Vector3(.9, .5, S.F - 3)], plates: [front, rear], plateF: front, plateR: rear, top: new THREE.Vector3(0, S.H, 0), wheels: [] }, setColor(h) { paint.color.set(h); }, setFinish(n) { vis.finish = n; }, setInteriorView() { }, update(s = {}) { if (!tail) return; const v = s.brake > .04 ? 1 : s.lights ? .5 : .12; tail.setColorAt(0, col.setRGB(v, v, v)); tail.instanceColor.needsUpdate = true; }, dispose() { for (const m of own) m.dispose(); tail?.dispose(); group.removeFromParent(); }, stats() { let t = 0, d = 0; group.traverse(q => { if (q.isMesh) { d++; t += q.geometry.index.count / 3; } }); return { tris: t, draws: d }; } };
  vis.setColor(o.color || S.inf.colors[0]); return vis;
}
export function createCarVisual(id, o = {}) {
  if (solid(id).sh.axles) return heavyVisual(id, o);
  const lod = o.quality ? 1 : 0, m = build(id, lod), S = m.S, sh = S.sh, X = mats(), inf = S.inf, group = new THREE.Group(), body = new THREE.Group(), front = new THREE.Group(), cab = new THREE.Group(); group.name = 'car-' + id; body.add(front, cab); group.add(body);
  if (!m.geo) { const b = m.b; if (lod) for (const w of m.wh) { const q = wheelBufs(w.t, w.w, 1)[1]; if (q.tris) for (const sg of [1, -1]) { const P = [], N = []; for (let k = 0; k < q.p.length; k += 3) { P.push([(q.p[k] + w.x) * sg, q.p[k + 1] + S.R, q.p[k + 2] + w.z]); N.push([q.n[k] * sg, q.n[k + 1], q.n[k + 2]]); } b.rest.add(P, N, q.i, { c: w.w.cal, rg: .35, mt: .1, u: m.K.white.cu, v: m.K.white.cv }); } } m.geo = { paint: b.paint.geo('pnu'), paintB: b.paintB.geo('pnu'), rest: b.rest.geo('pncum'), restB: b.restB.geo('pncum'), glass: b.glass.geo('pn'), cover: b.cover.geo('pn'), lamp: b.lamp.geo('pncumh'), lampB: b.lampB.geo('pncumh'), int: b.int.geo('pnc') }; m.wg = m.wh.map(w => { const [a, q] = wheelBufs(w.t, w.w, lod), g = a.geo('pncum'), c = lod ? null : q.geo('pncum'); return { L: g, R: mirrorGeo(g), cL: c, cR: c && mirrorGeo(c) }; }); if (S.sh.spin) { } }
  const uni = { value: new Float32Array(10) }, paint = new THREE.MeshPhysicalMaterial({ color: o.color || inf.colors[0] }), lampM = hook(new THREE.MeshStandardMaterial({ vertexColors: true }), { lamp: 1, u: uni }), G = m.geo, own = [paint, lampM];
  const add = (p, g, mt, sd = true, nm) => { if (!g) return null; const q = new THREE.Mesh(g, mt); q.name = nm || ''; q.castShadow = sd; q.receiveShadow = sd; p.add(q); return q; };
  add(front, G.paint, paint, true, 'paint'); add(front, G.rest, X.rest, true, 'rest'); add(front, G.lamp, lampM, false, 'lamp'); const cov = add(front, G.cover, X.cover, false, 'cover'); if (cov) cov.renderOrder = 3; add(cab, G.paintB, paint, true, 'paintB'); add(cab, G.restB, X.rest, false, 'restB'); add(cab, G.lampB, lampM, false, 'lampB'); add(cab, G.int, X.int, false, 'int'); const gl = add(cab, G.glass, lod ? X.glassT : X.glassH, false, 'glass'); if (gl && !lod) gl.renderOrder = 4;
  const wheels = []; for (let i = 0; i < 4; i++) { const w = m.wh[i >> 1], g = m.wg[i >> 1], left = i % 2 === 0, hub = new THREE.Group(), sp = add(hub, left ? g.L : g.R, X.rest); hub.position.set(left ? w.x : -w.x, S.R, w.z); const c = left ? g.cL : g.cR; if (c) add(hub, c, X.rest, false); group.add(hub); wheels.push({ hub, sp }); }
  const V = (v, s = 1) => new THREE.Vector3(v.x * s, v.y, v.z), a = m.an, anchors = { headL: V(a.headL), headR: V(a.headL, -1), tailL: V(a.tailL), tailR: V(a.tailL, -1), exhaust: a.exhaust.map(v => V(v)), plates: a.plates.map(v => v.clone()), plateF: V(a.plates[0] || a.top), plateR: V(a.plates[1] || a.plates[0] || a.top), top: a.top.clone(), wheels: wheels.map(w => w.hub.position.clone()) };
  const setFinish = n => { const f = FIN[n] || FIN.metalik; paint.roughness = f.roughness; paint.metalness = f.metalness; paint.clearcoat = f.clearcoat; paint.clearcoatRoughness = f.clearcoatRoughness; if (f.flake) { paint.normalMap = flakeNormal(); paint.normalScale.set(f.flake * .35, f.flake * .35); } else paint.normalMap = null; paint.sheen = 0; paint.needsUpdate = true; vis.finish = n; };
  const vis = {
    id, group, body, anchors, wheels, finish: 'metalik', setColor(h) { paint.color.set(h); }, setFinish, setInteriorView(b) { cab.visible = !b; },
    update(s = {}) { const u = uni.value, li = s.lights || 0, br = s.brake || 0; u[1] = sh.nodrl && !li ? 0 : 1.6 + li * .3; u[2] = li ? 3.2 : 0; u[3] = li > 1 ? 4 : 0; u[4] = li ? .9 : 0; u[5] = br > .04 ? 1.6 : 0; u[6] = s.left ? 3 : 0; u[7] = s.right ? 3 : 0; u[8] = s.reverse ? 2.2 : 0; u[9] = br > .04 ? .95 : li ? .42 : 0; for (let i = 0; i < 4; i++) { const w = wheels[i]; if (s.wheelRot) w.sp.rotation.x = s.wheelRot[i]; if (i < 2) w.hub.rotation.y = s.steer || 0; w.hub.position.y = S.R + (s.susp ? s.susp[i] : 0); } },
    dispose() { for (const m of own) m.dispose(); group.removeFromParent(); }, stats() { let t = 0, d = 0; group.traverse(q => { if (q.isMesh) { d++; t += q.geometry.index.count / 3; } }); return { tris: t, draws: d }; },
  }; setFinish(o.finish || 'metalik'); vis.update({}); return vis;
}

const parts = new Map();
/** Trafik için paylaşılan örneklenebilir parçalar. lod 1: ≤4 parça, lod 2: ≤2 parça */
export function getTrafficParts(id, lod = 1) {
  const key = id + '/' + lod; if (parts.has(key)) return parts.get(key); const l = lod >= 2 ? 3 : 2, m = build(id, l), S = m.S, X = mats(), b = m.b, F = S.F;
  for (const w of S.sh.axles ? S.sh.axles.map(a => ({ ...wheelSpec(S, a[2] || 0), z: F - a[0] * MM, ...(a[1] ? { x: a[1] * MM } : {}), t: a[3] ? [S.R, a[3] * MM, S.tr[2]] : wheelSpec(S, 0).t })) : m.wh) { const [q] = wheelBufs(w.t, w.w, l), P = [], N = []; for (let k = 0; k < q.p.length; k += 3) { P.push([q.p[k] + (l === 3 && !S.sh.axles ? S.W2 - w.t[1] / 2 * .82 + .004 : w.x), q.p[k + 1] + S.R, q.p[k + 2] + w.z]); N.push([q.n[k], q.n[k + 1], q.n[k + 2]]); } for (const s of [1, -1]) { const o = b.rest.p.length / 3; for (let k = 0; k < P.length; k++) { b.rest.p.push(P[k][0] * s, P[k][1], P[k][2]); b.rest.n.push(N[k][0] * s, N[k][1], N[k][2]); } b.rest.c.push(...q.c); b.rest.u.push(...q.u); b.rest.m.push(...q.m); b.rest.h.push(...q.h); for (let k = 0; k < q.i.length; k += 3) b.rest.i.push(o + q.i[k], o + q.i[k + (s > 0 ? 1 : 2)], o + q.i[k + (s > 0 ? 2 : 1)]); } }
  const out = [], add = (role, g, material) => { if (g) out.push({ role, geometry: g, material }); }; add('paint', b.paint.geo('pn'), X.paintT); add('rest', b.rest.geo('pncum'), X.restT); if (l === 2) { add('glass', b.glass.geo('pn'), X.glassT); add('tail', b.tail.geo('pncum'), X.tailT); } parts.set(key, out); return out;
}
/** Trafik aracı lamba konumları (gece parlaması için) */
export function getTrafficAnchors(id) { const S = solid(id), a = build(id, 2).an; const V = v => new THREE.Vector3(v.x, v.y, v.z); return { headL: V(a.headL), tailL: V(a.tailL), size: [S.L, S.W2 * 2, S.H] }; }
export { MODEL_IDS };
export const dbgBuild = build;
