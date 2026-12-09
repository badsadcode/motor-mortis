// Motor Mortis — tuning knobs and shared constants.
// If something feels wrong in game, it is probably a number in this file.

export const VIEW_W = 480;          // internal render resolution (docs/TRACK_SPEC.md)
export const VIEW_H = 270;
export const PHYSICS_HZ = 120;      // fixed physics steps per second
export const LAPS = 3;
export const GRID_SIZE = 6;         // cars in a race, player included

// Surface ids as stored in Track.surface (one byte per mask pixel).
export const S = { WALL: 0, ROAD: 1, GRASS: 2, SAND: 3, OIL: 4, DEADLY: 5, REPAIR: 6, BOOST: 7 };

// Mask colour -> surface id. Exact colours from docs/TRACK_SPEC.md section 3.
export const MASK_COLOURS = {
  '0,0,0': S.WALL, '128,128,128': S.ROAD, '0,255,0': S.GRASS, '255,255,0': S.SAND,
  '0,0,255': S.OIL, '255,0,0': S.DEADLY, '255,0,255': S.REPAIR, '255,128,0': S.BOOST,
};

// How each surface changes handling. speed = top speed multiplier, grip = sideways grip multiplier.
export const SURFACES = {
  [S.ROAD]:   { name: 'road',   speed: 1.00, grip: 1.00 },
  [S.GRASS]:  { name: 'grass',  speed: 0.50, grip: 0.55, dust: '#657957' },
  [S.SAND]:   { name: 'sand',   speed: 0.38, grip: 0.70, dust: '#e5cc9f' },
  [S.OIL]:    { name: 'oil',    speed: 1.00, grip: 0.06 },
  [S.REPAIR]: { name: 'repair', speed: 0.60, grip: 0.90, repairPerSec: 30 },
  [S.BOOST]:  { name: 'boost',  speed: 1.00, grip: 1.00, boost: 1.6 },
  [S.DEADLY]: { name: 'deadly', speed: 1.00, grip: 1.00, deadly: true },
  [S.WALL]:   { name: 'wall',   speed: 1.00, grip: 1.00 },
};

export const PHYS = {
  rollingResistance: 45,     // px/s² slowdown with no throttle
  brakeDecel: 320,           // px/s²
  reverseFactor: 0.45,       // reverse top speed vs forward
  handbrakeGrip: 0.22,       // sideways grip multiplier while handbraking
  handbrakeTurn: 1.45,       // extra steering while handbraking
  wallRestitution: 0.25,     // bounciness off walls
  wallScrub: 0.90,           // speed kept along the wall after a hit
  wallDamageThreshold: 45,   // impact px/s before damage starts
  wallDamagePerSpeed: 0.20,
  carRestitution: 0.35,
  carDamageThreshold: 45,
  carDamagePerSpeed: 0.26,
  rammerDamageShare: 0.35,   // the car hitting nose-first takes this share
  maxMovePerSubstep: 1.5,    // px; keeps cars from tunnelling through 2px gravestones
};

export const WEAPON = {
  cooldown: 0.10,     // s between shots
  bulletSpeed: 400,   // px/s, added to the car's own forward speed
  bulletLife: 0.55,   // s
  damage: 3,
  spread: 0.05,       // rad
  heatPerShot: 0.09,
  coolPerSec: 0.45,
  overheatLock: 0.35, // must cool below this after overheating
};

// Pickups and special weapons (logic in weapons.js). Damage values are at the blast centre.
export const PICKUP = {
  rowSpacing: 560,     // px of racing line between crate rows
  maxRows: 24,
  respawn: 6,          // s until a smashed crate comes back
  radius: 11,          // px: drive this close to smash it
  roulette: 0.9,       // s the item slot spins before it lands
};

export const ARMS = {
  rockets: { name: 'ROCKETS',      ammo: 3, speed: 480, life: 1.1, radius: 30, damage: 34, push: 170 },
  homing:  { name: 'WREATH SEEKER', ammo: 1, speed: 330, life: 4.0, turn: 3.4, radius: 34, damage: 50, push: 210 },
  mines:   { name: 'MINES',        ammo: 3, arm: 0.6, trigger: 10, life: 45, radius: 30, damage: 40, push: 230, max: 24 },
  oil:     { name: 'OIL',          ammo: 2, radius: 15, life: 25, spin: 0.9, max: 12 },
  nitro:   { name: 'NITRO',        ammo: 1, time: 2.5, speed: 1.5, accel: 2.0 },
  shield:  { name: 'SHIELD',       ammo: 1, time: 5 },
  repair:  { name: 'WRENCH',       ammo: 1, heal: 45 },
};

export const RACE = {
  countdown: 3,
  respawnDelay: 2.2,
  spawnProtection: 1.6,
  explosionRadius: 34,
  explosionDamage: 18,
  explosionPush: 140,
  killCreditWindow: 4,       // s: the last car to hit you gets the wreck credit
  jamHintAfter: 1.5,         // s of pedal-down without moving before "STUCK? R to reset"
  jamResetAfter: 5,          // s before the car is put back on the road automatically
  offTrackMargin: 40,        // px beyond road half-width before progress freezes
  progressLookAhead: 30,     // racing line points searched ahead each step (~240px)
  maxWrecks: 40,
  manualResetCooldown: 3,
};

// Team colour ramps (light, mid, dark), all from assets/palette.png.
// They replace Sparky's livery keys #FF00FF / #C000C0 / #800080.
export const LIVERY_KEYS = [[255, 0, 255], [192, 0, 192], [128, 0, 128]];
export const TEAMS = [
  { name: 'Gold',   ramp: ['#f8d381', '#d69a4c', '#9d6537'] }, // player
  { name: 'Rust',   ramp: ['#e78053', '#b8593e', '#793c30'] },
  { name: 'Ice',    ramp: ['#8aace0', '#4166a0', '#213741'] },
  { name: 'Moss',   ramp: ['#a1a780', '#657957', '#41493b'] },
  { name: 'Grape',  ramp: ['#a58bba', '#786074', '#4f3a66'] },
  { name: 'Teal',   ramp: ['#a8cbcc', '#507c8a', '#325765'] },
  { name: 'Bone',   ramp: ['#e6dec9', '#aca9b5', '#7e7989'] },
  { name: 'Mourning', ramp: ['#544f5f', '#302c37', '#181720'] }, // Sunday's funeral procession
];
export const MOURNING_TEAM = TEAMS.length - 1;
