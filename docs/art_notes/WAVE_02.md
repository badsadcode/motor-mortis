# Motor Mortis: The Misfits
Merge the assets folder into the game. This pack does not overwrite the first eight cars or its palette.
All six car strips are 128 x 32 RGBA, left to right: clean / dented / wrecked (driving) / burnt (dead).
Cars point up and rotate about the frame center. They reuse the existing #FF00FF, #C000C0, #800080 livery keys and the first pack's 32-color palette. Alpha is 0 or 255.

| Car ID | Name | Clean body bounds |
| --- | --- | --- |
| hot_rod | Grave Rod | 14 x 26 px |
| campfire_camper | Campfire Camper | 14 x 26 px |
| bone_buggy | Bone Buggy | 16 x 22 px |
| tow_truck | Tow & Behold | 16 x 28 px |
| phantom | Phantom | 16 x 27 px |
| surf_wagon | Undertow Wagon | 16 x 28 px |

## Extra sprites
- assets/sprites/props/traffic_cone.png: 8 x 8
- assets/sprites/props/tire_stack.png: 12 x 12
- assets/sprites/props/repair_toolbox.png: 16 x 16 standalone (not a pickup atlas)
- assets/sprites/fx/fx_explosion.png: six 32 x 32 frames, horizontal
- assets/sprites/fx/fx_smoke.png: four 16 x 16 frames, horizontal
- assets/sprites/fx/fx_sparks.png: three 8 x 8 frames, horizontal

Use nearest filtering and integer display scaling. The game-side car IDs, collision boxes, effects timing and manifests still need wiring. The listed bounds are art bounds, not suggested collision code.
