import * as THREE from 'three';

// ---------------------------------------------------------------------------
// "Clustered-lite" city lighting.
// A real city at night is lit by thousands of small sources. Forward rendering
// cannot afford thousands of THREE lights, so every frame the CPU picks the K
// most relevant street lamps and vehicle lights around the camera, converts
// them to view space and feeds them to every PBR material through the same
// RE_Direct() path three.js uses for its own lights. Lights fade out at the edge
// of the selection radius so nothing pops.
// ---------------------------------------------------------------------------

export const MAX_LAMPS = 28;
export const MAX_DYN = 24;

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const _pm = new THREE.Matrix4(), _fr = new THREE.Frustum(), _sp = new THREE.Sphere();

export class CityLights {
  constructor() {
    this.uniforms = {
      uLampPos: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector4()) },
      uLampCol: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector3()) },
      uLampCount: { value: 0 },
      uDynPos: { value: Array.from({ length: MAX_DYN }, () => new THREE.Vector4()) },
      uDynDir: { value: Array.from({ length: MAX_DYN }, () => new THREE.Vector4()) },
      uDynCol: { value: Array.from({ length: MAX_DYN }, () => new THREE.Vector3()) },
      uDynCount: { value: 0 },
      uLampScale: { value: 1 },
    };
    this.maxLamps = MAX_LAMPS;
    this.maxDyn = MAX_DYN;
    this.lampScratch = [];
    this.dynScratch = [];
  }

  setBudget(lamps, dyn) {
    this.maxLamps = Math.min(MAX_LAMPS, lamps);
    this.maxDyn = Math.min(MAX_DYN, dyn);
  }

  // lamps: [{x,y,z,color:[r,g,b],intensity}]  dyn: [{pos:Vector3, dir:Vector3|null, cos, color, intensity}]
  update(camera, lamps, dyn, time) {
    const u = this.uniforms;
    const cam = camera.position;
    camera.getWorldDirection(_d);
    const view = camera.matrixWorldInverse;

    // only lights whose reach overlaps the view can light a visible pixel;
    // with the lamps off (day, golden hour) the loop is skipped entirely
    _pm.multiplyMatrices(camera.projectionMatrix, view);
    _fr.setFromProjectionMatrix(_pm);
    const lampsOn = u.uLampScale.value > 0.01;
    // --- lamps: score by distance, penalise lamps behind the camera
    const scored = this.lampScratch;
    scored.length = 0;
    for (let i = 0; lampsOn && i < lamps.length; i++) {
      const l = lamps[i];
      if (!l.intensity) continue;
      _sp.center.set(l.x, l.y, l.z); _sp.radius = 38;
      if (!_fr.intersectsSphere(_sp)) continue;
      const dx = l.x - cam.x, dy = l.y - cam.y, dz = l.z - cam.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist > 420) continue;
      const facing = (dx * _d.x + dy * _d.y + dz * _d.z) / (dist + 1e-3);
      scored.push({ l, s: dist * (facing < -0.2 ? 1.8 : 1) });
    }
    scored.sort((a, b) => a.s - b.s);
    const n = Math.min(this.maxLamps, scored.length);
    const edge = n ? scored[n - 1].s : 1;
    for (let i = 0; i < n; i++) {
      const { l, s } = scored[i];
      const fade = n < this.maxLamps ? 1 : 1 - THREE.MathUtils.smoothstep(s, edge * 0.72, edge);
      _v.set(l.x, l.y, l.z).applyMatrix4(view);
      u.uLampPos.value[i].set(_v.x, _v.y, _v.z, l.intensity * fade);
      u.uLampCol.value[i].set(l.color[0], l.color[1], l.color[2]);
    }
    u.uLampCount.value = n;

    // --- dynamic lights (headlights, searchlights)
    const ds = this.dynScratch;
    ds.length = 0;
    for (let i = 0; i < dyn.length; i++) {
      const d = dyn[i];
      if (!(d.intensity > 1e-3)) continue;
      _sp.center.copy(d.pos); _sp.radius = d.cos < -2.5 ? 900 : d.cos < -1 ? 9 : (d.cos > 0.965 ? 420 : 70);
      if (!_fr.intersectsSphere(_sp)) continue;
      const dist = d.pos.distanceTo(cam);
      if (dist > 300 && !(d.priority > 2)) continue;
      _v.subVectors(d.pos, cam);
      const facing = _v.dot(_d) / (dist + 1e-3);
      ds.push({ d, s: dist * (facing < -0.3 ? 1.7 : 1) / (d.priority || 1) });
    }
    ds.sort((a, b) => a.s - b.s);
    const m = Math.min(this.maxDyn, ds.length);
    const dedge = m ? ds[m - 1].s : 1;
    for (let i = 0; i < m; i++) {
      const { d, s } = ds[i];
      const fade = m < this.maxDyn ? 1 : 1 - THREE.MathUtils.smoothstep(s, dedge * 0.7, dedge);
      _v.copy(d.pos).applyMatrix4(view);
      u.uDynPos.value[i].set(_v.x, _v.y, _v.z, d.intensity * fade);
      if (d.dir) {
        _v.copy(d.dir).transformDirection(view);
        u.uDynDir.value[i].set(_v.x, _v.y, _v.z, d.cos);
      } else u.uDynDir.value[i].set(0, -1, 0, d.cos < -2.5 ? -3 : -2);
      u.uDynCol.value[i].set(d.color[0], d.color[1], d.color[2]);
    }
    u.uDynCount.value = m;
  }
}

