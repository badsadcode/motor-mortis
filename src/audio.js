// Sound: everything is synthesised live with the Web Audio API. There are no sound files.
//
// Two kinds of sound:
//   - Continuous voices that follow the player every frame: engine, tyre screech,
//     off-road rumble, and one "pack" engine for the nearest rival.
//   - One-shots fired by game events (race.sounds queue): guns, hits, crashes,
//     explosions, boost, countdown beeps, jingles.
//
// Browsers only allow audio after a key press or click, so the context is created
// lazily by unlock(), which main.js calls on the first input.

const MUTE_KEY = 'motor-mortis-muted';
const HEAR_RADIUS = 420;   // px: one-shots further than this from the camera are skipped

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    try { this.muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { /* storage blocked: fine */ }
    this.repairClock = 0;
  }

  /** Create the audio graph. Safe to call many times; only the first call (from a user gesture) builds it. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(comp).connect(ctx.destination);

    // one second of white noise, reused by every noisy sound
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.engine = this._engineVoice(0.0);
    this.pack = this._engineVoice(0.0);
    this.screech = this._noiseVoice('bandpass', 1900, 7);
    this.rumble = this._noiseVoice('lowpass', 260, 0.7);
  }

  toggleMute() {
    this.muted = !this.muted;
    try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch (e) { /* ignore */ }
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  // ------------------------------------------------------------------ continuous voices

  _engineVoice() {
    const ctx = this.ctx;
    const saw = ctx.createOscillator(); saw.type = 'sawtooth';
    const sq = ctx.createOscillator(); sq.type = 'square';
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 4;
    const gain = ctx.createGain(); gain.gain.value = 0;
    const sqGain = ctx.createGain(); sqGain.gain.value = 0.5;
    saw.connect(filter); sq.connect(sqGain).connect(filter);
    filter.connect(gain).connect(this.master);
    saw.start(); sq.start();
    return { saw, sq, filter, gain };
  }

  _noiseVoice(type, freq, q) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    const gain = ctx.createGain(); gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    return { src, filter, gain };
  }

  /** Call every frame. Pass race = null to silence the continuous voices (menus, pause). */
  update(dt, race, listener) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, k = 0.04;
    const set = (param, v) => param.setTargetAtTime(v, t, k);

    const p = race?.player;
    if (!p || p.dead || race.state === 'countdown' && !p.input.throttle) {
      // idle engine during countdown, silence elsewhere
      const idle = race && race.state === 'countdown' && !p?.dead;
      set(this.engine.gain.gain, idle ? 0.07 : 0);
      if (idle) this._setEngine(this.engine, 0, 0.2, p.def.mass);
      set(this.pack.gain.gain, 0);
      set(this.screech.gain.gain, 0);
      set(this.rumble.gain.gain, 0);
      return;
    }

    // player engine: fake gearbox so it revs up, drops, revs up again
    const sf = Math.min(1.3, p.speed / p.def.maxSpeed);
    this._setEngine(this.engine, sf, p.input.throttle, p.def.mass);
    set(this.engine.gain.gain, 0.08 + 0.06 * p.input.throttle);

    // tyre screech from sideways slip
    const r = p.right;
    const slip = Math.abs(p.vx * r.x + p.vy * r.y);
    const offroad = p.surface === 2 || p.surface === 3;   // grass, sand
    set(this.screech.gain.gain, offroad ? 0 : Math.min(0.16, Math.max(0, slip - 35) / 500));
    set(this.rumble.gain.gain, offroad ? Math.min(0.35, p.speed / 300) : 0);

    // nearest rival engine, quieter with distance
    let near = null, nd = Infinity;
    for (const c of race.cars) {
      if (c === p || c.dead) continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < nd) { nd = d; near = c; }
    }
    if (near && nd < 220) {
      this._setEngine(this.pack, Math.min(1.3, near.speed / near.def.maxSpeed), near.input.throttle, near.def.mass, 1.07);
      set(this.pack.gain.gain, 0.07 * (1 - nd / 220));
    } else set(this.pack.gain.gain, 0);

    // repair zone ratchet
    if (p.surface === 6 && p.health < p.maxHealth) {
      this.repairClock -= dt;
      if (this.repairClock <= 0) { this.repairClock = 0.13; this._blip(1400 + Math.random() * 300, 0.03, 0.05, 'square'); }
    }
  }

  _setEngine(v, speedFrac, throttle, mass, detune = 1) {
    const gears = 4;
    const g = Math.min(gears - 1, Math.floor(speedFrac * gears));
    const rpm = Math.min(1.2, speedFrac * gears - g);
    const pitch = (1.25 - (mass - 0.8) * 0.35) * detune;   // light cars whine, heavy cars growl
    const f = (48 + 62 * rpm + g * 9) * pitch;
    const t = this.ctx.currentTime;
    v.saw.frequency.setTargetAtTime(f, t, 0.03);
    v.sq.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    v.filter.frequency.setTargetAtTime(300 + 1400 * throttle + 500 * speedFrac, t, 0.05);
  }

  // ------------------------------------------------------------------ one-shots

  /** Play one non-positional sound by name (menus). Silent until audio is unlocked. */
  play(name) { if (this.ctx) this[`sfx_${name}`]?.(1, 0, {}); }

  /** Play queued game events. listener = {x, y} (camera centre). */
  playEvents(events, listener) {
    if (!this.ctx) { events.length = 0; return; }
    let shots = 0;
    for (const e of events) {
      let vol = 1, pan = 0;
      if (e.x !== undefined) {
        const dx = e.x - listener.x, dy = e.y - listener.y, d = Math.hypot(dx, dy);
        if (d > HEAR_RADIUS) continue;
        vol = 1 / (1 + (d / 110) ** 2);
        pan = Math.max(-0.9, Math.min(0.9, dx / 260));
      }
      if (e.name === 'shoot' && ++shots > 4) continue;   // cap machine-gun spam per frame
      const fn = this[`sfx_${e.name}`];
      if (fn) fn.call(this, vol * (e.vol ?? 1), pan, e);
    }
    events.length = 0;
  }

  _out(vol, pan) {
    const g = this.ctx.createGain(); g.gain.value = vol;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = pan;
      g.connect(p).connect(this.master);
    } else g.connect(this.master);
    return g;
  }

  _env(gain, t0, attack, peak, decay) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  _noiseHit(out, { type = 'lowpass', freq = 1000, toFreq = null, q = 1, peak = 0.5, decay = 0.2, at = 0 }) {
    const ctx = this.ctx, t0 = ctx.currentTime + at;
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (toFreq) f.frequency.exponentialRampToValueAtTime(toFreq, t0 + decay);
    const g = ctx.createGain();
    this._env(g, t0, 0.004, peak, decay);
    src.connect(f).connect(g).connect(out);
    src.start(t0, Math.random() * 0.5); src.stop(t0 + decay + 0.05);
  }

  _tone(out, { type = 'sine', freq = 440, toFreq = null, peak = 0.3, attack = 0.005, decay = 0.2, at = 0 }) {
    const ctx = this.ctx, t0 = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, t0 + attack + decay);
    const g = ctx.createGain();
    this._env(g, t0, attack, peak, decay);
    o.connect(g).connect(out);
    o.start(t0); o.stop(t0 + attack + decay + 0.05);
  }

  _blip(freq, decay, peak, type = 'triangle') { this._tone(this._out(1, 0), { type, freq, decay, peak }); }

  sfx_shoot(vol, pan) {
    const out = this._out(vol * 0.85, pan);
    this._noiseHit(out, { type: 'highpass', freq: 900, peak: 0.5, decay: 0.05 });
    this._tone(out, { type: 'square', freq: 160, toFreq: 55, peak: 0.25, decay: 0.05 });
  }

  sfx_hit(vol, pan) {        // bullet into a car: metallic tink
    this._tone(this._out(vol * 0.35, pan), { type: 'triangle', freq: 2100 + Math.random() * 600, toFreq: 1100, peak: 0.4, decay: 0.05 });
  }

  sfx_ricochet(vol, pan) {
    this._tone(this._out(vol * 0.15, pan), { type: 'sine', freq: 2600, toFreq: 1400, peak: 0.3, decay: 0.09 });
  }

  sfx_crash(vol, pan, e) {   // e.vol carries impact strength 0..1
    const s = Math.min(1, e.strength ?? 0.5);
    const out = this._out(vol * (0.3 + 0.7 * s), pan);
    this._noiseHit(out, { freq: 700 + 900 * s, toFreq: 200, peak: 0.6, decay: 0.12 + 0.2 * s });
    this._tone(out, { freq: 90, toFreq: 40, peak: 0.6, decay: 0.12 + 0.15 * s });
    if (s > 0.5) this._tone(out, { type: 'triangle', freq: 900 + Math.random() * 400, toFreq: 500, peak: 0.12, decay: 0.25, at: 0.01 });
  }

  sfx_thunk(vol, pan) {      // prop knocked over
    this._tone(this._out(vol * 0.25, pan), { type: 'triangle', freq: 220, toFreq: 120, peak: 0.4, decay: 0.08 });
  }

  sfx_explosion(vol, pan) {
    const out = this._out(vol, pan);
    this._noiseHit(out, { freq: 3500, toFreq: 120, peak: 0.9, decay: 1.1 });
    this._tone(out, { freq: 70, toFreq: 22, peak: 0.9, attack: 0.01, decay: 0.7 });
    this._noiseHit(out, { type: 'bandpass', freq: 400, q: 2, peak: 0.4, decay: 0.5, at: 0.08 });
  }

  sfx_boost(vol, pan) {
    const out = this._out(vol * 0.6, pan);
    this._tone(out, { type: 'sawtooth', freq: 180, toFreq: 900, peak: 0.2, attack: 0.02, decay: 0.35 });
    this._noiseHit(out, { type: 'bandpass', freq: 600, toFreq: 3000, q: 1.5, peak: 0.35, decay: 0.4 });
  }

  // ---- pickups and special weapons
  sfx_pickup(vol, pan) {     // crate smashed: crunch + sparkle
    const out = this._out(vol * 0.8, pan);
    this._noiseHit(out, { type: 'bandpass', freq: 900, q: 1.2, peak: 0.45, decay: 0.12 });
    this._tone(out, { type: 'square', freq: 660, peak: 0.09, decay: 0.06, at: 0.03 });
    this._tone(out, { type: 'square', freq: 990, peak: 0.08, decay: 0.08, at: 0.08 });
  }
  sfx_ready() {              // the item roulette landed
    const out = this._out(1, 0);
    [784, 1047].forEach((f, i) => this._tone(out, { type: 'triangle', freq: f, peak: 0.16, decay: 0.12, at: i * 0.07 }));
  }
  sfx_rocket(vol, pan) {
    const out = this._out(vol, pan);
    this._noiseHit(out, { type: 'bandpass', freq: 2500, toFreq: 500, q: 1.4, peak: 0.55, decay: 0.45 });
    this._tone(out, { type: 'sawtooth', freq: 160, toFreq: 70, peak: 0.12, decay: 0.3 });
  }
  sfx_missile(vol, pan) {    // the Wreath Seeker: a mournful rising wail
    const out = this._out(vol, pan);
    this._tone(out, { type: 'triangle', freq: 300, toFreq: 1200, peak: 0.2, attack: 0.05, decay: 0.7 });
    this._noiseHit(out, { type: 'bandpass', freq: 1800, toFreq: 700, q: 1.5, peak: 0.35, decay: 0.6 });
  }
  sfx_lockon() { this._tone(this._out(1, 0), { type: 'square', freq: 1320, peak: 0.12, decay: 0.05 }); }
  sfx_blast(vol, pan) {      // rocket / mine explosion: a bit smaller than a car going up
    const out = this._out(vol * 0.85, pan);
    this._noiseHit(out, { freq: 3000, toFreq: 150, peak: 0.8, decay: 0.75 });
    this._tone(out, { freq: 90, toFreq: 30, peak: 0.7, attack: 0.01, decay: 0.45 });
  }
  sfx_mine(vol, pan) {       // clunk on the tarmac, then an arming chirp
    const out = this._out(vol, pan);
    this._noiseHit(out, { type: 'lowpass', freq: 600, peak: 0.5, decay: 0.08 });
    this._tone(out, { type: 'square', freq: 1800, peak: 0.06, decay: 0.04, at: 0.5 });
  }
  sfx_oil(vol, pan) {        // glorp
    const out = this._out(vol, pan);
    this._tone(out, { type: 'sine', freq: 220, toFreq: 60, peak: 0.4, decay: 0.25 });
    this._noiseHit(out, { type: 'lowpass', freq: 500, peak: 0.3, decay: 0.2 });
  }
  sfx_spin(vol, pan) {       // someone hit the oil
    const out = this._out(vol * 0.7, pan);
    this._noiseHit(out, { type: 'bandpass', freq: 1500, toFreq: 900, q: 6, peak: 0.4, decay: 0.7 });
  }
  sfx_nitro(vol, pan) {
    const out = this._out(vol * 0.7, pan);
    this._tone(out, { type: 'sawtooth', freq: 120, toFreq: 700, peak: 0.22, attack: 0.03, decay: 0.9 });
    this._noiseHit(out, { type: 'bandpass', freq: 500, toFreq: 2500, q: 1.2, peak: 0.4, decay: 1.2 });
  }
  sfx_shield(vol, pan) {     // shimmer up
    const out = this._out(vol * 0.8, pan);
    [523, 659, 784, 1047].forEach((f, i) => this._tone(out, { type: 'sine', freq: f, peak: 0.12, decay: 0.25, at: i * 0.04 }));
  }
  sfx_shieldhit(vol, pan) { this._tone(this._out(vol * 0.6, pan), { type: 'sine', freq: 1900, toFreq: 1400, peak: 0.15, decay: 0.1 }); }
  sfx_repair(vol, pan) {     // ratchet-ratchet-ding
    const out = this._out(vol, pan);
    for (let i = 0; i < 3; i++) this._noiseHit(out, { type: 'highpass', freq: 3000, peak: 0.25, decay: 0.03, at: i * 0.06 });
    this._tone(out, { type: 'triangle', freq: 1568, peak: 0.15, decay: 0.3, at: 0.2 });
  }
  sfx_overheat() {
    this._noiseHit(this._out(0.4, 0), { type: 'highpass', freq: 3000, peak: 0.3, decay: 0.5 });
    this._blip(330, 0.15, 0.12, 'square');
  }

  sfx_beep() { this._tone(this._out(1, 0), { type: 'square', freq: 440, peak: 0.18, decay: 0.18 }); }
  sfx_go() { this._tone(this._out(1, 0), { type: 'square', freq: 880, peak: 0.2, decay: 0.5 }); }

  sfx_lap() {
    const out = this._out(1, 0);
    this._tone(out, { type: 'triangle', freq: 660, peak: 0.25, decay: 0.15 });
    this._tone(out, { type: 'triangle', freq: 990, peak: 0.25, decay: 0.3, at: 0.12 });
  }

  sfx_kill() {               // you wrecked someone: a cheeky little sting
    const out = this._out(1, 0);
    [523, 659, 784, 1046].forEach((f, i) => this._tone(out, { type: 'square', freq: f, peak: 0.12, decay: 0.12, at: i * 0.07 }));
  }

  sfx_wrecked() {            // you got wrecked: sad trombone, studio approved
    const out = this._out(1, 0);
    [392, 370, 349].forEach((f, i) => this._tone(out, { type: 'sawtooth', freq: f, peak: 0.1, decay: 0.25, at: 0.35 + i * 0.28 }));
    this._tone(out, { type: 'sawtooth', freq: 330, toFreq: 300, peak: 0.1, decay: 0.8, at: 0.35 + 3 * 0.28 });
  }

  sfx_finish() {
    const out = this._out(1, 0);
    [523, 659, 784, 659, 784, 1046].forEach((f, i) =>
      this._tone(out, { type: 'square', freq: f, peak: 0.13, decay: i === 5 ? 0.6 : 0.12, at: i * 0.11 }));
  }

  sfx_menu() { this._blip(880, 0.05, 0.12, 'square'); }
  sfx_start() {
    const out = this._out(1, 0);
    this._tone(out, { type: 'square', freq: 440, toFreq: 880, peak: 0.14, decay: 0.25 });
  }
}
