import * as THREE from 'three';

// Branching cloud-to-ground lightning built by midpoint displacement, drawn as
// camera-facing glowing ribbons whose brightness follows the flash pulses.

export class Lightning {
  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: { uI: { value: 0 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec3 aOther; attribute float aSide; attribute float aW; attribute float aGlow;
        varying float vEdge; varying float vGlow;
        void main() {
          vec4 a = viewMatrix * vec4(position, 1.0);
          vec4 b = viewMatrix * vec4(aOther, 1.0);
          vec2 d = normalize(b.xy - a.xy + 1e-5);
          vec2 n = vec2(-d.y, d.x);
          float w = aW * max(1.0, -a.z * 0.0025);
          a.xy += n * aSide * w;
          vEdge = aSide;
          vGlow = aGlow;
          gl_Position = projectionMatrix * a;
        }`,
      fragmentShader: /* glsl */`
        uniform float uI; varying float vEdge; varying float vGlow;
        void main() {
          float core = exp(-vEdge * vEdge * 6.0);
          vec3 c = mix(vec3(0.55, 0.5, 1.0), vec3(1.0), core) * (core * 3.0 + 0.6) * vGlow;
          gl_FragColor = vec4(c * uI * 14.0, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.name = 'lightning';
    this.dir = new THREE.Vector3(0, 1, 0);
  }

  strike(camera, rand) {
    // prefer strikes in front of the camera so they are seen
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    let az = Math.atan2(fwd.x, fwd.z) + (rand() - 0.5) * 1.6;
    if (rand() < 0.25) az = rand() * Math.PI * 2;
    const dist = 1800 + rand() * 2600;
    const base = new THREE.Vector3(camera.position.x + Math.sin(az) * dist, 0, camera.position.z + Math.cos(az) * dist);
    const top = base.clone().add(new THREE.Vector3((rand() - 0.5) * 500, 1150, (rand() - 0.5) * 500));
    this.dir.copy(top).sub(camera.position).normalize();
    const segs = [];
    const bolt = (a, b, width, glow, depth, rough) => {
      let pts = [a, b];
      for (let it = 0; it < 7; it++) {
        const np = [];
        for (let i = 0; i < pts.length - 1; i++) {
          const p = pts[i], q = pts[i + 1];
          const m = p.clone().lerp(q, 0.5);
          const len = p.distanceTo(q);
          m.x += (rand() - 0.5) * len * rough;
          m.z += (rand() - 0.5) * len * rough;
          m.y += (rand() - 0.5) * len * rough * 0.3;
          np.push(p, m);
        }
        np.push(pts[pts.length - 1]);
        pts = np;
      }
      for (let i = 0; i < pts.length - 1; i++) {
        segs.push([pts[i], pts[i + 1], width * (1 - (i / pts.length) * 0.3), glow]);
        if (depth < 2 && rand() < 0.035) {
          const dirv = pts[i + 1].clone().sub(pts[i]).normalize();
          const end = pts[i].clone().add(dirv.multiplyScalar(150 + rand() * 350)).add(new THREE.Vector3((rand() - 0.5) * 300, -rand() * 200, (rand() - 0.5) * 300));
          end.y = Math.max(end.y, 40);
          bolt(pts[i], end, width * 0.45, glow * 0.5, depth + 1, 0.55);
        }
      }
    };
    bolt(top, base, 2.6, 1, 0, 0.42);
    const pos = [], oth = [], side = [], wid = [], glo = [], idx = [];
    for (const [a, b, w, g] of segs) {
      const k = pos.length / 3;
      for (const [p, o, s] of [[a, b, -1], [a, b, 1], [b, a, -1], [b, a, 1]]) {
        pos.push(p.x, p.y, p.z); oth.push(o.x, o.y, o.z); side.push(s); wid.push(w); glo.push(g);
      }
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aOther', new THREE.Float32BufferAttribute(oth, 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(wid, 1));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glo, 1));
    g.setIndex(idx);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    return dist;
  }

  update(flash) {
    this.material.uniforms.uI.value = flash;
    this.mesh.visible = flash > 0.02;
  }
}
