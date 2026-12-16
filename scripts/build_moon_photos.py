"""Real LROC NAC photographs for the Moon south-pole sites.

Source: LROC NAC controlled 1 m/px south pole *average* mosaic (NAC_POLE_SOUTH_CM_AVG), NASA PDS.
Each pixel averages many NAC frames taken under different sun angles, so most polar shadows are
filled; ground that never sees the Sun stays black. The mosaic is in the same polar stereographic
projection (centre 90S 0E, R = 1737400 m) as the LOLA 5 m site DEMs, so no reprojection is needed:
the photo is cut on exactly the site's projected bounds.

The mosaic tiles are 3-7 GB each. Every .PYR.TIF carries reduced copies as extra TIFF pages
(page 2 = 2 m/px, page 3 = 4 m/px), so this script streams only the 2 m/px blocks under each site
over HTTP range requests (about 70-110 MB per site) instead of downloading tiles. The pages are
uncompressed 256 x 256 blocks stored row by row, so each block row of a site is one contiguous byte
range: it is fetched as a single request, a dozen at a time (GDAL's block-by-block reads managed
about 0.3 MB/s).

Writes, per site in public/data/moon/<site>/:
  photo_hi.jpg  native 2 m/px (capped at 8192 px)    photo_4k.jpg  4096 px
and adds detail.photo to terrain.json. Display contrast is stretched per site (recorded in the JSON);
pixel values are not calibrated reflectance.

Usage: python scripts/build_moon_photos.py [--sites lola-site04-shackleton-rim ...] [--level 2]
"""
import argparse, json, math, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".TIF")
os.environ.setdefault("GDAL_HTTP_MERGE_CONSECUTIVE_RANGES", "YES")
os.environ.setdefault("GDAL_HTTP_MULTIPLEX", "YES")
os.environ.setdefault("GDAL_HTTP_MAX_RETRY", "6")
os.environ.setdefault("GDAL_HTTP_RETRY_DELAY", "3")
os.environ.setdefault("VSI_CACHE", "TRUE")
os.environ.setdefault("VSI_CACHE_SIZE", "268435456")
import rasterio
import rasterio.errors

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOON = os.path.join(ROOT, "public", "data", "moon")
BASE = ("https://pds.mcp.nasa.gov/data/store/img/lunar_reconnaissance_orbiter/pds4/lroc/lro-l-lroc-5-rdr/"
        "LROLRC_2001/EXTRAS/BROWSE/NAC_POLE/NAC_POLE_SOUTH_CM_AVG/")
PRODUCT = "NAC_POLE_SOUTH_CM_AVG"
# the 40 tiles: latitude bands 84-85.5, 85.5-87, 87-88.5, 88.5-90 S (centre lat/lon in 1/10 degree)
TILES = ([f"P848S{l:04d}" for l in range(112, 3600, 225)] + [f"P863S{l:04d}" for l in range(150, 3600, 300)]
         + [f"P878S{l:04d}" for l in range(225, 3600, 450)] + [f"P892S{l:04d}" for l in range(450, 3600, 900)])
MAX_PX = 8192
CACHE = os.path.join(ROOT, "Moon global", "lroc_tile_bounds.json")


def tile_url(t, vsi=True):
    return f"{'/vsicurl/' if vsi else ''}{BASE}{PRODUCT}_{t}.PYR.TIF"


def get_range(url, a, b, tries=6):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"Range": f"bytes={a}-{b}", "User-Agent": "aero-atlas-data-build"})
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            if len(data) == b - a + 1:
                return data
            raise IOError(f"short read {len(data)} of {b - a + 1}")
        except Exception as e:
            if i == tries - 1:
                raise
            time.sleep(2 + 3 * i)


