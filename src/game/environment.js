import { ATMOSPHERES } from '../world/sky.js';
import { mulberry32 } from '../core/util.js';

// ----------------------------------------------------------------------------
// Living environment: continuous time of day + a weather simulation.
// The sky, sun, moon, fog, clouds, lights, wet roads and rain are all derived
// from (clock, weather state, wetness) every frame. Rain soaks the streets
// gradually; after it stops they keep shining and dry over several minutes.
// ----------------------------------------------------------------------------

export const WEATHER = {
  clear: { label: 'Clear', cloud: 0.22, rain: 0, fog: 0, storm: 0 },
  cloudy: { label: 'Cloudy', cloud: 0.62, rain: 0, fog: 0.1, storm: 0 },
  rain: { label: 'Rain', cloud: 0.7, rain: 0.55, fog: 0.25, storm: 0 },
  storm: { label: 'Thunderstorm', cloud: 0.7, rain: 1.0, fog: 0.3, storm: 1 },
  fog: { label: 'Sea fog', cloud: 0.45, rain: 0, fog: 1.0, storm: 0 },
  scattered: { label: 'Scattered clouds', cloud: 0.5, rain: 0, fog: 0.05, storm: 0 },
  crystal: { label: 'Crystal clear', cloud: 0.04, rain: 0, fog: 0, storm: 0 },
  lightsnow: { label: 'Light snow', cloud: 0.42, rain: 0, fog: 0.15, storm: 0, snow: 0.45, wind: 0.15 },
  snow: { label: 'Snowfall', cloud: 0.66, rain: 0, fog: 0.3, storm: 0, snow: 0.85, wind: 0.25 },
  blizzard: { label: 'Blizzard', cloud: 0.86, rain: 0, fog: 0.9, storm: 0, snow: 1.0, wind: 1.0 },
};

