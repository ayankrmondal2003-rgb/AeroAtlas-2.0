"""Suggested moonwalk (EVA) for each lunar south-pole site, picked from NASA data.

Nobody has walked or driven at these sites, so there is no real traverse to show (Mars shows
Perseverance's). The four sites are Artemis III candidate landing regions; this script proposes a
short Artemis-style EVA there and writes it to terrain.json as `suggestedEva`, clearly labelled as
a suggestion. Every choice comes from the LOLA 5 m DEM (as gridded in heightmap.png) and the LROC
NAC average mosaic (photo_4k.jpg), with no hand-placed points:

  lander       flattest, brightest high ground: max slope <= 5 deg over ~80 m, high in the site, and
               bright in the average mosaic (brightness there tracks how often ground is sunlit)
  high point   highest ground walkable from the lander within WALK_M (sun and Earth in view longer)
  shadow edge  walkable ground next to cells that stay near-black in the average mosaic, i.e. likely
               permanently shadowed: cold traps where water ice may be held
  rough ground most textured walkable ground in the photo: boulders or fresh crater ejecta

"Walkable" = slope <= WALK_SLOPE (the planner's default limit is 15 deg); distances are walking
distances over walkable cells (Dijkstra), so every stop is reachable from the lander.

Usage: python scripts/build_moon_evas.py [--sites lola-site04-shackleton-rim ...]
"""
import argparse, json, math, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOON = os.path.join(ROOT, "public", "data", "moon")
WALK_SLOPE = 12.0     # deg: margin under the planner's 15 deg default
FLAT_SLOPE = 5.0      # deg: lander pad, over a 5 x 5 cell window
WALK_M = 2000.0       # Artemis-style walking radius from the lander
EDGE_M = 600.0        # keep the lander this far from the tile edge
MIN_SEP_M = 350.0     # stops at least this far apart (and from the lander)


def heights(d, m):
    px = np.asarray(Image.open(os.path.join(d, m["heightmap"])).convert("RGB")).astype(np.float64)
    raw = px[..., 0] * 256 + px[..., 1]  # 16-bit value split over R (high) and G (low), as heightPNG() reads it
    el = m["elevation"]
    h = el["offset"] + raw * el["scale"]
    h[raw == el.get("nodataValue", 65535)] = np.nan
    return h


def slope_deg(h, cell):
    """Same central differences as src/environments/lunarRoute.js slopeGrid()."""
    hp = np.pad(h, 1, mode="edge")
    H, W = h.shape
    dx = (hp[1:-1, 2:] - hp[1:-1, :-2]) / (2 * cell)
    dy = (hp[2:, 1:-1] - hp[:-2, 1:-1]) / (2 * cell)
    dx[:, 0] *= 2; dx[:, -1] *= 2; dy[0, :] *= 2; dy[-1, :] *= 2  # one-sided at the edges
    s = np.degrees(np.arctan(np.hypot(dx, dy)))
    s[~np.isfinite(s)] = 90
    return s


def walk_dist(walk, start, cell, limit):
    """Walking distance (m) from start over walkable cells, 8-connected, capped at limit."""
    H, W = walk.shape
    idx = -np.ones(walk.shape, np.int64)
    ys, xs = np.nonzero(walk)
    idx[ys, xs] = np.arange(len(ys))
    rows, cols, wts = [], [], []
    for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
        A = (slice(max(0, -dy), H - max(0, dy)), slice(max(0, -dx), W - max(0, dx)))  # cell
        B = (slice(max(0, dy), H - max(0, -dy)), slice(max(0, dx), W - max(0, -dx)))  # its neighbour
        a, b, ia, ib = walk[A], walk[B], idx[A], idx[B]
        ok = a & b
        rows.append(ia[ok]); cols.append(ib[ok]); wts.append(np.full(ok.sum(), cell * math.hypot(dx, dy)))
    r, c, w = np.concatenate(rows), np.concatenate(cols), np.concatenate(wts)
    g = coo_matrix((np.concatenate([w, w]), (np.concatenate([r, c]), np.concatenate([c, r]))), shape=(len(ys), len(ys))).tocsr()
    d = dijkstra(g, directed=False, indices=idx[start], limit=limit)
    out = np.full(walk.shape, np.inf)
    out[ys, xs] = d
    return out


