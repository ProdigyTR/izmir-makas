import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE = path.join(ROOT, 'tools', 'cache');
export const LAT0 = 38.4189, LON0 = 27.1287, KX = 87343, KZ = 111004;
export const px = lon => (lon - LON0) * KX, pz = lat => -(lat - LAT0) * KZ;
export const toLon = x => x / KX + LON0, toLat = z => -z / KZ + LAT0;
export const readJSON = f => JSON.parse(fs.readFileSync(path.join(CACHE, f)));

export function decodePNG(buf) {
  let o = 8, w = 0, h = 0, ct = 2; const parts = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o), ty = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + len);
    if (ty === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; }
    if (ty === 'IDAT') parts.push(d); o += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(parts)), st = w * bpp, out = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)], s = y * (st + 1) + 1, q = y * st;
    for (let i = 0; i < st; i++) {
      const a = i >= bpp ? out[q + i - bpp] : 0, b = y ? out[q - st + i] : 0, c = y && i >= bpp ? out[q - st + i - bpp] : 0;
      let v = raw[s + i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[q + i] = v & 255;
    }
  }
  return { w, h, bpp, data: out };
}
const T = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
export function encodePNG(w, h, rgb) {
  const ch = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const hd = Buffer.alloc(13); hd.writeUInt32BE(w, 0); hd.writeUInt32BE(h, 4); hd[8] = 8; hd[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', hd), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}
export function loadDEM() {
  const Z = 11, dir = path.join(CACHE, 'dem'); let x0 = 1e9, x1 = 0, y0 = 1e9, y1 = 0; const fl = fs.readdirSync(dir).map(f => { const [, x, y] = f.replace('.png', '').split('_').map(Number); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); return { f, x, y }; });
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256, g = new Float32Array(W * H);
  for (const t of fl) { const p = decodePNG(fs.readFileSync(path.join(dir, t.f))); for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const o = (j * 256 + i) * p.bpp; g[((t.y - y0) * 256 + j) * W + (t.x - x0) * 256 + i] = p.data[o] * 256 + p.data[o + 1] + p.data[o + 2] / 256 - 32768; } }
  const S = 256 * 2 ** Z;
  return (x, z) => {
    const lon = toLon(x), r = toLat(z) * Math.PI / 180;
    const fx = (lon + 180) / 360 * S - x0 * 256 - .5, fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * S - y0 * 256 - .5;
    const ix = Math.max(0, Math.min(W - 2, Math.floor(fx))), iy = Math.max(0, Math.min(H - 2, Math.floor(fy))), u = Math.max(0, Math.min(1, fx - ix)), v = Math.max(0, Math.min(1, fy - iy)), k = iy * W + ix;
    return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + W] * (1 - u) + g[k + W + 1] * u) * v;
  };
}
/** Hücre tabanlı nokta/segment karması */
export class Hash {
  constructor(s) { this.s = s; this.m = new Map(); }
  k(i, j) { return ((i & 0x3fff) << 14) | (j & 0x3fff); }
  add(x, z, v) { const k = this.k(Math.floor(x / this.s), Math.floor(z / this.s)); const a = this.m.get(k); if (a) a.push(v); else this.m.set(k, [v]); }
  near(x, z, r, fn) { const s = this.s, a = Math.floor((x - r) / s), b = Math.floor((x + r) / s), c = Math.floor((z - r) / s), d = Math.floor((z + r) / s); for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) { const l = this.m.get(this.k(i, j)); if (l) for (const v of l) fn(v); } }
}
