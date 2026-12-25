import test from 'node:test'; import assert from 'node:assert/strict'; import { CARS } from '../shared/cars.js'; import { CarSim, carParams } from '../shared/physics.js';
const D = { thr: 0, brk: 0, steer: 0, hand: false };
for (const c of CARS) test(`${c.id}: 0-100, azami hız, fren, viraj`, () => {
  const s = new CarSim(c.id), dt = 1 / 60; let t = 0, t100 = 0; while (t < 25 && !t100) { s.step(dt, { ...D, thr: 1 }); t += dt; if (s.kmh >= 100) t100 = t; } assert.ok(Math.abs(t100 - c.a100) / c.a100 < .15, `0-100 ${t100.toFixed(1)} beklenen ${c.a100}`);
  s.vx = c.top / 3.6 * .93; s.vz = 0; s.h = 0; s.w = 0; s.gear = c.gears.length; for (let i = 0; i < 60 * 90; i++) { s.step(1 / 60, { ...D, thr: 1 }); } const top = s.kmh; assert.ok(Math.abs(top - c.top) / c.top < .06, `azami ${top.toFixed(0)} beklenen ${c.top}`);
  const b = new CarSim(c.id); b.vx = 100 / 3.6; b.gear = 3 > c.gears.length ? 1 : 3; while (b.kmh > 1 && b.x < 200) b.step(dt, { ...D, brk: 1 }); assert.ok(b.x > 28 && b.x < 62, `fren ${b.x.toFixed(1)}m`);
  const k = new CarSim(c.id); k.vx = 25; k.gear = Math.min(3, c.gears.length); let g = 0; for (let i = 0; i < 240; i++) { k.step(dt, { ...D, thr: .35, steer: 1 }); if (i > 90) g = Math.max(g, k.speed * Math.abs(k.w) / 9.81); } const beta = Math.abs(k.lat) / Math.max(1, k.speed); assert.ok(g > .6 && g < 1.6, `yanal ${g.toFixed(2)}g`); assert.ok(beta < .45, `savrulma ${beta.toFixed(2)}`);
  console.log(c.id.padEnd(8), '0-100', t100.toFixed(1), '/', c.a100, ' top', top.toFixed(0), '/', c.top, ' fren', b.x.toFixed(1) + 'm', ' yanal', g.toFixed(2) + 'g', 'beta', beta.toFixed(2), 'k', carParams(c.id).k.toFixed(2));
});
