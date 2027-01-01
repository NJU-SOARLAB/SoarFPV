"""Fetch exact, unmodified Poly Haven CC0 texture and sky variants."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import sys
import requests

TERRAIN = "aerial_grass_rock aerial_rocks_02 rock_face grass_ground red_sand sandstone_cracks snow_field_aerial coast_sand_01 dirt_aerial_02 rock_face_03".split()
ARCHITECTURE = "hangar_concrete_floor concrete_wall_004 asphalt_02 corrugated_iron_02 metal_plate".split()
SKIES = "kloofendal_48d_partly_cloudy_puresky qwantani_sunset_puresky qwantani_late_afternoon_puresky qwantani_moonrise_puresky".split()
HEADERS = {"User-Agent": "SoarFPV/0.1 (https://github.com/NJU-SOARLAB/SoarFPV)"}


def fetch(key):
    sky = key in SKIES
    variants = {"hdri": ""} if sky else {"Diffuse": ""}
    if key in ["red_sand", "sandstone_cracks", "grass_ground", "rock_face", "rock_face_03", "coast_sand_01"]:
        variants["nor_gl"] = "-normal"
    if key in ARCHITECTURE:
        variants.update({"nor_gl": "-normal", "Rough": "-rough"})
    directory = Path("public/sky") if sky else Path("build/source-textures")
    directory.mkdir(exist_ok=True, parents=True)
    ext = "hdr" if sky else "jpg"
    data = None
    for category, suffix in variants.items():
        dest = directory / (key + suffix + "." + ext)
        if dest.exists():
            continue
        if data is None:
            r = requests.get("https://api.polyhaven.com/files/" + key, headers=HEADERS, timeout=40)
            r.raise_for_status()
            data = r.json()
        category = next((n for n in data if n.lower() == category.lower()), category)
        f = data[category]["2k" if sky else "1k"][ext]
        r = requests.get(f["url"], headers=HEADERS, timeout=120)
        r.raise_for_status()
        if hashlib.md5(r.content, usedforsecurity=False).hexdigest() != f["md5"]:
            raise ValueError("Invalid asset transfer " + str(dest))
        dest.write_bytes(r.content)
        print(dest, len(r.content), flush=True)


if __name__ == "__main__":
    keys = sys.argv[1:] or TERRAIN + ARCHITECTURE + SKIES
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(fetch, keys))
