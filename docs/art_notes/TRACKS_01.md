# Motor Mortis: Four opening circuits

Extract the assets folder into the repository. The files are additive. Use ground below cars, over above cars, and mask only for gameplay. All PNGs are 960 × 540 and aligned 1:1, with no palette changes. The over PNGs for Scrapyard and Sunday are intentionally empty.

Coordinates are native pixels: (0, 0) top left, +x right, +y down. Length is measured along the main centerline, not a lap-time promise. Width is the minimum measured across the racing line, including driveable surface effects. Notes are for Sage; no gameplay JSON or other code is included.

## Cemetery Circuit (`cemetery_circuit`)

- Direction: clockwise. Start/finish at **(299, 101)**; travel vector there ≈ (0.99, -0.10).
- Main loop ≈ 2,202 px; measured minimum main-lane width 56 px.
- Start on the north straight heading east. Use the main loop, not the optional gravel repair lay-by at the southwest corner. The open grave sits off the track on the inside of the eastern bend. The arch is scenery above the road, not a second driving surface. Keep props clear of the arch and repair entry.
- Sample waypoints in lap order: (299, 101) → (565, 145) → (823, 114) → (843, 336) → (687, 470) → (456, 381) → (231, 391) → (131, 235). These are reference points, not ready-made checkpoints.
- Repair lay-by: (190, 414).
- Open grave: (764, 292).
- Drive-under arch: (452, 128).

## Scrapyard Gauntlet (`scrapyard_gauntlet`)

- Direction: west lobe clockwise, east lobe anticlockwise. Start/finish at **(254, 95)**; travel vector there ≈ (1.00, 0.01).
- Main loop ≈ 2,278 px; measured minimum main-lane width 56 px.
- Start near the north of the west lobe heading east. First traverse the central intersection northwest-to-southeast and take the east lobe. Return through the intersection northeast-to-southwest, then take the west lobe back to the line. The crossing is flat; use ordered gates in both lobes, not a single central gate. Oil is offset from the line; the crusher is off the southeast lane.
- Sample waypoints in lap order: (254, 95) → (472, 263) → (693, 437) → (877, 286) → (698, 93) → (482, 268) → (266, 446) → (82, 296). These are reference points, not ready-made checkpoints.
- Flat crossing: (480, 270).
- Crusher: (659, 379).

## Crematorium Ring (`crematorium_ring`)

- Direction: clockwise. Start/finish at **(346, 100)**; travel vector there ≈ (1.00, 0.07).
- Main loop ≈ 2,060 px; measured minimum main-lane width 62 px.
- Start on the northern straight heading east. The two boost pads sit on the straights. Four fire pits sit inside the bends, beyond the normal lane. The overhead gantry on the northeast straight is decorative; it doesn't introduce another road level.
- Sample waypoints in lap order: (346, 100) → (604, 94) → (847, 151) → (852, 393) → (611, 449) → (356, 449) → (113, 397) → (106, 152). These are reference points, not ready-made checkpoints.
- Fire pit 1: (176, 157).
- Fire pit 2: (801, 175).
- Fire pit 3: (804, 374).
- Fire pit 4: (155, 370).
- North boost: (550, 98).
- South boost: (536, 445).
- Drive-under gantry: (720, 96).

## Sunday Procession (`sunday_procession`)

- Direction: clockwise. Start/finish at **(286, 99)**; travel vector there ≈ (1.00, 0.01).
- Main loop ≈ 1,993 px; measured minimum main-lane width 53 px.
- Start on the north straight heading east. Use the east arc of the roundabout for the main lap. The west arc is an alternate route around the island; to stop it counting as a lap shortcut, put an ordered gate on the east arc. Keep the slow procession on the main route. The procession cars and other moveable props are not painted into the background.
- Sample waypoints in lap order: (286, 99) → (534, 109) → (748, 201) → (701, 347) → (496, 445) → (309, 390) → (111, 410) → (85, 189). These are reference points, not ready-made checkpoints.
- Roundabout island: (721, 271).

## What was checked

- Pixel dimensions, exact opaque mask colors, the eight-pixel perimeter wall, hard transparency, and palette consistency.
- Every sampled main line stays drivable; the roundabout's secondary route measured 42 px at its narrowest. Bridge centers overlap the road mask.
- No scripted AI, race timing, lap detection, or in-game playtest was performed.
