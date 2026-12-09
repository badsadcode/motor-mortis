// Car roster and stats. Sprite art: assets/sprites/cars/car_<id>.png (docs/ART_SPEC.md).
//
// body:     collision box [width, length] in px. Mostly Sparky's art bounds,
//           trimmed where art sticks out (Tow & Behold's crane).
// maxSpeed: px/s on road.  accel: px/s².  grip: sideways grip (higher = less drift).
// turn:     rad/s at full steering.  mass: for ramming.  health: hit points.

const CLASS = {
  // v0.2: about 25% faster than the first prototype ("a bit slow but fun": Tom)
  compact:  { maxSpeed: 202, accel: 245, grip: 9.5, turn: 3.75, mass: 0.8, health: 70 },
  standard: { maxSpeed: 195, accel: 222, grip: 9.0, turn: 3.35, mass: 1.0, health: 100 },
  heavy:    { maxSpeed: 186, accel: 195, grip: 8.0, turn: 2.95, mass: 1.5, health: 150 },
};

function car(id, name, cls, body, tweaks = {}) {
  return { id, name, cls, body, sprite: `assets/sprites/cars/car_${id}.png`, ...CLASS[cls], ...tweaks };
}

export const CARS = [
  car('hearse',           'The Hearse',        'heavy',    [16, 28], { maxSpeed: 190, health: 140 }),
  car('coffin_dodger',    'Coffin Dodger',     'compact',  [12, 20]),
  car('grim_rider',       'Grim Rider',        'standard', [14, 24], { accel: 235 }),
  car('tombstone',        'Tombstone',         'heavy',    [16, 28], { maxSpeed: 176, mass: 1.9, health: 190 }),
  car('pallbearer',       'Pallbearer',        'standard', [14, 24], { mass: 1.15, health: 115 }),
  car('last_rites',       'Last Rites',        'compact',  [12, 20], { maxSpeed: 208, health: 60 }),
  car('ambulance_chaser', 'Ambulance Chaser',  'heavy',    [16, 28], { turn: 2.8 }),
  car('ice_cream_terror', 'Mr. Frosty',        'heavy',    [16, 28], { grip: 7.0, health: 160 }),
  car('hot_rod',          'Grave Rod',         'standard', [14, 26], { maxSpeed: 200, accel: 240, grip: 8.0 }),
  car('campfire_camper',  'Campfire Camper',   'standard', [14, 26], { maxSpeed: 188, health: 120 }),
  car('bone_buggy',       'Bone Buggy',        'compact',  [14, 22], { grip: 8.0, turn: 3.95, health: 80 }),
  car('tow_truck',        'Tow & Behold',      'heavy',    [14, 28], { mass: 1.7, health: 160 }),
  car('phantom',          'Phantom',           'heavy',    [16, 27], { maxSpeed: 192, accel: 205, health: 130 }),
  car('surf_wagon',       'Undertow Wagon',    'heavy',    [16, 28], { grip: 8.5 }),
];

export const CAR_BY_ID = Object.fromEntries(CARS.map(c => [c.id, c]));
