import * as THREE from 'three';
import { CityLayout } from './world/layout.js';
import { CityLights, installHeightFog, fogShared } from './render/lighting.js';
import { worldUniforms, cityLitPatch, createFacadeMaterial, createRoofMaterial, createLitMaterial, createGroundMaterial, createWaterMaterial, createOceanMaterial } from './render/materials.js';
import { createSignAtlas, createAdAtlas, createFrondTexture, LedScreen } from './render/textures.js';
import { GlowLayer } from './render/glows.js';
import { PlanarReflection } from './render/reflection.js';
import { Post } from './render/post.js';
import { CityBuilder } from './world/buildings.js';
import { Streets, FerrisWheel } from './world/streets.js';
import { StreetProps } from './world/props.js';
import { Vegetation } from './world/vegetation.js';
import { Traffic } from './world/vehicles.js';
import { Pedestrians } from './world/people.js';
import { Sky, ATMOSPHERES, buildEnvironment } from './world/sky.js';
import { Weather } from './world/weather.js';
import { Ambient, buildDistantSkyline } from './world/ambient.js';
import { Director } from './camera/director.js';
import { Input, FreeCam, FollowCam } from './camera/controllers.js';
import { mulberry32 } from './core/util.js';
import { Fireworks } from './render/fireworks.js';
import { AudioEngine } from './game/audio.js';
import { PlayerCar, ChaseCam } from './game/player.js';
import { Game, beacon } from './game/game.js';
import { Combat } from './game/weapons.js';
import { Career, Events, Places } from './game/career.js';
import { MissionManager } from './game/missions.js';
import { InteractionSystem, WorldEvents, Chatter } from './game/world.js';
import { t } from './i18n/i18n.js';
import { Environment } from './game/environment.js';
import { Hero, HeroCam } from './game/hero.js';
import { Landscape } from './world/landscape.js';
import { PIER } from './world/layout.js';
import { VolumetricClouds } from './render/clouds.js';
import { VolumeLights } from './render/volumetrics.js';
import { Lightning } from './render/lightning.js';
import { CinematicCruise } from './camera/cruise.js';
import { ExperienceRunner } from './game/experiences.js';
import { FirstPersonRig } from './game/firstperson.js';
import { AssetLibrary } from './render/assets.js';
import { Scatter } from './world/scatter.js';
import { Crowd } from './world/crowd.js';
import { HumanLibrary } from './world/humans.js';
import { Activities } from './game/activities.js';
import { prepareHeroCar } from './world/heroCar.js';
import { Snowfall } from './render/snow.js';
import { LightShow } from './render/lightshow.js';
import { GlbDistrict, DISTRICTS } from './world/glbDistrict.js';
import { AuroraLake } from './world/auroraLake.js';
import { SunsetCliffs } from './world/sunsetCliffs.js';
import { HumanRig } from './game/humanRig.js';
import { Pickups } from './game/pickups.js';
import { StreetTrees } from './world/streetTrees.js';
import { Birds } from './world/birds.js';
import { SeaMist } from './world/seaMist.js';
import { SkyDecor } from './world/skyDecor.js';
import { VehicleEntry } from './game/vehicleEntry.js';
import { InstanceCuller } from './render/instanceCull.js';
import { VEHICLES } from './game/player.js';

// Render resolution is native (up to 2x) on Ultra/High: the old tiers drew
// ~35% of a Retina display's pixels and let CSS stretch them, which was the
// main cause of the soft image. Anti-aliasing is SMAA at high pixel density
// (MSAA on 1x displays), never FXAA on the top tiers.
const HIDPI = (typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1) >= 1.5;
// Colour scripts: each environment has its own grade (shadow tint,
// highlight tint, saturation, contrast), blended as conditions change, so
// golden hour, blue hour, night, snow, rain and aurora read as distinct moods
// rather than one filter over everything.
// Looks: the grade, the bloom and the cloud light that make each sky a scene.
// sh/hi split-tone, sat/con, vig vignette, bloom strength/threshold/radius,
// cl: cloud direct, ambient, silver lining, multiple scattering, self-shadow,
// and the tint of the shaded side.
const L = (sh, hi, sat, con, vig, bloom, thr, rad, cl) => ({ sh, hi, sat, con, vig, bloom, thr, rad, cl });
const CL = (dir, amb, line, ms, shadow, tint) => ({ dir, amb, line, ms, shadow, tint });
// light-shaft strength and threshold per look (sun or, at night, the moon)
const SHAFTS = { day: [0.12, 4.0], golden: [0.55, 2.6], sunset: [0.6, 2.2], morning: [0.5, 2.8], blue: [0.2, 0.8], night: [0.4, 0.5], festival: [0.15, 0.8], aurora: [0.2, 0.5], snow: [0.3, 0.6], winterSunset: [0.5, 2.6], rain: [0.0, 2], storm: [0.35, 1.6], fog: [0.45, 0.4], coast: [0.6, 2.4] };
// exposure trim per look: low-sun scenes sit darker so the sky can blaze
// highlight knee per look (linear HDR): low suns keep their colour
const KNEE = { golden: 6, sunset: 6, morning: 5, winterSunset: 5, coast: 6, blue: 6, storm: 6 };
const EXPO = { golden: 0.86, sunset: 0.84, morning: 0.8, winterSunset: 0.74, coast: 0.86, snow: 0.86, fog: 0.9 };
const COLOR_SCRIPTS = {
  day:          L([0.94, 0.99, 1.06], [1.04, 1.0, 0.95], 1.16, 1.16, 0.12, 0.3, 2.4, 0.5, CL(1.45, 0.78, 1.6, 1.3, 1.15, [0.9, 0.95, 1.1])),
  golden:       L([0.82, 0.92, 1.14], [1.14, 1.0, 0.84], 1.28, 1.24, 0.22, 0.32, 3.4, 0.55, CL(1.85, 0.6, 2.4, 1.6, 1.3, [0.82, 0.88, 1.2])),
  sunset:       L([0.8, 0.86, 1.2], [1.18, 0.98, 0.86], 1.34, 1.26, 0.26, 0.34, 3.0, 0.6, CL(1.9, 0.58, 2.6, 1.7, 1.3, [0.92, 0.8, 1.22])),
  morning:      L([0.86, 0.92, 1.12], [1.12, 1.0, 0.88], 1.24, 1.2, 0.2, 0.32, 3.2, 0.6, CL(1.75, 0.62, 2.3, 1.6, 1.25, [0.88, 0.86, 1.18])),
  blue:         L([0.78, 0.9, 1.26], [1.16, 0.98, 0.92], 1.26, 1.2, 0.26, 0.5, 1.4, 0.7, CL(1.5, 0.7, 2.0, 1.5, 1.2, [1.0, 0.85, 1.15])),
  night:        L([0.8, 0.92, 1.2], [1.14, 1.0, 0.86], 1.18, 1.24, 0.28, 0.55, 1.2, 0.7, CL(1.2, 0.9, 1.6, 1.3, 1.1, [0.95, 0.95, 1.1])),
  festival:     L([0.82, 0.9, 1.18], [1.14, 1.0, 0.88], 1.26, 1.24, 0.28, 0.6, 1.1, 0.72, CL(1.2, 0.9, 1.6, 1.3, 1.1, [1, 1, 1])),
  aurora:       L([0.8, 1.0, 1.14], [1.0, 1.06, 1.0], 1.22, 1.2, 0.28, 0.55, 1.1, 0.75, CL(1.2, 0.9, 1.6, 1.3, 1.1, [0.9, 1.05, 1.05])),
  snow:         L([0.84, 0.95, 1.2], [1.14, 1.0, 0.86], 1.08, 1.14, 0.24, 0.5, 1.2, 0.72, CL(1.2, 0.9, 1.5, 1.3, 1.1, [0.9, 0.95, 1.12])),
  winterSunset: L([0.82, 0.9, 1.2], [1.16, 0.98, 0.9], 1.22, 1.2, 0.22, 0.32, 3.0, 0.6, CL(1.8, 0.6, 2.4, 1.6, 1.3, [0.86, 0.86, 1.22])),
  rain:         L([0.9, 0.97, 1.1], [1.0, 1.0, 1.03], 0.92, 1.18, 0.24, 0.5, 1.4, 0.7, CL(1.1, 0.9, 1.2, 1.2, 1.2, [0.95, 0.97, 1.05])),
  storm:        L([0.9, 0.97, 1.08], [0.98, 1.0, 1.04], 0.85, 1.24, 0.3, 0.4, 2.0, 0.6, CL(1.25, 0.72, 1.6, 1.3, 1.4, [0.92, 0.95, 1.08])),
  fog:          L([0.95, 0.98, 1.04], [1.03, 1.0, 0.97], 0.92, 1.08, 0.2, 0.6, 1.0, 0.85, CL(1.1, 1.0, 1.2, 1.2, 1.0, [1, 1, 1])),
  // Sunset Cliffs: clean sea air, so push the warm/cool split harder
  coast:        L([0.8, 0.88, 1.18], [1.16, 0.99, 0.82], 1.36, 1.3, 0.24, 0.32, 3.2, 0.55, CL(1.9, 0.58, 2.6, 1.7, 1.3, [0.86, 0.86, 1.2])),
};
const PRESET_SCRIPT = { clearDay: 'day', golden: 'golden', sunset: 'sunset', morning: 'morning', rainbow: 'day', twilight: 'blue', starry: 'night', aurora: 'aurora', fog: 'fog', winterNight: 'snow', snowFestival: 'snow', snowyAurora: 'aurora', blizzard: 'snow', winterSunset: 'winterSunset', storm: 'storm' };

export const QUALITY = {
  ultra: { label: 'Ultra', dpr: 2, aa: HIDPI ? 'smaa' : 'msaa+smaa', msaa: HIDPI ? 0 : 4, reflection: 0.5, lamps: 28, dyn: 24, cars: 230, peds: 380, rain: 9000, bloom: true, ao: true, shadow: 4096, clouds: 0.6, volumes: 80, view: 1.0, tex: 'high', props: 1.0 },
  high: { label: 'High', dpr: 1.5, aa: HIDPI ? 'smaa' : 'msaa', msaa: HIDPI ? 0 : 4, reflection: 0.3, lamps: 22, dyn: 18, cars: 170, peds: 300, rain: 7000, bloom: true, ao: true, shadow: 2048, clouds: 0.5, volumes: 50, view: 0.85, tex: 'high', props: 0.85 },
  balanced: { label: 'Medium', dpr: 1.25, aa: 'smaa', msaa: 0, reflection: 0.25, lamps: 16, dyn: 12, cars: 130, peds: 220, rain: 5000, bloom: true, ao: false, shadow: 2048, clouds: 0.4, volumes: 30, view: 0.7, tex: 'medium', props: 0.65 },
  low: { label: 'Low', dpr: 1, aa: 'fxaa', msaa: 0, reflection: 0, lamps: 8, dyn: 8, cars: 90, peds: 140, rain: 3000, bloom: true, ao: false, shadow: 1024, clouds: 0.2, volumes: 0, view: 0.55, tex: 'low', props: 0.4 },
};

const nextFrame = () => new Promise((r) => setTimeout(r, 16));

export class App {
  constructor(container, cb = {}) {
    this.container = container;
    this.cb = cb;
    this.mode = 'director';
    this.time = 0;
    this.clockMinutes = 23 * 60 + 42;
    this.ready = false;
    this.paused = false;
    this.rand = mulberry32(5);
    const coarse = matchMedia('(pointer: coarse)').matches;
    const gpuHint = (navigator.hardwareConcurrency || 4) >= 8 && !coarse;
    this.qualityKey = coarse ? 'low' : gpuHint ? 'high' : 'balanced';
    this.atmoKey = 'night';
    this.atmo = structuredClone(ATMOSPHERES.night);
    this.atmoFrom = null;
    this.atmoBlend = 1;
    this.fpsAcc = 0; this.fpsFrames = 0; this.fps = 60;
    this.slowFrames = 0;
    installHeightFog();
    this.setupRenderer();
  }