// Sky presets: coherent atmospheric conditions (time + weather + sky phenomena).
// 'dynamic' lets the clock and weather run and lets phenomena arise naturally.
export const SKY_PRESETS = {
  dynamic: { label: 'Living sky', sub: 'Time and weather run free', icon: '◐' },
  clearDay: { label: 'Clear Afternoon', sub: 'Blue sky, white cloud, a bright bay', icon: '☼', hour: 14.3, weather: 'scattered', turbidity: 1.5, aerial: 0.85, fx: { balloons: 0.7, motes: 0.25, bank: 0.5, alto: 0.0, rays: 0.25, contrail: 0.9, birds: 1.0, cirrus: 0.6, milky: 0, stars: 0, moon: 0 } },
  golden: { label: 'Golden Hour', sub: 'Low warm sun, long shadows', icon: '☀', hour: 18.42, weather: 'scattered', turbidity: 1.7, mieG: 0.86, aerial: 0.55, haze: 0.3, fx: { balloons: 1.0, motes: 1.0, seaMist: 0.3, bank: 0.85, alto: 0.35, rays: 0.9, contrail: 0.7, birds: 1.0, cirrus: 0.85, milky: 0, stars: 0 } },
  sunset: { label: 'Dramatic Sunset', sub: 'Fire-lit cloud decks', icon: '◒', hour: 18.78, weather: 'scattered', turbidity: 2.0, mieG: 0.86, aerial: 0.5, haze: 0.3, fx: { balloons: 0.45, motes: 0.8, lanterns: 0.25, seaMist: 0.25, bank: 1.0, alto: 0.85, rays: 1.0, contrail: 0.45, birds: 0.8, cirrus: 1.0 } },
  morning: { label: 'Golden Morning', sub: 'Sunrise over the bay, soft haze', icon: '◑', hour: 18.55, weather: 'scattered', sunAz: 'east', turbidity: 2.4, mieG: 0.84, morning: true, aerial: 0.7, haze: 0.4, fx: { balloons: 1.0, motes: 0.9, seaMist: 1.0, bank: 0.7, alto: 0.3, rays: 0.75, contrail: 0.5, birds: 1.0, cirrus: 0.75, milky: 0, stars: 0 } },
  twilight: { label: 'Romantic Twilight', sub: 'Belt of Venus, violet sky', icon: '◓', hour: 19.08, weather: 'scattered', turbidity: 1.1, aerial: 0.65, fx: { lanterns: 0.75, fireflies: 0.7, balloons: 0.3, seaMist: 0.2, bank: 0.75, alto: 0.65, planets: 1.0, contrail: 0.6, birds: 0.4, cirrus: 0.9, twilight: 1 } },
  rainbow: { label: 'Rainbow after Rain', sub: 'Showers pass, the sun returns', icon: '⌒', hour: 18.05, weather: 'scattered', wet: true, turbidity: 0.9, aerial: 0.7, haze: 0.55, fx: { balloons: 0.6, motes: 0.6, bank: 1.0, shafts: 0.7, rays: 0.7, birds: 1.0, contrail: 0.3, cirrus: 0.45, rainbow: 1 } },
  starry: { label: 'Deep Space Night', sub: 'Moonless sky, the Milky Way and meteors', icon: '✦', hour: 23.6, weather: 'crystal', pollution: 0.18, aerial: 0.8, fx: { lanterns: 0.35, fireflies: 1.0, seaMist: 0.15, planets: 1.0, planes: 0.5, bank: 0.2, cirrus: 0, meteors: 1, milky: 1.6, moon: 0, stars: 1.5 } },
  aurora: { label: 'Aurora Night', sub: 'Curtains of light across the north', icon: '≋', hour: 22.7, weather: 'crystal', pollution: 0.3, aerial: 0.8, fx: { lanterns: 0.3, fireflies: 0.3, seaMist: 0.2, planets: 0.8, bank: 0.3, planes: 0.3, cirrus: 0.12, aurora: 1, moon: 0.25, milky: 1.1, stars: 1.2 } },
  fog: { label: 'Moonlit Sea Fog', sub: 'Soft haze, halos round the lamps', icon: '☁', hour: 22.2, weather: 'fog', fx: { lanterns: 0.45, halo: 1.0, planes: 0.2, bank: 0.0, cirrus: 0, moon: 1.3 } },
  winterNight: { label: 'Romantic Winter Night', sub: 'Gentle snow, warm streetlights', icon: '❄', hour: 22.4, weather: 'lightsnow', snowy: true, aerial: 0.85, haze: 0.3, fx: { lanterns: 0.7, seaMist: 0.35, halo: 0.6, planets: 0.6, bank: 0.25, cirrus: 0.25, moon: 0.6, stars: 0.4 } },
  snowFestival: { label: 'Snowfall Festival', sub: 'Dense snow, lanterns and a light show', icon: '✻', hour: 21.6, weather: 'snow', snowy: true, festival: true, haze: 0.5, fx: { lanterns: 1.0, bank: 0.0, planes: 0.0, cirrus: 0 } },
  snowyAurora: { label: 'Snowy Aurora Night', sub: 'Stars, aurora and drifting flakes', icon: '❅', hour: 23.2, weather: 'lightsnow', snowy: true, pollution: 0.3, haze: 0.3, fx: { lanterns: 0.4, seaMist: 0.25, halo: 0.35, planets: 0.6, bank: 0.2, cirrus: 0.1, aurora: 0.85, stars: 1.2, milky: 0.8, moon: 0.4 } },
  winterSunset: { label: 'Golden Winter Sunset', sub: 'Low gold sun over white rooftops', icon: '❆', hour: 18.6, weather: 'lightsnow', snowy: true, turbidity: 1.9, mieG: 0.86, haze: 0.3, aerial: 0.55, fx: { balloons: 0.5, motes: 0.5, lanterns: 0.15, seaMist: 0.4, halo: 1.0, bank: 0.65, alto: 0.4, rays: 0.7, birds: 0.5, cirrus: 0.8, milky: 0, stars: 0 } },
  blizzard: { label: 'Cinematic Blizzard', sub: 'Driving snow, the city fades away', icon: '☃', hour: 20.6, weather: 'blizzard', snowy: true, fx: { bank: 0.0, planes: 0.0, birds: 0.0, cirrus: 0 } },
  storm: { label: 'Cinematic Storm', sub: 'Towering clouds and lightning', icon: 'ϟ', hour: 17.6, weather: 'storm', turbidity: 4, stormy: true, fx: { bank: 1.0, shafts: 1.0, birds: 0.0, contrail: 0.0, rays: 0.4, cirrus: 0 } },
};
const FX0 = { aurora: 0, rainbow: 0, meteors: 0, twilight: 0, milky: 1, moon: 1, stars: 1, cirrus: 0.4, bank: 0.55, alto: 0.15, rays: 0.5, contrail: 0.4, halo: 0, planets: 0.8, shafts: 0, planes: 0.6, birds: 0.8, seaMist: 0, lanterns: 0, balloons: 0, fireflies: 0, motes: 0 };

