// Procedural sound design with WebAudio: rain bed, thunder, engine, tyres,
// impacts, firework launches and booms delayed by distance, and a soft
// ambient pad for romantic moments. No audio files are loaded.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(ctx.destination);
    // shared noise buffer
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // buses
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.5; this.musicBus.connect(this.master);
    this.ambBus = ctx.createGain(); this.ambBus.gain.value = 0.8; this.ambBus.connect(this.master);
    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = 1; this.sfxBus.connect(this.master);
    if (this.pendingVolumes) this.setVolumes(this.pendingVolumes);
    // rain bed: two filtered noise layers (hiss + patter)
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.rainGain.connect(this.ambBus);
    for (const [type, f, q, g] of [['highpass', 2500, 0.3, 0.22], ['bandpass', 900, 0.6, 0.12]]) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      const gn = ctx.createGain(); gn.gain.value = g;
      src.connect(flt).connect(gn).connect(this.rainGain);
      src.start();
    }
    // engine: two detuned saws through a low-pass, plus a sub sine
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 600; this.engFilter.Q.value = 2;
    this.engFilter.connect(this.engGain).connect(this.sfxBus);
    this.eng = [];
    for (const [type, det] of [['sawtooth', 0], ['sawtooth', 7], ['sine', -1200]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = 40; o.detune.value = det;
      o.connect(this.engFilter); o.start(); this.eng.push(o);
    }
    // tyre squeal
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
    const skid = ctx.createBufferSource(); skid.buffer = this.noise; skid.loop = true;
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1800; sf.Q.value = 6;
    skid.connect(sf).connect(this.skidGain).connect(this.sfxBus); skid.start();
    // nitro whoosh
    this.boostGain = ctx.createGain(); this.boostGain.gain.value = 0;
    const bs = ctx.createBufferSource(); bs.buffer = this.noise; bs.loop = true;
    const bf = ctx.createBiquadFilter(); bf.type = 'lowpass'; bf.frequency.value = 500;
    bs.connect(bf).connect(this.boostGain).connect(this.sfxBus); bs.start();
    // reverb-ish delay for booms
    this.echo = ctx.createDelay(1.5); this.echo.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.35;
    const ef = ctx.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 900;
    this.echo.connect(ef).connect(fb).connect(this.echo);
    ef.connect(this.sfxBus);
    // location ambience: city hum, surf, festival crowd
    const loop = (type, f, q, bus) => {
      const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = f; flt.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(flt).connect(g).connect(bus); src.start(0, Math.random());
      return { g, flt };
    };
    this.cityHum = loop('lowpass', 220, 0.7, this.ambBus);
    this.surf = loop('bandpass', 500, 0.4, this.ambBus);
    this.crowd = loop('bandpass', 700, 1.6, this.ambBus);
    this.music('golden');
  }

  setVolumes(v) {
    this.pendingVolumes = v;
    if (!this.ctx) return;
    this.master.gain.setTargetAtTime(v.mute ? 0 : v.master, this.t, 0.1);
    this.musicBus.gain.setTargetAtTime(v.music * 0.6, this.t, 0.1);
    this.ambBus.gain.setTargetAtTime(v.ambient, this.t, 0.1);
    this.sfxBus.gain.setTargetAtTime(v.sfx ?? 1, this.t, 0.1);
  }

  ambience({ city = 0.5, sea = 0, crowd = 0 }, time) {
    if (!this.ctx) return;
    this.cityHum.g.gain.setTargetAtTime(city * 0.12, this.t, 0.8);
    // surf swells in a slow rhythm
    const swell = 0.55 + 0.45 * Math.sin(time * 0.55) * Math.sin(time * 0.21 + 1);
    this.surf.g.gain.setTargetAtTime(sea * 0.2 * swell, this.t, 0.4);
    this.surf.flt.frequency.setTargetAtTime(380 + swell * 500, this.t, 0.4);
    this.crowd.g.gain.setTargetAtTime(crowd * 0.07 * (0.8 + 0.2 * Math.sin(time * 1.7)), this.t, 0.5);
  }

  step(run, wet) {
    if (!this.ctx) return;
    this.burstNoise(run ? 0.09 : 0.07, wet > 0.5 ? 2600 : 900, (run ? 0.12 : 0.07) * (0.8 + Math.random() * 0.4));
    if (wet > 0.5) this.burstNoise(0.12, 5000, 0.03);
  }

  shutter() {
    this.burstNoise(0.03, 6000, 0.25);
    setTimeout(() => this.burstNoise(0.05, 3000, 0.18), 70);
  }

  // generative score: soft pad chords and a sparse plucked arpeggio
  music(mood) {
    if (!this.ctx) { this.pendingMood = mood; return; }
    this.mood = mood;
    if (!this.musicTimer) {
      this.nextBar = this.t + 0.5;
      this.bar = 0;
      this.musicTimer = setInterval(() => this.scheduleMusic(), 250);
    }
  }

  scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const moods = {
      golden: { bpm: 72, chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 67]] },
      night: { bpm: 60, chords: [[57, 60, 64, 71], [53, 57, 60, 67], [48, 55, 60, 64], [52, 55, 59, 62]] },
      romance: { bpm: 66, chords: [[62, 66, 69, 73], [59, 62, 66, 69], [55, 59, 62, 66], [57, 61, 64, 69]] },
    };
    const m = moods[this.mood] || moods.night;
    const barLen = (60 / m.bpm) * 4;
    while (this.nextBar < this.t + 1.5) {
      const chord = m.chords[this.bar % m.chords.length];
      const t0 = this.nextBar;
      const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);
      // pad
      for (const n of chord) {
        const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(n - 12);
        const g = ctx.createGain();
        const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.035, t0 + barLen * 0.35); g.gain.linearRampToValueAtTime(0, t0 + barLen * 1.05);
        o.connect(f).connect(g).connect(this.musicBus); o.start(t0); o.stop(t0 + barLen * 1.1);
      }
      // arpeggio
      for (let k = 0; k < 8; k++) {
        if (Math.random() < 0.35) continue;
        const n = chord[(k * 3 + this.bar) % chord.length] + (k % 4 === 3 ? 12 : 0);
        const tn = t0 + k * barLen / 8;
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(n + 12);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, tn); g.gain.linearRampToValueAtTime(0.03, tn + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, tn + 1.4);
        o.connect(g).connect(this.musicBus); g.connect(this.echo); o.start(tn); o.stop(tn + 1.5);
      }
      this.nextBar += barLen;
      this.bar++;
    }
  }

  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  setRain(amount) {
    if (!this.ctx) return;
    this.rainGain.gain.setTargetAtTime(amount * 0.55, this.t, 0.8);
  }

  setEngine(on, rpm01, load, boost, skid) {
    if (!this.ctx) return;
    const f = 38 + rpm01 * 120;
    for (const o of this.eng) o.frequency.setTargetAtTime(f, this.t, 0.05);
    this.engFilter.frequency.setTargetAtTime(300 + rpm01 * 1400 + load * 600, this.t, 0.08);
    this.engGain.gain.setTargetAtTime(on ? 0.05 + load * 0.06 : 0, this.t, 0.1);
    this.boostGain.gain.setTargetAtTime(boost ? 0.3 : 0, this.t, 0.15);
    this.skidGain.gain.setTargetAtTime(Math.min(0.25, skid * 0.25), this.t, 0.06);
  }

  burstNoise(dur, freq, gain, delay = 0, echo = false) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
    const g = ctx.createGain();
    const t0 = this.t + delay;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(f).connect(g).connect(this.sfxBus);
    if (echo) g.connect(this.echo);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.1);
  }

  thunder(distance = 2000) {
    const d = Math.min(6, distance / 340);
    this.burstNoise(4.5, 160, 0.9, d, true);
    this.burstNoise(1.2, 400, 0.4, d + 0.05);
  }

  impact(strength) { this.burstNoise(0.35, 900 + strength * 200, Math.min(0.8, 0.15 + strength * 0.05)); }

  boom(distance, big = 1) {
    const d = distance / 340;
    this.burstNoise(1.8, 220, 0.6 * big * Math.min(1, 300 / distance), d, true);
    this.burstNoise(0.25, 1400, 0.25 * big * Math.min(1, 300 / distance), d);
    // crackle tail
    for (let k = 0; k < 6; k++) this.burstNoise(0.05, 4000, 0.05, d + 0.5 + Math.random() * 1.2);
  }

  whistle(distance) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    const g = ctx.createGain();
    const t0 = this.t + distance / 340;
    o.frequency.setValueAtTime(1800, t0);
    o.frequency.exponentialRampToValueAtTime(700, t0 + 1.6);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.03 * Math.min(1, 300 / distance), t0 + 0.1);
    g.gain.linearRampToValueAtTime(0, t0 + 1.6);
    o.connect(g).connect(this.sfxBus);
    o.start(t0); o.stop(t0 + 1.7);
  }

  chime() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    [880, 1320, 1760].forEach((f, k) => {
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ctx.createGain(); const t0 = this.t + k * 0.07;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.08, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.8);
      o.connect(g).connect(this.sfxBus); o.start(t0); o.stop(t0 + 0.9);
    });
  }

  tone(freq, dur, gain, type = 'sine', delay = 0, slide = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = ctx.createGain(); const t0 = this.t + delay;
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t0 + dur);
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(gain, t0 + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
    o.connect(g).connect(this.sfxBus); o.start(t0); o.stop(t0 + dur + 0.05);
  }

  gunshot(kind, dist = 0) {
    const fall = Math.min(1, 40 / Math.max(10, dist));
    const d = dist / 340;
    const P = { pistol: [0.18, 2600, 0.55], smg: [0.12, 3200, 0.42], shotgun: [0.45, 1400, 0.85], rifle: [0.22, 3400, 0.6], enemy: [0.16, 2400, 0.5] }[kind] || [0.2, 2600, 0.5];
    this.burstNoise(P[0], P[1], P[2] * fall, d);
    this.burstNoise(P[0] * 3, 500, P[2] * 0.4 * fall, d, true);
    this.tone(140, 0.08, 0.25 * fall, 'sine', d, 0.4);
  }
  reload() { this.burstNoise(0.05, 5000, 0.12); this.burstNoise(0.06, 3000, 0.14, 0.35); this.burstNoise(0.04, 6000, 0.15, 0.6); }
  click() { this.burstNoise(0.03, 7000, 0.12); }
  hit() { this.tone(1500, 0.05, 0.06, 'square'); }
  ping() { this.tone(2400, 0.12, 0.05, 'triangle', 0, 0.7); }
  cash() { this.tone(1046, 0.12, 0.07, 'triangle'); this.tone(1568, 0.3, 0.07, 'triangle', 0.08); }
  hurt() { this.burstNoise(0.12, 300, 0.4); }
  horn(on) {
    if (!this.ctx) return;
    if (on && !this.hornNodes) {
      const ctx = this.ctx; const g = ctx.createGain(); g.gain.value = 0.0; g.connect(this.sfxBus);
      const os = [392, 494].map((f) => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 1400; o.connect(fl).connect(g); o.start(); return o; });
      g.gain.setTargetAtTime(0.07, this.t, 0.01);
      this.hornNodes = { g, os };
    } else if (!on && this.hornNodes) {
      const { g, os } = this.hornNodes; g.gain.setTargetAtTime(0, this.t, 0.02); os.forEach((o) => o.stop(this.t + 0.2)); this.hornNodes = null;
    }
  }
  siren(level) {
    if (!this.ctx) return;
    if (level > 0.01 && !this.sirenNodes) {
      const ctx = this.ctx; const g = ctx.createGain(); g.gain.value = 0; g.connect(this.sfxBus);
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 700;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.55; const lg = ctx.createGain(); lg.gain.value = 260; lfo.connect(lg).connect(o.frequency);
      o.connect(g); o.start(); lfo.start();
      this.sirenNodes = { g, o, lfo };
    }
    if (this.sirenNodes) {
      this.sirenNodes.g.gain.setTargetAtTime(level * 0.05, this.t, 0.2);
      if (level <= 0.01) { const n = this.sirenNodes; n.o.stop(this.t + 0.5); n.lfo.stop(this.t + 0.5); this.sirenNodes = null; }
    }
  }

  // gentle evolving pad (romantic finale)
  pad(on) {
    if (!this.ctx) return;
    if (on && !this.padNodes) {
      const ctx = this.ctx;
      const g = ctx.createGain(); g.gain.value = 0; g.connect(this.sfxBus);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1200; f.connect(g);
      const notes = [220, 277.18, 329.63, 415.3, 493.88];
      const osc = notes.map((n, k) => { const o = ctx.createOscillator(); o.type = k % 2 ? 'triangle' : 'sine'; o.frequency.value = n; o.detune.value = (k - 2) * 4; o.connect(f); o.start(); return o; });
      g.gain.linearRampToValueAtTime(0.05, this.t + 6);
      this.padNodes = { g, osc };
    } else if (!on && this.padNodes) {
      const { g, osc } = this.padNodes;
      g.gain.linearRampToValueAtTime(0, this.t + 3);
      osc.forEach((o) => o.stop(this.t + 3.2));
      this.padNodes = null;
    }
  }
}
