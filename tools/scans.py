"""Get and pack the CC0 models used by SoarFPV. Requires gltfpack and requests."""

import argparse
import hashlib
import json
from pathlib import Path
import subprocess

import requests

from materials import HEADERS

# Asset, runtime basename, target triangle count, texture limit, variant node.
SCANS = [
    ("wild_rooibos_bush", "scrub", 1720, 768, 1),
    ("dry_branches_medium_01", "twigs", 1120, 512, 2),
    ("sand_rocks_small_01", "gravel", 2260, 768, None),
    ("namaqualand_boulders_01", "duplex", 2850, 1024, 1),
    ("namaqualand_cliff_02", "fin", 5400, 1024, None),
    ("namaqualand_rocks_01", "talus", 1930, 768, 0),
    ("rock_moss_set_01", "lichen", 1560, 768, 0),
    ("shrub_sorrel_01", "sorrel", 345, 512, 1),
    ("tree_stump_02", "stump", 2940, 768, None),
    ("coastal_cliff_04", "escarpment", 5250, 1024, None),
    ("island_tree_01", "coastal", 24500, 768, None),
    ("island_tree_02", "coastal2", 20400, 768, None),
    ("exterior_aircon_unit", "cooler", 3900, 768, 1),
    ("fire_hydrant", "hydrant", 4800, 512, [5, 6, 7, 8, 9]),
    ("hanging_industrial_lamp", "pendant", 2200, 512, None),
    ("industrial_caged_sconce", "sconce", 1500, 512, 2),
    ("industrial_storage_cart", "cart", 4300, 768, None),
    ("modular_factory_facade", "factory-window", 2200, 1024, 40),
    ("modular_industrial_pipes_01", "valve", 2100, 512, 6),
    ("wooden_crate_01", "case", 3200, 1024, None),
    ("wooden_crate_02", "crate", 2100, 1024, None),
    ("industrial_pastic_container", "tank", 2400, 768, None),
    ("concrete_road_barrier_02", "barrier", 3200, 1024, None),
    ("industrial_wall_lamp", "lamp", 1750, 512, None),
    ("hand_truck", "dolly", 6200, 768, None),
    ("barrel_03", "barrel", 1300, 1024, None),
    ("shrub_03", "bush", 1850, 768, 1),
    ("grass_medium_01", "grass", 510, 768, 3),
    ("rock_face_01", "slab", 4500, 1024, None),
    ("rock_face_02", "granite", 4300, 1024, None),
    ("boulder_01", "stone", 1500, 1024, None),
    ("namaqualand_boulder_02", "sandstone", 1800, 1024, None),
    ("namaqualand_cliff_01", "mesa", 6500, 1024, None),
    ("coastal_cliff_01", "reef", 4600, 1024, None),
    ("dead_tree_trunk", "log", 3100, 768, None),
    ("street_lamp_01", "street", 2400, 512, None),
    ("fir_tree_01", "fir", 17000, 768, 2),
    ("pine_tree_01", "pine", 23500, 768, 1),
    ("pine_sapling_small", "sapling", 7400, 512, 0),
]


def download(dest, meta):
    if dest.exists() and dest.stat().st_size == meta["size"]:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    temp = dest.with_suffix(dest.suffix + ".part")
    check = hashlib.md5(usedforsecurity=False)
    with requests.get(meta["url"], headers=HEADERS, timeout=180, stream=True) as r:
        r.raise_for_status()
        with temp.open("wb") as out:
            for block in r.iter_content(1024 * 1024):
                out.write(block)
                check.update(block)
    if check.hexdigest() != meta["md5"]:
        raise ValueError("Invalid download " + str(dest))
    temp.replace(dest)


def extract(folder, key, index):
    path = folder / (key + ".gltf")
    if not path.is_file():
        response = requests.get("https://api.polyhaven.com/files/" + key, headers=HEADERS, timeout=40)
        response.raise_for_status()
        asset = response.json()["gltf"]["1k"]["gltf"]
        for name, info in asset["include"].items():
            dest = folder / name
            if not dest.resolve().is_relative_to(folder.resolve()):
                raise ValueError("Invalid asset path")
            download(dest, info)
        download(path, asset)
    data = json.loads(path.read_text())
    if index is not None:
        ids = index if isinstance(index, list) else [index]
        nodes = [data["nodes"][i] for i in ids]
        meshes = [data["meshes"][entry["mesh"]] for entry in nodes]
        for j, entry in enumerate(nodes):
            entry["mesh"] = j
            entry["translation"] = [0, 0, 0]
        data["nodes"] = nodes
        data["meshes"] = meshes
        data["scenes"] = [{"nodes": list(range(len(ids)))}]
        data["scene"] = 0
        path = folder / "selected.gltf"
        path.write_text(json.dumps(data))
    faces = sum(data["accessors"][p["indices"]]["count"] // 3 for m in data["meshes"] for p in m["primitives"])
    return path, faces


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", type=Path, default=Path("build/scans"))
    parser.add_argument("--out", type=Path, default=Path("build/source-models"))
    parser.add_argument("names", nargs="*", help="Only these runtime basenames")
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    for key, name, target, res, index in SCANS:
        if args.names and name not in args.names:
            continue
        path, n = extract(args.cache / key, key, index)
        flags = ["-sa"] if name in ["fir", "pine", "sapling", "coastal", "coastal2"] else []
        subprocess.run(
            [
                "gltfpack",
                "-i",
                str(path),
                "-o",
                str(args.out / (name + ".glb")),
                "-tw",
                "-tl",
                str(res),
                "-tq",
                "7",
                "-tj",
                "2",
                "-si",
                "%.7f" % min(1, target / n),
                "-sp",
                "-se",
                "0.05",
                "-v",
                *flags,
            ],
            check=True,
        )