def read_window(t, level, c0, r0, w, h):
    """Pixels [r0:r0+h, c0:c0+w] of TIFF page `level`, one HTTP range per block row."""
    B = 256
    with open_ds(f"GTIFF_DIR:{level}:{tile_url(t)}") as d:
        assert d.block_shapes[0] == (B, B) and d.dtypes[0] == "uint8" and d.compression is None, (t, d.block_shapes, d.compression)
        nbx = math.ceil(d.width / B)
        off = lambda x, y: int(d.get_tag_item(f"BLOCK_OFFSET_{x}_{y}", "TIFF", bidx=1))
        base = off(0, 0)
        bx0, by0, bx1, by1 = c0 // B, r0 // B, (c0 + w - 1) // B, (r0 + h - 1) // B
        for x, y in ((bx1, by1), (bx0, by1), (bx1, by0)):  # the layout must be regular: check it
            assert off(x, y) == base + (y * nbx + x) * B * B, (t, x, y)
    url, nb = tile_url(t, False), bx1 - bx0 + 1

    def row(y):
        a = base + (y * nbx + bx0) * B * B
        return np.frombuffer(get_range(url, a, a + nb * B * B - 1), np.uint8).reshape(nb, B, B).transpose(1, 0, 2).reshape(B, nb * B)

    with ThreadPoolExecutor(12) as ex:
        rows = list(ex.map(row, range(by0, by1 + 1)))
    big = np.vstack(rows)
    return big[r0 - by0 * B:r0 - by0 * B + h, c0 - bx0 * B:c0 - bx0 * B + w]


def open_ds(path, tries=5):
    for i in range(tries):
        try:
            return rasterio.open(path)
        except rasterio.errors.RasterioIOError:
            if i == tries - 1:
                raise
            time.sleep(3 + 4 * i)


def tile_bounds():
    """Projected bounds of every tile (headers only, cached)."""
    if os.path.exists(CACHE):
        return json.load(open(CACHE))
    out = {}
    for t in TILES:
        with open_ds(tile_url(t)) as d:
            if d.transform.is_identity and t.startswith("P892"):
                # P892S1350 ships without georeferencing. The four pole tiles are the four quadrants
                # around the pole (x = rho sin(lon), y = rho cos(lon)); its pixel rows run north-up
                # like the others (checked: its edge matches P892S2250 across x = 0, r = 0.87).
                lon = math.radians(int(t[5:]) / 10)
                sx, sy = (1 if math.sin(lon) > 0 else -1), (1 if math.cos(lon) > 0 else -1)
                out[t] = [min(0, sx * d.width), min(0, sy * d.height), max(0, sx * d.width), max(0, sy * d.height)]
                continue
            assert d.crs and "stere" in d.crs.to_proj4() and abs(d.res[0] - 1) < 1e-6, (t, d.crs, d.res)
            assert d.transform.e < 0 and d.bounds.top > d.bounds.bottom, (t, d.transform)
            out[t] = [d.bounds.left, d.bounds.bottom, d.bounds.right, d.bounds.top]
        print("  header", t, out[t], flush=True)
    os.makedirs(os.path.dirname(CACHE), exist_ok=True)
    json.dump(out, open(CACHE, "w"))
    return out


