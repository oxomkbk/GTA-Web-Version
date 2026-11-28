// Deterministic random + shared GLSL helpers. Every procedural decision in the
// city flows from seeded generators so the world is identical on every load.

export function mulberry32(seed) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rand.range = (a, b) => a + rand() * (b - a);
  rand.int = (a, b) => Math.floor(a + rand() * (b - a + 1));
  rand.pick = (list) => list[Math.floor(rand() * list.length)];
  rand.chance = (p) => rand() < p;
  rand.weighted = (entries) => {
    let total = 0;
    for (const [, w] of entries) total += w;
    let r = rand() * total;
    for (const [value, w] of entries) { r -= w; if (r <= 0) return value; }
    return entries[entries.length - 1][0];
  };
  return rand;
}

export function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Shared GLSL noise library injected into multiple materials.
export const GLSL_NOISE = /* glsl */`
float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 h22(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1,0)), u.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), u.x), u.y);
}
float fbm3(vec2 p){ float n = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ n += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return n / 0.875; }
float fbm5(vec2 p){ float n = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ n += a * vnoise(p); p = p * 2.01 + 11.7; a *= 0.5; } return n / 0.96875; }
// Anti-aliased box mask: 1 inside [lo,hi] on both axes, filtered by screen footprint.
float aaBox(vec2 p, vec2 lo, vec2 hi, vec2 w){
  vec2 a = smoothstep(lo - w, lo + w, p) * (1.0 - smoothstep(hi - w, hi + w, p));
  return a.x * a.y;
}
float aaStep(float edge, float x, float w){ return smoothstep(edge - w, edge + w, x); }
`;
