// İkili ağ protokolü. Metin mesajları JSON, durum paketleri ikili (little-endian).
export const PV = 1, C_STATE = 1, S_SNAP = 2;
export const FL = { BRAKE: 1, LEFT: 2, RIGHT: 4, LOW: 8, HIGH: 16, NITRO: 32, HAND: 64, REV: 128 };
export const TF = { BRAKE: 1, LEFT: 2, RIGHT: 4, HAZ: 8, KNOCK: 16, LIGHTS: 32 };
const PI = Math.PI, a16 = h => { h = Math.atan2(Math.sin(h), Math.cos(h)); return Math.round(h / PI * 32767); }, c16 = v => Math.max(-32767, Math.min(32767, Math.round(v))), c8 = v => Math.max(-127, Math.min(127, Math.round(v)));
export const STATE_SIZE = 25;
export function writeState(dv, o, s) { dv.setFloat32(o, s.x, true); dv.setFloat32(o + 4, s.z, true); dv.setFloat32(o + 8, s.y, true); dv.setInt16(o + 12, a16(s.h), true); dv.setInt16(o + 14, c16(s.vx * 100), true); dv.setInt16(o + 16, c16(s.vz * 100), true); dv.setInt16(o + 18, c16(s.w * 1000), true); dv.setInt8(o + 20, c8(s.steer * 150)); dv.setUint8(o + 21, s.flags); dv.setUint16(o + 22, Math.min(65535, s.rpm), true); dv.setInt8(o + 24, s.gear); return o + STATE_SIZE; }
export function readState(dv, o, s = {}) { s.x = dv.getFloat32(o, true); s.z = dv.getFloat32(o + 4, true); s.y = dv.getFloat32(o + 8, true); s.h = dv.getInt16(o + 12, true) / 32767 * PI; s.vx = dv.getInt16(o + 14, true) / 100; s.vz = dv.getInt16(o + 16, true) / 100; s.w = dv.getInt16(o + 18, true) / 1000; s.steer = dv.getInt8(o + 20) / 150; s.flags = dv.getUint8(o + 21); s.rpm = dv.getUint16(o + 22, true); s.gear = dv.getInt8(o + 24); return s; }
export function encodeClient(s, time) { const b = new ArrayBuffer(5 + STATE_SIZE), dv = new DataView(b); dv.setUint8(0, C_STATE); dv.setUint32(1, time >>> 0, true); writeState(dv, 5, s); return b; }
export const TR_SIZE = 22;
/** players: [{id,time,state}], traffic: trafik nesneleri */
export function encodeSnap(time, players, traffic) {
  const b = new ArrayBuffer(8 + players.length * (6 + STATE_SIZE) + traffic.length * TR_SIZE), dv = new DataView(b); dv.setUint8(0, S_SNAP); dv.setUint32(1, time >>> 0, true); dv.setUint8(5, players.length); dv.setUint16(6, traffic.length, true); let o = 8;
  for (const p of players) { dv.setUint16(o, p.id, true); dv.setUint32(o + 2, p.time >>> 0, true); o = writeState(dv, o + 6, p.state); }
  for (const t of traffic) { dv.setUint16(o, t.id, true); dv.setUint8(o + 2, t.m); dv.setUint8(o + 3, t.col); dv.setFloat32(o + 4, t.x, true); dv.setFloat32(o + 8, t.z, true); dv.setInt16(o + 12, c16(t.y * 20), true); dv.setInt16(o + 14, a16(t.h), true); dv.setInt16(o + 16, c16(t.vx * 100), true); dv.setInt16(o + 18, c16(t.vz * 100), true); dv.setInt8(o + 20, c8(t.w * 40)); dv.setUint8(o + 21, t.flags); o += TR_SIZE; }
  return b;
}
export function decodeSnap(ab) {
  const dv = new DataView(ab), r = { time: dv.getUint32(1, true), players: [], traffic: [] }, np = dv.getUint8(5), nt = dv.getUint16(6, true); let o = 8;
  for (let i = 0; i < np; i++) { const id = dv.getUint16(o, true), time = dv.getUint32(o + 2, true); r.players.push({ id, time, state: readState(dv, o + 6) }); o += 6 + STATE_SIZE; }
  for (let i = 0; i < nt; i++) { r.traffic.push({ id: dv.getUint16(o, true), m: dv.getUint8(o + 2), col: dv.getUint8(o + 3), x: dv.getFloat32(o + 4, true), z: dv.getFloat32(o + 8, true), y: dv.getInt16(o + 12, true) / 20, h: dv.getInt16(o + 14, true) / 32767 * PI, vx: dv.getInt16(o + 16, true) / 100, vz: dv.getInt16(o + 18, true) / 100, w: dv.getInt8(o + 20) / 40, flags: dv.getUint8(o + 21) }); o += TR_SIZE; }
  return r;
}
/** Hava: herkeste aynı, sunucu saatinden (sn). 27 dakikada bir ~5,5 dk yağmur. rain: yağış 0..1, wet: yol ıslaklığı 0..1 */
export function weatherAt(t) { const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, p = ((t % 1620) + 1620) % 1620; return { rain: ss(560, 610, p) * (1 - ss(850, 900, p)), wet: ss(570, 640, p) * (1 - ss(900, 1060, p)) }; }