def fetch(site_dir, bounds, level):
    man = json.load(open(os.path.join(site_dir, "terrain.json")))
    b = man["bounds"]
    x0, y0, x1, y1 = b["x0"], b["y0"], b["x1"], b["y1"]
    res = 2.0 ** (level - 1)
    W, H = int(round((x1 - x0) / res)), int(round((y1 - y0) / res))
    out = np.zeros((H, W), np.uint8)
    used = []
    for t, (l, bo, r, tp) in bounds.items():
        ix0, ix1, iy0, iy1 = max(x0, l), min(x1, r), max(y0, bo), min(y1, tp)
        if ix0 >= ix1 or iy0 >= iy1:
            continue
        with open_ds(f"GTIFF_DIR:{level}:{tile_url(t)}") as d:
            assert abs(d.width * res - (r - l)) <= res * 2, (t, d.width, res)
            tw, th = d.width, d.height
        c0, c1 = int(round((ix0 - l) / res)), min(tw, int(round((ix1 - l) / res)))
        r0, r1 = int(round((tp - iy1) / res)), min(th, int(round((tp - iy0) / res)))
        t0 = time.time()
        a = read_window(t, level, c0, r0, c1 - c0, r1 - r0)
        oc, orow = int(round((ix0 - x0) / res)), int(round((y1 - iy1) / res))
        dst = out[orow:orow + a.shape[0], oc:oc + a.shape[1]]
        dst[:] = np.where(dst == 0, a[:dst.shape[0], :dst.shape[1]], dst)
        used.append(t)
        print(f"    {t}: {a.shape[1]}x{a.shape[0]} px in {time.time() - t0:.0f}s ({a.nbytes / 1e6 / max(time.time() - t0, 1e-3):.1f} MB/s)", flush=True)
    return man, out, res, used


def save(site_dir, man, img, res, used):
    valid = img > 0
    cover = float(valid.mean())
    lo, hi = (np.percentile(img[valid], [0.5, 99.7]) if valid.any() else (0, 255))
    st = np.clip((img.astype(np.float32) - lo) / max(hi - lo, 1) * 255, 0, 255).astype(np.uint8)
    st[~valid] = 0
    im = Image.fromarray(st, "L")
    n = max(im.size)
    hi_im = im if n <= MAX_PX else im.resize((MAX_PX, MAX_PX), Image.LANCZOS)
    hi_im.save(os.path.join(site_dir, "photo_hi.jpg"), quality=86, optimize=True, progressive=True)
    im.resize((4096, 4096), Image.LANCZOS).save(os.path.join(site_dir, "photo_4k.jpg"), quality=88, optimize=True, progressive=True)
    span = man["bounds"]["x1"] - man["bounds"]["x0"]
    man.setdefault("detail", {})["photo"] = {
        "files": {"hi": "photo_hi.jpg", "4k": "photo_4k.jpg"},
        "px": hi_im.size[0], "cellSizeM": round(span / hi_im.size[0], 3), "sourceCellSizeM": res,
        "coverage": round(cover, 4),
        "product": f"LROC NAC {PRODUCT} (controlled 1 m/px south pole average mosaic), read at {res:g} m/px",
        "tiles": used, "source": BASE,
        "credit": "NASA/GSFC/Arizona State University (LROC); mosaic: Archinal et al. 2023, LPSC 54 #2333",
        "stretch": [float(lo), float(hi)],
        "note": "real photograph (average of many NAC frames); contrast stretched for display, not calibrated reflectance",
    }
    json.dump(man, open(os.path.join(site_dir, "terrain.json"), "w"), indent=1)
    sz = sum(os.path.getsize(os.path.join(site_dir, f)) for f in ("photo_hi.jpg", "photo_4k.jpg")) / 1e6
    print(f"  wrote photo_hi {hi_im.size[0]} px ({span / hi_im.size[0]:.2f} m/px) + photo_4k · {sz:.1f} MB · coverage {cover * 100:.1f}% · stretch {lo:.0f}-{hi:.0f}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sites", nargs="*")
    ap.add_argument("--level", type=int, default=2, help="TIFF page: 1 = 1 m, 2 = 2 m, 3 = 4 m per pixel")
    a = ap.parse_args()
    sites = a.sites or sorted(d for d in os.listdir(MOON) if d.startswith("lola-") and os.path.isdir(os.path.join(MOON, d)))
    print("reading tile headers", flush=True)
    bounds = tile_bounds()
    for s in sites:
        print(s, flush=True)
        t0 = time.time()
        man, img, res, used = fetch(os.path.join(MOON, s), bounds, a.level)
        if not used:
            print("  no LROC tile covers this site", flush=True)
            continue
        save(os.path.join(MOON, s), man, img, res, used)
        print(f"  {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    sys.exit(main())
