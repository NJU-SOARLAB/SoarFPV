"""Render comparable product shots of a local GLB, without external assets.

Usage: python tools/product_shot.py path.glb out.png yaw-degrees [top|side|hero]
Yaw aligns the subject to +Y in Blender. Both sources use identical cameras,
studio lighting, tone mapping and a 2 m normalized longest horizontal edge.
"""

import sys
from pathlib import Path
from math import pi, radians
import bpy
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
source, output = map(lambda x: Path(x).resolve(), argv[:2])
yaw = radians(float(argv[2]))
angle = argv[3] if len(argv) > 3 else "hero"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source))
bpy.context.view_layer.update()
s = bpy.context.scene
meshes = [o for o in s.objects if o.type == "MESH"]
rotation = Matrix.Rotation(yaw, 4, "Z")
points = [rotation @ o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
lo, hi = [Vector([fn(v[k] for v in points) for k in range(3)]) for fn in (min, max)]
center = (lo + hi) / 2
scale = 2 / max(hi.x - lo.x, hi.y - lo.y)
print("Dimensions", lo, hi, center, scale)
change = (
    Matrix.Translation(Vector((0, 0, -0.095)))
    @ Matrix.Scale(scale, 4)
    @ Matrix.Translation(Vector((-center.x, -center.y, -lo.z)))
    @ rotation
)
for obj in list(s.objects):
    if not obj.parent:
        obj.matrix_world = change @ obj.matrix_world
bpy.context.view_layer.update()
s.render.engine = "CYCLES"
s.cycles.samples = 20
s.cycles.use_denoising = True
s.cycles.max_bounces = 5
s.cycles.transparent_max_bounces = 8
s.cycles.use_adaptive_sampling = True
s.cycles.adaptive_threshold = 0.025
prefs = bpy.context.preferences.addons["cycles"].preferences
if prefs.get_devices_for_type("CUDA"):
    prefs.compute_device_type = "CUDA"
    prefs.refresh_devices()
    for dev in prefs.devices:
        dev.use = dev.type == "CUDA"
    if any(dev.use for dev in prefs.devices):
        s.cycles.device = "GPU"
s.render.resolution_x = 1280
s.render.resolution_y = 900
s.render.resolution_percentage = 100
s.render.image_settings.file_format = "PNG"
s.render.image_settings.color_mode = "RGB"
s.view_settings.view_transform = "AgX"
s.view_settings.look = "AgX - Medium High Contrast"
s.world = bpy.data.worlds.new("Studio")
s.world.color = (0.29, 0.315, 0.37)
bpy.ops.mesh.primitive_plane_add(size=240, location=(0, 0, -0.098))
floor = bpy.context.object
floor_mat = bpy.data.materials.new("Cyclorama")
floor_mat.use_nodes = True
shader = floor_mat.node_tree.nodes.get("Principled BSDF")
shader.inputs["Base Color"].default_value = (0.083, 0.096, 0.123, 1)
shader.inputs["Roughness"].default_value = 0.58
floor.data.materials.append(floor_mat)
target = Vector((0, 0, (hi.z - lo.z) * scale * 0.45 - 0.095))


def point(obj, location, look):
    obj.location = location
    obj.rotation_euler = (Vector(look) - Vector(location)).to_track_quat("-Z", "Y").to_euler()


def light(location, energy, size, height, color):
    bpy.ops.object.light_add(type="AREA")
    obj = bpy.context.object
    light = obj.data
    light.energy = energy
    light.color = color
    light.shape = "RECTANGLE"
    light.size = size
    light.size_y = height
    point(obj, location, target)


light((-3, 2.7, 4.8), 570, 3.4, 3, (1, 0.9, 0.78))
light((3.5, -1.6, 2.5), 465, 1.6, 2.7, (0.68, 0.81, 1))
light((-1, -2, 2.8), 395, 3, 0.58, (0.83, 0.92, 1))
light((1.4, 2, 0.48), 85, 0.6, 1.3, (1, 0.97, 0.92))
bpy.ops.object.camera_add()
cam = bpy.context.object
s.camera = cam
cam.data.lens = 66
if angle == "top":
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 3.32
    cam.location = (0, 0, 6)
    cam.rotation_euler = (0, 0, pi)
else:
    vec = Vector((-0.999, 0.015, 0.27) if angle == "side" else (-0.72, 0.89, 0.56))
    # Match framing within each category, including the mast and fork tips.
    distance = 6.93 if (hi.z - lo.z) * scale > 1 else 7.25
    point(cam, target + vec.normalized() * distance, target)
s.render.filepath = str(output)
bpy.ops.render.render(write_still=True)
