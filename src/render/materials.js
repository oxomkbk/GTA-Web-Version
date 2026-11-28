import * as THREE from 'three';
import { GLSL_NOISE } from '../core/util.js';
import { CITY_LIGHTS_PARS, CITY_LIGHTS_LOOP } from './lighting.js';
import { surfaceUniforms } from './assets.js';

// Shared per-frame uniforms used by the procedural materials.
export const worldUniforms = {
  uTime: { value: 0 },
  uWetness: { value: 1 },
  uRain: { value: 1 },
  uNight: { value: 1 },
  uWindowGain: { value: 1 },
  uReflect: { value: null },
  uReflMatrix: { value: new THREE.Matrix4() },
  uReflOn: { value: 1 },
  uResolution: { value: new THREE.Vector2(1, 1) },
  uSnow: { value: 0 },
};

function worldPosVertex(shader) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', 'varying vec3 vCWorld;\nvarying vec3 vCNormal;\n#include <common>')
    .replace('#include <project_vertex>', `#include <project_vertex>
      {
        vec4 cw = vec4(transformed, 1.0);
        vec3 cn = objectNormal;
        #ifdef USE_INSTANCING
          cw = instanceMatrix * cw;
          cn = mat3(instanceMatrix) * cn;
        #endif
        vCWorld = (modelMatrix * cw).xyz;
        vCNormal = normalize(mat3(modelMatrix) * cn);
      }`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', 'varying vec3 vCWorld;\nvarying vec3 vCNormal;\n#include <common>');
}

// Procedural bump: perturb the view-space normal by a scalar height field
// using screen derivatives (same maths as three's bumpmap chunk).
const BUMP_GLSL = /* glsl */`
vec3 bumpNormal(vec3 surfPos, vec3 n, float h, float scale) {
  vec3 sx = dFdx(surfPos), sy = dFdy(surfPos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec2 dh = vec2(dFdx(h), dFdy(h)) * scale;
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - grad);
}`;

