// The race: owns every car, wreck, prop and bullet (special weapons live in its Arsenal), runs one physics step at a time,
// and keeps score (laps, positions, wrecks caused).

import { RACE, WEAPON, PHYS } from './config.js';
import { Wreck, Prop, collide } from './bodies.js';
import { FX } from './fx.js';
import { AIDriver, ProcessionDriver } from './ai.js';
import { Arsenal } from './weapons.js';

export class Race {
  /**
   * @param track   Track
   * @param entries [{ car: Car, ai?: {skill, aggression} }], the first entry is on pole
   * @param sprites { fx: {...}, props: {...} }
   * @param npcs    Cars that aren't racing (Sunday's funeral procession), or []
   */
  constructor(track, entries, sprites, npcs = []) {
    this.track = track;
    this.laps = track.laps;
    this.cars = entries.map(e => e.car);
    this.player = this.cars.find(c => c.driver === 'player');
    this.drivers = entries.filter(e => e.ai).map(e => new AIDriver(e.car, track, e.ai));
    this.npcs = npcs;
    npcs.forEach((car, i) => this.drivers.push(new ProcessionDriver(car, track, npcs[i - 1] || null, track.data.procession.speed)));
    this.wrecks = [];
    this.bullets = [];
    this.fx = new FX(track, sprites.fx);
    this.props = track.data.props.map(p => new Prop(p.type, p.x, p.y, sprites.props[p.type]));
    this.arsenal = new Arsenal(track);
    this.time = 0;            // race clock (starts at GO)
    this.clock = 0;           // total sim time
    this.countdown = RACE.countdown;
    this.state = 'countdown'; // countdown -> racing -> finished
    this.finishOrder = [];
    this.events = [];         // messages for the HUD: {text, t}
    this.sounds = [];         // sound events for audio.js: {name, x?, y?, strength?}
    this._lastBeep = null;
    this._placeGrid();
    this._placeProcession();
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

  _placeProcession() {
    // The convoy starts a third of a lap ahead of the grid, leader first.
    const L = this.track.length;
    this.npcs.forEach((car, i) => {
      const s = L * 0.3 - i * 34;
      const p = this.track.pointAt(s);
      car.placeAt(p.x, p.y, Math.atan2(p.dy, p.dx));
      car.lineIdx = p.idx; car.lineS = this.track.wrapS(s); car.dist = s;
    });
    for (const car of this.allCars) car.gateDist = this.track.nextGateAfter(car.dist);
  }

  // ------------------------------------------------------------------ queries

  /** Racers plus non-racing cars: everything that drives and can be wrecked. */
  get allCars() { return this.npcs.length ? [...this.cars, ...this.npcs] : this.cars; }

  get obstacles() { return [...this.allCars.filter(c => !c.dead), ...this.wrecks, ...this.props.filter(p => p.type === 'tire_stack')]; }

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
      for (const c of this.allCars) c.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, fire: false };
      if (this.countdown <= 0) { this.state = 'racing'; this.sound('go'); }
      this.fx.update(dt);
      return;
    }
    this.time += dt;

    const world = { obstacles: this.obstacles, cars: this.allCars, race: this, requestReset: c => this.resetToTrack(c) };
    for (const d of this.drivers) d.think(dt, world);

    for (const car of this.allCars) {
      car.prevX = car.x; car.prevY = car.y;
      if (car.dead) {
        car.respawnTimer -= dt;
        if (car.respawnTimer <= 0) this._respawn(car);
        continue;
      }
      car.update(dt, this.track, this.fx, this.time);
      // Safety net: pedal down but going nowhere for a while -> put the car back on the road.
      if (car.jammed > RACE.jamResetAfter) { car.resetCooldown = 0; this.resetToTrack(car); }
      if (car.input.special && !car.specialWas) this.arsenal.use(car, this);   // on press, not hold
      car.specialWas = !!car.input.special;
      if (car.shieldHit) { car.shieldHit = false; if (this.clock > (car.shieldPingAt || 0)) { car.shieldPingAt = this.clock + 0.12; this.sound('shieldhit', car.x, car.y); } }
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
    for (const w of this.wrecks) w.update(dt, this.track);
    this._bullets(dt);
    this.arsenal.update(dt, this);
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
    const live = this.allCars.filter(c => !c.dead);
    const movers = [...live, ...this.props, ...this.wrecks];   // wrecks move too (heavily)
    const all = movers;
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
        for (const c of this.allCars) {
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
    for (const car of this.allCars) {
      if (car.dead || car.health > 0) continue;
      car.dead = true;
      car.deaths++;
      car.respawnTimer = car.driver === 'npc' ? RACE.respawnDelay * 3 : RACE.respawnDelay;
      const wreck = new Wreck(car);
      this.wrecks.push(wreck);
      if (this.wrecks.length > RACE.maxWrecks) this.wrecks.shift();
      this.fx.explosion(car.x, car.y);
      this.sound('explosion', car.x, car.y);

      const killer = car.lastHitBy && this.time - car.lastHitTime < RACE.killCreditWindow ? car.lastHitBy : null;
      if (killer && killer !== car) killer.kills++;
      if (killer === this.player) { this.message(car.driver === 'npc' ? 'WRECKED A MOURNER! (shame)' : `WRECKED ${car.name.toUpperCase()}!`); this.sound('kill'); }
      else if (car === this.player) { this.message(killer ? `${killer.name} got you` : 'You wrecked yourself', 2.2); this.sound('wrecked'); }

      // Exploding cars shove and hurt anything nearby: chain reactions welcome.
      car.special = null; car.roulette = 0; car.shield = 0;
      this.blast(car.x, car.y, { radius: RACE.explosionRadius, damage: RACE.explosionDamage, push: RACE.explosionPush,
        source: killer || car, exclude: car, quiet: true });
    }
  }

  /**
   * An explosion at (x, y): pushes and damages cars and props by distance, sets off mines.
   * Used by wrecking cars, rockets, the Wreath Seeker and mines. `source` gets kill credit.
   */
  blast(x, y, { radius, damage, push, source = null, exclude = null, quiet = false }) {
    if (!quiet) { this.fx.explosion(x, y); this.sound('blast', x, y); }
    for (const o of [...this.allCars, ...this.props, ...this.wrecks]) {   // blasts shove wrecks aside too
      if (o === exclude || o.dead) continue;
      const dx = o.x - x, dy = o.y - y, d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const k = 1 - d / radius;
      const ux = d > 0.01 ? dx / d : Math.cos(o.angle || 0), uy = d > 0.01 ? dy / d : Math.sin(o.angle || 0);
      const p = push * k / (o.mass || 1);
      o.vx += ux * p; o.vy += uy * p;
      if (o.def) o.damage(damage * (0.35 + 0.65 * k), source, this.time);
    }
    this.arsenal.chain(x, y, radius, source);
  }

  /**
   * A clear spot on the track at (or just behind) distance s: tries across the road
   * first, then steps back. Never forward, so a reset can't skip track or a gate.
   */
  _clearSpot(car, s) {
    const lanes = [0, 12, -12, 22, -22];
    let fallback = null;
    for (let back = 0; back < 30; back++) {
      const p = this.track.pointAt(s - back * 14);
      const half = this.track.halfWidthAt(p.idx) - car.halfW - 2;
      for (const lane of lanes) {
        if (Math.abs(lane) > half) continue;
        const x = p.x - p.dy * lane, y = p.y + p.dx * lane;
        fallback ||= { x, y, p };
        if (this.track.isWall(x, y)) continue;
        const blocked = this.obstacles.some(o => o !== car && Math.abs(o.x - x) < 40 && Math.abs(o.y - y) < 40 &&
          o.circles().some(c => Math.hypot(c.x - x, c.y - y) < c.r + car.halfL + 2));
        if (!blocked) return { x, y, p };
      }
    }
    return fallback;
  }

  _placeOnTrack(car, s) {
    const spot = this._clearSpot(car, s);
    car.placeAt(spot.x, spot.y, Math.atan2(spot.p.dy, spot.p.dx));
    const pr = this.track.project(spot.x, spot.y, spot.p.idx, 2, 2);
    car.dist += this._deltaS(car.lineS, pr.s);
    car.lineIdx = pr.idx; car.lineS = pr.s;
    car.prevX = car.x; car.prevY = car.y;     // a teleport isn't driving through a gate
  }

  _respawn(car) {
    // Back on the track where progress last counted, somewhere clear.
    car.respawn(car.x, car.y, car.angle);
    this._placeOnTrack(car, car.lineS - 10);
  }

  /** Teleport back onto the track (player's R key, or a hopelessly stuck AI). */
  resetToTrack(car) {
    if (car.dead || car.resetCooldown > 0) return;
    car.resetCooldown = RACE.manualResetCooldown;
    this._placeOnTrack(car, car.lineS);
    car.protect = RACE.spawnProtection;
    car.missedGate = false;
  }

  _deltaS(from, to) {
    const L = this.track.length;
    let d = to - from;
    if (d > L / 2) d -= L;
    if (d < -L / 2) d += L;
    return d;
  }

  _progress(dt) {
    const L = this.track.length, track = this.track;
    for (const car of this.allCars) {
      if (car.dead) continue;
      const racer = car.driver !== 'npc';

      // Did we drive through the next gate this step?
      if (car.gateDist !== Infinity && car.prevX !== undefined) {
        const g = track.gateAt(car.gateDist);
        if (segmentsCross(car.prevX, car.prevY, car.x, car.y, g.x1, g.y1, g.x2, g.y2)) {
          car.gateDist = track.nextGateAfter(car.gateDist + 0.01);
          car.missedGate = false;
        }
      }

      // Where are we along the track? Main line first, then any branch route.
      let s, idx;
      const pr = track.project(car.x, car.y, car.lineIdx, 4, RACE.progressLookAhead);
      if (pr.dist <= track.halfWidthAt(pr.idx) + RACE.offTrackMargin) { s = pr.s; idx = pr.idx; }
      else {
        const br = track.branches.length ? track.projectBranch(car.x, car.y, car.lineS, RACE.offTrackMargin) : null;
        if (br && Math.abs(this._deltaS(car.lineS, br.s)) < 160) { s = br.s; idx = track.pointAt(br.s).idx; }
      }
      if (s === undefined) { car.offTrack = true; continue; }   // progress frozen until you come back
      car.offTrack = false;

      const delta = this._deltaS(car.lineS, s);
      if (car.dist + delta > car.gateDist + 2) {                // haven't crossed the gate: no credit past it
        if (car.dist + delta > car.gateDist + 50) car.missedGate = true;
        continue;
      }
      car.dist += delta;
      car.lineIdx = idx;
      car.lineS = s;
      car.wrongWayTimer = delta < -0.05 && car.speed > 20 ? car.wrongWayTimer + dt : Math.max(0, car.wrongWayTimer - dt * 2);
      if (!racer) continue;

      if (car === this.player && track.sections.length) {
        const sec = track.sectionAt(s);
        if (sec && sec !== car.section) {
          if (car.section !== undefined && !car.finished) this.message(sec.name.toUpperCase(), 2);
          car.section = sec;
        }
      }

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

/** Do segments AB and CD cross? */
function segmentsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const d1 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d2 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  const d3 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d4 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  return (d1 > 0) !== (d2 > 0) && (d3 > 0) !== (d4 > 0);
}
