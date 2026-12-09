# Pickup & Weapon Sprites — spec for Sparky

The pickups and weapons are in the game now, drawn in code as placeholders
(`src/weapons.js`, bottom of the file). Real sprites can replace them one by one;
anything missing keeps its placeholder.

Same rules as the car sheets (see `ART_SPEC.md`): studio palette (`assets/palette.png`),
hard alpha (no soft edges), top-down, things that travel **face up** in the source image.

## Files

Put everything in `assets/pickups/`.

| File | Size | Frames | What it is |
|---|---|---|---|
| `crate.png` | 48×12 | 4 × (12×12) | Weapon crate on the road. Frame 0 idle, 1–3 a glint/shimmer loop. Should read as "smash me" from a distance. Currently an orange box with a `?`. |
| `icons.png` | 112×16 | 7 × (16×16) | HUD item icons, in this order: rockets, wreath seeker, mines, oil, nitro, shield, wrench. Shown at 2–4× scale in the HUD, so they need to work as tiny silhouettes. |
| `rocket.png` | 16×8 | 2 × (8×8) | Rocket in flight, pointing up. Frame 0/1 = flame flicker. |
| `wreath_seeker.png` | 16×8 | 2 × (8×8) | The homing missile. It's a missile wearing a funeral wreath. Yes, really. |
| `mine.png` | 16×8 | 2 × (8×8) | Mine on the road. Frame 0 light off, frame 1 light on (it blinks when armed). |
| `oil_slick.png` | 32×24 | 1 | Oil puddle, roughly oval. Dark, with an oily rainbow glint. |

## Notes

- Shield bubble and nitro flames stay as code effects (they scale with the car).
- The item names are ROCKETS, WREATH SEEKER, MINES, OIL, NITRO, SHIELD, WRENCH.
  If a sprite idea suggests a better name, tell Tom.
