import * as THREE from 'three';
import { PIER } from '../world/layout.js';
import { LAKE_C } from '../world/auroraLake.js';
import { t } from '../i18n/i18n.js';

// Special experiences: short directed moments that pair a place, a sky, music
// and timing. Each one moves the player to its stage, sets the atmosphere and
// then lets the phenomenon arrive gradually instead of switching it on.

export const EXPERIENCES = [
  {
    key: 'celebration', icon: '✺', music: 'romance',
    stage: () => ({ x: 430, z: 40, yaw: Math.PI / 2 + 0.2, pitch: -0.3 }),
    start(app) {
      app.env.applyPreset('dynamic'); app.env.clock = 23.7 * 60; app.env.setWeather('clear', true); app.env.hold = true; app.env.fxEvent = {};
      return [
        [1, () => app.lightShow.start(150, 'city')],
        [2, () => app.fireworks.releaseLanterns(new THREE.Vector3(470, 1, 150), 60)],
        [4, () => app.fireworks.show(app.camera.position, 140, 'city')],
        [6, () => app.ui.subtitle('', t('exp.celebration.line'))],
      ];
    },
  },
  {
    key: 'winterCity', icon: '❄', music: 'night',
    stage: () => ({ x: 104, z: -48, yaw: 0, pitch: 0.04 }),
    start(app) { app.env.applyPreset('winterNight', true); app.env.fxEvent = {}; return [[4, () => app.ui.subtitle('', t('exp.winterCity.line'))]]; },
  },
  {
    key: 'snowAurora', icon: '❅', music: 'night', destination: 'lake',
    stage: () => ({ x: LAKE_C.x + 300, z: LAKE_C.z + 240, yaw: Math.PI * 1.2, pitch: -0.16 }),
    start(app) { app.env.applyPreset('snowyAurora', true); app.env.fx.aurora = 0.5; app.env.fxEvent = { aurora: 1 }; return [[5, () => app.ui.subtitle('', t('exp.snowAurora.line'))], [20, () => app.career?.unlock('aurora')]]; },
  },
  {
    key: 'aurora', title: 'Aurora Night', where: 'South Beach Dunes', icon: '≋',
    blurb: 'The city falls quiet; curtains of light unfold over the northern hills.',
    destination: 'lake',
    stage: () => ({ x: LAKE_C.x, z: LAKE_C.z + 290, yaw: Math.PI, pitch: -0.2 }),
    start(app) {
      app.env.applyPreset('starry', true);
      app.env.clock = 22.4 * 60;
      app.env.fxPreset.meteors = 0.25;
      // a faint arc already in the north, then the curtains unfold
      app.env.fx.aurora = 0.3;
      app.env.fxEvent = {};
      return [
        [1.5, () => { app.env.fxEvent = { aurora: 1 }; }],
        [6, () => app.ui.subtitle('', t('exp.aurora.line'))],
        [20, () => app.career?.unlock('aurora')],
      ];
    },
    music: 'night',
  },
  {
    key: 'clearDay', title: 'A Bright Afternoon', where: 'Solana Beach', icon: '☼',
    blurb: 'High sun, white cumulus over the bay, the towers sharp against a deep blue sky.',
    stage: () => ({ x: 500, z: 200, yaw: -2.16, pitch: -0.2 }),
    start(app) { app.env.applyPreset('clearDay', true); app.env.fxEvent = {}; return [[4, () => app.ui.subtitle('', t('exp.clearDay.line'))]]; },
    music: 'golden',
  },
  {
    key: 'rainbow', title: 'Rainbow after Rain', where: 'The Skyline Deck', icon: '⌒',
    blurb: 'A passing shower, then the low sun breaks through behind you.',
    destination: 'cliffs',
    // the north cliffs, looking south along the coast to the lighthouse; the
    // bow stands over the headland, opposite the low sun behind you
    stage: (app) => app.cliffs.stagePoint(430, 16, 2.5, -0.1),
    start(app) {
      // a real shower first: rain on the meadow, then it passes, the cloud
      // opens and the bow forms as the wet air catches the sun
      app.env.applyPreset('rainbow', true); app.env.fxEvent = {};
      app.env.setWeather('rain', true);
      return [[5, () => app.env.setWeather('scattered')], [14, () => app.ui.subtitle('', t('exp.rainbow.line'))]];
    },
    music: 'golden',
  },
  {
    key: 'sunset', title: 'Spectacular Sunset', where: 'The Skyline Deck', icon: '◒',
    blurb: 'Fifty storeys up as the whole city turns gold.',
    destination: 'cliffs',
    stage: (app) => app.cliffs.stageBehindLight(95, -14, 0.1),
    start(app) { app.env.applyPreset('golden', true); app.env.fxEvent = {}; return [[3, () => { app.env.hold = false; app.env.rate = 1.2; }]]; },
    stop(app) { app.env.rate = 1 / 4.5; },
    music: 'golden',
  },
  {
    key: 'storm', title: 'Lighthouse in the Storm', where: 'Sunset Cliffs', icon: 'ϟ',
    blurb: 'Storm cells over the open sea, lightning, breakers on the stacks and the beam turning through the rain.',
    destination: 'cliffs',
    stage: (app) => app.cliffs.stagePoint(-120, 13, 'lighthouse', 0.1),
    start(app) { app.env.applyPreset('storm', true); app.env.fxEvent = {}; return [[6, () => app.ui.subtitle('', t('exp.storm.line'))]]; },
    music: 'night',
  },
  {
    key: 'starry', title: 'Starry Night', where: 'End of the Pier', icon: '✦',
    blurb: 'The Milky Way over open water, and a meteor shower.',
    destination: 'lake',
    stageCity: () => ({ x: PIER.x1 - 6, z: (PIER.z0 + PIER.z1) / 2, y: 1.6, yaw: Math.PI / 2, pitch: -0.45 }),
    stage: () => ({ x: LAKE_C.x - 330, z: LAKE_C.z + 120, yaw: Math.PI * 0.82, pitch: -0.05 }),
    start(app) { app.env.applyPreset('starry', true); app.env.fxEvent = {}; return []; },
    music: 'night',
  },
  {
    key: 'twilight', title: 'Pink Twilight', where: 'Lantern Canal', icon: '◓',
    blurb: 'Blue hour on the water as the paper lanterns come on.',
    destination: 'cliffs',
    stage: (app) => app.cliffs.stagePoint(170, 14, 'lighthouse', 0.04),
    start(app) { app.env.applyPreset('twilight', true); app.env.fxEvent = {}; return []; },
    music: 'romance',
  },
  {
    key: 'fireworks', title: 'Lantern Festival Fireworks', where: 'Solana Beach', icon: '✺',
    blurb: 'Midnight at the festival: lanterns rise and the sky fills with fire.',
    stage: (app) => { const f = app.landscape.festival; return { x: f.x + 14, z: f.z + 30, yaw: Math.PI / 2 + 0.3, pitch: -0.35 }; },
    start(app) {
      app.env.applyPreset('dynamic');
      app.env.clock = 23.95 * 60;
      app.env.setWeather('clear', true);
      app.env.hold = true;
      app.env.fxEvent = {};
      return [
        [2.5, () => app.fireworks.releaseLanterns(new THREE.Vector3(470, 1, 150), 70)],
        [4, () => app.fireworks.show(new THREE.Vector3(720, 2, 120), 75)],
      ];
    },
    music: 'romance',
  },
];

