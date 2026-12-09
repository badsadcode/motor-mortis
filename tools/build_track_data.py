#!/usr/bin/env python3
"""
Build gameplay data for Motor Mortis tracks: data/tracks/<id>.json

What it does, per track:
  1. Reads Sparky's mask PNG (assets/tracks/track_<id>_mask.png).
  2. Finds a smooth centre line ("racing line") through her reference waypoints.
     Between each pair of waypoints it takes the cheapest path over the mask,
     where road pixels near the middle of the road are cheap and everything
     else is expensive. The result hugs the middle of the road.
  3. Resamples and smooths that line, rotates it so index 0 sits on the
     start/finish line, and checks it never leaves the road.
  4. Places a few pushable props (tyre stacks, cones) on the outside of
     the sharpest corners, away from places Sparky asked us to keep clear.

The game uses the racing line for three things: lap progress (anti-shortcut),
AI steering, and respawn positions.

Usage (needs numpy, scipy, scikit-image, pillow):
    python3 tools/build_track_data.py               # all tracks
    python3 tools/build_track_data.py cemetery_circuit
    python3 tools/build_track_data.py --preview     # also writes data/tracks/preview_<id>.png

Track waypoints, start lines and keep-clear points come from Sparky's notes:
docs/art_notes/TRACKS_01.md
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from skimage.graph import route_through_array

ROOT = Path(__file__).resolve().parent.parent

# Mask colours, exactly as in docs/TRACK_SPEC.md section 3.
MASK = {
    (0, 0, 0): "wall",
    (128, 128, 128): "road",
    (0, 255, 0): "grass",
    (255, 255, 0): "sand",
    (0, 0, 255): "oil",
    (255, 0, 0): "deadly",
    (255, 0, 255): "repair",
    (255, 128, 0): "boost",
}

# From Sparky's track notes. "keep_clear" = no props within `radius` px of these.
TRACKS = {
    "cemetery_circuit": {
        "name": "Cemetery Circuit",
        "start": (299, 101), "start_dir": (0.99, -0.10),
        "waypoints": [(299, 101), (565, 145), (823, 114), (843, 336),
                      (687, 470), (456, 381), (231, 391), (131, 235)],
        "keep_clear": [(452, 128), (190, 414)],
    },
    "scrapyard_gauntlet": {
        "name": "Scrapyard Gauntlet",
        "start": (254, 95), "start_dir": (1.00, 0.01),
        "waypoints": [(254, 95), (472, 263), (693, 437), (877, 286),
                      (698, 93), (482, 268), (266, 446), (82, 296)],
        "keep_clear": [(480, 270)],
    },
    "crematorium_ring": {
        "name": "Crematorium Ring",
        "start": (346, 100), "start_dir": (1.00, 0.07),
        "waypoints": [(346, 100), (604, 94), (847, 151), (852, 393),
                      (611, 449), (356, 449), (113, 397), (106, 152)],
        "keep_clear": [(720, 96), (550, 98), (536, 445)],
    },
    "sunday_procession": {
        "name": "Sunday Procession",
        "start": (286, 99), "start_dir": (1.00, 0.01),
        "waypoints": [(286, 99), (534, 109), (748, 201), (701, 347),
                      (496, 445), (309, 390), (111, 410), (85, 189)],
        "keep_clear": [],
    },
}

STEP = 8           # px between racing line points
SMOOTH_PASSES = 3  # circular moving-average passes
PROP_KEEP_CLEAR = 60


def load_mask(track_id):
    rgb = np.array(Image.open(ROOT / f"assets/tracks/track_{track_id}_mask.png").convert("RGB"))
    names = np.full(rgb.shape[:2], "", dtype=object)
    for colour, name in MASK.items():
        names[np.all(rgb == colour, axis=-1)] = name
    if (names == "").any():
        raise SystemExit(f"{track_id}: mask has colours outside the spec")
    return names


def racing_line(names, cfg):
    racing = (names == "road") | (names == "boost") | (names == "oil")
    edt = ndimage.distance_transform_edt(racing)
    cost = np.where(racing, 1.0 + 25.0 / (1.0 + edt), 1e4)  # middle of road = cheap
    cost[names == "wall"] = 1e7
    cost[names == "deadly"] = 1e7

    wps = cfg["waypoints"]
    path = []
    for i in range(len(wps)):
        (ax, ay), (bx, by) = wps[i], wps[(i + 1) % len(wps)]
        seg, _ = route_through_array(cost, (ay, ax), (by, bx), fully_connected=True, geometric=True)
        path.extend([(x, y) for y, x in seg[:-1]])
    pts = np.array(path, dtype=float)

    # Resample at equal spacing along the closed loop.
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(np.vstack([pts, pts[:1]]), axis=0).T))]
    total = d[-1]
    n = int(total // STEP)
    s = np.linspace(0, total, n, endpoint=False)
    loop = np.vstack([pts, pts[:1]])
    res = np.c_[np.interp(s, d, loop[:, 0]), np.interp(s, d, loop[:, 1])]

    for _ in range(SMOOTH_PASSES):
        res = (np.roll(res, 1, 0) + 2 * res + np.roll(res, -1, 0)) / 4

    # Index 0 = closest point to the start line, and the loop must run in start_dir.
    start = np.array(cfg["start"], dtype=float)
    i0 = int(np.argmin(np.hypot(*(res - start).T)))
    res = np.roll(res, -i0, axis=0)
    fwd = res[1] - res[0]
    if np.dot(fwd, cfg["start_dir"]) < 0:
        raise SystemExit("racing line runs backwards: check waypoint order")
    res[0] = start  # snap exactly onto the painted line

    surf = [names[int(round(y)), int(round(x))] for x, y in res]
    off = [i for i, n in enumerate(surf) if n not in ("road", "boost", "oil")]
    return res, edt, off


def place_props(names, line, cfg):
    """Tyre stacks on the outside of the sharpest corners, cones on the inside apex."""
    n = len(line)
    props = []
    # Turning amount over a window of +-3 points.
    tang = np.roll(line, -3, 0) - np.roll(line, 3, 0)
    ang = np.arctan2(tang[:, 1], tang[:, 0])
    turn = np.angle(np.exp(1j * (np.roll(ang, -3) - np.roll(ang, 3))))
    order = np.argsort(-np.abs(turn))
    used = []
    clear = [np.array(c, float) for c in cfg["keep_clear"]] + [line[0], line[-6]]

    def free(p):
        return (all(np.hypot(*(p - c)) > PROP_KEEP_CLEAR for c in clear)
                and all(np.hypot(*(p - u)) > 70 for u in used))

    def walk(p0, normal, want, max_d=60):
        for dist in range(6, max_d):
            q = p0 + normal * dist
            x, y = int(round(q[0])), int(round(q[1]))
            if not (0 <= x < names.shape[1] and 0 <= y < names.shape[0]):
                return None
            nm = names[y, x]
            if nm == "wall" or nm == "deadly":
                return None
            if nm == want:
                return q + normal * 3
        return None

    for i in order[: n // 3]:
        if len(used) >= 8 or abs(turn[i]) < 0.35:
            break
        p = line[i]
        if not free(p):
            continue
        t = tang[i] / (np.hypot(*tang[i]) + 1e-9)
        left = np.array([t[1], -t[0]])   # screen coords: +y is down
        outside = -left if turn[i] < 0 else left  # turning left -> outside is right
        q = walk(p, outside, "sand")
        if q is None:
            continue
        props.append({"type": "tire_stack", "x": round(float(q[0]), 1), "y": round(float(q[1]), 1)})
        # a second stack beside it, along the corner
        q2 = q + t * 13
        if names[int(q2[1]), int(q2[0])] in ("sand", "grass"):
            props.append({"type": "tire_stack", "x": round(float(q2[0]), 1), "y": round(float(q2[1]), 1)})
        a = walk(p, -outside, "sand")
        if a is not None:
            props.append({"type": "traffic_cone", "x": round(float(a[0]), 1), "y": round(float(a[1]), 1)})
        used.append(p)
    return props


def build(track_id, preview=False):
    cfg = TRACKS[track_id]
    names = load_mask(track_id)
    line, edt, off = racing_line(names, cfg)
    props = place_props(names, line, cfg)
    seg = np.hypot(*np.diff(np.vstack([line, line[:1]]), axis=0).T)
    data = {
        "id": track_id,
        "name": cfg["name"],
        "size": [names.shape[1], names.shape[0]],
        "images": {
            "ground": f"assets/tracks/track_{track_id}_ground.png",
            "over": f"assets/tracks/track_{track_id}_over.png",
            "mask": f"assets/tracks/track_{track_id}_mask.png",
        },
        "laps": 3,
        "start": {"x": cfg["start"][0], "y": cfg["start"][1], "dir": list(cfg["start_dir"])},
        "racingLine": [[round(float(x), 1), round(float(y), 1)] for x, y in line],
        "racingLineLength": round(float(seg.sum()), 1),
        "roadHalfWidth": [round(float(edt[int(round(y)), int(round(x))]), 1) for x, y in line],
        "props": props,
        "_generated_by": "tools/build_track_data.py: edit that script, not this file",
    }
    out = ROOT / f"data/tracks/{track_id}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, separators=(",", ":")))
    print(f"{track_id}: {len(line)} pts, length {seg.sum():.0f}px, "
          f"min half-width {min(data['roadHalfWidth']):.0f}px, {len(props)} props, "
          f"off-road points: {len(off)} -> {out.relative_to(ROOT)}")

    if preview:
        im = Image.open(ROOT / data["images"]["ground"]).convert("RGB")
        d = ImageDraw.Draw(im)
        d.line([tuple(p) for p in line] + [tuple(line[0])], fill=(255, 255, 255), width=1)
        d.ellipse((line[0][0] - 3, line[0][1] - 3, line[0][0] + 3, line[0][1] + 3), fill=(255, 0, 128))
        for p in props:
            c = (255, 140, 0) if p["type"] == "traffic_cone" else (0, 255, 255)
            d.rectangle((p["x"] - 3, p["y"] - 3, p["x"] + 3, p["y"] + 3), outline=c)
        im.save(ROOT / f"data/tracks/preview_{track_id}.png")
    return off


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    for tid in args or TRACKS:
        build(tid, preview="--preview" in sys.argv)