  setupRenderer() {
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false });
    r.setPixelRatio(Math.min(devicePixelRatio, QUALITY[this.qualityKey].dpr));
    r.setSize(innerWidth, innerHeight);
    r.outputColorSpace = THREE.SRGBColorSpace;
    // AgX: film-like highlight roll-off (lamps, neon and the sun glow rather
    // than clipping to flat white/yellow); the grade restores colour and contrast
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
    r.info.autoReset = false;
    r.domElement.setAttribute('aria-label', 'Solana Bay — explorable rainy night city');
    this.container.appendChild(r.domElement);
    r.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.contextLost = true; this.cb.onContextLost?.(); });
    r.domElement.addEventListener('webglcontextrestored', () => { location.reload(); });
    this.renderer = r;
  }

  progress(p, label) { this.cb.onProgress?.(p, label); return nextFrame(); }

  async load() {
    try {
      const Q = QUALITY[this.qualityKey];
      await this.progress(0.03, 'Surveying the city plan');
      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.25, 12000);
      this.camera.position.set(-400, 220, 300);
      this.layout = new CityLayout();
      this.lights = new CityLights();
      this.lights.setBudget(Q.lamps, Q.dyn);

      // scanned surfaces stream in while the city is generated
      this.assets = new AssetLibrary(this.renderer);
      this.assetLoad = this.assets.loadSurfaces(Q.tex).catch((e) => console.warn('surface scans unavailable', e));
      await this.progress(0.08, 'Painting signs and billboards');
      this.signAtlas = createSignAtlas();
      this.adAtlas = createAdAtlas();
      this.frondTex = createFrondTexture();
      this.led = new LedScreen();

      // materials
      const L = this.lights;
      const mats = {
        facade: createFacadeMaterial(L),
        roof: createRoofMaterial(L),
        trim: createLitMaterial(L, { vertexColors: true, roughness: 0.82, metalness: 0.0 }, { wet: 0.5, key: 'trim' }),
        trimWet: createLitMaterial(L, { vertexColors: true, roughness: 0.55, metalness: 0.0 }, { wet: 0.8, key: 'trimwet' }),
        metal: createLitMaterial(L, { vertexColors: true, roughness: 0.45, metalness: 0.75 }, { wet: 0.5, key: 'metal' }),
        metalProps: createLitMaterial(L, { vertexColors: true, roughness: 0.5, metalness: 0.45 }, { wet: 0.6, key: 'props' }),
        rail: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false }),
        neon: this.neonMaterial(),
        sign: new THREE.MeshBasicMaterial({ map: this.signAtlas.texture, vertexColors: true, toneMapped: true }),
        ad: new THREE.MeshBasicMaterial({ map: this.adAtlas.texture, vertexColors: true }),
        emissiveInst: new THREE.MeshBasicMaterial({ color: 0xffffff }),
        emissiveVC: new THREE.MeshBasicMaterial({ vertexColors: true }),
        ground: createGroundMaterial(L),
        water: createOceanMaterial(),
        canalWater: createWaterMaterial({ shore: false, deep: [0.006, 0.012, 0.011] }),
        carBody: createLitMaterial(L, { color: 0xffffff, roughness: 0.32, metalness: 0.55, clearcoat: 1.0, clearcoatRoughness: 0.05, envMapIntensity: 1.1 }, { wet: 0.3, key: 'carbody' }),
        // tinted automotive glass: near-opaque, dark, mirror-like at grazing angles
        carGlass: createLitMaterial(L, { color: 0x030507, roughness: 0.04, metalness: 0.0, clearcoat: 1.0, clearcoatRoughness: 0.02, envMapIntensity: 1.1, transparent: true, opacity: 0.96, depthWrite: true }, { key: 'carglass2' }),
        carDark: createLitMaterial(L, { vertexColors: true, roughness: 0.7, metalness: 0.2 }, { key: 'cardark' }),
        carLight: new THREE.MeshBasicMaterial({ color: 0xffffff }),
        carCabin: new THREE.MeshBasicMaterial({ color: 0xffffff }),
      };
      mats.rail.side = THREE.DoubleSide;
      this.mats = mats;

      // glow layers
      this.fogUniform = { value: 0.003 };
      this.glowStatic = new GlowLayer(12000, { fogDensity: this.fogUniform, name: 'glowStatic' });
      this.glowDyn = new GlowLayer(6000, { dynamic: true, fogDensity: this.fogUniform, name: 'glowDynamic' });

      await this.progress(0.16, 'Raising towers and walk-ups');
      this.city = new CityBuilder(this.layout, this.signAtlas, this.adAtlas);
      this.city.build();
      await this.progress(0.34, 'Glazing windows and fitting interiors');
      const arch = this.city.createMeshes({ facade: mats.facade, roof: mats.roof, trim: mats.trim, metal: mats.metal, neon: mats.neon, sign: mats.sign, ad: mats.ad, rail: mats.rail });
      this.scene.add(arch);
      this.scene.add(this.buildRooftopProps());
      for (const b of this.city.beacons) this.glowStatic.add(b.x, b.y, b.z, b.color[0], b.color[1], b.color[2], b.size, b.blink);
      this.buildScreens();

      await this.progress(0.46, 'Paving streets and wiring street lights');
      this.streets = new Streets(this.layout, mats, this.glowStatic);
      this.scene.add(this.streets.group);
      // ocean: a dense, camera-following wave patch over the far sea plane
      this.oceanNear = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 360, 360).rotateX(-Math.PI / 2), createOceanMaterial({ near: true }));
      this.oceanNear.frustumCulled = false;
      this.oceanNear.name = 'oceanNear';
      this.scene.add(this.oceanNear);
      this.props = new StreetProps(this.layout, mats, this.glowStatic, this.city);
      this.pier = PIER;
      this.landscape = new Landscape(this);
      this.scene.add(this.landscape.group);
      this.scene.add(this.props.group);
      this.wheel = new FerrisWheel(mats);
      this.scene.add(this.wheel.root);
      this.vegetation = new Vegetation(this.layout, L, this.frondTex);
      this.scene.add(this.vegetation.group);
      this.scene.add(buildDistantSkyline(mats.facade, mats.roof));

      await this.progress(0.58, 'Starting traffic');
      this.traffic = new Traffic(this.layout, mats, { maxCars: QUALITY.ultra.cars });
      this.scene.add(this.traffic.group);
      this.peds = new Pedestrians(this.layout, L, this.streets, { max: QUALITY.ultra.peds });
      this.scene.add(this.peds.group);
      this.ambient = new Ambient(mats, this.glowStatic, this.layout);
      this.scene.add(this.ambient.group);

      await this.progress(0.68, 'Gathering rain clouds');
      this.sky = new Sky();
      this.scene.add(this.sky.mesh);
      this.weather = new Weather(L, { drops: QUALITY.ultra.rain });
      this.weather.setVents(this.streets.steamVents);
      this.scene.add(this.weather.group);
      this.scene.add(this.glowStatic.mesh, this.glowDyn.mesh);
      this.glowStatic.commit();
      this.hemi = new THREE.HemisphereLight(0x223040, 0x110d0a, 1);
      this.scene.add(this.hemi);
      this.scene.fog = new THREE.FogExp2(0x0b0b0d, 0.003);
      this.applyAtmosphere(this.atmo, true);

      this.lampSources = [...this.streets.lights, ...this.props.lights, ...this.landscape.lights, ...this.city.crownLights.filter((c) => c.street).map((c) => ({ ...c, intensity: 45 }))];

      await this.progress(0.78, 'Calibrating lenses');
      this.reflection = new PlanarReflection(this.renderer, Q.reflection || 0.33);
      worldUniforms.uReflect.value = this.reflection.target.texture;
      // layer 2 = fine detail rendered by the main camera only (not the reflection pass)
      this.camera.layers.enable(2);
      const detail = [this.traffic.wheels, this.traffic.parkedWheels, this.peds.group, this.props.group, ...this.scene.children.filter((o) => o.name === 'rooftopProps' || o.name === 'distantSkyline')];
      for (const o of this.streets.group.children) if (/hydrants|bins|benches|newsboxes|meters|bollards|shelter|postLamp|signal/.test(o.name)) detail.push(o);
      for (const o of detail) o.traverse((c) => c.layers.set(2));
      this.vegetation.group.traverse((c) => { c.userData.noAO = true; });
      this.post = new Post(this.renderer, this.scene, this.camera);
      this.input = new Input(this.renderer.domElement);
      this.freeCam = new FreeCam(this.camera, this.input, this.layout);
      this.followCam = new FollowCam(this.camera, this.input, this.layout, this.traffic);
      this.focus = new THREE.Vector3(0, 0, 0);
      this.director = new Director({ layout: this.layout, traffic: this.traffic, ambient: this.ambient, city: this.city, focus: this.focus });
      // ---- game layer
      this.audio = new AudioEngine();
      this.fireworks = new Fireworks();
      this.fireworks.material.uniforms.uFog = this.fogUniform;
      this.scene.add(this.fireworks.mesh);
      this.fireworks.onBoom = (p, type) => this.audio.boom(p.distanceTo(this.camera.position), type === 'willow' ? 1.3 : 1);
      this.fireworks.onLaunch = (p) => this.audio.whistle(p.distanceTo(this.camera.position));
      this.sunLight = new THREE.DirectionalLight(0xffffff, 0);
      this.sunLight.position.set(-1, 0.1, 0.3);
      this.sunLight.castShadow = true;
      const sc = this.sunLight.shadow.camera;
      sc.left = -120; sc.right = 120; sc.top = 120; sc.bottom = -120; sc.near = 10; sc.far = 5200;
      sc.updateProjectionMatrix();
      this.sunLight.shadow.bias = -0.0003;
      this.sunLight.shadow.normalBias = 0.06;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.scene.add(this.sunLight, this.sunLight.target);
      this.sunDir = new THREE.Vector3(-1, 0.3, 0.2);
      // volumetrics, clouds, lightning
      this.clouds = new VolumetricClouds(this.renderer);
      this.sky.uniforms.tClouds.value = this.clouds.texture;
      this.sky.uniforms.uVolOn.value = 1;
      this.volumes = new VolumeLights();
      this.scene.add(this.volumes.mesh);
      this.lightning = new Lightning();
      this.scene.add(this.lightning.mesh);
      this.player = new PlayerCar(this);
      this.chase = new ChaseCam(this.camera, this.layout, this.input);
      this.traffic.obstacles = [{ x: 0, z: 0, v: 0 }];
      this.env = new Environment();
      this.envActive = true;
      this.hero = new Hero(this);
      this.hero.platforms.push({ x0: PIER.x0, x1: PIER.x1, z0: PIER.z0 + 0.3, z1: PIER.z1 - 0.3, y: 1.73 });
      this.hero.platforms.push({ x0: 426, x1: PIER.x0 + 0.01, z0: PIER.z0 + 0.3, z1: PIER.z1 - 0.3, ramp: true, y0: 0.25, y1: 1.73 });
      if (this.landscape.deck) this.hero.platforms.push({ ...this.landscape.deck });
      this.heroCam = new HeroCam(this.camera, this.input, this.layout);
      this.heroCam.app = this;
      for (const s of this.traffic.parked) { this.layout.addCollider(s.x - 1.7, s.z - 1.7, s.x + 1.7, s.z + 1.7, 1.5); s.collider = this.layout.colliders[this.layout.colliders.length - 1]; }
      this.game = new Game(this, this.cb.ui);
      this.cruise = new CinematicCruise(this);
      this.ui = this.cb.ui;
      this.experiences = new ExperienceRunner(this);
      // gameplay systems
      this.events = new Events();
      this.career = new Career(this);
      this.combat = new Combat(this);
      this.fp = new FirstPersonRig(this);
      this.fp.attach(this.post);
      this.places = new Places(this, beacon);
      this.missions = new MissionManager(this, beacon);
      this.interaction = new InteractionSystem(this);
      this.worldEvents = new WorldEvents(this);
      this.activities = new Activities(this);
      this.pickups = new Pickups(this);
      this.vehicleEntry = new VehicleEntry(this);
      this.peds.app = this;
      this.npcName = () => t('npc.passerby');
      this.chatter = new Chatter(this);
      this.registerInteractions();
      this.camBlend = null;
      this.player.place(404 - 5.6, -112, Math.PI);
      this.setupShadows();

      // warm up the simulation so the city is already alive on first frame
      this.traffic.setFocus(this.focus);
      this.peds.setFocus(this.focus);
      this.traffic.init();
      this.peds.init();
      for (let k = 0; k < 90; k++) { this.time += 1 / 15; this.traffic.update(1 / 15, this.time); this.peds.update(1 / 15, this.time); }
      this.director.start();
      this.director.update(0, this.time);
      this.director.apply(this.camera);
      this.setQuality(this.qualityKey);

      await this.progress(0.84, 'Streaming scanned materials');
      await this.assetLoad;
      await this.progress(0.86, 'Placing street furniture');
      this.scatter = new Scatter(this);
      this.scatter.viewScale = Q.props ?? 1;
      await this.scatter.build(this.assets, Q.tex).catch((e) => console.warn('scanned props unavailable', e));
      // distance-cull the city-wide instanced street furniture and trees
      // (each was drawn in full, in every pass, from anywhere in the city)
      this.culler = new InstanceCuller();
      const SKIP = /signal|gondola/i;
      const reg = (root, dist) => root?.traverse((o) => { if (o.isInstancedMesh && !SKIP.test(o.name) && !o.userData.noCull) this.culler.register(o, dist(o)); });
      reg(this.streets.group, (o) => (/palm|tree|crown|trunk/i.test(o.name) ? 700 : 420));
      reg(this.vegetation.group, (o) => (/palm|tree|crown|trunk/i.test(o.name) ? 700 : 450));
      reg(this.props?.group, () => 380);
      // a canopy for the sidewalks: street trees, mulch pits and flowers
      this.streetTrees = new StreetTrees(this);
      try { this.streetTrees.build(); } catch (e) { console.warn('street trees', e); }
      // life in the sky: gulls, pigeons, geese and the evening murmuration
      try { this.birds = new Birds(this); this.scene.add(this.birds.mesh); } catch (e) { console.warn('birds', e); }
      try { this.seaMist = new SeaMist(this); } catch (e) { console.warn('sea mist', e); }
      try { this.skyDecor = new SkyDecor(this); } catch (e) { console.warn('sky decor', e); }
      this.culler.update(this.camera.position, 1, true);
      await this.progress(0.87, 'Bringing people to life');
      this.crowd = new Crowd(this);
      // rigged civilians stay off until a realistic civilian scan is available
      // (the only candidate, Michelle.glb, is a stylised dancer); the rigged
      // soldier is used for mission enemies
      await this.crowd.loadSoldier(this.assets).catch((e) => console.warn('rigged soldier unavailable', e));
      this.fireworks.setZones(this.fireworkZones());
      await this.dressWithScans().catch((e) => console.warn('scan dressing', e));
      // winter and the city light show
      this.snowfall = new Snowfall(Q.tex === 'low' ? 9000 : Q.tex === 'medium' ? 16000 : 26000);
      this.scene.add(this.snowfall.mesh);
      this.lightShow = new LightShow(this);
      this.neon = new GlbDistrict(this, DISTRICTS.neon);
      this.auroraLake = new AuroraLake(this);
      this.cliffs = new SunsetCliffs(this);
      // Solana Bay rebuilt as a model: used automatically once the file exists
      this.solanaGlb = new GlbDistrict(this, DISTRICTS.solana);
      this.solanaGlb.available().then((ok) => { if (ok) this.solanaGlb.enter().catch((e) => console.warn('solana model', e)); });
      this.env.onPreset = (k, P) => {
        if (!P.festival && !this.experiences?.cur) {
          // a quiet sky preset ends whatever show was running: light show, queued shells, lanterns
          this.lightShow.stop();
          const F = this.fireworks; F.lanterns.length = 0; F.queue.length = 0; F.flashes.length = 0; F.showUntil = 0;
        }
        if (P.festival) { this.lightShow.start(240, 'holiday'); this.fireworks.releaseLanterns(new THREE.Vector3(470, 1, 150), 70); }
      };
      this.fireworks.onShowStart = (style, dur) => { this.audio.music?.('romance'); this.lightShow?.start(dur, style); };
      // real people (Rocketbox): crowds, shopkeepers, story characters, player
      this.humans = new HumanLibrary(this);
      if (await this.humans.load().catch((e) => { console.warn('people unavailable', e); return false; })) this.upgradePeople(Q);
      this.rig = new HumanRig(this);
      // the modelled hero car (CarConcept, CC BY 4.0) becomes the Solana GT
      await prepareHeroCar(this.assets, this.lights).then((H) => {
        this.heroCar = H;
        VEHICLES.gt.spec = { ...VEHICLES.gt.spec, L: H.size.z, W: Math.min(2.2, H.size.x), wr: H.wr };
        if (this.player.vid === 'gt') this.player.setVehicle('gt', this.career?.paints?.gt);
      }).catch((e) => console.warn('hero car unavailable', e));
      // scanned service pistol for the first-person viewmodel (variant "a")
      await this.assets.model('service_pistol').then((g) => {
        const grp = new THREE.Group();
        g.scene.updateMatrixWorld(true);
        g.scene.traverse((o) => { if (o.isMesh && /_a$/.test(o.name)) grp.add(new THREE.Mesh(o.geometry.clone().applyMatrix4(o.matrixWorld), o.material)); });
        this.fp.setGunModel('pistol', grp, { rot: [0, Math.PI / 2, 0], offset: [0, -0.042, -0.02], muzzle: 0.13 });
        // the same scan in the third-person hands (barrel +Z there)
        const tp = new THREE.Group();
        for (const m of grp.children) tp.add(new THREE.Mesh(m.geometry, m.material));
        tp.rotation.set(0, -Math.PI / 2, 0); tp.position.set(0, -0.042, 0.02);
        this.rig?.setPistolModel(tp);
      }).catch((e) => console.warn('scanned pistol unavailable', e));
      await this.progress(0.88, 'Compiling shaders');
      await this.compile();
      await this.progress(1, 'Solana Bay is ready');
      this.ready = true;
      this.clock = new THREE.Clock();
      this.renderer.setAnimationLoop(() => this.tick());
      addEventListener('resize', () => this.resize());
      this.cb.onReady?.();
    } catch (err) {
      console.error(err);
      this.cb.onError?.(err);
    }
  }

  async compile() {
    // Pre-compile every program so the first seconds don't hitch.
    this.updateFrame(0.016);
    try { await this.renderer.compileAsync(this.scene, this.camera); } catch { /* ignore */ }
    this.post.render(0.016, this.time);
    this.renderer.info.reset();
  }

  neonMaterial() {
    const m = new THREE.MeshBasicMaterial({ vertexColors: true });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = worldUniforms.uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aFlick;\nvarying float vFlick;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlick = aFlick;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vFlick;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vFlick > 0.5) {
            float t = uTime * 1.7 + vFlick * 13.0;
            float f = step(0.12, fract(sin(floor(t * 9.0) * 91.7) * 437.5)) * step(0.06, fract(t * 0.21));
            diffuseColor.rgb *= mix(0.08, 1.0, f);
          }`);
    };
    m.customProgramCacheKey = () => 'neon-flicker';
    return m;
  }

  buildRooftopProps() {
    const g = new THREE.Group();
    const M = this.mats.metalProps;
    const mk = (geo, list, place) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geo, M, list.length);
      const d = new THREE.Object3D();
      list.forEach((it, i) => { d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); place(d, it); d.updateMatrix(); mesh.setMatrixAt(i, d.matrix); });
      mesh.computeBoundingSphere();
      g.add(mesh);
    };
    const col = (geo, hex) => {
      const c = new THREE.Color(hex);
      const n = geo.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
      return geo;
    };
    const P = this.city.props;
    const hvac = col(new THREE.BoxGeometry(2.6, 1.5, 1.6).translate(0, 0.75, 0), '#8d9196');
    mk(hvac, P.hvac, (d, p) => { d.position.set(p.x, p.y, p.z); d.rotation.y = p.rot; d.scale.setScalar(p.s); });
    const tank = col(new THREE.CylinderGeometry(1.7, 1.7, 3.4, 14).translate(0, 4.6, 0), '#5a4634');
    const cone = col(new THREE.ConeGeometry(1.85, 1.3, 14).translate(0, 6.95, 0), '#3a2d22');
    const legs = col(new THREE.BoxGeometry(2.6, 2.9, 2.6).translate(0, 1.45, 0), '#2a2a2a');
    for (const gg of [tank, cone]) mk(gg, P.tank, (d, p) => { d.position.set(p.x, p.y, p.z); d.scale.setScalar(p.s); });
    mk(legs, P.tank, (d, p) => { d.position.set(p.x, p.y, p.z); d.scale.set(p.s * 0.8, p.s, p.s * 0.8); });
    const ant = col(new THREE.CylinderGeometry(0.05, 0.08, 6, 5).translate(0, 3, 0), '#aab0b6');
    mk(ant, P.antenna, (d, p) => { d.position.set(p.x, p.y, p.z); d.scale.set(1, p.s, 1); });
    const dish = col(new THREE.SphereGeometry(0.6, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.4).rotateX(Math.PI / 2.4).translate(0, 1.1, 0), '#d9dcdf');
    mk(dish, P.dish, (d, p) => { d.position.set(p.x, p.y, p.z); d.rotation.y = p.rot; });
    const ac = col(new THREE.BoxGeometry(0.72, 0.46, 0.5), '#c9c8c2');
    mk(ac, P.ac, (d, p) => { d.position.set(p.x, p.y, p.z); d.rotation.y = p.rot; });
    g.name = 'rooftopProps';
    return g;
  }

  buildScreens() {
    for (const s of this.city.screens) {
      const mat = new THREE.MeshBasicMaterial({ map: this.led.texture, color: new THREE.Color(1.5, 1.5, 1.5) });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
      mesh.position.set(s.x - 0.25, s.y + s.h / 2, s.z);
      mesh.rotation.y = -Math.PI / 2;
      this.scene.add(mesh);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.4, s.h + 0.6, s.w + 0.6), this.mats.metal);
      frame.position.set(s.x - 0.05, s.y + s.h / 2, s.z);
      const c = new THREE.Color(0.2, 0.2, 0.22);
      const n = frame.geometry.attributes.position.count;
      frame.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3));
      this.scene.add(frame);
      this.glowStatic.add(s.x - 4, s.y + s.h / 2, s.z, 1.2, 1.2, 1.5, 18, 0);
      this.lampSources = this.lampSources || [];
      this.screenLight = { x: s.x - 6, y: s.y + s.h * 0.4, z: s.z, color: [0.8, 0.85, 1], intensity: 900 };
    }
  }

  // ---------------------------------------------------------------- settings
  worldUniformsRefl(on) { worldUniforms.uReflOn.value = on ? 1 : 0; }

  setQuality(key) {
    this.qualityKey = key;
    const Q = QUALITY[key];
    this.applyResolution(false);
    this.lights.setBudget(Q.lamps, Q.dyn);
    this.post.setQuality(Q);
    if (this.sunLight) {
      this.shadowsOn = Q.shadow > 0;
      if (Q.shadow && this.sunLight.shadow.mapSize.x !== Q.shadow) {
        this.sunLight.shadow.mapSize.set(Q.shadow, Q.shadow);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
      this.clouds.scale = Q.clouds;
      this.volumeBudget = Q.volumes;
    }
    this.reflection.enabled = Q.reflection > 0;
    if (Q.reflection > 0) this.reflection.scale = Q.reflection;
    worldUniforms.uReflOn.value = Q.reflection > 0 ? 1 : 0;
    for (const c of this.traffic.cars) if (c.id >= Q.cars) c.active = false;
    this.traffic.limit = Q.cars;
    this.peds.limit = Q.peds;
    for (const p of this.peds.peds) if (p.order >= Q.peds) p.active = false;
    this.weather.rainGeo.instanceCount = Q.rain;
    this.resize();
  }

  setAtmosphere(key, instant) {
    if (!ATMOSPHERES[key]) return;
    if (instant) { this.atmoKey = key; this.atmo = structuredClone(ATMOSPHERES[key]); this.atmoBlend = 1; this.applyAtmosphere(this.atmo, true); return; }
    if (key === this.atmoKey) return;
    this.atmoFrom = structuredClone(this.atmo);
    this.atmoKey = key;
    this.atmoBlend = 0;
  }

  applyAtmosphere(a, rebuildEnv) {
    this.sky.apply(a);
    this.sky.renderLUT(this.renderer);
    this.scene.fog.color.setRGB(...a.fog);
    this.scene.fog.density = a.fogDensity;
    {
      // haze that belongs to the sky: hue from the sky-view LUT, glow toward a low sun
      const sd = a.sunDir || [0, 1, 0], el = sd[1];
      const day = THREE.MathUtils.smoothstep(el, -0.1, 0.05);
      fogShared.fogSkyLUT.value = this.sky.lut.texture;
      fogShared.fogHaze.value = a.aerial ?? 1;
      fogShared.fogSkyK.value = (0.3 + 0.7 * day) * (1 - 0.6 * Math.min(1, (a.overcast ?? 0)));
      const sl = a.sunLight || [0, 0, 0];
      const low = Math.exp(-Math.max(el, 0) * 6) * THREE.MathUtils.smoothstep(el, -0.06, 0.01);
      const g = 0.16 * low * (0.6 + 0.25 * (a.turbidity ?? 2));
      fogShared.fogSunDir.value.set(sd[0], Math.max(sd[1], 0.0), sd[2]).normalize();
      fogShared.fogSunCol.value.set(sl[0] * g, sl[1] * g, sl[2] * g);
    }
    this.fogUniform.value = a.fogDensity;
    this.hemi.color.setRGB(...a.hemiSky);
    this.hemi.groundColor.setRGB(...a.hemiGround);
    this.hemi.intensity = a.hemi;
    worldUniforms.uRain.value = a.rain;
    worldUniforms.uWetness.value = a.wetness;
    // how 'night' the city is: shop interiors and lit windows follow the light (no noon glare)
    worldUniforms.uNight.value = THREE.MathUtils.clamp(0.18 + (a.lightsOn ?? 1) * 0.9, 0.18, 1);
    if (this.traffic) this.traffic.lightsOn = a.lightsOn ?? 1;
    worldUniforms.uWindowGain.value = a.windows;
    this.lights.uniforms.uLampScale.value = a.lampScale;
    this.renderer.toneMappingExposure = a.exposure * (this.exposureMul ?? 1) * (this.look?.expo ?? 1);
    this.mats.water.uniforms.uSkyHorizon.value.setRGB(...a.horizon);
    if (this.weather?.rainMat) { const k = 0.09; this.weather.rainMat.uniforms.uAmb.value.setRGB(a.hemiSky[0] * k, a.hemiSky[1] * k, a.hemiSky[2] * k); }
    this.mats.canalWater.uniforms.uSkyHorizon.value.setRGB(...a.horizon);
    if (this.sunLight) {
      const sl = a.sunLight || [0, 0, 0];
      const byMoon = !(a.sun && a.sun[0] > 0.5);
      // at night the key light is the moon: no moon, no key (a moonless sky
      // must not put a glint on the ice or the sea)
      const mk = byMoon ? Math.min(1, 0.08 + (a.moon ?? 1) * 1.2) : 1;
      this.sunLight.color.setRGB(sl[0] * mk, sl[1] * mk, sl[2] * mk);
      this.sunLight.intensity = 1;
      const dir = !byMoon ? a.sunDir : (a.moonDir || a.sunDir);
      this.sunDir.set(dir[0], Math.max(0.12, dir[1]), dir[2]).normalize();
    }
    if (rebuildEnv) {
      const old = this.envRT;
      this.envRT = buildEnvironment(this.renderer, this.sky);
      this.scene.environment = this.envRT.texture;
      this.scene.environmentIntensity = a.env;
      old?.dispose();
    }
  }

  // ---------------------------------------------------------------- player safety
  // objects that belong to the player: environments never hide or remove these
  isPlayerObject(o) {
    return !!o && (o === this.hero?.char?.root || o === this.hero?.shadow || o === this.rig?.root || o.userData?.player === true);
  }

  // A place a person can stand near (x, z): on walkable ground, not inside a
  // building, not in the sea, inside the current location's bounds. Searches
  // outward in rings; null when nothing within maxR qualifies.
  findSafeSpot(x, z, { maxR = 40, clearance = 0.4 } = {}) {
    const L = this.layout, B = L.bounds;
    const q = new THREE.Vector3();
    const ok = (px, pz) => {
      if (B ? (px < B.x0 + 2 || px > B.x1 - 2 || pz < B.z0 + 2 || pz > B.z1 - 2) : (px < -758 || px > 638 || pz < -758 || pz > 758)) return null;
      const gy = L.groundY(px, pz);
      if (!(gy > -0.25)) return null; // sea / void
      if (!B && px > 488 && !(this.pier && px > this.pier.x0 - 2 && px < this.pier.x1 && pz > this.pier.z0 && pz < this.pier.z1)) return null; // Solana's open water
      q.set(px, gy + 0.9, pz); L.resolve(q, clearance);
      if (Math.hypot(q.x - px, q.z - pz) > 0.05) return null; // inside or against a wall
      // headroom: nothing solid just above
      if (L.segmentBlocked(new THREE.Vector3(px, gy + 0.3, pz), new THREE.Vector3(px, gy + 1.9, pz)) < 0.999) return null;
      return { x: px, z: pz, y: gy };
    };
    for (let r = 0; r <= maxR; r += r < 4 ? 0.75 : 1.5) {
      const n = r === 0 ? 1 : Math.max(8, Math.round(r * 2.2));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const s = ok(x + Math.cos(a) * r, z + Math.sin(a) * r);
        if (s) return s;
      }
    }
    return null;
  }

  // Leave whatever the player is doing (car, free camera, photo, cruise, a
  // bench, a half-finished car entry) and stand on foot: one place that puts
  // the character, controller and camera into a known state before any
  // teleport or change of location.
  prepareTravel() {
    const h = this.hero, E = this.vehicleEntry;
    E?.cancel();
    if (E) { E.seated = false; E.seatK = 0; }
    if (this.mode === 'play') { this.player.vel.set(0, 0); this.audio.horn?.(false); }
    if (this.cruise?.active) this.cruise.stop();
    if (this.game?.photoView) this.game.photoView = null;
    if (this.mode !== 'explore') { this.setMode('explore'); this.cb.onMode?.('explore'); }
    h.visible = true; h.sitting = false; h.crouch = false; h.ghost = false; h.lockLook = false; h.autoMove = null;
    h.vel.set(0, 0, 0);
    if (this.activities) this.activities.sitting = null;
  }

  // put the player at a validated spot near (x, z), facing yaw; remembers where they came from
  teleportPlayer(x, z, yaw, { remember = true, maxR = 40 } = {}) {
    const s = this.findSafeSpot(x, z, { maxR });
    if (!s) return null;
    const h = this.hero;
    if (remember) this.lastTeleportFrom = { x: h.pos.x, z: h.pos.z, yaw: h.yaw, loc: this.locationKey() };
    this.prepareTravel();
    h.place(s.x, s.z, yaw ?? h.yaw, s.y);
    h.grounded = true;
    this.heroCam.reset(h);
    this.heroCam.init = false;
    if (this.heroCam.firstPerson) { this.heroCam.fpYaw = h.yaw - Math.PI; this.heroCam.yaw = this.heroCam.fpYaw; }
    this.post.requestCapture?.(0.5);
    return s;
  }

  // Teleport to where the free camera is looking: march the view ray to the
  // first ground or wall hit (or a point ahead when it points at the sky),
  // then let findSafeSpot pick walkable ground near it.
  teleportToView() {
    const cam = this.camera, L = this.layout;
    const o = cam.position.clone(), d = new THREE.Vector3();
    cam.getWorldDirection(d);
    let hit = null;
    const maxD = 600;
    const end = o.clone().addScaledVector(d, maxD);
    const t = L.segmentBlocked(o, end);
    if (t < 1) hit = o.clone().lerp(end, t).addScaledVector(d, -1.5); // just in front of whatever it hit
    if (!hit) hit = o.clone().addScaledVector(new THREE.Vector3(d.x, 0, d.z).normalize(), 40);
    const yaw = Math.atan2(d.x, d.z);
    return this.teleportPlayer(hit.x, hit.z, yaw, { maxR: 30 });
  }

  // remember solid ground every few seconds (for "back to last safe spot")
  trackSafeSpot(dt) {
    this._safeT = (this._safeT || 0) - dt;
    if (this._safeT > 0 || this.mode !== 'explore' || !this.hero.grounded || this.vehicleEntry?.busy) return;
    this._safeT = 2;
    const h = this.hero.pos;
    const s = this.findSafeSpot(h.x, h.z, { maxR: 0 });
    if (s) this.lastSafe = { x: s.x, z: s.z, yaw: this.hero.yaw, loc: this.locationKey() };
  }

  // the start of the current location
  respawnPoint() {
    const loc = this.locationKey();
    if (loc === 'lake' || loc === 'cliffs') {
      // the destination's own authored start (the current experience's stage, else its signature one)
      const X = this.experiences?.cur?.destination === loc ? this.experiences.cur : this.experiences?.byDestination?.(loc);
      if (X?.stage) return X.stage(this);
    }
    if (loc === 'neon') { const sp = this.neon?.cfg?.spawn; return sp ? { x: sp.x, z: sp.z, yaw: sp.yaw } : { x: 0, z: 372, yaw: Math.PI }; }
    return { x: 404, z: -150, yaw: 0 };
  }

  // which location the player is in (so "go back" can refuse to cross worlds)
  locationKey() { return this.auroraLake?.active ? 'lake' : this.cliffs?.active ? 'cliffs' : this.neon?.active ? 'neon' : 'city'; }

  // capture the current view so the next mode eases in from it
  blendFrom(dur = 1.6) {
    this.camBlend = { t: 0, dur, pos: this.camera.position.clone(), quat: this.camera.quaternion.clone(), fov: this.camera.fov };
  }

  setMode(mode, { blend = 0 } = {}) {
    if (mode === this.mode) return;
    const prev = this.mode;
    if (prev === 'cruise') this.cruise.stop();
    // anything else taking over the camera/body ends a half-done car entry or exit cleanly
    if (this.vehicleEntry?.busy) this.vehicleEntry.cancel();
    if (blend) this.blendFrom(blend);
    this.mode = mode;
    this.input.enabled = mode !== 'director' && mode !== 'finale';
    this.input.wantsLock = mode === 'drone' || mode === 'walk' || mode === 'explore' || mode === 'photo';
    if (mode === 'explore') {
      this.heroCam.init = false;
      this.hero.visible = true;
    } else if (mode === 'photo') {
      this.photoFocus = 0;
    } else if (mode === 'play' || mode === 'finale') {
      if (document.pointerLockElement) document.exitPointerLock();
      this.chase.reset();
    } else if (mode === 'director') {
      if (document.pointerLockElement) document.exitPointerLock();
      this.post.requestCapture(0.9);
      this.pendingShot = this.director.next();
    } else if (mode === 'cruise') {
      if (document.pointerLockElement) document.exitPointerLock();
      if (!blend) this.post.requestCapture(1.0);
      this.pendingCruise = true;
    } else if (mode === 'drive') {
      if (document.pointerLockElement) document.exitPointerLock();
      this.followCam.pick(prev === 'director' ? this.focus : this.camera.position);
    } else {
      this.freeCam.enter(mode, this.camera);
    }
    this.cb.onMode?.(mode);
  }

  nextCar() { if (this.mode === 'drive') this.followCam.next(); }

  skipShot() {
    if (this.mode !== 'director') return;
    this.post.requestCapture(0.8);
    this.pendingShot = this.director.next();
  }

  colorScriptKey() {
    const env = this.env, a = this.atmo || {};
    const w = env.w || {};
    if ((w.storm ?? 0) > 0.5) return 'storm';
    if (this.cliffs?.active && ['golden', 'sunset', 'rainbow'].includes(env.preset)) return 'coast';
    if (PRESET_SCRIPT[env.preset] && env.preset !== 'dynamic') {
      const k = PRESET_SCRIPT[env.preset];
      return k === 'snow' && (this.fireworks && this.fireworks.showUntil > this.fireworks.time) ? 'festival' : k;
    }
    if ((w.rain ?? 0) > 0.3) return 'rain';
    if ((a.snow ?? 0) > 0.3) return 'snow';
    if ((w.fog ?? 0) > 0.6) return 'fog';
    const h = (env.clock / 60) % 24;
    if (h >= 8 && h < 17) return 'day';
    if (h >= 17 && h < 18.7) return 'golden';
    if (h >= 18.7 && h < 19.35) return 'sunset';
    if (h >= 19.35 && h < 20.3) return 'blue';
    if (h >= 5.5 && h < 6.2) return 'blue';
    if (h >= 6.2 && h < 8) return 'morning';
    return (this.fireworks && this.fireworks.showUntil > this.fireworks.time) ? 'festival' : 'night';
  }

  applyColorScript(dt) {
    const P = this.post, G = P?.grade?.uniforms;
    if (!G) return;
    const T = COLOR_SCRIPTS[this.colorScriptKey()] || COLOR_SCRIPTS.day;
    const k = dt >= 1 ? 1 : 1 - Math.exp(-Math.min(dt, 0.1) * 1.2);
    const toV = (v, t) => { v.x += (t[0] - v.x) * k; v.y += (t[1] - v.y) * k; v.z += (t[2] - v.z) * k; };
    toV(G.uShadow.value, T.sh); toV(G.uHigh.value, T.hi);
    G.uSaturation.value += (T.sat - G.uSaturation.value) * k;
    G.uContrast.value += (T.con - G.uContrast.value) * k;
    const lk = (this.look ??= { vig: T.vig, bloom: T.bloom, thr: T.thr, rad: T.rad });
    for (const q of ['vig', 'bloom', 'thr', 'rad']) lk[q] += (T[q] - lk[q]) * k;
    { const e = EXPO[this.colorScriptKey()] ?? 1; lk.expo = (lk.expo ?? e) + (e - (lk.expo ?? e)) * k; this.renderer.toneMappingExposure = (this.atmo?.exposure ?? 1) * (this.exposureMul ?? 1) * lk.expo; }
    G.uVignette.value = (P.vignetteBase ?? 0.18) + lk.vig - 0.18;
    { const kn = KNEE[this.colorScriptKey()] ?? 8; lk.knee = (lk.knee ?? kn) + (kn - (lk.knee ?? kn)) * k; G.uKnee.value = lk.knee; }
    if (P.bloom) { P.bloom.strength = lk.bloom * (P.bloomUser ?? 0.44) / 0.44; P.bloom.threshold = lk.thr; P.bloom.radius = lk.rad; }
    // light shafts toward the sun (or the moon by night)
    const S = P.shafts;
    if (S) {
      const key = this.colorScriptKey(), sp = SHAFTS[key] || SHAFTS.day, A = this.atmo || {};
      const sd = A.sunDir || [0, -1, 0];
      const byMoon = sd[1] < -0.04;
      const dir = byMoon ? (A.moonDir || sd) : sd;
      const v = (this._shaftV ??= new THREE.Vector3()).set(dir[0], dir[1], dir[2]).normalize().multiplyScalar(5000).add(this.camera.position);
      const fwd = (this._shaftF ??= new THREE.Vector3()); this.camera.getWorldDirection(fwd);
      const facing = fwd.dot(v.clone().sub(this.camera.position).normalize());
      v.project(this.camera);
      const ux = v.x * 0.5 + 0.5, uy = v.y * 0.5 + 0.5;
      const out = Math.max(0, -ux, ux - 1, -uy, uy - 1);
      let str = sp[0] * (facing > 0 ? 1 - THREE.MathUtils.smoothstep(out, 0.0, 0.7) : 0);
      if (byMoon) str *= Math.min(1, (A.moon ?? 0) * 1.2) * (dir[1] > 0 ? 1 : 0);
      else str *= THREE.MathUtils.smoothstep(sd[1], -0.03, 0.02);
      lk.shaft = (lk.shaft ?? str) + (str - (lk.shaft ?? str)) * Math.min(1, k * 4);
      S.strength = lk.shaft; S.threshold = sp[1];
      S.sun.set(ux, uy);
      const c = byMoon ? (A.rimCol || [0.5, 0.55, 0.7]) : (A.sunLight || [1, 0.8, 0.6]);
      const m = Math.max(c[0], c[1], c[2], 1e-4);
      S.color.setRGB(0.25 + 0.75 * c[0] / m, 0.25 + 0.75 * c[1] / m, 0.25 + 0.75 * c[2] / m);
    }
    const cu = this.clouds?.uniforms;
    if (cu?.uDirK) {
      const c = T.cl;
      cu.uDirK.value += (c.dir - cu.uDirK.value) * k; cu.uAmbK.value += (c.amb - cu.uAmbK.value) * k;
      cu.uLineK.value += (c.line - cu.uLineK.value) * k; cu.uMSK.value += (c.ms - cu.uMSK.value) * k;
      cu.uShadowK.value += (c.shadow - cu.uShadowK.value) * k;
      const t = cu.uShadeTint.value; t.r += (c.tint[0] - t.r) * k; t.g += (c.tint[1] - t.g) * k; t.b += (c.tint[2] - t.b) * k;
    }
  }


  // The canvas is always native (up to 2x); the quality tier and adaptive
  // scale set the internal resolution everything is rendered at, and the
  // post chain's output stage reconstructs the native image from it.
  applyResolution(resize = true) {
    const Q = QUALITY[this.qualityKey];
    const internal = Math.min(devicePixelRatio, Q.dpr) * (this.resScale ?? 1);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    if (this.post) this.post.internalPR = Math.min(internal, this.renderer.getPixelRatio());
    if (resize) this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.post.setSize(w, h);
    const ipr = this.post.internalPR ?? this.renderer.getPixelRatio();
    const db = new THREE.Vector2(Math.max(1, Math.round(w * ipr)), Math.max(1, Math.round(h * ipr))); // same rounding as the post chain
    this.reflection.setSize(db.x, db.y);
    if (this.clouds) { this.clouds.setSize(db.x, db.y); this.sky.uniforms.uRes.value.copy(db); }
    this.sky.setSize?.(db.x, db.y);
    worldUniforms.uResolution.value.copy(db);
    this.redrawPaused = true;
  }

  // world size of one internal pixel at unit distance (for pixel-size floors)
  pxScale() { return 2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2) / Math.max(1, worldUniforms.uResolution.value.y); }

  // ---------------------------------------------------------------- frame
  computeFocus() {
    // where the simulation should be densest: the ground point the camera looks at
    const cam = this.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    let dist = 40;
    if (dir.y < -0.05) dist = Math.min(260, cam.position.y / -dir.y);
    else dist = Math.min(120, 30 + cam.position.y);
    const f = cam.position.clone().addScaledVector(dir, dist);
    f.y = 0;
    this.focus.lerp(f, this.focusInit ? 0.08 : 1);
    this.focusInit = true;
    this.traffic.focusRadius = THREE.MathUtils.clamp(200 + cam.position.y * 0.9, 220, 420);
    this.peds.radius = THREE.MathUtils.clamp(160 + cam.position.y * 0.4, 160, 260);
  }

  updateFrame(dt) {
    const t = this.time;
    // living environment: time of day + weather drive the whole atmosphere
    if (this.env && this.envActive) {
      this.env.update(dt);
      this.atmo = this.env.compute();
      this.birds?.update(dt, this.time, this.atmo);
      this.seaMist?.update(dt, this.time, this.atmo, this.atmo.seaMist ?? 0);
      this.skyDecor?.update(dt, this.time, this.atmo, this.camera, this.pxScale());
      this.atmoKey = this.env.weatherKey;
      this.envRebuild = (this.envRebuild || 0) - dt;
      const rebuild = this.envRebuild <= 0;
      if (rebuild) this.envRebuild = this.game?.stage === 'timelapse' || this.env.trans ? 0.5 : 4;
      this.applyAtmosphere(this.atmo, rebuild);
      this.clockMinutes = this.env.clock;
      this.glowStatic.material.uniforms.uGain.value = 0.12 + 0.88 * (this.atmo.lightsOn ?? 1);
    } else if (this.atmoBlend < 1 && this.atmoFrom) {
      this.atmoBlend = Math.min(1, this.atmoBlend + dt / 3);
      const to = ATMOSPHERES[this.atmoKey];
      const k = this.atmoBlend * this.atmoBlend * (3 - 2 * this.atmoBlend);
      for (const key of Object.keys(to)) {
        const a = this.atmoFrom[key], b = to[key];
        if (Array.isArray(b)) this.atmo[key] = b.map((v, i) => a[i] + (v - a[i]) * k);
        else if (typeof b === 'number') this.atmo[key] = a + (b - a) * k;
      }
      const step = Math.floor(this.atmoBlend * 6);
      this.applyAtmosphere(this.atmo, step !== this.lastEnvStep || this.atmoBlend >= 1);
      this.lastEnvStep = step;
    }
    // camera
    if (this.pendingShot && !this.post.pendingCapture) {
      this.director.activate(this.pendingShot);
      this.pendingShot = null;
    }
    this.experiences.update(dt);
    if (this.pendingCruise && !this.post.pendingCapture) {
      this.pendingCruise = false;
      this.cruise.start(this.camera, this.cruiseStartAt || 0);
      this.cruiseStartAt = 0;
    }
    if (this.mode === 'cruise') {
      if (!this.pendingCruise) this.cruise.update(dt, this.camera);
    } else if (this.mode === 'director') {
      this.director.update(dt, t);
      this.director.apply(this.camera);
      if (this.director.shotEnding && !this.pendingShot) {
        this.post.requestCapture(this.rand() < 0.75 ? 1.1 : 0.0001);
        this.pendingShot = this.director.next();
      }
    } else if (this.mode === 'drive') this.followCam.update(dt);
    else if (this.mode === 'explore') {
      const g = this.game;
      this.vehicleEntry?.update(dt);
      this.hero.lockLook = !!this.vehicleEntry?.busy;
      this.hero.update(dt, this.input, this.heroCam.yaw, !g.dialogue && !g.photoView && g.stage === 'play' && !this.hero.down && !this.combat.wheelOpen);
      if (g.photoView) g.updatePhotoView(dt, this.camera);
      else this.heroCam.update(dt, this.hero);
    } else if (this.mode === 'photo') {
      this.hero.update(dt, this.input, this.heroCam.yaw, false);
      this.heroCam.update(dt, this.hero);
      this.post.focusDistance = this.camera.position.distanceTo(this.hero.pos) + 0.3;
    } else if (this.mode === 'finale') {
      this.hero.update(dt, this.input, this.heroCam.yaw, false);
    } else if (this.mode === 'still') { /* debug: camera placed by hand */ } else if (this.mode !== 'play') this.freeCam.update(dt);
    if (this.mode !== 'photo' && !(this.mode === 'explore' && this.game.photoView) && this.mode !== 'finale' && this.mode !== 'cruise') this.post.focusDistance = 0;
    if (this.camBlend) {
      const b = this.camBlend;
      b.t += dt;
      const e = THREE.MathUtils.smootherstep(b.t / b.dur, 0, 1);
      this._bq = this._bq || new THREE.Quaternion();
      this._bq.copy(this.camera.quaternion);
      this.camera.position.lerpVectors(b.pos, this.camera.position, e);
      this.camera.quaternion.copy(b.quat).slerp(this._bq, e);
      const fov = THREE.MathUtils.lerp(b.fov, this.camera.fov, e);
      if (b.t >= b.dur) this.camBlend = null;
      else { this._blendFov = this.camera.fov; this.camera.fov = fov; this.camera.updateProjectionMatrix(); this.camera.fov = this._blendFov; }
    }
    for (const ev of this.hero.events) {
      if (ev.type === 'step') this.audio.step(ev.run, this.atmo.wetness);
      if (ev.type === 'land') this.audio.step(true, this.atmo.wetness);
    }
    this.hero.events.length = 0;
    this.combat.update(dt, this.input, this.mode === 'explore' && !this.hero.down);
    // equipment layer on the rigged body: stance, weapon, hand IK (after the clip has posed it)
    if (this.mode === 'explore' || this.mode === 'photo' || this.mode === 'finale') this.rig?.update(dt);
    else this.rig?.hide();
    if (this.hero.down) this.updateDown(dt);
    // the player's car always simulates (parked when you are on foot)
    this.player.update(dt, this.input, this.mode === 'play');
    // the driver sits in the car (after the car has moved this frame)
    if (this.mode === 'play' && this.vehicleEntry?.seated) this.rig?.driving(dt);
    if (this.mode === 'play') this.chase.update(dt, this.player, t);
    if (this.mode === 'finale') this.game.finaleCamera(this.camera, this.game.finaleT || 0);
    const ob = this.traffic.obstacles[0];
    ob.x = this.player.pos.x; ob.z = this.player.pos.z; ob.v = this.player.speed;
    this.camera.updateMatrixWorld();
    this.fp?.update(dt);
    if (this.fireworks) this.fireworks.viewer = this.camera.position;
    this.syncOcean();
    if (this.snowfall) { this.snowfall.update(dt, this.camera, this.atmo); worldUniforms.uSnow.value = this.atmo.snow ?? 0; }
    this.lightShow?.update(dt);
    this.scatter?.update(this.camera.position);
    this.culler?.update(this.camera.position, (this.camera.position.y > 120 ? 1.6 : 1));

    // simulation
    this.computeFocus();
    this.traffic.setFocus(this.focus);
    this.peds.setFocus(this.focus);
    this.traffic.update(dt, t);
    this.peds.update(dt, t);

    // world animation
    worldUniforms.uTime.value = t;
    this.sky.update(t, dt, this.atmo.lightning, this.rand);
    // the sky dome is centred on the viewer (correct everywhere, including
    // destinations far from the city)
    this.sky.mesh.position.copy(this.camera.position);
    const flash = this.sky.flash;
    this.hemi.intensity = this.atmo.hemi + flash * 6;
    this.weather.update(flash);
    this.wheel.update(t);
    this.led.update(t);

    // dynamic lights & glows
    this.glowDyn.clear();
    this.traffic.render(t, this.glowDyn, this.camera);
    const actorMap = this.crowd?.ready ? this.crowd.assign(this.peds.peds, this.camera.position) : null;
    this.peds.render(this.camera, actorMap);
    this.crowd?.update(dt);
    this.streets.updateSignals(t, this.glowDyn, this.camera);
    this.props.updatePedSignals(t, this.glowDyn, this.camera);
    this.ambient.update(t, dt, this.glowDyn, this.traffic, this.camera);
    this.player.render(dt, t, this.glowDyn);
    this.game.update(dt, this.glowDyn);
    this.places.update(dt, t);
    this.missions.update(dt);
    this.interaction.update();
    this.worldEvents.update(dt);
    this.activities.update(dt);
    this.trackSafeSpot(dt);
    this.pickups?.update(dt, t);
    if (this.mode === 'play') {
      this.career.stats.topSpeed = Math.max(this.career.stats.topSpeed, this.player.speed);
      if (this.input.act('horn') !== this.hornOn) { this.hornOn = this.input.act('horn'); this.audio.horn(!!this.hornOn); }
    } else if (this.hornOn) { this.hornOn = 0; this.audio.horn(false); }
    this.landscape.update(t, dt, this.atmo, this.glowDyn, this.game.progress.stage >= 4);
    // location-aware ambience
    const lp = this.mode === 'play' ? this.player.pos : (this.hero.visible ? this.hero.pos : this.camera.position);
    const sea = THREE.MathUtils.clamp(1 - Math.abs(lp.x - 500) / 160, 0, 1);
    const fest = this.game.progress.stage >= 4 ? THREE.MathUtils.clamp(1 - lp.distanceTo(this.landscape.festival.stage) / 90, 0, 1) : 0;
    this.audio.ambience({ city: 0.35 + 0.65 * (1 - sea), sea, crowd: fest }, t);
    this.fireworks.material.uniforms.uPx.value = this.pxScale();
    this.fireworks.update(dt, this.glowDyn);
    this.sky.uniforms.uFw.value.copy(this.fireworks.skyFlash).multiplyScalar(0.12);
    this.sky.uniforms.uFwDir.value.copy(this.fireworks.skyFlashDir);
    this.glowDyn.commit();
    // sound & lens
    if (this.sky.thunder) {
      this.sky.thunder = false;
      const dist = this.lightning.strike(this.camera, this.rand);
      this.audio.thunder(dist);
    }
    this.lightning.update(this.sky.flash);
    this.updateAtmosphereFx(dt);
    this.audio.setRain(this.atmo.rain);
    const pc = this.player;
    this.audio.setEngine(this.mode === 'play', Math.min(1, Math.abs(pc.vLong || 0) / 50 + (pc.boosting ? 0.15 : 0)), Math.max(0, Math.min(1, (pc.acc || 0) / 10)), pc.boosting, this.mode === 'play' ? Math.min(1, Math.abs(pc.drift || 0) / 8) : 0);
    this.post.lens.uniforms.uAmount.value = 0; // the lens stays dry
    const lamps = this.lampSources;
    if (this.screenLight && !lamps.includes(this.screenLight)) lamps.push(this.screenLight);
    this.dynList = this.dynList || [];
    this.dynList.length = 0;
    // Solana Bay's traffic keeps simulating while the player is in the neon
    // district (same coordinates): its lights must not leak into it
    if (!this.neon?.active) {
      for (const d of this.traffic.dynLights) this.dynList.push(d);
      for (const d of this.ambient.dynLights) this.dynList.push(d);
      for (const d of this.player.lights) this.dynList.push(d);
      if (this.landscape.stageLight && (this.atmo.lightsOn ?? 1) > 0.3) this.dynList.push(this.landscape.stageLight);
    }
    for (const d of this.fireworks.lights) this.dynList.push(d);
    if (this.combat.flashLight.intensity > 0) this.dynList.push(this.combat.flashLight);
    this.lights.update(this.camera, lamps, this.dynList, t);
    // aerial perspective: far geometry fades into the horizon colour of the
    // sky behind it (warm toward the sun, cool away from it), not one global
    // grey; otherwise the far sea and skyline form a dark band at the horizon
    {
      const a = this.atmo, f = this.scene.fog;
      if (f && a.horK > 0.01 && a.horT && a.sunDir) {
        const d = this._fogDir || (this._fogDir = new THREE.Vector3());
        this.camera.getWorldDirection(d);
        const sl = Math.hypot(a.sunDir[0], a.sunDir[2]) || 1, dl = Math.hypot(d.x, d.z) || 1;
        const w = Math.max(0, Math.min(1, ((d.x * a.sunDir[0] + d.z * a.sunDir[2]) / (sl * dl)) * 0.5 + 0.5));
        // toward the sun the in-scattered glow is real but must not turn the
        // city into a sandstorm: lean less on the sun-side colour
        const t = (w * w * (3 - 2 * w)) * 0.3, k = 0.75 * Math.min(1, a.horK);
        f.color.setRGB(
          a.fog[0] + ((a.horA[0] + (a.horT[0] - a.horA[0]) * t) - a.fog[0]) * k,
          a.fog[1] + ((a.horA[1] + (a.horT[1] - a.horA[1]) * t) - a.fog[1]) * k,
          a.fog[2] + ((a.horA[2] + (a.horT[2] - a.horA[2]) * t) - a.fog[2]) * k);
      }
    }
    this.applyColorScript(dt);
    this.solanaGlb?.enforce();
    this.auroraLake?.enforce();
    this.cliffs?.enforce(dt);
    this.neon?.enforce();
  }

  setupShadows() {
    const skip = new Set(['sky', 'sea', 'fireworks', 'glowStatic', 'glowDynamic', 'volumeLights', 'lightning', 'farTraffic', 'carShadows', 'distantSkyline']);
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (!m || m.transparent || m.isMeshBasicMaterial || m.isShaderMaterial || skip.has(o.name) || skip.has(o.parent?.name)) return;
      o.receiveShadow = true;
      o.castShadow = o.name !== 'ground';
    });
  }

  // key light, shadow frustum, clouds, mist and smoke follow the atmosphere
  updateAtmosphereFx(dt) {
    const a = this.atmo;
    const sl = this.sunLight;
    const focus = this.mode === 'play' ? this.player.pos : (this.mode === 'explore' || this.mode === 'finale' || this.mode === 'photo') ? this.hero.pos : this.focus;
    const texel = 240 / sl.shadow.mapSize.x;
    // spend the shadow box on what is in front of the camera: shift it 50 m
    // along the view direction (at street level most of the view is ahead)
    const fwd = this._shadowFwd || (this._shadowFwd = new THREE.Vector3());
    this.camera.getWorldDirection(fwd);
    const fl = Math.hypot(fwd.x, fwd.z) || 1, ahead = this.camera.position.y < 60 ? 50 : 0;
    const fx = Math.round((focus.x + fwd.x / fl * ahead) / texel) * texel, fz = Math.round((focus.z + fwd.z / fl * ahead) / texel) * texel;
    sl.target.position.set(fx, 0, fz);
    sl.position.set(fx + this.sunDir.x * 2500, this.sunDir.y * 2500, fz + this.sunDir.z * 2500);
    sl.target.updateMatrixWorld();
    const keyStrength = sl.color.r + sl.color.g + sl.color.b;
    this.shadowFrame = (this.shadowFrame || 0) + 1;
    // shadow map refresh at 20 Hz (moving cars/people), immediately on big jumps
    const moved = Math.hypot(fx - (this.shadowFx ?? 1e9), fz - (this.shadowFz ?? 1e9)) > 12;
    if (this.shadowsOn && keyStrength > 0.05 && (this.shadowFrame % 3 === 0 || moved)) { this.renderer.shadowMap.needsUpdate = true; this.shadowFx = fx; this.shadowFz = fz; }
    // volumetric clouds
    const cu = this.clouds.uniforms;
    cu.uTime.value = this.time;
    cu.uCover.value = a.cloudCover;
    // storms: dense, dark-based cloud bodies with structure, not a flat deck
    // fair-weather cumulus need body to show lit faces and shaded cores
    cu.uDensity.value = a.lightning ? 1.7 : (this.env.w?.storm ?? 0) > 0.5 ? 1.45 : 1.55;
    cu.uStorm.value = THREE.MathUtils.smoothstep(this.env.w?.storm ?? 0, 0.2, 0.8);
    cu.uFlash.value = this.sky.flash;
    cu.uFlashDir.value.copy(this.lightning.dir);
    const sunEl = a.sunDir ? a.sunDir[1] : -1;
    const sunUp = sunEl > 0.0 && a.sun && (a.sun[0] + a.sun[1] + a.sun[2]) > 0.05;
    // after sunset the clouds, a kilometre or two up, still see the sun:
    // they glow with the pink-orange afterglow until it is ~6 deg below
    const after = !sunUp && sunEl > -0.11 ? THREE.MathUtils.smoothstep(sunEl, -0.11, -0.01) : 0;
    const ld = sunUp || after > 0 ? a.sunDir : a.moonDir;
    cu.uLightDir.value.set(ld[0], Math.max(0.05, ld[1]), ld[2]).normalize();
    const lk = 0.55 * (1 + 1.2 * cu.uStorm.value); // storm: the low sun rakes the towers' flanks
    if (sunUp) cu.uLightCol.value.setRGB(a.sun[0] * lk, a.sun[1] * lk, a.sun[2] * lk);
    else if (after > 0) cu.uLightCol.value.setRGB(1.0 * after * 0.55, 0.42 * after * 0.55, 0.5 * after * 0.55).addScalar(0).add(new THREE.Color(a.rimCol[0] * a.moon * 0.3, a.rimCol[1] * a.moon * 0.3, a.rimCol[2] * a.moon * 0.3));
    else cu.uLightCol.value.setRGB(a.rimCol[0] * a.moon * 0.6, a.rimCol[1] * a.moon * 0.6, a.rimCol[2] * a.moon * 0.6);
    cu.uAmbTop.value.setRGB(a.zenith[0] * 3 + a.hemiSky[0] * 0.15, a.zenith[1] * 3 + a.hemiSky[1] * 0.15, a.zenith[2] * 3 + a.hemiSky[2] * 0.15);
    // cloud undersides: lit by the sky (cool) and, at night, by the city glow; the
    // sun's colour belongs on the lit faces, not in the fill (or every cloud turns salmon)
    {
      const lo = a.lightsOn ?? 0, gk = 0.85 * lo * lo;
      const hl = (a.horizon[0] + a.horizon[1] + a.horizon[2]) / 3;
      const hz = (i) => a.horizon[i] * 0.35 + hl * 0.65; // the horizon's warmth, mostly desaturated
      cu.uAmbBottom.value.setRGB(a.glow[0] * gk + hz(0) * 0.14 + a.zenith[0] * 1.2, a.glow[1] * gk + hz(1) * 0.14 + a.zenith[1] * 1.2, a.glow[2] * gk + hz(2) * 0.14 + a.zenith[2] * 1.2);
    }
    cu.uFw.value.copy(this.fireworks.skyFlash).multiplyScalar(0.25);
    cu.uFwDir.value.copy(this.fireworks.skyFlashDir);
    if (this.cloudsOn !== false) { this.clouds.render(this.camera); this.sky.uniforms.tClouds.value = this.clouds.texture; }
    this.sky.renderAurora(this.renderer, this.camera);
    this.sky.uniforms.uVolOn.value = this.cloudsOn !== false ? 1 : 0;
    // light shafts in the mist
    this.volumes.uniforms.uMist.value = (a.mist ?? 1) * (0.6 + a.rain * 0.6);
    this.volumes.begin();
    if (this.volumeBudget) {
      this.volumes.addLamps(this.lampSources, this.camera.position, this.volumeBudget);
      const bm = this.landscape.beam;
      if (bm && (a.lightsOn ?? 1) > 0.2) this.volumes.add(bm.pos.x, bm.pos.y, bm.pos.z, bm.dir.x, bm.dir.y, bm.dir.z, 1400, 70, 1.0, 0.92, 0.75, 1.6 * (a.lightsOn ?? 1));
      const cam = this.camera.position;
      let n = 0;
      for (const d of [...this.player.lights.slice(0, 1), ...this.traffic.dynLights]) {
        if (!d.dir || n > 22) continue;
        if (d.pos.distanceTo(cam) > 140) continue;
        n++;
        this.volumes.add(d.pos.x, d.pos.y, d.pos.z, d.dir.x, d.dir.y - 0.02, d.dir.z, 22, 5.5, d.color[0], d.color[1], d.color[2], d.priority > 5 ? 0.7 : 0.45);
      }
    }
    this.volumes.commit();
    // smoke takes the ambient of the hour
    // smoke is lit like the haze it hangs in (never darker than the sky behind
    // it, which read as black blotches on bright snowy and twilight skies)
    { const fg = a.fog || a.hemiSky; this.fireworks.smoke.uniforms.uAmb.value.setRGB(fg[0] * 1.05 + a.hemiSky[0] * 0.08 + 0.006, fg[1] * 1.05 + a.hemiSky[1] * 0.08 + 0.006, fg[2] * 1.05 + a.hemiSky[2] * 0.08 + 0.008); }
  }

  renderReflection(force = false) {
    if (!this.reflection.enabled) return;
    // high above the streets the mirror image changes slowly: refresh it every other frame
    this.reflFrame = (this.reflFrame || 0) + 1;
    if (!force && this.camera.position.y > 40 && (this.reflFrame & 1)) return;
    // dry streets far from open water: the mirror pass buys almost nothing,
    // so skip it (materials fall back to image-based reflections)
    const cp = this.camera.position;
    const nearWater = cp.x > 300 || cp.y > 30 || Math.abs(cp.z - 300) < 90 && cp.x < -150;
    if (!force && !this.neon?.active && !this.auroraLake?.active && !nearWater && (this.atmo.wetness ?? 0) < 0.3) { worldUniforms.uReflOn.value = 0; return; }
    this.sky.uniforms.uVolOn.value = 0;
    const hide = [this.streets.ground, this.streets.sea, this.oceanNear, this.streets.canalWater, this.weather.group, this.traffic.shadows, this.peds.shadows, this.ambient.cone, this.scatter?.group, this.crowd?.group, this.snowfall?.mesh, ...(this.extraReflHide || [])].filter(Boolean);
    const vis = hide.map((o) => o.visible);
    hide.forEach((o) => { o.visible = false; });
    worldUniforms.uReflOn.value = 0;
    // in the neon district the blurred mirror would smear stars into blotches
    const su = this.sky.uniforms, starsWas = [su.uStars?.value, su.uMilky?.value];
    if (this.neon?.active && typeof starsWas[0] === 'number') { su.uStars.value = 0; su.uMilky.value = 0; }
    this.reflection.update(this.scene, this.camera);
    if (this.neon?.active && typeof starsWas[0] === 'number') { su.uStars.value = starsWas[0]; su.uMilky.value = starsWas[1]; }
    worldUniforms.uReflOn.value = 1;
    hide.forEach((o, i) => { o.visible = vis[i]; });
    worldUniforms.uReflMatrix.value.copy(this.reflection.textureMatrix);
    this.sky.uniforms.uVolOn.value = this.cloudsOn !== false ? 1 : 0;
  }

  tick() {
    if (this.contextLost) return;
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, 1 / 20);
    this.input.pollGamepad(dt);
    if (this.paused) {
      // a resize clears the canvas: redraw the held frame so menus keep their backdrop
      if (this.redrawPaused) { this.redrawPaused = false; this.post.render(0.0001, this.time); }
      return;
    }
    this.time += dt;
    this.clockMinutes += dt / 10;
    this.renderer.info.reset();
    const t0 = performance.now();
    this.updateFrame(dt);
    const t1 = performance.now();
    // GPU frame time where the browser exposes timer queries (diagnostics)
    const gl = this.renderer.getContext();
    if (this.gpuExt === undefined) this.gpuExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const ext = this.gpuExt;
    let q = null;
    if (ext && !this.gpuQuery) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    this.renderReflection();
    this.post.render(dt, this.time);
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); this.gpuQuery = q; }
    else if (ext && this.gpuQuery && gl.getQueryParameter(this.gpuQuery, gl.QUERY_RESULT_AVAILABLE)) {
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(this.gpuQuery, gl.QUERY_RESULT) / 1e6; this.gpuMs = this.gpuMs == null ? ms : this.gpuMs * 0.8 + ms * 0.2; }
      gl.deleteQuery(this.gpuQuery); this.gpuQuery = null;
    }
    // auto quality: if the GPU cannot hold ~55 fps for several seconds of
    // real play, step the preset down once (the player can turn this off)
    if (this.autoQuality && !this.aqLocked && this.gpuMs != null && (this.mode === 'explore' || this.mode === 'play') && document.visibilityState === 'visible') {
      this.aqT = this.gpuMs > 18.5 ? (this.aqT || 0) + raw : Math.max(0, (this.aqT || 0) - raw * 2);
      const order = ['ultra', 'high', 'balanced', 'low'];
      const i = order.indexOf(this.qualityKey);
      // image quality comes first: automatic stepping never goes below High
      if (this.aqT > 6 && i < order.length - 1 && !this.aqStepped && order.indexOf(order[i + 1]) <= order.indexOf('high')) {
        this.aqStepped = true;
        this.aqT = 0; this.gpuMs = null;
        this.cb.onAutoQuality?.(order[i + 1]);
      }
    }
    const t2 = performance.now();
    const D = this.diag || (this.diag = { frames: new Float32Array(240), i: 0, update: 0, submit: 0 });
    D.frames[D.i++ % 240] = raw * 1000;
    D.update = D.update * 0.9 + (t1 - t0) * 0.1;
    D.submit = D.submit * 0.9 + (t2 - t1) * 0.1;
    // adaptive resolution: hold the frame rate by gently scaling pixels
    this.frameEma = this.frameEma == null ? raw : this.frameEma * 0.95 + raw * 0.05;
    this.adaptT = (this.adaptT || 0) + raw;
    if (this.adaptive !== false && this.adaptT > 2 && document.visibilityState === 'visible') {
      this.adaptT = 0;
      const s0 = this.resScale ?? 1;
      let s1 = s0;
      const hi = this.resMax ?? 1, lo = Math.min(hi, this.resMin ?? 0.6);
      if (this.frameEma > 1 / 55) s1 = Math.max(lo, s0 - 0.06);
      else if (this.frameEma < 1 / 68) s1 = Math.min(hi, s0 + 0.03);
      else if (s0 > hi) s1 = hi;
      if (s1 !== s0) {
        this.resScale = s1;
        this.applyResolution();
      }
    }
    // stats & adaptive safety net
    this.fpsAcc += raw; this.fpsFrames++;
    if (this.fpsAcc >= 1) {
      this.fps = this.fpsFrames / this.fpsAcc;
      this.fpsAcc = 0; this.fpsFrames = 0;
      this.cb.onStats?.({ fps: this.fps, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles });
    }
    this.cb.onFrame?.();
  }

  // ---------------------------------------------------------------- gameplay glue
  registerInteractions() {
    const I = this.interaction;
    // story characters, viewpoints, elevator
    I.add((h) => this.game.interactables(h));
    // vehicles: your own, traffic, parked
    I.add((h, inCar) => {
      if (inCar) return [];
      const out = [];
      const P = this.player;
      if (Math.hypot(h.x - P.pos.x, h.z - P.pos.z) < 3.6 && Math.abs(h.y - P.pos.y) < 2) out.push({ pos: P.pos, action: 'drive', kind: 'vehicle', los: false, prio: 1, label: t('prompt.drive', { car: t(`vehicles.${P.vid}`) }), act: () => this.enterCar() });
      for (const c of this.traffic.cars) {
        if (!c.active || c.v > 7) continue;
        if (Math.abs(c.x - h.x) > 4 || Math.abs(c.z - h.z) > 4) continue;
        if (Math.hypot(c.x - h.x, c.z - h.z) < Math.max(3.2, c.len * 0.55)) out.push({ pos: { x: c.x, z: c.z }, action: 'drive', kind: 'vehicle', los: false, label: t('prompt.take', { car: t(`vehicles.${c.type}`) }), act: () => this.takeVehicle({ traffic: c }) });
      }
      for (const s of this.traffic.parked) {
        if (s.taken || Math.abs(s.x - h.x) > 4 || Math.abs(s.z - h.z) > 4) continue;
        if (Math.hypot(s.x - h.x, s.z - h.z) < 3.3) out.push({ pos: s, action: 'drive', kind: 'vehicle', los: false, label: t('prompt.take', { car: t(`vehicles.${s.type}`) }), act: () => this.takeVehicle({ parked: s }) });
      }
      return out;
    });
    // talk to passers-by
    I.add((h, inCar) => {
      if (inCar) return [];
      const p = this.peds.nearest(h.x, h.z, 2.4);
      if (!p) return [];
      return [{ pos: p, action: 'interact', kind: 'talk', los: false, label: t('prompt.talk'), act: () => {
        this.peds.converse(p, h.x, h.z, this.time, 6);
        // locals help: every other conversation points you somewhere new
        this.talkCount = (this.talkCount || 0) + 1;
        const dir = this.talkCount % 2 ? this.chatter.directions(p) : null;
        this.ui.subtitle(t('npc.passerby'), dir || this.chatter.line());
      } }];
    });
    // shops and places
    I.add((h, inCar) => {
      if (inCar) return [];
      const out = [];
      for (const pl of this.places.list) if (Math.hypot(h.x - pl.pos.x, h.z - pl.pos.z) < 2.8) out.push({ pos: pl.pos, action: 'interact', kind: 'shop', prio: 0.5, label: t(`places.${pl.id}.prompt`), act: () => { if (this.career.discover(pl.id)) this.ui.toast(t('career.discovered', { place: t(`places.${pl.id}.name`) })); this.ui.shop(pl); } });
      return out;
    });
    // mission givers
    I.add((h) => this.missions.candidates(h));
    // seats, coffee carts, buskers, postcards, car meets
    I.add((h, inCar) => this.activities.candidates(h, inCar));
    // items on the street and vending machines
    I.add((h, inCar) => this.pickups?.candidates(h, inCar) || []);
    this.events.on('civilianHit', () => this.ui.toast(t('combat.civilian')));
  }

  takeVehicle({ traffic, parked }) {
    if (this.vehicleEntry?.busy) return;
    const P = this.player;
    if (traffic) {
      P.setVehicle(traffic.type, traffic.paint.clone());
      P.place(traffic.x, traffic.z, traffic.yaw);
      traffic.active = false;
      const ped = this.peds.peds.find((q) => !q.active);
      if (ped) { Object.assign(ped, { active: true, x: traffic.x + Math.cos(traffic.yaw) * 2, z: traffic.z - Math.sin(traffic.yaw) * 2, y: 0.05, mode: 'walk', idle: 0 }); this.peds.panic(ped, P.pos, this.time); }
      this.ui.toast(t('vehicles.jacked', { car: t(`vehicles.${traffic.type}`) }));
    } else if (parked) {
      parked.taken = true;
      if (parked.collider) { parked.collider.x0 = parked.collider.x1 = 1e9; }
      P.setVehicle(parked.type, parked.paint.clone());
      P.place(parked.x, parked.z, parked.yaw);
    }
    this.enterCar();
  }

  // Swap every procedural person for a rigged, motion-captured human. Each
  // replacement keeps the gameplay fields the old character carried.
  upgradePeople(Q) {
    const H = this.humans;
    this.crowd.buildHumans(H, Q.tex === 'low' ? 12 : Q.tex === 'medium' ? 18 : 26);
    const swap = (old, id, opts = {}) => {
      const a = H.actor(id, opts);
      if (!a) return old;
      if (old?.root) {
        a.root.position.copy(old.root.position); a.root.rotation.copy(old.root.rotation); a.root.visible = old.root.visible;
        for (const k of ['home', 'baseYaw', 'curYaw']) if (old[k] !== undefined) a[k] = old[k];
        old.root.parent?.add(a.root); old.root.parent?.remove(old.root);
      }
      return a;
    };
    // shopkeepers, by role
    const ROLE = { cafe: 'Chef_Female_01', guns: 'Security_Male_01', dealer: 'Business_Male_02', garage: 'Delivery_Male_01', tailor: 'Female_Adult_12', clinic: 'Female_Adult_03' };
    for (const p of this.places.list) if (p.npc && ROLE[p.id]) p.npc = swap(p.npc, ROLE[p.id], { height: H.avatars[ROLE[p.id]]?.g === 'f' ? 1.66 : 1.78 });
    // mission givers (Captain Ines) and the story's Mara
    for (const n of this.missions.npcs || []) n.ch = swap(n.ch, 'Female_Adult_03', { height: 1.68, style: 1 });
    this.game.mara = swap(this.game.mara, 'Female_Adult_08', { height: 1.66 });
    // the street musician is created on demand by its world event
    this.worldEvents.buskerFactory = () => H.actor('Male_Adult_09', { height: 1.79, style: 1 });
    // the player's own body (third-person view) — guns move to the new hand
    const hero = this.hero;
    const body = swap(hero.char, 'Male_Adult_05', { height: 1.8, style: 0 });
    if (body !== hero.char) {
      body.avatarId = 'Male_Adult_05';
      hero.char = body;
      for (const g of Object.values(this.combat.guns)) body.arms[0].hand.add(g);
    }
  }

  setPlayerOutfit(id) {
    const H = this.humans;
    if (!H?.ready) return;
    const AV = { harbor: 'Male_Adult_05', sunset: 'Male_Adult_09', midnight: 'Business_Male_02', coastal: 'Delivery_Male_01', festival: 'Male_Adult_09' };
    const want = AV[id] || 'Male_Adult_05';
    const hero = this.hero;
    if (hero.char.avatarId === want) return;
    const a = H.actor(want, { height: 1.8 });
    if (!a) return;
    a.avatarId = want;
    a.root.position.copy(hero.char.root.position);
    hero.char.root.parent?.add(a.root); hero.char.root.parent?.remove(hero.char.root);
    hero.char = a;
    for (const g of Object.values(this.combat.guns)) a.arms[0].hand.add(g);
  }

  // Scanned materials on hero surfaces that were still flat colours:
  // weathered grey planks on the pier deck, real rock on the lighthouse island.
  async dressWithScans() {
    const P = this.pier || { x0: 440, x1: 640, z0: 96, z1: 112 };
    const deckMat = await this.assets.pbrMaterial('wood_planks_grey', { repeat: [(P.x1 - P.x0) / 1.5, (P.z1 - P.z0) / 1.5] });
    cityLitPatch(deckMat, this.lights, 'pierDeck', 0.7);
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(P.x1 - P.x0, P.z1 - P.z0).rotateX(-Math.PI / 2), deckMat);
    deck.position.set((P.x0 + P.x1) / 2, 1.6 + 0.128, (P.z0 + P.z1) / 2);
    deck.receiveShadow = true; deck.name = 'pierDeck';
    this.scene.add(deck);
    const isl = this.landscape.island;
    if (isl) {
      const rock = await this.assets.pbrMaterial('rock_face_01', { repeat: [10, 6], params: { color: new THREE.Color(0.8, 0.78, 0.74) } });
      cityLitPatch(rock, this.lights, 'islandRock', 0.6);
      isl.material = rock;
      isl.geometry.deleteAttribute('color');
    }
  }

  // Fireworks launch zones spread over the whole map: offshore barges along
  // the entire coast, the lighthouse island, the tallest rooftops, parks,
  // the canal, the beach festival and the far edges of the city.
  fireworkZones() {
    const Z = [];
    for (let z = -660; z <= 660; z += 110) { Z.push({ x: 580, y: 0, z, kind: 'barge' }); Z.push({ x: 900, y: 0, z: z + 55, kind: 'barge' }); }
    const lh = this.landscape.lighthouse; if (lh) Z.push({ x: lh.x - 40, y: 4, z: lh.z + 30, kind: 'island' });
    const roofs = this.layout.landmarks.filter((l) => l.kind === 'tower' || l.kind === 'hero' || l.kind === 'condo').sort((a, b) => b.h - a.h).slice(0, 10);
    for (const l of roofs) Z.push({ x: l.x, y: l.h + 2, z: l.z, kind: 'roof', lift: -40 });
    for (const [x, z] of [[-50, 150], [-300, 350], [-480, -260], [0, 640], [0, -640], [-640, 0], [-640, 520], [-600, -560], [200, 420], [200, -420], [462, 150]]) Z.push({ x, y: 0, z, kind: 'park' });
    return Z;
  }

  // keep both ocean layers in step with the sky, sun, moon and fireworks,
  // and move the detailed wave patch with the camera (snapped to its grid)
  syncOcean() {
    if (!this.oceanNear) return;
    const a = this.atmo, U = this.sky.uniforms;
    const cam = this.camera.position;
    const step = 900 / 360;
    const cx = Math.round(Math.max(cam.x, 492 + 430) / step) * step, cz = Math.round(cam.z / step) * step;
    this.oceanNear.position.set(cx, -0.55, cz);
    this.oceanNear.visible = cam.x > 150 || cam.y > 60;
    for (const m of [this.mats.water, this.oceanNear.material]) {
      const u = m.uniforms;
      u.tSkyLUT.value = U.tSkyLUT.value; u.uSkyGain.value = U.uSkyGain.value;
      u.uSunDir.value.copy(U.uSunDir.value); u.uSunDisk.value.copy(U.uSunDisk.value);
      u.uMoonDir.value.copy(U.uMoonDir.value); u.uMoon.value = U.uMoon.value; u.uNightBase.value.copy(U.uNightBase.value);
      u.uFw.value.copy(this.fireworks.skyFlash).multiplyScalar(0.35); u.uFwDir.value.copy(this.fireworks.skyFlashDir);
      if (a?.sunLight) u.uSunLight.value.setRGB(...a.sunLight);
      if (a?.hemiSky) u.uAmb.value.setRGB(...a.hemiSky);
      u.uWaveAmp.value = 0.7 + (a?.rain ?? 0) * 0.5 + (a?.lightning ?? 0) * 0.6;
      u.uNearRect.value.set(cx, cz, this.oceanNear.visible ? 450 : 0, 450);
    }
  }

  // bring an owned car to the kerb of the nearest road beside the player
  deliverCar(id, paint) {
    const h = this.hero.pos;
    const ax = Math.round(h.x / 100) * 100, sz = Math.round(h.z / 100) * 100;
    let x, z, yaw;
    if (Math.abs(h.x - ax) < Math.abs(h.z - sz) && ax <= 400) { const side = h.x >= ax ? 1 : -1; x = ax + side * 5.6; z = h.z + 6; yaw = side > 0 ? 0 : Math.PI; }
    else { const side = h.z >= sz ? 1 : -1; x = h.x + 6; z = sz + side * 5.6; yaw = side > 0 ? -Math.PI / 2 : Math.PI / 2; }
    this.player.setVehicle(id, paint);
    this.player.place(x, z, yaw);
    this.audio.horn?.(true); setTimeout(() => this.audio.horn?.(false), 250);
    this.ui.notify(t('garage.title'), t('shop.delivered', { car: t(`vehicles.${id}`) }));
    this.userWaypoint = { x, z };
  }

  spawnOwnedCar(id, place) {
    const [x, z, yaw] = place.spawn;
    this.career.selected = id;
    this.player.setVehicle(id, this.career.paints?.[id]);
    this.player.place(x, z, yaw);
    this.ui.toast(t('shop.delivered', { car: t(`vehicles.${id}`) }));
  }

  damagePlayer(amount, from) {
    const h = this.hero;
    if (h.down || this.cruise.active) return;
    if (this.mode === 'play') { this.player.condition = Math.max(0, this.player.condition - amount * 0.8); amount *= 0.35; }
    h.hp -= amount;
    h.lastHit = this.time;
    this.audio.hurt?.();
    const who = this.mode === 'play' ? this.player.pos : h.pos;
    const ang = Math.atan2(from.x - who.x, from.z - who.z) - (this.cameraYaw?.() ?? 0);
    this.ui.damage?.(ang, amount);
    if (h.hp <= 0) this.knockOut();
  }

  knockOut() {
    const h = this.hero;
    h.hp = 0; h.down = true; this.downT = 0;
    if (this.mode === 'play') this.exitCar();
    this.combat.aimBlend = 0;
    this.ui.down?.(true);
  }

  updateDown(dt) {
    this.downT += dt;
    const r = this.hero.char.root;
    r.rotation.x = -Math.min(1, this.downT / 0.8) * 1.45;
    if (this.downT > 4.5) {
      const cl = this.places.get('clinic');
      this.hero.down = false;
      this.hero.hp = 100;
      r.rotation.x = 0;
      this.hero.place(cl.pos.x - 1.5, cl.pos.z, -Math.PI / 2, cl.pos.y);
      this.heroCam.reset(this.hero);
      const fee = Math.min(300, Math.round(this.career.money * 0.1));
      this.career.money -= fee;
      this.combat.clearEnemies();
      this.post.requestCapture(1.2);
      this.ui.down?.(false);
      this.ui.toast(t('career.clinic', { amount: fee }));
      this.game.save();
    }
  }

  // on foot → driver's seat: walk to the door, open it, sit, close it
  enterCar() {
    const E = this.vehicleEntry;
    if (E?.busy) return; // one vehicle action at a time: the running sequence owns the character
    if (E && this.mode === 'explore' && this.player.speed < 1.5 && this.hero.visible) {
      this.player.vel.set(0, 0);
      E.enter(() => this.enterCarNow());
      return;
    }
    this.enterCarNow();
  }

  enterCarNow() {
    // the car owns the body now: no walking state may survive into the drive
    const h = this.hero;
    h.autoMove = null; h.vel.set(0, 0, 0); h.ghost = false; h.sitting = false; h.crouch = false; h.lockLook = false;
    if (this.activities) this.activities.sitting = null;
    this.career?.unlock('first_drive');
    this.hero.visible = false;
    this.setMode('play', { blend: 0.85 });
    this.cb.onMode?.('play');
  }

  exitCar() {
    const E = this.vehicleEntry;
    if (E?.busy) return;
    // at walking pace: open the door and step out; at speed: bail out beside the car
    if (E && !E.busy && this.player.speed < 3 && this.mode === 'play') {
      this.audio.horn(false);
      const P = this.player;
      P.vel.set(0, 0);
      E.layout();
      P.root.updateMatrixWorld(true);
      const seat = E.toWorld(E.geo.seat);
      this.hero.place(seat.x, seat.z, P.yaw, this.layout.groundY(seat.x, seat.z));
      this.hero.visible = true; this.hero.sitting = true; this.hero.ghost = true;
      E.seated = false; E.seatK = 1;
      this.heroCam.reset(this.hero); this.heroCam.pitch = 0.05;
      this.setMode('explore', { blend: 0.7 });
      this.cb.onMode?.('explore');
      E.exit(() => { this.heroCam.reset(this.hero); });
      return;
    }
    if (E) { E.cancel(); E.seated = false; E.seatK = 0; }
    this.audio.horn(false);
    const p = this.player.pos, y = this.player.yaw;
    this.hero.place(p.x + Math.cos(y) * 2.4, p.z - Math.sin(y) * 2.4, y);
    this.hero.visible = true;
    this.player.vel.set(0, 0);
    this.heroCam.reset(this.hero);
    this.heroCam.pitch = 0.05;
    this.setMode('explore', { blend: 0.7 });
    this.cb.onMode?.('explore');
  }

  // small JPEG of the current frame for the photo album
  async thumbnail(w, h) {
    this.post.render(0.0001, this.time);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const src = this.renderer.domElement;
    const sa = src.width / src.height, da = w / h;
    let sw = src.width, sh = src.height, sx = 0, sy = 0;
    if (sa > da) { sw = sh * da; sx = (src.width - sw) / 2; } else { sh = sw / da; sy = (src.height - sh) / 2; }
    c.getContext('2d').drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  }

  async capture() {
    this.post.render(0.0001, this.time);
    return new Promise((resolve) => this.renderer.domElement.toBlob(resolve, 'image/png'));
  }

  cameraYaw() {
    const d = new THREE.Vector3();
    this.camera.getWorldDirection(d);
    return Math.atan2(-d.x, -d.z);
  }
}
