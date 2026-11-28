import * as THREE from 'three';
import { t, fmtMoney, fmtTime } from '../i18n/i18n.js';
import { PIER } from '../world/layout.js';
import { Character } from './character.js';

// ----------------------------------------------------------------------------
// MissionManager. Each mission is data + a few hooks:
//   giver  : where it is offered (a yellow beacon + "Start mission" prompt)
//   steps  : ordered objectives; each step has a target and a check()
//   timer  : optional limit; reward: money (and unlocks via career.done)
// All text comes from locale keys missions.<id>.*
// ----------------------------------------------------------------------------

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// time-trial route along the bay and through downtown
const SPRINT = [[404, -300], [404, -500], [300, -605], [100, -600], [0, -500], [0, -300], [0, -100], [100, 0], [300, 0], [404, 100], [404, 300], [404, 480]];

export function missionDefs(app) {
  const A = app;
  const CAPE = V(404, 0, 652);
  return [
    {
      // the connected introduction: a person with a reason, your car, a
      // drive to a new place, a show over the water, and a new activity
      id: 'harbor', type: 'story', giver: V(437, 0.25, 124), reward: 1200,
      npc: { skin: '#a8714f', top: '#203247', top2: '#e8e2d2', bottom: '#1c232c', hair: '#d9d4cc', jacket: true, seed: 71, name: 'npc.ines' },
      start(m) { m.data = {}; A.ui.subtitle(t('npc.ines'), t('missions.harbor.brief')); },
      steps: [
        { obj: 'missions.harbor.o1', target: () => (A.mode === 'play' ? null : A.player.pos.clone()), check: () => A.mode === 'play' },
        { obj: 'missions.harbor.o2', target: () => CAPE, radius: 16, inCar: true },
        { obj: 'missions.harbor.o3', target: () => null,
          onEnter: (m) => {
            m.data.t3 = A.time;
            A.career.discover('cape');
            A.ui.banner(t('missions.harbor.capeName'), t('missions.harbor.capeSub'));
            const hr = (A.env.clock / 60) % 24;
            if (hr > 6 && hr < 19.5) { A.post.requestCapture(2.0); A.env.clock = 21.4 * 60; }
            setTimeout(() => A.fireworks.show(new THREE.Vector3(560, 2, 600), 45), 2500);
            A.ui.subtitle(t('npc.ines'), t('missions.harbor.call'));
          },
          check: (m) => A.time - (m.data.t3 ?? A.time) > 22 },
      ],
      done() { A.ui.notify(t('missions.harbor.unlockTitle'), t('missions.harbor.unlock')); },
    },
    {
      id: 'courier', type: 'side', giver: V(424, 0.25, -152), reward: 450, repeatable: true,
      start(m) { m.data = { t0: A.time }; A.audio.chime(); },
      timer: 170,
      steps: [
        { obj: 'missions.courier.o1', target: () => V(421, 0.25, -150), radius: 6, onFoot: true },
        { obj: 'missions.courier.o2', target: () => V(-250, 0.15, 336.6), radius: 3.5, onEnter: () => A.ui.subtitle(t('npc.lin'), t('missions.courier.line1')) },
      ],
      done(m) { A.ui.subtitle(t('npc.client'), t('missions.courier.thanks')); },
    },
    {
      id: 'sprint', type: 'race', giver: V(398, 0, -290), reward: 0, repeatable: true, needsCar: true,
      start(m) { m.data = { cp: 0, t0: A.time }; A.ui.banner(t('missions.sprint.title'), t('missions.sprint.go')); },
      steps: SPRINT.map(([x, z], i) => ({ obj: 'missions.sprint.cp', vars: { n: i + 1, total: SPRINT.length }, target: () => V(x, 0, z), radius: 11, ring: true, inCar: true })),
      done(m) {
        const tt = A.time - m.data.t0;
        const medal = tt < 62 ? 'gold' : tt < 80 ? 'silver' : tt < 105 ? 'bronze' : 'none';
        const pay = { gold: 900, silver: 550, bronze: 300, none: 100 }[medal];
        m.result = { time: tt, medal };
        A.ui.banner(t('missions.sprint.finish', { time: fmtTime(tt) }), t(`missions.medal.${medal}`));
        A.career.earn(pay, t('missions.sprint.title'));
        if (A.player.topSpeed * 3.6 > 220) A.career.unlock('speed_demon');
      },
    },
    {
      id: 'pier', type: 'combat', giver: V(436, 0.25, 92), reward: 900, requires: () => A.career.done.courier,
      start(m) {
        const W = A.combat;
        if (W.ammo.pistol.mag + W.ammo.pistol.reserve < 36) W.ammo.pistol.reserve += 36;
        W.equip(W.owned.smg ? 'smg' : 'pistol');
        W.spawnEnemies([
          { x: PIER.x0 + 45, z: PIER.z1 - 3, yaw: -Math.PI / 2 }, { x: PIER.x0 + 70, z: PIER.z1 - 2.5, yaw: -Math.PI / 2 },
          { x: PIER.x0 + 95, z: PIER.z1 - 4, yaw: -Math.PI / 2 }, { x: PIER.x0 + 125, z: PIER.z0 + 4, yaw: -Math.PI / 2 },
          { x: PIER.x0 + 140, z: PIER.z1 - 3, yaw: -Math.PI / 2 },
        ], { bounds: { x0: PIER.x0 + 2, x1: PIER.x1 - 30, z0: PIER.z0 + 1, z1: PIER.z1 - 1 } });
        A.ui.subtitle(t('npc.reyes'), t('missions.pier.brief'));
      },
      steps: [
        { obj: 'missions.pier.o1', target: () => V(PIER.x0 + 10, 1.7, (PIER.z0 + PIER.z1) / 2), radius: 14 },
        { obj: 'missions.pier.o2', dyn: () => ({ n: A.combat.enemiesLeft }), target: () => { const e = A.combat.enemies.find((x) => !x.dead); return e ? e.pos : null; }, check: () => A.combat.enemiesLeft === 0 },
        { obj: 'missions.pier.o3', target: () => V(436, 0.25, 92), radius: 3.5 },
      ],
      cleanup() { setTimeout(() => A.combat.clearEnemies(), 6000); },
      done() { A.ui.subtitle(t('npc.reyes'), t('missions.pier.thanks')); A.ui.toast(t('shop.unlockedArms')); },
    },
    {
      id: 'lens', type: 'explore', giver: V(-36, 0.16, 128), reward: 600,
      start(m) { m.data = { base: A.game.progress.views.length }; if (A.game.progress.stage < 2) A.game.progress.stage = Math.max(A.game.progress.stage, 2); },
      steps: [{ obj: 'missions.lens.o1', dyn: (m) => ({ n: Math.min(3, A.game.progress.views.length - m.data.base) }), target: () => null, check: (m) => A.game.progress.views.length - m.data.base >= 3 }],
    },
    {
      id: 'drift', type: 'challenge', giver: V(-386, 0.15, -262), reward: 0, repeatable: true, needsCar: true, timer: 75,
      start(m) { m.data = { base: A.player.driftScore }; },
      steps: [{ obj: 'missions.drift.o1', dyn: (m) => ({ n: Math.max(0, A.player.driftScore - m.data.base + Math.round(A.player.driftCombo)), goal: 4000 }), target: () => null, inCar: true, check: (m) => A.player.driftScore - m.data.base >= 4000 }],
      done() { A.career.earn(650, t('missions.drift.title')); if (A.career.meetBonus) { A.career.meetBonus = false; A.career.earn(300, t('events.meet.title')); } },
    },
  ];
}

