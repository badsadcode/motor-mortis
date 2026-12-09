// A track: Sparky's three image layers plus the racing line from data/tracks/<id>.json.
//
// The mask image becomes a byte grid of surface ids (config.S), so "what am I driving on?"
// is one array lookup. The racing line is a closed loop of points; distance along it
// ("s", in px) is how we measure lap progress, steer the AI and pick respawn spots.

import { S, MASK_COLOURS } from './config.js';
import { imageData, makeCanvas } from './assets.js';

export class Track {
  constructor(data, images) {
    this.data = data;
    this.name = data.name;
    this.laps = data.laps;
    this.ground = images.ground;
    this.over = images.over;
    this.w = data.size[0];
    this.h = data.size[1];

    // --- surface grid from the mask ---
    const px = imageData(images.mask).data;
    this.surface = new Uint8Array(this.w * this.h);
    let unknown = 0;
    for (let i = 0, j = 0; j < this.surface.length; i += 4, j++) {
      const id = MASK_COLOURS[`${px[i]},${px[i + 1]},${px[i + 2]}`];
      if (id === undefined) { unknown++; this.surface[j] = S.WALL; } else this.surface[j] = id;
    }
    if (unknown) console.warn(`${data.id}: ${unknown} mask pixels have non-spec colours (treated as wall)`);
    this.maskImage = images.mask;

    // --- racing line ---
    this.pts = data.racingLine.map(([x, y]) => ({ x, y }));
    this.halfWidth = data.roadHalfWidth;
    const n = this.pts.length;
    this.cum = new Float64Array(n + 1);   // cum[i] = distance from point 0 to point i
    for (let i = 0; i < n; i++) {
      const a = this.pts[i], b = this.pts[(i + 1) % n];
      this.cum[i + 1] = this.cum[i] + Math.hypot(b.x - a.x, b.y - a.y);
    }
    this.length = this.cum[n];

    // Designed alternative routes (The Long Goodbye). Each maps onto main-line s between sStart and sEnd.
    this.branches = (data.branches || []).map(b => {
      const pts = b.points.map(([x, y]) => ({ x, y }));
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
      return { name: b.name, pts, cum, length: cum[cum.length - 1], sStart: b.sStart, sEnd: b.sEnd, halfWidth: b.halfWidth };
    });
    // Lines a car must cross before its progress may pass them (anti-shortcut). Sorted by s.
    this.gates = [...(data.gates || [])].sort((a, b) => a.s - b.s);
    this.sections = [...(data.sections || [])].sort((a, b) => a.s - b.s);

    this.minimap = this._buildMinimap();
  }

  surfaceAt(x, y) {
    const ix = x | 0, iy = y | 0;
    if (x < 0 || y < 0 || ix >= this.w || iy >= this.h) return S.WALL;
    return this.surface[iy * this.w + ix];
  }

  isWall(x, y) { return this.surfaceAt(x, y) === S.WALL; }

  /** Rough outward normal of the wall near (x, y): points from wall towards open ground. */
  wallNormal(x, y) {
    let nx = 0, ny = 0;
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (!this.isWall(x + dx, y + dy)) { nx += dx; ny += dy; }
      }
    }
    const len = Math.hypot(nx, ny);
    return len > 0 ? { x: nx / len, y: ny / len } : null;
  }

  wrapS(s) { return ((s % this.length) + this.length) % this.length; }

  /** Position and direction on the racing line at distance s. */
  pointAt(s) {
    s = this.wrapS(s);
    // binary search the segment
    let lo = 0, hi = this.pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cum[mid] <= s) lo = mid; else hi = mid - 1;
    }
    const a = this.pts[lo], b = this.pts[(lo + 1) % this.pts.length];
    const segLen = this.cum[lo + 1] - this.cum[lo];
    const t = segLen > 0 ? (s - this.cum[lo]) / segLen : 0;
    const dx = (b.x - a.x) / (segLen || 1), dy = (b.y - a.y) / (segLen || 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dx, dy, idx: lo };
  }

  /**
   * Closest point on the racing line to (x, y), searching only the segments from
   * idx-back to idx+ahead. Searching a window (not the whole loop) is what stops
   * shortcuts: drive across the infield and the far side of the track is simply
   * not in your window, so your progress doesn't jump forward.
   */
  project(x, y, idx, back = 4, ahead = 30) {
    const n = this.pts.length;
    let best = null;
    for (let k = -back; k <= ahead; k++) {
      const i = ((idx + k) % n + n) % n;
      const a = this.pts[i], b = this.pts[(i + 1) % n];
      const vx = b.x - a.x, vy = b.y - a.y;
      const len2 = vx * vx + vy * vy || 1;
      let t = ((x - a.x) * vx + (y - a.y) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      const px = a.x + vx * t, py = a.y + vy * t;
      const d = Math.hypot(x - px, y - py);
      if (!best || d < best.dist) {
        best = { idx: i, s: this.cum[i] + Math.sqrt(len2) * t, dist: d, x: px, y: py };
      }
    }
    return best;
  }

  /** Whole-loop projection, used only when placing cars. */
  projectGlobal(x, y) { return this.project(x, y, 0, 0, this.pts.length - 1); }

  halfWidthAt(idx) { return this.halfWidth[idx] ?? 24; }

  /**
   * If (x, y) is on a branch that starts near the car's current progress, return the
   * main-line s it corresponds to: progress along the branch maps proportionally onto
   * the main-line stretch it replaces.
   */
  projectBranch(x, y, lineS, margin) {
    for (const b of this.branches) {
      const span = this.wrapS(b.sEnd - b.sStart);
      const into = this.wrapS(lineS - b.sStart);
      if (into > span + 40 && into < this.length - 120) continue;    // car isn't near this branch
      let best = null;
      for (let i = 0; i < b.pts.length - 1; i++) {
        const a = b.pts[i], c = b.pts[i + 1];
        const vx = c.x - a.x, vy = c.y - a.y, len2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / len2));
        const d = Math.hypot(x - (a.x + vx * t), y - (a.y + vy * t));
        if (!best || d < best.d) best = { d, bs: b.cum[i] + Math.sqrt(len2) * t };
      }
      if (best && best.d <= b.halfWidth + margin) {
        return { s: this.wrapS(b.sStart + (best.bs / b.length) * span), dist: best.d, name: b.name };
      }
    }
    return null;
  }

  /** Absolute progress distance of the first gate strictly after `dist` (Infinity if no gates). */
  nextGateAfter(dist) {
    if (!this.gates.length) return Infinity;
    const L = this.length;
    const base = Math.floor(dist / L) * L;
    for (const g of this.gates) if (base + g.s > dist) return base + g.s;
    return base + L + this.gates[0].s;
  }

  gateAt(absDist) {
    const s = this.wrapS(absDist);
    return this.gates.reduce((best, g) => (Math.abs(g.s - s) < Math.abs(best.s - s) ? g : best), this.gates[0]);
  }

  sectionAt(s) {
    let cur = null;
    for (const sec of this.sections) if (sec.s <= s) cur = sec;
    return cur || this.sections[this.sections.length - 1] || null;
  }

  _buildMinimap() {
    const scale = Math.min(90 / this.w, 52 / this.h);   // fit the HUD whatever the track size
    const c = makeCanvas(Math.ceil(this.w * scale) + 4, Math.ceil(this.h * scale) + 4);
    const ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(230,222,201,0.85)';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    this.pts.forEach((p, i) => (i ? ctx.lineTo : ctx.moveTo).call(ctx, 2 + p.x * scale, 2 + p.y * scale));
    ctx.closePath();
    ctx.stroke();
    return { canvas: c, scale };
  }
}
