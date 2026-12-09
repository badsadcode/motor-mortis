// The race: owns every car, wreck, prop and bullet, runs one physics step at a time,
// and keeps score (laps, positions, wrecks caused).

import { RACE, WEAPON, LAPS, PHYS } from './config.js';
import { Wreck, Prop, collide } from './bodies.js';
import { FX } from './fx.js';
import { AIDriver } from './ai.js';

export class Race {
  /**
   * @param track   Track
   * @param entries [{ car: Car, ai?: {skill, aggression} }], the first entry is on pole
   * @param sprites { fx: {...}, props: {...} }
   */
  constructor(track, entries, sprites) {
    this.track = track;
    this.laps = LAPS;
    this.cars = entries.map(e => e.car);
    this.player = this.cars.find(c => c.driver === 'player');
    this.drivers = entries.filter(e => e.ai).map(e => new AIDriver(e.car, track, e.ai));
    this.wrecks = [];
    this.bullets = [];
    this.fx = new FX(track, sprites.fx);
    this.props = track.data.props.map(p => new Prop(p.type, p.x, p.y, sprites.props[p.type]));
    this.time = 0;            // race clock (starts at GO)
    this.clock = 0;           // total sim time
    this.countdown = RACE.countdown;
    this.state = 'countdown'; // countdown -> racing -> finished
    this.finishOrder = [];
    this.events = [];         // messages for the HUD: {text, t}
    this.sounds = [];         // sound events for audio.js: {name, x?, y?, strength?}
    this._lastBeep = null;
    this._placeGrid();
  }

  // ------------------------------------------------------------------ setup

  _placeGrid() {
    const st = this.track.data.start;
    const len = Math.hypot(st.dir[0], st.dir[1]);
    const dx = st.dir[0] / len, dy = st.dir[1] / len;
    const rx = -dy, ry = dx;
    const angle = Math.atan2(dy, dx);
    this.cars.forEach((car, i) => {
      const row = i >> 1, col = i & 1;
      const back = 24 + row * 36 + col * 16;          // staggered grid
      const side = col ? 11 : -11;
      const x = st.x - dx * back + rx * side, y = st.y - dy * back + ry * side;
      car.placeAt(x, y, angle);
      const pr = this.track.projectGlobal(x, y);
      car.lineIdx = pr.idx;
      car.lineS = pr.s;
      car.dist = pr.s > this.track.length / 2 ? pr.s - this.track.length : pr.s;  // just behind the line = negative
      if (this.track.isWall(x, y)) console.warn(`Grid slot ${i} is inside a wall`);
    });
  }

  // ------------------------------------------------------------------ queries

  get obstacles() { return [...this.cars.filter(c => !c.dead), ...this.wrecks, ...this.props.filter(p => p.type === 'tire_stack')]; }

  lapOf(car) { return Math.min(this.laps, Math.max(1, Math.floor(car.dist / this.track.length) + 1)); }