// ---------------------------------------------------------------------------
// Facade material
// ---------------------------------------------------------------------------
const FACADE_FRAG_PARS = /* glsl */`
uniform float uShow, uShowT, uShowStyle;
uniform highp sampler2DArray uWDiff;
uniform highp sampler2DArray uWNor;
uniform highp sampler2DArray uWArm;
uniform vec4 uWScale;
uniform float uPBROn;
vec3 facNW = vec3(0.0);
float facNK = 0.0;
vec3 scanW(vec2 uv, int layer, out vec3 nT, out vec3 arm) {
  vec3 uvw = vec3(uv * uWScale[layer], float(layer));
  nT = texture(uWNor, uvw).rgb * 2.0 - 1.0;
  arm = texture(uWArm, uvw).rgb;
  return texture(uWDiff, uvw).rgb;
}
uniform float uTime;
uniform float uWetness;
uniform float uNight;
uniform float uWindowGain;
varying vec2 vFacUV;
varying vec4 vFacA;
varying vec4 vFacB;
varying vec3 vTint;
${GLSL_NOISE}
${BUMP_GLSL}
float facH = 0.0;
float facRough = 0.8;
float facMetal = 0.0;
vec3 facEmis = vec3(0.0);

// Parallax interior mapping: ray-cast a box room behind the glass.
// kind: 0 residential, 1 office, 2 shop, 3 lobby
vec3 interiorRoom(vec2 f, vec3 rd, vec3 dims, vec2 cell, float seed, float kind, vec3 lightCol, float lit, out float silhouette) {
  vec3 p0 = vec3(f.x * dims.x, f.y * dims.y, 0.0);
  rd += vec3(1e-4);
  vec3 tPos = (dims - p0) / rd;
  vec3 tNeg = -p0 / rd;
  vec3 tm = max(tPos, tNeg);
  float t = min(min(tm.x, tm.y), tm.z);
  vec3 hp = p0 + rd * t;
  vec3 q = hp / dims;
  float r1 = h21(cell + seed * 7.13);
  float r2 = h21(cell * 1.71 + seed + 3.1);
  float r3 = h21(cell * 2.31 + seed + 9.4);
  vec3 wallC = kind > 0.5 && kind < 1.5 ? vec3(0.62, 0.64, 0.66) : mix(vec3(0.78, 0.7, 0.58), vec3(0.55, 0.62, 0.66), r2);
  if (kind > 1.5 && kind < 2.5) wallC = mix(vec3(0.62, 0.5, 0.38), vec3(0.42, 0.5, 0.55), r3) * (0.6 + 0.6 * r2);
  wallC *= 0.65 + 0.35 * r1;
  vec3 floorC = kind > 0.5 && kind < 1.5 ? vec3(0.18, 0.19, 0.21) : vec3(0.32, 0.2, 0.12) * (0.7 + 0.5 * r3);
  vec3 col;
  float ceilGlow = 0.0;
  if (t == tm.z) {
    col = wallC;
    if (kind < 0.5) {
      // sofa / cabinet and a picture on the back wall
      col = mix(col, vec3(0.1, 0.08, 0.07) + 0.15 * vec3(r2, r1, r3), step(q.y, 0.3) * step(abs(q.x - 0.25 - r1 * 0.5), 0.2));
      col = mix(col, vec3(r2, 0.35, 1.0 - r2) * 0.5, step(abs(q.x - 0.5), 0.1) * step(abs(q.y - 0.6), 0.08) * step(0.45, r3));
    } else if (kind < 1.5) {
      col = mix(col, vec3(0.3, 0.31, 0.33), step(q.y, 0.28)); // partitions
    } else if (kind < 2.5) {
      // shelving with merchandise
      float shelf = step(0.82, fract(q.y * 5.0));
      vec2 gc = floor(hp.xy * vec2(2.2, 5.0));
      vec3 goods = vec3(h21(gc + r1), h21(gc + 4.0), h21(gc + 9.0));
      goods = mix(vec3(dot(goods, vec3(0.33))), goods, 0.18) * (0.16 + 0.14 * h21(gc + 2.0)) * (0.7 + 0.3 * smoothstep(0.0, 0.5, fract(hp.x * 9.0)));
      col = mix(goods, vec3(0.7), shelf) * step(q.y, 0.85) + col * step(0.85, q.y);
    }
  } else if (t == tm.y) {
    if (rd.y < 0.0) {
      col = floorC;
      if (kind > 0.5 && kind < 1.5) col = mix(col, vec3(0.42, 0.36, 0.3), step(0.55, fract(hp.x / 1.6)) * step(0.5, fract(hp.z / 2.4)));
    } else {
      col = vec3(0.82);
      if (kind > 0.5 && kind < 1.5) ceilGlow = step(0.78, fract(hp.z / 2.4 + 0.1)) * step(0.2, fract(hp.x / 1.6)) * 2.4;
      else if (kind > 1.5) ceilGlow = step(0.82, fract(hp.x / 2.0)) * 1.4;
    }
  } else {
    col = wallC * 0.62;
  }
  // light falloff from a ceiling fixture
  vec3 lp = vec3(dims.x * 0.5, dims.y * 0.92, dims.z * 0.45);
  vec3 dl = hp - lp;
  float l = 1.0 / (1.0 + dot(dl, dl) * (kind > 0.5 ? 0.02 : 0.09));
  vec3 lightV = lightCol * (0.12 + 0.9 * l) + lightCol * ceilGlow;
  // TV flicker in some living rooms
  if (kind < 0.5 && r3 > 0.82) {
    float fl = 0.6 + 0.4 * vnoise(vec2(uTime * 7.0, r1 * 40.0));
    lightV = mix(lightV, vec3(0.35, 0.55, 1.0) * fl * 1.3, 0.65);
  }
  vec3 dark = col * vec3(0.006, 0.008, 0.012);
  // occupant silhouette drifting through the room
  silhouette = 0.0;
  if (lit > 0.5 && r2 > (kind > 1.5 ? 0.55 : 0.8)) {
    float dz = dims.z * (0.35 + 0.3 * r1);
    float ts = dz / rd.z;
    vec3 sp = p0 + rd * ts;
    float px = dims.x * (0.5 + 0.38 * sin(uTime * (0.08 + r3 * 0.12) + r1 * 30.0));
    float body = step(abs(sp.x - px), 0.24) * step(sp.y, 1.45);
    float head = step(length(vec2(sp.x - px, sp.y - 1.62)), 0.13);
    silhouette = max(body, head) * step(ts, t);
  }
  vec3 litCol = col * lightV;
  litCol = mix(litCol, litCol * 0.06, silhouette);
  return mix(dark, litCol, lit);
}

void facadeSurface(inout vec3 albedo, vec3 viewPos, vec3 geomNormal) {
  float style = vFacA.x;
  float floorH = vFacA.y;
  float spacing = vFacA.z;
  float seed = vFacA.w;
  float groundH = vFacB.x;
  float roofH = vFacB.y;
  float litRatio = vFacB.z;
  float winW = vFacB.w;
  vec2 uv = vFacUV;
  vec2 fw = max(fwidth(uv), vec2(1e-4));
  float px = max(fw.x, fw.y);
  vec3 N = normalize(vCNormal);
  vec3 V = normalize(vCWorld - cameraPosition);
  vec3 T = vec3(N.z, 0.0, -N.x);
  vec3 Vt = vec3(dot(V, T), V.y, max(-dot(V, N), 0.05));
  Vt = normalize(Vt);

  // ---------------- wall material
  vec3 wall = vTint;
  float big = fbm3(uv * vec2(0.18, 0.12) + seed * 3.7);
  wall *= 0.82 + 0.32 * big;
  float wallRough = 0.88;
  float wallMetal = 0.0;
  float detailFade = smoothstep(0.015, 0.07, px);
  if (style > 1.5 && style < 2.5) {
    // running-bond brick
    vec2 b = uv / vec2(0.235, 0.078);
    float row = floor(b.y);
    b.x += mod(row, 2.0) * 0.5;
    vec2 bi = floor(b), bf = fract(b);
    float brick = aaBox(bf, vec2(0.045, 0.13), vec2(0.955, 0.87), fwidth(b));
    vec3 bc = vTint * (0.72 + 0.5 * h21(bi + seed)) * (0.9 + 0.2 * vnoise(bi * 0.3));
    vec3 brickCol = mix(vec3(0.42, 0.4, 0.37), bc, brick);
    wall = mix(brickCol, wall * 0.92, detailFade);
    facH -= (1.0 - brick) * 0.012 * (1.0 - detailFade);
  } else if (style > 0.5 && style < 1.5) {
    // precast concrete panels with joints and tie holes
    vec2 pnl = uv / vec2(spacing, floorH);
    vec2 pf = fract(pnl + vec2(0.0, (groundH - floor(groundH / floorH) * floorH) / floorH));
    float joint = 1.0 - aaBox(pf, vec2(0.006), vec2(0.994), fwidth(pnl) * 1.2);
    wall *= 1.0 - joint * 0.35 * (1.0 - detailFade);
    wall *= 0.92 + 0.16 * vnoise(floor(pnl) * 3.1 + seed);
    facH -= joint * 0.01;
    wallRough = 0.82;
  } else if (style > 3.5 && style < 4.5) {
    // aluminium composite panel cladding
    vec2 pnl = uv / vec2(1.25, floorH * 0.5);
    vec2 pf = fract(pnl);
    float joint = 1.0 - aaBox(pf, vec2(0.01), vec2(0.99), fwidth(pnl) * 1.2);
    wall *= (0.95 + 0.08 * h21(floor(pnl) + seed)) * (1.0 - joint * 0.5 * (1.0 - detailFade));
    wallRough = 0.42;
    wallMetal = 0.55;
    facH -= joint * 0.008;
  } else if (style > 2.5 && style < 3.5) {
    // smooth painted stucco with subtle trowel texture
    wall *= 0.94 + 0.12 * fbm3(uv * 1.8 + seed);
    wallRough = 0.78;
    facH += vnoise(uv * 9.0) * 0.002 * (1.0 - detailFade);
  } else if (style < 0.5) {
    wall = vTint * 0.35;
    wallRough = 0.35;
    wallMetal = 0.4;
  }
  // scanned masonry / render / cladding replaces the procedural wall
  if (uPBROn > 0.5 && style > 0.5 && px < 0.25) {
    int layer = style < 1.5 ? 2 : style < 2.5 ? 1 : style < 3.5 ? 0 : 3;
    vec3 nT, arm;
    vec3 tc = scanW(uv + seed * 13.0, layer, nT, arm);
    float tl = max(dot(vTint, vec3(0.333)), 0.04);
    vec3 tintN = vTint / tl;
    // the plaster scan is weathered/greenish: use only its luminance detail
    if (layer == 0) wall = vTint * mix(1.0, dot(tc, vec3(0.2126, 0.7152, 0.0722)) / 0.165, 0.5) * (0.92 + 0.16 * big);
    else if (layer == 1) wall = tc * mix(vec3(1.0), tintN, 0.35) * (0.85 + 0.3 * big);
    else if (layer == 2) wall = tc * mix(vec3(1.0), tintN, 0.25) * mix(1.0, tl / 0.45, 0.5) * (0.9 + 0.2 * big);
    else wall = tc * mix(vec3(1.0), tintN, 0.5) * mix(1.0, tl / 0.45, 0.4);
    wall *= mix(1.0, arm.r, 0.7);
    wallRough = arm.g;
    wallMetal = 0.0;
    vec3 Tw = normalize(vec3(N.z, 0.0, -N.x));
    facNW = normalize(Tw * nT.x - vec3(0.0, 1.0, 0.0) * nT.y + N * max(nT.z, 0.2));
    facNK = 1.0 - smoothstep(0.04, 0.25, px);
  }
  // grime: darker base, rain staining
  float baseDirt = 1.0 - 0.32 * (1.0 - smoothstep(0.0, 2.2, uv.y));
  wall *= baseDirt;
  if (style > 0.5) {
    // atmospheric staining: dark rain streaks hang from the parapet and fade
    // down the wall, plus soft building-scale blotches so no wall is one flat
    // colour; painted whites are capped below the clip point
    float fromTop = max(roofH - uv.y, 0.0);
    float col1 = vnoise(vec2(uv.x * 0.9 + seed * 17.0, seed));
    float col2 = vnoise(vec2(uv.x * 3.1 + seed * 5.0, 1.7));
    float drip = smoothstep(0.45, 0.85, col1 * 0.7 + col2 * 0.3) * exp(-fromTop * 0.09);
    wall *= 1.0 - 0.28 * drip;
    wall *= 0.9 + 0.14 * fbm3(uv * vec2(0.06, 0.09) + seed * 3.0);
    wall = min(wall, vec3(0.68));
  }
  float wetWall = uWetness * (0.35 + 0.65 * (1.0 - smoothstep(0.0, 3.0, uv.y)));

  // ---------------- windows / storefronts
  float win = 0.0;
  float frame = 0.0;
  vec3 glassTint = vec3(0.025, 0.03, 0.035);
  float glassMetal = 0.25;
  vec3 emis = vec3(0.0);
  float topWall = roofH - (style < 0.5 ? 0.6 : 1.1);

  if (uv.y < groundH) {
    // ---------------- street level
    float bayW = spacing * (spacing < 3.5 ? 2.0 : 1.0);
    float bx = uv.x / bayW;
    vec2 bcell = vec2(floor(bx), -1.0);
    float bf = fract(bx);
    float rb = h21(bcell + seed * 5.3);
    float sh = uv.y / groundH;
    vec2 wb = vec2(fwidth(bx), fwidth(sh));
    float glassTop = (groundH - 1.15) / groundH;
    // shops trade by day: only a few shutters are down; more close after dark
    float shutter = step(rb, style < 0.5 ? 0.0 : mix(0.05, 0.22, smoothstep(0.18, 0.9, uNight)));
    float gOpen = aaBox(vec2(bf, sh), vec2(0.04, 0.45 / groundH), vec2(0.96, glassTop), wb);
    vec2 sShift = (Vt.xy / max(Vt.z, 0.1)) * 0.32 / vec2(bayW, groundH);
    float g = gOpen * aaBox(vec2(bf, sh) + sShift, vec2(0.04, 0.45 / groundH), vec2(0.96, glassTop), wb);
    float sReveal = gOpen - g;
    float fascia = aaBox(vec2(bf, sh), vec2(-0.1, glassTop + 0.02), vec2(1.1, 1.0 - 0.12 / groundH), wb);
    if (style < 0.5) { g = aaBox(vec2(bf, sh), vec2(0.02, 0.0), vec2(0.98, 0.96), wb); fascia = 0.0; }
    // door mullion
    float mull = aaBox(vec2(bf, sh), vec2(0.495, 0.0), vec2(0.505, glassTop), wb);
    g *= 1.0 - mull;
    frame = max(frame, (1.0 - g) * aaBox(vec2(bf, sh), vec2(0.03, 0.43 / groundH), vec2(0.97, glassTop + 0.01), wb));
    if (shutter > 0.5) {
      // closed roll-up shutter: corrugated steel
      float corr = sin(uv.y * 40.0);
      albedo = mix(wall, vec3(0.32, 0.33, 0.34) * (0.8 + 0.2 * corr), g);
      facMetal = mix(wallMetal, 0.7, g);
      facRough = mix(wallRough, 0.5, g);
      facH += g * corr * 0.003 * (1.0 - detailFade);
      win = 0.0;
    } else {
      win = g;
      bool hotel = style > 2.5 && style < 3.5 && litRatio > 0.4;
      float kind = (style < 0.5 || hotel) ? 3.0 : 2.0;
      vec3 lc = (style < 0.5 || hotel) ? vec3(1.0, 0.8, 0.55) * (hotel ? 1.4 : 1.0) : mix(vec3(1.0, 0.85, 0.65), vec3(0.88, 0.95, 1.0), step(0.6, rb));
      float open = step(0.12, rb + (uNight - 0.5) * 0.0);
      float sil;
      vec3 room = interiorRoom(clamp(vec2(bf, sh) + sShift, 0.0, 1.0), Vt, vec3(bayW, groundH, style < 0.5 ? 12.0 : 7.0), bcell, seed, kind, lc * (0.45 + 0.5 * h21(bcell + 7.0)), open, sil);
      // by day the street is far brighter than a shop: the interior reads dim behind its glass
      emis = room * win * mix(0.16, 1.0, smoothstep(0.18, 0.9, uNight));
      albedo = mix(wall, glassTint, win);
    }
    albedo = mix(albedo, vTint * 0.18 + vec3(0.015), fascia * (1.0 - win));
    albedo = mix(albedo, wall * 0.45, sReveal * (1.0 - shutter));
  } else if (uv.y < topWall) {
    // ---------------- upper floors
    float vv = uv.y - groundH;
    vec2 cs = vec2(uv.x / spacing, vv / floorH);
    vec2 cell = floor(cs);
    vec2 cf = fract(cs);
    vec2 wc = max(fwidth(cs), vec2(1e-4));
    float rnd = h21(cell + seed * 13.1);
    float kind = style < 1.5 ? 1.0 : 0.0;
    float sill = style < 0.5 ? 0.24 : style > 3.5 ? 0.06 : 0.3;
    float head = style < 0.5 ? 0.985 : style > 3.5 ? 0.92 : 0.82;
    float hw = winW * 0.5;
    vec2 lo = vec2(0.5 - hw, sill), hi = vec2(0.5 + hw, head);
    // ---- the opening in the wall
    float opening = aaBox(cf, lo, hi, wc);
    // ---- parallax recess: glass sits behind the wall plane, jambs/sill/head become visible
    float recess = style < 0.5 ? 0.05 : style > 3.5 ? 0.14 : (style > 1.5 && style < 2.5) ? 0.26 : 0.2;
    vec2 shift = (Vt.xy / max(Vt.z, 0.1)) * recess / vec2(spacing, floorH);
    vec2 cf2 = cf + shift;
    float atGlass = aaBox(cf2, lo, hi, wc);
    float reveal = opening * (1.0 - atGlass);
    // which reveal face: bottom (sill, lit from sky) vs sides/head (in shade)
    float sillFace = reveal * step(cf2.y, lo.y + 0.02);
    // ---- window joinery on the glass plane (per-building style)
    float bSeed = h21(vec2(seed, 3.0));
    vec2 ft = vec2(0.055 / spacing, 0.055 / floorH);
    float pane = aaBox(cf2, lo + ft, hi - ft, wc);
    float jt = 0.03 / spacing;
    float split = (winW > 0.6 || bSeed > 0.5) ? 1.0 - aaBox(vec2(abs(cf2.x - 0.5), 0.5), vec2(jt, 0.0), vec2(1.0, 1.0), wc) : 0.0;
    float transomY = lo.y + (hi.y - lo.y) * 0.72;
    float transom = bSeed > 0.3 && style > 1.5 ? 1.0 - aaBox(vec2(0.5, abs(cf2.y - transomY)), vec2(0.0, 0.025 / floorH), vec2(1.0, 1.0), wc) : 0.0;
    float glass = opening * atGlass * pane * (1.0 - split) * (1.0 - transom);
    float joinery = opening * atGlass * (1.0 - glass / max(opening * atGlass, 1e-3));
    win = glass;
    // outer architrave on the wall face
    float frameOuter = aaBox(cf, lo - vec2(0.035, 0.035), hi + vec2(0.035, 0.03), wc);
    frame = max(frame, (frameOuter - opening) * step(1.5, style) * step(bSeed, 0.6));
    if (style < 0.5) {
      // curtain wall: mullions + spandrel panels
      float mull = 1.0 - aaBox(fract(cs * vec2(2.0, 1.0)), vec2(0.03, 0.0), vec2(0.97, 1.0), wc * vec2(2.0, 1.0));
      frame = max(frame, mull * step(sill, cf.y));
      win *= 1.0 - mull;
      reveal *= 1.0 - mull;
      float spandrel = 1.0 - step(sill, cf.y);
      albedo = mix(wall, vTint * 0.22 + vec3(0.01), spandrel);
      wallRough = 0.12; wallMetal = 0.85;
      glassTint = mix(vec3(0.02, 0.03, 0.035), vTint * 0.3, 0.6);
      glassMetal = 0.82;
    } else {
      albedo = wall;
      // stone sill and water streaks below it
      float sillBand = aaBox(cf, vec2(0.5 - hw - 0.06, sill - 0.07), vec2(0.5 + hw + 0.06, sill - 0.01), wc);
      albedo = mix(albedo, vTint * 0.6 + vec3(0.25), sillBand * (style > 1.5 && style < 2.5 ? 1.0 : 0.4));
      facH += sillBand * 0.03;
      float streak = step(abs(cf.x - 0.5), hw) * step(cf.y, sill) * (1.0 - smoothstep(0.0, 1.6, (sill - cf.y) * floorH)) * vnoise(vec2(uv.x * 6.0, seed));
      float age = h21(vec2(seed, 9.0));
      albedo *= 1.0 - streak * (0.2 + 0.5 * age) * (1.0 - detailFade);
      wetWall = max(wetWall, streak * uWetness);
    }
    // jamb shading: sides/head in shadow, sill catches sky light
    vec3 revealCol = wall * mix(0.42, 0.85, sillFace / max(reveal, 1e-3));
    albedo = mix(albedo, revealCol, reveal);
    // occupancy: offices light whole floors, homes room by room, changing slowly
    float epoch = floor(uTime / 50.0 + rnd * 7.0);
    float litKey = kind > 0.5 ? h21(vec2(cell.y, seed)) * 0.7 + h21(cell + epoch) * 0.3 : h21(cell + epoch * 1.37 + seed);
    float lit = step(litKey, litRatio * uNight);
    vec3 lc = kind > 0.5 ? mix(vec3(0.85, 0.92, 1.0), vec3(1.0, 0.92, 0.8), step(0.7, rnd)) : mix(vec3(1.0, 0.66, 0.38), vec3(1.0, 0.84, 0.64), rnd);
    if (rnd > 0.965) lc = vec3(0.65, 0.5, 1.0);
    lc *= 0.3 + 0.7 * h21(cell + 4.0) * h21(cell + 9.0) + 0.2 * step(0.88, h21(cell + 6.0));
    // blinds / curtains (fabric colour per window)
    float blinds = kind < 0.5 ? step(0.5, h21(cell + 2.0)) * (0.25 + 0.7 * h21(cell + 5.0)) : step(0.72, h21(cell + 2.0)) * 0.45;
    float wy = (cf2.y - sill) / (head - sill);
    float wx = (cf2.x - 0.5 + hw) / (2.0 * hw);
    float curtain = kind < 0.5 ? step(0.78, h21(cell + 8.0)) : 0.0;
    float curtainMask = curtain * (1.0 - step(0.22, wx) * step(wx, 0.78));
    float blindMask = max(step(1.0 - blinds, wy), curtainMask);
    float sil;
    vec3 room;
    if (px > spacing * 0.25) {
      room = lc * (lit * (0.2 + 0.28 * h21(cell + 11.0)) + 0.003);
      sil = 0.0;
    } else {
      room = interiorRoom(vec2(wx, wy), Vt, vec3(spacing * winW, floorH * (head - sill), kind > 0.5 ? 9.0 : 4.5), cell, seed, kind, lc, lit, sil);
    }
    float slat = 0.6 + 0.4 * step(0.35, fract(uv.y * 22.0));
    vec3 fabric = mix(vec3(0.9, 0.85, 0.75), vec3(h21(cell + 21.0), h21(cell + 22.0) * 0.6, h21(cell + 23.0) * 0.5), curtain);
    vec3 blindCol = mix(vec3(0.004), lc * fabric * 0.3 * mix(slat, 1.0, curtain), lit);
    room = mix(room, blindCol, blindMask);
    emis = room * win;
    albedo = mix(albedo, glassTint, win);
    // joinery colour per building: dark aluminium, white vinyl, painted wood
    vec3 joinCol = bSeed < 0.4 ? vec3(0.04, 0.045, 0.05) : bSeed < 0.75 ? vec3(0.72, 0.72, 0.7) : vec3(0.18, 0.12, 0.08);
    albedo = mix(albedo, joinCol, joinery);
    frame = max(frame, joinery * 0.0);
    facH -= (reveal + win) * 0.05;
  } else {
    albedo = wall;
    // coping at the very top
    float cope = step(roofH - 0.18, uv.y);
    albedo = mix(albedo, vTint * 0.7 + vec3(0.08), cope);
    facH += cope * 0.02;
    if (style < 0.5) { wallRough = 0.3; wallMetal = 0.6; albedo = vTint * 0.3; }
  }

  // ---------------- combine
  vec3 frameCol = style > 2.5 && style < 3.5 ? vec3(0.75) : vec3(0.05, 0.055, 0.06);
  albedo = mix(albedo, frameCol, frame);
  facNK *= (1.0 - win) * (1.0 - frame);
  facH -= frame * 0.01;
  facRough = mix(wallRough, 0.05, win);
  facRough = mix(facRough, 0.4, frame);
  facMetal = mix(wallMetal, glassMetal, win);
  facMetal = mix(facMetal, 0.6, frame);
  // wet facades: darker albedo, sharper reflections near the street
  albedo *= 1.0 - 0.25 * wetWall * (1.0 - win);
  facRough = mix(facRough, facRough * 0.45, wetWall * (1.0 - win));
  // glass transmits less at grazing angles: interiors fade into reflections
  float cosV = clamp(-dot(V, N), 0.0, 1.0);
  float transmit = 1.0 - pow(1.0 - cosV, 4.0) * 0.92;
  facEmis = emis * uWindowGain * transmit;
  // ---------------- city light show: media façades on the towers
  if (uShow > 0.001 && roofH > 40.0) {
    float hgt = uv.y / roofH;
    float t = uShowT;
    float beat = 0.6 + 0.4 * pow(0.5 + 0.5 * cos(t * 6.2831853), 3.0);        // 60 bpm pulse
    float ph = t * 0.12 - vCWorld.x * 0.0016 - vCWorld.z * 0.0009;           // wave across the skyline
    // curated palette, not a rainbow: champagne gold -> rose -> warm white ->
    // aqua (the one cool accent), cycling across the skyline
    float px4 = fract(ph + uShowStyle * 0.21) * 4.0;
    vec3 c0 = vec3(1.0, 0.78, 0.48), c1 = vec3(1.0, 0.42, 0.4), c2 = vec3(1.0, 0.9, 0.78), c3 = vec3(0.3, 0.82, 0.92);
    if (uShowStyle > 3.5) { c0 = vec3(1.0, 0.8, 0.45); c1 = vec3(0.95, 0.18, 0.16); c2 = vec3(1.0, 0.95, 0.88); c3 = vec3(1.0, 0.62, 0.3); } // holiday
    float fi = floor(px4), ff = smoothstep(0.15, 0.85, fract(px4));
    vec3 pal = fi < 0.5 ? mix(c0, c1, ff) : fi < 1.5 ? mix(c1, c2, ff) : fi < 2.5 ? mix(c2, c3, ff) : mix(c3, c0, ff);
    if (uShowStyle > 2.5 && uShowStyle < 3.5) pal = mix(vec3(1.0, 0.7, 0.3), vec3(1.0, 0.9, 0.6), 0.5 + 0.5 * sin(ph * 6.2831));
    float bandPos = fract(hgt * 2.5 - t * 0.35 + seed * 0.13);
    float band = smoothstep(0.0, 0.02, bandPos) * (1.0 - smoothstep(0.02, 0.09, bandPos));
    float wash = 0.02 + 0.02 * sin(t * 0.8 + seed * 6.0);
    float crownGlow = smoothstep(0.82, 1.0, hgt) * 0.6;
    float mask = (1.0 - win * 0.65) * (1.0 - frame * 0.5);
    facEmis += pal * (band * 2.0 + wash + crownGlow * 0.6) * beat * uShow * mask * 1.2;
  }
}
`;

