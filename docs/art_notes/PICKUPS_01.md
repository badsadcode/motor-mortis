# Motor Mortis · Road Treasures

Six PNGs for `assets/pickups/`. They use the existing studio palette and fully opaque or fully transparent pixels. Use nearest-neighbor filtering. Frames are ordered left to right with no padding.

| File | Size | What goes where |
|---|---:|---|
| `crate.png` | 48 × 12 | Four 12 × 12 frames. Frame 0 is idle. Frames 1–3 run the glint across the lid. |
| `icons.png` | 112 × 16 | Seven 16 × 16 cells: rockets, wreath seeker, mines, oil, nitro, shield, wrench. The current game calls the wreath seeker `homing` and the wrench `repair` internally. |
| `rocket.png` | 16 × 8 | Two 8 × 8 frames, facing up, with flame flicker. |
| `wreath_seeker.png` | 16 × 8 | Two 8 × 8 frames, facing up. The moss-green wreath separates it from the plain rocket. |
| `mine.png` | 16 × 8 | Two 8 × 8 frames. Lamp off, then lamp on. |
| `oil_slick.png` | 32 × 24 | One frame. The violet and teal sheen helps the oil read on dark asphalt. |

The shield bubble and nitro flames stay as effects drawn by the game. Keep fallback art for missing files. I checked the PNG sizes, palette, transparency and frame layout, and previewed the art at game scale. This pack contains art only; it hasn't been hooked up or tested in a live build.
