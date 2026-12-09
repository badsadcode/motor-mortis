// Drawing. The world is drawn at 480x270 onto an offscreen canvas, then scaled up by a
// whole number onto the visible canvas (crisp pixels). The HUD is drawn afterwards at full
// resolution so text stays sharp.

import { VIEW_W, VIEW_H, WEAPON, RACE, ARMS } from './config.js';
import { makeCanvas } from './assets.js';
import { ICONS, ITEM_TYPES } from './weapons.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.view = makeCanvas(VIEW_W, VIEW_H);
    this.vctx = this.view.getContext('2d');
    this.camX = 0; this.camY = 0;
    this.debug = false;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const s = Math.max(1, Math.floor(Math.min(innerWidth / VIEW_W, innerHeight / VIEW_H)));
    this.scale = s;
    this.canvas.width = VIEW_W * s;
    this.canvas.height = VIEW_H * s;
  }

  follow(car, track, dt, snap = false) {
    // Look ahead in the direction of travel so you can see what's coming.
    const tx = car.x + car.vx * 0.5 - VIEW_W / 2;
    const ty = car.y + car.vy * 0.5 - VIEW_H / 2;
    const k = snap ? 1 : 1 - Math.exp(-dt * 5);
    this.camX += (tx - this.camX) * k;
    this.camY += (ty - this.camY) * k;
    this.camX = Math.max(0, Math.min(track.w - VIEW_W, this.camX));
    this.camY = Math.max(0, Math.min(track.h - VIEW_H, this.camY));
  }

  drawWorld(race) {
    const ctx = this.vctx, track = race.track;
    const cx = Math.round(this.camX), cy = Math.round(this.camY);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(track.ground, cx, cy, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);
    ctx.drawImage(race.fx.skids, cx, cy, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);

    const visible = o => o.x > cx - 40 && o.x < cx + VIEW_W + 40 && o.y > cy - 40 && o.y < cy + VIEW_H + 40;

    // shadows first, then bodies, so a car never gets another car's shadow on top of it
    const wrecks = race.wrecks.filter(visible);
    const cars = race.allCars.filter(c => !c.dead && visible(c));
    race.arsenal.drawUnder(ctx, cx, cy, race.clock);
    for (const w of wrecks) this._sprite(ctx, w.skin.shadow, 3, w, cx - 2, cy - 2, 0.35);
    for (const p of race.props) if (visible(p)) this._prop(ctx, p, cx - 1, cy - 1, true);
    for (const c of cars) this._sprite(ctx, c.skin.shadow, c.damageFrame, c, cx - 2, cy - 2, 0.35);
    for (const w of wrecks) this._sprite(ctx, w.skin.strip, 3, w, cx, cy, 1);
    for (const p of race.props) if (visible(p)) this._prop(ctx, p, cx, cy, false);
    for (const c of cars) {
      if (c.protect > 0 && Math.floor(race.clock * 12) % 2) continue;   // spawn-protection blink
      this._sprite(ctx, c.skin.strip, c.damageFrame, c, cx, cy, 1);
    }

    ctx.fillStyle = '#f8d381';
    for (const b of race.bullets) ctx.fillRect(Math.round(b.x - cx), Math.round(b.y - cy), 2, 2);
    race.arsenal.drawOver(ctx, cx, cy, race.clock, cars);
    race.fx.draw(ctx, cx, cy);
    ctx.drawImage(track.over, cx, cy, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);

    // a small marker over the player for the first seconds, so you can find yourself
    const pl = race.player;
    if (!pl.dead && race.time < 3) {
      const x = Math.round(pl.x - cx), y = Math.round(pl.y - cy - 22 + Math.sin(race.clock * 8) * 2);
      ctx.fillStyle = '#f8d381';
      ctx.fillRect(x - 3, y, 7, 2); ctx.fillRect(x - 2, y + 2, 5, 1); ctx.fillRect(x - 1, y + 3, 3, 1); ctx.fillRect(x, y + 4, 1, 1);
    }

    if (this.debug) this._debug(ctx, race, cx, cy);

    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.view, 0, 0, this.canvas.width, this.canvas.height);
  }

  _sprite(ctx, img, frame, o, cx, cy, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(Math.round(o.x - cx), Math.round(o.y - cy));
    ctx.rotate(o.angle + Math.PI / 2);          // sprites face up, angle 0 faces right
    ctx.drawImage(img, frame * 32, 0, 32, 32, -16, -16, 32, 32);
    ctx.restore();
  }

  _prop(ctx, p, cx, cy, shadow) {
    ctx.save();
    ctx.translate(Math.round(p.x - cx), Math.round(p.y - cy));
    ctx.rotate(p.angle);
    if (shadow) { ctx.globalAlpha = 0.3; ctx.fillStyle = '#0b0a10'; ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); }
    else ctx.drawImage(p.image, -p.size / 2, -p.size / 2);
    ctx.restore();
  }

  _debug(ctx, race, cx, cy) {
    ctx.globalAlpha = 0.35;
    ctx.drawImage(race.track.maskImage, cx, cy, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#fff'; ctx.beginPath();
    race.track.pts.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, p.x - cx, p.y - cy));
    ctx.closePath(); ctx.stroke();
    for (const c of race.allCars) {
      if (c.dead) continue;
      const p = race.track.pointAt(c.lineS);
      ctx.strokeStyle = c.offTrack ? '#f00' : '#0f0';
      ctx.beginPath(); ctx.moveTo(c.x - cx, c.y - cy); ctx.lineTo(p.x - cx, p.y - cy); ctx.stroke();
    }
  }

  // ------------------------------------------------------------------ HUD

  text(str, x, y, { size = 8, colour = '#e6dec9', align = 'left', shadow = true } = {}) {
    const ctx = this.ctx, s = this.scale;
    ctx.font = `bold ${Math.round(size * s)}px "Courier New", monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'top';
    if (shadow) { ctx.fillStyle = '#0b0a10'; ctx.fillText(str, x * s + s, y * s + s); }
    ctx.fillStyle = colour;
    ctx.fillText(str, x * s, y * s);
  }

  box(x, y, w, h, colour = 'rgba(11,10,16,0.72)') {
    const s = this.scale;
    this.ctx.fillStyle = colour;
    this.ctx.fillRect(x * s, y * s, w * s, h * s);
  }

  drawHUD(race) {
    const p = race.player, s = this.scale, ctx = this.ctx;
    const t = race.time;

    // top-left: lap, position, time
    this.box(4, 4, 118, 30);
    this.text(`LAP ${race.lapOf(p)}/${race.laps}`, 8, 7, { size: 10 });
    this.text(`POS ${race.positionOf(p)}/${race.cars.length}`, 66, 7, { size: 10, colour: '#f8d381' });
    this.text(formatTime(p.finished ? p.finishTime : t), 8, 21, { size: 8, colour: '#aca9b5' });
    this.text(`WRECKS ${p.kills}`, 66, 21, { size: 8, colour: '#e78053' });

    // bottom-left: health + gun heat
    const hp = Math.max(0, p.health / p.maxHealth);
    this.box(4, VIEW_H - 24, 104, 20);
    this.text('HP', 8, VIEW_H - 22, { size: 7 });
    this.box(24, VIEW_H - 21, 80, 5, '#302c37');
    this.box(24, VIEW_H - 21, 80 * hp, 5, hp > 0.66 ? '#657957' : hp > 0.33 ? '#d69a4c' : '#b8593e');
    this.text('GUN', 8, VIEW_H - 13, { size: 7 });
    this.box(24, VIEW_H - 12, 80, 4, '#302c37');
    this.box(24, VIEW_H - 12, 80 * p.heat, 4, p.overheated ? '#b8593e' : '#aca9b5');

    // bottom-left, next to HP: the item slot (spins while the roulette runs)
    this.box(112, VIEW_H - 24, 86, 20);
    let item = p.special?.type;
    if (p.roulette > 0) item = ITEM_TYPES[Math.floor(race.clock * 14) % ITEM_TYPES.length];
    if (item) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(ICONS[item], 114 * s, (VIEW_H - 22) * s, 16 * s, 16 * s);
      if (p.roulette <= 0) {
        this.text(ARMS[item].name, 133, VIEW_H - 22, { size: 6, colour: '#f8d381' });
        this.text(p.special.ammo > 1 ? `x${p.special.ammo}   [X]` : '[X]', 133, VIEW_H - 13, { size: 6, colour: '#aca9b5' });
      }
    } else this.text('no weapon', 133, VIEW_H - 17, { size: 6, colour: '#544f5f' });
    if (p.nitro > 0) this.box(112, VIEW_H - 5, 86 * p.nitro / ARMS.nitro.time, 1, '#9fd3e6');
    if (p.shield > 0) this.box(112, VIEW_H - 5, 86 * p.shield / ARMS.shield.time, 1, '#e6dec9');

    // top-right: minimap
    const mm = race.track.minimap;
    const mw = mm.canvas.width, mh = mm.canvas.height;
    const mx = VIEW_W - mw - 4, my = 4;
    this.box(mx - 2, my - 2, mw + 4, mh + 4);
    ctx.drawImage(mm.canvas, mx * s, my * s, mw * s, mh * s);
    for (const w of race.wrecks) this.box(mx + 2 + w.x * mm.scale - 0.5, my + 2 + w.y * mm.scale - 0.5, 1, 1, '#544f5f');
    for (const c of race.allCars) {
      if (c.dead) continue;
      const col = c === p ? '#f8d381' : c.driver === 'npc' ? '#aca9b5' : '#e78053';
      const size = c === p ? 3 : 2;
      this.box(mx + 2 + c.x * mm.scale - size / 2, my + 2 + c.y * mm.scale - size / 2, size, size, col);
    }

    // centre messages
    let msgY = 60;
    if (race.state === 'countdown') {
      const n = Math.ceil(race.countdown);
      this.text(n > 0 ? String(n) : 'GO!', VIEW_W / 2, 90, { size: 36, align: 'center', colour: '#f8d381' });
    } else if (t < 1) {
      this.text('GO!', VIEW_W / 2, 90, { size: 36, align: 'center', colour: '#f8d381' });
    }
    if (p.dead) {
      this.text('WRECKED', VIEW_W / 2, 100, { size: 22, align: 'center', colour: '#e78053' });
      this.text(`respawning in ${Math.max(0, p.respawnTimer).toFixed(1)}`, VIEW_W / 2, 126, { size: 8, align: 'center' });
    } else if (race.state === 'racing') {
      if (p.missedGate) { this.text('MISSED THE ROUTE!', VIEW_W / 2, msgY, { size: 12, align: 'center', colour: '#e78053' }); msgY += 16; this.text('go back, or R to reset', VIEW_W / 2, msgY, { size: 7, align: 'center' }); msgY += 12; }
      else if (p.offTrack) { this.text('BACK TO THE TRACK!', VIEW_W / 2, msgY, { size: 12, align: 'center', colour: '#e78053' }); msgY += 16; this.text('(R to reset)', VIEW_W / 2, msgY, { size: 7, align: 'center' }); msgY += 12; }
      else if (p.jammed > RACE.jamHintAfter) { this.text('STUCK?', VIEW_W / 2, msgY, { size: 12, align: 'center', colour: '#e78053' }); msgY += 16; this.text(`R to reset (auto in ${Math.max(0, RACE.jamResetAfter - p.jammed).toFixed(0)})`, VIEW_W / 2, msgY, { size: 7, align: 'center' }); msgY += 12; }
      else if (p.wrongWayTimer > 0.8) { this.text('WRONG WAY', VIEW_W / 2, msgY, { size: 14, align: 'center', colour: '#e78053' }); msgY += 18; }
    }
    if (!p.dead && race.arsenal.missiles.some(m => m.target === p) && Math.floor(race.clock * 6) % 2) {
      this.text('! INCOMING !', VIEW_W / 2, msgY, { size: 12, align: 'center', colour: '#ff3b30' }); msgY += 16;
    }
    for (const e of race.events) {
      this.text(e.text, VIEW_W / 2, msgY, { size: 12, align: 'center', colour: '#f8d381' });
      msgY += 16;
    }
  }

  drawResults(race) {
    this.box(VIEW_W / 2 - 120, 40, 240, 190, 'rgba(11,10,16,0.85)');
    this.text('RESULTS', VIEW_W / 2, 48, { size: 16, align: 'center', colour: '#f8d381' });
    this.text('POS  DRIVER              TIME     WRECKS', VIEW_W / 2 - 112, 72, { size: 7, colour: '#aca9b5' });
    race.standings().forEach((c, i) => {
      const colour = c === race.player ? '#f8d381' : '#e6dec9';
      const time = c.finished ? formatTime(c.finishTime) : '--:--.--';
      const row = `${String(i + 1).padStart(2)}.  ${c.name.padEnd(18).slice(0, 18)}  ${time}  ${String(c.kills).padStart(4)}`;
      this.text(row, VIEW_W / 2 - 112, 86 + i * 14, { size: 7, colour });
    });
    if (race.bestInfo) {
      const b = race.bestInfo;
      this.text(b.isNew ? `NEW BEST TIME: ${formatTime(b.best)}!` : `best on this track: ${formatTime(b.best)}`,
        VIEW_W / 2, 194, { size: 8, align: 'center', colour: b.isNew ? '#f8d381' : '#aca9b5' });
    }
    this.text('ENTER: race again    ESC: change car / track', VIEW_W / 2, 210, { size: 7, align: 'center', colour: '#aca9b5' });
  }
}

export function formatTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}
