"""Use Blender Cycles to bake distant representations of Poly Haven trees.
Example: python tools/forest.py source/fir_tree_01/selected.gltf build/fir.png
"""

import sys
from pathlib import Path
import bpy
from mathutils import Vector

scene = bpy.context.scene
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
bpy.ops.import_scene.gltf(filepath=str(Path(sys.argv[1]).resolve()))
bpy.context.view_layer.update()
meshes = [o for o in scene.objects if o.type == "MESH"]
corners = [o.matrix_world @ Vector(p) for o in meshes for p in o.bound_box]
lo, hi = [Vector([fn(v[k] for v in corners) for k in range(3)]) for fn in (min, max)]
mid = (lo + hi) / 2
height = (hi.z - lo.z) * 1.014
print("Box", lo, hi, height, flush=True)

scene.render.engine = "CYCLES"
scene.cycles.samples = 8
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 3
scene.cycles.transparent_max_bounces = 48
scene.cycles.use_adaptive_sampling = True
prefs = bpy.context.preferences.addons["cycles"].preferences
if prefs.get_devices_for_type("CUDA"):
    prefs.compute_device_type = "CUDA"
    prefs.refresh_devices()
    for device in prefs.devices:
        device.use = device.type == "CUDA"
    if any(device.use for device in prefs.devices):
        scene.cycles.device = "GPU"
scene.render.resolution_x = 1024
scene.render.resolution_y = 2048
if "--broad" in sys.argv:
    scene.render.resolution_x = scene.render.resolution_y = 1536
    height = max(height, hi.x - lo.x, hi.y - lo.y) * 1.05
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "AgX"
world = bpy.data.worlds.new("Bright overcast")
scene.world = world
world.color = (0.70, 0.81, 0.97)
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.83, 0.92, 1.0, 1.0)
world.node_tree.nodes["Background"].inputs[1].default_value = 1.53
bpy.ops.object.light_add(type="SUN", location=(15, -20, height * 2))
key = bpy.context.object
key.data.energy = 2.45
key.data.angle = 0.2
key.rotation_euler = Vector((-1, 0.65, -1.43)).to_track_quat("-Z", "Y").to_euler()
bpy.ops.object.camera_add(location=mid + Vector((0.32, -1, 0.042)) * height * 2)
cam = bpy.context.object
scene.camera = cam
cam.rotation_euler = (mid - cam.location).to_track_quat("-Z", "Y").to_euler()
cam.data.type = "ORTHO"
cam.data.ortho_scale = height
scene.render.filepath = str(Path(sys.argv[2]).resolve())
bpy.ops.render.render(write_still=True)
