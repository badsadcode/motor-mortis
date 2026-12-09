// AI driver: follows the racing line with its own lane offset, slows for corners,
// swerves around wrecks and cars, shoots at whoever is in front, grabs weapon crates,
// uses its specials (rules in weapons.js), and un-sticks itself.

import { aiWantsSpecial } from './weapons.js';

export class AIDriver {
  constructor(car, track, { skill = 1, aggression = 0.6 } = {}) {
    this.car = car;
    this.track = track;
    this.skill = skill;                         // top-speed multiplier
    this.aggression = aggression;               // how trigger-happy, 0..1
    this.lane = (Math.random() - 0.5) * 16;     // preferred offset from the racing line
    this.laneTarget = this.lane;
    this.laneTimer = 2 + Math.random() * 3;
    this.stuckTime = 0;
    this.reverseTime = 0;
    this.fireBurst = 0;
  }

  think(dt, world) {
    const car = this.car, track = this.track, inp = car.input;
    if (car.dead) return;

    // Occasionally pick a new lane so the pack doesn't drive in single file.
    this.laneTimer -= dt;
    if (this.laneTimer <= 0) {
      this.laneTimer = 2 + Math.random() * 4;
      this.laneTarget = (Math.random() - 0.5) * 20;
    }

    const speed = car.speed;
    const f = car.fwd, r = car.right;

    // --- avoid obstacles ahead: shift the lane away from them ---
    // Uses each obstacle's collision circles, not just its centre: a wreck lying
    // sideways across the road sticks out a long way from its middle.
    let avoid = 0;
    const range = 40 + speed * 0.45;
    for (const o of world.obstacles) {
      if (o === car || Math.abs(o.x - car.x) > range + 20 || Math.abs(o.y - car.y) > range + 20) continue;
      for (const c of o.circles()) {
        const dx = c.x - car.x, dy = c.y - car.y;
        const ahead = dx * f.x + dy * f.y;
        if (ahead < 2 || ahead > range) continue;
        const side = dx * r.x + dy * r.y;
        if (Math.abs(side) < car.halfW + c.r + 4) avoid += (side > 0 ? -1 : 1) * (1 - ahead / range);
      }
    }
    // Empty item slot? Drift towards a crate coming up (obstacle avoidance still wins).
    if (!car.special && car.roulette <= 0 && world.race) {
      const L = track.length;
      for (const pk of world.race.arsenal.pickups) {
        if (pk.respawn > 0) continue;
        const ahead = ((pk.s - car.lineS) % L + L) % L;
        if (ahead > 30 && ahead < 170) { this.laneTarget = pk.lane; break; }
      }
    }
    if (avoid !== 0) this.laneTarget = Math.max(-22, Math.min(22, this.laneTarget + Math.sign(avoid) * 90 * dt));
    this.lane += (this.laneTarget - this.lane) * Math.min(1, dt * 3);

    // --- steer at a point ahead on the racing line ---
    const look = 20 + speed * 0.38;
    const p = track.pointAt(car.lineS + look);
    const half = Math.max(6, track.halfWidthAt(p.idx) - 10);
    const lane = Math.max(-half, Math.min(half, this.lane));
    const tx = p.x - p.dy * lane, ty = p.y + p.dx * lane;   // (-dy, dx) is the line's right-hand normal
    const want = Math.atan2(ty - car.y, tx - car.x);
    const diff = wrapAngle(want - car.angle);
    inp.steer = clamp(diff * 2.8, -1, 1);

    // --- speed: brake for corners coming up ---
    const a = track.pointAt(car.lineS + 25);
    const b = track.pointAt(car.lineS + 25 + Math.max(50, speed * 0.9));
    const bend = Math.abs(wrapAngle(Math.atan2(b.dy, b.dx) - Math.atan2(a.dy, a.dx)));
    const targetSpeed = car.def.maxSpeed * this.skill * (1 - Math.min(0.55, bend * 0.6));
    inp.throttle = speed < targetSpeed ? 1 : 0;
    inp.brake = speed > targetSpeed + 30 ? 1 : 0;
    inp.handbrake = false;
    if (Math.abs(diff) > 1.4 && speed > 40) { inp.throttle = 0.3; }   // way off line: ease off

    // --- unstick: reverse out if pinned against something ---
    if (this.reverseTime > 0) {
      this.reverseTime -= dt;
      inp.throttle = 0; inp.brake = 1; inp.steer = -inp.steer;
    } else if (inp.throttle > 0 && speed < 10) {
      this.stuckTime += dt;
      if (this.stuckTime > 1.0) { this.reverseTime = 0.7; this.stuckTime = 0; this.stuckCount = (this.stuckCount || 0) + 1; }
    } else {
      this.stuckTime = 0;
      if (speed > 40) this.stuckCount = 0;
    }
    if ((this.stuckCount || 0) >= 4) { this.stuckCount = 0; world.requestReset(car); }
    this._watchdog(dt, world);

    // --- specials: one press when the moment is right ---
    inp.special = !!world.race && aiWantsSpecial(car, world.race, dt, this.aggression);
    if (inp.special) car.heldFor = 0;

    // --- shooting: anything alive in a narrow cone in front ---
    inp.fire = false;
    if (this.fireBurst > 0) { this.fireBurst -= dt; inp.fire = car.heat < 0.85; }
    else {
      for (const o of world.cars) {
        if (o === car || o.dead || o.protect > 0) continue;
        const dx = o.x - car.x, dy = o.y - car.y;
        const ahead = dx * f.x + dy * f.y;
        if (ahead < 10 || ahead > 150) continue;
        const side = Math.abs(dx * r.x + dy * r.y);
        if (side < 6 + ahead * 0.06 && Math.random() < this.aggression * dt * 4) {
          this.fireBurst = 0.3 + Math.random() * 0.5;
          break;
        }
      }
    }
  }
}

