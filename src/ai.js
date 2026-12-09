// AI driver: follows the racing line with its own lane offset, slows for corners,
// swerves around wrecks and cars, shoots at whoever is in front, and un-sticks itself.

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
    let avoid = 0;
    for (const o of world.obstacles) {
      if (o === car) continue;
      const dx = o.x - car.x, dy = o.y - car.y;
      const ahead = dx * f.x + dy * f.y;
      if (ahead < 4 || ahead > 40 + speed * 0.45) continue;
      const side = dx * r.x + dy * r.y;
      if (Math.abs(side) < 18) avoid += (side > 0 ? -1 : 1) * (1 - ahead / (40 + speed * 0.45));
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

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function wrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
