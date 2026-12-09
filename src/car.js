// A car: arcade top-down physics, wall collisions against the track mask, damage and weapon heat.
//
// Physics in one paragraph: the car has a world velocity (vx, vy) and a heading (angle).
// Each step we split velocity into "forward" and "sideways" parts relative to the heading.
// Throttle and drag act on the forward part; grip bleeds away the sideways part.
// Low grip (handbrake, oil, grass) means the sideways part survives longer, and that's a drift.

import { S, SURFACES, PHYS, WEAPON, RACE, ARMS } from './config.js';

let nextId = 1;

export class Car {
  constructor(def, skin, { driver = 'ai', team = 0, name = def.name } = {}) {
    this.uid = nextId++;
    this.def = def;
    this.skin = skin;               // { strip, shadow } canvases
    this.driver = driver;           // 'player' | 'ai'
    this.team = team;
    this.name = name;
    this.halfW = def.body[0] / 2;
    this.halfL = def.body[1] / 2;
    this.mass = def.mass;

    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0; this.angle = 0;
    this.input = { throttle: 0, brake: 0, steer: 0, handbrake: false, fire: false };

    this.maxHealth = def.health;
    this.health = def.health;
    this.dead = false;
    this.respawnTimer = 0;
    this.protect = 0;               // spawn protection timer
    this.lastHitBy = null;
    this.lastHitTime = -99;
    this.kills = 0;
    this.deaths = 0;

    this.heat = 0;
    this.overheated = false;
    this.fireCooldown = 0;
    this.boostTimer = 0;
    this.surface = S.ROAD;
    this.events = [];               // things that happened this step, for the race to turn into sounds

    // race progress (owned by Race)
    this.lineIdx = 0;
    this.lineS = 0;
    this.dist = 0;
    this.offTrack = false;
    this.finished = false;
    this.finishTime = 0;
    this.wrongWayTimer = 0;
    this.resetCooldown = 0;
    this.wallContact = 0;      // >0 shortly after touching a wall: allows scrub-steering out
    this.jammed = 0;           // seconds of pedal-down without actually moving (stuck detector)
    // special weapons (see weapons.js): the item slot and timed effects
    this.special = null;       // { type, ammo } or null
    this.roulette = 0;         // >0 while the item slot is still spinning
    this.specialCd = 0;
    this.nitro = 0;            // s of nitro left
    this.shield = 0;           // s of shield left
    this.spin = 0;             // s of oil-slick spin left
    this.spinRate = 0;
  }

  get speed() { return Math.hypot(this.vx, this.vy); }
  get fwd() { return { x: Math.cos(this.angle), y: Math.sin(this.angle) }; }
  get right() { return { x: -Math.sin(this.angle), y: Math.cos(this.angle) }; }
  get damageFrame() {
    if (this.dead) return 3;
    const f = this.health / this.maxHealth;
    return f > 0.66 ? 0 : f > 0.33 ? 1 : 2;
  }

  /** Two circles along the body (nose, tail): cheap and good enough for car-vs-car. */
  circles() {
    const off = this.halfL - this.halfW;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    return [
      { x: this.x + c * off, y: this.y + s * off, r: this.halfW, front: true },
      { x: this.x - c * off, y: this.y - s * off, r: this.halfW, front: false },
    ];
  }

  /**
   * Points around the body outline, at most 4 px apart, that must stay out of walls. Dense on
   * purpose: thin walls (Double Cross) slipped between a sparse corners-and-midpoints probe,
   * wedging the car with wall inside its outline so every move was refused.
   */
  _outline() {
    if (this._outlinePts) return this._outlinePts;
    const hl = this.halfL - 0.5, hw = this.halfW - 0.5, pts = [];
    const nl = Math.ceil((2 * hl) / 4), nw = Math.ceil((2 * hw) / 4);
    for (let i = 0; i <= nl; i++) { const x = -hl + (2 * hl * i) / nl; pts.push([x, hw], [x, -hw]); }
    for (let j = 1; j < nw; j++) { const y = -hw + (2 * hw * j) / nw; pts.push([hl, y], [-hl, y]); }
    return (this._outlinePts = pts);
  }

