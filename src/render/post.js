import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Light shafts from the sun (or moon) on screen: the bright sky round the
// disk is radially smeared toward it at quarter resolution, so towers, the
// pier and cloud edges cut dark lanes through glowing beams of air.
const SHAFT_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
class SunShaftPass extends Pass {
  constructor() {
    super();
    this.needsSwap = true;
    const mk = () => new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
    this.a = mk(); this.b = mk();
    this.sun = new THREE.Vector2(0.5, 0.5);
    this.strength = 0; this.threshold = 1.5; this.color = new THREE.Color(1, 0.8, 0.6); this.aspect = 1.6;
    this.maskMat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uSun: { value: this.sun }, uThr: { value: 1 }, uAspect: { value: 1.6 }, uTexel: { value: new THREE.Vector2(1e-3, 1e-3) } },
      vertexShader: SHAFT_VS,
      // the mask is a 4x4 box average of the full-res frame (4 bilinear
      // taps): single bright pixels (stars, sparks, lamps) fall under the
      // threshold instead of becoming quarter-res squares
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uSun, uTexel; uniform float uThr, uAspect; varying vec2 vUv;
        void main(){
          vec3 c = (texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
                  + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb) * 0.25;
          float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
          vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
          float fall = exp(-dot(d, d) * 5.0);
          gl_FragColor = vec4(c * (max(L - uThr, 0.0) / max(L, 1e-4)) * fall, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.blurMat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uSun: { value: this.sun }, uLen: { value: 1 } },
      vertexShader: SHAFT_VS,
      fragmentShader: `uniform sampler2D tSrc; uniform vec2 uSun; uniform float uLen; varying vec2 vUv;
        float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        void main(){
          vec2 dlt = (uSun - vUv) * uLen / 20.0;
          vec2 uv = vUv + dlt * ign(gl_FragCoord.xy);
          vec3 acc = vec3(0.0); float w = 1.0, ws = 0.0;
          for (int i = 0; i < 20; i++) { acc += texture2D(tSrc, uv).rgb * w; ws += w; w *= 0.94; uv += dlt; }
          gl_FragColor = vec4(acc / ws, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tShaft: { value: null }, uCol: { value: this.color }, uK: { value: 0 } },
      vertexShader: SHAFT_VS,
      fragmentShader: `uniform sampler2D tDiffuse, tShaft; uniform vec3 uCol; uniform float uK; varying vec2 vUv;
        void main(){ gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb + texture2D(tShaft, vUv).rgb * uCol * uK, 1.0); }`,
      depthTest: false, depthWrite: false,
    });
    this.copyMat = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null } }, vertexShader: SHAFT_VS, fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }', depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.maskMat);
  }
  setSize(w, h) { this.a.setSize(Math.max(8, w >> 2), Math.max(8, h >> 2)); this.b.setSize(Math.max(8, w >> 2), Math.max(8, h >> 2)); this.aspect = w / Math.max(1, h); }
  render(renderer, writeBuffer, readBuffer) {
    const out = this.renderToScreen ? null : writeBuffer;
    if (this.strength < 0.002) {
      this.copyMat.uniforms.tDiffuse.value = readBuffer.texture;
      this.quad.material = this.copyMat; renderer.setRenderTarget(out); this.quad.render(renderer); return;
    }
    const q = this.quad;
    this.maskMat.uniforms.tSrc.value = readBuffer.texture; this.maskMat.uniforms.uThr.value = this.threshold; this.maskMat.uniforms.uAspect.value = this.aspect;
    this.maskMat.uniforms.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    q.material = this.maskMat; renderer.setRenderTarget(this.a); q.render(renderer);
    q.material = this.blurMat;
    this.blurMat.uniforms.tSrc.value = this.a.texture; this.blurMat.uniforms.uLen.value = 0.55; renderer.setRenderTarget(this.b); q.render(renderer);
    this.blurMat.uniforms.tSrc.value = this.b.texture; this.blurMat.uniforms.uLen.value = 0.2; renderer.setRenderTarget(this.a); q.render(renderer);
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture; this.compMat.uniforms.tShaft.value = this.a.texture; this.compMat.uniforms.uK.value = this.strength;
    q.material = this.compMat; renderer.setRenderTarget(out); q.render(renderer);
  }
}

// Linear-HDR colour grade applied before ACES: split toning (cool shadows,
// sodium-warm highlights), gentle saturation control, radial chromatic
// aberration, anamorphic-style halation and a soft vignette.
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uShadow: { value: new THREE.Vector3(0.86, 0.96, 1.12) },
    uHigh: { value: new THREE.Vector3(1.07, 1.0, 0.9) },
    uSaturation: { value: 1.2 },
    uContrast: { value: 1.24 },
    uVignette: { value: 0.2 },
    uCA: { value: 0.0 },
    uGrain: { value: 0.0 },
    uFade: { value: 0 },
    uStreak: { value: 0.0 },
    uAspect: { value: 1.6 },
    uKnee: { value: 100 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uSaturation, uContrast, uVignette, uCA, uGrain, uFade, uStreak, uAspect, uKnee;
    uniform vec3 uShadow, uHigh;
    varying vec2 vUv;
    float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * uCA * r2 * 4.0;
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (uCA > 0.0) { c.r = texture2D(tDiffuse, vUv - off).r; c.b = texture2D(tDiffuse, vUv + off).b; }
      // anamorphic streaks: bright sources smear horizontally, cool-tinted
      if (uStreak > 0.0) {
        vec3 st = vec3(0.0);
        for (int i = 1; i <= 12; i++) {
          float o = float(i) * float(i) * 0.0012;
          float w = exp(-float(i) * 0.32);
          st += (max(texture2D(tDiffuse, vUv + vec2(o, 0.0)).rgb - 2.5, 0.0) + max(texture2D(tDiffuse, vUv - vec2(o, 0.0)).rgb - 2.5, 0.0)) * w;
        }
        c += st * vec3(0.35, 0.55, 1.0) * uStreak * 0.06;
      }
      // hue-preserving highlight shoulder: a blazing sunset sky keeps its
      // orange and rose instead of bleaching to white in the tone mapper
      { float m = max(c.r, max(c.g, c.b));
        if (m > uKnee) { float e = m - uKnee; c *= (uKnee + e / (1.0 + e / (uKnee * 1.6))) / m; } }
      float L = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float k = L / (L + 0.35);
      c *= mix(uShadow, uHigh, k);
      c = mix(vec3(L), c, uSaturation);
      c = max(c, 0.0);
      c = pow(c / 0.18 + 1e-6, vec3(uContrast)) * 0.18;
      float vig = smoothstep(0.25, 0.95, length(d * vec2(1.05, 1.25)) * 1.25);
      c *= 1.0 - uVignette * vig;
      float g = hash(vUv * 1931.0 + fract(uTime * 13.7) * 91.0) - 0.5;
      c *= 1.0 + g * uGrain;
      c *= 1.0 - uFade;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, this.target);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);
    // Ground-truth ambient occlusion: contact shading where walls meet the
    // street, under cars, in window reveals. Light sources, particles and
    // unlit emissive surfaces are excluded from its depth/normal pre-pass.
    this.gtao = new GTAOPass(scene, camera, size.x, size.y, undefined, { radius: 1.6, distanceExponent: 1.4, thickness: 1.2, scale: 1.25, samples: 12, distanceFallOff: 1.0 });
    this.gtao.blendIntensity = 0.9;
    // AO and bloom are low-frequency: compute them at half resolution
    const gtaoSize = this.gtao.setSize.bind(this.gtao);
    this.gtao.setSize = (w, h) => gtaoSize(Math.max(64, Math.floor(w / 2)), Math.max(64, Math.floor(h / 2)));
    this.gtao._overrideVisibility = function () {
      const cache = this._visibilityCache;
      this.scene.traverse((o) => {
        if (!o.visible) return;
        const m = o.material;
        if (o.isPoints || o.isLine || (m && (m.transparent || m.isMeshBasicMaterial || m.isShaderMaterial)) || o.userData.noAO || o.layers.mask === 4) {
          o.visible = false;
          cache.push(o);
        }
      });
    };
    this.composer.addPass(this.gtao);
    // Clamp HDR fireflies and scrub non-finite samples (MSAA resolves of
    // extreme highlights) so the bloom pyramid can never be poisoned.
    this.sanitize = new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          bvec3 bad = bvec3(isnan(c.r) || isinf(c.r), isnan(c.g) || isinf(c.g), isnan(c.b) || isinf(c.b));
          if (any(bad)) c = vec3(0.0);
          c = clamp(c, vec3(0.0), vec3(48.0));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.composer.addPass(this.sanitize);
    // a soft, wide glow around lights (with AgX's gentle highlight roll-off
    // lamps and neon halo instead of clipping)
    this.shafts = new SunShaftPass();
    this.composer.addPass(this.shafts);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.44, 0.62, 1.7);
    const bloomSize = this.bloom.setSize.bind(this.bloom);
    this.bloom.setSize = (w, h) => bloomSize(Math.max(64, Math.floor(w / 2)), Math.max(64, Math.floor(h / 2)));
    // upsample the bloom mips with a cubic B-spline (4 bilinear taps) rather
    // than bilinear: an isolated bright point (a star, a firework spark, a
    // drone) otherwise leaves a square tent from each low-res mip
    // three's blur uses sigma = kernel radius, which leaves the window's
    // weights almost flat (a box filter: mip 0 turned every bright point into
    // a rectangle). Taper each kernel so its tail reaches ~3% at the edge.
    for (const m of this.bloom.separableBlurMaterials) {
      const R = m.defines.KERNEL_RADIUS, sig = Math.max(0.8, R / 2.6);
      m.uniforms.gaussianCoefficients.value = Array.from({ length: R }, (_, i) => Math.exp(-0.5 * i * i / (sig * sig)));
    }
    {
      const cm = this.bloom.compositeMaterial;
      cm.fragmentShader = cm.fragmentShader
        .replace('float lerpBloomFactor', `vec4 bsTex(sampler2D t, vec2 uv) {
					vec2 ts = vec2(textureSize(t, 0));
					vec2 st = uv * ts - 0.5; vec2 i = floor(st); vec2 f = st - i;
					vec2 f2 = f * f, f3 = f2 * f;
					vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
					vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;
					vec2 g0 = w0 + w1, g1 = w2 + w3;
					vec2 h0 = (i - 0.5 + w1 / g0) / ts, h1 = (i + 1.5 + w3 / g1) / ts;
					return g0.y * (g0.x * texture2D(t, vec2(h0.x, h0.y)) + g1.x * texture2D(t, vec2(h1.x, h0.y)))
					     + g1.y * (g0.x * texture2D(t, vec2(h0.x, h1.y)) + g1.x * texture2D(t, vec2(h1.x, h1.y)));
				}
				float lerpBloomFactor`)
        .replace(/texture2D\(blurTexture(\d), vUv\)/g, (m, n) => (n === '1' ? m : `bsTex(blurTexture${n}, vUv)`));
      cm.needsUpdate = true;
    }
    this.composer.addPass(this.bloom);
    // raindrops on the lens: refract the image, slide, streak with speed
    this.lens = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAmount: { value: 0 }, uWind: { value: 0 }, uAspect: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uAmount, uWind, uAspect; varying vec2 vUv;
        float N(float t){ return fract(sin(t * 12345.564) * 7658.76); }
        vec3 N13(float p){ vec3 p3 = fract(vec3(p) * vec3(.1031, .11369, .13787)); p3 += dot(p3, p3.yzx + 19.19); return fract(vec3((p3.x + p3.y) * p3.z, (p3.x + p3.z) * p3.y, (p3.y + p3.z) * p3.x)); }
        vec2 drops(vec2 uv, float t, float scale) {
          vec2 a = vec2(6.0, 1.0);
          vec2 g = uv * scale * a;
          g.y += t * 0.75;
          vec2 id = floor(g);
          vec2 st = fract(g) - vec2(0.5, 0.0);
          vec3 n = N13(id.x * 35.2 + id.y * 2376.1);
          float x = n.x - 0.5;
          float y = uv.y * 20.0;
          x += sin(y + sin(y)) * (0.5 - abs(x)) * (n.z - 0.5) * 0.4;
          x *= 0.7;
          float ti = fract(t + n.z);
          y = (smoothstep(0.0, 0.85, ti) * smoothstep(1.0, 0.85, ti) - 0.5) * 0.9 + 0.5;
          vec2 p = vec2(x, y);
          float d = length((st - p) * a.yx);
          float main = smoothstep(0.4, 0.0, d);
          float r = sqrt(smoothstep(1.0, y, st.y));
          float cd = abs(st.x - x);
          float trail = smoothstep(0.23 * r, 0.15 * r * r, cd);
          float trailFront = smoothstep(-0.02, 0.02, st.y - y);
          trail *= trailFront * r * r;
          y = uv.y;
          float trail2 = smoothstep(0.2 * r, 0.0, cd);
          float droplets = max(0.0, (sin(y * (1.0 - y) * 120.0) - st.y)) * trail2 * trailFront * n.z;
          y = fract(y * 10.0) + (st.y - 0.5);
          float dd = length(st - vec2(x, y));
          droplets = smoothstep(0.3, 0.0, dd);
          float m = main + droplets * r * trailFront;
          return vec2(m, trail);
        }
        float staticDrops(vec2 uv, float t) {
          uv *= 40.0;
          vec2 id = floor(uv);
          uv = fract(uv) - 0.5;
          vec3 n = N13(id.x * 107.45 + id.y * 3543.654);
          vec2 p = (n.xy - 0.5) * 0.7;
          float d = length(uv - p);
          float fade = smoothstep(0.0, 0.025, fract(t + n.z)) * smoothstep(1.0, 0.025, fract(t + n.z));
          return smoothstep(0.3, 0.0, d) * fract(n.z * 10.0) * fade;
        }
        vec2 layers(vec2 uv, float t, float l0, float l1, float l2) {
          float s = staticDrops(uv, t) * l0;
          vec2 m1 = drops(uv, t, 1.0) * l1;
          vec2 m2 = drops(uv * 1.85, t, 1.0) * l2;
          float c = s + m1.x + m2.x;
          c = smoothstep(0.3, 1.0, c);
          return vec2(c, max(m1.y * l0, m2.y * l1));
        }
        void main(){
          vec4 base = texture2D(tDiffuse, vUv);
          if (uAmount < 0.01) { gl_FragColor = base; return; }
          vec2 uv = vec2((vUv.x - 0.5) * uAspect, vUv.y);
          uv.x += uv.y * uWind * 0.6;
          float t = uTime * 0.2;
          float r = uAmount;
          vec2 c = layers(uv, t, smoothstep(-0.5, 1.0, r) * 2.0, smoothstep(0.25, 0.75, r), smoothstep(0.0, 0.5, r));
          vec2 e = vec2(0.001, 0.0);
          float cx = layers(uv + e, t, smoothstep(-0.5, 1.0, r) * 2.0, smoothstep(0.25, 0.75, r), smoothstep(0.0, 0.5, r)).x;
          float cy = layers(uv + e.yx, t, smoothstep(-0.5, 1.0, r) * 2.0, smoothstep(0.25, 0.75, r), smoothstep(0.0, 0.5, r)).x;
          vec2 n = vec2(cx - c.x, cy - c.x);
          vec2 suv = vUv + n * 0.5;
          // drops are out of focus: soft multi-tap sample inside them
          vec3 refr = texture2D(tDiffuse, suv).rgb * 0.4 + texture2D(tDiffuse, suv + vec2(0.003, 0.002)).rgb * 0.2 + texture2D(tDiffuse, suv - vec2(0.002, 0.003)).rgb * 0.2 + texture2D(tDiffuse, suv + vec2(-0.003, 0.003)).rgb * 0.2;
          float m = clamp(c.x * 4.0 + c.y, 0.0, 1.0);
          vec3 col = mix(base.rgb, refr * 1.02, m * 0.85);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.composer.addPass(this.lens);
    // Depth of field (photo mode, viewpoints, finale): golden-angle bokeh
    // gather driven by the depth the GTAO pre-pass already renders.
    this.dof = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uNear: { value: 0.25 }, uFar: { value: 12000 }, uFocus: { value: 10 }, uAperture: { value: 0.9 }, uRes: { value: new THREE.Vector2(1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `#include <packing>
        uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform float uNear, uFar, uFocus, uAperture; uniform vec2 uRes; varying vec2 vUv;
        float viewDepth(vec2 uv){ float d = texture2D(tDepth, uv).x; return -perspectiveDepthToViewZ(d, uNear, uFar); }
        float coc(float z){ return clamp(abs(1.0 / uFocus - 1.0 / z) * uFocus * uAperture, 0.0, 1.0); }
        void main(){
          float z = viewDepth(vUv);
          float c = coc(z) * 14.0;
          vec3 acc = texture2D(tDiffuse, vUv).rgb; float wsum = 1.0;
          if (c > 0.6) {
            for (int i = 1; i < 32; i++) {
              float r = sqrt(float(i) / 32.0) * c;
              float a = float(i) * 2.39996;
              vec2 o = vec2(cos(a), sin(a)) * r / uRes;
              float zs = viewDepth(vUv + o);
              float cs = coc(zs) * 14.0;
              float w = smoothstep(r - 1.0, r + 1.0, max(cs, zs > z ? c : cs));
              acc += texture2D(tDiffuse, vUv + o).rgb * w; wsum += w;
            }
          }
          gl_FragColor = vec4(acc / wsum, 1.0);
        }`,
    });
    this.dof.enabled = false;
    this.composer.addPass(this.dof);
    this.focusDistance = 0;
    this.camera = camera;
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    // sub-LSB dither after tone mapping kills banding in the dark sky gradients
    this.dither = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
        float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){ vec4 c = texture2D(tDiffuse, vUv); float n = h(gl_FragCoord.xy + fract(uTime) * 61.0) + h(gl_FragCoord.yx * 1.3 + 7.0) - 1.0; gl_FragColor = vec4(c.rgb + n / 255.0, 1.0); }`,
    });
    this.composer.addPass(this.dither);
    this.fxaa = new ShaderPass(FXAAShader);
    this.composer.addPass(this.fxaa);
    // SMAA: edge-aware AA that keeps texture detail crisp (FXAA softens it)
    this.smaa = new SMAAPass(size.x, size.y);
    this.smaa.enabled = false;
    this.composer.addPass(this.smaa);
    // Output stage. The scene and every effect above run at the quality
    // tier's internal resolution; the canvas itself is native. This pass
    // reconstructs the native image with a 5-tap Catmull-Rom (sharp bicubic,
    // no bilinear smear), then applies contrast-adaptive sharpening (CAS):
    // flat areas get crisper, already-sharp edges are left alone so nothing
    // halos. Dither is added here, at output resolution, to stop banding.
    this.upscale = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uSrc: { value: new THREE.Vector2(1, 1) }, uSharp: { value: 0.4 }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uSrc; uniform float uSharp; uniform float uTime; varying vec2 vUv;
        float h(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          // 5-tap Catmull-Rom (corner taps dropped, weights renormalised);
          // the four outer taps double as the CAS neighbourhood
          vec2 sp = vUv * uSrc;
          vec2 t1 = floor(sp - 0.5) + 0.5;
          vec2 f = sp - t1;
          vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
          vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
          vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
          vec2 w3 = f * f * (-0.5 + 0.5 * f);
          vec2 w12 = w1 + w2;
          vec2 tc = (t1 + w2 / w12) / uSrc;
          vec2 t0 = (t1 - 1.0) / uSrc, t3 = (t1 + 2.0) / uSrc;
          vec3 c = texture2D(tDiffuse, tc).rgb;
          vec3 n = texture2D(tDiffuse, vec2(tc.x, t0.y)).rgb;
          vec3 s = texture2D(tDiffuse, vec2(tc.x, t3.y)).rgb;
          vec3 w = texture2D(tDiffuse, vec2(t0.x, tc.y)).rgb;
          vec3 e = texture2D(tDiffuse, vec2(t3.x, tc.y)).rgb;
          float cw = w12.x * w12.y;
          vec3 bic = c * cw + n * (w12.x * w0.y) + s * (w12.x * w3.y) + w * (w0.x * w12.y) + e * (w3.x * w12.y);
          bic = max(bic / (cw + w12.x * (w0.y + w3.y) + w12.y * (w0.x + w3.x)), vec3(0.0));
          // CAS: sharpening amount falls off where local contrast is high
          vec3 mn = min(c, min(min(n, s), min(e, w)));
          vec3 mx = max(c, max(max(n, s), max(e, w)));
          vec3 amp = sqrt(clamp(min(mn, 2.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0));
          vec3 wt = -amp / mix(8.0, 5.0, uSharp);
          vec3 col = clamp((bic + (n + s + e + w) * wt) / (1.0 + 4.0 * wt), 0.0, 1.0);
          col = col * 0.985 + vec3(0.016, 0.012, 0.02);   // film black, faintly warm-violet
          float d = h(gl_FragCoord.xy + fract(uTime) * 61.0) + h(gl_FragCoord.yx * 1.3 + 7.0) - 1.0;
          gl_FragColor = vec4(col + d / 255.0, 1.0);
        }`,
    });
    this.composer.addPass(this.upscale);
    this.dither.enabled = false; // folded into the output stage
    this.internalPR = renderer.getPixelRatio();

    // cross-dissolve between shots
    this.prevTex = new THREE.FramebufferTexture(size.x, size.y);
    this.dissolve = 0;
    this.dissolveDur = 1;
    this.overlayMat = new THREE.MeshBasicMaterial({ map: this.prevTex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.overlayScene = new THREE.Scene();
    this.overlayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.overlayScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.overlayMat));
    this.pendingCapture = false;
  }

  setQuality(q) {
    this.gtao.enabled = !!q.ao;
    this.target.samples = q.msaa;
    this.composer.renderTarget1.samples = q.msaa;
    this.composer.renderTarget2.samples = q.msaa;
    this.bloom.enabled = q.bloom;
    this.setAA(q.aa);
  }

  // 'smaa' | 'fxaa' | 'msaa' | 'msaa+smaa' | 'off'
  setAA(aa) {
    const samples = aa.startsWith('msaa') ? 4 : 0;
    for (const rt of [this.target, this.composer.renderTarget1, this.composer.renderTarget2]) {
      if (rt.samples !== samples) { rt.samples = samples; rt.dispose(); }
    }
    this.fxaa.enabled = aa === 'fxaa';
    this.smaa.enabled = aa.includes('smaa');
    this.aa = aa;
  }

  setSize(w, h) {
    // every effect runs at the internal resolution; only the output stage
    // writes the native canvas
    // whole-pixel render targets: a fractional width (e.g. 1075.2) is truncated
    // differently by each pass and the chain resamples half a pixel off
    const pr = this.internalPR ?? this.renderer.getPixelRatio();
    const W = Math.max(1, Math.round(w * pr)), H = Math.max(1, Math.round(h * pr));
    this.lens.uniforms.uAspect.value = w / h;
    if (this.dof) this.dof.uniforms.uRes.value.set(W, H);
    // the composer gets exact pixel sizes (ratio 1), so every target and
    // pass in the chain agrees on the same integer resolution
    this.composer.setPixelRatio(1);
    this.composer.setSize(W, H);
    this.grade.uniforms.uAspect.value = w / h;
    this.upscale.uniforms.uSrc.value.set(W, H);
    // upscaling needs more sharpening than a 1:1 output
    const ratio = this.renderer.getPixelRatio() / pr;
    this.upscale.uniforms.uSharp.value = ratio > 1.05 ? 0.45 : 0.2;
    this.fxaa.material.uniforms.resolution.value.set(1 / W, 1 / H);
    this.smaa.setSize(W, H);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.prevTex.dispose();
    this.prevTex = new THREE.FramebufferTexture(size.x, size.y);
    this.overlayMat.map = this.prevTex;
    this.dissolve = 0;
  }

  // Capture the frame rendered this tick; the next tick (new shot) dissolves from it.
  requestCapture(duration = 1.0) {
    this.pendingCapture = true;
    this.dissolveDur = duration;
  }

  render(dt, time) {
    this.grade.uniforms.uTime.value = time;
    this.dither.uniforms.uTime.value = time;
    this.upscale.uniforms.uTime.value = time;
    const wantDof = this.allowDof !== false && this.focusDistance > 0 && this.gtao.enabled && this.gtao.depthTexture;
    this.dof.enabled = !!wantDof;
    if (wantDof) {
      const u = this.dof.uniforms;
      u.tDepth.value = this.gtao.depthTexture;
      u.uNear.value = this.camera.near; u.uFar.value = this.camera.far;
      u.uFocus.value = THREE.MathUtils.lerp(u.uFocus.value, this.focusDistance, 0.15);
    }
    this.lens.uniforms.uTime.value = time;
    this.lens.enabled = this.lens.uniforms.uAmount.value > 0.01;
    this.composer.render(dt);
    if (this.dissolve > 0) {
      this.overlayMat.opacity = smooth(this.dissolve);
      const auto = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.overlayScene, this.overlayCam);
      this.renderer.autoClear = auto;
      this.dissolve = Math.max(0, this.dissolve - dt / this.dissolveDur);
    }
    if (this.pendingCapture) {
      this.renderer.setRenderTarget(null);
      this.renderer.copyFramebufferToTexture(this.prevTex, new THREE.Vector2(0, 0));
      this.pendingCapture = false;
      this.dissolve = 1;
    }
  }
}

function smooth(x) { return x * x * (3 - 2 * x); }