export function createFacadeMaterial(lights) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0, envMapIntensity: 1.0 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights.uniforms, worldUniforms, surfaceUniforms);
    worldPosVertex(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aFacA; attribute vec4 aFacB; attribute vec3 aTint;
        varying vec2 vFacUV; varying vec4 vFacA; varying vec4 vFacB; varying vec3 vTint;`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvFacUV = uv; vFacA = aFacA; vFacB = aFacB; vTint = aTint;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FACADE_FRAG_PARS)
      .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n vec3 facAlbedo = vec3(1.0);\n facadeSurface(facAlbedo, -vViewPosition, vNormal);\n diffuseColor.rgb = facAlbedo;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = facRough;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = facMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (facNK > 0.0) normal = normalize(mix(normal, normalize((viewMatrix * vec4(facNW, 0.0)).xyz), facNK));
        normal = bumpNormal(-vViewPosition, normal, facH, 1.0);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += facEmis;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
  };
  material.customProgramCacheKey = () => 'facade-v4-pbr';
  return material;
}

// ---------------------------------------------------------------------------
// Roofs: bitumen membrane / gravel with ponding water
// ---------------------------------------------------------------------------
export function createRoofMaterial(lights) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.0, vertexColors: true });
  let roofRough = 'float roofRough = 0.9;';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights.uniforms, worldUniforms);
    worldPosVertex(shader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWetness;\nuniform float uSnow;\n${GLSL_NOISE}\n${BUMP_GLSL}\n${roofRough}\nfloat roofH = 0.0;`)
      .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 p = vCWorld.xz;
          float up = step(0.6, vCNormal.y);
          float n = fbm3(p * 0.35);
          vec2 seam = abs(fract(p / vec2(1.0, 4.0)) - 0.5);
          float s = smoothstep(0.47, 0.5, seam.y) * up;
          float pond = smoothstep(0.62, 0.7, fbm3(p * 0.12 + 7.0)) * up * uWetness;
          diffuseColor.rgb *= (0.75 + 0.45 * n) * (1.0 - 0.25 * s) * (1.0 - 0.45 * pond) * mix(1.0, 2.6, up);
          roofRough = mix(mix(0.9, 0.5, uWetness * up), 0.05, pond);
          roofH = s * 0.01 + n * 0.006 * up;
          if (up < 0.5) roofRough = 0.75;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = roofRough;\n { float sk = uSnow * smoothstep(0.2, 0.6, uSnow + vnoise(vCWorld.xz * 0.3) * 0.4 - 0.1); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.63, 0.68), sk); roughnessFactor = mix(roughnessFactor, 0.75, sk); }')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = bumpNormal(-vViewPosition, normal, roofH, 1.0);')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
  };
  material.customProgramCacheKey = () => 'roof-v2';
  return material;
}