  /** First outline point inside a wall at this pose, or null. */
  _wallProbe(track, x, y, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const [lx, ly] of this._outline()) {
      const px = x + lx * c - ly * s, py = y + lx * s + ly * c;
      if (track.isWall(px, py)) return { x: px, y: py };
    }
    return null;
  }

  /** Direction that pushes the car off a wall point: the wall normal (on our side), else hit -> centre. */
  _pushOut(track, hit) {
    const dx = this.x - hit.x, dy = this.y - hit.y, l = Math.hypot(dx, dy) || 1;
    const n = track.wallNormal(hit.x, hit.y);
    if (!n) return { x: dx / l, y: dy / l };
    // Thin walls have open ground on both sides, so the normal can point out the far side.
    // Always push towards our own side of the wall.
    return n.x * dx + n.y * dy < 0 ? { x: -n.x, y: -n.y } : n;
  }

  /**
   * Nearest wall-free position for this car at `angle`, searching rings of 8 directions out to
   * maxDist px (the guessed push-out direction first). Null if nothing fits.
   */
  _freeSpot(track, angle, maxDist, hint) {
    if (!this._wallProbe(track, this.x, this.y, angle)) return { x: this.x, y: this.y };
    for (let d = 0.5; d <= maxDist; d += 0.5) {
      if (hint) {
        const x = this.x + hint.x * d, y = this.y + hint.y * d;
        if (!this._wallProbe(track, x, y, angle)) return { x, y };
      }
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4, x = this.x + Math.cos(a) * d, y = this.y + Math.sin(a) * d;
        if (!this._wallProbe(track, x, y, angle)) return { x, y };
      }
    }
    return null;
  }

  /**
   * Turn to newAngle. If the nose or tail would clip a wall, pivot off it: shift the car up to
   * 3 px to wherever the turned body fits. Only refuse when nothing nearby fits.
   */
  _rotate(newAngle, track) {
    const hit = this._wallProbe(track, this.x, this.y, newAngle);
    if (!hit) { this.angle = newAngle; return; }
    this.wallContact = 0.25;
    // the longer we've been jammed, the further the car may squirm to fit the turn
    const p = this._freeSpot(track, newAngle, 3 + Math.min(5, this.jammed * 4), this._pushOut(track, hit));
    if (p) { this.x = p.x; this.y = p.y; this.angle = newAngle; }
  }

  /** Point inside this car's rotated box? (bullets) */
  contains(px, py) {
    const dx = px - this.x, dy = py - this.y;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    const lx = dx * c + dy * s, ly = -dx * s + dy * c;
    return Math.abs(lx) <= this.halfL && Math.abs(ly) <= this.halfW;
  }

  damage(amount, source, time) {
    if (this.dead || this.protect > 0 || amount <= 0) return;
    if (this.shield > 0) { this.shieldHit = true; return; }      // the bubble eats it
    this.health -= amount;
    if (source && source !== this) { this.lastHitBy = source; this.lastHitTime = time; }
  }

  update(dt, track, fx, time) {
    if (this.dead) return;
    this.protect = Math.max(0, this.protect - dt);
    this.boostTimer = Math.max(0, this.boostTimer - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.resetCooldown = Math.max(0, this.resetCooldown - dt);
    this.heat = Math.max(0, this.heat - WEAPON.coolPerSec * dt);
    this.wallContact = Math.max(0, this.wallContact - dt);
    this.nitro = Math.max(0, this.nitro - dt);
    this.shield = Math.max(0, this.shield - dt);
    if (this.overheated && this.heat < WEAPON.overheatLock) this.overheated = false;

    const def = this.def;
    const inp = this.input;
    this.surface = track.surfaceAt(this.x, this.y);
    const surf = SURFACES[this.surface];

    if (surf.deadly) { this.protect = 0; this.shield = 0; this.damage(9999, this.lastHitBy, time); return; }
    if (surf.repairPerSec) this.health = Math.min(this.maxHealth, this.health + surf.repairPerSec * dt);

    // Heavily damaged cars handle worse: the car is falling apart.
    const wrecked = this.health / this.maxHealth <= 0.33;
    const nitroOn = this.nitro > 0;
    const maxSpeed = def.maxSpeed * surf.speed * (wrecked ? 0.9 : 1) * (nitroOn ? ARMS.nitro.speed : 1);
    let grip = def.grip * surf.grip * (wrecked ? 0.85 : 1);
    if (this.spin > 0) grip *= 0.12;                               // on oil: the tyres have given up
    if (inp.handbrake) grip *= PHYS.handbrakeGrip;

    const f = this.fwd, r = this.right;
    let vf = this.vx * f.x + this.vy * f.y;
    let vr = this.vx * r.x + this.vy * r.y;

    if (surf.boost && this.boostTimer === 0) {
      vf = Math.max(vf, def.maxSpeed * surf.boost);
      this.boostTimer = 0.6;
      this.events.push({ name: 'boost' });
      fx.burst(this.x, this.y, 'boost', 8);
    }

    // --- forward ---
    const drag = def.accel / maxSpeed;          // makes maxSpeed the natural top speed
    if (inp.throttle > 0) vf += def.accel * inp.throttle * dt;
    if (nitroOn) vf += def.accel * (ARMS.nitro.accel - 1) * dt;   // nitro pushes even off the throttle
    if (inp.brake > 0) {
      if (vf > 5) vf = Math.max(0, vf - PHYS.brakeDecel * inp.brake * dt);
      else vf -= def.accel * PHYS.reverseFactor * inp.brake * dt;
    }
    if (!inp.throttle && !inp.brake) vf -= Math.sign(vf) * Math.min(Math.abs(vf), PHYS.rollingResistance * dt);
    if (vf > 0) vf -= vf * drag * dt;
    else vf -= vf * (drag / PHYS.reverseFactor) * dt;
    if (inp.handbrake) vf *= Math.exp(-0.5 * dt);

    // --- sideways (grip) ---
    vr *= Math.exp(-grip * dt);

    this.vx = f.x * vf + r.x * vr;
    this.vy = f.y * vf + r.y * vr;

    // --- steering ---
    // Can't turn when parked... unless you're pressed against a wall with the pedal down:
    // then the car scrubs round on its tyres, so a nose-in crash is always steerable out of.
    const pedal = Math.max(inp.throttle, inp.brake);
    const speedForTurn = Math.min(1, Math.max(Math.abs(vf) / 55, this.wallContact > 0 ? 0.7 * pedal : 0));
    const highSpeedDamp = 1 - 0.3 * Math.min(1, Math.abs(vf) / def.maxSpeed);
    const dir = Math.abs(vf) > 5 ? Math.sign(vf) : (inp.brake > inp.throttle ? -1 : 1);
    let turn = def.turn * inp.steer * speedForTurn * highSpeedDamp * dir;
    if (inp.handbrake) turn *= PHYS.handbrakeTurn;
    if (this.spin > 0) {                                          // oil slick: spinning out, steering barely helps
      this.spin -= dt;
      turn = turn * 0.3 + this.spinRate * Math.min(1, this.spin * 2);
    }
    this._rotate(this.angle + turn * dt, track);

    this._move(dt, track, fx, time);
    // Stuck detector: pedal down but still within 12 px of where we were (wiggling counts as stuck).
    const pedalDown = inp.throttle > 0 || inp.brake > 0;
    if (!this.jamAnchor || Math.hypot(this.x - this.jamAnchor.x, this.y - this.jamAnchor.y) > 12) {
      this.jamAnchor = { x: this.x, y: this.y }; this.jammed = 0;
    } else if (pedalDown) this.jammed += dt;

    // --- cosmetics: skids, dust, smoke ---
    const sp = this.speed;
    if (Math.abs(vr) > 38 || (inp.handbrake && sp > 40) || (inp.brake && vf > 60)) {
      const c = Math.cos(this.angle), s = Math.sin(this.angle);
      const bx = -this.halfL + 3, by = this.halfW - 2;
      fx.skid(this.x + bx * c - by * s, this.y + bx * s + by * c);
      fx.skid(this.x + bx * c + by * s, this.y + bx * s - by * c);
    }
    if (surf.dust && sp > 50 && Math.random() < dt * sp * 0.12) fx.dust(this.x, this.y, surf.dust);
    if (nitroOn && Math.random() < dt * 60) fx.add({ kind: 'pixel', x: this.x - f.x * (this.halfL + 2) + (Math.random() - 0.5) * 4, y: this.y - f.y * (this.halfL + 2) + (Math.random() - 0.5) * 4, vx: -f.x * 60, vy: -f.y * 60, life: 0.2, colour: Math.random() < 0.5 ? '#f8d381' : '#9fd3e6', size: 2 });
    if (wrecked && Math.random() < dt * 6) fx.smoke(this.x - f.x * this.halfL * 0.5, this.y - f.y * this.halfL * 0.5);
  }

  /** Move in small substeps; on a wall hit, bounce off its normal and take damage. */
  _move(dt, track, fx, time) {
    const dist = this.speed * dt;
    const steps = Math.max(1, Math.ceil(dist / PHYS.maxMovePerSubstep));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      const nx = this.x + this.vx * sdt, ny = this.y + this.vy * sdt;
      const hit = this._wallProbe(track, nx, ny, this.angle);
      if (!hit) { this.x = nx; this.y = ny; continue; }

      this.wallContact = 0.25;
      const n = this._pushOut(track, hit);
      const vn = this.vx * n.x + this.vy * n.y;
      if (vn < 0 && -vn < 20) {
        // resting contact (leaning on the wall): cancel the into-wall part only, so the car
        // can slide along and steer away instead of being glued in place
        this.vx -= vn * n.x; this.vy -= vn * n.y;
      } else if (vn < 0) {
        const impact = -vn;
        // reflect the into-wall part, scrub the along-wall part
        this.vx -= (1 + PHYS.wallRestitution) * vn * n.x;
        this.vy -= (1 + PHYS.wallRestitution) * vn * n.y;
        this.vx *= PHYS.wallScrub; this.vy *= PHYS.wallScrub;
        if (impact > 25) this.events.push({ name: 'crash', x: hit.x, y: hit.y, strength: impact / 220 });
        if (impact > PHYS.wallDamageThreshold) {
          this.damage((impact - PHYS.wallDamageThreshold) * PHYS.wallDamagePerSpeed, null, time);
          fx.burst(hit.x, hit.y, 'spark', Math.min(6, 1 + (impact / 30) | 0));
        }
      }
      // slide: keep whichever axis of the move is still free, so a car touching a wall at an
      // angle scrapes along it instead of freezing
      const sx = this.x + this.vx * sdt, sy = this.y + this.vy * sdt;
      if (!this._wallProbe(track, sx, this.y, this.angle)) this.x = sx;
      else if (!this._wallProbe(track, this.x, sy, this.angle)) this.y = sy;
      break;
    }
    // Unjam guarantee: if the body overlaps a wall (pushed in by a car, spawned badly...),
    // pop it to the nearest free spot so forward, reverse and steering always work again.
    if (this._wallProbe(track, this.x, this.y, this.angle)) {
      const p = this._freeSpot(track, this.angle, 8);
      if (p) { this.x = p.x; this.y = p.y; }
    }
  }

  /** Try to fire. Returns a bullet spec or null; the Weapons system owns the bullets. */
  tryFire() {
    if (this.dead || !this.input.fire || this.fireCooldown > 0 || this.overheated) return null;
    this.fireCooldown = WEAPON.cooldown;
    this.heat += WEAPON.heatPerShot;
    if (this.heat >= 1) { this.heat = 1; this.overheated = true; this.events.push({ name: 'overheat' }); }
    const a = this.angle + (Math.random() - 0.5) * 2 * WEAPON.spread;
    const f = this.fwd;
    const vf = Math.max(0, this.vx * f.x + this.vy * f.y);
    const sp = WEAPON.bulletSpeed + vf;
    return {
      x: this.x + f.x * (this.halfL + 2), y: this.y + f.y * (this.halfL + 2),
      vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: WEAPON.bulletLife, owner: this,
    };
  }

  placeAt(x, y, angle) {
    this.x = x; this.y = y; this.angle = angle; this.jammed = 0; this.jamAnchor = null;
    this.spin = 0; this.nitro = 0;
    this.vx = 0; this.vy = 0;
  }

  respawn(x, y, angle) {
    this.placeAt(x, y, angle);
    this.dead = false;
    this.health = this.maxHealth;
    this.protect = RACE.spawnProtection;
    this.heat = 0; this.overheated = false;
    this.lastHitBy = null;
    this.missedGate = false;
  }
}