def rank(a, mask):
    """0..1 percentile rank of a within mask."""
    v = np.sort(a[mask])
    return np.searchsorted(v, a) / max(1, len(v) - 1)


def plan(site):
    d = os.path.join(MOON, site)
    m = json.load(open(os.path.join(d, "terrain.json")))
    ph = m.get("detail", {}).get("photo")
    if not ph:
        return m, None, "no LROC photo: run scripts/build_moon_photos.py first"
    H, W, cell = m["height"], m["width"], m["cellSizeM"]
    h = heights(d, m)
    s = slope_deg(h, cell)
    # photo on the heightmap grid: mean brightness and fine texture per cell
    p4 = np.asarray(Image.open(os.path.join(d, ph["files"]["4k"])).convert("L"), np.float64)
    k = p4.shape[0] // H
    blocks = p4[:H * k, :W * k].reshape(H, k, W, k)
    bright = blocks.mean(axis=(1, 3))
    hp = p4 - ndimage.uniform_filter(p4, 9)
    texture = np.sqrt(np.maximum(ndimage.uniform_filter(hp * hp, 9), 0))[k // 2::k, k // 2::k][:H, :W]

    # the 5 m slope map the site panel reads (TerrainView.slopeAt), sampled at each grid cell's centre:
    # a stop must also look walkable there, not just on the coarser routing grid
    det = m.get("detail", {})
    sf = det.get("slope") or m["slope"]
    fp = np.asarray(Image.open(os.path.join(d, sf)).convert("L"), np.float64) * m.get("slopeScale", 0.25)
    fy = ((np.arange(H) + 0.5) / H * fp.shape[0]).astype(int)
    fx = ((np.arange(W) + 0.5) / W * fp.shape[1]).astype(int)
    fine = fp[np.ix_(fy, fx)]

    valid = np.isfinite(h)
    walk = valid & (s <= WALK_SLOPE)
    walk = ndimage.binary_opening(walk, iterations=1)  # drop one-cell slivers
    yy, xx = np.mgrid[0:H, 0:W]
    edge_px = int(EDGE_M / cell)
    inner = (yy >= edge_px) & (yy < H - edge_px) & (xx >= edge_px) & (xx < W - edge_px)
    stop_px = int(250 / cell)
    inner_stop = (yy >= stop_px) & (yy < H - stop_px) & (xx >= stop_px) & (xx < W - stop_px)
    flat = ndimage.maximum_filter(np.where(valid, s, 90), size=5) <= FLAT_SLOPE

    # near-black in the average mosaic = rarely or never lit
    dark = valid & (bright <= max(12.0, np.percentile(bright[valid], 2)))
    dark = ndimage.binary_opening(dark, iterations=2)  # ignore speckle; keep real shadowed areas
    near_dark = walk & ndimage.binary_dilation(dark, iterations=4) & ~dark

    cand = flat & inner & walk & (fine <= FLAT_SLOPE + 1)
    if not cand.any():
        return m, None, "no flat walkable pad found"
    # where the site is centred (where the 3D view opens) counts too: the walk should be in view
    rc = np.hypot(yy - H / 2, xx - W / 2) / (H / 2)
    score = rank(bright, valid) + 0.6 * rank(h, valid) + 1.2 * (1 - np.clip(rc, 0, 1))
    # prefer pads with a shadow edge a short walk away (straight line 0.5-1.8 km)
    if near_dark.any():
        dd = ndimage.distance_transform_edt(~near_dark) * cell
        score = score + np.where((dd >= 500) & (dd <= 1800), 0.5, 0.0)
    best = None
    for i in np.argsort(-np.where(cand, score, -np.inf), axis=None)[:40]:
        y, x = np.unravel_index(i, (H, W))
        dist = walk_dist(walk, (y, x), cell, WALK_M * 1.3)
        reach = np.isfinite(dist) & (dist <= WALK_M) & inner_stop & (fine <= WALK_SLOPE)
        if reach.sum() * cell * cell < 1.0e6:  # needs about 1 km2 of walkable ground around it
            continue
        best = (y, x, dist, reach)
        break
    if best is None:
        return m, None, "no lander pad with enough walkable ground around it"
    ly, lx, dist, reach = best
    stops = [{"kind": "lander", "name": "Lander (suggested)", "row": int(ly), "col": int(lx),
              "why": "Flattest bright high ground nearby: under 5° over ~80 m, often sunlit in the LROC average mosaic"}]

    def far_enough(y, x):
        return all(math.hypot((y - t["row"]) * cell, (x - t["col"]) * cell) >= MIN_SEP_M for t in stops)

    def pick(kind, name, why, value, mask):
        order = np.argsort(-np.where(mask, value, -np.inf), axis=None)
        for i in order[:20000]:
            y, x = np.unravel_index(i, (H, W))
            if not mask[y, x]:
                break
            if far_enough(y, x):
                stops.append({"kind": kind, "name": name, "row": int(y), "col": int(x), "why": why})
                return True
        return False

    if np.nanmax(np.where(reach, h, np.nan)) > h[ly, lx] + 15:  # skip if the lander already sits highest
        pick("high", "High point", "Highest ground within a 2 km walk: the Sun and Earth stay in view longest",
             h, reach & (h > h[ly, lx] + 15))
    if (near_dark & reach).any():
        pick("shadow", "Shadow edge", "Beside ground that stays near-black in the LROC average mosaic, likely permanently shadowed: a cold trap that may hold water ice",
             -dist, near_dark & reach)
    pick("rough", "Rough ground", "Most textured walkable ground in the photo: boulders or fresh crater ejecta, a rock-sampling target",
         texture, reach & (bright > np.percentile(bright[valid], 20)))

    # visit order: nearest neighbour by straight line from the lander, then back (planner returns to start)
    tour, rest = [stops[0]], stops[1:]
    while rest:
        a = tour[-1]
        nxt = min(rest, key=lambda t: math.hypot(t["row"] - a["row"], t["col"] - a["col"]))
        tour.append(nxt); rest.remove(nxt)
    for t in tour:
        t["walkFromLanderM"] = round(float(dist[t["row"], t["col"]]), 0)
        t["elevationM"] = round(float(h[t["row"], t["col"]]), 1)
        t["slopeDeg"] = round(float(fine[t["row"], t["col"]]), 1)  # as the panel shows it
    eva = {
        "label": "Suggested EVA",
        "note": "Picked by Aero Atlas from NASA data (LOLA terrain, LROC photo mosaic). Nobody has walked here yet: this is an Artemis III candidate region, not a historical traverse.",
        "method": f"Picked automatically (scripts/build_moon_evas.py) from the LOLA 5 m DEM on this {cell:g} m grid and the LROC NAC average mosaic: walkable = slope <= {WALK_SLOPE:g}°, stops within a {WALK_M / 1000:g} km walk of the lander.",
        "walkSlopeDeg": WALK_SLOPE, "radiusM": WALK_M,
        "stops": tour,
    }
    return m, eva, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sites", nargs="*")
    a = ap.parse_args()
    sites = a.sites or sorted(x for x in os.listdir(MOON) if x.startswith("lola-") and os.path.isdir(os.path.join(MOON, x)))
    for site in sites:
        m, eva, err = plan(site)
        if err:
            print(f"{site}: skipped ({err})")
            continue
        m["suggestedEva"] = eva
        json.dump(m, open(os.path.join(MOON, site, "terrain.json"), "w"), indent=1)
        print(site)
        for t in eva["stops"]:
            print(f"   {t['name']:<20} row {t['row']:4d} col {t['col']:4d}  walk {t['walkFromLanderM']:6.0f} m  elev {t['elevationM']:7.1f} m  slope {t['slopeDeg']:4.1f}°")


if __name__ == "__main__":
    sys.exit(main())