export class MissionManager {
  constructor(app, beacon) {
    this.app = app;
    this.defs = missionDefs(app);
    this.active = null;
    this.offer = null;
    // mission givers who are people, not just beacons
    this.npcs = this.defs.filter((d) => d.npc).map((d) => {
      const ch = new Character(app.lights, d.npc);
      ch.root.position.copy(d.giver).add(new THREE.Vector3(1.4, 0, 0));
      ch.root.rotation.y = -Math.PI / 2;
      app.scene.add(ch.root);
      return { d, ch };
    });
    this.markers = this.defs.map((d) => {
      const m = beacon('#ffd23f', 1.1, 26);
      m.position.copy(d.giver);
      app.scene.add(m);
      return m;
    });
    // checkpoint ring for races
    const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 0.6), transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(6, 0.35, 10, 48), ringMat);
    this.ring.visible = false;
    app.scene.add(this.ring);
    this.target = beacon('#ffd23f', 1.4, 60);
    this.target.visible = false;
    app.scene.add(this.target);
  }

  def(id) { return this.defs.find((d) => d.id === id); }
  available(d) { return (!this.app.career.done[d.id] || d.repeatable) && (!d.requires || d.requires()) && !this.active; }

  // the interaction system asks for nearby mission givers
  candidates(h) {
    if (this.active) return [];
    const out = [];
    for (const d of this.defs) {
      if (!this.available(d)) continue;
      if (Math.hypot(h.x - d.giver.x, h.z - d.giver.z) < (d.needsCar ? 8 : 3.2)) out.push({ id: `mission:${d.id}`, pos: d.giver, action: 'interact', kind: 'mission', label: d.npc ? t('prompt.talkTo', { name: t(d.npc.name) }) : t('prompt.mission', { name: t(`missions.${d.id}.title`) }), act: () => this.app.ui.briefing(d, () => this.start(d.id)), inCar: !!d.needsCar });
    }
    return out;
  }

  start(id) {
    const d = this.def(id);
    if (!d || this.active) return;
    if (d.needsCar && this.app.mode !== 'play') { this.app.ui.toast(t('missions.needCar')); return; }
    this.active = { d, step: 0, t0: this.app.time, data: {} };
    d.start?.(this.active);
    this.app.ui.banner(t(`missions.${d.id}.title`), t(`missionType.${d.type}`));
    this.enterStep();
  }

  enterStep() {
    const m = this.active;
    const s = m.d.steps[m.step];
    s?.onEnter?.(m);
  }

  fail(reason) {
    const m = this.active;
    if (!m) return;
    this.active = null;
    m.d.cleanup?.(m);
    this.ring.visible = false; this.target.visible = false;
    this.app.ui.banner(t('missions.failed'), t(reason));
    this.app.ui.timer(null);
  }

  complete() {
    const m = this.active;
    const d = m.d, C = this.app.career;
    this.active = null;
    this.ring.visible = false; this.target.visible = false;
    this.app.ui.timer(null);
    d.done?.(m);
    if (!m.result) this.app.ui.banner(t('missions.passed'), t(`missions.${d.id}.title`));
    if (d.reward) C.earn(d.reward, t(`missions.${d.id}.title`));
    C.done[d.id] = m.result || true;
    C.unlock('first_mission');
    if (this.defs.every((x) => C.done[x.id])) C.unlock('all_missions');
    d.cleanup?.(m);
    this.app.audio.chime();
    this.app.game.save();
  }

  // what the HUD shows for the active mission
  objective() {
    const m = this.active;
    if (!m) return null;
    const s = m.d.steps[m.step];
    const vars = { ...(s.vars || {}), ...(s.dyn ? s.dyn(m) : {}) };
    return { text: t(s.obj, vars), pos: s.target?.() || null };
  }

  update(dt) {
    const A = this.app;
    const time = A.time;
    this.markers.forEach((mk, i) => {
      const d = this.defs[i];
      mk.visible = this.available(d) && A.game.stage !== 'title';
      mk.material.uniforms.uTime.value = time;
      const dc = Math.hypot(A.camera.position.x - mk.position.x, A.camera.position.z - mk.position.z);
      mk.material.uniforms.uAlpha.value = THREE.MathUtils.smoothstep(dc, 5, 18);
    });
    for (const n of this.npcs) {
      const dc = Math.hypot(A.camera.position.x - n.ch.root.position.x, A.camera.position.z - n.ch.root.position.z);
      n.ch.root.visible = dc < 80 && A.game.stage !== 'title';
      if (n.ch.root.visible) n.ch.animate(dt, 0, true, 0, 0, this.available(n.d) && dc < 9 ? 1 : 0);
    }
    const m = this.active;
    if (!m) return;
    const s = m.d.steps[m.step];
    const who = A.mode === 'play' ? A.player.pos : A.hero.pos;
    if (m.d.timer) {
      const left = m.d.timer - (time - m.t0);
      A.ui.timer(Math.max(0, left));
      if (left <= 0) { this.fail('missions.timeUp'); return; }
    } else if (m.d.type === 'race') A.ui.timer(time - m.t0);
    if (A.hero.down) { this.fail('missions.downFail'); return; }
    const tp = s.target?.();
    // visuals: race ring or a tall beacon at the objective
    if (tp && s.ring) {
      this.ring.visible = true; this.target.visible = false;
      this.ring.position.set(tp.x, 4.5, tp.z);
      const nx = m.d.steps[m.step + 1]?.target?.() || tp;
      this.ring.rotation.set(0, Math.atan2(nx.x - tp.x, nx.z - tp.z), 0);
      this.ring.material.color.setRGB(3, 2.2 + Math.sin(time * 6) * 0.4, 0.6);
    } else if (tp && s.radius) {
      this.ring.visible = false; this.target.visible = true;
      this.target.position.set(tp.x, tp.y ?? 0, tp.z);
      this.target.material.uniforms.uTime.value = time;
      const dc = Math.hypot(A.camera.position.x - tp.x, A.camera.position.z - tp.z);
      this.target.material.uniforms.uAlpha.value = THREE.MathUtils.smoothstep(dc, 5, 20);
    } else { this.ring.visible = false; this.target.visible = false; }
    let ok = false;
    if (s.check) ok = s.check(m);
    else if (tp && s.radius) {
      const inRange = Math.hypot(who.x - tp.x, who.z - tp.z) < s.radius && Math.abs(who.y - (tp.y ?? who.y)) < 4;
      ok = inRange && (!s.inCar || A.mode === 'play') && (!s.onFoot || A.mode === 'explore');
    }
    if (s.inCar && A.mode !== 'play' && m.d.type === 'race') { this.fail('missions.leftCar'); return; }
    if (ok) {
      if (s.ring) A.audio.ping?.();
      m.step++;
      if (m.step >= m.d.steps.length) this.complete();
      else this.enterStep();
    }
  }
}
