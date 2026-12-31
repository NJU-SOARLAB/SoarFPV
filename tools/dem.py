# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "rasterio", "requests"]
# ///
"""Build the two public domain heightfields from USGS 3DEP 1 m tiles.
Run with uv run tools/dem.py --cache /path/to/temp-directory. See docs/assets.md.
"""

from pathlib import Path
import argparse
import gzip
import shutil
import numpy as np
import rasterio
import requests

BASE = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/"
TILES = {
    "ut": "UT_WestEast_B22/TIFF/USGS_1M_12_x59y426_UT_WestEast_B22.tif",
    "ca": "CA_YosemiteNP_2019_D19/TIFF/USGS_1M_11_x26y418_CA_YosemiteNP_2019_D19.tif",
    "north": "CA_YosemiteNP_2019_D19/TIFF/USGS_1M_11_x26y419_CA_YosemiteNP_2019_D19.tif",
}
OUT = Path(__file__).resolve().parent.parent / "public" / "dem"


def tile(cache, key):
    path = cache / Path(TILES[key]).name
    if not path.exists():
        with requests.get(BASE + TILES[key], stream=True, timeout=180) as r:
            r.raise_for_status()
            with path.with_suffix(".part").open("wb") as f:
                shutil.copyfileobj(r.raw, f)
        path.with_suffix(".part").rename(path)
    with rasterio.open(path) as ds:
        # Remove the 6 m overlap on each edge of this 10 km UTM tile.
        return ds.read(1, window=((6, 10006), (6, 10006)))


def make(name, dem, x0, y0, theta):
    # x0, y0 are offsets in metres from top left. Rotate runway down the valley.
    a = np.cos(theta)
    b = np.sin(theta)
    with gzip.GzipFile(OUT / (name + ".gz"), "wb", mtime=0) as f:
        for half, step in [(1024, 2.5), (512, 1)]:
            dx = np.arange(-half, half + 1) * step
            for dz in dx:
                x = (x0 + a * dx + b * dz).round().astype(int)
                y = (y0 - b * dx + a * dz).round().astype(int)
                assert x.min() >= 0 and y.min() >= 0 and x.max() < dem.shape[1] and y.max() < dem.shape[0]
                row = dem[y, x]
                assert (row > 0).all() and (row < 3276).all()
                raw = np.round(row * 20).astype("<u2")
                f.write(np.diff(raw, prepend=np.uint16(0)).tobytes())
    print(name, (OUT / (name + ".gz")).stat().st_size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, required=True)
    cache = parser.parse_args().cache
    cache.mkdir(exist_ok=True, parents=True)
    OUT.mkdir(exist_ok=True, parents=True)
    make("canyon", tile(cache, "ut"), 5650, 3600, 0.416)
    make("sierra", np.vstack([tile(cache, "north"), tile(cache, "ca")]), 6800, 11750, np.pi / 2)