const lerp = (a, b, t) => a + (b - a) * t;
// ---- physical atmosphere (CPU twin of the sky shader's LUT pass)
const SKY_GAIN = 0.55;
const PR = 6360e3, AR = 6420e3, HR = 8000, HM = 1200;
const BR = [5.8e-6, 13.5e-6, 33.1e-6], BO = [0.65e-6, 1.88e-6, 0.085e-6];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function raySphere(o, d, r) {
  const b = o[0] * d[0] + o[1] * d[1] + o[2] * d[2], c = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - r * r, h = b * b - c;
  if (h < 0) return [-1, -1];
  const s = Math.sqrt(h);
  return [-b - s, -b + s];
}
function opticalDepth(o, l) {
  const t = raySphere(o, l, AR)[1], M = 8, dl = t / M;
  let r = 0, m = 0;
  for (let j = 0; j < M; j++) {
    const y = [o[0] + l[0] * (j + 0.5) * dl, o[1] + l[1] * (j + 0.5) * dl, o[2] + l[2] * (j + 0.5) * dl];
    const hy = Math.hypot(y[0], y[1], y[2]) - PR;
    r += Math.exp(-hy / HR) * dl; m += Math.exp(-hy / HM) * dl;
  }
  return [r, m];
}
// sun colour reaching the ground (normalised so the overhead sun is ~white)
function transmittance(l, turb) {
  const [r, m] = opticalDepth([0, PR + 2, 0], l);
  return [0, 1, 2].map((i) => Math.exp(-(BR[i] * r + 21e-6 * turb * 1.1 * m + BO[i] * r * 2.4)) * 1.35);
}
function scatterJS(d, l, turb, g) {
  const o = [0, PR + 2, 0];
  let tMax = raySphere(o, d, AR)[1];
  const gr = raySphere(o, d, PR)[0];
  if (gr > 0) tMax = Math.min(tMax, gr);
  const N = 12, ds = tMax / N, bm = 21e-6 * turb;
  const mu = d[0] * l[0] + d[1] * l[1] + d[2] * l[2];
  const pR = 3 / (16 * Math.PI) * (1 + mu * mu);
  const pM = 3 / (8 * Math.PI) * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * Math.pow(1 + g * g - 2 * g * mu, 1.5));
  const sR = [0, 0, 0], sM = [0, 0, 0];
  let odR = 0, odM = 0;
  for (let i = 0; i < N; i++) {
    const x = [o[0] + d[0] * (i + 0.5) * ds, o[1] + d[1] * (i + 0.5) * ds, o[2] + d[2] * (i + 0.5) * ds];
    const hgt = Math.hypot(x[0], x[1], x[2]) - PR;
    const hr = Math.exp(-hgt / HR) * ds, hm = Math.exp(-hgt / HM) * ds;
    odR += hr; odM += hm;
    if (raySphere(x, l, PR)[0] > 0) continue;
    const [lR, lM] = opticalDepth(x, l);
    for (let k = 0; k < 3; k++) {
      const att = Math.exp(-(BR[k] * (odR + lR) + bm * 1.1 * (odM + lM) + BO[k] * (odR + lR) * 2.4));
      sR[k] += att * hr; sM[k] += att * hm;
    }
  }
  return [0, 1, 2].map((k) => sR[k] * BR[k] * pR + sM[k] * bm * pM);
}
const sd0y = (a) => (a.sunDir ? a.sunDir[1] : -1);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ss = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

function mixAtmo(A, B, t) {
  const o = {};
  for (const k of Object.keys(A)) {
    const a = A[k], b = B[k];
    if (Array.isArray(a)) o[k] = a.map((v, i) => lerp(v, b[i], t));
    else if (typeof a === 'number') o[k] = lerp(a, b, t);
    else o[k] = t < 0.5 ? a : b;
  }
  return o;
}

export class Environment {
  constructor() {
    this.clock = 18 * 60 + 10; // minutes
    this.rate = 1 / 4.5; // in-game minutes per real second (≈ 13.3 min / real minute)
    this.weatherKey = 'clear';
    this.w = { ...WEATHER.clear };
    this.wetness = 0.25;
    this.auto = true;
    this.nextChange = 200;
    this.rand = mulberry32(99);
    this.locked = false;
    this.preset = 'dynamic';
    this.fx = { ...FX0 };
    this.fxPreset = { ...FX0 };
    this.fxEvent = {}; // overrides from special events
    this.sinceRain = 1e9;
    this.rainbowTimer = 0;
    this.pending = null;
    this.hold = false;
    this.snowCover = 0;
  }

  applyPreset(key, instant = false) {
    const P = SKY_PRESETS[key];
    if (!P) return;
    this.preset = key;
    this.presetSky = P;
    this.onPreset?.(key, P);
    this.fxPreset = { ...FX0, ...(P.fx || {}) };
    if (P.wet) this.wetness = 1;
    if (instant) this.snowCover = P.snowy ? 1 : 0;
    // a rainbow belongs to its own preset: switching away clears a pending bow
    if (P.fx?.rainbow) this.sinceRain = 0; else if (key !== 'dynamic') { this.rainbowTimer = 0; this.sinceRain = 999; }
    this.pending = null;
    this.hold = key !== 'dynamic';
    if (key === 'dynamic') { this.locked = false; return; }
    // switching skies is a short time-lapse, not a cut: the clock (and with
    // it sun, light, exposure, stars) travels to the new hour while weather
    // and phenomena ease across on their own time constants
    if (P.hour != null) {
      if (instant) { this.clock = P.hour * 60; this.trans = null; }
      else this.trans = { from: this.clock, to: P.hour * 60, t: 0, dur: Math.min(9, 4 + Math.abs(P.hour * 60 - this.clock) / 60) };
    }
    if (instant) this.fx = { ...FX0, ...(P.fx || {}) };
    this.locked = true;
    this.setWeather(P.weather, instant);
    if (P.then) this.pending = { at: P.thenAt, weather: P.then };
  }