// Let a loaded (glTF) PBR material receive the city's street lamps, shop
// spill and headlights, and darken/sharpen when the streets are wet.
export function cityLitPatch(material, lights, key, wet = 0.4) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights.uniforms, worldUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWetness;\nuniform float uSnow;')
      .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.55, uWetness * ${wet.toFixed(2)});`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { // snow settles on upward-facing surfaces
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float sk = smoothstep(0.5, 0.85, dot(normal, upV)) * uSnow;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.63, 0.69), sk);
          roughnessFactor = mix(roughnessFactor, 0.72, sk);
          metalnessFactor = mix(metalnessFactor, 0.0, sk);
        }`)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
  };
  material.customProgramCacheKey = () => 'scan|' + key;
  return material;
}

// Generic lit material for trims, metalwork, props.
export function createLitMaterial(lights, params, opts = {}) {
  const material = new (params.clearcoat !== undefined || params.transmission !== undefined ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)(params);
  const wet = opts.wet ?? 0.0;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights.uniforms, worldUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWetness;\nuniform float uSnow;')
      .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, roughnessFactor * 0.5, uWetness * ${wet.toFixed(2)});`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { // snow settles on upward-facing surfaces
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float sk = smoothstep(0.5, 0.85, dot(normal, upV)) * uSnow;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.6, 0.63, 0.69), sk);
          roughnessFactor = mix(roughnessFactor, 0.72, sk);
          metalnessFactor = mix(metalnessFactor, 0.0, sk);
        }`)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
    opts.patch?.(shader);
  };
  material.customProgramCacheKey = () => 'lit|' + (opts.key || '') + wet;
  return material;
}

