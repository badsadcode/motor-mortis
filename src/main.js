// Motor Mortis: boot, the title / car-select screen, and the fixed-timestep game loop.

import { VIEW_W, VIEW_H, PHYSICS_HZ, TEAMS, GRID_SIZE } from './config.js';
import { CARS, CAR_BY_ID } from './cars.js';
import { loadImage, loadJSON, recolour, silhouette } from './assets.js';
import { Track } from './track.js';
import { Car } from './car.js';
import { Race } from './race.js';
import { Renderer } from './render.js';
import { readDriving, wasPressed, clearPressed } from './input.js';
import { Sound } from './audio.js';

const TRACK_ID = 'cemetery_circuit';
const PLAYER_GRID_SLOT = 3;   // second row, so there's someone to ram straight away
const DT = 1 / PHYSICS_HZ;

const game = {
  state: 'loading',           // loading | title | race | paused
  selected: 0,
  race: null,
  track: null,
  sprites: null,
  renderer: null,
  resultsDelay: 0,
  sound: new Sound(),
};

// Browsers only start audio after a user gesture.
for (const ev of ['keydown', 'pointerdown']) addEventListener(ev, () => game.sound.unlock());
window.MM = game;            // handy in the browser console (and for automated playtests)
game.makeRace = id => makeRace(id);

async function boot() {
  const canvas = document.getElementById('game');
  game.renderer = new Renderer(canvas);
  const loading = document.getElementById('loading');
  try {
    const data = await loadJSON(`data/tracks/${TRACK_ID}.json`);
    const [ground, over, mask] = await Promise.all([data.images.ground, data.images.over, data.images.mask].map(loadImage));
    game.track = new Track(data, { ground, over, mask });

    const carImgs = await Promise.all(CARS.map(c => loadImage(c.sprite)));
    const [explosion, smoke, sparks, cone, tyres] = await Promise.all([
      'assets/sprites/fx/fx_explosion.png', 'assets/sprites/fx/fx_smoke.png', 'assets/sprites/fx/fx_sparks.png',
      'assets/sprites/props/traffic_cone.png', 'assets/sprites/props/tire_stack.png',
    ].map(loadImage));
    game.sprites = {
      cars: Object.fromEntries(CARS.map((c, i) => [c.id, carImgs[i]])),
      fx: { explosion, smoke, sparks },
      props: { traffic_cone: cone, tire_stack: tyres },
    };
    game.skinCache = new Map();
    loading.remove();
    game.state = 'title';
    game.titleRace = makeRace(CARS[0].id);  // the title screen shows the grid behind the menu
  } catch (err) {
    loading.textContent = `Failed to load: ${err.message}. (Serve the folder over http, see README.)`;
    throw err;
  }
  let last = performance.now(), acc = 0;
  requestAnimationFrame(function frame(now) {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= DT) { tick(DT); acc -= DT; }
    draw(DT);
    requestAnimationFrame(frame);
  });
}

function skin(carId, team) {
  const key = `${carId}:${team}`;
  if (!game.skinCache.has(key)) {
    const strip = recolour(game.sprites.cars[carId], TEAMS[team].ramp);
    game.skinCache.set(key, { strip, shadow: silhouette(strip) });
  }
  return game.skinCache.get(key);
}

function makeRace(playerCarId) {
  const rivals = CARS.filter(c => c.id !== playerCarId).sort(() => Math.random() - 0.5).slice(0, GRID_SIZE - 1);
  const entries = rivals.map((def, i) => ({
    car: new Car(def, skin(def.id, i + 1), { driver: 'ai', team: i + 1 }),
    ai: { skill: 0.93 + Math.random() * 0.07, aggression: 0.35 + Math.random() * 0.45 },
  }));
  const def = CAR_BY_ID[playerCarId];
  entries.splice(PLAYER_GRID_SLOT, 0, { car: new Car(def, skin(def.id, 0), { driver: 'player', team: 0, name: 'You' }) });
  return new Race(game.track, entries, game.sprites);
}

function startRace() {
  game.race = makeRace(CARS[game.selected].id);
  game.renderer.follow(game.race.player, game.track, 0, true);
  game.resultsDelay = 0;
  game.state = 'race';
  clearPressed();
}

function tick(dt) {
  const r = game.renderer;
  if (game.state === 'loading' || game.state === 'sim') return;
  if (wasPressed('F3', 'Backquote')) r.debug = !r.debug;
  if (wasPressed('KeyM')) game.sound.toggleMute();

  if (game.state === 'title') {
    if (wasPressed('ArrowLeft', 'KeyA')) { game.selected = (game.selected + CARS.length - 1) % CARS.length; game.sound.play('menu'); }
    if (wasPressed('ArrowRight', 'KeyD')) { game.selected = (game.selected + 1) % CARS.length; game.sound.play('menu'); }
    if (wasPressed('Enter', 'Space')) { game.sound.play('start'); startRace(); }
    game.titleRace.fx.update(dt);
    return;
  }
  if (game.state === 'paused') {
    if (wasPressed('KeyP', 'Escape')) game.state = 'race';
    if (wasPressed('KeyQ')) game.state = 'title';
    return;
  }

  const race = game.race;
  if (wasPressed('KeyP')) { game.state = 'paused'; return; }
  if (race.state === 'finished') {
    game.resultsDelay += dt;
    if (game.resultsDelay > 1.5) {
      if (wasPressed('Enter')) { startRace(); return; }
      if (wasPressed('Escape')) { game.state = 'title'; return; }
    }
  } else if (wasPressed('Escape')) { game.state = 'paused'; return; }

  const p = race.player;
  p.input = p.finished ? { throttle: 0, brake: 0.3, steer: 0, handbrake: false, fire: false } : readDriving();
  if (wasPressed('KeyR') && race.state === 'racing') race.resetToTrack(p);
  race.step(dt);
  r.follow(p, game.track, dt);
}

