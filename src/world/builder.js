import * as THREE from 'three';

// Accumulates geometry with arbitrary per-vertex attributes so thousands of
// architectural pieces end up in a handful of draw calls.
export class Builder {
  constructor(attrs = {}) {
    this.attrs = attrs; // name -> itemSize
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.ex = {};
    for (const k of Object.keys(attrs)) this.ex[k] = [];
    this.idx = [];
    this.count = 0;
  }

  get empty() { return this.count === 0; }

  vert(x, y, z, nx, ny, nz, u, v, vals) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    for (const k in this.attrs) {
      const a = vals[k];
      const n = this.attrs[k];
      if (n === 1) this.ex[k].push(a ?? 0);
      else for (let i = 0; i < n; i++) this.ex[k].push(a ? a[i] : 0);
    }
    return this.count++;
  }

  // p0..p3 counter-clockwise seen from the front; uvs = [u0,v0,u1,v1,u2,v2,u3,v3]
  quad(p0, p1, p2, p3, n, uvs, vals) {
    const a = this.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], uvs[0], uvs[1], vals);
    const b = this.vert(p1[0], p1[1], p1[2], n[0], n[1], n[2], uvs[2], uvs[3], vals);
    const c = this.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], uvs[4], uvs[5], vals);
    const d = this.vert(p3[0], p3[1], p3[2], n[0], n[1], n[2], uvs[6], uvs[7], vals);
    this.idx.push(a, b, c, a, c, d);
  }

  quadAuto(p0, p1, p2, p3, vals, uvs) {
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2 = [p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const w = Math.hypot(...e1), h = Math.hypot(...e2);
    this.quad(p0, p1, p2, p3, n, uvs || [0, 0, w, 0, w, h, 0, h], vals);
  }

  tri(p0, p1, p2, vals, uvs = [0, 0, 1, 0, 0, 1]) {
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    const a = this.vert(p0[0], p0[1], p0[2], n[0], n[1], n[2], uvs[0], uvs[1], vals);
    const b = this.vert(p1[0], p1[1], p1[2], n[0], n[1], n[2], uvs[2], uvs[3], vals);
    const c = this.vert(p2[0], p2[1], p2[2], n[0], n[1], n[2], uvs[4], uvs[5], vals);
    this.idx.push(a, b, c);
  }

  // Axis-aligned (optionally Y-rotated) box. Faces can be skipped via opts.skip = {bottom, top,...}.
  box(cx, cy, cz, sx, sy, sz, vals, opts = {}) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const rot = opts.rotY || 0;
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (x, y, z) => [cx + x * c + z * s, cy + y, cz - x * s + z * c];
    const N = (x, y, z) => [x * c + z * s, y, -x * s + z * c];
    const skip = opts.skip || {};
    const v = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)];
    const uvW = (a, b) => [0, 0, a, 0, a, b, 0, b];
    if (!skip.pz) this.quad(v[4], v[5], v[6], v[7], N(0, 0, 1), uvW(sx, sy), vals);
    if (!skip.nz) this.quad(v[1], v[0], v[3], v[2], N(0, 0, -1), uvW(sx, sy), vals);
    if (!skip.px) this.quad(v[5], v[1], v[2], v[6], N(1, 0, 0), uvW(sz, sy), vals);
    if (!skip.nx) this.quad(v[0], v[4], v[7], v[3], N(-1, 0, 0), uvW(sz, sy), vals);
    if (!skip.top) this.quad(v[7], v[6], v[2], v[3], N(0, 1, 0), uvW(sx, sz), vals);
    if (!skip.bottom) this.quad(v[0], v[1], v[5], v[4], N(0, -1, 0), uvW(sx, sz), vals);
  }

  // Square-section beam between two points.
  beam(a, b, w, h, vals) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    const f = [dx / len, dy / len, dz / len];
    let up = Math.abs(f[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    let r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
    const rl = Math.hypot(...r); r = r.map((x) => x / rl);
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const hw = w / 2, hh = h / 2;
    const corner = (p, sr, su) => [p[0] + r[0] * sr * hw + u[0] * su * hh, p[1] + r[1] * sr * hw + u[1] * su * hh, p[2] + r[2] * sr * hw + u[2] * su * hh];
    const ring = (p) => [corner(p, -1, -1), corner(p, 1, -1), corner(p, 1, 1), corner(p, -1, 1)];
    const A = ring(a), B = ring(b);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quadAuto(A[i], A[j], B[j], B[i], vals, [0, 0, w, 0, w, len, 0, len]);
    }
  }

  cylinder(cx, cy, cz, r, h, seg, vals, opts = {}) {
    const r2 = opts.rTop ?? r;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * r, cy, cz + Math.sin(a0) * r];
      const p1 = [cx + Math.cos(a1) * r, cy, cz + Math.sin(a1) * r];
      const p2 = [cx + Math.cos(a1) * r2, cy + h, cz + Math.sin(a1) * r2];
      const p3 = [cx + Math.cos(a0) * r2, cy + h, cz + Math.sin(a0) * r2];
      const nm = [(Math.cos(a0) + Math.cos(a1)) / 2, (r - r2) / h, (Math.sin(a0) + Math.sin(a1)) / 2];
      const l = Math.hypot(...nm);
      const u0 = (i / seg) * Math.PI * 2 * r, u1 = ((i + 1) / seg) * Math.PI * 2 * r;
      this.quad(p1, p0, p3, p2, [nm[0] / l, nm[1] / l, nm[2] / l], [u1, 0, u0, 0, u0, h, u1, h], vals);
      if (opts.cap !== false && r2 > 0) this.tri([cx, cy + h, cz], p2, p3, vals);
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    for (const k in this.attrs) g.setAttribute(k, new THREE.Float32BufferAttribute(this.ex[k], this.attrs[k]));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