// ---------------------------------------------------------------------------
// Ground: asphalt, sidewalks, promenade pavers, grass, parking, sand.
// Wetness, puddles, rain ripples, markings, manholes, drains, cracks, patches,
// analytic street-lamp pools (every lamp in the city, no light list needed),
// storefront spill, and blurred/streaked planar reflections.
// ---------------------------------------------------------------------------
const GROUND_PARS = /* glsl */`
uniform float uSnow;
uniform highp sampler2DArray uGDiff;
uniform highp sampler2DArray uGNor;
uniform highp sampler2DArray uGArm;
uniform vec4 uGScale;
uniform float uPBROn;
vec3 gTexN = vec3(0.0, 0.0, 1.0);
float gNV = 0.0;   // detail-normal variance across a pixel (specular anti-aliasing)
float gTexAO = 1.0;
float gTexRough = 0.8;
float gTexK = 0.0;
// scanned surface sample (albedo, normal, AO/rough) at world position p
vec3 scanG(vec2 p, int layer, float macro) {
  float s = uGScale[layer];
  vec3 uvw = vec3(p * s, float(layer));
  vec3 c = texture(uGDiff, uvw).rgb;
  vec3 a = texture(uGArm, uvw).rgb;
  gTexN = texture(uGNor, uvw).rgb * 2.0 - 1.0;
  if (macro > 0.0) {
    // break tiling: a rotated, larger-scale sample modulates the albedo
    vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p * s * 0.27 + 0.37;
    float m = dot(texture(uGDiff, vec3(q, float(layer))).rgb, vec3(0.333));
    c *= mix(1.0, 0.7 + 0.6 * m / max(dot(c, vec3(0.333)), 0.03) * 0.5, macro);
  }
  gTexAO = a.r; gTexRough = a.g; gTexK = 1.0;
  return c;
}
uniform float uTime;
uniform float uWetness;
uniform float uRain;
uniform sampler2D uReflect;
uniform mat4 uReflMatrix;
uniform float uReflOn;
uniform float uNight;
varying float vSurf;
${GLSL_NOISE}
${BUMP_GLSL}
float gH = 0.0;
float gRough = 0.8;
float gWet = 0.0;
float gPuddle = 0.0;
vec3 gEmis = vec3(0.0);
vec2 gRipple = vec2(0.0);
float gRip = 0.0;

int imod(int a, int b) { return a - b * int(floor(float(a) / float(b))); }
float lampTypeF(int id) { int m = imod(id, 17); return m == 11 ? 0.0 : (m == 3 || m == 8) ? 2.0 : 1.0; }
vec3 lampColorF(int id) {
  float t = lampTypeF(id);
  if (t > 1.5) return vec3(1.0, 0.52, 0.16);
  int v = imod(id, 3);
  return v == 0 ? vec3(1.0, 0.82, 0.62) : v == 1 ? vec3(1.0, 0.88, 0.74) : vec3(0.9, 0.93, 1.0);
}

float rainRipples(vec2 p, float t) {
  float r = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (2.2 + float(k) * 1.3) + float(k) * 7.0;
    vec2 c = floor(q);
    vec2 f = fract(q);
    vec2 o = h22(c) * 0.6 + 0.2;
    float ph = fract(t * 0.9 + h21(c + 3.0));
    float d = length(f - o);
    float ring = sin((d - ph * 0.5) * 60.0) * (1.0 - ph) * (1.0 - smoothstep(0.5 * ph, 0.5 * ph + 0.06, d)) * smoothstep(0.0, 0.1, d);
    r += ring;
  }
  return r;
}

vec3 groundSurface(vec2 p, float surf, vec3 baseCol) {
  vec3 col = baseCol;
  vec2 fw = max(fwidth(p), vec2(1e-4));
  float px = max(fw.x, fw.y);
  float detailFade = smoothstep(0.03, 0.12, px);
  float i = clamp(floor(p.x / 100.0 + 0.5), -6.0, 4.0);
  float j = clamp(floor(p.y / 100.0 + 0.5), -6.0, 6.0);
  float ax = p.x - i * 100.0;
  float az = p.y - j * 100.0;
  bool aveHere = abs(ax) < 8.0 && p.y > -700.0 && p.y < 700.0;
  bool stHere = abs(az) < 8.0 && p.x < 408.0 && p.x > -700.0;
  float puddleBias = 0.0;
  float markRough = 0.0;

  if (surf < 0.5 || (surf > 3.5 && surf < 4.5)) {
    // ---------------- asphalt
    bool pbr = uPBROn > 0.5;
    float tone = vnoise(p * 0.06) * 0.7 + vnoise(p * 0.17) * 0.3;
    if (pbr) {
      // the scan is heavily broken asphalt: keep its full damage only in
      // worn zones (fbm mask), elsewhere flatten it toward smooth, sealed
      // asphalt (calmer albedo, softer normal, dry roughness)
      col = scanG(p, 0, 1.0);
      float worn = smoothstep(0.52, 0.78, fbm3(p * 0.025 + 3.1));
      float l = dot(col, vec3(0.3, 0.59, 0.11));
      col = mix(vec3(l) * vec3(0.97, 0.98, 1.0), col, 0.35 + 0.65 * worn);
      col = mix(vec3(0.16) + (col - 0.16) * 0.45, col, worn) * (0.62 + 0.3 * tone);
      gTexN = normalize(mix(vec3(0.0, 0.0, 1.0), gTexN, 0.2 + 0.5 * worn));
      // dry asphalt: a broad dull sheen at grazing sun, never a wet ripple
      gTexRough = max(gTexRough, 0.84);
    }
    else {
      float agg = vnoise(p * 9.0) * 0.5 + vnoise(p * 31.0) * 0.5;
      col = vec3(0.055, 0.056, 0.058) * (0.8 + 0.4 * tone) * (0.85 + 0.3 * mix(agg, 0.5, detailFade));
      gH += agg * 0.004 * (1.0 - detailFade);
    }
    // repair patches
    vec2 pc = floor(p / vec2(9.0, 13.0));
    float hp = h21(pc + 31.0);
    if (hp > 0.86) {
      vec2 pf = fract(p / vec2(9.0, 13.0));
      float patchM = aaBox(pf, vec2(0.1 + 0.2 * h21(pc), 0.15), vec2(0.6 + 0.3 * h21(pc + 2.0), 0.7 + 0.2 * h21(pc + 5.0)), fwidth(p / vec2(9.0, 13.0)));
      col = mix(col, col * (hp > 0.93 ? 0.7 : 1.25), patchM);
      gH += patchM * 0.003;
    }
    // cracks (the scanned asphalt already has its own)
    if (!pbr) {
      float cn = fbm3(p * 0.45 + 3.0);
      float crack = 1.0 - smoothstep(0.0, 0.012 + px * 0.6, abs(cn - 0.5));
      crack *= smoothstep(0.35, 0.6, vnoise(p * 0.2));
      col *= 1.0 - crack * 0.5;
      gH -= crack * 0.01;
      puddleBias += crack * 0.25;
    }

    if (surf < 0.5) {
      // wheel-path polish (vehicles burnish the asphalt => more specular)
      float lane = aveHere ? abs(ax) : abs(az);
      float wheel = 0.0;
      for (int k = 0; k < 2; k++) {
        float lc = k == 0 ? 2.0 : 5.6;
        wheel += 1.0 - smoothstep(0.15, 0.55, abs(abs(lane - lc) - 0.8));
      }
      if (!(aveHere && stHere)) col *= 1.0 - wheel * 0.18;
      markRough -= wheel * 0.12;
      // curb gutter collects water
      float edgeD = aveHere && !stHere ? 8.0 - abs(ax) : (stHere && !aveHere ? 8.0 - abs(az) : 99.0);
      puddleBias += (1.0 - smoothstep(0.0, 0.9, edgeD)) * 0.55;
      // run-off flowing along the gutter toward the drains
      float gut = (1.0 - smoothstep(0.15, 0.55, edgeD)) * uWetness;
      if (gut > 0.0) {
        float along = aveHere ? p.y : p.x;
        float toDrain = sign(mod(along, 100.0) - 50.0);
        float flow = vnoise(vec2((along + toDrain * uTime * 0.9) * 3.0, edgeD * 9.0));
        gH += gut * flow * 0.004 * (1.0 - detailFade);
        markRough -= gut * 0.25;
      }

      // ---- road markings
      float paint = 0.0;
      vec3 paintCol = vec3(0.85);
      float wear = 1.0;
      if (aveHere && !stHere && abs(az) > 13.5) {
        float dy = aaBox(vec2(abs(ax), 0.5), vec2(0.1, 0.0), vec2(0.24, 1.0), fw) + aaBox(vec2(abs(ax), 0.5), vec2(0.34, 0.0), vec2(0.48, 1.0), fw);
        if (dy > 0.0) { paint = dy; paintCol = vec3(0.85, 0.62, 0.12); }
        float dash = aaBox(vec2(abs(ax), fract(p.y / 9.0)), vec2(3.72, 0.0), vec2(3.88, 0.36), fw / vec2(1.0, 9.0));
        paint = max(paint, dash);
        paint = max(paint, aaBox(vec2(abs(ax), 0.5), vec2(7.55, 0.0), vec2(7.68, 1.0), fw));
      }
      if (stHere && !aveHere && abs(ax) > 13.5) {
        float dy = aaBox(vec2(abs(az), 0.5), vec2(0.1, 0.0), vec2(0.24, 1.0), fw) + aaBox(vec2(abs(az), 0.5), vec2(0.34, 0.0), vec2(0.48, 1.0), fw);
        if (dy > 0.0) { paint = dy; paintCol = vec3(0.85, 0.62, 0.12); }
        float dash = aaBox(vec2(abs(az), fract(p.x / 9.0)), vec2(3.72, 0.0), vec2(3.88, 0.36), fw / vec2(1.0, 9.0));
        paint = max(paint, dash);
        paint = max(paint, aaBox(vec2(abs(az), 0.5), vec2(7.55, 0.0), vec2(7.68, 1.0), fw));
      }
      bool inter = abs(ax) < 13.0 && abs(az) < 13.0 && p.y > -700.0 && p.y < 700.0 && p.x < 408.0;
      if (inter) {
        // zebra crosswalks and stop lines (right-hand traffic)
        bool eastEdge = i > 3.5 && ax > 0.0;
        if (abs(ax) < 8.0 && abs(az) > 8.6 && abs(az) < 12.4) paint = max(paint, aaBox(vec2(fract(ax / 1.2), 0.5), vec2(0.0, 0.0), vec2(0.5, 1.0), fw / 1.2));
        if (abs(az) < 8.0 && abs(ax) > 8.6 && abs(ax) < 12.4 && !eastEdge) paint = max(paint, aaBox(vec2(fract(az / 1.2), 0.5), vec2(0.0, 0.0), vec2(0.5, 1.0), fw / 1.2));
        if (abs(ax) < 8.0 && ax * az > 0.0 && abs(az) > 12.6 && abs(az) < 13.0) paint = max(paint, 1.0);
        if (abs(az) < 8.0 && ax * az < 0.0 && abs(ax) > 12.6 && abs(ax) < 13.0 && !eastEdge) paint = max(paint, 1.0);
      }
      if (paint > 0.0) wear = smoothstep(0.25, 0.65, vnoise(p * 1.7)) * 0.6 + 0.4 * vnoise(p * 13.0);
      paint *= 0.35 + 0.65 * wear;
      col = mix(col, paintCol * 0.55, paint);
      markRough += paint * 0.15;
      puddleBias -= paint * 0.2;

      // manholes and storm drains
      vec2 mh = vec2(aveHere ? ax + (ax > 0.0 ? -3.8 : 3.8) : mod(p.x, 100.0) - 46.0, aveHere ? mod(p.y, 100.0) - 46.0 : az + (az > 0.0 ? -3.8 : 3.8));
      float md = length(mh);
      float hole = 1.0 - smoothstep(0.34, 0.34 + px * 1.5, md);
      if (hole > 0.0) {
        float grid = step(0.5, fract((mh.x + mh.y) * 4.0)) * 0.3 + step(0.5, fract((mh.x - mh.y) * 4.0)) * 0.3;
        col = mix(col, vec3(0.05, 0.045, 0.04) * (0.8 + grid), hole);
        gH += hole * (0.006 + grid * 0.004) - (1.0 - smoothstep(0.32, 0.36, md)) * smoothstep(0.3, 0.33, md) * 0.02;
        markRough -= hole * 0.2;
      }
      float drainX = aveHere ? 7.65 - abs(ax) : 7.65 - abs(az);
      float drainZ = aveHere ? abs(az) - 16.0 : abs(ax) - 16.0;
      float drain = aaBox(vec2(drainX, drainZ), vec2(-0.3, -0.5), vec2(0.3, 0.5), fw * 1.5) * ((aveHere != stHere) ? 1.0 : 0.0);
      if (drain > 0.0) {
        float slots = step(0.5, fract((aveHere ? p.y : p.x) * 6.0));
        col = mix(col, vec3(0.03) + slots * 0.05, drain);
        gH -= drain * slots * 0.02;
        puddleBias += drain * 0.4;
      }
    } else {
      // parking lot stalls
      float st = aaBox(vec2(fract(p.x / 2.7), 0.5), vec2(0.0, 0.0), vec2(0.04, 1.0), fw / 2.7) * step(abs(mod(p.y, 14.0) - 7.0), 5.0);
      col = mix(col, vec3(0.6), st * 0.7);
    }
  } else if (surf < 1.5) {
    // ---------------- concrete sidewalk slabs
    vec2 s = p / 1.5;
    vec2 sf = fract(s);
    vec2 si = floor(s);
    float joint = 1.0 - aaBox(sf, vec2(0.012), vec2(0.988), fwidth(s));
    if (uPBROn > 0.5) {
      col = scanG(p, 1, 0.6) * (0.9 + 0.2 * vnoise(p * 0.21));
      gTexRough = max(gTexRough, 0.65);
      // lived-in pavement: blotchy wear and damp patches, a few slabs a shade
      // off, old gum spots, a darker band where feet and water collect
      col *= 0.86 + 0.22 * fbm3(p * 0.11 + 4.0);
      col *= 0.93 + 0.12 * h21(floor(p / 1.8) + 3.7);
      vec2 gc = p * 6.0;
      float gum = step(0.992, h21(floor(gc))) * (1.0 - smoothstep(0.12, 0.26, length(fract(gc) - 0.5 - (vec2(h21(floor(gc) + 1.3), h21(floor(gc) + 7.1)) - 0.5) * 0.4))) * (1.0 - detailFade);
      col *= 1.0 - gum * 0.45;
      gTexRough = mix(gTexRough, 0.9, gum);
    }
    else {
      col = vec3(0.32, 0.31, 0.29) * (0.82 + 0.22 * h21(si)) * (0.85 + 0.25 * fbm3(p * 0.5));
      col *= 1.0 - joint * 0.45 * (1.0 - detailFade);
      gH -= joint * 0.004;
      // gum spots / stains
      float stain = smoothstep(0.75, 0.8, vnoise(p * 2.3)) * 0.4 + step(0.985, h21(floor(p * 7.0))) * 0.5;
      col *= 1.0 - stain * (1.0 - detailFade) * 0.5;
    }
    // granite curb strip
    float dRoad = min(aveHere ? 99.0 : abs(abs(ax) - 8.0), stHere ? 99.0 : abs(abs(az) - 8.0));
    dRoad = min(abs(abs(ax) - 8.0) + (abs(az) < 8.0 ? 99.0 : 0.0), abs(abs(az) - 8.0) + (abs(ax) < 8.0 ? 99.0 : 0.0));
    float curb = 1.0 - smoothstep(0.32, 0.34, dRoad);
    // grime collects along the kerb
    col *= 0.82 + 0.18 * smoothstep(0.3, 1.4, dRoad);
    col = mix(col, vec3(0.4, 0.4, 0.4), curb);
    // contact darkening at the building line
    float dLot = min(abs(abs(ax) - 13.0), abs(abs(az) - 13.0));
    col *= 0.6 + 0.4 * smoothstep(0.0, 0.8, dLot);
    // tree pits / near-curb water
    puddleBias += (1.0 - smoothstep(0.0, 0.6, dRoad)) * 0.2 - 0.15;
    // spill light from shop windows
    float front = 1.0 - smoothstep(0.0, 4.5, dLot);
    float seg = h21(floor((abs(ax) < abs(az) ? p.y : p.x) / 7.0) + floor(p / 100.0) * 3.1);
    vec3 spill = mix(vec3(1.0, 0.72, 0.45), vec3(0.75, 0.88, 1.0), step(0.65, seg)) * step(0.35, seg);
    gEmis += spill * front * front * 0.06 * uNight;
  } else if (surf < 2.5) {
    // ---------------- promenade pavers (terracotta running bond)
    vec2 b = p / vec2(0.6, 0.3);
    float row = floor(b.y);
    b.x += mod(row, 2.0) * 0.5;
    vec2 bf = fract(b);
    float paver = aaBox(bf, vec2(0.03, 0.06), vec2(0.97, 0.94), fwidth(b));
    col = mix(vec3(0.18, 0.16, 0.14), vec3(0.42, 0.3, 0.22) * (0.75 + 0.4 * h21(floor(b))), mix(paver, 0.85, detailFade));
    if (uPBROn > 0.5) {
      // calmer stone: less saturation and contrast, plus metre-scale wear
      // (footpath polish down the middle, grime toward the edges)
      col = scanG(p, 2, 0.8);
      float l = dot(col, vec3(0.3, 0.59, 0.11));
      col = mix(vec3(l), col, 0.8) * vec3(1.04, 1.0, 0.95);
      col = 0.24 + (col - 0.24) * 0.9;
      float wear = fbm3(p * 0.045 + 7.0);
      col *= 0.86 + 0.24 * wear;
      gTexRough = mix(gTexRough, 0.55, smoothstep(0.55, 0.8, wear) * 0.6);
    }
    else gH -= (1.0 - paver) * 0.004 * (1.0 - detailFade);
    puddleBias -= 0.1;
  } else if (surf < 3.5) {
    // ---------------- grass
    float g = fbm3(p * 0.8);
    col = vec3(0.04, 0.07, 0.03) * (0.6 + 0.8 * g);
    gH += vnoise(p * 20.0) * 0.01;
    puddleBias -= 0.35;
  } else {
    // ---------------- sand
    float rip = sin(p.x * 3.0 + vnoise(p * 0.5) * 6.0) * 0.5 + 0.5;
    col = vec3(0.5, 0.43, 0.33) * (0.8 + 0.2 * fbm3(p * 0.7));
    if (uPBROn > 0.5) col = scanG(p, 3, 0.0) * (0.85 + 0.25 * fbm3(p * 0.07)) * vec3(1.02, 0.98, 0.92);
    else gH += rip * 0.01;
    float shore = smoothstep(470.0, 492.0, p.x);
    puddleBias += shore * 0.5 - 0.3;
    col *= 1.0 - shore * 0.45;
  }

  // ---------------- wetness and puddles
  float pn = uWetness > 0.3 ? fbm3(p * 0.11 + 1.3) + puddleBias : 0.0;
  float pud = smoothstep(0.6, 0.74, pn + (uWetness - 1.0) * 0.4) * uWetness;
  gPuddle = pud;
  gWet = clamp(uWetness * (0.55 + 0.45 * vnoise(p * 0.3)) + pud, 0.0, 1.0);
  col *= mix(1.0, 0.5, gWet * (surf > 2.5 && surf < 3.5 ? 0.3 : 1.0));
  col = mix(col, col * 0.35 + vec3(0.002, 0.003, 0.004), pud);
  if (gTexK > 0.5) col *= mix(1.0, gTexAO, 0.8);
  float baseRough = gTexK > 0.5 ? gTexRough : 0.86;
  // specular anti-aliasing: where the scanned normal changes faster than a
  // pixel can resolve, widen the highlight instead of letting it sparkle
  gNV = gTexK > 0.5 ? length(fwidth(gTexN.xy)) : 0.0;
  baseRough = max(baseRough, clamp(gNV * 1.6, 0.0, 0.75));
  gRough = mix(baseRough + markRough, min(baseRough, 0.5) + markRough, gWet);
  gRough = mix(gRough, 0.32, smoothstep(0.4, 1.0, gWet) * 0.5);
  gRough = mix(gRough, 0.025, pud);
  gRough = clamp(gRough, 0.02, 1.0);
  if (pud > 0.01 && uRain > 0.01) {
    float rr = rainRipples(p, uTime) * uRain * (1.0 - detailFade);
    gRip = rr * 0.0016 * pud;
  }
  // ---------------- snow cover: drifts by noise, slush in the wheel tracks
  if (uSnow > 0.001) {
    float cov = smoothstep(0.12, 0.55, uSnow + (vnoise(p * 0.35) - 0.5) * 0.45 + (vnoise(p * 2.3) - 0.5) * 0.12);
    if (surf < 0.5 && (aveHere != stHere)) {
      float lane = aveHere ? abs(ax) : abs(az);
      float track = 0.0;
      for (int k = 0; k < 2; k++) { float lc = k == 0 ? 2.0 : 5.6; track += 1.0 - smoothstep(0.25, 0.6, abs(abs(lane - lc) - 0.8)); }
      cov *= 1.0 - clamp(track, 0.0, 1.0) * 0.32 * (0.5 + 0.5 * vnoise(p * vec2(0.4, 0.4)));
    }
    vec3 snowCol = vec3(0.44, 0.47, 0.53) * (0.86 + 0.14 * vnoise(p * 6.0));
    col = mix(col, snowCol, cov);
    gRough = mix(gRough, 0.6, cov);
    gPuddle *= 1.0 - cov; gWet *= 1.0 - cov * 0.85; gTexK *= 1.0 - cov;
    gH += cov * vnoise(p * 1.4) * 0.012;
  }
  return col;
}

// Lamps along the nearest avenue and street, evaluated analytically.
void lampPools(vec3 wp, vec3 viewPos, vec3 n, vec3 viewDir, PhysicalMaterial material, inout ReflectedLight reflectedLight) {
  if (uLampScale < 0.002) return; // daytime: lamps are off
  float i = clamp(floor(wp.x / 100.0 + 0.5), -6.0, 4.0);
  float jb = floor(wp.z / 100.0);
  float jr = clamp(floor(wp.z / 100.0 + 0.5), -6.0, 6.0);
  float ib = floor(wp.x / 100.0);
  IncidentLight L;
  L.visible = true;
  for (int pass = 0; pass < 2; pass++) {
    bool ave = pass == 0;
    float road = ave ? i * 100.0 : jr * 100.0;
    float along = ave ? wp.z : wp.x;
    float across = ave ? wp.x - road : wp.z - road;
    if (abs(across) > 34.0) continue;
    if (!ave && wp.x > 440.0) continue;
    float blk = ave ? jb : ib;
    float local = along - blk * 100.0;
    float kf = clamp(floor((local - 20.0) / 30.0 + 0.5), 0.0, 2.0);
    for (int c = 0; c < 2; c++) {
      float kk = kf + (c == 0 ? 0.0 : (local - 20.0 - 30.0 * kf > 0.0 ? 1.0 : -1.0));
      float b2 = blk;
      if (kk > 2.5) { kk = 0.0; b2 += 1.0; }
      if (kk < -0.5) { kk = 2.0; b2 -= 1.0; }
      float lAlong = b2 * 100.0 + 20.0 + 30.0 * kk;
      for (int s = 0; s < 2; s++) {
        float side = s == 0 ? -1.0 : 1.0;
        int id = ave
          ? int(i + 10.0) * 97 + int(b2 + 10.0) * 13 + int(kk) * 5 + s * 2
          : int(jr + 10.0) * 89 + int(b2 + 10.0) * 17 + int(kk) * 5 + s * 2 + 1;
        float type = lampTypeF(id);
        if (type < 0.5) continue;
        vec3 lw = ave ? vec3(road + side * 7.4, 8.4, lAlong) : vec3(lAlong, 8.4, road + side * 7.4);
        vec3 lv = (viewMatrix * vec4(lw, 1.0)).xyz - viewPos;
        float d = length(lv);
        L.direction = lv / d;
        float k = 1.0 - smoothstep(30.0, 40.0, d);
        L.color = lampColorF(id) * (type > 1.5 ? 260.0 : 320.0) * uLampScale * getDistanceAttenuation(d, 40.0, 2.0) * k;
        if (uReflOn > 0.5) {
          float dotNL = saturate(dot(n, L.direction));
          reflectedLight.directDiffuse += dotNL * L.color * BRDF_Lambert(material.diffuseColor);
        } else {
          RE_Direct(L, viewPos, n, viewDir, vec3(0.0), material, reflectedLight);
        }
      }
    }
  }
}
`;

