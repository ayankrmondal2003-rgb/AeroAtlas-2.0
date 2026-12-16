#!/usr/bin/env python3
"""
Bake the lunar globe textures from NASA SVS "CGI Moon Kit" (https://svs.gsfc.nasa.gov/4720/).

Download into one folder (default "Moon global/"); the larger files are used when present:
    lroc_color_poles_16k.tif  (or _4k)  LROC WAC colour, 16384x8192, west edge -180
    ldem_64_uint.tif     (or ldem_16_uint.tif)  LOLA elevation, 64 px/deg, uint16 half-metres
                                         above 1727.4 km (+10 km offset, so all values are positive)

Writes public/data/moon/globe/:
    color_8k/4k/2k.jpg           colour (SVS: "optimized for aesthetics, not science")
    normal_8k/4k.jpg             relief normal map from LOLA (R = east, G = north, B = up)
    topo_4k.jpg                  hypsometric elevation layer
    elev.png                     1024x512 elevation grid for readouts, (m + 32768) as R*256+G
    globe.json                   sources, units, ranges

Usage:  python scripts/build_moon_globe.py --dir "Moon global"
"""
import argparse
import datetime
import json
import math
import os
import sys

import numpy as np
from PIL import Image

try:
    import rasterio
    from rasterio.enums import Resampling
except ImportError:  # pragma: no cover
    sys.exit("This script needs rasterio: pip install rasterio numpy pillow")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data", "moon", "globe")
R_MOON = 1737400.0
SVS = "https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/"
CAP_LAT = -75.0   # south polar cap edge
CAP_PX = 2048     # ~446 m per pixel: about the 64 px/deg LOLA spacing
TOPO = [(0.00, (13, 54, 107)), (0.20, (24, 79, 149)), (0.40, (42, 120, 214)),
        (0.60, (85, 152, 231)), (0.80, (158, 197, 244)), (1.00, (238, 246, 255))]


def ramp(t):
    t = np.clip(t, 0, 1)
    xs = [s for s, _ in TOPO]
    return np.dstack([np.interp(t, xs, [c[i] for _, c in TOPO]) for i in range(3)]) / 255.0