function draw(dt) {
  const r = game.renderer;
  if (game.state === 'loading' || game.state === 'sim') return;

  // sound: continuous voices follow the player while racing; one-shots come from the race queue
  const racing = game.state === 'race' ? game.race : null;
  game.sound.update(dt, racing, null);
  if (racing) game.sound.playEvents(racing.sounds, { x: r.camX + VIEW_W / 2, y: r.camY + VIEW_H / 2 });

  if (game.state === 'title') return drawTitle();

  r.drawWorld(game.race);
  r.drawHUD(game.race);
  if (game.state === 'paused') {
    r.box(0, 0, VIEW_W, VIEW_H, 'rgba(11,10,16,0.6)');
    r.text('PAUSED', VIEW_W / 2, 100, { size: 20, align: 'center', colour: '#f8d381' });
    r.text('P: resume    Q: quit to title', VIEW_W / 2, 130, { size: 8, align: 'center' });
    r.text(`M: sound ${game.sound.muted ? 'OFF' : 'ON'}`, VIEW_W / 2, 146, { size: 8, align: 'center', colour: '#aca9b5' });
  }
  if (game.race.state === 'finished' && game.resultsDelay > 1.5) r.drawResults(game.race);
}

function drawTitle() {
  const r = game.renderer, race = game.titleRace;
  r.follow(race.cars[0], game.track, 0, true);
  r.drawWorld(race);
  r.box(0, 0, VIEW_W, VIEW_H, 'rgba(11,10,16,0.7)');

  r.text('MOTOR MORTIS', VIEW_W / 2, 14, { size: 30, align: 'center', colour: '#f8d381' });
  r.text(`${game.track.name}  ·  ${game.race?.laps ?? 3} laps  ·  ${GRID_SIZE} cars`, VIEW_W / 2, 50, { size: 8, align: 'center', colour: '#aca9b5' });

  // car select: big sprite + stats
  const def = CARS[game.selected];
  const ctx = r.ctx, s = r.scale, big = 3 * 32, half = big / 2;
  ctx.imageSmoothingEnabled = false;
  const sk = skin(def.id, 0);
  const cx = VIEW_W / 2 - 80, cy = 118;
  ctx.globalAlpha = 0.4;
  ctx.drawImage(sk.shadow, 0, 0, 32, 32, (cx - half + 4) * s, (cy - half + 4) * s, big * s, big * s);
  ctx.globalAlpha = 1;
  ctx.drawImage(sk.strip, 0, 0, 32, 32, (cx - half) * s, (cy - half) * s, big * s, big * s);
  r.text('<', cx - 56, cy - 8, { size: 16, colour: '#aca9b5' });
  r.text('>', cx + 46, cy - 8, { size: 16, colour: '#aca9b5' });

  const sx = VIEW_W / 2 - 10;
  r.text(def.name, sx, 72, { size: 13, colour: '#f8d381' });
  r.text(`${def.cls}  ·  car ${game.selected + 1}/${CARS.length}`, sx, 89, { size: 7, colour: '#aca9b5' });
  const max = Object.fromEntries(['maxSpeed', 'accel', 'grip', 'turn', 'health'].map(k => [k, Math.max(...CARS.map(c => c[k]))]));
  [['SPEED', 'maxSpeed'], ['ACCEL', 'accel'], ['GRIP', 'grip'], ['TURN', 'turn'], ['ARMOUR', 'health']].forEach(([label, key], i) => {
    const y = 104 + i * 12;
    r.text(label, sx, y, { size: 7 });
    r.box(sx + 42, y + 1, 90, 5, '#302c37');
    r.box(sx + 42, y + 1, 90 * Math.min(1, def[key] / max[key]), 5, '#d69a4c');
  });

  const help = [
    '←/→ choose car    ENTER start    (click here first if keys do nothing)',
    '',
    'DRIVE  arrows / WASD     DRIFT  space',
    `SHOOT  J / Z / ctrl   RESET  R   PAUSE  P   SOUND  M (${game.sound.muted ? 'off' : 'on'})`,
    'Wrecks stay on the track. Use that.',
  ];
  help.forEach((line, i) => r.text(line, VIEW_W / 2, 182 + i * 12, { size: 7, align: 'center', colour: i === 4 ? '#e78053' : '#e6dec9' }));
}

boot();
