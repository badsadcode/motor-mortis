// Visual effects: particles, explosions and the permanent skid-mark layer.
// Nothing in here affects gameplay.

import { makeCanvas } from './assets.js';

const MAX_PARTICLES = 700;

export class FX {
  constructor(track, sprites) {
    this.sprites = sprites;               // { explosion, smoke, sparks } images
    this.particles = [];
    this.skids = makeCanvas(track.w, track.h);
    this.skidCtx = this.skids.getContext('2d');
    this.skidCtx.fillStyle = 'rgba(16,14,22,0.16)';
  }

  add(p) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    p.age = 0;
    this.particles.push(p);
  }

  skid(x, y) { this.skidCtx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2); }

  dust(x, y, colour) {
    this.add({ kind: 'pixel', x: x + rnd(4), y: y + rnd(4), vx: rnd(14), vy: rnd(14), life: 0.5, colour, size: 2 });
  }

  smoke(x, y) {
    this.add({ kind: 'smoke', x, y, vx: rnd(8) + 4, vy: rnd(8) - 6, life: 0.9 + Math.random() * 0.4 });
  }

  muzzle(x, y) { this.add({ kind: 'pixel', x, y, vx: 0, vy: 0, life: 0.05, colour: '#f8d381', size: 3 }); }

  burst(x, y, type, n = 4) {
    for (let i = 0; i < n; i++) {
      if (type === 'spark') this.add({ kind: 'spark', x, y, vx: rnd(90), vy: rnd(90), life: 0.18 + Math.random() * 0.12 });
      else if (type === 'boost') this.add({ kind: 'pixel', x: x + rnd(6), y: y + rnd(6), vx: rnd(30), vy: rnd(30), life: 0.35, colour: '#e78053', size: 2 });
      else if (type === 'debris') this.add({ kind: 'pixel', x, y, vx: rnd(150), vy: rnd(150), life: 0.6 + Math.random() * 0.5, colour: pick(['#302c37', '#544f5f', '#7e7989', '#b8593e']), size: 2, drag: 3 });
    }
  }

  explosion(x, y) {
    this.add({ kind: 'explosion', x, y, vx: 0, vy: 0, life: 0.55 });
    this.burst(x, y, 'debris', 14);
    this.burst(x, y, 'spark', 8);
    for (let i = 0; i < 4; i++) this.smoke(x + rnd(10), y + rnd(10));
  }

  update(dt) {
    for (const p of this.particles) {
      p.age += dt;
      if (p.drag) { const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; }
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    this.particles = this.particles.filter(p => p.age < p.life);
  }

  draw(ctx, camX, camY) {
    for (const p of this.particles) {
      const x = Math.round(p.x - camX), y = Math.round(p.y - camY);
      const t = p.age / p.life;
      if (p.kind === 'pixel') {
        ctx.fillStyle = p.colour;
        ctx.fillRect(x, y, p.size, p.size);
      } else if (p.kind === 'smoke') {
        drawFrame(ctx, this.sprites.smoke, 16, Math.min(3, (t * 4) | 0), x, y);
      } else if (p.kind === 'spark') {
        drawFrame(ctx, this.sprites.sparks, 8, Math.min(2, (t * 3) | 0), x, y);
      } else if (p.kind === 'explosion') {
        drawFrame(ctx, this.sprites.explosion, 32, Math.min(5, (t * 6) | 0), x, y);
      }
    }
  }
}

function drawFrame(ctx, img, size, frame, x, y) {
  ctx.drawImage(img, frame * size, 0, size, size, x - size / 2, y - size / 2, size, size);
}
function rnd(n) { return (Math.random() - 0.5) * n; }
function pick(a) { return a[(Math.random() * a.length) | 0]; }
