import * as THREE from 'three';
import { TemporalResolve } from '../render/clouds.js';
import { GLSL_NOISE } from '../core/util.js';

// Atmosphere presets. Everything that defines the mood lives here so the
// look can be blended smoothly between "Rainy Night" and "Blue Hour".
export const ATMOSPHERES = {
  night: {
    label: 'Storm',
    zenith: [0.006, 0.008, 0.014], horizon: [0.06, 0.05, 0.055], glow: [0.42, 0.21, 0.09],
    sun: [0.0, 0.0, 0.0], sunDir: [-0.9, -0.25, 0.2], cloudCover: 0.5, cloudLight: 1.0,
    fog: [0.07, 0.052, 0.045], fogDensity: 0.0034, hemiSky: [0.13, 0.12, 0.13], hemiGround: [0.07, 0.05, 0.04], hemi: 1.0,
    rain: 1.0, wetness: 1.0, exposure: 1.0, windows: 1.0, env: 0.9, lightning: 1, stars: 0.0, lampScale: 1.0, mist: 1.0,
    moon: 0, milky: 0, shoot: 0, moonDir: [0.55, 0.42, -0.35], rimCol: [0.6, 0.65, 0.8], sunLight: [0, 0, 0],
  },
  clear: {
    label: 'Clear Night',
    zenith: [0.002, 0.007, 0.028], horizon: [0.03, 0.05, 0.09], glow: [0.16, 0.08, 0.04],
    sun: [0.0, 0.0, 0.0], sunDir: [-0.9, -0.3, 0.2], cloudCover: 0.3, cloudLight: 0.55,
    fog: [0.03, 0.04, 0.065], fogDensity: 0.0017, hemiSky: [0.09, 0.12, 0.2], hemiGround: [0.05, 0.04, 0.035], hemi: 1.0,
    rain: 0.0, wetness: 0.78, exposure: 1.08, windows: 1.0, env: 1.0, lightning: 0, stars: 1.0, lampScale: 1.0,
    moon: 1, milky: 1, shoot: 1, moonDir: [0.55, 0.42, -0.35], rimCol: [0.75, 0.82, 1.0], sunLight: [0.16, 0.21, 0.34], mist: 0.45,
  },
  sunset: {
    label: 'Sunset',
    zenith: [0.05, 0.1, 0.26], horizon: [1.15, 0.5, 0.26], glow: [0.25, 0.1, 0.05],
    sun: [9.0, 4.0, 1.6], sunDir: [-0.72, 0.36, 0.6], cloudCover: 0.42, cloudLight: 0.35,
    fog: [0.42, 0.26, 0.22], fogDensity: 0.0015, hemiSky: [0.3, 0.28, 0.4], hemiGround: [0.14, 0.08, 0.05], hemi: 1.0,
    rain: 0.0, wetness: 0.5, exposure: 0.62, windows: 0.3, env: 1.1, lightning: 0, stars: 0.0, lampScale: 0.35,
    moon: 0, milky: 0, shoot: 0, moonDir: [-0.72, 0.36, 0.6], rimCol: [4.0, 1.6, 0.5], sunLight: [4.2, 2.3, 1.1], mist: 0.15,
  },
  // clear daytime: neutral white sun, blue-grey air, no city glow, crisp
  // distance (the evening palettes took over the whole day before)
  day: {
    label: 'Day',
    zenith: [0.1, 0.22, 0.5], horizon: [0.55, 0.64, 0.78], glow: [0.03, 0.035, 0.04],
    sun: [9.0, 8.5, 7.8], sunDir: [-0.5, 0.8, 0.4], cloudCover: 0.4, cloudLight: 0.3,
    fog: [0.46, 0.55, 0.66], fogDensity: 0.0009, hemiSky: [0.36, 0.44, 0.6], hemiGround: [0.16, 0.14, 0.12], hemi: 1.0,
    rain: 0.0, wetness: 0.3, exposure: 0.6, windows: 0.08, env: 1.2, lightning: 0, stars: 0.0, lampScale: 0.0,
    moon: 0, milky: 0, shoot: 0, moonDir: [-0.5, 0.8, 0.4], rimCol: [3.0, 2.85, 2.6], sunLight: [4.6, 4.35, 4.0], mist: 0.08,
  },
  dusk: {
    label: 'Blue Hour',
    zenith: [0.012, 0.03, 0.09], horizon: [0.42, 0.24, 0.2], glow: [0.4, 0.2, 0.1],
    sun: [2.2, 0.8, 0.35], sunDir: [-0.95, -0.04, 0.3], cloudCover: 0.5, cloudLight: 0.6,
    fog: [0.12, 0.1, 0.13], fogDensity: 0.0021, hemiSky: [0.22, 0.26, 0.42], hemiGround: [0.08, 0.06, 0.05], hemi: 1.0,
    rain: 0.25, wetness: 0.85, exposure: 0.9, windows: 0.75, env: 1.0, lightning: 0, stars: 0.2, lampScale: 0.85,
    moon: 0.4, milky: 0, shoot: 0, moonDir: [0.6, 0.25, -0.4], rimCol: [1.2, 0.6, 0.5], sunLight: [0.15, 0.08, 0.06], mist: 0.6,
  },
};

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

// ----------------------------------------------------------------------------
// Sky v2. A physically based atmosphere (Rayleigh + Mie + ozone single
// scattering, Nishita-style) lit by both sun and moon is rendered into a small
// sky-view LUT whenever they move; the dome samples it and adds:
//   • sun disc with limb darkening, moon with phase-lit maria and halo
//   • a magnitude-distributed, temperature-coloured star field (pixel-exact)
//   • the Milky Way laid out in galactic coordinates: bulge, Great Rift,
//     dark lanes, star clouds and an unresolved-star glow
//   • ray-marched volumetric aurora curtains (green 557.7 nm hems, red/violet
//     upper rays, folds that drift and brighten)
//   • a dispersion-built rainbow (primary, secondary, Alexander's dark band,
//     faint supernumeraries) placed exactly around the anti-solar point
//   • light pollution over the city, airglow, cloud layer and lightning
// ----------------------------------------------------------------------------
const ATMO_GLSL = /* glsl */`
const float PR = 6360e3, AR = 6420e3, HR = 8000.0, HM = 1200.0;
const vec3 BR = vec3(5.8e-6, 13.5e-6, 33.1e-6);
const vec3 BO = vec3(0.65e-6, 1.88e-6, 0.085e-6);
vec2 raySphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
// in-scattered radiance along view d for a light from direction l
vec3 scatter(vec3 d, vec3 l, float turb, float gM) {
  vec3 o = vec3(0.0, PR + 2.0, 0.0);
  float tMax = raySphere(o, d, AR).y;
  vec2 g = raySphere(o, d, PR);
  if (g.x > 0.0) tMax = min(tMax, g.x);
  const int N = 16, M = 6;
  float ds = tMax / float(N);
  vec3 bm = vec3(21e-6) * turb;
  float mu = dot(d, l);
  float pR = 3.0 / (16.0 * 3.14159) * (1.0 + mu * mu);
  float pM = 3.0 / (8.0 * 3.14159) * ((1.0 - gM * gM) * (1.0 + mu * mu)) / ((2.0 + gM * gM) * pow(1.0 + gM * gM - 2.0 * gM * mu, 1.5));
  vec3 sumR = vec3(0.0), sumM = vec3(0.0);
  float odR = 0.0, odM = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 x = o + d * (float(i) + 0.5) * ds;
    float hgt = length(x) - PR;
    float hr = exp(-hgt / HR) * ds, hm = exp(-hgt / HM) * ds;
    odR += hr; odM += hm;
    float tl = raySphere(x, l, AR).y;
    if (raySphere(x, l, PR).x > 0.0) continue; // in the earth's shadow
    float dl = tl / float(M), lR = 0.0, lM = 0.0;
    for (int j = 0; j < M; j++) {
      vec3 y = x + l * (float(j) + 0.5) * dl;
      float hy = length(y) - PR;
      lR += exp(-hy / HR) * dl; lM += exp(-hy / HM) * dl;
    }
    vec3 tau = BR * (odR + lR) + bm * 1.1 * (odM + lM) + BO * (odR + lR) * 2.4;
    vec3 att = exp(-tau);
    sumR += att * hr; sumM += att * hm;
  }
  return sumR * BR * pR + sumM * bm * pM;
}
`;

