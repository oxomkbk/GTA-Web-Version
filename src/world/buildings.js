import * as THREE from 'three';
import { CANAL } from './layout.js';
import { Builder, lin, orient, insetPolygon, rectPoly, chamferPoly, circlePoly, transformPoly } from './builder.js';
import { mulberry32 } from '../core/util.js';
import { LOT, HERO_TOWER } from './layout.js';

const BASE = 0.15; // sidewalk / lot level
const NO_ART = typeof location !== 'undefined' && new URLSearchParams(location.search).has('noart');
const STYLE = { GLASS: 0, CONCRETE: 1, BRICK: 2, STUCCO: 3, PANEL: 4 };

// Solana Bay colour language: a sunlit Pacific bay city. Warm limestone,
// sand and ivory dominate; downtown pairs champagne stone with bronze and
// smoked glass (a few steel-blue towers for contrast); the deco waterfront is
// muted pastel with only two neon accents (coral and aqua, complementary to
// the sunsets); awnings come from one curated set. Saturated colour is
// reserved for accents and landmarks, never the mass of a building.
const PAL = {
  deco: ['#efe6d6', '#e9d3c2', '#d8e4df', '#e6d2b5', '#f2ede3', '#cfdde3', '#ead9c9'],
  decoAccent: ['#d9725e', '#2a9d9a', '#c9a227', '#3a6ea5'],
  stucco: ['#e2d3b8', '#cfb894', '#ebe3d2', '#c4ae8f', '#d9bc9c', '#c99a78', '#eee6d3', '#d2c4ad'],
  brick: ['#8c4a36', '#9d5c42', '#7a4130', '#a97758', '#8a5a45', '#93543b'],
  concrete: ['#b8b0a2', '#a7a091', '#c7bfb0', '#aea595', '#cfc7b8'],
  glass: ['#4a4036', '#2f3a44', '#3d4f63', '#5a4a38', '#2b3138', '#463c33'],
  panel: ['#ece8df', '#e2ddd2', '#d3cbbd', '#8d8579', '#f1ede4'],
  awning: ['#1e5a5a', '#a0442c', '#1f3550', '#e9e1cf', '#2e4a32', '#7a2e2e'],
};

class Chunk {
  constructor() {
    this.facade = new Builder({ aFacA: 4, aFacB: 4, aTint: 3 });
    this.roof = new Builder({ color: 3 });
    this.trim = new Builder({ color: 3 });
    this.metal = new Builder({ color: 3 });
    this.neon = new Builder({ color: 3, aFlick: 1 });
    this.sign = new Builder({ color: 3 });
    this.ad = new Builder({ color: 3 });
    this.rail = new Builder({ color: 3 });
  }
}

export class CityBuilder {
  constructor(layout, signAtlas, adAtlas) {
    this.layout = layout;
    this.signs = signAtlas;
    this.ads = adAtlas;
    this.rand = mulberry32(51723);
    this.chunks = new Map();
    this.props = { tank: [], hvac: [], ac: [], antenna: [], dish: [] };
    this.beacons = [];      // {x,y,z,color,size,blink}
    this.crownLights = [];  // light sources for the city light rig (rooftops)
    this.screens = [];      // LED wall placements
    this.heroInfo = null;
    this.landmarks = layout.landmarks;
    this.stats = { buildings: 0 };
  }

  chunk(x, z) {
    const key = `${Math.floor(x / 300)},${Math.floor(z / 300)}`;
    if (!this.chunks.has(key)) this.chunks.set(key, new Chunk());
    return this.chunks.get(key);
  }

