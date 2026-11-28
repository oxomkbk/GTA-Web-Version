import * as THREE from 'three';
import { worldUniforms } from './materials.js';

// Camera-facing additive light halos. One draw call per layer; static layers are
// uploaded once, dynamic layers (vehicles, signals, aircraft) every frame.
export class GlowLayer {
  constructor(max, { dynamic = false, fogDensity = { value: 0.0025 }, name = 'glows' } = {}) {
    this.max = max;
    this.count = 0;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.blink = new Float32Array(max);
    const usage = dynamic ? THREE.DynamicDrawUsage : THREE.StaticDrawUsage;
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(usage);
    this.aCol = new THREE.InstancedBufferAttribute(this.col, 3).setUsage(usage);
    this.aSize = new THREE.InstancedBufferAttribute(this.size, 1).setUsage(usage);
    this.aBlink = new THREE.InstancedBufferAttribute(this.blink, 1).setUsage(usage);
    g.setAttribute('iPos', this.aPos);
    g.setAttribute('iCol', this.aCol);
    g.setAttribute('iSize', this.aSize);
    g.setAttribute('iBlink', this.aBlink);
    g.instanceCount = 0;
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: worldUniforms.uTime, uFog: fogDensity, uGain: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute vec3 iCol; attribute float iSize; attribute float iBlink;
        uniform float uTime; uniform float uFog; uniform float uGain;
        varying vec2 vUv; varying vec3 vCol;
        void main() {
          vec4 mv = viewMatrix * vec4(iPos, 1.0);
          float dist = -mv.z;
          float s = max(iSize, dist * 0.0032);
          float energy = mix(1.0, iSize / s, 0.55);
          float blink = 1.0;
          if (iBlink > 0.5) blink = step(0.55, fract(uTime / iBlink * 0.8 + iBlink * 3.1));
          if (iBlink < -0.5) blink = 0.65 + 0.35 * sin(uTime * 3.0 - iBlink);
          float fog = exp(-uFog * dist * 0.55);
          vCol = iCol * energy * blink * fog * uGain;
          mv.xy += position.xy * s;
          mv.z += min(s * 0.45, dist * 0.5);
          vUv = uv;
          gl_Position = projectionMatrix * mv;
          if (dist < 0.3 || dot(vCol, vCol) < 1e-6) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vCol;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float core = exp(-r * r * 18.0);
          float halo = exp(-r * r * 3.2) * 0.22;
          float a = (core + halo) * (1.0 - smoothstep(0.85, 1.0, r));
          gl_FragColor = vec4(vCol * a, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.name = name;
  }

  clear() { this.count = 0; }

  add(x, y, z, r, g, b, size, blink = 0) {
    if (this.count >= this.max) return -1;
    const i = this.count++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b;
    this.size[i] = size;
    this.blink[i] = blink;
    return i;
  }

  commit() {
    this.geometry.instanceCount = this.count;
    for (const a of [this.aPos, this.aCol, this.aSize, this.aBlink]) {
      a.needsUpdate = true;
      a.clearUpdateRanges?.();
      a.addUpdateRange?.(0, this.count * a.itemSize);
    }
  }
}
