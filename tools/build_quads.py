"""Build all five quadcopters from code, keeping one mesh and four bell pivots.

Run from the repository root with a Python environment containing bpy.
No scenery archive or downloaded models are needed for the aircraft.
"""

import argparse
import os
import shutil
import sys
from pathlib import Path
from subprocess import run

RACING = ("mica", "volt", "atlas")
CAMERA = ("aura", "omninxt")
QUADS = RACING + CAMERA


def author_quads(raw, models):
    raw.mkdir(exist_ok=True, parents=True)
    models.mkdir(exist_ok=True, parents=True)
    for module, names in (("workshop", RACING), ("camera_drones", CAMERA)):
        run([sys.executable, f"tools/{module}.py", raw, *names], check=True)
    for name in QUADS:
        file = name + ".glb"
        # Retain local origins and material names across quantization.
        run(
            [
                os.environ.get("GLTFPACK", "gltfpack"),
                "-i",
                raw / file,
                "-o",
                models / file,
                "-kn",
                "-km",
                "-ke",
                "-vp",
                "16",
            ],
            check=True,
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path, nargs="?", default=Path("build/quads"))
    work = parser.parse_args().work.resolve()
    if work == Path.cwd() or work.is_relative_to(Path("public").resolve()):
        parser.error("Use a separate output directory outside the live assets")
    models = work / "source-models"
    author_quads(work / "raw", models)
    shutil.copyfile("public/models/rock-indices.json", models / "rock-indices.json")
    run(
        [
            "node",
            "tools/pack-geometry.mjs",
            models,
            work / "bakes",
            work / "public",
            work / "quad-report.json",
            *QUADS,
        ],
        check=True,
    )
