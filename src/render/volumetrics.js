import * as THREE from 'three';
import { worldUniforms } from './materials.js';

// ----------------------------------------------------------------------------
// Volumetric light cones: the visible shafts of light that rain and mist make
// out of street lamps and headlights. Instanced open cones, shaded with a
// view-dependent "thickness" term (bright through the core, soft at the rim),
// exponential falloff along the beam, drifting mist noise and a soft fade
// where the cone meets the ground or swallows the camera.
// ----------------------------------------------------------------------------

const MAX = 160;

export class VolumeLights {
  constructor() {
    const cone = new THREE.CylinderGeometry(0.02, 1, 1, 28, 6, true);
    cone.translate(0, -0.5, 0); // apex at origin, opens toward -Y
    const g = new THREE.InstancedBufferGeometry();
    g.index = cone.index;
    g.setAttribute('position', cone.getAttribute('position'));
    g.setAttribute('normal', cone.getAttribute('normal'));
    g.setAttribute('uv', cone.getAttribute('uv'));
    this.a0 = new Float32Array(MAX * 4); // apex xyz, length
    this.a1 = new Float32Array(MAX * 4); // dir xyz, radius
    this.a2 = new Float32Array(MAX * 4); // colour rgb, intensity
    this.attrs = [this.a0, this.a1, this.a2].map((arr, k) => {
      const at = new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(`v${k}`, at);
      return at;
    });
    g.instanceCount = 0;
    this.geometry = g;
    this.uniforms = { uTime: worldUniforms.uTime, uMist: { value: 1 } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec4 v0; attribute vec4 v1; attribute vec4 v2;
        varying vec3 vW; varying vec3 vN; varying float vAlong; varying vec3 vCol; varying vec3 vApex; varying vec3 vAxis; varying float vLen; varying float vRad;
        void main() {
          vec3 ax = normalize(v1.xyz);
          vec3 up = abs(ax.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
          vec3 bx = normalize(cross(up, ax));
          vec3 bz = cross(ax, bx);
          // local: y runs 0 (apex) .. -1 (base); x/z radial
          float along = -position.y;
          vec3 w = v0.xyz + ax * along * v0.w + (bx * position.x + bz * position.z) * v1.w;
          vW = w;
          vN = normalize(bx * normal.x + bz * normal.z);
          vAlong = along;
          vCol = v2.rgb * v2.a;
          vApex = v0.xyz; vAxis = ax; vLen = v0.w; vRad = v1.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform float uMist;
        varying vec3 vW; varying vec3 vN; varying float vAlong; varying vec3 vCol; varying vec3 vApex; varying vec3 vAxis; varying float vLen; varying float vRad;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h(i), h(i+vec3(1,0,0)), f.x), mix(h(i+vec3(0,1,0)), h(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h(i+vec3(0,0,1)), h(i+vec3(1,0,1)), f.x), mix(h(i+vec3(0,1,1)), h(i+vec3(1,1,1)), f.x), f.y), f.z); }
        void main() {
          vec3 V = normalize(cameraPosition - vW);
          float facing = abs(dot(normalize(vN), V));
          // soft beam: the silhouette dissolves (no hard pyramid edges) and the
          // scattered light is strongest just under the lamp, fading toward the ground
          float core = pow(facing, 2.6);
          float fall = (exp(-vAlong * 4.2) * 0.85 + exp(-vAlong * 1.4) * 0.15) * smoothstep(0.0, 0.06, vAlong);
          float ground = smoothstep(0.0, 0.6, vW.y);
          float mist = 0.55 + 0.45 * n3(vW * 0.45 + vec3(uTime * 0.4, -uTime * 1.6, uTime * 0.2));
          // camera inside the beam: fade out (the volume only reads from outside)
          vec3 rel = cameraPosition - vApex;
          float a = dot(rel, vAxis);
          float r = length(rel - vAxis * a);
          float inside = (a > 0.0 && a < vLen) ? smoothstep(vRad * a / vLen * 1.4, vRad * a / vLen * 0.6, r) : 0.0;
          float dist = length(cameraPosition - vW);
          float near = smoothstep(3.0, 16.0, dist);
          float k = core * fall * ground * mist * (1.0 - inside) * near * uMist;
          gl_FragColor = vec4(vCol * k * 0.42, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.name = 'volumeLights';
    this.count = 0;
    this.scratch = [];
  }

  begin() { this.count = 0; }

  add(x, y, z, dx, dy, dz, len, radius, r, g, b, intensity) {
    if (this.count >= MAX) return;
    const i = this.count++;
    const l = Math.hypot(dx, dy, dz) || 1;
    this.a0.set([x, y, z, len], i * 4);
    this.a1.set([dx / l, dy / l, dz / l, radius], i * 4);
    this.a2.set([r, g, b, intensity], i * 4);
  }

  commit() {
    this.geometry.instanceCount = this.count;
    for (const at of this.attrs) {
      at.clearUpdateRanges();
      at.addUpdateRange(0, Math.max(4, this.count * 4));
      at.needsUpdate = true;
    }
  }

  // nearest street lamps around the camera get visible light shafts
  addLamps(lamps, cam, budget = 70) {
    const s = this.scratch;
    s.length = 0;
    for (const l of lamps) {
      if (!l.intensity || l.y < 3) continue;
      const dx = l.x - cam.x, dz = l.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 170 * 170) s.push({ l, d2 });
    }
    s.sort((a, b) => a.d2 - b.d2);
    for (let i = 0; i < Math.min(budget, s.length); i++) {
      const l = s[i].l;
      const fade = 1 - Math.min(1, Math.sqrt(s[i].d2) / 170);
      const big = l.y > 7;
      this.add(l.x, l.y - 0.1, l.z, 0, -1, 0, l.y, big ? 4.6 : 2.6, l.color[0], l.color[1], l.color[2], (big ? 1.0 : 0.6) * fade);
    }
  }
}
