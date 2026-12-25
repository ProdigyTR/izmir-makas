// Yağmur çizgileri: kamera çevresinde sarmalanan bir kutu, GPU'da düşer; arabanın hızına göre eğilir
import * as THREE from 'three';
export class Rain {
  constructor(world, N = 1500) {
    const p = new Float32Array(N * 6), e = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const a = Math.random(), b = Math.random(), c = Math.random(); p.set([a, b, c, a, b, c], i * 6); e[i * 2 + 1] = 1; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('e', new THREE.BufferAttribute(e, 1));
    this.u = { uO: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3() }, uA: { value: 0 }, uC: { value: new THREE.Color(.8, .85, .92) } };
    this.m = new THREE.LineSegments(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.u, vertexShader: 'attribute float e;uniform vec3 uO,uV;varying float a;void main(){vec3 B=vec3(30.,15.,30.);vec3 p=mod(position*B+uO,B)-B*.5;float d=length(p);a=smoothstep(15.,6.,d)*smoothstep(.9,2.4,d)*(1.-e*.85);p-=uV*e*.020;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.);}', fragmentShader: 'uniform float uA;uniform vec3 uC;varying float a;void main(){gl_FragColor=vec4(uC,a*uA);}' }));
    this.m.frustumCulled = false; this.m.renderOrder = 6; this.m.visible = false; world.scene.add(this.m); this.p = null;
  }
  /** cam: dünya konumu (x,y,z), k: şiddet 0..1 */
  update(dt, cam, k, night) { this.m.visible = k > .02; if (!this.m.visible) { this.p = null; return; } const P = cam.position, W = this.p; let cx = 0, cy = 0, cz = 0; if (W && dt > 0) { cx = (P.x - W.x) / dt; cy = (P.y - W.y) / dt; cz = (P.z - W.z) / dt; if (Math.hypot(cx, cz) > 160) cx = cy = cz = 0; } this.p = { x: P.x, y: P.y, z: P.z }; const V = this.u.uV.value.set(1.6 - cx, -9.5 - cy, .7 - cz); const O = this.u.uO.value; O.addScaledVector(V, dt); O.x %= 30; O.y %= 15; O.z %= 30; this.m.position.copy(P); this.u.uA.value = k * (night > .5 ? .20 : .34); }
}