const LUT_FRAG = /* glsl */`
uniform vec3 uSunDir, uMoonDir;
uniform float uSunI, uMoonI, uTurb, uMieG;
varying vec2 vUv;
${ATMO_GLSL}
void main() {
  float az = (vUv.x - 0.5) * 6.2831853;
  float v = vUv.y * 2.0 - 1.0;
  float el = sign(v) * v * v * 1.5707963;
  vec3 d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
  vec3 c = vec3(0.0);
  if (uSunI > 0.0 && uSunDir.y > -0.3) c += scatter(d, normalize(uSunDir), uTurb, uMieG) * uSunI;
  if (uMoonI > 0.0 && uMoonDir.y > -0.1) c += scatter(d, normalize(uMoonDir), uTurb, 0.8) * uMoonI;
  gl_FragColor = vec4(c, 1.0);
}`;

// Aurora pass: rendered at a third of the resolution (the curtains are soft
// light), with more march steps than the full-res sky could afford.
const AURORA_FRAG_HEAD = /* glsl */`
uniform mat4 uProjInv, uCamWorld;
uniform float uTime, uFrame;
uniform vec2 uJitter;
varying vec2 vUv;
`;

const AURORA_GLSL = /* glsl */`
// ---- volumetric aurora: curtains in a shell, marched along the view ray
float curtainField(vec2 p, float t) {
  vec2 w = vec2(vnoise(p * 0.06 + vec2(t * 0.012, 0.0)), vnoise(p * 0.06 + vec2(5.2, t * 0.01))) - 0.5;
  vec2 q = p + w * 16.0;
  // three long arcs across the northern sky and one reaching overhead
  float f1 = abs(q.y + 16.0 + sin(q.x * 0.06 + t * 0.03) * 7.0);
  float f2 = abs(q.y + 30.0 + sin(q.x * 0.045 - t * 0.02) * 9.0 + sin(q.x * 0.11 + 2.0) * 4.0);
  float f3 = abs(q.y + 6.0 + sin(q.x * 0.08 + 1.7 + t * 0.025) * 5.0);
  float f4 = abs(q.y - 2.0 + sin(q.x * 0.05 + 4.0 - t * 0.02) * 6.0);
  return min(min(f1, f2 * 1.1), min(f3 * 1.3, f4 * 1.8));
}
vec3 aurora(vec3 d, float t) {
  if (d.y < 0.015) return vec3(0.0);
  vec3 acc = vec3(0.0);
  // a different slice offset every pixel and frame: the temporal resolve
  // turns the 32 slices into a continuous volume (no stacked layers)
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy + mod(uFrame, 64.0) * 5.588238, vec2(0.06711056, 0.00583715))));
  const int S = 32;
  for (int i = 0; i < S; i++) {
    float k = (float(i) + jit) / float(S);
    float hgt = 10.0 + k * 30.0;               // shell altitude (arbitrary units)
    vec2 p = d.xz / d.y * hgt;
    float dist = curtainField(p, t);
    float sheet = exp(-dist * dist * 0.6);      // defined curtains, dark sky between
    if (sheet < 0.01) continue;
    float along = p.x * 0.9 + p.y * 0.4;
    float rays = 0.3 + 0.7 * pow(vnoise(vec2(along * 0.9 + t * 0.12, 1.0)), 1.4) + 0.4 * vnoise(vec2(along * 3.5 - t * 0.35, 7.0));
    float hem = smoothstep(0.0, 0.05, k) * exp(-k * 2.0);   // bright lower edge, rays fading up
    vec3 c = mix(vec3(0.16, 1.0, 0.45), vec3(0.08, 0.9, 0.72), smoothstep(0.15, 0.4, k));
    c = mix(c, vec3(0.5, 0.28, 0.95), smoothstep(0.42, 0.78, k));
    c = mix(c, vec3(1.0, 0.3, 0.5), smoothstep(0.78, 1.0, k) * 0.75);
    float pulse = 0.65 + 0.35 * sin(t * 0.3 + along * 0.04) * sin(t * 0.11 + along * 0.015);
    acc += c * sheet * rays * (hem + 0.1) * pulse;
  }
  acc *= 3.0 / float(S);
  acc += vec3(0.02, 0.1, 0.06) * exp(-d.y * 7.0) * smoothstep(0.3, -0.9, d.z) * 0.6;
  return acc * smoothstep(0.015, 0.12, d.y);
}
`;

const AURORA_FRAG = AURORA_FRAG_HEAD + GLSL_NOISE + AURORA_GLSL + `
void main() {
  vec4 v = uProjInv * vec4(vUv * 2.0 - 1.0 + uJitter, 1.0, 1.0);
  vec3 d = normalize((uCamWorld * vec4(v.xyz / v.w, 0.0)).xyz);
  gl_FragColor = vec4(aurora(d, uTime), 1.0);
}`;

