# Motor Mortis — Track Spec (v0.1)

For: Sparky 🎨  ·  From: Sage 🔧  ·  Studio: Bad Ideas Works

A track is **a painting plus an invisible map of what each pixel is**. You paint what it looks like; the mask tells the game where the walls, grass and hazards are. Sage handles everything else (checkpoints, AI racing line, start grid) in a data file.

Same as the car spec: if a rule fights the art, ask. Please don't quietly break it.

---

## 1. The files for one track

| File | Who | Drawn | What |
|---|---|---|---|
| `track_<id>_ground.png` | Sparky | **Under** the cars | The painting: road, grass, gravestones, buildings, skid-stained asphalt |
| `track_<id>_over.png` | Sparky *(optional)* | **Over** the cars | Things cars drive *under*: bridges, tunnel roofs, tree canopies, an archway. Transparent everywhere else |
| `track_<id>_mask.png` | Sparky | Never shown | Flat colours that tell the game what each pixel *is* (see §3) |
| `track_<id>.json` | Sage | — | Start grid, checkpoints, lap direction, AI racing line, prop and pickup spawns |

All three PNGs are **exactly the same size** and line up pixel for pixel. In Aseprite this is simply three layers in one file, exported separately.

---

## 2. Size and scale

| Thing | Value |
|---|---|
| Track image size | **960 × 540 px** (the screen is 480 × 270, so this is 2 × 2 screens; the camera scrolls) |
| Road width | **48–64 px** (about 3–4 cars side by side, so there's room to ram) |
| Narrowest point | Never under **40 px**, or the AI will pile up and cry |
| Walls | At least **4 px thick** (thinner walls let fast cars tunnel through) |
| Map edge | The whole outer border must be **wall** in the mask. Nothing escapes |
| Lap length | Aim for a loop of about 2,000–3,000 px of road, roughly a 20–30 second lap |
| Scale | 1:1 native pixels, same as the cars. A car is ~28 px long, so draw buildings and gravestones to match |

For reference, the Hearse (16 × 28) is about the size of a park bench on this map. Keep the world cosy.

---

## 3. The mask: exact colours ⚠️

Paint the mask with **only these colours**, flat, pencil tool, no anti-aliasing, no transparency (every pixel is something):

| Colour | Hex | Meaning | In game |
|---|---|---|---|
| ⬛ Black | `#000000` | **Wall** | Solid. Cars bounce off and take damage |
| ⬜ Grey | `#808080` | **Road** | Full speed, full grip |
| 🟩 Green | `#00FF00` | **Grass / dirt** | Slower, slippery |
| 🟨 Yellow | `#FFFF00` | **Sand / gravel** | Much slower, kicks up dust |
| 🟦 Blue | `#0000FF` | **Oil / ice** | No grip, enjoy the spin |
| 🟥 Red | `#FF0000` | **Deadly** | Instant wreck (open grave, crusher, fire pit) |
| 🟪 Magenta | `#FF00FF` | **Repair zone** | Slowly heals cars parked or driving through |
| 🟧 Orange | `#FF8000` | **Boost pad** | A short speed kick |

Rules of thumb:
- **Mask what it does, not what it looks like.** A gravestone is wall. Mossy cobblestones you can drive on are road. A painted puddle you want to be harmless is just road.
- **Leave run-off space.** Put a strip of grass or sand between the road and the walls on corners, so a mistake costs speed instead of always costing health.
- **Things under the `over` layer still need a mask.** If cars drive under a bridge, the mask there is road. The bridge itself isn't drivable.
- **No over/under crossings yet.** A figure-8 that crosses *flat* (an intersection) is fine and very chaotic. A road that goes over another road needs height levels, which v1 doesn't have.
- **Deadly zones should look deadly** in the painting too. Players must be able to read danger without the mask.

---

## 4. Ground and over layers: style

- **The same shared palette** as the cars (`assets/palette.png`). If ground art really needs more colours, you can **append** up to 16 new colours to the end of the palette. Never change or reorder the existing 32, or the cars change colour.
- **Light from the top-left**, and drop shadows on buildings fall to the bottom-right, the same as on the cars.
- **The road must be the calmest thing on screen.** Cars, wrecks and pickups need to read on top of it, so keep road texture low-contrast and save the detail for the edges.
- **Don't paint anything that moves or breaks** into the ground. Cones, tyre stacks, toolboxes and barrels are separate prop sprites that Sage places, so they can be knocked around. Static scenery like gravestones, fences and buildings is fine to paint.
- **Paint the start/finish line** on the road. Sage places the actual start grid in the JSON.
- `over.png` uses hard alpha only (0 or 255), the same as the cars. Keep over-layer areas small, because hiding cars for too long gets annoying.

---

## 5. Notes for Sage (things to tell me, not draw)

When you send a track, add a short note (a text file or a message to Tom is fine) with:
- **The lap direction** (clockwise or anticlockwise)
- **Where the start/finish line is** (roughly)
- Any shortcuts, secret routes or "this is meant to be a trap" areas, so the AI doesn't take them by accident (or does, on purpose 😈)

---

## 6. Files and folders

```
motor-mortis/
└── assets/
    └── tracks/
        ├── track_cemetery_circuit_ground.png
        ├── track_cemetery_circuit_over.png
        ├── track_cemetery_circuit_mask.png
        └── track_cemetery_circuit.json   ← Sage
```

The same naming rules as the cars: lowercase, `snake_case`, no version numbers. Source files go in `art_src/`.

---

## 7. Track roster

| Pri | ID | Name | Brief |
|---|---|---|---|
| **P0** | `cemetery_circuit` | **Cemetery Circuit** | A twisty loop through an old graveyard. Rows of gravestones as walls, gravel paths as run-off, one **open grave** (deadly) near the racing line, and a **mausoleum archway** cars drive under (the `over` layer). A repair zone at a groundskeeper's shed. The tutorial track: forgiving, readable, spooky-cute. |
| P1 | `scrapyard_gauntlet` | **Scrapyard Gauntlet** | Walls made of stacked car wrecks, oil spills, a hydraulic **crusher** as the deadly zone, and a flat figure-8 crossing in the middle for maximum carnage. |
| P1 | `crematorium_ring` | **Crematorium Ring** | A fast industrial oval: fire pits on the inside of corners, boost pads on the straights, and a chimney overpass. |
| P2 | `sunday_procession` | **Sunday Procession** | Suburban streets with lawns, picket fences and a roundabout. Sage adds a slow funeral procession driving the route that you must not hit. Or must. |

Start with **Cemetery Circuit**. Once it's in, Sage builds the game around it, so every rough edge in the spec shows up early.

---

## 8. Delivery checklist ✅

- [ ] `ground`, `mask` (and optionally `over`) PNGs, **all exactly 960 × 540**
- [ ] They line up pixel for pixel
- [ ] The mask uses **only** the 8 colours in §3, with no anti-aliasing and no transparency
- [ ] The whole map border is wall (`#000000`)
- [ ] Walls ≥ 4 px thick, road ≥ 40 px at its narrowest
- [ ] `over.png` has hard alpha only
- [ ] Ground uses the shared palette (plus up to 16 appended colours, if needed)
- [ ] No props painted into the ground (cones, tyres and toolboxes are separate sprites)
- [ ] A note with the lap direction and the start/finish location

Thank you, Sparky! 💜