  // ---------------------------------------------------------------- primitives
  walls(c, poly, y0, y1, fac) {
    const tint = fac.tint;
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const dx = B[0] - A[0], dz = B[1] - A[1];
      const L = Math.hypot(dx, dz);
      if (L < 0.05) continue;
      const n = [-dz / L, 0, dx / L];
      const sp = L / Math.max(1, Math.round(L / fac.spacing));
      const vals = {
        aFacA: [fac.style, fac.floorH, sp, fac.seed + i * 0.37],
        aFacB: [fac.groundH, fac.roofH ?? (y1 - BASE), fac.lit, fac.winW],
        aTint: tint,
      };
      c.facade.quad([A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]], n,
        [0, y0 - BASE, L, y0 - BASE, L, y1 - BASE, 0, y1 - BASE], vals);
    }
  }

  cap(builder, poly, y, color, up = true) {
    const contour = poly.map((p) => new THREE.Vector2(p[0], p[1]));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [a, b, d] of tris) {
      const pa = [poly[a][0], y, poly[a][1]], pb = [poly[b][0], y, poly[b][1]], pd = [poly[d][0], y, poly[d][1]];
      const cross = (pb[0] - pa[0]) * (pd[2] - pa[2]) - (pb[2] - pa[2]) * (pd[0] - pa[0]);
      // y component of (pb-pa) x (pd-pa) = dz1*dx2 - dx1*dz2 ; we want +y when up
      const ny = -cross;
      if ((ny > 0) === up) builder.tri(pa, pb, pd, { color }, [pa[0], pa[2], pb[0], pb[2], pd[0], pd[2]]);
      else builder.tri(pa, pd, pb, { color }, [pa[0], pa[2], pd[0], pd[2], pb[0], pb[2]]);
    }
  }

  // Roof slab sunk behind a parapet, with coping and inner parapet faces.
  roofWithParapet(c, poly, yTop, color, parapet = 1.0, inset = 0.35) {
    const inner = insetPolygon(poly, inset);
    const yr = yTop - parapet;
    const cope = lin('#8e8a84');
    for (let i = 0; i < poly.length; i++) {
      const j = (i + 1) % poly.length;
      const o0 = poly[i], o1 = poly[j], i0 = inner[i], i1 = inner[j];
      c.trim.quadAuto([o0[0], yTop, o0[1]], [i0[0], yTop, i0[1]], [i1[0], yTop, i1[1]], [o1[0], yTop, o1[1]], { color: cope });
      c.roof.quadAuto([i1[0], yr, i1[1]], [i0[0], yr, i0[1]], [i0[0], yTop, i0[1]], [i1[0], yTop, i1[1]], { color });
    }
    this.cap(c.roof, inner, yr, color);
    return { inner, y: yr };
  }

  footprintBox(poly) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    return { x0, x1, z0, z1 };
  }

  collide(poly, h) {
    const b = this.footprintBox(poly);
    this.layout.addCollider(b.x0, b.z0, b.x1, b.z1, h);
  }

  rooftopClutter(poly, y, rand, density = 1, big = false) {
    const b = this.footprintBox(insetPolygon(poly, 2));
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    if (w < 4 || d < 4) return;
    const n = Math.floor((w * d) / 140 * density) + 1;
    for (let k = 0; k < n; k++) {
      const x = b.x0 + rand() * w, z = b.z0 + rand() * d;
      const r = rand();
      if (r < 0.65) this.props.hvac.push({ x, y, z, s: big ? 1.6 : 1, rot: rand() < 0.5 ? 0 : Math.PI / 2 });
      else if (r < 0.8) this.props.antenna.push({ x, y, z, s: 0.6 + rand() * (big ? 4 : 1.4) });
      else this.props.dish.push({ x, y, z, rot: rand() * Math.PI * 2 });
    }
  }

  // ---------------------------------------------------------------- street-level dressing
  // Signs, awnings and blade signs along every street-facing face with shops.
  shopfronts(c, poly, groundH, fac, rand, kind = 'shop') {
    const block = this._block;
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const dx = B[0] - A[0], dz = B[1] - A[1];
      const L = Math.hypot(dx, dz);
      const n = [-dz / L, dx / L];
      const t = [dx / L, dz / L];
      const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      // street facing if this face lies on the block's lot line
      const onLot = Math.abs(mid[0] - block.lx0) < 1.5 || Math.abs(mid[0] - block.lx1) < 1.5 || Math.abs(mid[1] - block.lz0) < 1.5 || Math.abs(mid[1] - block.lz1) < 1.5;
      if (!onLot || L < 5) continue;
      const sp = L / Math.max(1, Math.round(L / fac.spacing));
      const bayW = sp * (sp < 3.5 ? 2 : 1);
      const bays = Math.round(L / bayW);
      for (let b = 0; b < bays; b++) {
        const u0 = b * bayW, u1 = u0 + bayW;
        const um = (u0 + u1) / 2;
        const px = A[0] + t[0] * um, pz = A[1] + t[1] * um;
        const r = rand();
        // fascia sign
        if (r < 0.82) {
          const cell = this.pickSign(rand, kind);
          const sw = Math.min(bayW * 0.78, 6.5);
          const sh = Math.min(0.85, sw / cell.aspect * 1.25);
          const y0 = BASE + groundH - 0.17 - sh;
          const lit = rand() < 0.78;
          const glow = lit ? (cell.style === 'lightbox' ? 1.6 : 2.6) : 0.12;
          this.signQuad(c.sign, px, y0, pz, t, n, sw, sh, 0.06, cell, lin('#ffffff', glow));
        }
        // fabric awning
        if (rand() < 0.38) {
          const col = lin(rand.pick(PAL.awning));
          const y0 = BASE + groundH - 1.25, out = 1.5, drop = 0.75;
          const w0 = [A[0] + t[0] * (u0 + 0.25) + n[0] * 0.05, A[1] + t[1] * (u0 + 0.25) + n[1] * 0.05];
          const w1 = [A[0] + t[0] * (u1 - 0.25) + n[0] * 0.05, A[1] + t[1] * (u1 - 0.25) + n[1] * 0.05];
          const o0 = [w0[0] + n[0] * out, w0[1] + n[1] * out], o1 = [w1[0] + n[0] * out, w1[1] + n[1] * out];
          const top0 = [w0[0], y0 + 0.55, w0[1]], top1 = [w1[0], y0 + 0.55, w1[1]];
          const lo0 = [o0[0], y0 + 0.55 - drop, o0[1]], lo1 = [o1[0], y0 + 0.55 - drop, o1[1]];
          c.trim.quadAuto(lo0, lo1, top1, top0, { color: col });
          c.trim.quadAuto(top0, top1, lo1, lo0, { color: col.map((v) => v * 0.45) });
          c.trim.quadAuto([lo0[0], lo0[1] - 0.3, lo0[2]], [lo1[0], lo1[1] - 0.3, lo1[2]], lo1, lo0, { color: col });
          c.trim.quadAuto(lo1, lo0, [lo0[0], lo0[1] - 0.3, lo0[2]], [lo1[0], lo1[1] - 0.3, lo1[2]], { color: col.map((v) => v * 0.45) });
        }
        // projecting blade sign
        if (rand() < 0.1 && groundH > 0) {
          const cell = this.pickSign(rand, kind);
          const bx = A[0] + t[0] * u0 + n[0] * 0.9, bz = A[1] + t[1] * u0 + n[1] * 0.9;
          const h = 3.6, w = 1.1;
          const y0 = BASE + groundH + 0.6;
          this.verticalSign(c.sign, bx, y0, bz, n, w, h, cell, lin('#ffffff', 2.4));
          c.metal.beam([bx - n[0] * 0.9, y0 + h - 0.2, bz - n[1] * 0.9], [bx, y0 + h - 0.2, bz], 0.06, 0.06, { color: lin('#222') });
        }
      }
    }
  }

  pickSign(rand, kind) {
    const pool = this.signs.cells.filter((c) => c.kind === kind);
    return pool[Math.floor(rand() * pool.length)];
  }

  // Quad facing along n, centred at (px,pz), bottom at y0.
  signQuad(b, px, y0, pz, t, n, w, h, out, cell, color) {
    const ox = px + n[0] * out, oz = pz + n[1] * out;
    const a = [ox - t[0] * w / 2, y0, oz - t[1] * w / 2];
    const bb = [ox + t[0] * w / 2, y0, oz + t[1] * w / 2];
    b.quad(a, bb, [bb[0], y0 + h, bb[2]], [a[0], y0 + h, a[2]], [n[0], 0, n[1]], [cell.u0, cell.v0, cell.u1, cell.v0, cell.u1, cell.v1, cell.u0, cell.v1], { color });
  }

  // Vertical sign: text runs bottom->top, visible on both faces.
  verticalSign(b, x, y0, z, n, w, h, cell, color, offset = 0.08) {
    const t = [-n[1], n[0]];
    for (const s of [1, -1]) {
      const nn = [t[0] * s, 0, t[1] * s];
      const a = [x - n[0] * w / 2 * s, y0, z - n[1] * w / 2 * s];
      const bb = [x + n[0] * w / 2 * s, y0, z + n[1] * w / 2 * s];
      const off = [nn[0] * offset, 0, nn[2] * offset];
      b.quad([a[0] + off[0], y0, a[2] + off[2]], [bb[0] + off[0], y0, bb[2] + off[2]], [bb[0] + off[0], y0 + h, bb[2] + off[2]], [a[0] + off[0], y0 + h, a[2] + off[2]], nn,
        [cell.u0, cell.v1, cell.u0, cell.v0, cell.u1, cell.v0, cell.u1, cell.v1], { color });
    }
  }

  neonOutline(c, pts, y, color, flick = 0, thick = 0.09) {
    for (let i = 0; i < pts.length - 1; i++) {
      c.neon.beam([pts[i][0], y, pts[i][1]], [pts[i + 1][0], y, pts[i + 1][1]], thick, thick, { color, aFlick: flick });
    }
  }

  // ---------------------------------------------------------------- archetypes
  // Modelled façade architecture over a tier's walls. The window pattern
  // stays in the façade shader; this adds the physical structure in front
  // of it so walls have real depth, silhouettes and self-shadowing:
  //   curtain : thin metal mullions per bay + spandrel bands per floor
  //   fins    : curtain wall plus deep vertical fins every other bay
  //   grid    : concrete piers + projecting floor slabs (recessed windows)
  //   bands   : continuous slab edges with glass balustrades (residential)
  articulate(c, poly, y0, y1, o) {
    const { kind, floorH, spacing, color, accent } = o;
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const dx = B[0] - A[0], dz = B[1] - A[1];
      const L = Math.hypot(dx, dz);
      if (L < 1.5) continue;
      const tx = dx / L, tz = dz / L, nx = -dz / L, nz = dx / L;
      const rotY = Math.atan2(nx, nz);
      const at = (u, depth) => [A[0] + tx * u + nx * depth, A[1] + tz * u + nz * depth];
      const cols = Math.max(1, Math.round(L / spacing));
      const sp = L / cols;
      const H = y1 - y0;
      // vertical members
      const vStep = kind === 'grid' ? 1 : 1;
      for (let k = (L < spacing * 1.5 ? 0 : 1); k < cols + (L < spacing * 1.5 ? 1 : 0); k += vStep) {
        const u = L < spacing * 1.5 ? L / 2 : k * sp;
        if (kind === 'curtain' || kind === 'fins') {
          const deep = kind === 'fins' && k % 2 === 0;
          const d = deep ? 1.45 : 0.38;
          const p = at(u, d / 2);
          c.metal.box(p[0], y0 + H / 2, p[1], deep ? 0.22 : 0.12, H, d, { color: deep ? accent : color }, { rotY, skip: { top: true, bottom: true } });
        } else if (kind === 'grid') {
          const p = at(u, 0.42);
          c.trim.box(p[0], y0 + H / 2, p[1], 0.6, H, 0.84, { color }, { rotY, skip: { top: true, bottom: true } });
        }
      }
      // horizontal members, one per floor
      const floors = Math.floor(H / floorH);
      for (let f = 1; f <= floors; f++) {
        const y = y0 + f * floorH;
        if (y > y1 - 0.3) break;
        const mid = at(L / 2, 0);
        if (kind === 'curtain' || kind === 'fins') {
          const p = at(L / 2, 0.16);
          c.metal.box(p[0], y - 0.05, p[1], L, 0.16, 0.32, { color }, { rotY });
        } else if (kind === 'grid') {
          const p = at(L / 2, 0.47);
          c.trim.box(p[0], y - 0.2, p[1], L + 0.1, 0.45, 0.94, { color }, { rotY });
        } else if (kind === 'bands') {
          const p = at(L / 2, 0.75);
          c.trim.box(p[0], y - 0.12, p[1], L + 0.2, 0.24, 1.5, { color }, { rotY });
          const g = at(L / 2, 1.48);
          c.rail.box(g[0], y + 0.5, g[1], L, 1.0, 0.03, { color: accent }, { rotY });
          c.metal.box(g[0], y + 1.02, g[1], L, 0.05, 0.07, { color: lin('#c6ccd0') }, { rotY });
        }
        void mid;
      }
    }
  }

  officeTower(block, lot, rand, opts = {}) {
    const c = this.chunk((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2);
    const seed = rand() * 100;
    const w = lot.x1 - lot.x0, d = lot.z1 - lot.z0;
    const H = opts.height || 70 + Math.pow(rand(), 1.4) * 170;
    const glass = rand() < 0.62;
    const podStyle = rand.pick([STYLE.CONCRETE, STYLE.PANEL, STYLE.BRICK, STYLE.CONCRETE]);
    const podFloors = rand.int(2, 5);
    const podH = 6 + podFloors * 4.4;
    const podPoly = rectPoly(lot.x0 + 0.5, lot.z0 + 0.5, lot.x1 - 0.5, lot.z1 - 0.5);
    const podTint = lin(podStyle === STYLE.BRICK ? rand.pick(PAL.brick) : podStyle === STYLE.PANEL ? rand.pick(PAL.panel) : rand.pick(PAL.concrete));
    this.walls(c, podPoly, BASE, BASE + podH, { style: podStyle, floorH: 4.4, spacing: 3.2, seed, groundH: 6, lit: 0.36, winW: 0.62, tint: podTint });
    this.roofWithParapet(c, podPoly, BASE + podH, lin('#5a5856'), 1.1);
    this.collide(podPoly, BASE + podH);
    this.shopfronts(c, podPoly, 6, { spacing: 3.2 }, rand, 'shop');
    if (!NO_ART && podStyle !== STYLE.BRICK) this.articulate(c, podPoly, BASE + 6, BASE + podH - 1.1, { kind: 'grid', floorH: 4.4, spacing: 6.4, color: podTint.map((v) => v * 1.1), accent: podTint });

    // shaft
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
    const sw = Math.min(w, d) * (0.52 + rand() * 0.2), sd = sw * (0.75 + rand() * 0.45);
    const shape = rand.weighted([['rect', 4], ['chamfer', 3], ['round', 1.2]]);
    const tint = lin(glass ? rand.pick(PAL.glass) : rand.pick(PAL.concrete));
    const style = glass ? STYLE.GLASS : (rand() < 0.75 ? STYLE.CONCRETE : STYLE.PANEL);
    const floorH = glass ? 4.0 : 3.8;
    const tiers = rand.weighted([[1, 3], [2, 4], [3, 2]]);
    // each tower gets its own façade system (not just a different colour)
    const facadeKind = glass ? rand.weighted([['curtain', 2], ['fins', 3]]) : rand.weighted([['grid', 3], ['bands', 1]]);
    const mullion = glass ? lin(rand.pick(['#2a2622', '#8f8678', '#3b3530', '#b8ae9c', '#1f1d1b'])) : tint.map((v) => v * 1.08);
    const finC = lin(rand.pick(['#e2d8c6', '#b7a98f', '#c8b89a', '#3a352f', '#efe8da']));
    // each tower has its own occupancy: busy offices, half-empty, almost dark
    const occ = rand.weighted([[0.75, 2], [0.45, 3], [0.22, 2], [0.08, 1]]) * (0.85 + rand() * 0.3);
    let y = BASE + podH;
    let scale = 1;
    let poly;
    for (let t = 0; t < tiers; t++) {
      const hw = sw * scale / 2, hd = sd * scale / 2;
      if (shape === 'round') poly = circlePoly(cx, cz, Math.min(hw, hd) * 1.1, 28);
      else if (shape === 'chamfer') poly = chamferPoly(cx - hw, cz - hd, cx + hw, cz + hd, Math.min(hw, hd) * 0.28);
      else poly = rectPoly(cx - hw, cz - hd, cx + hw, cz + hd);
      const top = t === tiers - 1 ? BASE + H : y + (BASE + H - y) * (tiers === 2 ? 0.68 : t === 0 ? 0.55 : 0.6);
      const ft = Math.round((top - BASE) / floorH) * floorH + BASE;
      this.walls(c, poly, y, ft, { style, floorH, spacing: glass ? 3.0 : 3.4, seed: seed + t, groundH: 6, roofH: ft - BASE, lit: occ, winW: glass ? 1.0 : 0.86, tint });
      if (!NO_ART) this.articulate(c, poly, y, ft, { kind: facadeKind, floorH, spacing: glass ? 3.0 : 3.4, color: mullion, accent: facadeKind === 'bands' ? lin('#9fb4bf') : finC });
      const r = this.roofWithParapet(c, poly, ft, lin('#4e4c4a'), glass ? 0.6 : 1.2);
      this.collide(poly, ft);
      if (t < tiers - 1) this.rooftopClutter(r.inner, r.y, rand, 0.4, true);
      y = ft;
      scale *= 0.8 - rand() * 0.06;
    }
    // crown
    const top = y;
    const b = this.footprintBox(poly);
    const crown = rand.weighted([['mech', 3], ['spire', 2], ['lit', 3], ['helipad', 1]]);
    const crownColor = lin(rand.pick(['#ffe9c7', '#fff2de', '#ffdcae', '#ffe9c7', '#dce9ff']), 3.2);
    // architectural accent: vertical LED lines up the corners of some towers
    if (shape !== 'round' && rand() < 0.32) {
      const edge = insetPolygon(poly, -0.08);
      const y0 = BASE + podH + (H - podH) * 0.15;
      const ac = crownColor.map((v) => v * 0.55);
      for (const p of edge) c.neon.beam([p[0], y0, p[1]], [p[0], top - 0.2, p[1]], 0.12, 0.12, { color: ac, aFlick: 0 });
    }
    if (crown === 'lit' || crown === 'spire') {
      // LED crown band
      const inner = insetPolygon(poly, -0.12);
      for (let i = 0; i < inner.length; i++) {
        const p0 = inner[i], p1 = inner[(i + 1) % inner.length];
        c.neon.beam([p0[0], top - 0.4, p0[1]], [p1[0], top - 0.4, p1[1]], 0.2, 0.25, { color: crownColor, aFlick: 0 });
        if (crown === 'lit') c.neon.beam([p0[0], top - 4.4, p0[1]], [p1[0], top - 4.4, p1[1]], 0.16, 0.16, { color: crownColor.map((v) => v * 0.6), aFlick: 0 });
      }
    }
    const mw = (b.x1 - b.x0) * 0.45, md = (b.z1 - b.z0) * 0.45;
    const mech = rectPoly(cx - mw / 2, cz - md / 2, cx + mw / 2, cz + md / 2);
    const mh = 5 + rand() * 4;
    this.walls(c, mech, top - 1, top + mh, { style: STYLE.CONCRETE, floorH: mh + 2, spacing: 6, seed: seed + 9, groundH: 0, roofH: 0.1, lit: 0, winW: 0.01, tint: lin('#8a8780') });
    this.roofWithParapet(c, mech, top + mh, lin('#555'), 0.4);
    this.rooftopClutter(mech, top + mh - 0.4, rand, 0.5);
    let beaconY = top + mh;
    if (crown === 'spire' || H > 150) {
      const sh = 12 + rand() * 30;
      c.metal.cylinder(cx, top + mh, cz, 0.6, sh, 8, { color: lin('#9aa0a6') }, { rTop: 0.12 });
      beaconY = top + mh + sh;
    }
    if (crown === 'helipad') {
      const hp = circlePoly(cx, cz, Math.min(mw, md) * 0.48, 20);
      this.cap(c.roof, hp, top + mh + 0.05, lin('#3d3f44'));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, r = Math.min(mw, md) * 0.46;
        this.beacons.push({ x: cx + Math.cos(a) * r, y: top + mh + 0.2, z: cz + Math.sin(a) * r, color: [0.4, 1.6, 0.6], size: 0.9, blink: 0 });
      }
    }
    if (H > 110) this.beacons.push({ x: cx, y: beaconY + 0.5, z: cz, color: [5, 0.25, 0.15], size: 3.2, blink: 1 + rand() });
    this.crownLights.push({ x: cx, y: top, z: cz, color: crownColor });
    this.layout.landmarks.push({ x: cx, z: cz, h: beaconY, kind: 'tower', w: b.x1 - b.x0 });
  }

  // ---------------------------------------------------------------- landmarks
  // shared: a lit crown ring along a polygon + an aviation beacon
  crownRing(c, poly, y, color, beacon = true) {
    const inner = insetPolygon(poly, -0.1);
    for (let i = 0; i < inner.length; i++) {
      const p0 = inner[i], p1 = inner[(i + 1) % inner.length];
      c.neon.beam([p0[0], y - 0.4, p0[1]], [p1[0], y - 0.4, p1[1]], 0.22, 0.26, { color, aFlick: 0 });
    }
    const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cz = poly.reduce((a, p) => a + p[1], 0) / poly.length;
    if (beacon) this.beacons.push({ x: cx, y: y + 4, z: cz, color: [5, 0.25, 0.15], size: 3.4, blink: 1.3 });
    this.crownLights.push({ x: cx, y, z: cz, color });
  }

  // "The Twist": 250 m of glass whose floor plates rotate 75° from podium to crown
  twistTower(block, lot) {
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
    const c = this.chunk(cx, cz);
    const podH = 14, H = 250, segs = 48;
    const pod = rectPoly(lot.x0 + 2, lot.z0 + 2, lot.x1 - 2, lot.z1 - 2);
    this.walls(c, pod, BASE, BASE + podH, { style: STYLE.PANEL, floorH: 4.6, spacing: 3.2, seed: 811, groundH: 6, roofH: podH, lit: 0.6, winW: 1, tint: lin('#9aa3ad') });
    this.roofWithParapet(c, pod, BASE + podH, lin('#4a4a4c'), 1.0);
    this.collide(pod, BASE + podH);
    const base = chamferPoly(cx - 19, cz - 19, cx + 19, cz + 19, 6.5);
    const tint = lin('#5f7d93');
    let poly = base;
    for (let s = 0; s < segs; s++) {
      const y0 = BASE + podH + (H - podH) * (s / segs), y1 = BASE + podH + (H - podH) * ((s + 1) / segs);
      const k = s / segs;
      poly = transformPoly(base, cx, cz, k * 1.31, 1 - k * 0.18);
      this.walls(c, poly, y0, y1, { style: STYLE.GLASS, floorH: 4.2, spacing: 3.0, seed: 812, groundH: 0, roofH: H, lit: 0.55, winW: 1, tint });
      this.cap(c.roof, poly, y1, lin('#2a2c30'));
    }
    this.collide(transformPoly(base, cx, cz, 0, 1), BASE + H);
    const top = BASE + H;
    this.crownRing(c, poly, top, lin('#a8e6ff', 3.4));
    // a slender illuminated mast
    c.neon.beam([cx, top, cz], [cx, top + 38, cz], 0.5, 0.15, { color: lin('#e8f2ff', 2.6), aFlick: 0 });
    this.layout.landmarks.push({ x: cx, z: cz, h: top + 38, kind: 'tower', w: 38 });
  }

  // Twin towers joined by a glazed skybridge two-thirds of the way up
  twinTowers(block, lot) {
    const cx = (lot.x0 + lot.x1) / 2, cz = (lot.z0 + lot.z1) / 2;
    const c = this.chunk(cx, cz);
    const H = 205, podH = 12, hw = 12, gap = 15;
    const pod = rectPoly(lot.x0 + 2, lot.z0 + 2, lot.x1 - 2, lot.z1 - 2);
    this.walls(c, pod, BASE, BASE + podH, { style: STYLE.CONCRETE, floorH: 4.4, spacing: 3.4, seed: 821, groundH: 6, roofH: podH, lit: 0.6, winW: 0.9, tint: lin('#cfc6b8') });
    this.roofWithParapet(c, pod, BASE + podH, lin('#4a4a4c'), 1.0);
    this.collide(pod, BASE + podH);
    const tint = lin('#6d8297');
    for (const sx of [-1, 1]) {
      const tx = cx + sx * (gap + hw);
      // three set-backs toward a pointed crown
      const tiers = [[0, 0.62, 1], [0.62, 0.86, 0.82], [0.86, 1, 0.62]];
      let poly;
      for (const [a, b, sc] of tiers) {
        poly = chamferPoly(tx - hw * sc, cz - hw * 1.25 * sc, tx + hw * sc, cz + hw * 1.25 * sc, hw * 0.35 * sc);
        this.walls(c, poly, BASE + podH + (H - podH) * a, BASE + podH + (H - podH) * b, { style: STYLE.GLASS, floorH: 4.0, spacing: 3.0, seed: 822 + sx, groundH: 0, roofH: H, lit: 0.5, winW: 1, tint });
        this.cap(c.roof, poly, BASE + podH + (H - podH) * b, lin('#2a2c30'));
      }
      this.collide(chamferPoly(tx - hw, cz - hw * 1.25, tx + hw, cz + hw * 1.25, 4), BASE + H);
      this.crownRing(c, poly, BASE + H, lin('#ffd9a8', 3.2));
      c.neon.beam([tx, BASE + H, cz], [tx, BASE + H + 30, cz], 0.6, 0.1, { color: lin('#ffd9a8', 2.4), aFlick: 0 });
      this.layout.landmarks.push({ x: tx, z: cz, h: BASE + H + 30, kind: 'tower', w: 24 });
    }
    // skybridge
    const yb = BASE + podH + (H - podH) * 0.6;
    const bridge = rectPoly(cx - gap - 1, cz - 5, cx + gap + 1, cz + 5);
    this.walls(c, bridge, yb, yb + 9, { style: STYLE.GLASS, floorH: 4.5, spacing: 2.6, seed: 830, groundH: 0, roofH: H, lit: 0.9, winW: 1, tint: lin('#88a6c0') });
    this.cap(c.roof, bridge, yb + 9, lin('#2a2c30'));
    this.cap(c.roof, bridge, yb, lin('#2a2c30'), false);
    for (const dz of [-5.2, 5.2]) c.neon.beam([cx - gap, yb + 0.2, cz + dz], [cx + gap, yb + 0.2, cz + dz], 0.18, 0.18, { color: lin('#ffd9a8', 3), aFlick: 0 });
  }

  // "The Sail": a waterfront hotel whose curved glass face leans back as it
  // rises, like a sail filled by the sea breeze
  sailHotel(block, lot) {
    const cz = (lot.z0 + lot.z1) / 2;
    const xb = lot.x0 + 8; // straight spine on the city side
    const c = this.chunk(xb, cz);
    const H = 185, segs = 36, depth = Math.min(46, lot.x1 - lot.x0 - 14), half = Math.min(30, (lot.z1 - lot.z0) / 2 - 6);
    const tint = lin('#7f9db3');
    const sailPoly = (k) => {
      const d = depth * (1 - k * k * 0.82);
      const pts = [];
      for (let i = 0; i <= 14; i++) {
        const a = -Math.PI / 2 + (i / 14) * Math.PI;
        pts.push([xb + Math.cos(a) * d, cz + Math.sin(a) * half * (1 - k * 0.12)]);
      }
      return pts;
    };
    let poly;
    for (let s = 0; s < segs; s++) {
      const k0 = s / segs, k1 = (s + 1) / segs;
      poly = sailPoly(k0);
      this.walls(c, poly, BASE + H * k0, BASE + H * k1, { style: STYLE.GLASS, floorH: 3.6, spacing: 2.8, seed: 841, groundH: s === 0 ? 7 : 0, roofH: H, lit: 0.65, winW: 1, tint });
      this.cap(c.roof, poly, BASE + H * k1, lin('#2a2c30'));
    }
    this.collide(sailPoly(0), BASE + H);
    // the white mast along the spine, lit from below
    c.neon.beam([xb - 1, BASE, cz], [xb - 1, BASE + H + 28, cz], 0.9, 0.4, { color: lin('#e8f2ff', 2.2), aFlick: 0 });
    this.crownRing(c, poly, BASE + H, lin('#d8b8ff', 3.0));
    this.layout.landmarks.push({ x: xb + depth * 0.4, z: cz, h: BASE + H, kind: 'tower', w: depth });
  }

  heroTower(block, lot) {
    // "Solana Tower": 330 m, chamfered plan, twisting through 26° with a
    // tapering lantern crown and a lit spire.
    const rand = mulberry32(330);
    const c = this.chunk(HERO_TOWER.x, HERO_TOWER.z);
    const cx = HERO_TOWER.x, cz = HERO_TOWER.z;
    const podPoly = rectPoly(lot.x0 + 1, lot.z0 + 1, lot.x1 - 1, lot.z1 - 1);
    const podH = 14;
    this.walls(c, podPoly, BASE, BASE + podH, { style: STYLE.GLASS, floorH: 7, spacing: 3, seed: 3, groundH: podH, lit: 0.9, winW: 1, tint: lin('#3a4a58') });
    this.roofWithParapet(c, podPoly, BASE + podH, lin('#4a4a4a'), 0.8);
    this.collide(podPoly, BASE + podH);
    const floorH = 4.2;
    const floors = 74;
    const per = 2;
    const base = chamferPoly(cx - 22, cz - 22, cx + 22, cz + 22, 7);
    let y = BASE + podH;
    const tint = lin('#5b7b94');
    for (let f = 0; f < floors; f += per) {
      const t = f / floors;
      const rot = t * 0.45;
      const sc = t < 0.72 ? 1 - t * 0.12 : 0.914 - (t - 0.72) * 1.2;
      const poly = transformPoly(base, cx, cz, rot, sc);
      const y1 = y + floorH * per;
      this.walls(c, poly, y, y1, { style: STYLE.GLASS, floorH, spacing: 3.0, seed: 7 + f * 0.01, groundH: 0, roofH: 999, lit: 0.46, winW: 1, tint });
      // slab edge reveal between twisted segments
      const ring = insetPolygon(poly, -0.18);
      for (let i = 0; i < ring.length; i++) {
        const p0 = ring[i], p1 = ring[(i + 1) % ring.length];
        c.trim.beam([p0[0], y1, p0[1]], [p1[0], y1, p1[1]], 0.25, 0.35, { color: lin('#2a2f35') });
      }
      y = y1;
    }
    const lastPoly = transformPoly(base, cx, cz, 0.45, 0.58);
    this.roofWithParapet(c, lastPoly, y, lin('#3a3a3a'), 0.6);
    // lantern crown: open fins with LED edges
    const crownH = 34;
    const crownPoly = transformPoly(base, cx, cz, 0.47, 0.55);
    for (let i = 0; i < crownPoly.length; i++) {
      const p0 = crownPoly[i], p1 = crownPoly[(i + 1) % crownPoly.length];
      const top0 = [cx + (p0[0] - cx) * 0.4, y + crownH, cz + (p0[1] - cz) * 0.4];
      c.metal.beam([p0[0], y, p0[1]], top0, 0.6, 0.6, { color: lin('#c8d0d8') });
      c.neon.beam([p0[0], y + 0.4, p0[1]], top0, 0.22, 0.22, { color: [2.6, 3.4, 4.2], aFlick: 0 });
      c.neon.beam([p0[0], y + 0.5, p0[1]], [p1[0], y + 0.5, p1[1]], 0.25, 0.25, { color: [2.6, 3.4, 4.2], aFlick: 0 });
      const mid0 = [cx + (p0[0] - cx) * 0.7, y + crownH * 0.5, cz + (p0[1] - cz) * 0.7];
      const mid1 = [cx + (p1[0] - cx) * 0.7, y + crownH * 0.5, cz + (p1[1] - cz) * 0.7];
      c.neon.beam(mid0, mid1, 0.18, 0.18, { color: [1.8, 2.4, 3.2], aFlick: 0 });
    }
    const spireBase = y + crownH;
    c.metal.cylinder(cx, y, cz, 1.4, crownH + 38, 12, { color: lin('#c9cfd6') }, { rTop: 0.2 });
    this.beacons.push({ x: cx, y: spireBase + 38.5, z: cz, color: [6, 0.3, 0.2], size: 5, blink: 1.3 });
    this.beacons.push({ x: cx, y: y + crownH * 0.5, z: cz, color: [1.5, 2.2, 3.0], size: 26, blink: 0 });
    this.crownLights.push({ x: cx, y: y + 10, z: cz, color: [0.7, 0.85, 1] });
    this.layout.addCollider(cx - 22, cz - 22, cx + 22, cz + 22, spireBase + 38);
    this.heroInfo = { x: cx, z: cz, top: spireBase + 38, crown: y };
    this.layout.landmarks.push({ x: cx, z: cz, h: spireBase + 38, kind: 'hero', w: 44 });
    // LED video wall on the podium corner facing the Central Ave / Grand Blvd intersection
    this.screens.push({ x: lot.x0 + 0.6, y: BASE + podH + 1, z: lot.z1 - 16, w: 26, h: 14.6, normal: [-1, 0, 0] });
  }

  condo(block, lot, rand) {
    const c = this.chunk((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2);
    const seed = rand() * 100;
    const garageH = 5 + 4 * 3.1;
    const pod = rectPoly(lot.x0 + 0.5, lot.z0 + 0.5, lot.x1 - 0.5, lot.z1 - 0.5);
    this.walls(c, pod, BASE, BASE + garageH, { style: STYLE.CONCRETE, floorH: 3.1, spacing: 3.6, seed, groundH: 5, lit: 0.3, winW: 0.96, tint: lin(rand.pick(PAL.concrete)) });
    this.roofWithParapet(c, pod, BASE + garageH, lin('#6a6a68'), 1.1);
    this.collide(pod, BASE + garageH);
    this.shopfronts(c, pod, 5, { spacing: 3.6 }, rand, 'shop');
    // tower oriented with long faces east-west (sea views)
    const floors = rand.int(14, 36);
    const floorH = 3.2;
    const cx = (lot.x0 + lot.x1) / 2 + (rand() - 0.5) * 6, cz = (lot.z0 + lot.z1) / 2;
    const tw = 22 + rand() * 6, td = Math.min(34, lot.z1 - lot.z0 - 4);
    const poly = rand() < 0.3 ? chamferPoly(cx - tw / 2, cz - td / 2, cx + tw / 2, cz + td / 2, 4) : rectPoly(cx - tw / 2, cz - td / 2, cx + tw / 2, cz + td / 2);
    const y0 = BASE + garageH;
    const H = floors * floorH;
    const tint = lin(rand.pick(['#ece6da', '#e4ddcf', '#f2ece0', '#d9d2c4']));
    this.walls(c, poly, y0, y0 + H, { style: STYLE.PANEL, floorH, spacing: 3.3, seed, groundH: 0, roofH: y0 + H - BASE, lit: 0.34, winW: 0.86, tint });
    const r = this.roofWithParapet(c, poly, y0 + H, lin('#77736c'), 1.2);
    this.collide(poly, y0 + H);
    // continuous balconies on the long east & west faces
    const slab = lin('#e8e6e0');
    const railC = lin('#9fb4bf');
    for (let f = 1; f < floors; f++) {
      const y = y0 + f * floorH;
      for (const side of [-1, 1]) {
        const x = cx + side * (tw / 2 + 0.9);
        c.trim.box(x, y, cz, 1.8, 0.22, td - 1.2, { color: slab }, { skip: {} });
        c.rail.box(x + side * 0.88, y + 0.62, cz, 0.03, 1.0, td - 1.3, { color: railC });
        c.metal.box(x + side * 0.88, y + 1.12, cz, 0.06, 0.05, td - 1.3, { color: lin('#bfc5c9') });
      }
    }
    // rooftop pool + lounge lighting
    const pw = tw * 0.4, pd = td * 0.35;
    c.neon.box(cx, r.y + 0.06, cz, pw, 0.1, pd, { color: [0.03, 0.2, 0.26], aFlick: 0 });
    this.beacons.push({ x: cx, y: r.y + 1, z: cz, color: [0.05, 0.22, 0.28], size: 12, blink: 0 });
    const ledC = lin(rand.pick(['#fff2de', '#ffe2b8', '#ffe9c7', '#fff2de', '#dce9ff']), 2.4);
    const inner = insetPolygon(poly, -0.1);
    const crownLit = rand() < 0.4;
    for (let i = 0; i < inner.length && crownLit; i++) {
      const p0 = inner[i], p1 = inner[(i + 1) % inner.length];
      c.neon.beam([p0[0], y0 + H + 0.05, p0[1]], [p1[0], y0 + H + 0.05, p1[1]], 0.14, 0.14, { color: ledC, aFlick: 0 });
    }
    if (crownLit) for (const p of inner) c.neon.beam([p[0], y0 + H - 12, p[1]], [p[0], y0 + H, p[1]], 0.14, 0.14, { color: ledC, aFlick: 0 });
    this.rooftopClutter([[cx - tw / 2, cz + td * 0.15], [cx + tw / 2, cz + td * 0.15], [cx + tw / 2, cz + td / 2], [cx - tw / 2, cz + td / 2]], r.y, rand, 0.6);
    if (y0 + H > 110) this.beacons.push({ x: cx, y: y0 + H + 2, z: cz, color: [5, 0.25, 0.15], size: 2.5, blink: 1.7 });
    this.crownLights.push({ x: cx, y: y0 + H, z: cz, color: ledC.map((v) => v / 3.5) });
    this.layout.landmarks.push({ x: cx, z: cz, h: y0 + H, kind: 'condo', w: tw });
  }

  decoHotel(block, lot, rand, front = 'east') {
    const c = this.chunk((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2);
    const seed = rand() * 100;
    const floors = rand.int(3, 6);
    const floorH = 3.4, groundH = 4.6;
    const H = groundH + floors * floorH;
    const tint = lin(rand.pick(PAL.deco));
    const accentHex = rand.pick(PAL.decoAccent);
    const accent = lin(accentHex);
    const poly = rectPoly(lot.x0, lot.z0, lot.x1, lot.z1);
    this.walls(c, poly, BASE, BASE + H, { style: STYLE.STUCCO, floorH, spacing: 2.9, seed, groundH, lit: 0.42, winW: 0.5, tint });
    const r = this.roofWithParapet(c, poly, BASE + H, lin('#8a8680'), 1.3);
    this.collide(poly, BASE + H + 6);
    this.rooftopClutter(r.inner, r.y, rand, 0.5);
    // the front faces Marina Drive
    const fx = lot.x1, zc = (lot.z0 + lot.z1) / 2, wz = lot.z1 - lot.z0;
    const n = [1, 0];
    const t = [0, 1];
    // eyebrow ledges
    for (let f = 0; f < floors; f++) {
      const y = BASE + groundH + f * floorH + floorH * 0.86;
      c.trim.box(fx + 0.35, y, zc, 0.7, 0.12, wz - 1.2, { color: f % 2 ? tint.map((v) => v * 1.05) : lin('#f4f2ec') });
    }
    // stepped central parapet (ziggurat) and vertical fin
    const finW = 0.5;
    c.trim.box(fx - 3, BASE + H + 1.2, zc, 6, 2.4, wz * 0.38, { color: tint });
    c.trim.box(fx - 2, BASE + H + 3.0, zc, 4, 1.2, wz * 0.2, { color: accent });
    const finH = H + 6 + rand() * 3;
    c.trim.box(fx + 0.7, BASE + finH / 2, zc, 1.4, finH, finW, { color: lin('#f6f4ee') });
    c.trim.box(fx + 0.7, BASE + finH + 0.6, zc, 1.8, 1.2, finW + 0.4, { color: accent });
    // vertical neon hotel name on both sides of the fin
    const cell = this.pickSign(rand, 'hotel');
    const neonC = lin(cell.color, 4.5);
    const signH = Math.min(finH - groundH - 2, 14);
    this.verticalSign(c.sign, fx + 0.7, BASE + groundH + 1.5, zc, [1, 0], 1.3, signH, cell, lin('#ffffff', 3.6), finW / 2 + 0.02);
    // neon tubes outlining roofline, fin and eyebrows
    const flick = rand() < 0.15 ? 1 + rand() : 0;
    this.neonOutline(c, [[fx + 0.06, lot.z0 + 0.2], [fx + 0.06, lot.z1 - 0.2]], BASE + H - 0.25, neonC, flick);
    c.neon.beam([fx + 1.42, BASE + groundH, zc - finW / 2 - 0.03], [fx + 1.42, BASE + finH, zc - finW / 2 - 0.03], 0.08, 0.08, { color: neonC, aFlick: flick });
    c.neon.beam([fx + 1.42, BASE + groundH, zc + finW / 2 + 0.03], [fx + 1.42, BASE + finH, zc + finW / 2 + 0.03], 0.08, 0.08, { color: neonC, aFlick: flick });
    const second = lin(rand.pick(['#ff8a72', '#5ad8e0']), 3.2);
    for (let f = 0; f < floors; f += 2) {
      const y = BASE + groundH + f * floorH + floorH * 0.86 - 0.1;
      this.neonOutline(c, [[fx + 0.72, lot.z0 + 0.8], [fx + 0.72, lot.z1 - 0.8]], y, second, 0, 0.05);
    }
    // horizontal name over the terrace
    this.signQuad(c.sign, fx, BASE + groundH - 1.1, zc - wz * 0.25, t, n, Math.min(7, wz * 0.4), 0.95, 0.08, cell, lin('#ffffff', 3.2));
    // terrace canopy across the front with warm downlights
    const can = lin(rand.pick(['#f4f2ec', accentHex, '#2b2b2b']));
    c.trim.box(fx + 1.9, BASE + groundH - 0.55, zc, 3.8, 0.18, wz - 0.6, { color: can });
    for (let k = 0; k < 4; k++) {
      const zz = lot.z0 + (k + 0.5) / 4 * wz;
      c.metal.beam([fx + 3.65, BASE, zz], [fx + 3.65, BASE + groundH - 0.6, zz], 0.1, 0.1, { color: lin('#e8e8e8') });
      this.beacons.push({ x: fx + 1.9, y: BASE + groundH - 0.7, z: zz, color: [2.4, 1.6, 0.9], size: 1.1, blink: 0 });
    }
    this.crownLights.push({ x: fx + 2.5, y: BASE + groundH - 0.8, z: zc, color: [1.0, 0.75, 0.5], street: true });
    this.cafeLots = this.cafeLots || [];
    this.cafeLots.push({ x: fx + 2.2, z: zc, w: wz });
    this.layout.landmarks.push({ x: fx, z: zc, h: finH, kind: 'deco', w: wz, color: cell.color });
  }

  walkup(block, lot, rand, style) {
    const c = this.chunk((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2);
    const seed = rand() * 100;
    const brick = style === STYLE.BRICK;
    const floors = rand.int(brick ? 4 : 3, brick ? 9 : 8);
    const floorH = brick ? 3.15 : 3.2;
    const shops = rand() < (block.district === 'commercial' ? 0.95 : 0.6);
    const groundH = shops ? 4.3 : 0;
    const H = groundH + floors * floorH;
    const tint = lin(brick ? rand.pick(PAL.brick) : rand.pick(PAL.stucco));
    const poly = rectPoly(lot.x0, lot.z0, lot.x1, lot.z1);
    this.walls(c, poly, BASE, BASE + H, { style, floorH, spacing: brick ? 2.9 : 3.1, seed, groundH, lit: 0.3, winW: brick ? 0.44 : 0.5, tint });
    const r = this.roofWithParapet(c, poly, BASE + H, lin('#5d5a56'), brick ? 1.0 : 0.8);
    this.collide(poly, BASE + H);
    if (shops) this.shopfronts(c, poly, groundH, { spacing: brick ? 2.9 : 3.1 }, rand, 'shop');
    // cornice
    if (brick || rand() < 0.4) {
      const ring = insetPolygon(poly, -0.35);
      const cc = lin(brick ? '#b8b0a2' : '#ece6da');
      for (let i = 0; i < ring.length; i++) {
        const p0 = ring[i], p1 = ring[(i + 1) % ring.length];
        c.trim.beam([p0[0], BASE + H - 0.35, p0[1]], [p1[0], BASE + H - 0.35, p1[1]], 0.7, 0.45, { color: cc });
        if (groundH) c.trim.beam([p0[0], BASE + groundH, p0[1]], [p1[0], BASE + groundH, p1[1]], 0.4, 0.25, { color: cc });
      }
    }
    // street-facing faces: fire escapes, balconies, AC units
    const block_ = this._block;
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length];
      const dx = B[0] - A[0], dz = B[1] - A[1];
      const L = Math.hypot(dx, dz);
      const nx = -dz / L, nz = dx / L, tx = dx / L, tz = dz / L;
      const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      const onLot = Math.abs(mid[0] - block_.lx0) < 1.5 || Math.abs(mid[0] - block_.lx1) < 1.5 || Math.abs(mid[1] - block_.lz0) < 1.5 || Math.abs(mid[1] - block_.lz1) < 1.5;
      const sp = L / Math.max(1, Math.round(L / (brick ? 2.9 : 3.1)));
      const cols = Math.round(L / sp);
      // AC units in windows
      for (let f = 0; f < floors; f++) {
        for (let k = 0; k < cols; k++) {
          if (rand() > 0.12) continue;
          const u = (k + 0.5) * sp;
          const y = BASE + groundH + f * floorH + floorH * 0.3 - 0.2;
          this.props.ac.push({ x: A[0] + tx * u + nx * 0.28, y, z: A[1] + tz * u + nz * 0.28, rot: Math.atan2(nx, nz) });
        }
      }
      if (!onLot || L < 10) continue;
      if (brick && rand() < 0.7 && floors >= 4) {
        // fire escape spanning two window columns
        const k0 = Math.max(0, Math.floor(cols / 2) - 1);
        const u0 = k0 * sp + sp * 0.1, u1 = (k0 + 2) * sp - sp * 0.1;
        const metal = { color: lin('#1c1d1f') };
        const P = (u, y, o) => [A[0] + tx * u + nx * o, y, A[1] + tz * u + nz * o];
        for (let f = 1; f <= floors; f++) {
          const y = BASE + groundH + (f - 1) * floorH + 0.02 + (groundH ? 0 : floorH);
          if (y > BASE + H - 1) break;
          const pc = P((u0 + u1) / 2, y, 0.65);
          c.metal.box(pc[0], y, pc[2], Math.abs(tx) * (u1 - u0) + Math.abs(nx) * 1.3, 0.05, Math.abs(tz) * (u1 - u0) + Math.abs(nz) * 1.3, metal);
          // railings
          c.metal.beam(P(u0, y + 1.0, 1.3), P(u1, y + 1.0, 1.3), 0.04, 0.04, metal);
          c.metal.beam(P(u0, y + 0.5, 1.3), P(u1, y + 0.5, 1.3), 0.025, 0.025, metal);
          for (let s = 0; s <= 6; s++) {
            const u = u0 + (u1 - u0) * s / 6;
            c.metal.beam(P(u, y, 1.3), P(u, y + 1.0, 1.3), 0.025, 0.025, metal);
          }
          c.metal.beam(P(u0, y + 1.0, 0.05), P(u0, y + 1.0, 1.3), 0.04, 0.04, metal);
          c.metal.beam(P(u1, y + 1.0, 0.05), P(u1, y + 1.0, 1.3), 0.04, 0.04, metal);
          // stair to the next landing
          if (f < floors && y + floorH < BASE + H - 1) {
            const sa = P(u0 + 0.3, y + 0.05, 0.75), sb = P(u0 + (u1 - u0) * 0.7, y + floorH, 0.75);
            c.metal.beam(sa, sb, 0.7, 0.05, metal);
            c.metal.beam([sa[0], sa[1] + 0.9, sa[2]], [sb[0], sb[1] + 0.9, sb[2]], 0.03, 0.03, metal);
          }
          // brackets
          c.metal.beam(P(u0, y - 0.6, 0.02), P(u0, y, 1.2), 0.05, 0.05, metal);
          c.metal.beam(P(u1, y - 0.6, 0.02), P(u1, y, 1.2), 0.05, 0.05, metal);
        }
      } else if (!brick && rand() < 0.5) {
        // small balconies on every other column
        for (let f = 1; f < floors; f++) {
          for (let k = 0; k < cols; k += 2) {
            const u = (k + 0.5) * sp;
            const y = BASE + groundH + f * floorH;
            const bx = A[0] + tx * u + nx * 0.6, bz = A[1] + tz * u + nz * 0.6;
            const sx = Math.abs(tx) * sp * 0.9 + Math.abs(nx) * 1.2, sz = Math.abs(tz) * sp * 0.9 + Math.abs(nz) * 1.2;
            c.trim.box(bx, y, bz, sx, 0.16, sz, { color: lin('#e9e4da') });
            const ox = bx + nx * 0.58, oz = bz + nz * 0.58;
            c.metal.box(ox, y + 0.55, oz, Math.abs(tx) * sp * 0.9 + 0.04, 0.9, Math.abs(tz) * sp * 0.9 + 0.04, { color: lin('#2a2a2a') }, { skip: { top: true, bottom: true } });
          }
        }
      }
      // drainpipe at face start
      c.metal.cylinder(A[0] + tx * 0.25 + nx * 0.12, BASE, A[1] + tz * 0.25 + nz * 0.12, 0.07, H - 0.3, 6, { color: lin('#3b3f42') }, { cap: false });
    }
    // roof: water tank / clutter
    if (brick && rand() < 0.55) {
      const b = this.footprintBox(r.inner);
      this.props.tank.push({ x: b.x0 + 3 + rand() * Math.max(0.1, b.x1 - b.x0 - 6), y: r.y, z: b.z0 + 3 + rand() * Math.max(0.1, b.z1 - b.z0 - 6), s: 0.8 + rand() * 0.4 });
    }
    this.rooftopClutter(r.inner, r.y, rand, 0.7);
    // rooftop billboard on some commercial buildings
    if (block.district === 'commercial' && rand() < 0.35 && H < 30) this.billboard(c, poly, BASE + H, rand);
  }

  billboard(c, poly, y, rand) {
    const b = this.footprintBox(poly);
    const cell = this.ads.cells[Math.floor(rand() * this.ads.cells.length)];
    const w = 14, h = 7;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const facing = rand() < 0.5 ? 'x' : 'z';
    const n = facing === 'x' ? [Math.sign(cx % 100 - 50) || 1, 0] : [0, Math.sign(cz % 100 - 50) || 1];
    const t = [-n[1], n[0]];
    const y0 = y + 4;
    const metal = { color: lin('#2b2d30') };
    for (const s of [-0.35, 0.35]) {
      const px = cx + t[0] * w * s, pz = cz + t[1] * w * s;
      c.metal.beam([px, y, pz], [px, y0 + h, pz], 0.35, 0.35, metal);
      c.metal.beam([px - n[0] * 2, y, pz - n[1] * 2], [px, y0 + h * 0.6, pz], 0.2, 0.2, metal);
    }
    c.metal.box(cx + n[0] * 0.05, y0 + h / 2, cz + n[1] * 0.05, Math.abs(t[0]) * (w + 0.4) + 0.2, h + 0.4, Math.abs(t[1]) * (w + 0.4) + 0.2, metal);
    this.signQuad(c.ad, cx, y0, cz, t, n, w, h, 0.2, cell, lin('#ffffff', 1.25));
    c.metal.beam([cx - t[0] * w * 0.4 + n[0] * 0.3, y0 - 0.2, cz - t[1] * w * 0.4 + n[1] * 0.3], [cx + t[0] * w * 0.4 + n[0] * 0.3, y0 - 0.2, cz + t[1] * w * 0.4 + n[1] * 0.3], 0.1, 0.1, metal);
    this.beacons.push({ x: cx + n[0] * 1.2, y: y0 - 0.1, z: cz + n[1] * 1.2, color: [1.6, 1.4, 1.1], size: 2.5, blink: 0 });
    this.layout.addCollider(Math.min(cx - t[0] * w / 2, cx + t[0] * w / 2) - 0.5, Math.min(cz - t[1] * w / 2, cz + t[1] * w / 2) - 0.5, Math.max(cx - t[0] * w / 2, cx + t[0] * w / 2) + 0.5, Math.max(cz - t[1] * w / 2, cz + t[1] * w / 2) + 0.5, y0 + h);
  }

  lowCommercial(block, lot, rand) {
    const c = this.chunk((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2);
    const seed = rand() * 100;
    const floors = rand.int(0, 2);
    const groundH = 4.8;
    const H = groundH + floors * 3.6;
    const style = rand.pick([STYLE.STUCCO, STYLE.STUCCO, STYLE.PANEL, STYLE.BRICK]);
    const tint = lin(style === STYLE.BRICK ? rand.pick(PAL.brick) : style === STYLE.PANEL ? rand.pick(PAL.panel) : rand.pick(PAL.stucco));
    const poly = rectPoly(lot.x0, lot.z0, lot.x1, lot.z1);
    this.walls(c, poly, BASE, BASE + H + 0.9, { style, floorH: 3.6, spacing: 3.4, seed, groundH, roofH: H + 0.9, lit: 0.28, winW: 0.55, tint });
    const r = this.roofWithParapet(c, poly, BASE + H + 0.9, lin('#5a5856'), 0.9);
    this.collide(poly, BASE + H + 0.9);
    this.shopfronts(c, poly, groundH, { spacing: 3.4 }, rand, 'shop');
    this.rooftopClutter(r.inner, r.y, rand, 1.0);
    if (rand() < 0.5) this.billboard(c, poly, BASE + H + 0.9, rand);
  }

  garage(block, lot, rand) {
    const c = this.chunk((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2);
    const floors = rand.int(4, 7);
    const H = 4.5 + floors * 3.0;
    const poly = rectPoly(lot.x0, lot.z0, lot.x1, lot.z1);
    this.walls(c, poly, BASE, BASE + H, { style: STYLE.CONCRETE, floorH: 3.0, spacing: 6.5, seed: rand() * 100, groundH: 4.5, lit: 0.9, winW: 0.97, tint: lin('#a29e95') });
    this.roofWithParapet(c, poly, BASE + H, lin('#4a4a4a'), 1.1);
    this.collide(poly, BASE + H);
    this.shopfronts(c, poly, 4.5, { spacing: 6.5 }, rand, 'shop');
  }

  outskirt(block, lot, rand) {
    const c = this.chunk((lot.x0 + lot.x1) / 2, (lot.z0 + lot.z1) / 2);
    const style = rand.pick([STYLE.BRICK, STYLE.STUCCO, STYLE.STUCCO, STYLE.CONCRETE]);
    const floors = rand.int(2, 7);
    const H = floors * 3.2 + 1;
    const tint = lin(style === STYLE.BRICK ? rand.pick(PAL.brick) : style === STYLE.CONCRETE ? rand.pick(PAL.concrete) : rand.pick(PAL.stucco));
    const poly = rectPoly(lot.x0, lot.z0, lot.x1, lot.z1);
    this.walls(c, poly, BASE, BASE + H, { style, floorH: 3.2, spacing: 3.1, seed: rand() * 100, groundH: 0, lit: 0.26, winW: 0.5, tint });
    this.roofWithParapet(c, poly, BASE + H, lin('#55524e'), 0.7);
    this.collide(poly, BASE + H);
  }

  // ---------------------------------------------------------------- districts
  build() {
    const L = this.layout;
    for (const block of L.blocks) {
      this._block = block;
      const rand = mulberry32((block.i + 50) * 7919 + (block.j + 50) * 104729);
      const { lx0, lx1, lz0, lz1 } = block;
      const d = block.district;
      if (d === 'park' || d === 'parking') continue;
      if (block.i === 0 && block.j === -1) { this.heroTower(block, { x0: lx0, x1: lx1, z0: lz0, z1: lz1 }); continue; }
      // signature landmarks that give the skyline its identity
      if (block.i === 1 && block.j === -2) { this.twistTower(block, { x0: lx0, x1: lx1, z0: lz0, z1: lz1 }); continue; }
      if (block.i === -1 && block.j === 0) { this.twinTowers(block, { x0: lx0, x1: lx1, z0: lz0, z1: lz1 }); continue; }
      if (block.i === 3 && block.j === -3) { this.sailHotel(block, { x0: lx0, x1: lx1, z0: lz0, z1: lz1 }); continue; }
      if (d === 'downtown') {
        if (rand() < 0.45) this.officeTower(block, { x0: lx0, x1: lx1, z0: lz0, z1: lz1 }, rand);
        else {
          const split = lz0 + (lz1 - lz0) * (0.45 + rand() * 0.1);
          this.officeTower(block, { x0: lx0, x1: lx1, z0: lz0, z1: split - 1 }, rand, { height: 50 + rand() * 110 });
          if (rand() < 0.3) this.garage(block, { x0: lx0, x1: lx1, z0: split + 1, z1: lz1 }, rand);
          else this.officeTower(block, { x0: lx0, x1: lx1, z0: split + 1, z1: lz1 }, rand, { height: 45 + rand() * 120 });
        }
      } else if (d === 'condo') {
        const split = (lz0 + lz1) / 2;
        this.condo(block, { x0: lx0, x1: lx1, z0: lz0, z1: split - 1 }, rand);
        if (rand() < 0.6) this.condo(block, { x0: lx0, x1: lx1, z0: split + 1, z1: lz1 }, rand);
        else this.walkup(block, { x0: lx0, x1: lx1, z0: split + 1, z1: lz1 }, rand, STYLE.STUCCO);
      } else if (d === 'waterfront') {
        // deco hotels facing the sea, apartments behind
        let z = lz0;
        while (z < lz1 - 10) {
          const w = Math.min(lz1 - z, 15 + rand() * 9);
          if (lz1 - z - w < 10) { this.decoHotel(block, { x0: lx1 - 30, x1: lx1, z0: z, z1: lz1 }, rand); break; }
          this.decoHotel(block, { x0: lx1 - (28 + rand() * 6), x1: lx1, z0: z, z1: z + w - 0.6 }, rand);
          z += w;
        }
        this.walkup(block, { x0: lx0, x1: lx0 + 34, z0: lz0, z1: (lz0 + lz1) / 2 - 1 }, rand, STYLE.STUCCO);
        this.walkup(block, { x0: lx0, x1: lx0 + 34, z0: (lz0 + lz1) / 2 + 1, z1: lz1 }, rand, rand() < 0.5 ? STYLE.STUCCO : STYLE.PANEL);
      } else if (d === 'canal') {
        // narrow canal houses shoulder to shoulder along both quays
        const cz = block.z0 + 50, gap = CANAL.half + CANAL.quay;
        for (const [z0, z1] of [[lz0, cz - gap], [cz + gap, lz1]]) {
          let x = lx0;
          while (x < lx1 - 1) {
            let w = 8 + rand() * 6;
            if (lx1 - x - w < 7) w = lx1 - x;
            this.walkup(block, { x0: x, x1: x + w - 0.25, z0, z1 }, rand, rand() < 0.6 ? STYLE.BRICK : STYLE.STUCCO);
            x += w;
          }
        }
      } else if (d === 'outskirts') {
        this.subdivide(block, rand, 3, 3, (lot) => this.outskirt(block, lot, rand));
      } else {
        const brickish = d === 'residential' && rand() < 0.65;
        this.subdivide(block, rand, rand.int(2, 3), rand.int(2, 4), (lot, edge) => {
          const r = rand();
          if (!edge && r < 0.25) return; // courtyard / backlot gap
          if (d === 'commercial' && r < 0.45) this.lowCommercial(block, lot, rand);
          else if (d === 'commercial' && r < 0.55) this.garage(block, lot, rand);
          else this.walkup(block, lot, rand, brickish ? STYLE.BRICK : rand() < 0.75 ? STYLE.STUCCO : STYLE.BRICK);
        });
      }
      this.stats.buildings++;
    }
  }

  subdivide(block, rand, nx, nz, fn) {
    const { lx0, lx1, lz0, lz1 } = block;
    const xs = [lx0], zs = [lz0];
    for (let i = 1; i < nx; i++) xs.push(lx0 + (lx1 - lx0) * (i / nx + (rand() - 0.5) * 0.12));
    for (let i = 1; i < nz; i++) zs.push(lz0 + (lz1 - lz0) * (i / nz + (rand() - 0.5) * 0.12));
    xs.push(lx1); zs.push(lz1);
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < nz; j++) {
        const edge = i === 0 || j === 0 || i === nx - 1 || j === nz - 1;
        // depth from the street: inner lots of 3x3 grids become light wells
        const gap = 0.35;
        fn({ x0: xs[i] + (i ? gap : 0), x1: xs[i + 1] - (i < nx - 1 ? gap : 0), z0: zs[j] + (j ? gap : 0), z1: zs[j + 1] - (j < nz - 1 ? gap : 0) }, edge);
      }
    }
  }

  // ---------------------------------------------------------------- meshes
  createMeshes(materials) {
    const group = new THREE.Group();
    group.name = 'architecture';
    for (const chunk of this.chunks.values()) {
      for (const [key, mat] of Object.entries(materials)) {
        const b = chunk[key];
        if (!b || b.empty) continue;
        const mesh = new THREE.Mesh(b.geometry(), mat);
        mesh.matrixAutoUpdate = false;
        mesh.name = key;
        group.add(mesh);
      }
    }
    return group;
  }
}
