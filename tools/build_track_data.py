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
  5. Optional extras per track:
     - gates:    lines a car must physically cross before its progress may pass
                 that point (stops shortcuts, e.g. Sunday's roundabout west arc).
     - branches: designed alternative routes (The Long Goodbye). Progress on a
                 branch maps proportionally onto the main line between where it
                 splits and where it rejoins.
     - sections: named stretches announced on screen (mega track).
     - procession: Sunday Procession's slow funeral convoy.

Tracks with a "guide" take their main line and branches from Sparky's route
guide JSON instead of generating them. Tracks with a "runtime" use Sparky's own
game-format JSON (racing line, props) as-is and just add our extras.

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
        # The west arc of the roundabout is a shortcut: you must cross the east arc.
        "gates": [(768, 271)],
        "procession": {"cars": ["hearse", "surf_wagon", "phantom", "tow_truck"], "speed": 0.42},
    },
    "the_long_goodbye": {
        "name": "The Long Goodbye",
        "laps": 1,
        "start": (546, 294), "start_dir": (0.9928, 0.1196),
        "guide": "docs/art_notes/LONG_GOODBYE_ROUTE_GUIDE.json",
        "sparky_props": [
            {"type": "traffic_cone", "x": 1181, "y": 492}, {"type": "tire_stack", "x": 212, "y": 1856},
            {"type": "tire_stack", "x": 3011, "y": 1595}, {"type": "traffic_cone", "x": 3888, "y": 1344},
            {"type": "traffic_cone", "x": 1505, "y": 1506},
        ],
        "max_props": 14,
        # Section names from Sparky's handoff, starting at her checkpoint hints.
        "sections": [("Last Stop", (546, 294)), ("Black Pines", (2229, 219)),
                     ("Breakwater Docks", (3304, 231)), ("Furnace Flats", (3820, 1280)),
                     ("Bone Quarry", (1320, 2304)), ("The Boneyard", (939, 1595))],
        "keep_clear": [],
    },
    "double_cross": {
        "name": "Double Cross",
        "laps": 1,
        "start": (578, 1978), "start_dir": (0.9385, -0.3453),
        "runtime": "docs/art_notes/double_cross.sparky_runtime.json",
        # Distances along the lap, from Sparky's junction guide (passes at 1072, 4522, 6182, 10029 px).
        "sections_s": [("Last Chance Straight", 0), ("West Cross", 1000), ("Dead Fair", 1250),
                       ("West Cross again", 4450), ("East Cross", 6110), ("Night Freight", 6360),
                       ("East Cross again", 9960), ("Neon Mile", 10250)],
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


def resample_closed(pts, step=STEP, closed=True):
    pts = np.asarray(pts, dtype=float)
    loop = np.vstack([pts, pts[:1]]) if closed else pts
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(loop, axis=0).T))]
    n = int(d[-1] // step)
    sv = np.linspace(0, d[-1], n, endpoint=not closed) if closed else np.linspace(0, d[-1], max(2, n + 1))
    return np.c_[np.interp(sv, d, loop[:, 0]), np.interp(sv, d, loop[:, 1])]


def guide_line(names, cfg, guide):
    racing = (names == "road") | (names == "boost") | (names == "oil")
    edt = ndimage.distance_transform_edt(racing)
    res = resample_closed(guide["main_centerline_closed"])
    res = (np.roll(res, 1, 0) + 2 * res + np.roll(res, -1, 0)) / 4
    start = np.array(cfg["start"], dtype=float)
    i0 = int(np.argmin(np.hypot(*(res - start).T)))
    res = np.roll(res, -i0, axis=0)
    res[0] = start
    surf = [names[int(round(y)), int(round(x))] for x, y in res]
    off = [i for i, n in enumerate(surf) if n not in ("road", "boost", "oil")]
    return res, edt, off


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
    max_props = cfg.get("max_props", 8)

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
        if len(used) >= max_props or abs(turn[i]) < 0.35:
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


def cumulative(line):
    seg = np.hypot(*np.diff(np.vstack([line, line[:1]]), axis=0).T)
    return np.r_[0, np.cumsum(seg)]


def nearest_s(line, cum, p):
    """Distance along the main line of the point nearest to p (point-to-segment)."""
    best = (1e18, 0.0)
    n = len(line)
    for i in range(n):
        a, b = line[i], line[(i + 1) % n]
        v = b - a
        t = np.clip(np.dot(p - a, v) / (np.dot(v, v) or 1), 0, 1)
        q = a + v * t
        d = np.hypot(*(p - q))
        if d < best[0]:
            best = (d, cum[i] + np.hypot(*v) * t, i)
    return best


def make_gate(names, line, cum, point):
    """A line across the track at the main-line point nearest `point`, reaching out to walls (max 150 px a side)."""
    d, s, i = nearest_s(line, cum, np.array(point, float))
    n = len(line)
    t = line[(i + 1) % n] - line[i - 1]
    t = t / np.hypot(*t)
    normal = np.array([-t[1], t[0]])
    c = np.interp(s, cum, np.r_[line[:, 0], line[0, 0]]), np.interp(s, cum, np.r_[line[:, 1], line[0, 1]])
    c = np.array(c)
    ends = []
    for sign in (1, -1):
        e = c
        for k in range(1, 151):
            q = c + normal * k * sign
            x, y = int(round(q[0])), int(round(q[1]))
            if not (0 <= x < names.shape[1] and 0 <= y < names.shape[0]) or names[y, x] == "wall":
                break
            e = q
        ends.append(e)
    return {"x1": round(float(ends[0][0]), 1), "y1": round(float(ends[0][1]), 1),
            "x2": round(float(ends[1][0]), 1), "y2": round(float(ends[1][1]), 1), "s": round(float(s), 1)}


def make_branches(names, line, cum, guide, edt):
    out = []
    for alt in guide.get("alternative_centerlines", []):
        pts = resample_closed(alt["route"], closed=False)
        d0, s0, _ = nearest_s(line, cum, pts[0])
        d1, s1, _ = nearest_s(line, cum, pts[-1])
        hw = [float(edt[int(round(y)), int(round(x))]) for x, y in pts]
        out.append({"name": alt["name"], "sStart": round(float(s0), 1), "sEnd": round(float(s1), 1),
                    "points": [[round(float(x), 1), round(float(y), 1)] for x, y in pts],
                    "halfWidth": round(max(24.0, float(np.median(hw))), 1)})
        print(f"   branch {alt['name']}: {len(pts)} pts, joins main at s={s0:.0f} (off {d0:.0f}px) "
              f"and s={s1:.0f} (off {d1:.0f}px), main section {s1 - s0:.0f}px")
    return out


def build(track_id, preview=False):
    cfg = TRACKS[track_id]
    names = load_mask(track_id)
    guide = json.loads((ROOT / cfg["guide"]).read_text()) if "guide" in cfg else None
    runtime = json.loads((ROOT / cfg["runtime"]).read_text()) if "runtime" in cfg else None
    if runtime:
        # Keep Sparky's line exactly, point order included: it passes each junction twice.
        line = np.array(runtime["racingLine"], dtype=float)
        racing = (names == "road") | (names == "boost") | (names == "oil")
        edt = ndimage.distance_transform_edt(racing)
        off = [i for i, (x, y) in enumerate(line) if names[int(round(y)), int(round(x))] not in ("road", "boost", "oil")]
        cfg["sparky_props"] = runtime.get("props", [])
        cfg["max_props"] = 0
    else:
        line, edt, off = guide_line(names, cfg, guide) if guide else racing_line(names, cfg)
    if guide:
        cfg["keep_clear"] = cfg["keep_clear"] + [tuple(h["pixel"]) for h in guide["hazards_and_pads"]] \
            + [tuple(a["route"][0]) for a in guide["alternative_centerlines"]] \
            + [tuple(a["route"][-1]) for a in guide["alternative_centerlines"]]
    props = cfg.get("sparky_props", []) + (place_props(names, line, cfg) if cfg.get("max_props", 8) else [])
    cum = cumulative(line)
    seg = np.diff(cum)
    data = {
        "id": track_id,
        "name": cfg["name"],
        "size": [names.shape[1], names.shape[0]],
        "images": {
            "ground": f"assets/tracks/track_{track_id}_ground.png",
            "over": f"assets/tracks/track_{track_id}_over.png",
            "mask": f"assets/tracks/track_{track_id}_mask.png",
        },
        "laps": cfg.get("laps", 3),
        "start": {"x": cfg["start"][0], "y": cfg["start"][1], "dir": list(cfg["start_dir"])},
        "racingLine": [[round(float(x), 1), round(float(y), 1)] for x, y in line],
        "racingLineLength": round(float(seg.sum()), 1),
        "roadHalfWidth": [round(float(edt[int(round(y)), int(round(x))]), 1) for x, y in line],
        "props": props,
        "gates": [make_gate(names, line, cum, g) for g in cfg.get("gates", [])],
        "branches": make_branches(names, line, cum, guide, edt) if guide else [],
        "sections": [{"name": nm, "s": round(float(nearest_s(line, cum, np.array(pt, float))[1]), 1)}
                     for nm, pt in cfg.get("sections", [])] + [{"name": nm, "s": sv} for nm, sv in cfg.get("sections_s", [])],
        "procession": cfg.get("procession"),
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
        for g in data["gates"]:
            d.line((g["x1"], g["y1"], g["x2"], g["y2"]), fill=(255, 0, 255), width=2)
        for b in data["branches"]:
            d.line([tuple(p) for p in b["points"]], fill=(255, 0, 200), width=2)
        for p in props:
            c = (255, 140, 0) if p["type"] == "traffic_cone" else (0, 255, 255)
            d.rectangle((p["x"] - 3, p["y"] - 3, p["x"] + 3, p["y"] + 3), outline=c)
        im.save(ROOT / f"data/tracks/preview_{track_id}.png")
    return off


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    for tid in args or TRACKS:
        build(tid, preview="--preview" in sys.argv)
