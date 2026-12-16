#!/usr/bin/env python3
"""
AeroAtlas 2.0 lunar terrain pipeline
====================================

Crops ONE small south-polar region from a published LOLA DEM GeoTIFF (NASA GSFC PGDA
product 90 or the PDS LOLA archive) in its own polar-stereographic CRS, and bakes it into
the app's asset format under public/data/moon/<region-id>/:

    heightmap.png   16-bit heights packed as R*256+G (same as the Mars s_height.png)
    slope.png       8-bit slope, degrees * 4 (slopeScale 0.25, same as Mars)
    shade.png       elevation-shaded relief, clearly labelled as NOT imagery
    terrain.json    manifest: source URL, product id, attribution, CRS, bounds, vertical
                    units, native + output cell size, nodata, offset/scale, checksums

and lists the region in public/data/moon/index.json.

The DEM is NOT downloaded by this script: download the GeoTIFF yourself from the source
page, check its licence/attribution, then point --dem at the local file.

Usage
-----
    pip install rasterio numpy pillow
    python scripts/build_lunar_data.py \
        --dem path/to/LDEM_80S_20M.tif \
        --region-id shackleton-rim --name "Shackleton crater rim" \
        --center-x 0 --center-y 0 --size-km 12 --out-px 768 \
        --source-url https://pgda.gsfc.nasa.gov/products/90 \
        --product-id "LOLA 20 m/px south pole DEM (LDEM_80S_20M)" \
        --attribution "NASA GSFC / LOLA Science Team (Barker et al.)"

--center-x / --center-y are in the DEM's projected metres (polar stereographic; the south
pole is (0, 0) in the standard PGDA products). Use --center-lat/--center-lon instead to
convert from selenographic coordinates with the DEM's own CRS.
"""

import argparse
import datetime
import hashlib
import json
import math
import os
import sys

import numpy as np
from PIL import Image

try:
    import rasterio
    import rasterio.windows
    from rasterio.enums import Resampling
    from rasterio.warp import transform as warp_transform