export const CITY_LIGHTS_PARS = /* glsl */`
#define MAX_LAMPS ${MAX_LAMPS}
#define MAX_DYN ${MAX_DYN}
uniform vec4 uLampPos[MAX_LAMPS];
uniform vec3 uLampCol[MAX_LAMPS];
uniform int uLampCount;
uniform vec4 uDynPos[MAX_DYN];
uniform vec4 uDynDir[MAX_DYN];
uniform vec3 uDynCol[MAX_DYN];
uniform int uDynCount;
uniform float uLampScale;
`;

// Inserted after <lights_fragment_maps>; uses three's RE_Direct so specular,
// clearcoat and energy conservation stay consistent with built-in lights.
export const CITY_LIGHTS_LOOP = /* glsl */`
{
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  IncidentLight cl;
  cl.visible = true;
  for (int i = 0; i < MAX_LAMPS; i++) {
    if (i >= uLampCount) break;
    vec3 lv = uLampPos[i].xyz - geometryPosition;
    float d = length(lv);
    if (d > 38.0) continue;
    cl.direction = lv / d;
    // street lamps throw light downward with a soft cut-off above the horizon;
    // a negative intensity marks an omnidirectional source (neon signs)
    float lw = uLampPos[i].w;
    float shape = lw < 0.0 ? 1.0 : 0.08 + 0.92 * smoothstep(-0.05, 0.55, dot(cl.direction, upV));
    cl.color = uLampCol[i] * (abs(lw) * uLampScale * shape * getDistanceAttenuation(d, 38.0, 2.0));
    RE_Direct(cl, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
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
    RE_Direct(cl, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
}
`;

export function injectCityLights(shader, lights) {
  Object.assign(shader.uniforms, lights.uniforms);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
    .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
}

// Wrap a standard/physical material so it receives the city light rig.
export function litMaterial(material, lights, extra) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    injectCityLights(shader, lights);
    if (prev) prev.call(material, shader, renderer);
    if (extra) extra(shader);
  };
  const key = material.customProgramCacheKey?.() || '';
  material.customProgramCacheKey = () => key + '|citylit' + (extra ? extra.toString().length : 0);
  return material;
}

// ---------------------------------------------------------------------------
// Height fog: replaces three's fog chunks globally. Exponential fog whose
// density decays with altitude, integrated analytically along the view ray, so
// streets drown in wet haze while aerial shots stay crisp above the murk.
// ---------------------------------------------------------------------------
// Shared by every fogged program: the sky-view LUT (so haze takes the colour
// of the sky behind it in every direction) and the low sun's glow in the air.
export const fogShared = {
  fogSkyLUT: { value: null },
  fogSkyK: { value: 0 },
  fogSunDir: { value: new THREE.Vector3(0, 1, 0) },
  fogSunCol: { value: new THREE.Vector3() },
  fogHaze: { value: 1 },
};

export function installHeightFog() {
  const C = THREE.ShaderChunk;
  // every program that clones fog uniforms (built-in materials and the custom
  // shaders that clone UniformsLib.fog) also gets the shared sky-fog uniforms
  const U = THREE.UniformsUtils;
  if (!U.__skyFog) {
    const clone = U.clone;
    U.clone = (src) => { const out = clone(src); if (out && 'fogDensity' in out) Object.assign(out, fogShared); return out; };
    U.__skyFog = true;
  }
  C.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif`;
  C.fog_vertex = /* glsl */`
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz);
#endif`;
  C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  uniform sampler2D fogSkyLUT;
  uniform float fogSkyK;
  uniform vec3 fogSunDir, fogSunCol;
  uniform float fogHaze;
  vec3 fogLUT(float az, float v) { return texture2D(fogSkyLUT, vec2(az, v)).rgb; }
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  C.fog_fragment = /* glsl */`
#ifdef USE_FOG
  #ifdef FOG_EXP2
    vec3 fogRay = vFogWorld - cameraPosition;
    float fogDist = length(fogRay);
    float fb = 0.0115;
    float fh = max(cameraPosition.y, 0.0);
    float fdy = fogRay.y;
    float fInt = exp(-fb * fh) * (abs(fdy) > 0.01 ? (1.0 - exp(-fb * fdy)) / (fb * fdy) : 1.0);
    float fogFactor = 1.0 - exp(-fogDensity * fogDist * (0.1 + 0.9 * fInt));
    // aerial perspective: whatever the altitude, kilometres of air fade the
    // far world into the haze (no dark silhouettes against a bright horizon)
    float haze = 0.85 * fogHaze * (1.0 - exp(-pow(fogDist * 0.00026 * fogHaze, 1.6)));
    fogFactor = clamp(max(fogFactor, haze), 0.0, 1.0);
    // the haze is the sky seen through air: in each direction it takes the
    // hue of the horizon behind it (gold toward a low sun, rose and violet
    // away from it), keeping the overall level of fogColor
    vec3 fogC = fogColor;
    if (fogSkyK > 0.0) {
      vec3 fdir = fogRay / max(fogDist, 1e-3);
      float az = atan(fdir.z, fdir.x) / 6.2831853 + 0.5;
      float fv = 0.5 + 0.5 * sqrt(clamp(fdir.y, 0.006, 0.25) / 1.5707963);
      vec3 here = fogLUT(az, fv);
      vec3 avg = (fogLUT(az + 0.25, fv) + fogLUT(az + 0.5, fv) + fogLUT(az + 0.75, fv) + here) * 0.25;
      vec3 ratio = clamp(here / max(avg, vec3(1e-5)), vec3(0.45), vec3(2.8));
      fogC *= mix(vec3(1.0), ratio, fogSkyK);
      // forward scattering: the air between you and a low sun glows
      float mu = max(dot(fdir, fogSunDir), 0.0);
      fogC += fogSunCol * (pow(mu, 6.0) * 0.12 + pow(mu, 40.0) * 0.9) * fogSkyK;
    }
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    vec3 fogC = fogColor;
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogC, fogFactor );
#endif`;
}
