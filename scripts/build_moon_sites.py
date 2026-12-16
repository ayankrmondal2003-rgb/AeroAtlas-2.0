#!/usr/bin/env python3
"""
Bake every downloaded LOLA 5 m/px south-pole site DEM into the app (Moon world).

The site DEMs come from NASA GSFC PGDA product 78 ("LOLA 5 m/pixel south pole site
DEMs", Barker et al.). Download the *_final_adj_5mpp_surf.tif files you want from
https://pgda.gsfc.nasa.gov/products/78 into one folder, then run:

    python scripts/build_moon_sites.py --dir "Moon dataset"

Each file becomes public/data/moon/<id>/ (heightmap, normal map, slope, shaded relief,
terrain.json) and is listed in public/data/moon/index.json. Only these real DEM
footprints are explorable: nothing outside them is drawn or invented.
"""
import argparse
import glob
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

# Site names as listed on the PGDA product 78 page.
KNOWN = {
    "Site01": ("lola-site01-connecting-ridge", "Connecting Ridge (LOLA Site 01)"),
    "Site04": ("lola-site04-shackleton-rim", "Shackleton rim (LOLA Site 04)"),
    "Site06": ("lola-site06-nobile-rim-1", "Nobile rim 1 (LOLA Site 06)"),
    "Site07": ("lola-site07", "LOLA Site 07"),
    "Site11": ("lola-site11-de-gerlache-rim", "de Gerlache rim (LOLA Site 11)"),
}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", default="Moon dataset", help="folder with *_final_adj_5mpp_surf.tif files")
    ap.add_argument("--out-px", type=int, default=1024, help="height grid (3D mesh + route planner) cells")
    ap.add_argument("--detail-px", type=int, default=-1, help="normal / slope / albedo map size for the 3D view (-1 = native 5 m)")
    a = ap.parse_args()
    files = sorted(glob.glob(os.path.join(a.dir, "*_final_adj_5mpp_surf.tif")))
    if not files:
        sys.exit(f"no *_final_adj_5mpp_surf.tif files in {a.dir!r}")
    for f in files:
        stem = os.path.basename(f).split("_")[0]
        rid, name = KNOWN.get(stem, (f"lola-{stem.lower()}", f"LOLA {stem}"))
        print(f"== {stem} -> {rid}")
        with_size = None
        try:
            import rasterio
            with rasterio.open(f) as src:
                with_size = (src.bounds.right - src.bounds.left) / 1000.0
        except ImportError:
            sys.exit("This script needs rasterio: pip install rasterio numpy pillow")
        cmd = [sys.executable, os.path.join(HERE, "build_lunar_data.py"),
               "--dem", f, "--region-id", rid, "--name", name,
               "--size-km", f"{with_size:.3f}", "--out-px", str(a.out_px), "--detail-px", str(a.detail_px),
               "--source-url", f"https://pgda.gsfc.nasa.gov/data/LOLA_5mpp/{stem}/{os.path.basename(f)}",
               "--product-id", f"LOLA 5 m/px south pole site DEM {stem} (PGDA product 78)",
               "--attribution", "NASA GSFC PGDA / LRO LOLA Science Team (Barker et al.)"]
        subprocess.run(cmd, check=True)


if __name__ == "__main__":
    main()