except ImportError:  # pragma: no cover
    sys.exit("This script needs rasterio: pip install rasterio numpy pillow")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public", "data", "moon")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def hillshade(h, cell, az=315.0, alt=35.0):
    gy, gx = np.gradient(h, cell, cell)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    a, z = math.radians(az), math.radians(90 - alt)
    s = np.cos(z) * np.cos(slope) + np.sin(z) * np.sin(slope) * np.cos(a - aspect)
    return np.clip(s, 0, 1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dem", required=True, help="local LOLA DEM GeoTIFF, or an https:// URL to a cloud-optimized GeoTIFF (only the crop is read)")
    ap.add_argument("--region-id", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--center-x", type=float)
    ap.add_argument("--center-y", type=float)
    ap.add_argument("--center-lat", type=float)
    ap.add_argument("--center-lon", type=float)
    ap.add_argument("--size-km", type=float, default=10.0)
    ap.add_argument("--out-px", type=int, default=768, help="output grid width/height (cells)")
    ap.add_argument("--detail-px", type=int, default=0,
                    help="also write normal.jpg and a finer slope.png at this size for the 3D view (0 = off)")
    ap.add_argument("--source-url", required=True)
    ap.add_argument("--product-id", required=True)
    ap.add_argument("--attribution", required=True)
    ap.add_argument("--vertical-scale", type=float, default=1.0,
                    help="multiply raw DEM values to get metres (check the product label: some LOLA "
                         "products store km or need a scaling factor)")
    a = ap.parse_args()

    remote = a.dem.startswith(("http://", "https://"))
    with rasterio.open(a.dem) as src:
        if src.crs is None or not src.crs.is_projected:
            sys.exit("DEM must be in a projected CRS (e.g. polar stereographic, metres)")
        if (a.center_x is None or a.center_y is None) and (a.center_lat is None or a.center_lon is None):
            # default: centre of the file (handy for the 5 m site DEMs, which are already cropped)
            a.center_x = (src.bounds.left + src.bounds.right) / 2
            a.center_y = (src.bounds.bottom + src.bounds.top) / 2
            print(f"no centre given: using file centre x={a.center_x:.0f} y={a.center_y:.0f} m")
        elif a.center_x is None or a.center_y is None:
            geo = src.crs.to_dict()
            # selenographic lat/lon in the DEM's own body: derive the geographic CRS from it
            from rasterio.crs import CRS
            radius = geo.get("R") or geo.get("a") or 1737400.0
            gcs = CRS.from_proj4(f"+proj=longlat +R={radius} +no_defs")
            xs, ys = warp_transform(gcs, src.crs, [a.center_lon], [a.center_lat])
            a.center_x, a.center_y = xs[0], ys[0]
        half = a.size_km * 500.0
        x0, x1 = a.center_x - half, a.center_x + half
        y0, y1 = a.center_y - half, a.center_y + half
        win = rasterio.windows.from_bounds(x0, y0, x1, y1, src.transform).round_offsets().round_lengths()
        native = abs(src.transform.a)
        out = a.out_px
        data = src.read(1, window=win, out_shape=(out, out), resampling=Resampling.average, masked=True)
        detail = None
        if a.detail_px:
            if a.detail_px < 0:  # native resolution: no resampling at all
                detail = src.read(1, window=win, masked=True)
            else:
                detail = src.read(1, window=win, out_shape=(a.detail_px, a.detail_px), resampling=Resampling.average, masked=True)
        bounds = rasterio.windows.bounds(win, src.transform)
        crs_wkt = src.crs.to_wkt()
        crs_params = src.crs.to_dict()
        nodata = src.nodata
        # selenographic coordinates of the centre and corners, from the DEM's own CRS
        from rasterio.crs import CRS
        radius = crs_params.get("R") or crs_params.get("a") or 1737400.0
        gcs = CRS.from_proj4(f"+proj=longlat +R={radius} +no_defs")
        cx, cy = (bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2
        px = [cx, bounds[0], bounds[2], bounds[2], bounds[0]]
        py = [cy, bounds[3], bounds[3], bounds[1], bounds[1]]
        lons, lats = warp_transform(src.crs, gcs, px, py)
        geo = {"center": {"lat": lats[0], "lon": lons[0]},
               "corners": [{"lat": la, "lon": lo} for la, lo in zip(lats[1:], lons[1:])],
               "cornerOrder": "NW, NE, SE, SW (grid up = +y)"}

    h = data.astype("float64") * a.vertical_scale
    mask = np.ma.getmaskarray(h)
    if mask.all():
        sys.exit("Crop contains only nodata: check the centre coordinates")
    hv = h.filled(np.nan)
    cell = (bounds[2] - bounds[0]) / out
    if mask.any():
        print(f"warning: {mask.mean() * 100:.1f}% nodata cells; they are stored as 0 and marked impassable")

    lo, hi = float(np.nanmin(hv)), float(np.nanmax(hv))
    scale = (hi - lo) / 65534.0 if hi > lo else 1.0
    q = np.where(np.isnan(hv), 65535, np.round((hv - lo) / scale)).astype(np.uint16)  # 65535 = nodata

    d = os.path.join(OUT, a.region_id)
    os.makedirs(d, exist_ok=True)
    rgb = np.dstack([(q >> 8) & 255, q & 255, np.zeros_like(q)]).astype(np.uint8)
    Image.fromarray(rgb, "RGB").save(os.path.join(d, "heightmap.png"), optimize=True)

    filled = np.where(np.isnan(hv), lo, hv)
    gy, gx = np.gradient(filled, cell, cell)
    slope = np.degrees(np.arctan(np.hypot(gx, gy)))
    slope[np.isnan(hv)] = 63.75
    Image.fromarray(np.clip(slope * 4, 0, 255).astype(np.uint8), "L").save(os.path.join(d, "slope.png"), optimize=True)

    shade = (hillshade(filled, cell) * 255).astype(np.uint8)
    Image.fromarray(shade, "L").save(os.path.join(d, "shade.png"), optimize=True)

    written = ["heightmap.png", "slope.png", "shade.png"]
    detail_meta = None
    if detail is not None:
        dv = (detail.astype("float64") * a.vertical_scale).filled(np.nan)
        dv = np.where(np.isnan(dv), lo, dv)
        dpx = detail.shape[1]
        dcell = (bounds[2] - bounds[0]) / dpx
        gy, gx = np.gradient(dv, dcell, dcell)  # rows run grid-north -> grid-south
        dslope = np.degrees(np.arctan(np.hypot(gx, gy)))
        Image.fromarray(np.clip(dslope * 4, 0, 255).astype(np.uint8), "L").save(os.path.join(d, "slope.png"), optimize=True)
        # normal map, same convention as the Mars tiles: R = grid east, G = grid north, B = up
        nx, ny, nz = -gx, gy, np.ones_like(dv)
        n = np.sqrt(nx * nx + ny * ny + nz * nz)
        nm = np.dstack([nx / n, ny / n, nz / n]) * 0.5 + 0.5
        Image.fromarray((np.clip(nm, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB").save(
            os.path.join(d, "normal.jpg"), quality=90, subsampling=0, optimize=True, progressive=True)
        written.append("normal.jpg")
        # base colour: uniform regolith grey darkened by ambient occlusion computed from the same
        # DEM (pits and crater floors see less sky). Shading cue only: this is NOT imagery.
        from scipy.ndimage import gaussian_filter
        px60, px250 = max(1.0, 60 / dcell), max(1.0, 250 / dcell)
        cav = 0.65 * (gaussian_filter(dv, px60) - dv) + 0.35 * (gaussian_filter(dv, px250) - dv)
        ao = np.exp(-np.maximum(cav, 0) / 22.0) * 0.8 + 0.2
        ao = ao * (1 + 0.10 * np.tanh(np.maximum(-cav, 0) / 12.0))  # crests catch a little more sky
        grey = 158.0 / 255.0
        alb = np.clip(grey * ao, 0, 1)
        Image.fromarray((alb * 255 + 0.5).astype(np.uint8), "L").save(
            os.path.join(d, "albedo.jpg"), quality=90, optimize=True, progressive=True)
        written.append("albedo.jpg")
        detail_meta = {"width": dpx, "height": detail.shape[0], "cellSizeM": dcell,
                       "normal": "normal.jpg", "slope": "slope.png", "albedo": "albedo.jpg",
                       "albedoNote": "uniform regolith grey x ambient occlusion computed from the LOLA DEM; not imagery"}

    files = {f: sha256(os.path.join(d, f)) for f in written}
    manifest = {
        "regionId": a.region_id,
        "name": a.name,
        "body": "moon",
        "source": {"url": a.source_url, "productId": a.product_id, "attribution": a.attribution,
                   "file": a.dem if remote else os.path.basename(a.dem),
                   "sha256": None if remote else sha256(a.dem)},
        "crs": crs_wkt,
        "projection": {k: v for k, v in crs_params.items() if isinstance(v, (int, float, str))},
        "geo": geo,
        "detail": detail_meta,
        "bounds": {"x0": bounds[0], "y0": bounds[1], "x1": bounds[2], "y1": bounds[3], "units": "m (projected)"},
        "center": {"x": a.center_x, "y": a.center_y},
        "nativeCellSizeM": native,
        "cellSizeM": cell,
        "width": out, "height": out,
        "heightmap": "heightmap.png", "slope": "slope.png", "slopeScale": 0.25,
        "shade": "shade.png", "shadeNote": "Elevation-shaded relief computed from the DEM; not imagery",
        "elevation": {"offset": lo, "scale": scale, "units": "m", "verticalScaleApplied": a.vertical_scale,
                      "nodataValue": 65535, "sourceNodata": None if nodata is None or (isinstance(nodata, float) and math.isnan(nodata)) else nodata, "min": lo, "max": hi},
        "files": files,
        "builtAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    # keep LROC photos added by scripts/build_moon_photos.py: they are cut on the same bounds
    old = os.path.join(d, "terrain.json")
    if detail_meta is not None and os.path.exists(old):
        prev = (json.load(open(old)).get("detail") or {}).get("photo")
        if prev and all(os.path.exists(os.path.join(d, f)) for f in prev["files"].values()):
            detail_meta["photo"] = prev
    with open(os.path.join(d, "terrain.json"), "w") as f:
        json.dump(manifest, f, indent=1)

    idx_path = os.path.join(OUT, "index.json")
    idx = {"regions": []}
    if os.path.exists(idx_path):
        with open(idx_path) as f:
            idx = json.load(f)
    idx["regions"] = [r for r in idx.get("regions", []) if r["id"] != a.region_id]
    idx["regions"].append({"id": a.region_id, "name": a.name, "manifest": f"moon/{a.region_id}/terrain.json",
                           "center": geo["center"], "bounds": manifest["bounds"],
                           "sizeKm": round((bounds[2] - bounds[0]) / 1000, 3),
                           "elevationM": [round(lo, 1), round(hi, 1)], "has3d": detail_meta is not None})
    idx["regions"].sort(key=lambda r: r["id"])
    with open(idx_path, "w") as f:
        json.dump(idx, f, indent=1)
    print(f"wrote {d}: {out}x{out} cells at {cell:.1f} m (native {native:.1f} m), elevation {lo:.0f}..{hi:.0f} m")


if __name__ == "__main__":
    main()
