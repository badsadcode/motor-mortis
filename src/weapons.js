// Pickups and special weapons: crates on the track, the item roulette, rockets, the homing
// Wreath Seeker, mines, oil slicks, nitro, shields and wrenches. Also how the AI uses them.
//
// Ownership: the Race owns one Arsenal. Cars only carry state (special, roulette, nitro,
// shield, spin); everything that flies or lies on the road lives in here. Explosions go
// through race.blast() so cars, props, mines and kill credit all work the same everywhere.

import { PICKUP, ARMS, S } from './config.js';
import { makeCanvas } from './assets.js';

export const ITEM_TYPES = Object.keys(ARMS);

export class Arsenal {
  constructor(track) {
    this.track = track;
    this.pickups = placePickups(track);
    this.missiles = [];   // rockets and homing: {kind, x, y, vx, vy, angle, owner, life, target, lineIdx}
    this.mines = [];      // {x, y, owner, age, boom}
    this.slicks = [];     // {x, y, owner, age}
  }

  // ---------------------------------------------------------------- per-step

  update(dt, race) {
    this._pickups(dt, race);
    for (const car of race.allCars) {
      car.specialCd = Math.max(0, car.specialCd - dt);
      if (car.roulette > 0) {
        car.roulette -= dt;
        if (car.roulette <= 0) {
          if (car.special?.type === 'repair') this.use(car, race);   // a wrench is used on the spot
          else if (car === race.player) race.sound('ready');
        }
      }
    }
    this._missiles(dt, race);
    this._mines(dt, race);
    this._slicks(dt, race);
  }

  _pickups(dt, race) {
    for (const p of this.pickups) {
      if (p.respawn > 0) { p.respawn -= dt; continue; }
      for (const car of race.allCars) {
        if (car.dead || car.driver === 'npc') continue;
        if (Math.abs(car.x - p.x) > PICKUP.radius + 8 || Math.abs(car.y - p.y) > PICKUP.radius + 8) continue;
        if (Math.hypot(car.x - p.x, car.y - p.y) > PICKUP.radius + 4) continue;
        p.respawn = PICKUP.respawn;              // smashed, whether or not you had room for it
        race.fx.burst(p.x, p.y, 'debris', 8);
        race.sound('pickup', p.x, p.y);
        if (!car.special && car.roulette <= 0) {
          const type = rollItem(car, race);
          car.special = { type, ammo: ARMS[type].ammo };
          car.roulette = PICKUP.roulette;
        }
        break;
      }
    }
  }

  /** Fire / drop / activate the car's special. Returns true if something happened. */
  use(car, race) {
    const sp = car.special;
    if (!sp || car.dead || car.roulette > 0 || car.specialCd > 0) return false;
    const f = car.fwd, A = ARMS[sp.type];
    const fwdSpeed = Math.max(0, car.vx * f.x + car.vy * f.y);
    switch (sp.type) {
      case 'rockets':
      case 'homing': {
        const sp0 = A.speed + (sp.type === 'rockets' ? fwdSpeed : fwdSpeed * 0.5);
        const x = car.x + f.x * (car.halfL + 4), y = car.y + f.y * (car.halfL + 4);
        const m = { kind: sp.type, x, y, vx: f.x * sp0, vy: f.y * sp0, angle: car.angle, owner: car, life: A.life,
          target: sp.type === 'homing' ? pickTarget(car, race) : null, lineIdx: car.lineIdx };
        this.missiles.push(m);
        race.sound(sp.type === 'rockets' ? 'rocket' : 'missile', x, y);
        m.beep = 0;
        car.specialCd = sp.type === 'rockets' ? 0.3 : 0.5;
        break;
      }
      case 'mines': {
        this.mines.push({ x: car.x - f.x * (car.halfL + 6), y: car.y - f.y * (car.halfL + 6), owner: car, age: 0, boom: false });
        if (this.mines.length > A.max) this.mines.shift();
        race.sound('mine', car.x, car.y);
        car.specialCd = 0.35;
        break;
      }
      case 'oil': {
        this.slicks.push({ x: car.x - f.x * (car.halfL + 10), y: car.y - f.y * (car.halfL + 10), owner: car, age: 0 });
        if (this.slicks.length > A.max) this.slicks.shift();
        race.sound('oil', car.x, car.y);
        car.specialCd = 0.5;
        break;
      }
      case 'nitro':
        car.nitro = A.time;
        race.sound('nitro', car.x, car.y);
        break;
      case 'shield':
        car.shield = A.time;
        race.sound('shield', car.x, car.y);
        break;
      case 'repair':
        car.health = Math.min(car.maxHealth, car.health + A.heal);
        race.sound('repair', car.x, car.y);
        break;
    }
    if (--sp.ammo <= 0) car.special = null;
    return true;
  }

