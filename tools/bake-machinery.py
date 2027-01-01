"""Bake selected high-detail machinery onto a silhouette-tested game mesh.

Run with Blender's bpy module and Numpy. Inputs are unmodified local GLBs,
one mesh and UV atlas per vehicle. No cloud service or renderer is required.
Only colour.png uses sRGB. The other PNGs carry linear roughness/metalness,
+Y tangent normals and a traced AO/curvature/up mask. See docs/assets.md for source names, units and packaging.
"""
import argparse
import json
from pathlib import Path
import time

import bpy
import numpy as np

from silhouette import compare


def select(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def source(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(path), merge_vertices=True)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    assert len(meshes) == 1 and meshes[0].data.uv_layers.active
    high = meshes[0]
    high.name = 'source'
    assert len(high.data.materials) == 1
    return high


def decimate(high, target):
    low = high.copy()
    low.data = high.data.copy()
    low.name = 'game'
    bpy.context.collection.objects.link(low)
    select(low)
    mesh = low.data
    mesh.calc_loop_triangles()
    before = len(mesh.loop_triangles)
    collapse = low.modifiers.new('Camera silhouette', 'DECIMATE')
    collapse.decimate_type = 'COLLAPSE'
    collapse.ratio = min(1, target / before)
    collapse.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier=collapse.name)
    mesh.calc_loop_triangles()
    after = len(mesh.loop_triangles)
    print('decimate', before, 'to', after, flush=True)
    if after > target + 8:
        raise ValueError('Topology did not meet the triangle budget')
    low.data.materials.clear()
    material = bpy.data.materials.new('PBR receiver')
    material.use_nodes = True
    low.data.materials.append(material)
    return low, before, after


def write_geometry(obj, path):
    select(obj)
    bpy.ops.export_scene.gltf(
        filepath=str(path), export_format='GLB', export_yup=True, use_selection=True,
        export_texcoords=True, export_tangents=True, export_normals=True,
        export_materials='NONE', export_animations=False, export_cameras=False,
    )


def surface_shader(material, span, samples):
    # One selected-to-active pass packs true traced cavity darkening in R,
    # convex/concave curvature in G and world-space up-facing exposure in B.
    tree = material.node_tree
    nodes = tree.nodes
    link = tree.links.new
    ao = nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = samples
    ao.only_local = True
    ao.inputs['Distance'].default_value = span * .081
    geo = nodes.new('ShaderNodeNewGeometry')
    link(geo.outputs['Normal'], ao.inputs['Normal'])
    split = nodes.new('ShaderNodeSeparateXYZ')
    link(geo.outputs['True Normal'], split.inputs[0])
    up = nodes.new('ShaderNodeMath')
    up.operation = 'MAXIMUM'
    up.inputs[1].default_value = 0
    link(split.outputs['Z'], up.inputs[0])
    packed = nodes.new('ShaderNodeCombineColor')
    link(ao.outputs['AO'], packed.inputs['Red'])
    link(geo.outputs['Pointiness'], packed.inputs['Green'])
    link(up.outputs[0], packed.inputs['Blue'])
    emit = nodes.new('ShaderNodeEmission')
    link(packed.outputs[0], emit.inputs[0])
    output = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL')
    link(emit.outputs[0], output.inputs['Surface'])


