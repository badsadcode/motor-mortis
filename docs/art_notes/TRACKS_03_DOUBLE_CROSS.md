# Motor Mortis: Double Cross

Double Cross is the second large circuit after The Long Goodbye. It has **two flat crossings and four visits per lap**, not bridges or optional shortcuts. The same junction you clear on the way out is where earlier traffic and persistent wrecks can meet you when the route loops back.

- **World:** 4,096 × 2,532 native pixels. Main road 64 px wide; cars stay at normal scale.
- **Lap:** 15,835 px, grid at **(578, 1978)**, heading east-northeast. Start with **one lap**.
- **Route:** Last Chance Straight → West Cross → Dead Fair loop → West Cross again → East Cross → Night Freight loop → East Cross again → Neon Mile → Last Chance Straight.

## Four junction passes

| Pass | Junction | Center | At distance from grid | Travel |
| --- | --- | --- | ---: | --- |
| 1 | West Cross | (1350, 1240) | 1,072 px | Southwest to northeast |
| 2 | West Cross | (1350, 1240) | 4,522 px | Northwest to southeast |
| 3 | East Cross | (2760, 1250) | 6,182 px | Southwest to northeast |
| 4 | East Cross | (2760, 1250) | 10,029 px | Northwest to southeast |

The gold arrows mark the first pass through a junction; the plum arrows mark the return pass. They are painted clues, not gates. Don't put props, boosts, oil or an obscuring roof in the crossing boxes. Let the traffic and wrecks create the hazard.

## Drop-in files and setup

Copy `assets/tracks/track_double_cross_{ground,mask,over}.png` and `data/tracks/double_cross.json` into their matching repository folders. Nothing replaces The Long Goodbye or any earlier circuit. The included game data has the start, racing line and off-line movable props. The overhead art is only for short gantries away from both crossings. `DOUBLE_CROSS_JUNCTION_GUIDE.json` is an optional reference with four separately indexed visits, approach/departure points and hazard locations.

In the prototype version used for testing, the boot track ID defaults to Cemetery Circuit and the race inherits the global lap count. For a scratch test, select `double_cross` and set one lap. If those are already configurable in your build, just select this track and one lap. The old fixed-scale minimap is nearly 373 px wide at this map size, so fit it to the HUD. As with the first large track, keep camera bounds tied to the image and track dimensions.

**Preserve the order of the racing line.** The current progress projection searches locally along the line, so it can distinguish two visits to the same coordinates. A whole-map nearest-point query at these crossings would be ambiguous. If using checkpoint gates instead, put the gates on the approaches or exits, outside the shared asphalt, and score them in order.

## Verification

- Exact eight opaque mask colors, 8 px black perimeter, hard alpha overlay and original ground palette. Both junctions are uninterrupted asphalt with no artwork above the cars. Checked the full centerline for a traversable band at least 40 px wide and checked for unintended nonlocal road contacts.
- The prototype's local progress lookup distinguished all four visits. In three six-car headless races, an AI-driven Hearse cleared all four visits in order and finished every lap in 109–112 seconds of simulated race time.
- Manual controls, the live HUD and browser rendering were not tested. No repository changes or pushes were made.
