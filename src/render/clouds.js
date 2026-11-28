import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';

// ----------------------------------------------------------------------------
// Raymarched volumetric clouds.
// A tileable 3D Perlin-Worley noise volume is generated once at load. Every
// frame the cloud slab (1.1–2.6 km) is raymarched at a third of screen
// resolution: Beer-Lambert extinction, a short shadow march toward the key
// light (moon or sun), dual-lobe Henyey-Greenstein phase for silver linings,
// a powder term for dark billow cores, city light-pollution and firework
// light from below, and lightning lighting the cloud from inside. The sky
// shader composites the result.
// ----------------------------------------------------------------------------

function buildNoiseVolume(N = 64) {
  const rand = mulberry32(4242);
  const data = new Uint8Array(N * N * N * 4);
  // tileable value noise lattice
  const lattice = (freq) => {
    const g = new Float32Array(freq * freq * freq);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    return (x, y, z) => {
      const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
      const xf = x - xi, yf = y - yi, zf = z - zi;
      const s = (t) => t * t * (3 - 2 * t);
      const u = s(xf), v = s(yf), w = s(zf);
      const at = (a, b, c) => g[((a % freq + freq) % freq) + ((b % freq + freq) % freq) * freq + ((c % freq + freq) % freq) * freq * freq];
      const l = (a, b, t) => a + (b - a) * t;
      return l(l(l(at(xi, yi, zi), at(xi + 1, yi, zi), u), l(at(xi, yi + 1, zi), at(xi + 1, yi + 1, zi), u), v),
        l(l(at(xi, yi, zi + 1), at(xi + 1, yi, zi + 1), u), l(at(xi, yi + 1, zi + 1), at(xi + 1, yi + 1, zi + 1), u), v), w);
    };
  };
  // tileable worley: feature points per cell
  const worley = (cells) => {
    const pts = new Float32Array(cells * cells * cells * 3);
    for (let i = 0; i < pts.length; i++) pts[i] = rand();
    return (x, y, z) => {
      const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
      let best = 9;
      for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const ix = cx + dx, iy = cy + dy, iz = cz + dz;
        const w = (((ix % cells) + cells) % cells) + (((iy % cells) + cells) % cells) * cells + (((iz % cells) + cells) % cells) * cells * cells;
        const px = ix + pts[w * 3], py = iy + pts[w * 3 + 1], pz = iz + pts[w * 3 + 2];
        const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
        if (d < best) best = d;
      }
      return Math.sqrt(best);
    };
  };
  const v4 = lattice(4), v8 = lattice(8), v16 = lattice(16);
  const w4 = worley(4), w8 = worley(8), w16 = worley(16);
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const fx = x / N, fy = y / N, fz = z / N;
        const perlin = v4(fx * 4, fy * 4, fz * 4) * 0.55 + v8(fx * 8, fy * 8, fz * 8) * 0.3 + v16(fx * 16, fy * 16, fz * 16) * 0.15;
        const wor = 1 - Math.min(1, w4(fx * 4, fy * 4, fz * 4) * 0.95);
        const wfbm = (1 - Math.min(1, w8(fx * 8, fy * 8, fz * 8))) * 0.6 + (1 - Math.min(1, w16(fx * 16, fy * 16, fz * 16))) * 0.4;
        // Perlin-Worley: remap perlin into the worley range for puffy billows
        const pw = Math.max(0, Math.min(1, (perlin - (wor - 1)) / (1 - (wor - 1)) * 0.6 + wor * 0.4));
        const o = (x + y * N + z * N * N) * 4;
        data[o] = Math.round(pw * 255);
        data[o + 1] = Math.round(wfbm * 255);
        data[o + 2] = Math.round(perlin * 255);
        data[o + 3] = 255;
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const FRAG = /* glsl */`
precision highp float;
precision highp sampler3D;
uniform sampler3D tNoise;
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform float uTime, uCover, uFlash, uDensity, uFrame, uStorm, uDirK, uAmbK, uLineK, uMSK, uShadowK;
uniform vec3 uShadeTint;
uniform vec2 uJitter;
uniform vec3 uLightDir, uLightCol, uAmbTop, uAmbBottom, uFw, uFwDir, uFlashDir;
varying vec2 vUv;

const float BASE = 1100.0;
const float TOP = 2600.0;

float remap(float v, float a, float b, float c, float d) { return c + (v - a) / (b - a) * (d - c); }

float density(vec3 p, bool cheap) {
  float h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
  float profile = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.45, h);
  vec3 wind = vec3(uTime * 14.0, 0.0, uTime * 5.0);
  vec4 n = texture(tNoise, (p + wind) / 5200.0);
  float base = n.r;
  float cov = clamp(uCover * 1.15, 0.0, 0.95);
  // storms are not a lid: towering cells and dark masses with breaks between
  // them, organised on a scale of tens of kilometres
  if (uStorm > 0.0) {
    float cell = texture(tNoise, (p + wind * 0.5) / 26000.0).g;
    cov = mix(cov, clamp(0.25 + 1.1 * smoothstep(0.32, 0.72, cell), 0.0, 0.97), uStorm);
    profile = mix(profile, smoothstep(0.0, 0.06, h) * smoothstep(1.0, 0.25 + 0.6 * cell, h), uStorm);
  }
  float d = remap(base * profile, 1.0 - cov, 1.0, 0.0, 1.0);
  if (d <= 0.0) return 0.0;
  if (!cheap) {
    // two erosion octaves carve billows and wispy edges (finer toward the top)
    float detail = texture(tNoise, (p + wind * 1.6) / 1300.0).g * 0.5 + texture(tNoise, (p + wind * 2.4 + vec3(0.0, uTime * 6.0, 0.0)) / 340.0).b * 0.32
                 + texture(tNoise, (p + wind * 3.0) / 120.0).g * 0.18;   // fine wisps at the edges
    d = remap(d, detail * mix(0.5, 0.65, h) * (1.0 - h * 0.25), 1.0, 0.0, 1.0);
  }
  return max(d, 0.0) * uDensity;
}

float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * 3.14159 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }

void main() {
  vec2 ndc = vUv * 2.0 - 1.0 + uJitter;
  vec4 vp = uProjInv * vec4(ndc, 1.0, 1.0);
  vec3 dir = normalize(mat3(uCamWorld) * (vp.xyz / vp.w));
  if (dir.y <= 0.004 || uCover < 0.02) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float t0 = (BASE - uCamPos.y) / dir.y;
  float t1 = (TOP - uCamPos.y) / dir.y;
  t1 = min(t1, t0 + 9000.0);
  const int STEPS = 44;
  float dt = (t1 - t0) / float(STEPS);
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy + mod(uFrame, 64.0) * 5.588238, vec2(0.06711056, 0.00583715))));
  float t = t0 + dt * ign;
  float T = 1.0;
  vec3 acc = vec3(0.0);
  float cosT = dot(dir, uLightDir);
  float phase = mix(hg(cosT, 0.65), hg(cosT, -0.2), 0.35) * 4.0;
  // softer lobe for light scattered many times inside the cloud (glowing cores)
  float phaseMS = mix(hg(cosT, 0.3), hg(cosT, -0.1), 0.4) * 4.0;
  // a tight forward lobe: the silver lining round clouds near the sun
  float lining = hg(cosT, 0.88) * 1.4;
  float fwA = pow(max(dot(dir, normalize(uFwDir)), 0.0), 3.0);
  float flA = pow(max(dot(dir, normalize(uFlashDir)), 0.0), 6.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 p = uCamPos + dir * t;
    float d = density(p, false);
    if (d > 0.002) {
      // shadow march toward the key light
      float sd = 0.0;
      for (int k = 1; k <= 5; k++) sd += density(p + uLightDir * float(k * k) * 45.0, true);
      float sigma = 0.0072;
      float Tl = exp(-sd * 180.0 * sigma * 1.2 * uShadowK);
      float Tms = exp(-sd * 180.0 * sigma * 0.3);
      float powder = 1.0 - exp(-d * 2.6);
      float h = clamp((p.y - BASE) / (TOP - BASE), 0.0, 1.0);
      vec3 amb = mix(uAmbBottom + uFw * fwA * 0.9, uAmbTop, smoothstep(0.0, 0.8, h));
      amb *= mix(1.0, 0.35 + 0.9 * smoothstep(0.0, 0.9, h), uStorm);   // inky storm bases, pale tops
      vec3 S = uLightCol * (uDirK * Tl * phase * mix(0.6, 1.0, powder) + uMSK * Tms * phaseMS * 0.32 + uLineK * Tl * lining * (1.0 - powder) * 0.6) + amb * uShadeTint * uAmbK * (0.42 + 0.5 * (1.0 - h * 0.4));
      S += vec3(0.75, 0.8, 1.0) * uFlash * flA * 9.0 * (0.4 + Tl);
      float ext = d * sigma * dt;
      float Ts = exp(-ext);
      acc += T * S * (1.0 - Ts);
      T *= Ts;
      if (T < 0.02) break;
    }
    t += dt;
  }
  // aerial perspective: distant cloud fades into the horizon haze
  // ...and clouds seen edge-on near the horizon thin out into the haze
  // instead of stacking into a dark band
  float fade = exp(-max(t0 - 2000.0, 0.0) / 11000.0) * smoothstep(0.012, 0.09, dir.y);
  T = mix(1.0, T, fade);
  acc *= fade;
  gl_FragColor = vec4(acc, T);
}`;