export class ExperienceRunner {
  constructor(app) { this.app = app; this.cur = null; this.cues = []; this.t = 0; }

  run(key) {
    const X = EXPERIENCES.find((e) => e.key === key);
    if (!X) return null;
    this.stop();
    const A = this.app;
    // leave the car / free camera / photo mode / cruise first: one known on-foot state
    A.prepareTravel?.();
    // each experience starts clean: no light show or festival left running
    // from the one before
    A.lightShow?.stop();
    const F = A.fireworks;
    if (F) { F.queue.length = 0; F.showUntil = 0; F.lastEmit = -1e9; }
    A.post.requestCapture(1.2);
    // some experiences happen at their own destination, the rest in the city
    if (X.destination !== 'lake' && A.auroraLake?.active) A.auroraLake.exit();
    if (X.destination !== 'cliffs' && A.cliffs?.active) A.cliffs.exit();
    if (X.destination && A.neon?.active) A.neon.exit();
    if (X.destination === 'lake') A.auroraLake?.enter();
    if (X.destination === 'cliffs') A.cliffs?.enter();
    const s = X.stage(A);
    // the authored stage, validated against the destination's real ground and walls
    const safe = A.findSafeSpot?.(s.x, s.z, { maxR: 30 }) || s;
    A.hero.place(safe.x, safe.z, s.yaw, safe.y ?? s.y);
    A.hero.grounded = true;
    if (A.heroCam.firstPerson) { A.heroCam.fpYaw = s.yaw - Math.PI; A.heroCam.yaw = A.heroCam.fpYaw; A.heroCam.fpPitch = (s.pitch ?? 0.1) * 0.7; A.heroCam.pitch = A.heroCam.fpPitch; }
    A.heroCam.reset(A.hero);
    A.heroCam.pitch = s.pitch ?? 0.1;
    A.heroCam.init = false;
    this.cues = X.start(A) || [];
    this.cur = X;
    this.t = 0;
    A.audio.music?.(X.music);
    A.ui.banner(t(`exp.${X.key}.title`), t(`exp.${X.key}.where`));
    return X;
  }

  // the signature experience of a destination (its stage is that place's start point)
  byDestination(loc) { return EXPERIENCES.find((e) => e.destination === loc) || null; }

  stop() {
    if (!this.cur) return;
    this.cur.stop?.(this.app);
    this.app.env.fxEvent = {};
    this.cur = null;
    this.cues = [];
  }

  update(dt) {
    if (!this.cur) return;
    this.t += dt;
    for (const c of this.cues) if (!c.done && this.t >= c[0]) { c.done = true; c[1](); }
  }
}