const SKY_FRAG = /* glsl */`
uniform vec3 uZenith, uHorizon, uGlow, uSun, uSunDir, uMoonDir, uRimCol, uFw, uFwDir, uSunDisk, uNightBase;
uniform float uOvercast;
uniform float uCover, uCloudLight, uTime, uFlash, uStars, uBoost, uMoon, uMilky, uShoot, uVolOn, uAurora, uRainbow, uTwilight, uMeteors, uPollution, uSkyGain, uCirrus;
uniform vec3 uCloudGlow;
uniform float uBank, uAlto, uRays, uContrail, uHalo, uPlanets, uShafts, uPlanes;
uniform sampler2D tClouds;
uniform sampler2D tSkyLUT;
uniform sampler2D tAurora;
uniform vec2 uRes;
uniform vec2 uFlashPos;
varying vec3 vDir;
${GLSL_NOISE}
float cloudField(vec2 cuv, out float n2o, out float nO) {
  vec2 warp = vec2(fbm3(cuv * 0.6 + 3.0), fbm3(cuv * 0.6 + 9.0)) - 0.5;
  float n = fbm5(cuv * 0.9 + warp * 1.6);
  float n2 = fbm3(cuv * 3.4 + 4.0 + warp);
  n2o = n2; nO = n;
  return smoothstep(1.0 - uCover - 0.05, 1.0 - uCover + 0.22, n * 0.85 + n2 * 0.25);
}
float h1s(float i) { return fract(sin(i * 127.1 + 0.37) * 43758.5453); }
float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1s(i), h1s(i + 1.0), f); }
float fbm1(float x) { return (n1(x) * 0.5 + n1(x * 2.03 + 5.1) * 0.25 + n1(x * 4.07 + 9.7) * 0.125) / 0.875; }
vec3 skyLUT(vec3 d) {
  float az = atan(d.z, d.x);
  float el = asin(clamp(d.y, -1.0, 1.0));
  float v = sign(el) * sqrt(abs(el) / 1.5707963);
  return texture2D(tSkyLUT, vec2(az / 6.2831853 + 0.5, v * 0.5 + 0.5)).rgb;
}
// ---- stars: one candidate per cell on a cube-mapped grid, sized to pixels
vec3 bbColor(float t) { // 0 cool red .. 1 hot blue-white
  return mix(mix(vec3(1.0, 0.62, 0.38), vec3(1.0, 0.93, 0.85), smoothstep(0.0, 0.45, t)), vec3(0.72, 0.82, 1.0), smoothstep(0.55, 1.0, t));
}
vec3 starLayer(vec3 d, float N, float density, float gain, float pix) {
  vec3 a = abs(d);
  vec2 uv; float face;
  if (a.x > a.y && a.x > a.z) { uv = d.yz / a.x; face = sign(d.x); }
  else if (a.y > a.z) { uv = d.xz / a.y; face = 2.0 + sign(d.y); }
  else { uv = d.xy / a.z; face = 4.0 + sign(d.z); }
  vec2 g = uv * N;
  vec2 c = floor(g);
  vec3 acc = vec3(0.0);
  // all 9 neighbouring cells: a star's glow may spill across any cell edge
  // (checking only 4 cells on one side clipped stars into wedges)
  for (int k = 0; k < 9; k++) {
    vec2 cc = c + vec2(float(k % 3) - 1.0, float(k / 3) - 1.0);
    vec2 seed = cc + face * 131.7;
    float r = h21(seed);
    if (r > density) continue;
    vec2 o = cc + h22(seed + 3.1) * 0.8 + 0.1;
    float dist = length(g - o) / N; // ~ radians
    float mag = pow(h21(seed + 7.7), 9.0);           // a few bright, many faint
    float b = (0.02 + mag * 1.6) * gain;
    float size = max(pix * 0.75, 0.00006 + mag * 0.0002);
    float tw = 1.0 + 0.35 * sin(uTime * (2.0 + r * 9.0) + r * 70.0) * smoothstep(0.6, 0.0, d.y);
    acc += bbColor(h21(seed + 1.9)) * b * tw * exp(-dist * dist / (size * size)) * (pix * pix) / (size * size) * 2.0;
  }
  return acc;
}
// ---- Milky Way in galactic coordinates
const vec3 GC = vec3(0.62, 0.26, 0.74);   // galactic centre: low in the south-east, over the sea
const vec3 GN = vec3(-0.55, 0.55, 0.62);  // galactic north pole (band arcs high across the sky)
vec3 milkyWay(vec3 d, out float bandOut) {
  vec3 c = normalize(GC);
  vec3 n = normalize(GN - c * dot(GN, c));
  vec3 e = cross(n, c);
  float b = asin(clamp(dot(d, n), -1.0, 1.0));
  float l = atan(dot(d, e), dot(d, c));
  float al = abs(l);
  float width = mix(0.17, 0.36, exp(-al * al * 1.4));
  float band = exp(-b * b / (width * width));
  bandOut = band;
  vec2 q = vec2(l * 3.2, b * 5.0);
  float clouds = fbm5(q * 1.3 + 4.0) * 0.65 + fbm3(q * 4.0 + 9.0) * 0.35;
  float lanes = smoothstep(0.45, 0.66, fbm5(vec2(l * 5.0, b * 14.0) + 2.0));
  float rift = exp(-pow((b + 0.02 + 0.03 * sin(l * 3.0)) / (0.04 + 0.05 * exp(-al * 2.0)), 2.0)) * smoothstep(1.4, 0.2, al);
  float bulge = exp(-(l * l / 0.09 + b * b / 0.05));
  vec3 disk = mix(vec3(0.55, 0.62, 0.85), vec3(0.95, 0.85, 0.7), exp(-al * 0.9));
  vec3 col = disk * band * (0.25 + 1.1 * clouds * clouds) * (1.0 - 0.75 * lanes) * (1.0 - 0.85 * rift);
  col += vec3(1.0, 0.78, 0.55) * bulge * (0.6 + 0.8 * clouds) * (1.0 - 0.7 * rift);
  return col * 0.17;
}
// ---- rainbow from dispersion: each wavelength has its own bow angle
vec3 wl2rgb(float w) { // 0 violet .. 1 red
  vec3 c = vec3(smoothstep(0.45, 0.85, w) + smoothstep(0.15, 0.0, w) * 0.35, exp(-pow((w - 0.5) / 0.22, 2.0)), smoothstep(0.55, 0.15, w));
  return c;
}
vec3 rainbow(float deg) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float w = float(i) / 8.0;
    float a1 = mix(40.6, 42.4, w);       // primary: red outside
    float a2 = mix(53.6, 50.4, w);       // secondary: reversed, wider
    float s1 = exp(-pow((deg - a1) / 0.55, 2.0));
    float s2 = exp(-pow((deg - a2) / 0.75, 2.0)) * 0.26;
    float sup = exp(-pow((deg - (a1 - 1.9)) / 0.4, 2.0)) * 0.12; // supernumerary fringe
    acc += wl2rgb(w) * (s1 + s2 + sup);
  }
  return acc / 3.0;
}
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  float hp = max(h, 0.0);
  vec3 sd = normalize(uSunDir);
  vec3 md = normalize(uMoonDir);
  float pix = length(fwidth(d));
  // physical atmosphere (sun + moon), then the night: airglow and the city
  // multiple scattering (approx.): single scattering collapses the last few
  // degrees above the horizon to dark brown when the sun is low; light
  // scattered more than once keeps the horizon at least as bright as the
  // sky a few degrees up, slightly desaturated
  vec3 msUp = skyLUT(vec3(d.x, 0.1, d.z)) * uSkyGain;
  msUp = mix(msUp, vec3(dot(msUp, vec3(0.3, 0.59, 0.11))), 0.25) * 0.92;
  vec3 col = skyLUT(vec3(d.x, max(h, 0.002), d.z)) * uSkyGain;
  col = mix(col, max(col, msUp), 1.0 - smoothstep(0.0, 0.12, max(h, 0.0)));
  col += uNightBase * (0.35 + 0.65 * exp(-hp * 2.5));
  col += vec3(0.012, 0.03, 0.016) * exp(-hp * 9.0) * uStars; // green airglow at the horizon
  float cityward = 0.55 + 0.45 * dot(normalize(d.xz + 1e-4), normalize(vec2(-1.0, 0.1)));
  float dome = exp(-hp * 5.5) * cityward;
  col += uGlow * dome * 0.6 * uPollution;
  // sun disc with limb darkening + aureole (colour already through the air)
  float sunAmt = max(dot(d, sd), 0.0);
  float sr = acos(min(sunAmt, 1.0)) / 0.0047;
  if (sr < 1.0 && sd.y > -0.02) col += uSunDisk * (1.0 - 0.6 * (1.0 - sqrt(1.0 - sr * sr)));
  col += uSunDisk * 0.0025 * pow(sunAmt, 400.0);
  // ---- overcast air (storm, rain): thick high cloud and rain veils grey
  // the clear-sky blue showing between the cloud bodies
  col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))) * vec3(0.93, 0.98, 1.06), uOvercast);
  // ---- night sky
  float clearSky = smoothstep(0.0, 0.18, hp);
  if (uStars > 0.0) {
    float band;
    vec3 mw = milkyWay(d, band);
    col += mw * uMilky * clearSky * (1.0 - 0.6 * uPollution * exp(-hp * 3.0));
    vec3 st = starLayer(d, 38.0, 0.16, 1.6, pix) + starLayer(d, 110.0, 0.09, 0.55, pix) + starLayer(d, 300.0, 0.006 + band * 0.18, 0.22, pix);
    float extinction = 0.25 + 0.75 * smoothstep(0.0, 0.35, hp);
    col += st * uStars * clearSky * extinction;
  }
  // ---- twilight: the pink Belt of Venus over the earth's blue shadow
  if (uTwilight > 0.0) {
    vec2 antiAz = -normalize(sd.xz + 1e-4);
    float opp = max(dot(normalize(d.xz + 1e-4), antiAz), 0.0);
    // Earth's shadow: a slate-blue band rising from the anti-sun horizon,
    // with the rose Belt of Venus glowing just above its edge
    float esh = exp(-pow(max(h, 0.0) / 0.05, 1.6)) * opp;
    col = mix(col, col * vec3(0.62, 0.7, 0.95), uTwilight * 0.55 * esh);
    col += uTwilight * vec3(0.36, 0.13, 0.22) * exp(-pow((h - 0.1) / 0.06, 2.0)) * (0.25 + 0.75 * opp * opp);
    col = mix(col, col * vec3(1.1, 0.9, 1.25), uTwilight * 0.35 * smoothstep(0.1, 0.6, hp));
  }
  if (uAurora > 0.0) col += texture2D(tAurora, gl_FragCoord.xy / uRes).rgb * uAurora * clearSky;
  // ---- moon: phase-lit disc with maria, halo through the air
  float mdot = max(dot(d, md), 0.0);
  if (uMoon > 0.0) {
    float mr = acos(min(mdot, 1.0)) / 0.0085;
    if (mr < 1.0) {
      vec3 tng = normalize(cross(md, vec3(0.0, 1.0, 0.0)));
      vec3 bit = cross(tng, md);
      vec2 mp = vec2(dot(d - md, tng), dot(d - md, bit)) / 0.0085;
      vec3 nrm = normalize(vec3(mp, sqrt(max(0.0, 1.0 - dot(mp, mp)))));
      float lit = clamp(dot(nrm, normalize(vec3(-0.55, 0.15, 0.8))) * 1.4 + 0.15, 0.0, 1.0);
      float maria = 0.72 + 0.28 * fbm3(mp * 3.0 + 3.0);
      col += vec3(1.0, 0.97, 0.9) * lit * maria * 2.6 * uMoon * smoothstep(1.0, 0.92, mr);
    }
    col += vec3(0.55, 0.68, 0.95) * (pow(mdot, 2500.0) * 0.3 + pow(mdot, 160.0) * 0.06 + pow(mdot, 10.0) * 0.012) * uMoon;
  }
  // ---- shooting stars; a meteor shower streams from one radiant
  float shoot = max(uShoot, uMeteors);
  if (shoot > 0.0) {
    vec2 sph = vec2(atan(d.z, d.x), asin(d.y));
    vec2 radiant = vec2(-1.9, 0.95);
    for (int s = 0; s < 6; s++) {
      float fs = float(s);
      if (fs > uMeteors * 5.0) break;
      float period = mix(4.3, 1.9, uMeteors) + fs * 0.37;
      float tt = uTime + fs * 13.1;
      float k = floor(tt / period) + fs * 101.0;
      if (h11(k * 3.7) < 0.35 - uMeteors * 0.3) continue;
      float ph = fract(tt / period) * period;
      vec2 s0 = vec2(h11(k) * 6.2831 - 3.1416, 0.35 + h11(k + 1.3) * 0.7);
      vec2 dir = normalize(vec2(h11(k + 2.1) - 0.5, -0.35 - h11(k + 5.0) * 0.4));
      if (uMeteors > 0.0 && fs > 0.0) { s0 = radiant + (vec2(h11(k + 4.4), h11(k + 7.7)) - 0.5) * vec2(1.6, 0.6); dir = normalize(s0 - radiant + vec2(0.0, -0.05)); }
      float life = 0.6 + h11(k + 9.0) * 0.5;
      if (ph < life) {
        vec2 head = s0 + dir * ph * 0.6;
        vec2 rel = sph - head;
        rel.x = mod(rel.x + 3.1416, 6.2832) - 3.1416;
        float along = dot(rel, -dir);
        float across = abs(rel.x * dir.y - rel.y * dir.x);
        float tail = smoothstep(0.2, 0.0, along) * step(0.0, along);
        float line = exp(-across * across * 2.5e5) * tail * sin(3.1416 * ph / life);
        vec3 mc = mix(vec3(0.85, 0.92, 1.0), vec3(0.7, 1.0, 0.8), h11(k + 3.3) * uMeteors);
        col += mc * line * 3.2 * shoot * clearSky;
        col += mc * exp(-dot(rel, rel) * 4e4) * 4.0 * sin(3.1416 * ph / life) * shoot * clearSky;
      }
    }
  }
  // ---- clouds
  vec2 cuv = d.xz / (hp + 0.09) * 0.9 + vec2(uTime * 0.008, uTime * 0.003);
  float n2, n;
  float density = cloudField(cuv, n2, n);
  density *= smoothstep(-0.02, 0.06, h) * (1.0 - uVolOn);
  float thick = smoothstep(0.4, 0.9, n);
  // low cloud takes the colour of the sky behind it in that direction (blue
  // opposite the sun, warm toward it), not one averaged horizon colour
  vec3 skyHere = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))), 0.45);
  vec3 cloudBase = mix(uZenith * 1.4, skyHere * 1.15, exp(-hp * 3.0));
  float billow = smoothstep(0.35, 0.85, n2);
  vec3 under = uCloudGlow * (0.25 + 1.1 * dome) * uCloudLight * (0.35 + 0.65 * billow) * (1.0 - 0.45 * thick);
  // by day the flat (reflection) clouds take the sun's light like the volumetric ones
  under += uSun * 0.008 * (0.5 + 0.5 * billow) * (1.0 - 0.6 * thick);
  vec3 cloud = cloudBase * (1.0 - thick * 0.6) + under;
  // rim light: edges facing the moon / low sun glow
  // the key light is the sun while it is up, the moon after dark (it used
  // the moon's direction by day: an orange rim glow from nowhere)
  bool sunKey = length(uSun) > 0.05;
  vec3 kd = sunKey ? sd : md;
  float kdot = max(dot(d, kd), 0.0);
  float keyAmt = sunKey ? min(0.6, length(uSun) * 0.06) : uMoon;
  if (keyAmt > 0.0 && density > 0.01) {
    vec2 toward = normalize(kd.xz + 1e-4) * 0.09;
    float n2b, nb;
    float dTow = cloudField(cuv + toward, n2b, nb);
    float rim = clamp((density - dTow) * 3.0 + 0.15, 0.0, 1.0);
    float near = pow(kdot, 3.0) * 0.8 + pow(kdot, 24.0) * 2.0 + 0.04;
    cloud += uRimCol * rim * near * keyAmt * (1.0 - thick * 0.5) * 0.5;
    cloud += uRimCol * pow(kdot, 60.0) * (1.0 - thick) * keyAmt * 0.8;
  }
  cloud += uSun * pow(sunAmt, 4.0) * (1.0 - thick) * 0.3;
  // fireworks colouring the cloud bases and haze
  float fwA = max(dot(d, normalize(uFwDir)), 0.0);
  cloud += uFw * (pow(fwA, 4.0) * 0.5 + 0.05) * (0.4 + thick);
  col += uFw * pow(fwA, 8.0) * 0.12 * exp(-hp * 2.0);
  if (uFlash > 0.0) {
    float fd = length(d.xz / (hp + 0.15) - uFlashPos);
    cloud += vec3(0.7, 0.75, 0.95) * uFlash * exp(-fd * 0.6) * (0.6 + thick);
    col += vec3(0.25, 0.27, 0.35) * uFlash * exp(-fd * 0.4);
  }
  col = mix(col, cloud, density * 0.92);
  // ---- rainbow around the anti-solar point, only where there is rain to light
  if (uRainbow > 0.0) {
    float deg = degrees(acos(clamp(dot(d, -sd), -1.0, 1.0)));
    float curtain = 0.45 + 0.55 * smoothstep(0.3, 0.7, fbm3(vec2(atan(d.z, d.x) * 3.0, h * 4.0) + 7.0));
    float vis = uRainbow * smoothstep(-0.01, 0.06, h) * curtain * smoothstep(0.75, 0.3, sd.y) * smoothstep(-0.03, 0.04, sd.y); // needs the sun up
    float dark = smoothstep(42.6, 43.6, deg) * (1.0 - smoothstep(49.6, 50.6, deg));
    col *= 1.0 - vis * 0.22 * dark;                                     // Alexander's dark band
    col += col * vis * 0.22 * smoothstep(20.0, 34.0, deg) * (1.0 - smoothstep(36.0, 41.0, deg)); // brighter inside
    // a rainbow is refracted sunlight on the rain: as bright as the sky it sits in, never a floor of its own
    float lum = dot(col, vec3(0.3)) * 1.25 + dot(uSunDisk, vec3(0.0012)) + 0.02;
    col += rainbow(deg) * vis * lum * 0.85 * (1.0 - density * 0.35);
  }
  col += vec3(0.5, 0.6, 0.85) * pow(mdot, 30.0) * uMoon * density * (1.0 - thick) * 0.25;
  // ---- high cirrus (~9 km): fibrous streaks combed by the jet stream, above
  // the cumulus. At low sun they catch the light first and last, glowing
  // toward the sun; at night they take the moon's silver.
  if (uCirrus > 0.0 && h > 0.07) {
    vec2 q = d.xz / (hp + 0.035) * 0.33 + vec2(uTime * 0.0035, uTime * 0.0012);
    // the patch mask first: most of the sky has no cirrus, so skip the rest there
    float patchy = smoothstep(0.42, 0.72, fbm3(q * 0.4 + 17.0)) * smoothstep(0.07, 0.32, hp);
    if (patchy > 0.002) {
      vec2 s = mat2(0.94, 0.34, -0.34, 0.94) * q;
      float warp = fbm3(s * vec2(0.9, 2.4) + 3.1);
      float fib = fbm3(vec2(s.x * 1.4, s.y * 4.5) + warp * 2.4);
      float c = smoothstep(0.52, 0.8, fib * 0.75 + warp * 0.25) * patchy * (1.0 - smoothstep(0.75, 1.0, hp) * 0.4) * uCirrus;
      vec3 lit = uSun * (0.22 + 1.5 * pow(sunAmt, 5.0) + 0.4 * pow(1.0 - hp, 3.0)) + uZenith * 1.3 + uHorizon * 0.2 + uRimCol * uMoon * 0.25;
      col = mix(col, lit, c * 0.38);
    }
  }

  // ======================================================================
  // Sky content layers. Each is a real phenomenon with its own place in the
  // sky and its own light; presets set how much of each to show.
  // ======================================================================
  float lum0 = dot(col, vec3(0.3, 0.59, 0.11));
  vec2 dxz = normalize(d.xz + 1e-5);
  float towardSun = max(dot(dxz, normalize(sd.xz + 1e-5)), 0.0);
  float azm = atan(d.z, d.x);
  // ---- distant cloud banks on the horizon: towering cumulus and anvils, far
  // out over the sea and the hills; lit tops toward the sun, cool shaded bases
  if (uBank > 0.0 && h > -0.03 && h < 0.3) {
    float prof = (0.018 + 0.12 * pow(fbm1(azm * 2.1 + 3.1), 1.7) + 0.05 * fbm1(azm * 7.3 + 8.4) + 0.025 * n1(azm * 22.0 + 1.3)) * uBank;
    float inside = smoothstep(prof + 0.002, prof - 0.012, h);
    if (inside > 0.001) {
      float bil = fbm3(vec2(azm * 16.0, h * 70.0) + vec2(uTime * 0.002, 0.0));
      float topK = clamp(h / max(prof, 1e-3), 0.0, 1.0);
      vec3 shade = mix(uZenith * 1.25, vec3(lum0) * 0.85, 0.45) + uCloudGlow * 0.5 * (1.0 - topK) + uRimCol * uMoon * 0.04;
      vec3 lit = uSun * (0.025 + 0.12 * pow(towardSun, 3.0)) * (0.25 + 0.75 * topK);
      vec3 bc = shade * (0.6 + 0.5 * bil) + lit * (0.5 + 0.7 * bil);
      bc += uSun * pow(towardSun, 10.0) * smoothstep(prof - 0.025, prof, h) * 0.06;   // silver edge against a low sun
      bc = mix(bc, col, 0.3 + 0.35 * (1.0 - topK) * smoothstep(0.0, -0.02, -h));      // veiled by the haze toward the base
      col = mix(col, bc, inside * clamp(0.7 + 0.3 * bil, 0.0, 1.0));
    }
  }
  // ---- rain shafts: grey curtains hanging from distant storm cells
  if (uShafts > 0.0 && h > -0.02 && h < 0.16) {
    float cell = smoothstep(0.52, 0.72, fbm1(azm * 4.5 + uTime * 0.004));
    float streak = 0.75 + 0.25 * sin(azm * 520.0 + h * 40.0 + n1(azm * 60.0 + h * 8.0) * 6.0);
    float sh = cell * streak * (1.0 - smoothstep(0.02, 0.16, h)) * uShafts;
    col = mix(col, vec3(lum0) * vec3(0.78, 0.82, 0.88), sh * 0.55);
  }
  // ---- altocumulus: a mackerel sky of small rounded cells, mid-level,
  // catching the sunset pink long after the ground is in shade
  if (uAlto > 0.0 && h > 0.05) {
    vec2 q = d.xz / (hp + 0.06) * 1.1 + vec2(uTime * 0.006, uTime * 0.002);
    float patchA = smoothstep(0.46, 0.74, fbm3(q * 0.2 + 31.0)) * smoothstep(0.06, 0.3, hp);
    if (patchA > 0.002) {
      vec2 g = q * vec2(3.0, 4.4) + vec2(fbm3(q * 0.7) * 2.6, fbm3(q * 0.7 + 5.0) * 1.4);
      float cell = (0.5 + 0.5 * sin(g.x)) * (0.5 + 0.5 * sin(g.y + sin(g.x * 0.5) * 1.5));
      float puff = smoothstep(0.22, 0.7, cell + (fbm3(q * 2.3) - 0.5) * 0.7);
      vec3 lit = uSun * (0.05 + 0.45 * pow(sunAmt, 3.0) + 0.12 * pow(1.0 - hp, 2.0)) + uZenith * 1.3 + uRimCol * uMoon * 0.15 + uCloudGlow * 0.3;
      vec3 sh = uZenith * 1.05 + uCloudGlow * 0.3 + vec3(lum0) * 0.2;
      col = mix(col, mix(sh, lit, puff), puff * patchA * uAlto * 0.6);
    }
  }
  // ---- contrails: aircraft drawing long lines high across the sky; fresh
  // and thin at the head, spreading and fading behind it
  if (uContrail > 0.0 && h > 0.03) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i);
      float yaw = fi * 2.17 + 0.6;
      vec3 n = normalize(vec3(cos(yaw), -0.28 + 0.22 * fi, sin(yaw)));
      vec3 u = normalize(cross(n, vec3(0.0, 1.0, 0.0)));
      vec3 v = cross(n, u);
      float along = atan(dot(d, v), dot(d, u));
      float head = mod(uTime * (0.006 + 0.002 * fi) + fi * 2.3, 6.2832) - 3.1416;
      float age = mod(head - along + 6.2832, 6.2832);
      if (age > 1.4) continue;
      float wdt = 0.0016 + age * 0.006;
      float dist = abs(dot(d, n));
      if (dist > wdt * 2.5) continue;
      float a = exp(-pow(dist / wdt, 2.0)) * (1.0 - age / 1.4) * smoothstep(0.0, 0.004, age) * (0.6 + 0.4 * fbm1(along * 40.0 + fi * 13.0));
      vec3 lit = uSun * (0.08 + 0.45 * pow(sunAmt, 4.0) + 0.2 * pow(1.0 - hp, 3.0)) + uZenith * 1.5;
      col = mix(col, max(lit, col), a * uContrail * smoothstep(0.03, 0.12, hp) * 0.42);
    }
  }
  // ---- planets and satellites: Venus low in the afterglow, Jupiter high in
  // the east; satellites sliding silently through the night
  if (uPlanets > 0.0 && h > 0.0) {
    vec3 venus = normalize(vec3(sd.x * 0.9, 0.22, sd.z * 0.9 + 0.2));
    if (sd.y > 0.2) venus = normalize(vec3(-0.7, 0.35, 0.3));
    vec3 jup = normalize(vec3(0.55, 0.62, -0.35));
    float pv = acos(min(dot(d, venus), 1.0)), pj = acos(min(dot(d, jup), 1.0));
    float pr = max(pix * 0.9, 0.00035);
    float vis = uPlanets * clearSky * (1.0 - smoothstep(0.1, 0.35, sd.y));
    col += vec3(1.0, 0.96, 0.86) * exp(-pv * pv / (pr * pr)) * 3.2 * vis + vec3(0.6, 0.55, 0.45) * exp(-pv * pv / (pr * pr * 30.0)) * 0.12 * vis;
    col += vec3(1.0, 0.93, 0.8) * exp(-pj * pj / (pr * pr)) * 1.6 * vis * uStars;
    for (int s = 0; s < 2; s++) {
      float fs = float(s);
      vec3 n = normalize(vec3(sin(fs * 2.4 + 0.5), 0.25, cos(fs * 2.4 + 0.5)));
      vec3 u = normalize(cross(n, vec3(0.0, 1.0, 0.0))), v = cross(n, u);
      float along = atan(dot(d, v), dot(d, u));
      float head = mod(uTime * 0.011 + fs * 3.0, 6.2832) - 3.1416;
      float dd = length(vec2(dot(d, n), mod(along - head + 3.1416, 6.2832) - 3.1416));
      float fade = smoothstep(-0.3, 0.6, head) * (1.0 - smoothstep(1.6, 2.6, head));
      col += vec3(0.95, 0.97, 1.0) * exp(-dd * dd / (pr * pr * 0.6)) * 0.9 * uPlanets * uStars * clearSky * fade;
    }
  }
  // ---- aircraft at night: a slow airliner with blinking navigation lights
  if (uPlanes > 0.0 && h > 0.02) {
    vec3 n = normalize(vec3(0.3, 0.92, -0.25));
    vec3 u = normalize(cross(n, vec3(1.0, 0.0, 0.0))), v = cross(n, u);
    float along = atan(dot(d, v), dot(d, u));
    float head = mod(uTime * 0.008, 6.2832) - 3.1416;
    float off = mod(along - head + 3.1416, 6.2832) - 3.1416;
    float pr = max(pix * 0.9, 0.0003);
    float dn = dot(d, n);
    float strobe = step(0.92, fract(uTime * 0.9));
    float beacon = 0.5 + 0.5 * step(0.5, fract(uTime * 0.6));
    col += vec3(1.0, 0.2, 0.15) * exp(-(dn * dn + off * off) / (pr * pr)) * 1.4 * beacon * uPlanes;
    col += vec3(1.0) * exp(-(dn * dn + (off - 0.0015) * (off - 0.0015)) / (pr * pr)) * 3.0 * strobe * uPlanes;
  }
  float cloudT = 1.0;
  if (uVolOn > 0.5 && h > 0.0) {
    vec4 cl = texture2D(tClouds, gl_FragCoord.xy / uRes);
    col = col * cl.a + cl.rgb;
    cloudT = cl.a;
  }
  // ---- crepuscular rays: shafts of light fanning out from a low sun through
  // the gaps, and their faint anticrepuscular echo converging opposite
  if (uRays > 0.0 && h > -0.02 && sd.y < 0.45 && length(uSun) > 0.05) {
    vec3 b1 = normalize(cross(sd, vec3(0.0, 1.0, 0.0))), b2 = cross(b1, sd);
    float ang = atan(dot(d, b2), dot(d, b1));
    float sepS = acos(clamp(dot(d, sd), -1.0, 1.0));
    // a few broad beams, not a starburst
    float fan = fbm1(ang * 3.2 + uTime * 0.006) * 0.75 + n1(ang * 8.5 + 3.0) * 0.25;
    float shafts = smoothstep(0.42, 0.86, fan);
    float low = 1.0 - smoothstep(0.08, 0.45, sd.y);
    float near = exp(-sepS * 1.5) * smoothstep(0.03, 0.16, sepS) * mix(1.0, 0.4, smoothstep(0.06, 0.5, h));
    float anti = exp(-(3.1416 - sepS) * 2.2) * 0.35;
    float hk = smoothstep(-0.02, 0.05, h), gapK = 0.3 + 0.7 * cloudT;
    // lit beams through the gaps, and the shadowed lanes between them
    col += uSun * shafts * (near + anti) * low * uRays * 0.032 * gapK * hk;
    col *= 1.0 - (1.0 - shafts) * near * low * uRays * 0.22 * hk;
  }
  // ---- ice halos: the 22-degree ring and sun dogs (parhelia) beside a low
  // winter sun; at night the same ring round the moon in thin cloud or fog
  if (uHalo > 0.0) {
    bool bySun = length(uSun) > 0.05;
    vec3 src = bySun ? sd : md;
    float srcI = bySun ? min(length(uSun), 8.0) * 0.06 : uMoon * 0.5;
    float ang = degrees(acos(clamp(dot(d, src), -1.0, 1.0)));
    float ring = exp(-pow((ang - 22.0) / 0.8, 2.0));
    vec3 disp = bySun ? mix(vec3(1.0, 0.45, 0.3), vec3(0.75, 0.85, 1.0), smoothstep(21.2, 23.2, ang))
                      : mix(vec3(0.95, 0.78, 0.68), vec3(0.8, 0.88, 1.0), smoothstep(21.2, 23.2, ang)) * 0.7;
    col += disp * ring * srcI * uHalo * 0.35 * (0.5 + 0.5 * smoothstep(-0.02, 0.1, h)) + col * smoothstep(22.0, 10.0, ang) * 0.04 * uHalo * float(!bySun);
    if (bySun) {
      float elS = asin(clamp(src.y, -1.0, 1.0)), el = asin(clamp(d.y, -1.0, 1.0));
      float dAz = abs(mod(atan(d.z, d.x) - atan(src.z, src.x) + 3.1416, 6.2832) - 3.1416);
      float tgt = radians(22.0) / max(cos(elS), 0.3);
      float dogs = exp(-pow((dAz - tgt) / 0.012, 2.0) - pow((el - elS) / 0.025, 2.0));
      vec3 dc = mix(vec3(1.0, 0.5, 0.3), vec3(0.8, 0.9, 1.0), smoothstep(tgt - 0.01, tgt + 0.02, dAz));
      col += dc * dogs * srcI * uHalo * 1.4 * (1.0 - smoothstep(0.15, 0.5, elS));
    }
  }
  if (h < 0.0) {
    vec3 hor = max(skyLUT(vec3(d.x, 0.002, d.z)) * uSkyGain, msUp) + uNightBase + uGlow * 0.15 * cityward * uPollution;
    col = mix(hor, hor * 0.45, 1.0 - smoothstep(-0.35, 0.0, h)); // matches the haze at the horizon
  }
  gl_FragColor = vec4(col * uBoost, 1.0);
}`;