// Linear-space colour from an sRGB hex.
const _c = new THREE.Color();
export function lin(hex, scale = 1) {
  _c.set(hex);
  return [_c.r * scale, _c.g * scale, _c.b * scale];
}

export function polygonArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

// Ensure the orientation our wall builder expects (outward normals).
export function orient(poly) {
  return polygonArea(poly) > 0 ? poly.slice().reverse() : poly;
}

export function insetPolygon(poly, d) {
  // Valid for convex & mildly concave footprints: offset each edge, intersect neighbours.
  const n = poly.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = poly[(i - 1 + n) % n], b = poly[i], c = poly[(i + 1) % n];
    const e1 = norm2([b[0] - a[0], b[1] - a[1]]), e2 = norm2([c[0] - b[0], c[1] - b[1]]);
    // inward normal for our orientation: n = (dz, -dx)
    const n1 = [e1[1], -e1[0]], n2 = [e2[1], -e2[0]];
    const bis = norm2([n1[0] + n2[0], n1[1] + n2[1]]);
    const cos = bis[0] * n1[0] + bis[1] * n1[1];
    const k = d / Math.max(cos, 0.3);
    out.push([b[0] + bis[0] * k, b[1] + bis[1] * k]);
  }
  return out;
}

function norm2(v) { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; }

export function rectPoly(x0, z0, x1, z1) { return orient([[x0, z0], [x1, z0], [x1, z1], [x0, z1]]); }
export function chamferPoly(x0, z0, x1, z1, c) {
  return orient([[x0 + c, z0], [x1 - c, z0], [x1, z0 + c], [x1, z1 - c], [x1 - c, z1], [x0 + c, z1], [x0, z1 - c], [x0, z0 + c]]);
}
export function circlePoly(cx, cz, r, seg) {
  const p = [];
  for (let i = 0; i < seg; i++) { const a = (i / seg) * Math.PI * 2; p.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return orient(p);
}
export function transformPoly(poly, cx, cz, rot, scale = 1) {
  const c = Math.cos(rot), s = Math.sin(rot);
  return poly.map(([x, z]) => {
    const dx = (x - cx) * scale, dz = (z - cz) * scale;
    return [cx + dx * c - dz * s, cz + dx * s + dz * c];
  });
}
