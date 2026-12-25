// Araç fiziği: iki aks + dört teker yükü, tork eğrisi, vites kutusu, sürtünme elipsi, aero, yardımcılar.
// Eksen: ileri f=(cos h, sin h), sağ r=(-sin h, cos h) (x doğu, z güney). Pozitif direksiyon/yaw = sağa.
import { CAR, obbOf } from './cars.js';
const G = 9.81, RHO = 1.2, W2R = 60 / (2 * Math.PI), clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;

/** Motor torku (Nm), tam gaz */
export function torqueAt(e, rpm) {
  const wp = e.rpm / W2R, tp = e.hp * 745.7 / wp;
  if (e.ev) return rpm < e.r2 ? e.nm : Math.max(0, Math.min(e.nm, e.hp * 745.7 / (rpm / W2R)));
  if (rpm < e.r1) { const t = clamp((rpm - 700) / Math.max(1, e.r1 - 700), 0, 1); return e.nm * lerp(.5, 1, Math.sqrt(t)); }
  if (rpm <= e.r2) return e.nm; if (rpm <= e.rpm) { const t = (rpm - e.r2) / Math.max(1, e.rpm - e.r2); return lerp(e.nm, tp, t); }
  return Math.max(0, tp * (1 - .22 * (rpm - e.rpm) / Math.max(200, e.red - e.rpm)));
}
const cache = new Map();
/** Katalog verisinden türetilmiş, fabrika 0-100 ve azami hıza kalibre edilmiş parametreler */
export function carParams(id) {
  if (cache.has(id)) return cache.get(id); const c = CAR[id], e = { ...c.eng, ev: !!c.ev }, R = c.tire[0], [L, W, H] = c.dim; const p = { id, c, e, R, m: c.mass + 75, wb: c.wb, a: c.wb * (1 - c.wf), b: c.wb * c.wf, hcg: H * (c.id === 'g63' || c.id === 'transit' ? .36 : .355), gears: c.gears.slice(), drv: c.drv, obb: obbOf(id), hw: W / 2, mu: c.grip * 1.06, crr: .012 };
  p.Iz = p.m * (L * L + W * W) / 12 * .92; p.fr = c.drv === 'FWD' ? 1 : c.drv === 'RWD' ? 0 : c.wf < .45 ? .32 : .40; p.rx = c.drv === 'RWD' && c.grip > 1 ? 1.16 : 1.02; p.eff = c.drv === 'AWD' ? .85 : .89; p.shift = /Manuel/.test(c.box) ? .26 : /DCT|DSG|PDK|LDF/.test(c.box) ? .07 : c.ev ? 0 : .14;
  const vt = c.top / 3.6; let area = W * H * .84, cda = c.cd * area; // azami hızda güç dengesi
  if (c.ev) { p.gears = [e.red / W2R * R / (vt * 1.08)]; p.fin = 1; } else { p.fin = c.fin; const vmax = g => e.red / W2R * R / (p.gears[g] * p.fin); let g = p.gears.length - 1; while (g > 0 && vmax(g - 1) >= vt * 1.02) g--; if (vmax(p.gears.length - 1) < vt * 1.04) p.fin *= vmax(p.gears.length - 1) / (vt * 1.06); }
  const best = v => { let f = 0; for (const g of p.gears) { const rpm = v / R * g * p.fin * W2R; if (rpm <= e.red) f = Math.max(f, torqueAt(e, Math.max(rpm, 900)) * g * p.fin * p.eff / R); } return f; };
  const fitTop = k => { const need = (best(vt) * k - p.crr * p.m * G * (1 + vt / 60)) / (.5 * RHO * vt * vt); p.limiter = Infinity; if (need > cda * 1.12) { p.limiter = vt * 1.005; p.cda = cda; } else p.cda = Math.max(need, cda * .5); }; fitTop(1); p.down = c.cls === 'Süper' || c.cls === 'Hiper' ? .9 : c.cls === 'Performans' || c.id === 'civic' ? .5 : .1;
  // 0-100 kalibrasyonu: kalkış çekişi / güç çarpanı
  const sim = k => { let v = 0, t = 0, g = 0, sh = 0, axp = 0; const dt = .01; while (v < 100 / 3.6 && t < 30) { let rpm = v / R * p.gears[g] * p.fin * W2R; if (sh > 0) sh -= dt; else if (rpm > e.red * .97 && g < p.gears.length - 1) { g++; sh = p.shift; } rpm = Math.max(rpm, c.ev ? 0 : Math.min(e.r1 + 700, e.red * .55)); let F = sh > 0 ? 0 : torqueAt(e, rpm) * p.gears[g] * p.fin * p.eff / R * k; const Fr = p.m * (G * p.a + axp * p.hcg) / p.wb, Ff = p.m * G - Fr, mu = p.mu; const cap = c.drv === 'FWD' ? Ff * mu : c.drv === 'RWD' ? Fr * mu * 1.03 * p.rx : p.m * G * mu; F = Math.min(F, cap * .93); const a = (F - .5 * RHO * p.cda * v * v - p.crr * p.m * G) / (p.m * 1.04); axp += (a - axp) * .1; v += a * dt; t += dt; } return t; };
  p.k = 1; for (let r = 0; r < 5; r++) { const goal = Math.max(c.a100 * .97, sim(1.3) + .04); let lo = .5, hi = 1.3; for (let i = 0; i < 14; i++) { const k = (lo + hi) / 2; if (sim(k) > goal) lo = k; else hi = k; } p.k = hi; fitTop(p.k); } p.t100 = sim(p.k); cache.set(id, p); return p;
}

