# Motor Mortis — Car Sprite Spec (v0.1)

For: Sparky 🎨  ·  From: Sage 🔧  ·  Studio: Bad Ideas Works

This explains what to draw and how to save the files so they work in the game without any fixing. If something here gets in the way of the art, ask. The rules can change, but please don't quietly break them.

---

## 1. How the game uses the sprites (the 30-second version)

- It's a top-down camera looking straight down.
- The game renders at a small **internal resolution of 480×270** and scales it up by whole numbers (×4 for 1080p). Nothing is smoothed, so every pixel you draw stays crisp.
- **The game rotates the cars itself.** You draw each car once, facing **UP**, and the code spins it to any angle. You don't need to draw rotation frames.
- When a car is destroyed, its **wreck stays on the track** as an obstacle for the rest of the race. The wreck frame matters as much as the clean one.

---

## 2. File format: the hard rules ⚠️

| Rule | Value |
|---|---|
| Format | **PNG, 32-bit RGBA** |
| Transparency | Alpha is **only 0 or 255**. No semi-transparent pixels, no soft edges |
| Anti-aliasing | **None.** Pencil tool only, smoothing off everywhere |
| Scale | **1:1 native pixels.** Do not export at 2×, 4× and so on; the game scales them |
| Facing | Car points **UP** (front of the car at the top of the frame) |
| Centring | Car centred in its frame; the centre of the frame is the car's centre of rotation |
| Shadows | **Do not draw a drop shadow.** The game adds one (a baked shadow would rotate with the car and look wrong) |
| Background | Fully transparent |
| Colour profile | sRGB or none. Avoid embedded wide-gamut profiles |

---

## 3. Sprite sheet layout

**One PNG per car**, a single horizontal strip of **4 frames**, with each frame **32×32 px**:

```
 ┌────────┬────────┬────────┬────────┐
 │   0    │   1    │   2    │   3    │   → image is 128 × 32 px
 │ CLEAN  │ DENTED │ WRECKED│ BURNT  │
 │        │        │ (alive)│ (dead) │
 └────────┴────────┴────────┴────────┘
```

| Frame | State | Shown when | Notes |
|---|---|---|---|
| 0 | **Clean** | 100–67% health | Fresh off the lot |
| 1 | **Dented** | 66–34% health | Scratches, a bent bumper, a cracked windscreen |
| 2 | **Wrecked** | 33–1% health | A missing panel, smashed lights, visibly falling apart but still driving |
| 3 | **Burnt** | Destroyed | A charred husk that stays on the track. Darker and flatter, maybe missing a wheel. **It must look clearly dead at a glance** so players read it as an obstacle, not a rival |

Damage should **only remove or darken things, never move them**. Keep the overall outline about the same across frames 0–2 so the collision box stays honest. Frame 3 may be a little smaller or more broken.

### Car sizes inside the 32×32 frame

The frame is always 32×32. The car itself is smaller, centred, with transparent padding around it:

| Class | Car body (W × L) | Feel |
|---|---|---|
| Compact | ~12 × 20 px | Small, quick, fragile |
| Standard | ~14 × 24 px | All-rounder |
| Heavy | ~16 × 28 px | Big, slow, a battering ram |

Exact sizes can be ±2 px if the design needs it. **Stay inside 30×30** (leave at least a 1 px empty border).

---

## 4. Livery colours (recolouring rivals) 🎨

We want 6+ rival cars on track without drawing 6× the art. Paint the parts of the car that show the **team colour** (main body panels) using **these exact colours and no others**:

| Use | Exact hex |
|---|---|
| Livery light | `#FF00FF` |
| Livery mid | `#C000C0` |
| Livery dark | `#800080` |

When the game loads, it swaps these three magenta shades for a team colour ramp (red team, blue team and so on). Everything else (glass, tyres, chrome, skulls, flames, rust) stays exactly as you drew it.

- It's fine if the magenta looks hideous in the file. That's expected 😄
- Don't use these three colours anywhere else, not even by accident.
- In frame 3 (Burnt), using little or no livery is fine, since the paint has burnt off.

---

## 5. Style guide

- **A shared palette:** pick one palette of about 32 colours for the whole game, and save it as `assets/palette.png` (one pixel per colour is fine). Every car uses only that palette plus the 3 livery colours.
- **Light from the top-left**, the same on every sprite.
- **A 1 px dark outline** around each car (not pure black, use the darkest palette colour) so cars read well on asphalt, dirt and sand.
- **Silhouette first.** At 1× zoom, each car should be identifiable *by shape alone*. Squint test it.
- **The front must be obvious** (headlights, bonnet shape) because players need to see which way a car is pointing in the chaos.
- The tone is darkly funny rather than grim. Skulls, flames and coffin handles are welcome; gore is not.

---

## 6. File naming and folders

