// Things cars bump into that aren't walls: other cars, wrecks (permanent!) and props.
// Everything is approximated with circles. Wrecks are heavy and drag along the ground;
// props get knocked around.

import { PHYS } from './config.js';

/**
 * A dead car left on the track for the rest of the race. Heavy (3x the car) and very
 * draggy, but it can be shoved or blasted aside: a pile-up slows you down, it never
 * walls the road off for good.
 */
export class Wreck {
  constructor(car) {
    this.x = car.x; this.y = car.y; this.angle = car.angle;
    this.skin = car.skin;
    this.halfW = car.halfW; this.halfL = car.halfL;
    this.static = false;
    this.mass = (car.mass || 1) * 3;
    this.vx = 0; this.vy = 0;
    this.smokeTimer = 6 + Math.random() * 4;   // burns for a while, then just sits there
    this._local = car.circles().map(c => ({ dx: c.x - car.x, dy: c.y - car.y, r: c.r, front: c.front }));
    this._circles = this._local.map(c => ({ x: this.x + c.dx, y: this.y + c.dy, r: c.r, front: c.front }));
  }
  circles() {
    for (let i = 0; i < this._local.length; i++) { this._circles[i].x = this.x + this._local[i].dx; this._circles[i].y = this.y + this._local[i].dy; }
    return this._circles;
  }
  contains(px, py) {
    return this.circles().some(c => (px - c.x) ** 2 + (py - c.y) ** 2 <= c.r * c.r);
  }
  /** Would the wreck's body overlap a wall at (x, y)? (Same signature as Car's, for pushBody.) */
  _wallProbe(track, x, y) {
    for (const c of this._local) {
      const cx = x + c.dx, cy = y + c.dy, r = c.r - 1;
      if (track.isWall(cx, cy) || track.isWall(cx + r, cy) || track.isWall(cx - r, cy) || track.isWall(cx, cy + r) || track.isWall(cx, cy - r)) return true;
    }
    return false;
  }
  update(dt, track) {
    if (this.vx === 0 && this.vy === 0) return;
    const k = Math.exp(-6 * dt);                // scraping along on its rims
    this.vx *= k; this.vy *= k;
    if (this.vx * this.vx + this.vy * this.vy < 4) { this.vx = 0; this.vy = 0; return; }
    const nx = this.x + this.vx * dt, ny = this.y + this.vy * dt;
    if (this._wallProbe(track, nx, ny)) { this.vx *= -0.3; this.vy *= -0.3; }
    else { this.x = nx; this.y = ny; }
  }
}

const PROP_DEFS = {
  traffic_cone: { r: 3, mass: 0.05, friction: 2.2, size: 8 },
  tire_stack:   { r: 6, mass: 0.6,  friction: 4.0, size: 12 },
};

export class Prop {
  constructor(type, x, y, image) {
    const d = PROP_DEFS[type];
    this.type = type; this.image = image; this.size = d.size;
    this.x = x; this.y = y; this.vx = 0; this.vy = 0;
    this.angle = 0; this.spin = 0;
    this.r = d.r; this.mass = d.mass; this.friction = d.friction;
    this.static = false;
  }
  circles() { return [{ x: this.x, y: this.y, r: this.r, front: false }]; }

  update(dt, track) {
    const k = Math.exp(-this.friction * dt);
    this.vx *= k; this.vy *= k; this.spin *= k;
    this.angle += this.spin * dt;
    const nx = this.x + this.vx * dt, ny = this.y + this.vy * dt;
    if (track.isWall(nx, ny)) { this.vx *= -0.4; this.vy *= -0.4; }
    else { this.x = nx; this.y = ny; }
  }
}

/**
 * Resolve overlap between two bodies (cars, wrecks, props).
 * Returns the impact speed (px/s along the contact normal) or 0.
 */
export function collide(a, b, track) {
  if (a.static && b.static) return null;
  const ca = a.circles(), cb = b.circles();
  let result = null;
  for (const p of ca) {
    for (const q of cb) {
      let dx = q.x - p.x, dy = q.y - p.y;
      const rr = p.r + q.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      let d = Math.sqrt(d2);
      if (d < 0.001) { dx = 1; dy = 0; d = 1; }
      const nx = dx / d, ny = dy / d;            // from a to b
      const overlap = rr - d;
      const ia = a.static ? 0 : 1 / a.mass, ib = b.static ? 0 : 1 / b.mass;
      const sum = ia + ib;
      if (sum === 0) continue;

      // push apart, but never into a wall
      pushBody(a, -nx * overlap * ia / sum, -ny * overlap * ia / sum, track);
      pushBody(b, nx * overlap * ib / sum, ny * overlap * ib / sum, track);

      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const j = -(1 + PHYS.carRestitution) * rel / sum;
        a.vx -= j * ia * nx; a.vy -= j * ia * ny;
        b.vx += j * ib * nx; b.vy += j * ib * ny;
        if (b.spin !== undefined) b.spin += (Math.random() - 0.5) * j * 0.2;
        if (a.spin !== undefined) a.spin += (Math.random() - 0.5) * j * 0.2;
        if (!result || -rel > result.impact) {
          result = { impact: -rel, nx, ny, x: p.x + nx * p.r, y: p.y + ny * p.r, aFront: p.front, bFront: q.front };
        }
      }
    }
  }
  return result;
}

function pushBody(body, dx, dy, track) {
  if (body.static || (dx === 0 && dy === 0)) return;
  const ox = body.x, oy = body.y;
  body.x += dx; body.y += dy;
  // Cars and wrecks check their whole outline; props just check their centre.
  const blocked = body._wallProbe ? body._wallProbe(track, body.x, body.y, body.angle) : track.isWall(body.x, body.y);
  if (blocked) { body.x = ox; body.y = oy; }
}