// Temporal resolve: the raymarch runs at reduced resolution with a different
// sub-pixel offset and dither every frame; this pass accumulates it at full
// render resolution. History is reprojected through the camera rotation
// (clouds are kilometres away, so translation is negligible) and clamped to
// the current frame's local range so moving clouds never ghost.
const RESOLVE = /* glsl */`
precision highp float;
uniform sampler2D tCur, tHist;
uniform mat4 uProjInv, uCamWorld, uPrevVP;
uniform vec2 uCurRes, uJit;
uniform float uBlend, uValid;
varying vec2 vUv;
void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 vp = uProjInv * vec4(ndc, 1.0, 1.0);
  vec3 dir = normalize(mat3(uCamWorld) * (vp.xyz / vp.w));
  vec2 ts = 1.0 / uCurRes;
  // the raymarch was offset by the jitter: read it back where it was taken
  vec2 cuv = vUv - uJit;
  vec4 cur = texture2D(tCur, cuv);
  vec4 a = texture2D(tCur, cuv + vec2(ts.x, 0.0)), b = texture2D(tCur, cuv - vec2(ts.x, 0.0));
  vec4 c = texture2D(tCur, cuv + vec2(0.0, ts.y)), d = texture2D(tCur, cuv - vec2(0.0, ts.y));
  vec4 mn = min(cur, min(min(a, b), min(c, d)));
  vec4 mx = max(cur, max(max(a, b), max(c, d)));
  vec4 pc = uPrevVP * vec4(dir * 1000.0, 1.0);
  vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
  bool ok = uValid > 0.5 && pc.w > 0.0 && all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0)));
  vec4 res = cur;
  if (ok) {
    vec4 hist = clamp(texture2D(tHist, puv), mn, mx);
    res = mix(hist, cur, uBlend);
  }
  gl_FragColor = res;
}`;