  get sunElevation() {
    const h = this.clock / 60;
    return lerp(0.42, -0.2, clamp01((h - 17.5) / 2.2));
  }

  updateFx(dt) {
    if (this.pending) { this.pending.at -= dt; if (this.pending.at <= 0) { this.setWeather(this.pending.weather); this.pending = null; } }
    // a rainbow appears when the rain stops while the sun is low and breaking through
    if (this.w.rain > 0.2) this.sinceRain = 0; else this.sinceRain += dt;
    const el = this.sunElevation;
    const canBow = el > 0.02 && el < 0.7 && this.w.cloud < 0.66 && this.w.rain < 0.08;
    if (canBow && this.sinceRain < 40) this.rainbowTimer = 150;
    this.rainbowTimer = Math.max(0, this.rainbowTimer - dt);
    const h = this.clock / 60;
    const target = { ...this.fxPreset };
    target.rainbow = canBow && this.rainbowTimer > 0 ? Math.min(1, this.rainbowTimer / 20) * (1 - clamp01((this.w.cloud - 0.55) / 0.11)) : 0;
    target.twilight = Math.max(this.fxPreset.twilight, ss(18.95, 19.3, h) * (1 - ss(19.65, 20.1, h)) * (1 - this.w.cloud));
    Object.assign(target, this.fxEvent);
    const tau = { aurora: 7, rainbow: 7, meteors: 4, twilight: 6, milky: 6, moon: 6, stars: 6, cirrus: 8, bank: 8, alto: 8, rays: 6, contrail: 8, halo: 6, planets: 6, shafts: 6, planes: 6, birds: 6, seaMist: 8, lanterns: 6, balloons: 6, fireflies: 6, motes: 6 };
    for (const k of Object.keys(this.fx)) this.fx[k] = lerp(this.fx[k], target[k] ?? this.fx[k], 1 - Math.exp(-dt / (this.trans ? Math.min(tau[k], 2.5) : tau[k])));
    for (const k of ['aurora', 'rainbow', 'meteors', 'twilight']) if (this.fx[k] < 0.004 && (target[k] ?? 0) < 0.004) this.fx[k] = 0;
  }

  setWeather(key, instant = false) {
    if (!WEATHER[key]) return;
    this.weatherKey = key;
    if (instant) { this.w = { ...WEATHER[key] }; if (WEATHER[key].rain) this.wetness = 1; }
    this.nextChange = 240 + this.rand() * 200;
  }

  // atmosphere for a given clock (no weather)
  timeAtmo(m) {
    const S = ATMOSPHERES;
    const h = m / 60;
    let base;
    if (h < 16) base = S.day;
    else if (h < 18.2) base = mixAtmo(S.day, S.sunset, ss(16, 18.2, h));
    else if (h < 18.9) base = S.sunset;
    else if (h < 19.6) base = mixAtmo(S.sunset, S.dusk, ss(18.9, 19.6, h));
    else if (h < 20.6) base = mixAtmo(S.dusk, S.clear, ss(19.6, 20.6, h));
    else base = S.clear;
    base = { ...base };
    // sun path: setting in the west-southwest
    // afternoon: the sun climbs back toward its noon height before 17:30
    const sunEl = h < 17.5 ? 0.42 + 0.46 * Math.sin(clamp01((17.5 - h) / 5) * Math.PI / 2) : lerp(0.42, -0.2, clamp01((h - 17.5) / 2.2));
    const az = -2.2;
    const ce = Math.cos(Math.asin(Math.max(-0.99, Math.min(0.99, sunEl))));
    base.sunDir = [Math.cos(az) * ce * -1 * -1, sunEl, Math.sin(az) * ce];
    base.sunDir = [-Math.abs(Math.cos(az) * ce) * 0.95, sunEl, 0.55 * ce];
    if (this.presetSky?.sunAz === 'east') base.sunDir = [0.93 * ce, sunEl, 0.36 * ce]; // sunrise over the sea
    const sunUp = ss(-0.05, 0.12, sunEl);
    const dayK = 1 - ss(16, 18.2, h);
    base.sun = S.sunset.sun.map((v, i) => lerp(v, S.day.sun[i], dayK) * sunUp * (0.6 + 0.4 * ss(0.05, 0.3, sunEl)));
    base.sunLight = base.sunLight.map((v, i) => lerp(v, lerp(S.sunset.sunLight[i], S.day.sunLight[i], dayK) * ss(0.02, 0.2, sunEl), sunUp));
    // moon rises in the east-southeast
    const moonEl = lerp(-0.1, 0.62, clamp01((h - 19.0) / 4.5));
    base.moonDir = [0.55, moonEl, -0.4];
    base.moon = ss(0.0, 0.15, moonEl) * ss(19.4, 20.4, h);
    if (sunUp > 0.3) base.moonDir = base.sunDir;
    // city lights switch on through dusk
    const lightsOn = ss(18.55, 19.2, h);
    base.lampScale = lerp(0.0, 1.0, lightsOn);
    base.windows = lerp(0.25, 1.0, ss(18.4, 19.8, h));
    base.lightsOn = lightsOn;
    return base;
  }

