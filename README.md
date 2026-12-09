# Motor Mortis 🪦🏁

A top-down vehicular combat racer by **Bad Ideas Works**.
Race, ram, shoot. Every car you destroy stays on the track as wreckage, so by the last lap it's a junkyard maze.

*Where bad ideas receive suspiciously serious engineering.*

## Tracks

| Track | Laps | Notes |
|---|---|---|
| Cemetery Circuit | 3 | The original. Open grave, mausoleum archway |
| Scrapyard Gauntlet | 3 | Flat figure-8 crossing, oil, crusher |
| Crematorium Ring | 3 | Fast oval, boost pads, fire pits |
| Sunday Procession | 3 | A slow funeral convoy drives the route. Roundabout west arc doesn't count (gate) |
| The Long Goodbye | 1 | 4096×2532 mega track, six named sections, two alternative routes (branches) |
| Double Cross | 1 | 4096×2532, two flat crossings passed twice each per lap |

## Play

It's a plain browser game: no build step, no dependencies. Serve the folder over HTTP
(browsers block ES modules from `file://`) and open it:

```bash
python3 -m http.server 8000
```

Then go to http://localhost:8000.

| Action | Keys | Gamepad |
|---|---|---|
| Drive | Arrows / WASD | Left stick, RT / LT |
| Drift (handbrake) | Space | A |
| Shoot | J / Z / Left Ctrl | X / RB |
| Reset onto the track | R | |
| Pause | P / Esc | |
| Sound on/off | M | |
| Debug overlay (mask + racing line) | F3 or ` | |

## Code map

Studio motto #001: *code shall remain understandable to whichever AI inherits this mess.*

```
index.html            page + canvas
src/main.js           boot, title/car select, fixed 120 Hz game loop
src/config.js         ALL tuning numbers (surfaces, physics, weapons, race rules, team colours)
src/cars.js           car roster and stats
src/track.js          mask -> surface grid; racing line maths (progress, projection)
src/car.js            car physics, wall collisions, damage
src/bodies.js         wrecks, props, circle collisions between everything
src/ai.js             AI drivers
src/race.js           the race: laps, positions, bullets, deaths, wrecks, respawns
src/fx.js             particles, explosions, skid marks
src/render.js         camera, drawing, HUD
src/input.js          keyboard + gamepad
src/audio.js          all sound, synthesised live with Web Audio (no sound files)
tools/build_track_data.py   generates data/tracks/<id>.json (racing line + props) from Sparky's masks
```

How a few things work:
- **Surfaces** come straight from the track mask colours (docs/TRACK_SPEC.md), one byte per pixel.
- **Lap progress** follows a racing line generated from the mask. Each car only searches a
  short window of the line ahead of it, so cutting across the infield doesn't count until
  you're back on the track.
- **Gates** (Sunday's roundabout) must be physically crossed before progress can pass them.
- **Branches** (The Long Goodbye) map progress along an alternative route proportionally onto
  the main-line stretch it replaces.
- **Wrecks** are permanent static obstacles. Explosions push and damage nearby cars.
- **Team colours** are applied at load time by swapping Sparky's three magenta livery keys.

Regenerate track data after changing a mask (needs numpy, scipy, scikit-image, pillow):

```bash
python3 tools/build_track_data.py --preview
```

## Docs

- [Car sprite spec](docs/ART_SPEC.md): what to draw and how to export it (for Sparky 🎨)
- [Track spec](docs/TRACK_SPEC.md): how tracks are painted, masked and delivered
- [Art notes](docs/art_notes/): Sparky's delivery notes (cars wave 2, tracks)

## Layout

```
assets/palette.png         shared 32-colour palette
assets/sprites/cars/       car sprite sheets (car_<id>.png, 4 frames of 32x32)
assets/sprites/fx/         explosion, smoke, sparks
assets/sprites/props/      cones, tyre stacks, toolboxes
assets/tracks/             track ground / over / mask layers (4 tracks)
docs/                      specs and design notes
```