def save_rgb(a01, name, q=88):
    img = Image.fromarray((np.clip(a01, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB")
    img.save(os.path.join(OUT, name), quality=q, subsampling=0 if q >= 90 else 2, optimize=True, progressive=True)
    print("wrote", name, img.size, f"{os.path.getsize(os.path.join(OUT, name)) / 1e6:.2f} MB")


def read_quiet(path, **kw):
    import warnings
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # the SVS TIFFs carry no georeferencing: they are plain equirectangular grids
        with rasterio.open(path) as d:
            return d.read(**kw)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", default="Moon global")
    a = ap.parse_args()
    pick = lambda *names: next((os.path.join(a.dir, n) for n in names if os.path.exists(os.path.join(a.dir, n))), None)
    cpath = pick("lroc_color_poles_16k.tif", "lroc_color_poles_8k.tif", "lroc_color_poles_4k.tif")
    epath = pick("ldem_64_uint.tif", "ldem_16_uint.tif")
    if not cpath or not epath:
        sys.exit(f"missing colour or elevation TIFF in {a.dir}: download from {SVS}")
    hi_res = "16k" in cpath or "8k" in cpath
    epx = 64 if "ldem_64" in epath else 16
    print("colour:", os.path.basename(cpath), "elevation:", os.path.basename(epath))
    os.makedirs(OUT, exist_ok=True)

    # colour: decimated reads keep memory sane (the 16k TIFF is 400 MB uncompressed)
    color_files = {}
    if hi_res:
        c8 = read_quiet(cpath, out_shape=(3, 4096, 8192), resampling=Resampling.average).transpose(1, 2, 0)
        save_rgb(c8 / 255.0, "color_8k.jpg", 88)
        color_files["8k"] = "color_8k.jpg"
        col = np.asarray(Image.fromarray(c8).resize((4096, 2048), Image.LANCZOS))
        del c8
    else:
        col = read_quiet(cpath).transpose(1, 2, 0)
    if col.shape[:2] != (2048, 4096):
        sys.exit(f"unexpected colour size {col.shape}")
    save_rgb(col / 255.0, "color_4k.jpg", 88)
    save_rgb(np.asarray(Image.fromarray(col).resize((2048, 1024), Image.LANCZOS)) / 255.0, "color_2k.jpg", 88)
    color_files.update({"4k": "color_4k.jpg", "2k": "color_2k.jpg"})

    # relief exaggeration for the shading only: tuned at 4k (2.7 km/px) and eased off for finer
    # maps, whose gradients come out steeper, so every level reads with similar contrast
    def exag(px_m):
        return 10.0 * (px_m / 2667.0) ** 0.5

    def normals(hh):
        H, W = hh.shape
        la = np.radians(90 - (np.arange(H) + 0.5) * 180 / H)[:, None]
        dyy = R_MOON * math.pi / H
        dxx = np.maximum(R_MOON * np.cos(la) * 2 * math.pi / W, dyy * 0.2)
        gyy = np.gradient(hh, dyy, axis=0)
        gxx = (np.roll(hh, -1, axis=1) - np.roll(hh, 1, axis=1)) / 2.0 / dxx  # wraps across the dateline
        ex = exag(dyy)
        nx_, ny_, nz_ = -gxx * ex, gyy * ex, np.ones_like(hh)
        nn = np.sqrt(nx_ * nx_ + ny_ * ny_ + nz_ * nz_)
        return nx_ / nn, ny_ / nn, nz_ / nn

    normal_files = {}
    if epx == 64:
        h8 = read_quiet(epath, indexes=1, out_shape=(4096, 8192), resampling=Resampling.average).astype(np.float32) / 2.0 - 10000.0
        save_rgb(np.dstack(normals(h8)) * 0.5 + 0.5, "normal_8k.jpg", 72)
        normal_files["8k"] = "normal_8k.jpg"
        h = h8.reshape(2048, 2, 4096, 2).mean(axis=(1, 3)).astype(np.float64)
        del h8
    else:
        raw = read_quiet(epath, indexes=1, out_shape=(2048, 4096), resampling=Resampling.average).astype(np.float64)
        h = raw / 2.0 - 10000.0  # half-metres above 1727.4 km -> metres relative to the 1737.4 km sphere
    lo, hi = float(h.min()), float(h.max())
    print(f"elevation {lo:.0f} .. {hi:.0f} m")
    nx, ny, nz = normals(h)
    n = np.ones_like(h)
    save_rgb(np.dstack([nx, ny, nz]) * 0.5 + 0.5, "normal_4k.jpg", 85)
    normal_files["4k"] = "normal_4k.jpg"

    hs = np.clip((nx * -0.5 + ny * 0.5 + nz * 0.7) / n, 0, 1)
    t = (h - lo) / (hi - lo)
    save_rgb(ramp(t) * (0.55 + 0.6 * hs[..., None]), "topo_4k.jpg", 86)

    small = h.reshape(512, 4, 1024, 4).mean(axis=(1, 3)).round().astype(np.int32) + 32768
    q = np.clip(small, 0, 65535).astype(np.uint16)
    Image.fromarray(np.dstack([(q >> 8) & 255, q & 255, np.zeros_like(q)]).astype(np.uint8), "RGB").save(
        os.path.join(OUT, "elev.png"), optimize=True)
    print("wrote elev.png (1024, 512)")

    # ---- south polar cap (polar stereographic): the equirectangular maps pinch and smear at
    # the pole, which is exactly where the explorable regions are, so the globe blends in
    # this reprojection south of CAP_LAT
    from scipy.ndimage import map_coordinates
    rho_max = 2 * R_MOON * math.tan(math.radians(90 + CAP_LAT) / 2)
    N = CAP_PX
    gx_, gy_ = np.meshgrid((np.arange(N) + 0.5) / N * 2 * rho_max - rho_max, rho_max - (np.arange(N) + 0.5) / N * 2 * rho_max)
    rho = np.hypot(gx_, gy_)
    clat = -90 + np.degrees(2 * np.arctan(rho / (2 * R_MOON)))
    clon = np.degrees(np.arctan2(gx_, gy_))

    def sample(img, lat, lon, order=1):
        H, W = img.shape[:2]
        r = (90 - lat) / 180 * H - 0.5
        c = ((lon + 180) / 360 * W - 0.5) % W
        if img.ndim == 2:
            return map_coordinates(img, [r, c], order=order, mode="grid-wrap")
        return np.dstack([map_coordinates(img[..., k], [r, c], order=order, mode="grid-wrap") for k in range(img.shape[2])])

    def south_rows(path, bands):
        """Native-resolution rows south of the cap edge, padded back to a full-height grid index."""
        with rasterio.open(path) as d:
            H, W = d.height, d.width
            r0 = int((90 - (CAP_LAT - 2)) / 180 * H)
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                arr = d.read(bands, window=rasterio.windows.Window(0, r0, W, H - r0))
        return arr, r0, H

    def sample_rows(arr, r0, H, lat, lon):
        W = arr.shape[-1]
        r = (90 - lat) / 180 * H - 0.5 - r0
        c = ((lon + 180) / 360 * W - 0.5) % W
        return map_coordinates(arr, [r, c], order=1, mode="nearest")

    carr, cr0, cH = south_rows(cpath, [1, 2, 3])
    cap_col = np.dstack([sample_rows(carr[k].astype(np.float32) / 255.0, cr0, cH, clat, clon) for k in range(3)])
    del carr
    save_rgb(cap_col, "south_cap_color.jpg", 88)
    earr, er0, eH = south_rows(epath, 1)
    ch = sample_rows(earr.astype(np.float32) / 2.0 - 10000.0, er0, eH, clat, clon).astype(np.float64)
    del earr
    cell = 2 * rho_max / N
    ex = exag(cell)
    dgy, dgx = np.gradient(ch, cell, cell)  # rows run grid +y -> -y
    ggx, ggy = dgx, -dgy                     # d/dx, d/dy in grid metres
    lam = np.radians(clon)
    # grid gradient -> local east / north (moving away from the south pole is north)
    ge = ggx * np.cos(lam) - ggy * np.sin(lam)
    gn = ggx * np.sin(lam) + ggy * np.cos(lam)
    cnx, cny, cnz = -ge * ex, -gn * ex, np.ones_like(ch)
    cn = np.sqrt(cnx * cnx + cny * cny + cnz * cnz)
    save_rgb(np.dstack([cnx / cn, cny / cn, cnz / cn]) * 0.5 + 0.5, "south_cap_normal.jpg", 88)
    chs = np.clip((cnx * -0.5 + cny * 0.5 + cnz * 0.7) / cn, 0, 1)
    save_rgb(ramp((ch - lo) / (hi - lo)) * (0.55 + 0.6 * chs[..., None]), "south_cap_topo.jpg", 86)

    # sanity: the deepest point should be in the South Pole-Aitken basin (far side, ~70S, ~170W)
    iy, ix = np.unravel_index(np.argmin(h), h.shape)
    deep = (90 - (iy + 0.5) * 180 / 2048, -180 + (ix + 0.5) * 360 / 4096)
    print(f"deepest point {deep[0]:.1f}, {deep[1]:.1f}")

    meta = {
        "body": "moon", "radiusKm": R_MOON / 1000,
        "projection": "equirectangular, west edge -180, north at top",
        "color": {"files": color_files, "source": SVS + os.path.basename(cpath),
                  "credit": "NASA's Scientific Visualization Studio · LRO LROC WAC (Arizona State University)",
                  "note": "Colour map optimised for appearance, not science (NASA SVS)"},
        "elevation": {"normal": "normal_4k.jpg", "normals": normal_files, "topo": "topo_4k.jpg", "grid": "elev.png", "gridWidth": 1024, "gridHeight": 512,
                      "gridOffset": 32768, "units": "m relative to a 1737.4 km sphere", "min": lo, "max": hi,
                      "source": SVS + os.path.basename(epath), "credit": "NASA's Scientific Visualization Studio · LRO LOLA",
                      "nativePxPerDeg": epx},
        "deepestPoint": {"lat": deep[0], "lon": deep[1]},
        "southCap": {"color": "south_cap_color.jpg", "normal": "south_cap_normal.jpg", "topo": "south_cap_topo.jpg",
                     "edgeLat": CAP_LAT, "rhoMaxKm": rho_max / 1000, "px": CAP_PX, "projection": "south polar stereographic, grid +y = lon 0, +x = 90E"},
        "builtAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    with open(os.path.join(OUT, "globe.json"), "w") as f:
        json.dump(meta, f, indent=1)
    print("wrote globe.json")


if __name__ == "__main__":
    main()