  update(dt) {
    if (this.trans) {
      const T = this.trans;
      T.t += dt;
      const k = Math.min(1, T.t / T.dur);
      const e = k * k * (3 - 2 * k);
      this.clock = T.from + (T.to - T.from) * e;
      if (k >= 1) this.trans = null;
    } else this.clock += dt * (this.hold ? 0 : this.rate);
    this.updateFx(dt);
    // weather drifts toward its target state
    const target = WEATHER[this.weatherKey];
    const k = 1 - Math.exp(-dt / (this.trans ? 3 : 12));
    for (const key of ['cloud', 'rain', 'fog', 'storm', 'snow', 'wind']) this.w[key] = lerp(this.w[key] ?? 0, target[key] ?? 0, key === 'rain' ? 1 - Math.exp(-dt / 6) : k);
    // snow settles over ~40 s while it falls and melts slowly afterwards
    if ((this.w.snow ?? 0) > 0.05) this.snowCover = Math.min(1, this.snowCover + dt * this.w.snow / (this.trans ? 6 : 40));
    else this.snowCover = Math.max(0, this.snowCover - dt / 240);
    // the street soaks quickly and dries slowly
    if (this.w.rain > 0.05) this.wetness = Math.min(1, this.wetness + this.w.rain * dt / 18);
    else this.wetness = Math.max(0.22, this.wetness - dt / 260);
    if (this.auto && !this.locked) {
      this.nextChange -= dt;
      if (this.nextChange <= 0) {
        const cur = this.weatherKey;
        const next = { clear: ['cloudy', 'clear', 'fog'], cloudy: ['rain', 'clear', 'storm'], rain: ['cloudy', 'storm', 'clear'], storm: ['rain', 'cloudy'], fog: ['clear', 'cloudy'], scattered: ['clear', 'cloudy', 'rain'], crystal: ['clear', 'scattered'] }[cur] || ['clear'];
        this.setWeather(next[Math.floor(this.rand() * next.length)]);
      }
    }
  }