/**
 * Last line of defence against every kind of stuck: if an AI car's race progress hasn't
 * grown by 25 px in 5 seconds, put it back on the track.
 */
function watchdog(dt, world, holdOff = false) {
  const car = this.car;
  if (this.bestDist === undefined || car.dist < this.bestDist - 150) { this.bestDist = car.dist; this.noProgress = 0; }
  if (car.dist > this.bestDist + 25) { this.bestDist = car.dist; this.noProgress = 0; return; }
  if (holdOff) { this.noProgress = 0; return; }
  this.noProgress += dt;
  if (this.noProgress > 5) { this.noProgress = 0; world.requestReset(car); }
}
AIDriver.prototype._watchdog = watchdog;

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

/**
 * A mourner in Sunday's funeral procession: drives the racing line slowly and politely,
 * keeps its place in the convoy, never shoots. Racers are welcome to go around.
 * (Or through. The game doesn't judge. Noor might.)
 */
export class ProcessionDriver {
  constructor(car, track, ahead, speedFactor) {
    this.car = car;
    this.track = track;
    this.ahead = ahead;               // the mourner in front, or null for the hearse at the head
    this.speedFactor = speedFactor;
    this.stuckTime = 0;
    this.reverseTime = 0;
  }

  think(dt, world) {
    const car = this.car, track = this.track, inp = car.input;
    if (car.dead) return;
    const speed = car.speed;
    const p = track.pointAt(car.lineS + 18 + speed * 0.3);
    const diff = wrapAngle(Math.atan2(p.y - car.y, p.x - car.x) - car.angle);
    inp.steer = clamp(diff * 2.5, -1, 1);
    inp.fire = false;
    inp.handbrake = false;

    let target = car.def.maxSpeed * this.speedFactor;
    // keep convoy spacing
    if (this.ahead && !this.ahead.dead) {
      const gap = track.wrapS(this.ahead.lineS - car.lineS);
      if (gap < track.length / 2) {
        if (gap < 30) target = 0;
        else if (gap < 46) target *= 0.6;
        else if (gap > 90) target *= 1.25;   // catch up
      }
    }
    // don't drive into anything parked in front (wrecks, cars)
    const f = car.fwd, r = car.right;
    for (const o of world.obstacles) {
      if (o === car) continue;
      const dx = o.x - car.x, dy = o.y - car.y;
      const a = dx * f.x + dy * f.y, side = dx * r.x + dy * r.y;
      if (a > 6 && a < 40 && Math.abs(side) < 15) {
        target = Math.min(target, 28);                                   // slow down and edge around it
        inp.steer = clamp(inp.steer + (side > 0 ? -0.9 : 0.9), -1, 1);
        break;
      }
    }
    inp.throttle = speed < target ? 1 : 0;
    inp.brake = speed > target + 15 ? 1 : 0;

    if (this.reverseTime > 0) {
      this.reverseTime -= dt;
      inp.throttle = 0; inp.brake = 1; inp.steer = -inp.steer;
    } else if (target > 20 && speed < 6) {
      this.stuckTime += dt;
      if (this.stuckTime > 2) { this.stuckTime = 0; this.reverseTime = 0.8; this.stuckCount = (this.stuckCount || 0) + 1; }
      if ((this.stuckCount || 0) >= 3) { this.stuckCount = 0; world.requestReset(car); }
    } else this.stuckTime = 0;

    // Waiting in the convoy isn't being stuck.
    const waiting = this.ahead && !this.ahead.dead && track.wrapS(this.ahead.lineS - car.lineS) < 70;
    this._watchdog(dt, world, waiting);
  }
}
ProcessionDriver.prototype._watchdog = watchdog;