export function createGroundMaterial(lights) {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0, envMapIntensity: 0.35 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights.uniforms, worldUniforms, surfaceUniforms);
    worldPosVertex(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSurf;\nvarying float vSurf;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSurf = aSurf;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + GROUND_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb = groundSurface(vCWorld.xz, vSurf, diffuseColor.rgb);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (gTexK > 0.5) {
          vec3 upW = (vec4(normal, 0.0) * viewMatrix).xyz;
          if (upW.y > 0.8) {
            float ns = (1.0 - gPuddle * 0.9) / (1.0 + gNV * 4.0);
            vec3 nW = normalize(vec3(gTexN.x * ns, max(gTexN.z, 0.2), -gTexN.y * ns));
            normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
          }
        }
        normal = bumpNormal(-vViewPosition, normal, gH, 1.0 - gPuddle * 0.92);
        normal = bumpNormal(-vViewPosition, normal, gRip, 1.0);`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += gEmis * diffuseColor.rgb * 30.0;')
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
        lampPools(vCWorld, geometryPosition, geometryNormal, geometryViewDir, material, reflectedLight);
        {
          IncidentLight cl; cl.visible = true;
          for (int i = 0; i < MAX_DYN; i++) {
            if (i >= uDynCount) break;
            vec3 lv = uDynPos[i].xyz - geometryPosition;
            float d = length(lv);
            float range = uDynDir[i].w < -2.5 ? 900.0 : uDynDir[i].w < -1.0 ? 9.0 : (uDynDir[i].w > 0.965 ? 420.0 : 70.0);
            if (d > range) continue;
            cl.direction = lv / d;
            float cone = 1.0;
            if (uDynDir[i].w > -1.0) cone = smoothstep(uDynDir[i].w, uDynDir[i].w + (1.0 - uDynDir[i].w) * 0.6, dot(-cl.direction, uDynDir[i].xyz));
            cl.color = uDynCol[i] * (uDynPos[i].w * cone * getDistanceAttenuation(d, range, 2.0));
            if (uReflOn > 0.5) reflectedLight.directDiffuse += saturate(dot(geometryNormal, cl.direction)) * cl.color * BRDF_Lambert(material.diffuseColor);
            else RE_Direct(cl, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
          }
        }`)
      .replace('#include <opaque_fragment>', `
        if (uReflOn > 0.5) {
          vec4 rc = uReflMatrix * vec4(vCWorld, 1.0);
          vec2 ruv = rc.xy / rc.w;
          vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
          ruv += nW.xz * (0.06 + 0.25 * (1.0 - gPuddle)) * 0.25;
          float rough = roughnessFactor;
          float lod = rough * 6.5;
          float streak = rough * 0.075;
          vec3 refl = vec3(0.0);
          float wsum = 0.0;
          for (int k = -3; k <= 3; k++) {
            float o = float(k) / 3.0;
            float w = exp(-o * o * 2.2);
            refl += textureLod(uReflect, ruv + vec2(o * streak * 0.08, o * streak), lod).rgb * w;
            wsum += w;
          }
          refl /= wsum;
          float nv = saturate(dot(normal, normalize(vViewPosition)));
          float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
          float spec = F * mix(0.12, 1.0, gWet) * (1.0 - rough * 0.75);
          spec = max(spec, gPuddle * (0.35 + 0.65 * F));
          outgoingLight = outgoingLight * (1.0 - spec * 0.5) + refl * spec;
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => 'ground-v4-pbr';
  return material;
}

// ---------------------------------------------------------------------------
// Sea: planar reflection + layered procedural waves.
// ---------------------------------------------------------------------------
export function createWaterMaterial({ shore = true, deep = [0.004, 0.008, 0.012] } = {}) {
  return new THREE.ShaderMaterial({
    defines: shore ? {} : { CANAL: 1 },
    uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), {
      uTime: worldUniforms.uTime,
      uReflect: worldUniforms.uReflect,
      uReflMatrix: worldUniforms.uReflMatrix,
      uReflOn: worldUniforms.uReflOn,
      uSkyHorizon: { value: new THREE.Color(0.02, 0.03, 0.05) },
      uDeep: { value: new THREE.Color(...deep) },
    }),
    fog: true,
    vertexShader: /* glsl */`
      varying vec3 vW;
      #include <common>
      #include <fog_pars_vertex>
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform sampler2D uReflect;
      uniform mat4 uReflMatrix;
      uniform float uReflOn;
      uniform vec3 uSkyHorizon;
      uniform vec3 uDeep;
      varying vec3 vW;
      #include <common>
      #include <fog_pars_fragment>
      ${GLSL_NOISE}
      float waves(vec2 p, float t) {
        float h = 0.0;
        h += sin(dot(p, vec2(0.12, 0.05)) + t * 1.1) * 0.5;
        h += sin(dot(p, vec2(-0.07, 0.15)) + t * 1.4) * 0.35;
        h += (vnoise(p * 0.45 + vec2(t * 0.4, t * 0.2)) - 0.5) * 0.8;
        h += (vnoise(p * 1.7 - vec2(t * 0.7, -t * 0.3)) - 0.5) * 0.35;
        h += (vnoise(p * 5.0 + vec2(t, t * 0.6)) - 0.5) * 0.12;
        return h;
      }
      void main() {
        vec2 p = vW.xz;
        float e = 0.15;
        float h0 = waves(p, uTime);
        vec3 n = normalize(vec3(-(waves(p + vec2(e, 0.0), uTime) - h0) / e * 0.35, 1.0, -(waves(p + vec2(0.0, e), uTime) - h0) / e * 0.35));
        vec3 v = normalize(cameraPosition - vW);
        float F = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
        vec3 refl = uSkyHorizon;
        if (uReflOn > 0.5) {
          vec4 rc = uReflMatrix * vec4(vW, 1.0);
          vec2 ruv = rc.xy / rc.w + n.xz * 0.045;
          refl = vec3(0.0);
          for (int k = -2; k <= 2; k++) refl += textureLod(uReflect, ruv + vec2(0.0, float(k) * 0.01), 2.5).rgb;
          refl /= 5.0;
        }
        #ifdef CANAL
          float shore = 0.0;
          F = min(1.0, F * 1.35 + 0.04);
        #else
          float shore = 1.0 - smoothstep(492.0, 500.0, vW.x);
        #endif
        vec3 col = uDeep * (0.6 + 0.4 * h0) + refl * F * 1.25;
        col += vec3(0.6, 0.65, 0.7) * shore * (0.5 + 0.5 * sin(vW.x * 1.5 - uTime * 1.6)) * 0.05;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
}

// ---------------------------------------------------------------------------
// Ocean v2. A camera-following high-resolution patch is displaced by a sum of
// Gerstner waves (swell + wind waves, several directions); the far plane uses
// the same waves as shading only and hides itself under the near patch.
// Shading: Fresnel between refracted deep/shallow colour (depth from the
// shoreline), planar reflections (city, clouds, fireworks) distorted by the
// waves, the physical sky LUT for reflected sky, a sun glitter path and moon
// glint, crest subsurface glow, whitecaps and shoreline surf.
// ---------------------------------------------------------------------------
const OCEAN_WAVES = /* glsl */`
const int NW = 6;
// dir.x, dir.y, wavelength, steepness
const vec4 WV[6] = vec4[6](
  vec4(0.94, 0.34, 78.0, 0.20), vec4(0.71, -0.70, 41.0, 0.20), vec4(0.98, 0.17, 23.0, 0.22),
  vec4(0.50, 0.87, 13.0, 0.20), vec4(0.82, -0.57, 7.3, 0.18), vec4(-0.2, 0.98, 4.1, 0.14));
uniform float uWaveAmp;
vec3 gerstner(vec2 p, float t, float fade, out vec3 nrm) {
  vec3 disp = vec3(0.0);
  vec3 tx = vec3(1.0, 0.0, 0.0), tz = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < NW; i++) {
    vec2 d = normalize(WV[i].xy);
    float L = WV[i].z, k = 6.2831853 / L, c = sqrt(9.81 / k);
    float a = WV[i].w / k * uWaveAmp * fade;
    float f = k * (dot(d, p) - c * t * 0.9);
    float s = sin(f), co = cos(f);
    disp += vec3(d.x * a * co, a * s, d.y * a * co);
    tx += vec3(-d.x * d.x * k * a * s, d.x * k * a * co, -d.x * d.y * k * a * s);
    tz += vec3(-d.x * d.y * k * a * s, d.y * k * a * co, -d.y * d.y * k * a * s);
  }
  nrm = normalize(cross(tz, tx));
  return disp;
}
`;

export function createOceanMaterial({ near = false } = {}) {
  return new THREE.ShaderMaterial({
    defines: near ? { NEAR: 1 } : {},
    uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), {
      uTime: worldUniforms.uTime,
      uReflect: worldUniforms.uReflect,
      uReflMatrix: worldUniforms.uReflMatrix,
      uReflOn: worldUniforms.uReflOn,
      uSkyHorizon: { value: new THREE.Color(0.02, 0.03, 0.05) },
      uDeep: { value: new THREE.Color(0.002, 0.009, 0.016) },
      uShallow: { value: new THREE.Color(0.012, 0.05, 0.055) },
      uNightW: worldUniforms.uNight, tSkyLUT: { value: null }, uSkyGain: { value: 1 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunDisk: { value: new THREE.Vector3() },
      uMoonDir: { value: new THREE.Vector3(0, 1, 0) }, uMoon: { value: 0 }, uNightBase: { value: new THREE.Vector3() },
      uFw: { value: new THREE.Color() }, uFwDir: { value: new THREE.Vector3(1, 0.3, 0) },
      uNearRect: { value: new THREE.Vector4(0, 0, 0, 0) }, uWaveAmp: { value: 1 }, uShoreX: { value: 492 },
      uSunLight: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.1, 0.12, 0.15) },
    }),
    fog: true,
    vertexShader: /* glsl */`
      uniform float uTime;
      uniform vec4 uNearRect;
      uniform float uShoreX;
      varying vec3 vW; varying vec3 vN; varying float vH; varying float vCrest;
      #include <common>
      #include <fog_pars_vertex>
      ${OCEAN_WAVES}
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vec3 n = vec3(0.0, 1.0, 0.0);
        vH = 0.0; vCrest = 0.0;
        #ifdef NEAR
          // fade waves toward the patch edge (seamless with the far plane)
          vec2 e = abs(w.xz - uNearRect.xy) / uNearRect.zw;
          float fade = 1.0 - smoothstep(0.7, 0.98, max(e.x, e.y));
          float shoal = smoothstep(uShoreX - 2.0, uShoreX + 40.0, w.x); // calmer in the shallows
          vec3 dsp = gerstner(w.xz, uTime, fade * mix(0.35, 1.0, shoal), n);
          w.xyz += dsp;
          vH = dsp.y; vCrest = clamp(dsp.y * 1.4 - 0.25, 0.0, 1.0);
        #endif
        vW = w.xyz; vN = n;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uReflOn, uSkyGain, uMoon, uShoreX, uNightW;
      uniform sampler2D uReflect, tSkyLUT;
      uniform mat4 uReflMatrix;
      uniform vec3 uSkyHorizon, uDeep, uShallow, uSunDir, uSunDisk, uMoonDir, uNightBase, uFw, uFwDir, uSunLight, uAmb;
      uniform vec4 uNearRect;
      varying vec3 vW; varying vec3 vN; varying float vH; varying float vCrest;
      #include <common>
      #include <fog_pars_fragment>
      ${GLSL_NOISE}
      ${OCEAN_WAVES}
      vec3 skyLUT(vec3 d) {
        float az = atan(d.z, d.x);
        float el = asin(clamp(d.y, 0.002, 1.0));
        float v = sqrt(el / 1.5707963);
        return texture(tSkyLUT, vec2(az / 6.2831853 + 0.5, v * 0.5 + 0.5)).rgb * uSkyGain + uNightBase;
      }
      // small ripples: two scrolling value-noise slopes
      vec2 ripple(vec2 p, float t) {
        float e = 0.08;
        float h0 = vnoise(p * 0.9 + vec2(t * 0.35, t * 0.12)) + 0.5 * vnoise(p * 2.3 - vec2(t * 0.22, -t * 0.4));
        float hx = vnoise((p + vec2(e, 0.0)) * 0.9 + vec2(t * 0.35, t * 0.12)) + 0.5 * vnoise((p + vec2(e, 0.0)) * 2.3 - vec2(t * 0.22, -t * 0.4));
        float hz = vnoise((p + vec2(0.0, e)) * 0.9 + vec2(t * 0.35, t * 0.12)) + 0.5 * vnoise((p + vec2(0.0, e)) * 2.3 - vec2(t * 0.22, -t * 0.4));
        return vec2(hx - h0, hz - h0) / e;
      }
      void main() {
        #ifndef NEAR
          // the near patch draws here
          vec2 e = abs(vW.xz - uNearRect.xy) / uNearRect.zw;
          if (uNearRect.z > 0.0 && max(e.x, e.y) < 0.96) discard;
        #endif
        vec3 V = normalize(cameraPosition - vW);
        float dist = length(cameraPosition - vW);
        vec3 n = vN;
        #ifndef NEAR
          vec3 gn; gerstner(vW.xz, uTime, 1.0, gn); n = gn;
        #endif
        // how much water one pixel covers: from altitude even nearby water is
        // metres per pixel, so detail must fade by footprint, not distance
        float fp = length(fwidth(vW.xz));
        // ripples fade with distance and footprint (no shimmer)
        float rf = (1.0 - smoothstep(30.0, 260.0, dist)) * (1.0 - smoothstep(0.08, 0.6, fp));
        vec2 rp = ripple(vW.xz * 0.5, uTime) * 0.16 * rf;
        n = normalize(n + vec3(-rp.x, 0.0, -rp.y));
        // waves shorter than a few pixels average out: flatten toward a
        // rougher mirror instead of aliasing into rows of streaks
        n = normalize(mix(n, vec3(0.0, 1.0, 0.0), max(smoothstep(400.0, 2500.0, dist) * 0.6, smoothstep(0.4, 4.0, fp) * 0.7)));
        float nVar = length(fwidth(n));
        float NdV = max(dot(n, V), 0.0);
        float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
        vec3 R = reflect(-V, n);
        R.y = abs(R.y);
        vec3 refl = skyLUT(R);
        if (uReflOn > 0.5) {
          vec4 rc = uReflMatrix * vec4(vW.x, ${'-0.55'}, vW.z, 1.0);
          vec2 ruv = rc.xy / rc.w + n.xz * 0.13 * (1.0 - smoothstep(100.0, 1500.0, dist) * 0.75);
          vec3 pr = textureLod(uReflect, ruv, 1.2 + smoothstep(50.0, 900.0, dist) * 1.5).rgb;
          // night: every lit window and lamp draws a shimmering pillar of
          // light down the swell toward the viewer
          float nk = smoothstep(0.4, 0.95, uNightW);
          if (nk > 0.0) {
            vec3 st = vec3(0.0);
            float sl = 0.004 + 0.01 * smoothstep(80.0, 1200.0, dist);
            for (int k = -3; k <= 3; k++) {
              vec2 o = vec2(n.x * 0.01, float(k) * sl);
              st += textureLod(uReflect, ruv + o, 0.6).rgb * (1.0 - abs(float(k)) * 0.11);
            }
            st /= 5.3;
            pr = mix(pr, max(pr, st * 1.5), nk);
          }
          refl = mix(refl, pr, 0.7 + 0.2 * nk);
        }
        // water body: shallow turquoise by the beach, deep navy offshore
        float depthK = smoothstep(uShoreX, uShoreX + 90.0, vW.x);
        vec3 body = mix(uShallow, uDeep, depthK);
        vec3 amb = uAmb * 0.6 + uSunLight * 0.08;
        vec3 col = body * (amb * 1.4 + 0.02);
        // a high sun lights the water column: deep blue by day, unchanged at
        // golden hour and night (sun low or down)
        float sunHi = smoothstep(0.25, 0.75, normalize(uSunDir).y);
        col += vec3(0.004, 0.022, 0.052) * uSunLight * sunHi * (0.45 + 0.55 * depthK) * (1.0 - F);
        // light through the crests (subsurface)
        vec3 L = normalize(uSunDir);
        // only when looking toward the sun through a crest; elsewhere it
        // showed as teal blotches over the whole swell
        float sss = pow(max(dot(V, -L), 0.0), 4.0) * max(vH, 0.0) * (1.0 - smoothstep(0.5, 3.0, fp));
        col += vec3(0.06, 0.15, 0.12) * sss * length(uSunLight) * 0.16;
        col = mix(col, refl, F);
        // sun glitter path (GGX-ish), moon glint
        vec3 H = normalize(L + V);
        float rough = max(mix(0.06, 0.22, smoothstep(50.0, 1500.0, dist)), clamp(nVar * 1.2 + fp * 0.02, 0.0, 0.45));
        float a2 = rough * rough;
        float NdH = max(dot(n, H), 0.0);
        float D = a2 / (3.14159 * pow(NdH * NdH * (a2 - 1.0) + 1.0, 2.0));
        col += uSunDisk * D * F * 0.0035 * step(0.0, L.y);
        vec3 Hm = normalize(normalize(uMoonDir) + V);
        float Dm = a2 / (3.14159 * pow(pow(max(dot(n, Hm), 0.0), 2.0) * (a2 - 1.0) + 1.0, 2.0));
        col += vec3(0.7, 0.78, 0.95) * Dm * F * 0.06 * uMoon;  // moonlit path across the bay
        // fireworks colour the water
        col += uFw * pow(max(dot(R, normalize(uFwDir)), 0.0), 6.0) * 0.4 * F;
        // foam: shoreline surf bands + whitecaps on steep crests
        float sx = vW.x - uShoreX;
        float surf = (1.0 - smoothstep(0.0, 14.0, sx)) * smoothstep(-3.0, 0.5, sx);
        float bands = smoothstep(0.55, 0.9, sin(sx * 0.7 - uTime * 1.3 + vnoise(vW.xz * 0.15) * 3.0) * 0.5 + 0.5);
        // foam texture: fine noise near the camera, averaged out where a pixel
        // covers too much water to resolve it (no speckle)
        float fineK = 1.0 - smoothstep(0.05, 0.5, fp);
        float foamN = mix(0.5, vnoise(vW.xz * 1.6 + uTime * 0.3) * 0.6 + vnoise(vW.xz * 4.0 - uTime * 0.2) * 0.4, fineK);
        // whitecaps only where the wind breaks them: large, drifting patches,
        // so crests never line up into regular rows across the bay
        float caps = smoothstep(0.7, 0.92, vnoise(vW.xz * 0.02 + vec2(uTime * 0.01, -uTime * 0.006)) * 0.6 + vnoise(vW.xz * 0.09 - uTime * 0.03) * 0.4);
        float capFoam = smoothstep(0.35, 0.9, vCrest) * caps * mix(0.05, smoothstep(0.62, 0.86, foamN), fineK) * 0.45;
        float foam = surf * bands * smoothstep(0.35, 0.7, foamN) + capFoam;
        // foam is white water: lit by the sky's brightness, not tinted by it
        vec3 foamC = mix(vec3(dot(amb, vec3(0.3, 0.5, 0.2))), amb, 0.35) * 1.5 + uSunLight * 0.3;
        col = mix(col, foamC * 0.8, clamp(foam, 0.0, 0.85));
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
}