  // full atmosphere state for the renderer
  compute() {
    const a = this.timeAtmo(this.clock);
    const w = this.w;
    const storm = ATMOSPHERES.night;
    // clouds and rain darken the sky toward the storm palette
    const grey = clamp01(w.cloud * 0.9 + w.rain * 0.4 - 0.25);
    for (const key of ['zenith', 'horizon']) {
      const L = (a[key][0] + a[key][1] + a[key][2]) / 3;
      a[key] = a[key].map((v, i) => lerp(v, lerp(L * 0.85 + 0.01, storm[key][i], a.lightsOn), grey * 0.75));
    }
    a.glow = a.glow.map((v, i) => lerp(v, storm.glow[i], grey * a.lightsOn));
    a.cloudCover = Math.max(a.cloudCover * 0.7, w.cloud);
    a.cloudLight = lerp(a.cloudLight, 1.0, grey);
    a.rain = w.rain;
    a.wetness = this.wetness;
    a.lightning = w.storm;
    a.overcast = clamp01(w.storm * 0.8 + w.rain * 0.35);
    a.fogDensity = a.fogDensity * (1 + w.fog * 2.6 + w.rain * 0.5);
    a.fog = a.fog.map((v, i) => lerp(v, [0.12, 0.13, 0.15][i] * (0.4 + 0.6 * (1 - a.lightsOn)) + v * 0.4, w.fog * 0.6));
    a.mist = (a.mist ?? 0.4) + w.rain * 0.6 + w.fog * 0.9;
    const sunDim = 1 - clamp01(w.cloud - 0.35) * 1.3;
    a.sun = a.sun.map((v) => v * Math.max(0.1, sunDim));
    a.sunLight = a.sunLight.map((v) => v * Math.max(0.05, sunDim));
    a.moon *= Math.max(0.15, 1 - w.cloud * 0.8);
    a.stars *= Math.max(0, 1 - w.cloud * 1.2);
    a.milky *= Math.max(0, 1 - w.cloud * 1.3);
    a.shoot *= Math.max(0, 1 - w.cloud * 1.3);
    a.exposure *= 1 + grey * 0.15;
    // sky phenomena and their light on the world
    const f = this.fx;
    const clearK = Math.max(0, 1 - w.cloud * 1.1);
    a.aurora = f.aurora * clearK * a.lightsOn;
    a.rainbow = f.rainbow * ss(-0.04, 0.03, a.sunDir[1]);
    // the Belt of Venus and Earth's shadow rise opposite every clear sunset
    { const e = a.sunDir?.[1] ?? -1; const auto = ss(-0.13, -0.06, e) * (1 - ss(0.0, 0.06, e)) * 0.7 * (1 - clamp01((w.cloud - 0.55) * 3)) * (1 - clamp01(w.fog * 1.5)) * (1 - clamp01(w.rain * 2));
      a.twilight = Math.max(f.twilight, auto); }
    // high cirrus: part of fair weather, gone under a full deck or rain
    a.cirrus = (f.cirrus ?? 0.4) * (1 - clamp01((w.cloud - 0.55) * 2.5)) * (1 - clamp01(w.rain * 2)) * (1 - clamp01(w.fog * 1.5));
    // sky content: what fills the sky besides the main clouds, gated by physics
    const sunEl = a.sunDir?.[1] ?? -1, dayK = ss(-0.02, 0.08, sunEl), nightK = 1 - ss(-0.14, -0.02, sunEl);
    const clearAir = (1 - clamp01((w.cloud - 0.6) * 3)) * (1 - clamp01(w.fog * 1.4));
    a.bank = (f.bank ?? 0.55) * (1 - clamp01((w.cloud - 0.75) * 4)) * (1 - clamp01(w.fog * 1.2)) * (1 - clamp01((this.w.snow ?? 0) * 1.2));
    a.alto = (f.alto ?? 0) * clearAir * (1 - clamp01(w.rain * 2));
    a.rays = (f.rays ?? 0.5) * dayK * (1 - clamp01(w.rain * 1.5)) * (0.4 + 0.6 * clamp01(w.cloud * 1.6));
    a.contrail = (f.contrail ?? 0.4) * dayK * clearAir * (1 - clamp01(w.rain * 3));
    a.halo = (f.halo ?? 0);
    a.planets = (f.planets ?? 0.8) * clearAir * (1 - ss(0.0, 0.12, sunEl));
    a.shafts = Math.max(f.shafts ?? 0, clamp01(w.rain * 1.4) * 0.8);
    a.planes = (f.planes ?? 0.6) * nightK * (1 - clamp01(w.fog));
    { // mist lying on the bay: dawn and still evenings; the wind and rain clear it
      const hr = this.hour, dawn = ss(4.8, 6.2, hr) * (1 - ss(7.5, 9.5, hr)), dusk = ss(18.3, 19.2, hr) * 0.35;
      const auto = this.preset === 'dynamic' ? Math.max(dawn * 0.9, dusk, w.fog * 0.9) : 0;
      a.seaMist = Math.max(f.seaMist ?? 0, auto) * (1 - clamp01(w.rain * 2)) * (1 - clamp01(w.storm * 3)) * (1 - clamp01(((this.w.wind ?? 0) - 0.3) * 2)); }
    { // decorative life: lanterns by night, balloons and sunlit motes by day, fireflies on warm nights
      const hr = this.hour, dyn = this.preset === 'dynamic';
      const calm = (1 - clamp01(w.rain * 3)) * (1 - clamp01(w.storm * 3)) * (1 - clamp01(((this.w.wind ?? 0) - 0.55) * 2.5));
      const snowF = this.w.snow ?? 0;
      const duskK = 1 - ss(-0.02, 0.06, sunEl);
      a.lanterns = (dyn ? ss(19.6, 20.4, hr) * (1 - ss(23.5, 24, hr)) * 0.35 : (f.lanterns ?? 0)) * duskK * calm * (1 - clamp01((snowF - 0.9) * 5));
      a.balloons = (dyn ? (ss(5.8, 6.6, hr) * (1 - ss(9.0, 10.5, hr)) + ss(16.5, 17.5, hr) * (1 - ss(18.6, 19.2, hr)) * 0.5) : (f.balloons ?? 0)) * ss(-0.08, 0.0, sunEl) * calm * clearAir * (1 - clamp01(snowF * 1.2));
      a.fireflies = (dyn ? ss(19.8, 20.6, hr) * (1 - ss(23.8, 24, hr)) * 0.7 : (f.fireflies ?? 0)) * nightK * calm * (1 - clamp01(snowF * 3)) * (this.snowCover > 0.2 ? 0 : 1);
      a.motes = (dyn ? 0.7 * (1 - ss(0.12, 0.35, sunEl)) : (f.motes ?? 0)) * dayK * calm; }
    a.birds = (f.birds ?? 0.8) * dayK * (1 - clamp01(w.rain * 2.5)) * (1 - clamp01((this.w.snow ?? 0) * 1.5)) * (1 - clamp01(w.storm * 2));
    a.meteors = f.meteors * clearK * a.lightsOn;
    a.milky *= f.milky;
    a.stars *= f.stars;
    a.moon *= f.moon;
    a.hemiSky = a.hemiSky.map((v, i) => v + [0.03, 0.12, 0.08][i] * a.aurora + [0.06, 0.02, 0.05][i] * a.twilight);
    a.horizon = a.horizon.map((v, i) => v + [0.004, 0.03, 0.018][i] * a.aurora);
    if (a.rainbow > 0) a.exposure *= 1 + a.rainbow * 0.06;
    // winter: snow on the ground, cold blue ambient bounced off it, visibility
    a.snow = this.snowCover;
    a.snowFall = this.w.snow ?? 0;
    a.wind = this.w.wind ?? 0;
    if (a.snow > 0 || a.snowFall > 0) {
      const k = Math.max(a.snow, a.snowFall);
      a.wetness = Math.min(a.wetness, 0.35);
      a.fogDensity *= 1 + a.snowFall * 0.7 + (this.w.wind ?? 0) * 2.4;
      // snow haze: the bright grey whiteout is for night and storms; in low
      // sun the air keeps the sky's colour (no cream fog bank at sunset)
      a.fog = a.fog.map((v, i) => lerp(v, [0.42, 0.46, 0.54][i] * (0.06 + 0.94 * (1 - (a.lightsOn ?? 0) * 0.92)), k * (0.25 + 0.35 * (a.lightsOn ?? 0) + 0.4 * Math.min(1, (this.w.wind ?? 0) * 1.5))));
      a.mist = (a.mist ?? 0.4) + a.snowFall * 0.4;
      // city glow on snow cloud reads silver-lavender, not sodium salmon
      const gm = (a.glow[0] + a.glow[1] + a.glow[2]) / 3;
      a.glow = a.glow.map((v, i) => lerp(v, gm * [0.82, 0.9, 1.3][i], k * 0.75));
      a.fog = a.fog.map((v, i) => { const fm = (a.fog[0] + a.fog[1] + a.fog[2]) / 3; return lerp(v, fm * [0.86, 0.94, 1.2][i], k * 0.6 * (a.lightsOn ?? 0)); });
    }
    this.physical(a);
    if (a.snow > 0) a.hemiSky = a.hemiSky.map((v, i) => v * (1 + a.snow * 0.12) + [0.0, 0.004, 0.014][i] * a.snow);
    // a camera exposes down for bright snow (otherwise snowy scenes blow out)
    a.exposure *= 1 - 0.22 * Math.min(1, a.snow ?? 0) * Math.min(1, 0.4 + (a.sunDir?.[1] ?? 0) * 6);
    return a;
  }

