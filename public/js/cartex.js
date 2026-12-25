// Araç detay atlası (plaka, yazı, tabela) ve metalik pul normal haritası: hepsi çalışma anında canvas ile çizilir.
import * as THREE from 'three';
const W = 2048, H = 1024; let cv = null, cx = null, tex = null, X = 0, Y = 0, RH = 0; const rects = new Map();
function init() { if (cv) return; cv = document.createElement('canvas'); cv.width = W; cv.height = H; cx = cv.getContext('2d'); cx.clearRect(0, 0, W, H); tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; alloc('white', 24, 24, (c, x, y) => { c.fillStyle = '#fff'; c.fillRect(x, y, 24, 24); }); }
export function atlasTexture() { init(); return tex; }
export function alloc(key, w, h, draw) { init(); if (rects.has(key)) return rects.get(key); if (X + w + 8 > W) { X = 0; Y += RH + 8; RH = 0; } const x = X + 4, y = Y + 4; if (y + h > H) { console.warn('araç atlası doldu', key); return rects.get('white'); } X += w + 8; RH = Math.max(RH, h); cx.save(); draw(cx, x, y, w, h); cx.restore(); const r = { u0: (x + .5) / W, u1: (x + w - .5) / W, v0: 1 - (y + h - .5) / H, v1: 1 - (y + .5) / H, cu: (x + w / 2) / W, cv: 1 - (y + h / 2) / H, ar: w / h }; rects.set(key, r); tex.needsUpdate = true; return r; }
export const atlasRect = k => { init(); return rects.get(k); };
const FONT = '"Arial Narrow",Arial,"Helvetica Neue",sans-serif';
export function textRect(s, f = {}) {
  init(); const k = 't:' + s + JSON.stringify(f); if (rects.has(k)) return rects.get(k); const h = 48, fnt = `${f.i ? 'italic ' : ''}${f.w || 700} 44px ${f.f || 'Arial,sans-serif'}`; cx.font = fnt; const sp = f.sp || 0, w = Math.ceil(cx.measureText(s).width + sp * (s.length - 1)) + 8;
  return alloc(k, w, h, (c, x, y) => { c.font = fnt; c.fillStyle = '#fff'; c.textBaseline = 'middle'; let q = x + 4; for (const ch of s) { c.fillText(ch, q, y + h / 2 + 2); q += c.measureText(ch).width + sp; } });
}
const LT = 'ABCDEFGHJKLMNPRSTUVYZ';
export function plateText(id) { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; const r = () => (h = (h * 1103515245 + 12345) >>> 0) / 4294967296; if (id === 'taxi') return '35 T 4521'; const n = r() < .5 ? 2 : 3; let t = ''; for (let i = 0; i < n; i++) t += LT[r() * LT.length | 0]; return `35 ${t} ${n === 3 ? 100 + (r() * 899 | 0) : 1000 + (r() * 8999 | 0)}`; }
export function plateRect(id) {
  return alloc('p:' + id, 260, 56, (c, x, y, w, h) => { c.fillStyle = '#f4f5f3'; c.fillRect(x, y, w, h); c.fillStyle = '#1238a0'; c.fillRect(x, y, 27, h); c.fillStyle = '#fff'; c.font = `700 15px ${FONT}`; c.textAlign = 'center'; c.fillText('TR', x + 13, y + h - 9); c.strokeStyle = '#111'; c.lineWidth = 3; c.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3); c.fillStyle = '#0b0b0c'; c.font = `700 46px ${FONT}`; c.textBaseline = 'middle'; const t = plateText(id), m = c.measureText(t).width, s = Math.min(1, (w - 44) / m); c.translate(x + 30 + (w - 32) / 2, y + h / 2 + 3); c.scale(s, 1); c.fillText(t, 0, 0); });
}
let fk = null;
export function flakeNormal() { if (fk) return fk; const n = 256, d = new Uint8Array(n * n * 4); let s = 12345; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < n * n; i++) { const a = r() * 6.283, t = Math.pow(r(), 2) * .75; d[i * 4] = 128 + Math.cos(a) * t * 127; d[i * 4 + 1] = 128 + Math.sin(a) * t * 127; d[i * 4 + 2] = 128 + Math.sqrt(1 - t * t) * 127; d[i * 4 + 3] = 255; } fk = new THREE.DataTexture(d, n, n); fk.wrapS = fk.wrapT = THREE.RepeatWrapping; fk.magFilter = THREE.LinearFilter; fk.minFilter = THREE.LinearMipmapLinearFilter; fk.generateMipmaps = true; fk.needsUpdate = true; return fk; }
/** opak tabela (taksi, otobüs hattı, dorse yazısı) */
export function signRect(key, t, bg = '#111', fg = '#ffb52e', w = 320, h = 64) { return alloc('s:' + key, w, h, (c, x, y) => { c.fillStyle = bg; c.fillRect(x, y, w, h); c.fillStyle = fg; c.font = '900 46px Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; const m = c.measureText(t).width, s = Math.min(1, (w - 16) / m); c.translate(x + w / 2, y + h / 2 + 3); c.scale(s, 1); c.fillText(t, 0, 0); }); }