// One reduced-resolution layer accumulated at full resolution (see RESOLVE).
export class TemporalResolve {
  constructor(blend = 0.14) {
    const mk = () => new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
    this.hist = [mk(), mk()];
    this.cur = 0;
    this.valid = false;
    this.frame = 0;
    this.u = {
      tCur: { value: null }, tHist: { value: null },
      uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() },
      uCurRes: { value: new THREE.Vector2(16, 16) }, uJit: { value: new THREE.Vector2() }, uBlend: { value: blend }, uValid: { value: 0 },
    };
    this.scene = new THREE.Scene();
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: RESOLVE, depthTest: false, depthWrite: false }));
    q.frustumCulled = false;
    this.scene.add(q);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.prevVP = new THREE.Matrix4();
    this._rot = new THREE.Matrix4();
    this.jitter = new THREE.Vector2();
  }
  get texture() { return this.hist[this.cur].texture; }
  setSize(lowW, lowH, w, h) {
    for (const t of this.hist) t.setSize(Math.max(8, w), Math.max(8, h));
    this.u.uCurRes.value.set(lowW, lowH);
    this.valid = false;
  }
  // next frame's sub-pixel offset (NDC) for a layer of the given size
  nextJitter(lowW, lowH) {
    const J = [[0.25, 0.25], [-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25]][this.frame % 4];
    this.frame = (this.frame + 1) % 4096;
    return this.jitter.set(J[0] * 2 / lowW, J[1] * 2 / lowH);
  }
  resolve(r, camera, curTex) {
    const U = this.u;
    U.tCur.value = curTex;
    U.tHist.value = this.hist[this.cur].texture;
    U.uProjInv.value.copy(camera.projectionMatrixInverse);
    U.uCamWorld.value.copy(camera.matrixWorld);
    U.uPrevVP.value.copy(this.prevVP);
    U.uValid.value = this.valid ? 1 : 0;
    U.uJit.value.copy(this.jitter).multiplyScalar(0.5);
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.hist[1 - this.cur]);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prev);
    this.cur = 1 - this.cur;
    this.valid = true;
    this._rot.extractRotation(camera.matrixWorldInverse);
    this.prevVP.multiplyMatrices(camera.projectionMatrix, this._rot);
  }
}