  // Lighting from the same physical atmosphere the sky renders: sunlight
  // colour is the sun's transmittance through the air, ambient is the
  // zenith radiance, fog and water take the horizon radiance. This is what
  // makes a golden hour, a hazy sunrise or a blue twilight light the world.
  physical(a) {
    const P = this.presetSky || {};
    const morning = !!P.morning && this.preset !== 'dynamic';
    a.turbidity = ((P.turbidity ?? 1.4) + this.w.fog * 1.5 + this.w.rain * 0.8) * (this.airClarity ?? 1);
    a.mieG = P.mieG ?? 0.76;
    // how much distant air veils the land: clean evening air keeps silhouettes
    a.aerial = this.preset !== 'dynamic' ? (P.aerial ?? 1) : lerp(1, 0.7, ss(0.35, 0.05, sd0y(a)));
    a.pollution = (P.pollution ?? 1) * (morning ? 0.4 : 1);
    a.sunI = 20;
    const sd = norm(a.sunDir);
    const day = ss(-0.12, 0.04, sd[1]);
    // the eye adapts through twilight: lift the dim sky as the sun goes down
    a.skyGain = SKY_GAIN * (1 + 3.5 * (1 - ss(-0.09, 0.12, sd[1])) * ss(-0.2, -0.06, sd[1]) + 1.2 * (1 - ss(-0.02, 0.12, sd[1])));
    const cloudDim = Math.max(0.08, 1 - clamp01(this.w.cloud - 0.3) * 1.35);
    if (day > 0.001) {
      const T = transmittance(sd, a.turbidity);
      const sunUp = ss(-0.02, 0.05, sd[1]);
      a.sunDisk = T.map((v) => v * 900 * sunUp * cloudDim);
      const zen = scatterJS([0, 1, 0], sd, a.turbidity, a.mieG).map((v) => v * a.sunI * SKY_GAIN);
      const toward = norm([sd[0], 0.03, sd[2]]);
      const away = norm([-sd[0], 0.03, -sd[2]]);
      const hT = scatterJS(toward, sd, a.turbidity, a.mieG).map((v) => v * a.sunI * SKY_GAIN);
      const hA = scatterJS(away, sd, a.turbidity, a.mieG).map((v) => v * a.sunI * SKY_GAIN);
      const hor = hT.map((v, i) => v * 0.5 + hA[i] * 0.5);
      const k = day * (1 - clamp01(this.w.cloud - 0.45) * 1.2);
      a.sunLight = a.sunLight.map((v, i) => lerp(v, T[i] * 5.2 * sunUp * cloudDim, day));
      a.sun = a.sun.map((v, i) => lerp(v, T[i] * 10 * sunUp * cloudDim, day));
      // dome light: the open sky overhead and opposite the sun. The blazing
      // forward-scatter glow round a low sun is a small patch of the dome; let
      // it dominate and every shaded wall in the city turns orange-beige
      a.hemiSky = a.hemiSky.map((v, i) => lerp(v, zen[i] * 2.4 + hA[i] * 0.5 + hT[i] * 0.1, k));
      a.fog = a.fog.map((v, i) => lerp(v, hA[i] * 0.9 + hT[i] * 0.25, k * 0.85));
      // golden-hour colour separation: the sun's light is warm, the shade is
      // lit by the blue dome; keep the fill cool so faces in shadow read blue
      // against the warm key (and the haze less like a sandstorm)
      { const lowK = k * (1 - ss(0.12, 0.4, sd[1])) * (P.coolShade ?? 1);
        const hl = a.hemiSky[0] * 0.3 + a.hemiSky[1] * 0.59 + a.hemiSky[2] * 0.11;
        a.hemiSky = a.hemiSky.map((v, i) => lerp(v, hl * [0.7, 0.86, 1.32][i], 0.6 * lowK));
        const fl = a.fog[0] * 0.3 + a.fog[1] * 0.59 + a.fog[2] * 0.11;
        a.fog = a.fog.map((v, i) => lerp(v, fl * [1.04, 0.95, 1.02][i], 0.35 * lowK)); }
      // distant air reads paler and greyer than the sky it scatters: pull
      // the haze a third of the way to its own luminance (no sandstorm cast)
      { const L = a.fog[0] * 0.3 + a.fog[1] * 0.59 + a.fog[2] * 0.11; a.fog = a.fog.map((v, i) => lerp(v, L * [0.97, 1.0, 1.08][i], 0.5 * k * (1 - 0.75 * ss(0.3, 0.7, sd[1])))); }
      // a high sun: clean blue air, the eye adapted to a bright day
      if (sd[1] > 0.3) { const hk = ss(0.3, 0.7, sd[1]) * k; a.fog = a.fog.map((v, i) => v * (1 + hk * [0.1, 0.25, 0.5][i])); a.exposure *= 1 + 0.2 * hk; }
      a.horizon = a.horizon.map((v, i) => lerp(v, hor[i], k));
      // horizon colour toward / away from the sun (as the sky shader shows it,
      // twilight boost included): the renderer tints distant fog by view direction
      const gk = (a.skyGain ?? SKY_GAIN) / SKY_GAIN;
      // match the sky shader's multiple-scattering lift (sampled ~6 deg up)
      const uT = scatterJS(norm([sd[0], 0.1, sd[2]]), sd, a.turbidity, a.mieG), uA = scatterJS(norm([-sd[0], 0.1, -sd[2]]), sd, a.turbidity, a.mieG);
      const lift = (h0, u0) => h0.map((v, i) => Math.max(v, u0[i] * a.sunI * SKY_GAIN * 0.92) * gk);
      a.horT = lift(hT, uT); a.horA = lift(hA, uA); a.horK = k;
      a.zenith = a.zenith.map((v, i) => lerp(v, zen[i], k));
      a.rimCol = T.map((v) => v * 3.5);
    } else { a.sunDisk = [0, 0, 0]; a.horK = 0; }
    if (P.stormy && this.preset !== 'dynamic') {
      // a storm deck blocks the sun: steel-blue diffuse light, no warm key
      // deep slate sky and haze so the dense cloud bodies (lit tops, dark
      // bases) stand out instead of melting into one grey
      // the breaks between the storm cells show a pale steel sky with a cold
      // bright band low in the west, not night; no sun-side fog glare
      a.hemiSky = [0.17, 0.2, 0.25]; a.fog = [0.095, 0.1, 0.115]; a.horizon = [0.2, 0.19, 0.185]; a.zenith = [0.05, 0.058, 0.072];
      a.sun = [0.62, 0.62, 0.66]; a.sunLight = [0.35, 0.4, 0.5]; a.sunDisk = [0, 0, 0]; a.rimCol = [0.5, 0.55, 0.7];
      a.glow = [0.05, 0.05, 0.06]; a.skyGain *= 0.5; a.exposure *= 0.82; a.horK = 0;
    }
    if (morning) { a.lampScale *= 0.15; a.windows *= 0.4; a.fogDensity *= 1.35; }
    // clean air by default: the old densities buried a tower 1 km away in
    // 90% haze; sea fog, blizzards and storms keep their full density
    const thick = Math.max(this.w.fog ?? 0, (a.snowFall ?? 0) * 0.7, this.w.storm ?? 0);
    a.fogDensity *= (this.fogMul ?? 1) * lerp(0.14, 1, clamp01(thick * 1.4)) * (this.preset !== 'dynamic' ? (P.haze ?? 1) : 1);
    // moonlit nights: blue-silver key light and a deep blue base sky
    const nightK = 1 - day;
    a.nightBase = [0.0016, 0.0032, 0.0085].map((v) => v * (0.6 + 0.8 * (a.moon ?? 0)) * nightK);
  }

  get hour() { return (this.clock / 60) % 24; }
}