  standings() {
    return [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.dist - a.dist;
    });
  }

  positionOf(car) { return this.standings().indexOf(car) + 1; }

  message(text, dur = 2) { this.events.push({ text, t: dur }); }

  /** Queue a sound. With x/y it's positional (quieter far from the camera); without, it's UI. */
  sound(name, x, y, extra = {}) {
    if (this.sounds.length > 200) this.sounds.shift();   // nobody is draining (tests, headless): don't grow forever
    this.sounds.push({ name, x, y, ...extra });
  }

  // ------------------------------------------------------------------ simulation

  step(dt) {
    this.clock += dt;
    this.events.forEach(e => (e.t -= dt));
    this.events = this.events.filter(e => e.t > 0);

    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this._lastBeep && n > 0) { this._lastBeep = n; this.sound('beep'); }
      for (const c of this.cars) c.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, fire: false };
      if (this.countdown <= 0) { this.state = 'racing'; this.sound('go'); }
      this.fx.update(dt);
      return;
    }
    this.time += dt;

    const world = { obstacles: this.obstacles, cars: this.cars, requestReset: c => this.resetToTrack(c) };
    for (const d of this.drivers) d.think(dt, world);

    for (const car of this.cars) {
      if (car.dead) {
        car.respawnTimer -= dt;
        if (car.respawnTimer <= 0) this._respawn(car);
        continue;
      }
      car.update(dt, this.track, this.fx, this.time);
      const b = car.tryFire();
      if (b) { this.bullets.push(b); this.fx.muzzle(b.x, b.y); this.sound('shoot', b.x, b.y); }
      for (const e of car.events) {
        if (e.name === 'overheat' && car !== this.player) continue;   // only hear your own gun overheat
        this.sound(e.name, e.x ?? car.x, e.y ?? car.y, e);
      }
      car.events.length = 0;
    }

    this._collisions();
    for (const p of this.props) p.update(dt, this.track);
    this._bullets(dt);
    this._deaths();
    this._progress(dt);

    for (const w of this.wrecks) {
      if (w.smokeTimer > 0) {
        w.smokeTimer -= dt;
        if (Math.random() < dt * 5) this.fx.smoke(w.x, w.y);
      }
    }
    this.fx.update(dt);
  }

  _collisions() {
    const live = this.cars.filter(c => !c.dead);
    const movers = [...live, ...this.props];
    const all = [...movers, ...this.wrecks];
    for (let i = 0; i < movers.length; i++) {
      const a = movers[i];
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (Math.abs(a.x - b.x) > 40 || Math.abs(a.y - b.y) > 40) continue;  // cheap reject
        // spawn-protected cars are ghosts to other cars
        if (a.protect > 0 && b.def) continue;
        if (b.protect > 0 && a.def) continue;
        const hit = collide(a, b, this.track);
        if (!hit) continue;
        if (hit.impact > 25 && (a.def || b.def)) {
          if (a.type || b.type) { if (hit.impact > 40) this.sound('thunk', hit.x, hit.y); }
          else this.sound('crash', hit.x, hit.y, { strength: hit.impact / 220 });
        }
        this._crashDamage(a, b, hit);
      }
    }
  }

  _crashDamage(a, b, hit) {
    const aCar = !!a.def, bCar = !!b.def;
    if (!aCar && !bCar) return;
    const over = hit.impact - PHYS.carDamageThreshold;
    if (over <= 0) return;
    const base = over * PHYS.carDamagePerSpeed;
    if (hit.impact > 60) this.fx.burst(hit.x, hit.y, 'spark', 3);
    if (aCar && bCar) {
      // Nose-first into the other car = you're the rammer and take less damage.
      const aRams = hit.aFront && (a.fwd.x * hit.nx + a.fwd.y * hit.ny) > 0.5;
      const bRams = hit.bFront && (b.fwd.x * -hit.nx + b.fwd.y * -hit.ny) > 0.5;
      a.damage(base * (aRams && !bRams ? PHYS.rammerDamageShare : 1) * Math.sqrt(b.mass / a.mass), b, this.time);
      b.damage(base * (bRams && !aRams ? PHYS.rammerDamageShare : 1) * Math.sqrt(a.mass / b.mass), a, this.time);
    } else if (b instanceof Wreck || a instanceof Wreck) {
      const car = aCar ? a : b;
      car.damage(base * 0.8, null, this.time);
    }
  }

  _bullets(dt) {
    const keep = [];
    for (const bl of this.bullets) {
      bl.life -= dt;
      let alive = bl.life > 0;
      const steps = 3;
      for (let s = 0; s < steps && alive; s++) {
        bl.x += bl.vx * dt / steps; bl.y += bl.vy * dt / steps;
        if (this.track.isWall(bl.x, bl.y)) { this.fx.burst(bl.x, bl.y, 'spark', 1); if (Math.random() < 0.3) this.sound('ricochet', bl.x, bl.y); alive = false; break; }
        for (const c of this.cars) {
          if (c === bl.owner || c.dead || !c.contains(bl.x, bl.y)) continue;
          c.damage(WEAPON.damage, bl.owner, this.time);
          c.vx += bl.vx * 0.01; c.vy += bl.vy * 0.01;
          this.fx.burst(bl.x, bl.y, 'spark', 2);
          this.sound('hit', bl.x, bl.y);
          alive = false; break;
        }
        if (!alive) break;
        for (const w of this.wrecks) {
          if (Math.abs(w.x - bl.x) < 16 && Math.abs(w.y - bl.y) < 16 && w.contains(bl.x, bl.y)) {
            this.fx.burst(bl.x, bl.y, 'spark', 1); alive = false; break;
          }
        }
      }
      if (alive) keep.push(bl);
    }
    this.bullets = keep;
  }

  _deaths() {
    for (const car of this.cars) {
      if (car.dead || car.health > 0) continue;
      car.dead = true;
      car.deaths++;
      car.respawnTimer = RACE.respawnDelay;
      const wreck = new Wreck(car);
      this.wrecks.push(wreck);
      if (this.wrecks.length > RACE.maxWrecks) this.wrecks.shift();
      this.fx.explosion(car.x, car.y);
      this.sound('explosion', car.x, car.y);

      const killer = car.lastHitBy && this.time - car.lastHitTime < RACE.killCreditWindow ? car.lastHitBy : null;
      if (killer && killer !== car) killer.kills++;
      if (killer === this.player) { this.message(`WRECKED ${car.name.toUpperCase()}!`); this.sound('kill'); }
      else if (car === this.player) { this.message(killer ? `${killer.name} got you` : 'You wrecked yourself', 2.2); this.sound('wrecked'); }

      // Explosions shove and hurt anything nearby: chain reactions welcome.
      for (const o of [...this.cars, ...this.props]) {
        if (o === car || o.dead) continue;
        const dx = o.x - car.x, dy = o.y - car.y, d = Math.hypot(dx, dy);
        if (d > RACE.explosionRadius || d < 0.01) continue;
        const k = 1 - d / RACE.explosionRadius;
        const push = RACE.explosionPush * k / (o.mass || 1);
        o.vx += dx / d * push; o.vy += dy / d * push;
        if (o.def) o.damage(RACE.explosionDamage * k, killer || car, this.time);
      }
    }
  }

  _respawn(car) {
    // Back on the racing line where progress last counted, nudged back until it's clear.
    let s = car.lineS - 10;
    for (let tries = 0; tries < 30; tries++, s -= 14) {
      const p = this.track.pointAt(s);
      const blocked = this.obstacles.some(o => o !== car && Math.hypot(o.x - p.x, o.y - p.y) < 22);
      if (!blocked || tries === 29) {
        car.respawn(p.x, p.y, Math.atan2(p.dy, p.dx));
        const pr = this.track.project(p.x, p.y, p.idx, 2, 2);
        car.dist += this._deltaS(car.lineS, pr.s);
        car.lineIdx = pr.idx; car.lineS = pr.s;
        return;
      }
    }
  }

  /** Teleport back onto the racing line (player's R key, or a hopelessly stuck AI). */
  resetToTrack(car) {
    if (car.dead || car.resetCooldown > 0) return;
    car.resetCooldown = RACE.manualResetCooldown;
    const p = this.track.pointAt(car.lineS);
    car.placeAt(p.x, p.y, Math.atan2(p.dy, p.dx));
    car.protect = RACE.spawnProtection;
  }

  _deltaS(from, to) {
    const L = this.track.length;
    let d = to - from;
    if (d > L / 2) d -= L;
    if (d < -L / 2) d += L;
    return d;
  }

  _progress(dt) {
    const L = this.track.length;
    for (const car of this.cars) {
      if (car.dead) continue;
      const pr = this.track.project(car.x, car.y, car.lineIdx, 4, RACE.progressLookAhead);
      const limit = this.track.halfWidthAt(pr.idx) + RACE.offTrackMargin;
      if (pr.dist > limit) { car.offTrack = true; continue; }   // progress frozen until you come back
      car.offTrack = false;
      const delta = this._deltaS(car.lineS, pr.s);
      car.dist += delta;
      car.lineIdx = pr.idx;
      car.lineS = pr.s;
      car.wrongWayTimer = delta < -0.05 && car.speed > 20 ? car.wrongWayTimer + dt : Math.max(0, car.wrongWayTimer - dt * 2);

      if (!car.finished && car.dist >= this.laps * L) {
        car.finished = true;
        car.finishTime = this.time;
        this.finishOrder.push(car);
        if (car === this.player) {
          this.state = 'finished';
          this.message(`FINISHED P${this.finishOrder.length}`, 4);
          this.sound('finish');
        }
      } else if (car === this.player && !car.finished) {
        const lap = this.lapOf(car);
        if (lap > (car.shownLap || 1)) {
          car.shownLap = lap;
          this.message(lap === this.laps ? 'FINAL LAP' : `LAP ${lap}`, 1.6);
          this.sound('lap');
        }
      }
    }
  }
}