export class CarSim {
  constructor(id) { this.p = carParams(id); this.id = id; this.reset(0, 0, 0, 0); this.assist = { abs: true, tc: 1, esp: 1 }; this.auto = true; this.nitro = 0; this.draft = 0; }
  reset(x, y, z, h) { Object.assign(this, { x, y, z, h, vx: 0, vz: 0, w: 0, vy: 0, u: 0, lat: 0, ax: 0, ay: 0, pitch: 0, roll: 0, pv: 0, rv: 0, gp: 0, gr: 0, gear: 1, rpm: this.p.e.idle, shiftT: 0, steer: 0, steerIn: 0, spin: [0, 0, 0, 0], wr: [0, 0, 0, 0], slipF: 0, slipR: 0, wheelspin: 0, lock: 0, hits: [], surf: {}, ground: y, thr: 0, brk: 0, nitroOn: false, revHold: 0, wallT: 0, onRoad: true, ys: [y, y, y, y] }); return this; }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get kmh() { return this.speed * 3.6; }
  /** inp: {thr,brk,steer(-1..1, + sağ),hand,nitro,up,down}. dt: kare süresi. net: yol ağı. others: [{x,y,z,h,vx,vz,w,obb,id}] */
  step(dt, inp, net, others) {
    this.hits.length = 0; const n = Math.max(1, Math.min(24, Math.ceil(dt / (1 / 200)))), h = dt / n; if (inp.up) this.shift(1); if (inp.down) this.shift(-1);
    for (let i = 0; i < n; i++) { this.sub(h, inp); if (net) this.ground4(h, net, i === 0 || n < 4 || i % 2 === 0); if (others) for (const o of others) this.collide(o); }
    if (others) for (let i = others.length - 1; i >= 0; i--) this.collide(others[i]); // sıkışmada son söz: hiçbir araç iç içe kalmasın
  }
  shift(d) { const g = this.gear + d; if (this.shiftT > 0 || g < -1 || g > this.p.gears.length) return; if (d < 0 && g >= 1) { const rpm = Math.abs(this.u) / this.p.R * this.p.gears[g - 1] * this.p.fin * W2R; if (rpm > this.p.e.red * 1.02) return; } if (g < 0 && this.u > 2) return; this.gear = g; this.shiftT = this.p.shift; }
  sub(dt, inp) {
    const p = this.p, e = p.e, c = Math.cos(this.h), s = Math.sin(this.h); let u = this.vx * c + this.vz * s, v = -this.vx * s + this.vz * c; const sp = Math.abs(u); let thr = clamp(inp.thr, 0, 1), brk = clamp(inp.brk, 0, 1), rev = false;
    // otomatik vites + geri
    if (this.auto) {
      if (this.gear > 0 && u < .6 && brk > .1 && thr < .05) { this.revHold += dt; if (this.revHold > .18) { this.gear = -1; this.shiftT = .1; } } else if (this.gear < 0 && u > -.8 && thr > .05 && brk < .05) { this.gear = 1; this.shiftT = .1; } else this.revHold = 0;
      if (this.gear < 0) { const t = thr; thr = brk; brk = t; }
      if (this.gear > 0 && this.shiftT <= 0 && !e.ev) {
        const wr = g => sp / p.R * p.gears[g - 1] * p.fin * W2R * (1 + this.wheelspin * .35), fo = g => wr(g) > e.red ? 0 : torqueAt(e, Math.max(wr(g), 900)) * p.gears[g - 1], top = p.gears.length, g = this.gear, r = wr(g);
        if (this.thr > .8) { if (g < top && (r > e.red * .965 || (r > e.red * .7 && fo(g + 1) > fo(g) * 1.02))) { this.gear++; this.shiftT = p.shift; this.upT = 1.2; } else if (g > 1 && !(this.upT > 0)) { let q = g, bf = fo(g) * 1.07; for (let i = g - 1; i > 0; i--) if (wr(i) < e.red * .84 && fo(i) > bf) { bf = fo(i); q = i; } if (q !== g) { this.gear = q; this.shiftT = p.shift * .7; } } }
        else { const up = lerp(e.red * .40, e.red * .9, clamp(this.thr * 1.1, 0, 1)); if (g < top && r > up) { this.gear++; this.shiftT = p.shift; } else if (g > 1 && r < lerp(e.red * .20, e.red * .42, this.thr) && wr(g - 1) < e.red * .9) { this.gear--; this.shiftT = p.shift * .7; } }
      }
    }
    this.thr = lerp(this.thr, thr, Math.min(1, dt * 14)); this.brk = brk; rev = this.gear < 0; if (this.shiftT > 0) this.shiftT -= dt; if (this.upT > 0) this.upT -= dt;
    // direksiyon: hıza bağlı açı sınırı (tepe kayma açısına ulaşacak kadar)
    const wm = 1 - .12 * (this.wet || 0), muG = p.mu * wm * G, vv = Math.max(sp, 3), dmax = Math.min(.61, Math.atan(p.wb * muG * 1.02 / (vv * vv)) + .085 + .05 * clamp(1 - sp / 45, 0, 1)); let target = clamp(inp.steer, -1, 1) * dmax;
    if (this.assist.esp > 0 && sp > 8) { const beta = Math.atan2(v, Math.max(2, sp)); target += clamp(beta * .55, -.3, .3) * this.assist.esp * (inp.hand ? .7 : 1) * (Math.abs(beta) > .06 ? 1 : 0); }
    const rate = lerp(4.2, 2.2, clamp(sp / 60, 0, 1)); this.steer += clamp(target - this.steer, -rate * dt, rate * dt); const d = this.steer;
    // yükler
    const down = .5 * RHO * p.down * u * u, W = p.m * G, dyn = p.m * this.ax * p.hcg / p.wb; const Fzf = Math.max(W * .08, W * p.b / p.wb - dyn + down * .42), Fzr = Math.max(W * .08, W * p.a / p.wb + dyn + down * .58); const ls = (F, F0) => 1 - .07 * (F / F0 - 1); const muF = p.mu * wm * ls(Fzf, W * p.b / p.wb), muR = p.mu * wm * ls(Fzr, W * p.a / p.wb) * 1.06; const capF = muF * Fzf, capR = muR * Fzr;
    // motor
    let gr = 0, F = 0; const g = this.gear; if (g !== 0) { gr = (g < 0 ? p.gears[0] * .95 : p.gears[g - 1]) * p.fin; } const wheelRpm = sp / p.R * gr * W2R * (1 + this.wheelspin * .35); let rpm = g === 0 ? lerp(e.idle, e.red, this.thr) : wheelRpm;
    if (!e.ev) { const launch = Math.min(e.r1 + 700, e.red * .55); if (g !== 0 && rpm < launch && this.thr > .05) rpm = Math.max(rpm, lerp(e.idle, launch, this.thr)); rpm = Math.max(e.idle, rpm); }
    if (g !== 0 && this.shiftT <= 0) { if (wheelRpm < e.red) F = torqueAt(e, rpm) * gr * p.eff / p.R * p.k * this.thr; if (this.thr < .04 && sp > 1) F = -(e.ev ? .09 * W : (.012 + .010 * gr / 4) * W * clamp(wheelRpm / e.red, 0, 1)); if (sp > (rev ? 9 : p.limiter * (this.nitroOn ? 1.1 : 1)) && F > 0) F = 0; }
    this.rpm = lerp(this.rpm, Math.min(e.red * 1.01, rpm), Math.min(1, dt * (this.shiftT > 0 ? 9 : 22))); if (rev) F = -F; if (inp.hand) F *= p.drv === 'AWD' ? .15 : p.drv === 'RWD' ? .6 : .85; const dirU = u >= 0 ? 1 : -1;
    // fren: ABS ile yük oranlı; el freni arka
    let bf = 0, br = 0; if (brk > 0) { const tot = brk * p.c.brk * 1.02 * W, sh = capF / (capF + capR); bf = tot * sh; br = tot * (1 - sh); } if (inp.hand) br = Math.max(br, capR * .62);
    let Ff = F * p.fr, Fr = F * (1 - p.fr); let spin = 0; const tc = this.assist.tc; const lim = (Fd, cap) => { const mx = cap * (tc ? .95 : .99); if (Math.abs(Fd) > mx) { spin = Math.max(spin, clamp(Math.abs(Fd) / cap - .93, 0, 1.5)); return Math.sign(Fd) * (tc ? mx : cap * .88); } return Fd; }; if (p.drv === 'AWD') { const mf = capF * .93, mr = capR * .93, ex = Math.max(0, Math.abs(Ff) - mf), ey = Math.max(0, Math.abs(Fr) - mr), sg = Math.sign(F); if (ex) { Ff -= sg * ex; Fr += sg * ex; } if (ey) { Fr -= sg * ey; Ff += sg * ey; } } Ff = lim(Ff, capF); Fr = lim(Fr, capR * p.rx); if (tc) spin *= .3; this.wheelspin = lerp(this.wheelspin, spin, Math.min(1, dt * 12));
    const stop = p.m * Math.abs(u) / dt * .5; Ff -= dirU * Math.min(bf, capF * .98, stop); Fr -= dirU * Math.min(br, capR * (inp.hand ? .85 : .98), stop); this.lock = inp.hand ? 1 : 0;
    // yanal
    const den = Math.max(sp, 2.6), af = Math.atan2(v + this.w * p.a, den) - d * (u < -.5 ? -1 : 1), ar = Math.atan2(v - this.w * p.b, den); const B = 10.5, C = 1.38, pac = a => Math.sin(C * Math.atan(B * a)); const ell = (Fx, cap) => Math.sqrt(Math.max(.10, 1 - (Fx / cap) ** 2)); let Fyf = -capF * pac(af) * ell(Ff, capF), Fyr = -capR * pac(ar) * (inp.hand ? .52 : ell(Fr, capR) * (tc && !inp.hand ? 1 : .92)); this.slipF = Math.abs(af); this.slipR = Math.abs(ar);
    const cd = Math.cos(d), sd = Math.sin(d); let fx = Ff * cd - Fyf * sd + Fr, fy = Ff * sd + Fyf * cd + Fyr;
    // aero, yuvarlanma, eğim, nitro
    fx -= .5 * RHO * p.cda * (1 - .32 * this.draft) * u * Math.abs(u) + p.crr * W * clamp(u, -1, 1) * (1 + sp / 60); this.nitroOn = !!inp.nitro && this.nitro > 0 && thr > .1 && !rev; if (this.nitroOn) { fx += Math.min(p.m * 3.4, p.e.hp * 745.7 * .45 / Math.max(12, sp)); this.nitro = Math.max(0, this.nitro - dt / 3.6); }
    fx -= p.m * G * this.gp; fy -= p.m * G * this.gr;
    let Mz = (Ff * sd + Fyf * cd) * p.a - Fyr * p.b; // ESP: hedef yaw hızına çek
    if (this.assist.esp > 0 && sp > 5) { const wt = clamp(u * Math.tan(clamp(inp.steer, -1, 1) * dmax) / (p.wb * (1 + sp * sp / 2600)), -muG / sp, muG / sp), er = this.w - wt; const over = Math.abs(this.w) > Math.abs(wt) || this.w * wt < 0; if (over) Mz -= er * p.Iz * (inp.hand ? .5 : 3.4) * this.assist.esp; }
    this.ax = lerp(this.ax, fx / p.m, Math.min(1, dt * 16)); this.ay = lerp(this.ay, fy / p.m, Math.min(1, dt * 16)); const axb = fx / (p.m * 1.04), ayb = fy / p.m; this.vx += (axb * c - ayb * s) * dt; this.vz += (axb * s + ayb * c) * dt; this.w += Mz / p.Iz * dt;
    // düşük hız: kinematik modele yaklaş, park etmiş araç sabit dursun
    if (sp < 4) { const k = 1 - sp / 4, wk = u * Math.tan(d) / p.wb; this.w = lerp(this.w, wk, Math.min(1, dt * 12 * k)); u = this.vx * c + this.vz * s; v = -this.vx * s + this.vz * c; v *= 1 - Math.min(1, dt * 10 * k); if (thr < .02 && sp < .6) { const q = Math.max(0, 1 - dt * 9); u *= q; if (Math.abs(u) < .06) u = 0; this.w *= q; } if (brk > .3 && sp < .4) { u = 0; } this.vx = u * c - v * s; this.vz = u * s + v * c; }
    this.h += this.w * dt; if (this.h > Math.PI) this.h -= 2 * Math.PI; else if (this.h < -Math.PI) this.h += 2 * Math.PI; this.x += this.vx * dt; this.z += this.vz * dt; this.u = u; this.lat = v;
    const wf = u / p.R + (p.fr > 0 && F > 0 ? this.wheelspin * 14 : 0), wrr = inp.hand && sp > 1 ? 0 : u / p.R + (p.fr < 1 && F > 0 ? this.wheelspin * 14 : 0); this.wr[0] = this.wr[1] = wf; this.wr[2] = this.wr[3] = wrr; for (let i = 0; i < 4; i++) this.spin[i] = (this.spin[i] + this.wr[i] * dt) % (Math.PI * 2);
  }
  /** Yol yüzeyi: yükseklik, eğim, bariyer teması */
  ground4(dt, net, full) {
    const p = this.p, o = p.obb, c = Math.cos(this.h), s = Math.sin(this.h), S = this.surf; if (!full) { this.y += this.vy * dt; return; }
    const cg = (p.b - p.a) / 2, mid = net.surface(this.x, this.z, this.y, S); if (mid.k >= 0 || mid.disc) { const t = mid.tx !== undefined ? mid.tx * c + mid.tz * s : 0, r = mid.tx !== undefined ? -mid.tx * s + mid.tz * c : 0, sl = mid.slope || 0; const f1 = net.surface(this.x + c * p.wb / 2, this.z + s * p.wb / 2, this.y, this._a ||= {}), y1 = f1.k >= 0 ? f1.y : mid.y, b1 = net.surface(this.x - c * p.wb / 2, this.z - s * p.wb / 2, this.y, this._b ||= {}), y2 = b1.k >= 0 ? b1.y : mid.y; const gp = clamp((y1 - y2) / p.wb, -.2, .2); this.gp = lerp(this.gp, Math.abs(gp - sl * t) < .06 ? sl * t : gp, .12); this.gr = lerp(this.gr, sl * r, .12); const yt = (y1 + y2 + mid.y) / 3; const k = 260, cc = 30; const a = (yt - this.y) * k - this.vy * cc + (sl * (this.vx * (mid.tx || 0) + this.vz * (mid.tz || 0))) * cc; this.vy += clamp(a, -60, 80) * dt * 2; this.y += this.vy * dt; if (Math.abs(this.y - yt) > 1.2) { this.y = yt; this.vy = 0; } this.ground = yt; }
    // gövde yalpa/dalış (görsel yay-sönüm)
    const pt = clamp(-this.ax * .0062 * (p.c.cls === 'SUV / 4x4' || p.c.cls === 'Ticari' || p.id === 'dogan' ? 1.6 : 1), -.07, .07), rt = clamp(this.ay * .0055 * (p.c.cls === 'SUV / 4x4' || p.c.cls === 'Ticari' || p.id === 'dogan' ? 1.7 : 1), -.09, .09), dd = dt * 2; this.pv += ((pt - this.pitch) * 90 - this.pv * 11) * dd; this.pitch += this.pv * dd; this.rv += ((rt - this.roll) * 90 - this.rv * 11) * dd; this.roll += this.rv * dd;
    // köşeler
    this.wallT = Math.max(0, this.wallT - dt * 2); const Q = this._q ||= {}; const cx = this.x + c * (o.off - cg), cz = this.z + s * (o.off - cg);
    // refüj burnu: ön orta nokta iki yolun arasına girdiyse bir taraf seç ve arabayı o yola doğru kaydır
    this.nose = Math.max(0, (this.nose || 0) - dt); { const px = cx + c * o.hl, pz = cz + s * o.hl; net.surface(px, pz, this.y, Q); if (!Q.inside && Q.ex !== undefined && Q.nx !== undefined && (Q.k >= 0 || Q.disc) && Q.ex > .02) { if (!this.nose) { this.nnx = Q.nx; this.nnz = Q.nz; } this.nose = .6; const ok = Q.nx * this.nnx + Q.nz * this.nnz > 0; this.contact(px, pz, ok ? Q.nx : this.nnx, ok ? Q.nz : this.nnz, Math.min(ok ? Q.ex : .25, .35), 0, 0, 0, .1, .12, 0, 'wall'); this.wallT = 1; } }
    for (let i = 0; i < 4; i++) { const lx = (i < 2 ? 1 : -1) * o.hl * .97, ly = (i & 1 ? 1 : -1) * o.hw, px = cx + c * lx - s * ly, pz = cz + s * lx + c * ly; net.surface(px, pz, this.y, Q); if (Q.inside || Q.ex === undefined || (Q.k < 0 && !Q.disc)) continue; const bad = this.nose && Q.nx * this.nnx + Q.nz * this.nnz < 0; this.contact(px, pz, bad ? this.nnx : Q.nx, bad ? this.nnz : Q.nz, bad ? .25 : Math.min(Q.ex, 3), 0, 0, 0, .12, .22, 0, 'wall'); this.wallT = 1; }
    // bariyere dayanıp kaldıysa gaz verildikçe burnu yol yönüne çevir (geri vites aramadan kurtul)
    if (this.wallT > .5 && this.speed < 9 && this.thr > .15 && S.tx !== undefined && this.gear > 0) { const dt0 = S.tx * c + S.tz * s, cr = S.tx * s - S.tz * c, dir = Math.abs(dt0) < .12 ? Math.sign(this.steer || 1) * (Math.sign(-cr) || 1) : Math.sign(dt0), er = Math.atan2(-cr * dir, dt0 * dir); if (Math.abs(er) > .06) { const q = clamp(er, -1.4 * dt, 1.4 * dt); this.h += q; this.w *= .9; } }
  }
  /** Tek nokta temas: n = bana doğru normal, dep = girinti; karşı cisim hızı (ox,oz), 1/kütle im2 */
  contact(px, pz, nx, nz, dep, ox, oz, im2, e, mu, share, type, oid) {
    const p = this.p, rx = px - this.x, rz = pz - this.z, im = 1 / p.m, iI = 1 / p.Iz * (type === 'wall' ? .45 : .7); this.x += nx * dep * (1 - share); this.z += nz * dep * (1 - share); const vx = this.vx - this.w * rz - ox, vz = this.vz + this.w * rx - oz, vn = vx * nx + vz * nz; if (vn >= 0) return 0;
    const rn = rx * nz - rz * nx, j = -(1 + e) * vn / (im + im2 + rn * rn * iI); const tx = -nz, tz = nx, vt = vx * tx + vz * tz, jt = clamp(-vt * p.m * .6, -mu * j, mu * j); const ix = nx * j + tx * jt, iz = nz * j + tz * jt; this.vx += ix * im; this.vz += iz * im; this.w = clamp(this.w + (rx * iz - rz * ix) * iI, -3.5, 3.5); this.hits.push({ type, j, dv: -vn, x: px, z: pz, nx, nz, id: oid, ix: -ix, iz: -iz, vt: Math.abs(vt) }); return j;
  }
  /** Başka araçla OBB-OBB çarpışması (SAT). o.obb {hl,hw,off,mass}; o.x,z dingil ortası */
  collide(o) {
    if (Math.abs(o.y - this.y) > 2.6) return false; const a = this.p.obb, b = o.obb, dx0 = o.x - this.x, dz0 = o.z - this.z, R = a.hl + a.hw + b.hl + b.hw + 1.5; if (dx0 * dx0 + dz0 * dz0 > R * R) return false;
    const c1 = Math.cos(this.h), s1 = Math.sin(this.h), c2 = Math.cos(o.h), s2 = Math.sin(o.h), cg = (this.p.b - this.p.a) / 2, ax = this.x + c1 * (a.off - cg), az = this.z + s1 * (a.off - cg), bx = o.x + c2 * b.off, bz = o.z + s2 * b.off, dx = bx - ax, dz = bz - az;
    let best = 1e9, nx = 0, nz = 0; const ab = [[c1, s1], [-s1, c1], [c2, s2], [-s2, c2]]; for (const [ux, uz] of ab) { const ra = a.hl * Math.abs(c1 * ux + s1 * uz) + a.hw * Math.abs(-s1 * ux + c1 * uz), rb = b.hl * Math.abs(c2 * ux + s2 * uz) + b.hw * Math.abs(-s2 * ux + c2 * uz), d = dx * ux + dz * uz, ov = ra + rb - Math.abs(d); if (ov <= 0) return false; if (ov < best) { best = ov; const q = d > 0 ? -1 : 1; nx = ux * q; nz = uz * q; } }
    // temas noktası: iki kutunun birbirine giren köşelerinin ortalaması
    let sx = 0, sz = 0, n = 0; const corners = (X, Z, c, s, hl, hw, X2, Z2, cc, ss, hl2, hw2) => { for (let i = 0; i < 4; i++) { const lx = (i < 2 ? 1 : -1) * hl, ly = (i & 1 ? 1 : -1) * hw, px = X + c * lx - s * ly, pz = Z + s * lx + c * ly, qx = px - X2, qz = pz - Z2; if (Math.abs(qx * cc + qz * ss) < hl2 + .05 && Math.abs(-qx * ss + qz * cc) < hw2 + .05) { sx += px; sz += pz; n++; } } }; corners(ax, az, c1, s1, a.hl, a.hw, bx, bz, c2, s2, b.hl, b.hw); corners(bx, bz, c2, s2, b.hl, b.hw, ax, az, c1, s1, a.hl, a.hw); if (!n) { sx = (ax + bx) / 2; sz = (az + bz) / 2; n = 1; } const px = sx / n, pz = sz / n;
    const ow = o.w || 0, vx = o.vx - ow * (pz - o.z), vz = o.vz + ow * (px - o.x); this.contact(px, pz, nx, nz, best + .005, vx, vz, 1 / b.mass, .18, .25, 0, o.kind === 1 ? 'player' : 'traffic', o.id); return true;
  }
}
