# Motor Mortis: The Long Goodbye

One connected megacircuit at **4,096 × 2,532 px**. That is **20.01× the area** of a 960 × 540 track, not a 20× enlargement of the cars or road. The main lap is **17,375 native px**. Initial race setting: try **one lap**, then time it in-game.

## Installation and the one spec exception

Copy the three files under `assets/tracks/` to Motor Mortis. All three are native pixels and align exactly. Draw ground below cars, overhead above them. Use the mask only for gameplay. All other tracks can keep their existing dimensions and files.

**The track is intentionally larger than the 960 × 540 default.** The current loader already reads the world size from track data and uses it for camera bounds. Two integration details remain: the prototype boot pins `TRACK_ID` in `src/main.js` to Cemetery Circuit, and `Race` reads the global `LAPS` rather than the track setting. For a scratch playtest, select `the_long_goodbye` in the boot constant and set the race to one lap. Before shipping, expose it in track selection and respect the track's lap count. Keep the physics and sprites at native scale. Fit the minimap to the HUD instead of drawing it at a fixed 0.09 world scale; switching this track on unmodified makes the minimap almost 373 px wide.

`LONG_GOODBYE_ROUTE_GUIDE.json` is a data handoff, **not** a drop-in game track definition. It has a closed main line sampled every 12 px, both branches, forward direction, hazard positions, and ordered checkpoint hints. A baseline main-route game definition in the current format is included separately at `data/tracks/the_long_goodbye.json`. The prototype projects progress onto just one line; the two branches will need branch-aware progress before they count reliably in the race. Keep the 64 px main width for AI avoidance rather than inflating it to include both arms.

## Run order

Start/finish **(546, 294)**, heading **east**. Overall clockwise around the outside, then through the infield and back to the north-west straight. Six sections, in order:

1. **Last Stop.** Grandstand straight, memorial bends and the first boost. The main line stays clear of the grave.
2. **Black Pines.** Long sweep through the forest into a downhill-feeling sequence of alternating bends. The toll arch is only overhead art.
3. **Breakwater Docks.** Take the outside waterfront line for normal grip, or risk the slick Warehouse Cut. Both come back together before the next gate.
4. **Furnace Flats.** Broad industrial sweepers, pipe rack, boosts, a repair pad to the side and hot runoff. Stay on the asphalt through the bend.
5. **Bone Quarry.** The asphalt switchback is the reliable route. The gravel service fork is less direct to drive than it looks and sheds speed.
6. **The Boneyard.** An inner horseshoe through the scrap lots, a repair shoulder on entry, and the long route back to the grandstand. A crusher sits off the lane.

## Route choices

- **Warehouse Cut:** near (3520, 825) to (3620, 1150). The branch line is 344 px; it is 240 px shorter geometrically than its matching main section, before oil and corner speed. Keep AI on the main line until it has recovery behavior.
- **Bone Quarry Service Fork:** near (980, 2240) to (600, 1940). The branch line is 500 px; it is 24 px shorter geometrically than its matching main section, before gravel and corner speed.
- Put ordered checkpoint gates before splits and after the roads merge, not on just one arm. Span both asphalt and runoff on common sections without touching nearby track sections. No grade-separated road crossings.
- Repair pads, boosts, and hazards already have mask marks. The runtime definition places a few separate props; none are painted into the assets. The baseline AI follows the main route. No changes to the game code are included. The three drive-under structures have short overhead strips and real ground beneath.

## What was checked

- Exact eight opaque mask colors, 8 px black perimeter, hard alpha on the overlay, original 32-color ground palette.
- Sampled main corridor and two alternative corridors are at least 81 px wide including driveable runoff, and all their centerlines belong to the same reachable area. The perimeter scenery is not reachable from the grid through the mask. Hazard and overhead coordinates checked against game pixels.
- Ran the current race simulation with the new mask and main racing line in a separate headless test, one lap, six drivers. With an AI driving the player slot, the Hearse finished all three seeded runs in 127.40–133.42 seconds of simulated race time. This exercised race progress and collision physics, not browser rendering or manual handling.
- Before tuning, test the HUD/camera in browser and check both alternate routes. The baseline uses only the main line to score progress.