export class VolumetricClouds {
  constructor(renderer) {
    this.renderer = renderer;
    this.noise = buildNoiseVolume(64);
    this.target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
    this.uniforms = {
      tNoise: { value: this.noise },
      uProjInv: { value: new THREE.Matrix4() },
      uCamWorld: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uCover: { value: 0.5 },
      uDensity: { value: 1 }, uStorm: { value: 0 },
      uDirK: { value: 1 }, uAmbK: { value: 1 }, uLineK: { value: 1 }, uMSK: { value: 1 }, uShadowK: { value: 1 }, uShadeTint: { value: new THREE.Color(1, 1, 1) },
      uFlash: { value: 0 },
      uLightDir: { value: new THREE.Vector3(0.5, 0.4, -0.3).normalize() },
      uLightCol: { value: new THREE.Color() },
      uAmbTop: { value: new THREE.Color() },
      uAmbBottom: { value: new THREE.Color() },
      uFw: { value: new THREE.Color() },
      uFwDir: { value: new THREE.Vector3(1, 0.3, 0) },
      uFlashDir: { value: new THREE.Vector3(0, 1, 0) },
    };
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false });
    this.scene = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.scale = 1 / 3;
    this.enabled = true;
    this.uniforms.uFrame = { value: 0 };
    this.uniforms.uJitter = { value: new THREE.Vector2() };
    this.temporal = new TemporalResolve(0.14);
  }

  // the composited (full resolution, accumulated) cloud layer
  get texture() { return this.temporal.texture; }

  setSize(w, h) {
    this.target.setSize(Math.max(8, Math.floor(w * this.scale)), Math.max(8, Math.floor(h * this.scale)));
    this.temporal.setSize(this.target.width, this.target.height, w, h);
  }

  render(camera) {
    const u = this.uniforms;
    // sub-pixel jitter and a rotating dither phase, accumulated by the resolve
    u.uJitter.value.copy(this.temporal.nextJitter(this.target.width, this.target.height));
    u.uFrame.value = (u.uFrame.value + 1) % 4096;
    u.uProjInv.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.render(this.scene, this.cam);
    r.setRenderTarget(prev);
    this.temporal.resolve(r, camera, this.target.texture);
  }
}