  _missiles(dt, race) {
    const track = this.track, keep = [];
    for (const m of this.missiles) {
      m.life -= dt;
      let alive = m.life > 0;
      if (!alive) { this._explode(m, race); continue; }

      if (m.kind === 'homing') {
        this._steerHoming(m, dt, race);
        // lock-on warning for the player, beeping faster as it closes in
        if (m.target === race.player && (m.beep -= dt) <= 0) {
          race.sound('lockon');
          m.beep = Math.max(0.1, Math.hypot(m.x - m.target.x, m.y - m.target.y) / 900);
        }
      }
      if (Math.random() < dt * 40) race.fx.add({ kind: 'pixel', x: m.x, y: m.y, vx: rnd(10), vy: rnd(10), life: 0.45, colour: pick(['#7e7989', '#544f5f', '#aca9b5']), size: 2 });

      const steps = 4;
      for (let s = 0; s < steps && alive; s++) {
        m.x += m.vx * dt / steps; m.y += m.vy * dt / steps;
        if (track.isWall(m.x, m.y)) { alive = false; break; }
        for (const o of race.obstacles) {
          if (o === m.owner || Math.abs(o.x - m.x) > 24 || Math.abs(o.y - m.y) > 24) continue;
          if (o.circles().some(c => Math.hypot(c.x - m.x, c.y - m.y) < c.r + 2)) { alive = false; break; }
        }
      }
      if (alive) keep.push(m); else this._explode(m, race);
    }
    this.missiles = keep;
  }

  _steerHoming(m, dt, race) {
    const A = ARMS.homing, track = this.track;
    if (m.target && (m.target.dead || m.target.finished)) m.target = null;
    // Follow the track: aim at the target if we can see it, otherwise at the racing line ahead.
    const pr = track.project(m.x, m.y, m.lineIdx, 4, 30);
    m.lineIdx = pr.idx;
    let tx, ty;
    if (m.target && lineOfSight(track, m.x, m.y, m.target.x, m.target.y)) { tx = m.target.x; ty = m.target.y; }
    else { const p = track.pointAt(pr.s + 70); tx = p.x; ty = p.y; }
    const want = Math.atan2(ty - m.y, tx - m.x);
    const diff = Math.atan2(Math.sin(want - m.angle), Math.cos(want - m.angle));
    m.angle += Math.max(-A.turn * dt, Math.min(A.turn * dt, diff));
    const sp = Math.hypot(m.vx, m.vy);
    m.vx = Math.cos(m.angle) * sp; m.vy = Math.sin(m.angle) * sp;
  }

  _explode(m, race) {
    const A = ARMS[m.kind];
    race.blast(m.x, m.y, { radius: A.radius, damage: A.damage, push: A.push, source: m.owner });
  }

  _mines(dt, race) {
    const A = ARMS.mines;
    // bullets set mines off
    for (const b of race.bullets) {
      if (b.life <= 0) continue;
      for (const mn of this.mines) {
        if (!mn.boom && Math.abs(b.x - mn.x) < 5 && Math.abs(b.y - mn.y) < 5) { mn.boom = true; mn.boomBy = b.owner; b.life = 0; }
      }
    }
    const keep = [];
    for (const mn of this.mines) {
      mn.age += dt;
      if (!mn.boom && mn.age > A.arm) {
        for (const car of race.allCars) {
          if (car.dead || (car === mn.owner && mn.age < A.arm + 1)) continue;
          if (Math.abs(car.x - mn.x) > 20 || Math.abs(car.y - mn.y) > 20) continue;
          if (car.circles().some(c => Math.hypot(c.x - mn.x, c.y - mn.y) < c.r + A.trigger - 6)) { mn.boom = true; break; }
        }
      }
      if (mn.boom) { race.blast(mn.x, mn.y, { radius: A.radius, damage: A.damage, push: A.push, source: mn.boomBy || mn.owner }); continue; }
      if (mn.age < A.life) keep.push(mn);
    }
    // blasts can mark more mines (chain reaction): they go off next step
    this.mines = keep;
  }