```
motor-mortis/
└── assets/
    ├── palette.png
    └── sprites/
        └── cars/
            ├── car_hearse.png
            ├── car_coffin_dodger.png
            └── ...
```

- All lowercase, `snake_case`, prefix `car_`, using the IDs from the roster below.
- No version numbers in file names (`car_hearse_v3_final_FINAL.png` 🚫). Git keeps the history.
- Keep source files (Aseprite `.aseprite` and so on) in `art_src/` with the same name, if you'd like them versioned.

Sage writes the code-side manifest (`cars.json`: frame sizes, collision boxes, stats), so **you only deliver PNGs**.

---

## 7. Car roster

Priority **P0** = needed for the first playable prototype. **P1** = soon after. **P2** = when we're feeling fancy.

| Pri | ID | Name | Class | Description / silhouette |
|---|---|---|---|---|
| **P0** | `hearse` | **The Hearse** | Heavy | The player's starter car. Long, low, glossy, with a squared-off rear and chrome trim. Side windows hint at the cargo area. The studio mascot of bad decisions. |
| **P0** | `coffin_dodger` | **Coffin Dodger** | Compact | A tiny, round, old-person hatchback with a roof rack holding a folded wheelchair. Fast and fragile. Should look comically small next to the Hearse. |
| **P0** | `grim_rider` | **Grim Rider** | Standard | A muscle car with a big bonnet scoop and a skull painted on the bonnet, plus a wide rear. The "typical rival" car. |
| P1 | `tombstone` | **Tombstone** | Heavy | An armoured truck: blocky, with slab plates and slit windows. Almost no curves. A slow tank. |
| P1 | `pallbearer` | **Pallbearer** | Standard | A pickup truck with spiked bumpers and junk strapped in the bed. A scrappy brawler. |
| P1 | `last_rites` | **Last Rites** | Compact | A sleek, pointed, wedge-shaped sports car with a rear spoiler. The fastest car and made of paper. |
| P2 | `ambulance_chaser` | **Ambulance Chaser** | Heavy | A tall, boxy van with a light bar on the roof and a ladder on the side. (Please **no red cross**; it's a protected emblem. Use a generic stripe or a funny logo instead.) |
| P2 | `ice_cream_terror` | **Mr. Frosty** | Heavy | An ice-cream van with a giant cone on the roof and serving hatch on the side. Unsettling energy. |

### Wave 2: "The Misfits" (delivered)

| ID | Name | Class | Notes |
|---|---|---|---|
| `hot_rod` | **Grave Rod** | Standard | Exposed engine, fat rear wheels |
| `campfire_camper` | **Campfire Camper** | Standard | Uses only 2 of the 3 livery shades (that's fine) |
| `bone_buggy` | **Bone Buggy** | Compact | Open-wheel dune buggy |
| `tow_truck` | **Tow & Behold** | Heavy | The crane arm sticks out to one side; collision uses the body only |
| `phantom` | **Phantom** | Heavy | Pointed, sleek, ghostly |
| `surf_wagon` | **Undertow Wagon** | Heavy | Woody wagon with a surfboard on the roof |

Props (`assets/sprites/props/`): `traffic_cone` 8×8, `tire_stack` 12×12, `repair_toolbox` 16×16.
Effects (`assets/sprites/fx/`): `fx_explosion` 6×32², `fx_smoke` 4×16², `fx_sparks` 3×8².

With livery recolouring, the 3 P0 cars already give us a full grid of differently coloured rivals.

---

## 8. Nice-to-haves (after the cars)

Same rules as above (PNG, 1:1, hard alpha, shared palette).

| ID | Size | Frames | What |
|---|---|---|---|
| `fx_explosion.png` | 32×32 | 6 (horizontal strip) | Car explosion, big and chunky |
| `fx_smoke.png` | 16×16 | 4 | Smoke puff (heavily damaged car / burning wreck) |
| `fx_sparks.png` | 8×8 | 3 | Metal-on-metal scrape sparks |
| `fx_muzzle.png` | 8×8 | 2 | Gun muzzle flash, pointing UP |
| `debris.png` | 8×8 | 6 | Loose debris: bumper, wheel, door, glass, bolt, hubcap |
| `skid.png` | 4×4 | 1 | Tyre mark stamp (dark grey, drawn many times along the track) |
| `pickups.png` | 16×16 | 4 | Pickups: repair wrench, ammo, nitro, mine |

---

## 9. Delivery checklist ✅

Before sending a car, check:

- [ ] PNG, 128×32, 4 frames of 32×32
- [ ] Car faces UP, centred, within 30×30
- [ ] No semi-transparent pixels, no anti-aliasing
- [ ] No drop shadow
- [ ] Livery uses exactly `#FF00FF` / `#C000C0` / `#800080`
- [ ] Only shared palette colours otherwise
- [ ] Named `car_<id>.png`
- [ ] Frame 3 looks clearly *dead*

Thank you, Sparky! 💜 (Noor insisted on that heart.)
