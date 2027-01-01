# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "rasterio", "requests", "affine"]
# ///
"""Reproject USDA 2024 NAIP RGB onto the same UTM grid as tools/dem.py.

Run from the repository root. The eight original COG tiles can be downloaded
once or supplied as <item ID>.tif files in the cache. No accounts or API keys
are needed for the game, which uses the checked-in 4096 x 4096 mosaics.
"""

import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio as rio
import requests
from affine import Affine
from rasterio.warp import reproject, Resampling

CATALOG = "https://planetarycomputer.microsoft.com/api"
SITES = {
    "sierra": (
        266800,
        4178250,
        np.pi / 2,
        "EPSG:26911",
        ["ca_m_3711920_nw_11_060_20240730", "ca_m_3711919_ne_11_060_20240729"],
    ),
    "canyon": (
        595650,
        4256400,
        0.416,
        "EPSG:26912",
        [
            "ut_m_3810934_sw_12_060_20240706",
            "ut_m_3810934_nw_12_060_20240706",
            "ut_m_3810933_se_12_060_20240706",
            "ut_m_3810933_ne_12_060_20240706",
            "ut_m_3810933_sw_12_060_20240703",
            "ut_m_3810933_nw_12_060_20240703",
        ],
    ),
}


def download(cache, key):
    output = cache / (key + ".tif")
    if output.exists():
        return output
    record = requests.get(CATALOG + "/stac/v1/collections/naip/items/" + key, timeout=30)
    record.raise_for_status()
    href = record.json()["assets"]["image"]["href"]
    grant = requests.get(CATALOG + "/sas/v1/sign", params={"href": href}, timeout=30)
    grant.raise_for_status()
    tmp = output.with_suffix(".part")
    try:
        with requests.get(grant.json()["href"], timeout=200, stream=True) as r:
            r.raise_for_status()
            with tmp.open("wb") as f:
                for block in r.iter_content(1024 * 1024):
                    f.write(block)
            if "Content-Length" in r.headers and tmp.stat().st_size != int(r.headers["Content-Length"]):
                raise IOError("Incomplete tile " + key)
    except requests.RequestException:
        # Keep the short-lived signed URL out of logs.
        raise IOError("Could not download aerial tile " + key) from None
    tmp.replace(output)
    return output


def mosaic(name, x, y, angle, crs, paths, dest):
    n = 4096
    transform = (
        Affine.translation(x, y)
        * Affine.rotation(angle * 180 / np.pi)
        * Affine.scale(5120 / n, -5120 / n)
        * Affine.translation(-n / 2, -n / 2)
    )
    rgb = np.zeros((3, n, n), np.uint8)
    for tile in paths:
        with rio.open(tile) as ds:
            reproject(
                rio.band(ds, [1, 2, 3]),
                rgb,
                dst_crs=crs,
                dst_transform=transform,
                init_dest_nodata=False,
                src_nodata=0,
                resampling=Resampling.bilinear,
                num_threads=4,
            )
    if np.sum(rgb.sum(axis=0) == 0) > n * n * 0.001:
        raise ValueError("Incomplete coverage for " + name)
    with rio.open(
        dest / (name + ".jpg"), "w", driver="JPEG", width=n, height=n, count=3, dtype="uint8", quality=91
    ) as out:
        out.write(rgb)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=Path("build/naip"))
    parser.add_argument("--out", type=Path, default=Path("build/source-textures"))
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    args.out.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(3) as pool:
        for name, (x, y, angle, crs, keys) in SITES.items():
            tiles = pool.map(lambda key: download(args.cache, key), keys)
            mosaic(name, x, y, angle, crs, tiles, args.out)
            print(name, "ready")