export class Sky {
  constructor() {
    this.uniforms = {
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
      uGlow: { value: new THREE.Color() },
      uCloudGlow: { value: new THREE.Color() },
      uSun: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3() },
      uCover: { value: 0.7 }, uOvercast: { value: 0 },
      uCloudLight: { value: 1 },
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uFlashPos: { value: new THREE.Vector2() },
      uStars: { value: 0 },
      uBoost: { value: 1 },
      uVolOn: { value: 0 },
      tClouds: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uMoonDir: { value: new THREE.Vector3(0.55, 0.42, -0.35) },
      uMoon: { value: 0 },
      uMilky: { value: 0 },
      uShoot: { value: 0 },
      uRimCol: { value: new THREE.Color() },
      uFw: { value: new THREE.Color(0, 0, 0) },
      uFwDir: { value: new THREE.Vector3(1, 0.3, 0) },
      uAurora: { value: 0 },
      uRainbow: { value: 0 },
      uTwilight: { value: 0 },
      uCirrus: { value: 0 },
      uBank: { value: 0 }, uAlto: { value: 0 }, uRays: { value: 0 }, uContrail: { value: 0 }, uHalo: { value: 0 }, uPlanets: { value: 0 }, uShafts: { value: 0 }, uPlanes: { value: 0 },
      uMeteors: { value: 0 },
      uSunDisk: { value: new THREE.Vector3() },
      uNightBase: { value: new THREE.Vector3(0.002, 0.004, 0.011) },
      uPollution: { value: 1 },
      uSkyGain: { value: 1 },
      tSkyLUT: { value: null },
      tAurora: { value: null },
    };
    this.aurora = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
    this.auroraTemporal = new TemporalResolve(0.12);
    this.uniforms.tAurora.value = this.auroraTemporal.texture;
    this.auroraMat = new THREE.ShaderMaterial({
      uniforms: { uProjInv: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uTime: this.uniforms.uTime, uFrame: { value: 0 }, uJitter: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: AURORA_FRAG, depthTest: false, depthWrite: false,
    });
    this.auroraScene = new THREE.Scene();
    this.auroraScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.auroraMat));
    // sky-view LUT: the physical atmosphere, re-rendered only when the sun,
    // moon or haze change
    this.lut = new THREE.WebGLRenderTarget(256, 128, { type: THREE.HalfFloatType, depthBuffer: false });
    this.lut.texture.wrapS = THREE.RepeatWrapping;
    this.lutMat = new THREE.ShaderMaterial({
      uniforms: { uSunDir: { value: new THREE.Vector3() }, uMoonDir: { value: new THREE.Vector3() }, uSunI: { value: 20 }, uMoonI: { value: 0 }, uTurb: { value: 1 }, uMieG: { value: 0.76 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: LUT_FRAG, depthTest: false, depthWrite: false,
    });
    this.lutScene = new THREE.Scene();
    this.lutScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.lutMat));
    this.lutCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.uniforms.tSkyLUT.value = this.lut.texture;
    this.lutKey = '';
    this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: true });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), this.material);
    this.mesh.scale.setScalar(9000);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.name = 'sky';
    this.flash = 0;
    this.nextFlash = 14;
    this.flashSeq = [];
  }

  apply(a) {
    const u = this.uniforms;
    u.uZenith.value.setRGB(...a.zenith);
    u.uHorizon.value.setRGB(...a.horizon);
    u.uGlow.value.setRGB(...a.glow);
    // city light under the cloud deck only after dark (by day it turned every cloud - and its reflection - salmon)
    { const lo = a.lightsOn ?? 0, k = 0.12 + 0.88 * lo * lo; u.uCloudGlow.value.setRGB(a.glow[0] * k, a.glow[1] * k, a.glow[2] * k); }
    u.uSun.value.setRGB(...a.sun);
    u.uSunDir.value.set(...a.sunDir).normalize();
    u.uCover.value = a.cloudCover;
    u.uOvercast.value = a.overcast ?? 0;
    u.uCloudLight.value = a.cloudLight;
    u.uStars.value = a.stars;
    u.uMoon.value = a.moon ?? 0;
    u.uMilky.value = a.milky ?? 0;
    u.uShoot.value = a.shoot ?? 0;
    u.uMoonDir.value.set(...(a.moonDir || [0.5, 0.4, -0.3])).normalize();
    u.uRimCol.value.setRGB(...(a.rimCol || [0.6, 0.65, 0.8]));
    u.uAurora.value = a.aurora ?? 0;
    u.uRainbow.value = a.rainbow ?? 0;
    u.uTwilight.value = a.twilight ?? 0;
    u.uCirrus.value = a.cirrus ?? 0;
    for (const k of ['Bank', 'Alto', 'Rays', 'Contrail', 'Halo', 'Planets', 'Shafts', 'Planes']) u[`u${k}`].value = a[k[0].toLowerCase() + k.slice(1)] ?? 0;
    u.uMeteors.value = a.meteors ?? 0;
    u.uSunDisk.value.set(...(a.sunDisk || [0, 0, 0]));
    u.uNightBase.value.set(...(a.nightBase || [0.002, 0.004, 0.011]));
    u.uPollution.value = a.pollution ?? 1;
    u.uSkyGain.value = a.skyGain ?? 1;
    const L = this.lutMat.uniforms;
    L.uSunDir.value.set(...a.sunDir).normalize();
    L.uMoonDir.value.set(...(a.moonDir || [0.5, 0.4, -0.3])).normalize();
    L.uSunI.value = a.sunI ?? 20;
    L.uMoonI.value = (a.moon ?? 0) * 0.012 * 20;
    L.uTurb.value = a.turbidity ?? 1;
    L.uMieG.value = a.mieG ?? 0.76;
  }

  setSize(w, h) {
    this.aurora.setSize(Math.max(8, Math.floor(w / 2)), Math.max(8, Math.floor(h / 2)));
    this.auroraTemporal.setSize(this.aurora.width, this.aurora.height, w, h);
  }

  renderAurora(renderer, camera) {
    if (this.uniforms.uAurora.value <= 0.001) return;
    const u = this.auroraMat.uniforms;
    u.uJitter.value.copy(this.auroraTemporal.nextJitter(this.aurora.width, this.aurora.height));
    u.uFrame.value = (u.uFrame.value + 1) % 4096;
    u.uProjInv.value.copy(camera.projectionMatrixInverse);
    u.uCamWorld.value.copy(camera.matrixWorld);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.aurora);
    renderer.render(this.auroraScene, this.lutCam);
    renderer.setRenderTarget(prev);
    this.auroraTemporal.resolve(renderer, camera, this.aurora.texture);
    this.uniforms.tAurora.value = this.auroraTemporal.texture;
  }

  // re-render the atmosphere LUT if the light sources or haze changed
  renderLUT(renderer) {
    const L = this.lutMat.uniforms;
    const key = [L.uSunDir.value.toArray().map((v) => v.toFixed(3)), L.uMoonDir.value.toArray().map((v) => v.toFixed(3)), L.uSunI.value.toFixed(2), L.uMoonI.value.toFixed(3), L.uTurb.value.toFixed(2)].join('|');
    if (key === this.lutKey) return false;
    this.lutKey = key;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.lut);
    renderer.render(this.lutScene, this.lutCam);
    renderer.setRenderTarget(prev);
    return true;
  }

  // Lightning: short multi-pulse flashes at random intervals.
  update(t, dt, lightningAmount, rand) {
    this.uniforms.uTime.value = t;
    if (lightningAmount > 0.5) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.nextFlash = 18 + rand() * 34;
        const pulses = 1 + Math.floor(rand() * 3);
        let at = 0;
        this.flashSeq = [];
        for (let k = 0; k < pulses; k++) { this.flashSeq.push({ at, dur: 0.06 + rand() * 0.1, amp: 0.6 + rand() * 0.8 }); at += 0.1 + rand() * 0.25; }
        this.flashT = 0;
        this.thunder = true;
        const az = rand() * Math.PI * 2;
        this.uniforms.uFlashPos.value.set(Math.cos(az) * 3, Math.sin(az) * 3);
      }
    }
    let f = 0;
    if (this.flashSeq.length) {
      this.flashT += dt;
      for (const p of this.flashSeq) {
        const x = this.flashT - p.at;
        if (x > 0 && x < p.dur * 3) f = Math.max(f, p.amp * Math.exp(-x / p.dur));
      }
      if (this.flashT > 2) this.flashSeq = [];
    }
    this.flash = f * lightningAmount;
    this.uniforms.uFlash.value = this.flash;
  }
}

