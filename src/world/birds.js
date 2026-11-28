import * as THREE from 'three';

// Birds: life in the sky. Gulls wheeling over the bay, pigeons circling the
// blocks, geese in a V far overhead and, around golden hour, a starling
// murmuration folding over the water. Every bird is animated on the GPU from
// a closed flight path, so the whole sky of them costs one draw call.

const KINDS = {
  //          span  flapHz glide colour               jitter
  gull:     { span: 1.3, hz: 2.6, glide: 0.65, col: [0.78, 0.79, 0.8], jit: 6 },
  pigeon:   { span: 0.65, hz: 5.5, glide: 0.25, col: [0.34, 0.35, 0.38], jit: 4 },
  starling: { span: 0.48, hz: 9.0, glide: 0.1, col: [0.05, 0.05, 0.06], jit: 0 },
  goose:    { span: 1.6, hz: 3.0, glide: 0.0, col: [0.22, 0.2, 0.18], jit: 0.6 },
};

// flight paths: anchor (x, y, z), radii, angular speed, vertical swing
const FLOCKS = [
  { kind: 'gull', n: 9, c: [620, 26, 120], r: [130, 90], w: 0.09, dy: 8 },
  { kind: 'gull', n: 7, c: [520, 18, -320], r: [90, 140], w: -0.11, dy: 6 },
  { kind: 'gull', n: 8, c: [760, 34, 420], r: [160, 110], w: 0.075, dy: 10 },
  { kind: 'gull', n: 5, c: [430, 22, 60], r: [60, 220], w: -0.1, dy: 5 },
  { kind: 'pigeon', n: 22, c: [-120, 58, 40], r: [110, 90], w: 0.16, dy: 9 },
  { kind: 'pigeon', n: 18, c: [180, 52, -260], r: [80, 120], w: -0.18, dy: 7 },
  { kind: 'pigeon', n: 16, c: [-420, 48, 330], r: [100, 80], w: 0.2, dy: 6 },
  { kind: 'goose', n: 13, c: [150, 190, 0], r: [1400, 900], w: 0.018, dy: 0, vee: true },
  { kind: 'goose', n: 9, c: [400, 230, 200], r: [1100, 1500], w: -0.015, dy: 0, vee: true },
  { kind: 'starling', n: 1400, c: [780, 90, -60], r: [170, 120], w: 0.05, dy: 22, murmur: true },
];

const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export class Birds {
  constructor(app) {
    this.app = app;
    this.uniforms = { uBirdTime: { value: 0 }, uBirdAmount: { value: 1 }, uMurmur: { value: 1 } };
    this.mesh = this.build();
    this.mesh.name = 'birds';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  build() {
    // a bird in local space: x = span (wing tips at +-1), z = forward, y = up
    const P = [], W = [];
    const tri = (a, b, c) => { for (const v of [a, b, c]) { P.push(v[0], v[1], v[2]); W.push(v[0]); } };
    for (const s of [-1, 1]) {
      tri([0, 0, 0.16], [0.42 * s, 0.02, 0.1], [0, 0, -0.14]);          // inner wing
      tri([0.42 * s, 0.02, 0.1], [1.0 * s, -0.02, -0.12], [0.36 * s, 0.01, -0.1]); // outer wing, swept
      tri([0.42 * s, 0.02, 0.1], [0.36 * s, 0.01, -0.1], [0, 0, -0.14]);
    }
    tri([0, 0.02, 0.4], [0.07, 0, -0.18], [-0.07, 0, -0.18]);            // body
    tri([0, 0, -0.16], [0.13, 0, -0.44], [-0.13, 0, -0.44]);              // tail
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute(W, 1));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(P.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));

    const path = [], path2 = [], off = [], kind = [], col = [];
    let id = 0;
    for (const f of FLOCKS) {
      const K = KINDS[f.kind];
      const ph = hash(id + 7.3) * 6.283;
      for (let i = 0; i < f.n; i++, id++) {
        const h1 = hash(id), h2 = hash(id + 0.37), h3 = hash(id + 0.71), h4 = hash(id + 0.93);
        let ox, oy, oz;
        if (f.vee) {
          // V formation: leader in front, two trailing arms
          const arm = i === 0 ? 0 : (i % 2 ? 1 : -1), k = Math.ceil(i / 2);
          ox = arm * k * 2.6; oz = -k * 2.2; oy = (h1 - 0.5) * 0.6;
        } else if (f.murmur) {
          // a thick ellipsoid cloud the shader folds and stretches over time
          const u = h1 * 6.283, v = Math.acos(2 * h2 - 1), r = Math.pow(h3, 0.75);
          ox = Math.sin(v) * Math.cos(u) * r * 34; oy = Math.cos(v) * r * 10; oz = Math.sin(v) * Math.sin(u) * r * 22;
        } else {
          ox = (h1 - 0.5) * 2 * K.jit * 2.2; oy = (h2 - 0.5) * K.jit; oz = (h3 - 0.5) * 2 * K.jit * 2.5;
        }
        path.push(f.c[0], f.c[1], f.c[2], f.r[0]);
        path2.push(f.w, ph, f.r[1], f.dy);
        off.push(ox, oy, oz, h4);
        kind.push(K.span * (0.85 + 0.3 * h2), K.hz * (0.85 + 0.3 * h3), K.glide, f.murmur ? 1 : 0);
        const tint = 0.9 + 0.2 * h1;
        col.push(K.col[0] * tint, K.col[1] * tint, K.col[2] * tint, (id * 0.6180339) % 1);
      }
    }
    this.count = id;
    g.instanceCount = id;
    g.setAttribute('aPath', new THREE.InstancedBufferAttribute(new Float32Array(path), 4));
    g.setAttribute('aPath2', new THREE.InstancedBufferAttribute(new Float32Array(path2), 4));
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(new Float32Array(off), 4));
    g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(kind), 4));
    g.setAttribute('aBirdCol', new THREE.InstancedBufferAttribute(new Float32Array(col), 4));

    const m = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