def bake(high, low, options, mode, name):
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = options.threads
    scene.cycles.samples = 1
    scene.cycles.use_denoising = False
    colour = name == 'colour'
    image = bpy.data.images.new(name, width=options.size, height=options.size,
                                alpha=False, float_buffer=False, is_data=not colour)
    image.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    tree = low.active_material.node_tree
    receiver = tree.nodes.new('ShaderNodeTexImage')
    receiver.image = image
    tree.nodes.active = receiver
    select(low)
    high.select_set(True)
    span = max(high.dimensions)
    if name == 'surface':
        surface_shader(high.active_material, span, options.samples)
    elif mode == 'EMIT':
        # Resample the original atlases onto the reduced mesh. A triangle
        # collapse can move a UV seam, even with the original atlas layout.
        source_tree = high.active_material.node_tree
        nodes = source_tree.nodes
        bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
        output = next(n for n in nodes if n.type == 'OUTPUT_MATERIAL')
        emit = nodes.new('ShaderNodeEmission')
        if colour:
            source = bsdf.inputs['Base Color'].links[0].from_socket
        else:
            split = bsdf.inputs['Roughness'].links[0].from_node
            assert split.type == 'SEPARATE_COLOR'
            source = split.inputs[0].links[0].from_socket
        source_tree.links.new(source, emit.inputs[0])
        source_tree.links.new(emit.outputs[0], output.inputs['Surface'])
    start = time.monotonic()
    bpy.ops.object.bake(type=mode, normal_space='TANGENT', normal_g='POS_Y',
                        normal_r='POS_X', normal_b='POS_Z', use_clear=True,
                        margin=max(4, options.size // 128), margin_type='EXTEND',
                        use_selected_to_active=True, use_cage=False,
                        cage_extrusion=span * .003, max_ray_distance=span * .007)
    image.filepath_raw = str(options.out / (name+'.png'))
    image.file_format = 'PNG'
    image.save()
    vals = np.empty(options.size * options.size * 4, dtype=np.float32)
    image.pixels.foreach_get(vals)
    pixels = vals.reshape(-1, 4)[:,:3]
    stats = dict(seconds=round(time.monotonic() - start, 2),
                 mean=pixels.mean(axis=0).astype(float).round(4).tolist(),
                 std=pixels.std(axis=0).astype(float).round(4).tolist())
    print(name, stats, flush=True)
    if max(stats['std']) < .01:
        raise ValueError('Bake contains no detail')
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('out', type=Path)
    parser.add_argument('--triangles', type=int, required=True)
    parser.add_argument('--reference', type=Path, help='Uncompressed shipping GLB for the screen-space acceptance test')
    parser.add_argument('--size', type=int, default=1536)
    parser.add_argument('--samples', type=int, default=16)
    parser.add_argument('--threads', type=int, default=4)
    options = parser.parse_args()
    options.out = options.out.resolve()
    options.out.mkdir(exist_ok=True, parents=True)
    high = source(options.source.resolve())
    target = options.triangles
    ref = compare(options.source, options.reference) if options.reference else None
    # Preserve at least the original in-game silhouette. Increase only the
    # budget of a model that needs it, then bake onto the accepted mesh.
    history = []
    while True:
        low, before, after = decimate(high, target)
        write_geometry(low, options.out/'game.glb')
        mask = compare(options.source, options.out/'game.glb')
        history.append(dict(triangles=after, worst=mask['worst'], mean=mask['mean']))
        print('silhouette', after, mask['worst'], mask['mean'], flush=True)
        if not ref or (mask['worst'] >= max(.991, ref['worst'] + .00035)
                       and mask['mean'] >= ref['mean'] + .00025):
            break
        if target >= before:
            raise ValueError('No budget preserved the source silhouette')
        bpy.data.objects.remove(low, do_unlink=True)
        target = min(before, target + max(1800, int((before-target)*.31)))
    meta = dict(frame=options.source.stem, modifier='DECIMATE', high=before,
                triangles=after, samples=options.samples, size=options.size,
                checks=history, silhouette=mask, previous=ref)
    meta['normal'] = bake(high, low, options, 'NORMAL', 'normal')
    meta['colour'] = bake(high, low, options, 'EMIT', 'colour')
    meta['orm'] = bake(high, low, options, 'EMIT', 'orm')
    meta['mask'] = bake(high, low, options, 'EMIT', 'surface')
    (options.out/'bake.json').write_text(json.dumps(meta, indent=2)+'\n')


if __name__ == '__main__':
    main()