  /** Called by race.blast so mines near an explosion go off too. */
  chain(x, y, radius, source) {
    for (const mn of this.mines) if (!mn.boom && Math.hypot(mn.x - x, mn.y - y) < radius) { mn.boom = true; mn.boomBy ||= source; }
  }

  _slicks(dt, race) {
    const A = ARMS.oil;
    this.slicks = this.slicks.filter(sl => (sl.age += dt) < A.life);
    for (const car of race.allCars) {
      if (car.dead) continue;
      const inSlick = this.slicks.some(sl => (sl.owner !== car || sl.age > 1.2) && Math.hypot(car.x - sl.x, car.y - sl.y) < A.radius);
      if (inSlick && !car.inSlick && car.shield <= 0) {
        car.spin = A.spin;
        car.spinRate = (Math.random() < 0.5 ? -1 : 1) * (4 + car.speed / 40);
        race.sound('spin', car.x, car.y);
      }
      car.inSlick = inSlick;
    }
  }

  // ---------------------------------------------------------------- drawing

  /** Things that lie on the road: under the cars. */
  drawUnder(ctx, cx, cy, clock) {
    const vis = o => o.x > cx - 30 && o.x < cx + 510 && o.y > cy - 30 && o.y < cy + 300;
    const A = ARMS.oil;
    for (const sl of this.slicks) {
      if (!vis(sl)) continue;
      const fade = Math.min(1, (A.life - sl.age) / 3);
      if (ART.oil_slick) {
        ctx.globalAlpha = fade;
        ctx.drawImage(ART.oil_slick, Math.round(sl.x - cx) - 16, Math.round(sl.y - cy) - 12);
        ctx.globalAlpha = 1;
        continue;
      }
      ctx.globalAlpha = 0.85 * fade;
      ctx.fillStyle = '#0b0a10';
      ctx.beginPath(); ctx.ellipse(Math.round(sl.x - cx), Math.round(sl.y - cy), A.radius, A.radius * 0.75, 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#302c37';
      ctx.beginPath(); ctx.ellipse(Math.round(sl.x - cx - 4), Math.round(sl.y - cy - 3), 5, 3, 0.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7b5ea7';                                       // oily rainbow glint
      ctx.fillRect(Math.round(sl.x - cx + 3), Math.round(sl.y - cy - 2), 3, 1);
      ctx.globalAlpha = 1;
    }
    for (const mn of this.mines) {
      if (!vis(mn)) continue;
      const x = Math.round(mn.x - cx), y = Math.round(mn.y - cy);
      const lampOn = mn.age > ARMS.mines.arm && Math.floor(clock * 4 + mn.x) % 2;
      if (ART.mine) { ctx.drawImage(ART.mine, lampOn ? 8 : 0, 0, 8, 8, x - 4, y - 4, 8, 8); continue; }
      ctx.fillStyle = '#0b0a10'; ctx.fillRect(x - 3, y - 2, 6, 4); ctx.fillRect(x - 2, y - 3, 4, 6);
      ctx.fillStyle = '#544f5f'; ctx.fillRect(x - 2, y - 2, 4, 4);
      ctx.fillStyle = lampOn ? '#ff3b30' : '#7e2a22';
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    for (const p of this.pickups) {
      if (p.respawn > 0 || !vis(p)) continue;
      const bob = Math.round(Math.sin(clock * 3 + p.phase) * 1.5);
      const x = Math.round(p.x - cx) - 6, y = Math.round(p.y - cy) - 6;
      ctx.globalAlpha = 0.35; ctx.fillStyle = '#0b0a10'; ctx.fillRect(x + 1, y + 3, 12, 11); ctx.globalAlpha = 1;
      if (ART.crate) {
        // idle, with Sparky's glint running across the lid every couple of seconds
        const g = (clock + p.phase) % 2.4;
        const frame = g < 0.3 ? 1 + Math.floor(g / 0.1) : 0;
        ctx.drawImage(ART.crate, frame * 12, 0, 12, 12, x, y + bob, 12, 12);
      } else {
        ctx.drawImage(CRATE, x, y + bob);
        if (Math.floor(clock * 2 + p.phase) % 3 === 0) { ctx.fillStyle = '#ffffff'; ctx.fillRect(x + 2, y + 2 + bob, 2, 1); }
      }
    }
  }

  /** Things in the air or around cars: over the cars. */
  drawOver(ctx, cx, cy, clock, cars) {
    for (const m of this.missiles) {
      const x = m.x - cx, y = m.y - cy;
      const img = m.kind === 'homing' ? ART.wreath_seeker : ART.rocket;
      if (img) {                                                           // sprites face up, angle 0 faces right
        ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(m.angle + Math.PI / 2);
        ctx.drawImage(img, (Math.floor(clock * 20) % 2) * 8, 0, 8, 8, -4, -4, 8, 8);
        ctx.restore();
        continue;
      }
      ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(m.angle);
      ctx.fillStyle = Math.floor(clock * 30) % 2 ? '#f8d381' : '#e78053';
      ctx.fillRect(-10, -1, 4, 2);                                         // flame
      ctx.fillStyle = m.kind === 'homing' ? '#657957' : '#e6dec9';
      ctx.fillRect(-6, -1.5, 10, 3);                                       // body
      ctx.fillStyle = '#0b0a10'; ctx.fillRect(-6, -2.5, 2, 5);             // fins
      ctx.fillStyle = '#b8593e'; ctx.fillRect(4, -1, 2, 2);                // nose
      if (m.kind === 'homing') { ctx.fillStyle = '#c7414e'; ctx.fillRect(-2, -2.5, 2, 5); } // the wreath ribbon
      ctx.restore();
    }
    for (const c of cars) {
      if (c.shield > 0 && (c.shield > 1 || Math.floor(clock * 10) % 2)) {
        ctx.strokeStyle = '#9fd3e6'; ctx.globalAlpha = 0.55 + Math.sin(clock * 12) * 0.2;
        ctx.beginPath(); ctx.arc(Math.round(c.x - cx), Math.round(c.y - cy), c.halfL + 4, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }
}

// ------------------------------------------------------------------ helpers

/**
 * Rows of crates across the road, evenly along the racing line, skipping the start/finish
 * straight. Lanes stay on drivable surface.
 */
function placePickups(track) {
  const L = track.length;
  const rows = Math.max(3, Math.min(PICKUP.maxRows, Math.round(L / PICKUP.rowSpacing)));
  const out = [];
  for (let i = 0; i < rows; i++) {
    let s = (L * (i + 0.6)) / rows;
    if (s > L - 140 || s < 140) continue;                 // keep the grid and the line clear
    const p = track.pointAt(s);
    const half = track.halfWidthAt(p.idx);
    const lanes = half > 34 ? [-15, 0, 15] : half > 22 ? [-9, 9] : [0];
    for (const lane of lanes) {
      const x = p.x - p.dy * lane, y = p.y + p.dx * lane;
      const surf = track.surfaceAt(x, y);
      if (surf === S.WALL || surf === S.DEADLY || track.isWall(x - 6, y) || track.isWall(x + 6, y)) continue;
      out.push({ x, y, s, lane, respawn: 0, phase: Math.random() * 6 });
    }
  }
  return out;
}

/** What's in the box? Leaders get defensive toys, backmarkers get the nasty ones. */
function rollItem(car, race) {
  const n = race.cars.length;
  const r = n > 1 && race.cars.includes(car) ? (race.positionOf(car) - 1) / (n - 1) : 0.5;   // 0 = leading
  const hurt = 1 - car.health / car.maxHealth;
  const w = {
    rockets: 3 + 2 * r,
    homing: 0.4 + 3.6 * r,
    mines: 3.5 - 1.5 * r,
    oil: 3 - 1.5 * r,
    nitro: 1 + 3 * r,
    shield: 2,
    repair: 5 * hurt * hurt + 0.2,
  };
  let total = 0; for (const k in w) total += w[k];
  let x = Math.random() * total;
  for (const k in w) { x -= w[k]; if (x <= 0) return k; }
  return 'rockets';
}

/** The Wreath Seeker wants the car just ahead of you in the race, else the nearest one in front. */
function pickTarget(car, race) {
  const st = race.standings().filter(c => !c.dead && !c.finished);
  const i = st.indexOf(car);
  if (i > 0 && Math.hypot(st[i - 1].x - car.x, st[i - 1].y - car.y) < 700) return st[i - 1];
  let best = null, bd = 520;
  const f = car.fwd;
  for (const o of race.cars) {
    if (o === car || o.dead || o.finished) continue;
    const dx = o.x - car.x, dy = o.y - car.y, d = Math.hypot(dx, dy);
    if (d < bd && (dx * f.x + dy * f.y) / (d || 1) > 0.3) { best = o; bd = d; }
  }
  return best;
}

function lineOfSight(track, x0, y0, x1, y1) {
  const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 6);
  for (let i = 1; i < n; i++) if (track.isWall(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n)) return false;
  return true;
}

// ------------------------------------------------------------------ AI

/**
 * Should this AI car use its special now? Called every step from AIDriver.think.
 * `want` (0..1) is the driver's aggression: higher fires sooner and more loosely.
 */
export function aiWantsSpecial(car, race, dt, want) {
  const sp = car.special;
  if (!sp) { car.heldFor = 0; return false; }
  if (car.roulette > 0 || car.specialCd > 0) return false;
  car.heldFor = (car.heldFor || 0) + dt;
  const f = car.fwd, r = car.right;
  const chance = p => Math.random() < p * dt * (0.5 + want);
  const rivals = race.cars.filter(o => o !== car && !o.dead && o.protect <= 0);
  const rel = o => { const dx = o.x - car.x, dy = o.y - car.y; return { ahead: dx * f.x + dy * f.y, side: dx * r.x + dy * r.y, d: Math.hypot(dx, dy) }; };
  switch (sp.type) {
    case 'rockets':
      return rivals.some(o => { const q = rel(o); return q.ahead > 20 && q.ahead < 260 && Math.abs(q.side) < 10 + q.ahead * 0.05; }) && chance(6);
    case 'homing':
      return (rivals.some(o => { const q = rel(o); return q.ahead > 40 && q.d < 450; }) && chance(2)) || car.heldFor > 15;
    case 'mines':
    case 'oil':
      return (rivals.some(o => { const q = rel(o); return q.ahead < -10 && q.ahead > -150 && Math.abs(q.side) < 18; }) && chance(4)) || (car.heldFor > 10 && chance(0.5));
    case 'nitro': {
      const t = race.track, a = t.pointAt(car.lineS + 20), b = t.pointAt(car.lineS + 220);
      const bend = Math.abs(Math.atan2(Math.sin(Math.atan2(b.dy, b.dx) - Math.atan2(a.dy, a.dx)), Math.cos(Math.atan2(b.dy, b.dx) - Math.atan2(a.dy, a.dx))));
      return bend < 0.25 && car.speed > car.def.maxSpeed * 0.5 && chance(3);
    }
    case 'shield': {
      const threatened = race.arsenal.missiles.some(m => m.target === car) || car.health < car.maxHealth * 0.4 ||
        race.bullets.some(b => b.owner !== car && Math.abs(b.x - car.x) < 40 && Math.abs(b.y - car.y) < 40);
      return (threatened && chance(8)) || car.heldFor > 20;
    }
    default:
      return true;
  }
}

// ------------------------------------------------------------------ art

/** Sparky's sprites from assets/pickups/ (see docs/PICKUP_SPEC.md). Missing ones keep a placeholder. */
const ART = {};
const ART_FILES = ['crate', 'icons', 'rocket', 'wreath_seeker', 'mine', 'oil_slick'];

export async function loadPickupArt(loadImage) {
  const imgs = await Promise.all(ART_FILES.map(n => loadImage(`assets/pickups/${n}.png`).catch(() => null)));
  ART_FILES.forEach((n, i) => { if (imgs[i]) ART[n] = imgs[i]; else console.warn(`pickup art missing: ${n}.png (using placeholder)`); });
  // icons.png: 16x16 cells in ITEM_TYPES order (rockets, homing, mines, oil, nitro, shield, repair)
  if (ART.icons) ITEM_TYPES.forEach((type, i) => {
    const c = makeCanvas(16, 16);
    c.getContext('2d').drawImage(ART.icons, i * 16, 0, 16, 16, 0, 0, 16, 16);
    ICONS[type] = c;
  });
}

// Placeholders, drawn in code: used for any sprite that didn't load.

const PAL = { K: '#0b0a10', L: '#e78053', O: '#b8593e', D: '#7a3b2b', Y: '#f8d381' };
const CRATE = pixelArt([
  '.KKKKKKKKKK.',
  'KLLLLLLLLLLK',
  'KLOOOOOOOODK',
  'KLOOOYYOOODK',
  'KLOOYOOYOODK',
  'KLOOOOOYOODK',
  'KLOOOOYOOODK',
  'KLOOOOOOOODK',
  'KLOOOOYOOODK',
  'KLOOOOOOOODK',
  'KDDDDDDDDDDK',
  '.KKKKKKKKKK.',
], PAL);

function pixelArt(rows, pal) {
  const c = makeCanvas(rows[0].length, rows.length), g = c.getContext('2d');
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) { g.fillStyle = pal[ch]; g.fillRect(x, y, 1, 1); } }));
  return c;
}

/** 16x16 HUD icons, one per item type. */
export const ICONS = (() => {
  const icons = {};
  const mk = draw => { const c = makeCanvas(16, 16), g = c.getContext('2d'); draw(g); return c; };
  const rocket = (g, x, y, body) => { g.fillStyle = body; g.fillRect(x, y + 2, 3, 8); g.fillStyle = '#b8593e'; g.fillRect(x, y, 3, 2); g.fillStyle = '#e78053'; g.fillRect(x, y + 10, 3, 2); g.fillStyle = '#f8d381'; g.fillRect(x + 1, y + 12, 1, 2); };
  icons.rockets = mk(g => { rocket(g, 2, 1, '#aca9b5'); rocket(g, 6, 2, '#aca9b5'); rocket(g, 10, 1, '#aca9b5'); });
  icons.homing = mk(g => {
    g.fillStyle = '#657957'; g.beginPath(); g.arc(8, 8, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0b0a10'; g.beginPath(); g.arc(8, 8, 3, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c7414e'; g.fillRect(6, 11, 2, 5); g.fillRect(9, 11, 2, 4);
  });
  icons.mines = mk(g => {
    g.fillStyle = '#0b0a10'; g.fillRect(3, 6, 10, 6); g.fillRect(5, 4, 6, 10); g.fillRect(7, 2, 2, 2); g.fillRect(1, 8, 2, 2); g.fillRect(13, 8, 2, 2);
    g.fillStyle = '#544f5f'; g.fillRect(5, 6, 6, 6); g.fillStyle = '#ff3b30'; g.fillRect(7, 8, 2, 2);
  });
  icons.oil = mk(g => {
    g.fillStyle = '#0b0a10'; g.beginPath(); g.moveTo(8, 1); g.quadraticCurveTo(14, 9, 8, 15); g.quadraticCurveTo(2, 9, 8, 1); g.fill();
    g.fillStyle = '#7b5ea7'; g.fillRect(6, 8, 2, 3);
  });
  icons.nitro = mk(g => {
    g.fillStyle = '#4f86a8'; g.fillRect(4, 3, 8, 11); g.fillStyle = '#9fd3e6'; g.fillRect(5, 4, 2, 9);
    g.fillStyle = '#aca9b5'; g.fillRect(6, 1, 4, 2); g.fillStyle = '#f8d381'; g.fillRect(6, 7, 4, 3);
  });
  icons.shield = mk(g => {
    g.strokeStyle = '#9fd3e6'; g.lineWidth = 2; g.beginPath(); g.arc(8, 8, 6, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#e6dec9'; g.fillRect(5, 5, 2, 2);
  });
  icons.repair = mk(g => {
    g.fillStyle = '#aca9b5'; g.save(); g.translate(8, 8); g.rotate(-Math.PI / 4); g.fillRect(-1.5, -6, 3, 12);
    g.fillRect(-4, -7, 8, 3); g.fillStyle = '#0b0a10'; g.fillRect(-1, -7, 2, 2); g.restore();
  });
  return icons;
})();

function rnd(n) { return (Math.random() - 0.5) * n; }
function pick(a) { return a[(Math.random() * a.length) | 0]; }