// Environment for PBR reflections: the sky plus a ring of distant lit city
// along the horizon, so glass and car paint reflect a believable city.
// The helper scene (sky dome, lit skyline ring, ground) and the PMREM
// generator are built once and reused: a rebuild (every few seconds as the
// light changes) only re-renders the probe, with no canvas redraw, texture
// upload or material allocation.
const envCache = new WeakMap();
function envScene(renderer, sky) {
  const hit = envCache.get(renderer);
  if (hit && hit.sky === sky) return hit;
  const scene = new THREE.Scene();
  const s = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), sky.material.clone());
  s.material.uniforms = sky.uniforms;
  s.material.depthTest = false;
  scene.add(s);
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 2048, 128);
  let x = 0;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  while (x < 2048) {
    const w = 10 + rnd() * 40, h = 20 + Math.pow(rnd(), 2) * 100;
    const cityward = Math.cos((x / 2048) * Math.PI * 2) * -0.5 + 0.5;
    if (rnd() < 0.3 + cityward * 0.7) {
      ctx.fillStyle = '#07080a';
      ctx.fillRect(x, 128 - h, w, h);
      for (let yy = 128 - h + 3; yy < 126; yy += 4) for (let xx = x + 2; xx < x + w - 2; xx += 3) {
        if (rnd() < 0.35) { ctx.fillStyle = rnd() < 0.7 ? '#ffcf8a' : '#cfe6ff'; ctx.fillRect(xx, yy, 1.5, 1.5); }
      }
    }
    x += w + rnd() * 6;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(60, 60, 8, 64, 1, true), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, color: new THREE.Color(2.2, 2.2, 2.2), depthTest: false }));
  ring.position.y = 3.6;
  scene.add(ring);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 32), new THREE.MeshBasicMaterial({ color: 0x020203, depthTest: false }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.4;
  scene.add(ground);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const C = { sky, scene, pmrem };
  envCache.set(renderer, C);
  return C;
}

export function buildEnvironment(renderer, sky) {
  const { scene, pmrem } = envScene(renderer, sky);
  const U = sky.uniforms;
  const keep = { vol: U.uVolOn.value, stars: U.uStars.value, milky: U.uMilky.value, disk: U.uSunDisk.value.clone() };
  U.uVolOn.value = 0; U.uStars.value = 0; U.uMilky.value = 0; U.uSunDisk.value.multiplyScalar(0.02);
  U.uBoost.value = 2.6;
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 200);
  U.uBoost.value = 1;
  U.uVolOn.value = keep.vol; U.uStars.value = keep.stars; U.uMilky.value = keep.milky; U.uSunDisk.value.copy(keep.disk);
  return rt;
}