uniform float uBirdTime, uBirdAmount, uMurmur;
attribute float aWing;
attribute vec4 aPath, aPath2, aOff, aKind, aBirdCol;
varying vec3 vBirdCol;
vec3 birdPath(float t) {
  float a = aPath2.y + aPath2.x * t;
  return aPath.xyz + vec3(cos(a) * aPath.w, sin(a * 2.0 + aPath2.y) * aPath2.w, sin(a) * aPath2.z);
}`)
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(0.0, 1.0, 0.0);
#ifdef USE_TANGENT
vec3 objectTangent = vec3(1.0, 0.0, 0.0);
#endif`)
        .replace('#include <begin_vertex>', `
float t = uBirdTime;
float seed = aOff.w;
bool murm = aKind.w > 0.5;
// flock centre and its heading along the closed path
vec3 c0 = birdPath(t), c1 = birdPath(t + 0.5);
vec3 fw = normalize(c1 - c0 + vec3(1e-4, 0.0, 0.0));
vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
vec3 up = cross(rt, fw);
vec3 o = aOff.xyz;
if (murm) {
  // the murmuration breathes: the cloud folds, stretches and rolls over
  float s1 = sin(t * 0.23 + o.x * 0.05), s2 = sin(t * 0.17 + o.z * 0.07 + 1.3);
  float ang = t * 0.12 + length(o.xz) * 0.03 * s1;
  o.xz = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * o.xz;
  o *= vec3(1.0 + 0.6 * s1, 1.0 + 1.1 * s2 * s2, 1.0 + 0.5 * s2);
  o.y += sin(o.x * 0.12 + t * 0.6) * 6.0 + cos(o.z * 0.1 - t * 0.45) * 5.0;
} else {
  o += vec3(sin(t * 0.7 + seed * 40.0), sin(t * 0.9 + seed * 17.0) * 0.6, cos(t * 0.5 + seed * 23.0)) * (0.4 + 0.25 * aKind.x);
}
vec3 centre = c0 + rt * o.x + up * o.y + fw * o.z;
// a little individual drift in heading, and bank into the turn
float yawJ = sin(t * 0.8 + seed * 31.0) * 0.18;
vec3 bf = normalize(fw * cos(yawJ) + rt * sin(yawJ));
vec3 br = normalize(cross(bf, vec3(0.0, 1.0, 0.0)));
float roll = 0.35 * sign(aPath2.x) + 0.15 * sin(t * 0.6 + seed * 9.0);
vec3 bu = cross(br, bf);
vec3 brr = br * cos(roll) + bu * sin(roll);
bu = cross(brr, bf);
// wingbeat, with spells of gliding for the big birds
float glide = aKind.z > 0.0 ? smoothstep(-0.2, 0.4, sin(t * 0.35 + seed * 19.0)) * aKind.z : 0.0;
float beat = sin(t * aKind.y * 6.2832 + seed * 50.0) * (1.0 - glide) + 0.12 * glide;
vec3 lp = position;
float span = abs(aWing);
lp.y += span * span * beat * 0.55 + span * 0.08;
lp.x *= 1.0 - 0.12 * span * max(beat, 0.0);
float show = step(aBirdCol.w, uBirdAmount) * (murm ? step(aBirdCol.w, uMurmur) : 1.0);
// never thinner than a pixel or two, so distant flocks still read
lp *= max(aKind.x, min(distance(centre, cameraPosition) * 0.0017, aKind.x * 3.0)) * show;
vec3 transformed = centre + brr * lp.x + bu * lp.y + bf * lp.z;
vBirdCol = aBirdCol.rgb;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBirdCol;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vBirdCol;')
        // the wing normal is 'up' on both faces: seen from below, a flipped back
        // face pointed down and white gulls rendered as black specks
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    m.customProgramCacheKey = () => 'birds-v2';
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = false; mesh.receiveShadow = false;
    return mesh;
  }

  update(dt, time, atmo) {
    const amt = atmo?.birds ?? 0;
    this.uniforms.uBirdTime.value = time % 100000;
    // ease toward the target so birds thin out rather than pop
    const cur = this.uniforms.uBirdAmount.value;
    this.uniforms.uBirdAmount.value = cur + (amt - cur) * Math.min(1, dt * 0.8);
    // the murmuration gathers in the hour around sunset and sunrise
    const el = atmo?.sunDir?.[1] ?? 0;
    const murm = amt * Math.max(0, 1 - Math.abs(el - 0.06) / 0.22);
    const mc = this.uniforms.uMurmur.value;
    this.uniforms.uMurmur.value = mc + (murm - mc) * Math.min(1, dt * 0.8);
    this.mesh.visible = this.uniforms.uBirdAmount.value > 0.005;
  }

  snap(atmo) { this.uniforms.uBirdAmount.value = atmo?.birds ?? 0; this.update(1e3, this.uniforms.uBirdTime.value, atmo); }
}
