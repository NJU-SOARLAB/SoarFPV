"""Import parked glTFs from export-fleet.mjs as editable, packed Blender projects.

python tools/blender_fleet.py build/airframes
blender -b --python tools/blender_fleet.py -- build/airframes

Model units and control pivots are preserved. Lights and the camera live in a
separate collection. Reopen each project to check packed images and mesh counts.
"""

import sys
from pathlib import Path

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
root = Path(args[0] if args else "build/airframes").resolve()
files = sorted(f for f in root.glob("*.glb") if not f.stem.endswith("-comparison"))
if not files:
    raise SystemExit("Export the fleet with node tools/export-fleet.mjs first")
bpy.context.preferences.filepaths.save_version = 0


def check(scene):
    parts = [o for o in scene.objects if o.type == "MESH"]
    if not parts:
        raise ValueError("The imported airframe has no geometry")
    images = [i for i in bpy.data.images if i.type == "IMAGE" and i.source == "FILE"]
    for item in images:
        if not item.packed_file:
            raise ValueError("Unpacked texture " + item.name)
    return len(parts), sum(len(m.data.polygons) for m in parts), len(images)


def convert(source):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    bpy.context.view_layer.update()
    scene = bpy.context.scene
    scene.name = source.stem
    scene.unit_settings.system = "METRIC"
    scene.world = bpy.data.worlds.new("Hangar")
    scene.world.color = (0.19, 0.221, 0.286)
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
    scene.render.resolution_percentage = 100
    scene.render.filepath = "//renders/" + source.stem
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    rig = bpy.data.collections.new("Studio")
    scene.collection.children.link(rig)
    points = [m.matrix_world @ Vector(p) for m in scene.objects if m.type == "MESH" for p in m.bound_box]
    lo, hi = [Vector([fn(v[k] for v in points) for k in range(3)]) for fn in (min, max)]
    center = (lo + hi) * 0.5
    size = max(hi - lo)
    if not 0.09 < size < 4.5:
        raise ValueError(f"Unexpected scale for {source.name}: {hi - lo}")

    def mount(data, direction):
        obj = bpy.data.objects.new(data.name, data)
        rig.objects.link(obj)
        obj.location = center + Vector(direction) * size
        obj.rotation_euler = (center - obj.location).to_track_quat("-Z", "Y").to_euler()
        obj.hide_set(True)
        return obj

    for name, pos, colour, power in [
        ("Key", (-1.3, 1.4, 2), (1, 0.92, 0.85), 174),
        ("Fill", (1.9, -0.39, 1.1), (0.73, 0.9, 1), 110),
        ("Rim", (-0.5, -1.1, 0.86), (0.84, 0.96, 1), 71),
    ]:
        lamp = bpy.data.lights.new(name, "AREA")
        lamp.color = colour
        lamp.energy = power * size**2
        lamp.size = 1.32 * size
        mount(lamp, pos)
    camera = bpy.data.cameras.new("Inspection")
    camera.lens = 57
    camera.clip_start = size * 0.004
    camera.clip_end = size * 120
    scene.camera = mount(camera, (-1.38, 1.95, 1.05))
    for screen in bpy.data.screens:
        for area in screen.areas:
            # The Shading workspace saves its file browser directory in the
            # project. Keep this portable across artists and build machines.
            for space in area.spaces:
                if space.type == "FILE_BROWSER" and space.params is not None:
                    # Blender serializes its entire fixed-size string buffer,
                    # including the trailing bytes after a shorter path.
                    space.params.directory = b"/" * len(space.params.directory)
                    space.params.directory = b"//"
            if area.type != "VIEW_3D":
                continue
            view = area.spaces.active
            view.clip_start = size * 0.001
            view.overlay.show_extras = False
            view.region_3d.view_distance = size * 1.41
            view.region_3d.view_location = center
            view.region_3d.view_rotation = scene.camera.rotation_euler.to_quaternion()
            view.shading.color_type = "TEXTURE"
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.file.pack_all()
    for im in bpy.data.images:
        if im.packed_file:
            im.filepath_raw = "//" + Path(im.filepath).name
    result = check(scene)
    dest = source.with_suffix(".blend")
    bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)
    bpy.ops.wm.open_mainfile(filepath=str(dest))
    if check(bpy.context.scene) != result:
        raise ValueError("Round trip failed for " + source.name)
    print("Verified", dest.name, result, "bounds in metres", tuple(round(v, 4) for v in (hi - lo)), flush=True)


for source in files:
    convert(source)
