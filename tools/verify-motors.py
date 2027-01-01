"""Sweep exported propellers and bells against their static airframes in Blender.

Run after export-fleet.mjs. No UI, device, network or external images required.
"""

import argparse
from itertools import combinations
from math import tau
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix
from mathutils.bvhtree import BVHTree

QUADS = ("whoop3", "spark5", "atlas7", "aura3s", "omninxt")
SLOTS = ("FL", "FR", "RL", "RR")


def vertices(objects):
    """Bake Blender world-space transforms into coordinates in millimetres."""
    points, triangles = [], []
    for obj in objects:
        if obj.type != "MESH":
            continue
        mesh = obj.data
        positions = np.empty((len(mesh.vertices), 3), dtype=np.float32)
        mesh.vertices.foreach_get("co", positions.ravel())
        faces = np.empty((len(mesh.loop_triangles), 3), dtype=np.int32)
        mesh.loop_triangles.foreach_get("vertices", faces.ravel())
        transform = np.asarray(obj.matrix_world)
        triangles.extend((faces + len(points)).tolist())
        points.extend((positions @ transform[:3, :3].T + transform[:3, 3]) * 1000)
    if not triangles:
        raise ValueError("No triangles found in the assembly")
    return np.array(points), triangles


def tree(points, faces):
    return BVHTree.FromPolygons(points.tolist(), faces, all_triangles=True)


def sweep(path, steps):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if path.suffix == ".blend":
        bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False)
    else:
        bpy.ops.import_scene.gltf(filepath=str(path))
    bpy.context.view_layer.update()
    objects = bpy.context.scene.objects
    fixed = tree(*vertices(objects["Chassis"].children_recursive))
    disks = []
    for i, slot in enumerate(SLOTS, start=1):
        rotor, bell, blades = (objects[name] for name in (f"Rotor {i}", "Bell" + slot, f"Blades {i}"))
        if bell.parent != rotor or blades.parent != rotor:
            raise ValueError(f"{slot} has a detached pivot")
        cap = tree(*vertices(bell.children_recursive))
        roots = [m for m in blades.children_recursive if m.type == "MESH"]
        if len(roots) != (2 if path.stem == "aura3s" else 3):
            raise ValueError(f"Unexpected blade count at {slot}")
        for blade in roots:
            if not cap.overlap(tree(*vertices([blade]))):
                raise ValueError(f"Disconnected blade {blade.name} at {slot}")
        pivot = np.array(rotor.matrix_world.translation, dtype=np.float64) * 1000
        points, faces = vertices(rotor.children_recursive)
        local = points - pivot
        radius = max(np.linalg.norm(local[:, :2], axis=1))
        disks.append((pivot[:2], radius))
        for step in range(steps):
            angle = step * tau / steps
            rotation = np.array(Matrix.Rotation(angle, 3, "Z"))
            moving = tree(local @ rotation.T + pivot, faces)
            if moving.overlap(fixed):
                raise ValueError(f"{path.name} {slot} intersects the airframe at {step * 360 / steps:.3f}°")
    for (a, r), (b, s) in combinations(disks, 2):
        if np.linalg.norm(b - a) <= r + s:
            raise ValueError(f"{path.name} has overlapping rotor disks")
    print(f"PASS {path.name} · {len(disks)} hubs × {steps} orientations", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", default=Path("build/airframes"))
    parser.add_argument("--steps", type=int, default=360)
    parser.add_argument("--blend", action="store_true")
    options = parser.parse_args()
    if options.steps < 1:
        parser.error("Step count must be positive")
    for frame in QUADS:
        sweep(options.folder.resolve() / (frame + (".blend" if options.blend else ".glb")), options.steps)
