"""Original parametric Blender meshes for SoarFPV. All dimensions below are mm.

Run with Python and bpy, or blender -b --python tools/workshop.py -- build/art.
Model axes are +Y nose, +Z up and +X right. glTF exports in metres.
There are no downloaded models or image inputs to this script.
"""

from __future__ import annotations
import sys
from pathlib import Path
from collections import defaultdict
from functools import lru_cache
from math import sin, cos, pi, atan2, sqrt, radians, tau

import bpy
import bmesh
from mathutils import Vector, Euler, Quaternion, Matrix

# Blender's --python launcher need not include the script directory.
if __name__ == "__main__" and str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
from outrunner import outrunner

ZERO = (0, 0, 0)
UP = (0, 0, 1)
RX = (pi / 2, 0, 0)
RY = (0, pi / 2, 0)
YZ = Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0))).to_quaternion()
BOTH = (-1, 1)
# Surface colour in sRGB, metalness, perceptual roughness.
surfaces = {
    "Carbon": ("3e444d", 0.38, 0.39),
    "Titanium": ("8894a4", 0.86, 0.27),
    "Graphite": ("252a31", 0.68, 0.29),
    "Black": ("101318", 0.16, 0.54),
    "Rubber": ("191a1f", 0.02, 0.81),
    "Nylon": ("30353a", 0.04, 0.83),
    "Lime": ("cefb14", 0.045, 0.37),
    "Gold": ("ffb749", 0.8, 0.25),
    "Copper": ("6a341e", 0.57, 0.42),
    "Anodized": ("353f4e", 0.69, 0.29),
    "Lathe cut": ("adb6c1", 0.79, 0.23),
    "Etched": ("abb6c5", 0.55, 0.37),
    "Hub": ("252b34", 0.08, 0.37),
    "Steel": ("c4d0de", 0.88, 0.20),
    "Red": ("db2820", 0.08, 0.36),
    "White": ("e9ecec", 0.22, 0.43),
    "Blue": ("0e87c8", 0.2, 0.37),
    "Lens": ("10376a", 0.49, 0.075),
    "Lens AR": ("388f99", 0.56, 0.12),
    "PCB": ("136654", 0.29, 0.53),
    "Amber": ("ff970b", 0.15, 0.41),
    "Signal": ("a7fbf3", 0.2, 0.21),
    "Sulfur": ("ffb213", 0.27, 0.37),
    "Paint": ("ef870b", 0.29, 0.34),
    "Brake": ("ec321e", 0.23, 0.23),
    "Seat": ("38393d", 0.03, 0.61),
    "Tread": ("28282a", 0.01, 0.79),
    "Rail": ("3a424f", 0.64, 0.29),
}


def linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(code):
    return tuple(linear(x / 255) for x in bytes.fromhex(code)) + (1.0,)


@lru_cache(None)
def material(key):
    code, metal, rough = surfaces[key]
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    m.diffuse_color = rgb(code)
    p.inputs["Base Color"].default_value = m.diffuse_color
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if key == "Signal":
        p.inputs["Emission Color"].default_value = rgb("70c7e5")
        p.inputs["Emission Strength"].default_value = 1.6
    if key in ("Carbon", "Nylon"):
        # 2x2 twill or ballistic webbing. The UV scale is in physical mm.
        n = 128
        pixels = []
        for y in range(n):
            for x in range(n):
                a, b = x * 8 / n, y * 8 / n
                warp = ((int(a) - int(b)) % 4 < 2) if key == "Carbon" else ((int(a) + int(b)) % 2 == 1)
                u, v = (a, b) if warp else (b, a)
                shine = (0.32 if warp else 2.27) if key == "Carbon" else (0.73 if warp else 1.14)
                light = 0.45 + shine * (0.29 + 0.65 * (sin(pi * (u % 1)) ** 0.65) + 0.06 * sin(u * tau * 5)) * (
                    0.96 + 0.04 * cos(v * pi)
                )
                pixels.extend([*(k * light for k in rgb(code)[:3]), 1.0])
        img = bpy.data.images.new(key + " weave", width=n, height=n, alpha=False, float_buffer=True)
        img.pixels.foreach_set(pixels)
        img.file_format = "PNG"
        img.pack()
        node = m.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = img
        m.node_tree.links.new(node.outputs[0], p.inputs["Base Color"])
    return m


@lru_cache(8192)
def solid(vertices, faces, radius=0, segments=2):
    bm = bmesh.new()
    vv = [bm.verts.new(p) for p in vertices]
    for f in faces:
        bm.faces.new([vv[i] for i in f])
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    if radius:
        edges = [e for e in bm.edges if e.calc_face_angle(0) > 0.58]
        if edges:
            bmesh.ops.bevel(
                bm,
                geom=edges,
                offset=radius,
                segments=segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
    bm.verts.index_update()
    coords = [v.co.copy() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return coords, faces


def orient(rotation):
    return rotation if isinstance(rotation, Quaternion) else Euler(rotation).to_quaternion()


def axis(a, b):
    return (Vector(b) - Vector(a)).to_track_quat("Z", "Y")


def prism(outline, height, radius=0, smooth=2):
    n = len(outline)
    verts = tuple((x, y, h * height / 2) for h in BOTH for x, y in outline)
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    for i in range(n):
        j = (i + 1) % n
        faces.append((i, j, j + n, i + n))
    return solid(verts, tuple(faces), radius, smooth)


class Model:
    def __init__(self):
        self.group = "Frame"
        self.bells = {}
        self.parts = defaultdict(lambda: ([], [], []))

    def add(self, mat, mesh, at=ZERO, rot=ZERO):
        vs, fs, ms = self.parts[self.group]
        verts, faces = mesh
        center = Vector(at)
        q = orient(rot)
        offset = len(vs)
        vs.extend((q @ v + center) for v in verts)
        fs.extend(tuple(i + offset for i in face) for face in faces)
        if isinstance(mat, list):
            assert len(mat) == len(faces)
            ms.extend(mat)
        else:
            ms.extend([mat] * len(faces))

    def panel(self, m, p, outline, h, r=0, rot=ZERO, segments=2):
        self.add(m, prism(outline, h, r, segments), p, rot)

    def box(self, m, p, dims, r=0, rot=ZERO, segments=2):
        x, y, z = dims
        x *= 0.5
        y *= 0.5
        self.panel(m, p, ((-x, -y), (x, -y), (x, y), (-x, y)), z, r, rot, segments)

    def lathe(self, m, p, rings, n=24, rot=ZERO, close=False):
        verts = tuple((r * cos(tau * i / n), r * sin(tau * i / n), z) for r, z in rings for i in range(n))
        faces = []
        for k in range(len(rings) if close else len(rings) - 1):
            a = k * n
            b = ((k + 1) % len(rings)) * n
            for i in range(n):
                j = (i + 1) % n
                faces.append((a + i, a + j, b + j, b + i))
        if not close:
            faces.extend([tuple(reversed(range(n))), tuple(range(len(verts) - n, len(verts)))])
        self.add(m, solid(verts, tuple(faces)), p, rot)

    def cyl(self, m, p, r, h, n=16, rot=ZERO, bevel=0):
        b = h * 0.5
        rings = (
            [(r, -b), (r, b)]
            if not bevel
            else [(r - bevel, -b), (r, -b + bevel), (r, b - bevel), (r - bevel, b)]
        )
        self.lathe(m, p, rings, n, rot)

    def tube(self, m, p, r, wall, h, n=24, rot=ZERO):
        self.lathe(m, p, [(r, -h / 2), (r, h / 2), (r - wall, h / 2), (r - wall, -h / 2)], n, rot, True)

    def torus(self, m, p, r, wire, n=24, rot=ZERO, segments=6):
        self.lathe(
            m,
            p,
            [(r + wire * cos(tau * i / segments), wire * sin(tau * i / segments)) for i in range(segments)],
            n,
            rot,
            True,
        )

    def rod(self, m, a, b, r, n=10):
        self.cyl(m, (Vector(a) + Vector(b)) / 2, r, (Vector(a) - Vector(b)).length, n, axis(a, b))

    def bar(self, m, a, b, w, d=None, r=0):
        self.box(m, (Vector(a) + Vector(b)) / 2, (w, d or w, (Vector(a) - Vector(b)).length), r, axis(a, b))

    def wire(self, m, path, r, n=7, steps=4):
        # Centrally differenced tangents, parallel-transported circular cross sections.
        path = [Vector(p) for p in path]
        line = []
        for i in range(len(path) - 1):
            a, b = path[max(0, i - 1)], path[i]
            c, d = path[i + 1], path[min(len(path) - 1, i + 2)]
            for j in range(steps):
                t = j / steps
                line.append(
                    b
                    + 0.5
                    * ((c - a) * t + (a * 2 - b * 5 + c * 4 - d) * t * t + (-a + b * 3 - c * 3 + d) * t**3)
                )
        line.append(path[-1])
        verts = []
        faces = []
        previous = None
        for i, p in enumerate(line):
            tangent = (line[min(i + 1, len(line) - 1)] - line[max(0, i - 1)]).normalized()
            if previous is None:
                v = tangent.orthogonal().normalized()
            else:
                v = previous.rotation_difference(tangent) @ v
            previous = tangent
            w = tangent.cross(v)
            for k in range(n):
                th = tau * k / n
                verts.append(tuple(p + r * (v * cos(th) + w * sin(th))))
                if i:
                    a = (i - 1) * n + k
                    b = (i - 1) * n + (k + 1) % n
                    faces.append((a, b, b + n, a + n))
        self.add(m, solid(tuple(verts), tuple(faces)))

    def screw(self, p, r=2.5, q=ZERO, m="Titanium"):
        self.cyl(m, p, r, r * 0.61, 10, q, bevel=r * 0.15)
        tip = Vector(p) + orient(q) @ Vector((0, 0, r * 0.313))
        self.cyl("Black", tip, r * 0.5, r * 0.06, 6, q)

    def label(self, m, text, p, sz, rot=ZERO, italic=0):
        data = bpy.data.curves.new("Type", "FONT")
        data.body = text
        data.align_x = "CENTER"
        data.align_y = "CENTER"
        data.size = sz
        data.shear = italic
        data.resolution_u = 3
        obj = bpy.data.objects.new("Type", data)
        bpy.context.collection.objects.link(obj)
        bpy.context.view_layer.update()
        tmp = obj.to_mesh()
        mesh = ([v.co.copy() for v in tmp.vertices], [tuple(f.vertices) for f in tmp.polygons])
        obj.to_mesh_clear()
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.curves.remove(data)
        self.add(m, mesh, p, rot)

    def save(self, folder, name):
        fixed = []
        for group, (vs, fs, ms) in self.parts.items():
            mesh = bpy.data.meshes.new(group)
            mesh.from_pydata([tuple(v * 0.001) for v in vs], [], fs)
            index = {m: i for i, m in enumerate(dict.fromkeys(ms))}
            for m in index:
                mesh.materials.append(material(m))
            mesh.polygons.foreach_set("material_index", [index[m] for m in ms])
            mesh.polygons.foreach_set("use_smooth", [True] * len(ms))
            mesh.update()
            mesh.set_sharp_from_angle(angle=radians(42))
            if "Carbon" in index or "Nylon" in index:
                layer = mesh.uv_layers.new()
                for poly in mesh.polygons:
                    m = ms[poly.index]
                    if m not in ("Carbon", "Nylon"):
                        continue
                    k = max(range(3), key=lambda i: abs(poly.normal[i]))
                    period = 15 if m == "Carbon" else 5
                    for i in poly.loop_indices:
                        v = vs[mesh.loops[i].vertex_index]
                        layer.data[i].uv = (v[(k + 1) % 3] / period, v[(k + 2) % 3] / period)
            if group == "Bell":
                # One shared moving mesh. Pivots lie in the propeller plane.
                assert len(self.bells) == 4
                for key, (center, reverse, flange) in sorted(self.bells.items()):
                    obj = bpy.data.objects.new(key, mesh)
                    obj.location = Vector(center) * 0.001
                    obj["soarHubRadius"] = flange * 0.001
                    obj.rotation_euler.x = pi if reverse else 0
                    bpy.context.collection.objects.link(obj)
            else:
                obj = bpy.data.objects.new(group, mesh)
                bpy.context.collection.objects.link(obj)
                fixed.append(obj)
        bpy.context.scene.unit_settings.system = "METRIC"
        bpy.context.scene.unit_settings.length_unit = "MILLIMETERS"
        bpy.context.view_layer.update()
        bpy.ops.wm.save_as_mainfile(filepath=str(folder / (name + ".blend")), compress=True)
        if self.bells:
            # Preserve the editable groups in .blend. Only the glTF joins
            # the rigid parts, so -kn can retain just the four rotor pivots.
            bpy.ops.object.select_all(action="DESELECT")
            for obj in fixed:
                obj.select_set(True)
            bpy.context.view_layer.objects.active = fixed[0]
            bpy.ops.object.join()
            fixed[0].name = "Chassis"
            fixed[0].data.name = "Chassis"
        bpy.ops.export_scene.gltf(
            filepath=str(folder / (name + ".glb")),
            export_format="GLB",
            export_cameras=False,
            export_lights=False,
            export_yup=True,
            export_apply=True,
            export_extras=bool(self.bells),
        )


def racing_quad(d, prop=5):
    """The moving blades and blur discs attach in the client at z = 16 mm."""
    mini, large = prop == 3, prop == 7
    span, half, width, roof, tilt, clearance = {
        3: (148, 43, 15.5, 25, 9, 17),
        5: (236, 68, 21, 32, 18, 21),
        7: (335, 85, 23, 35, 14, 24),
    }[prop]
    xmotor = span * (0.325 if large else 0.354)
    ymotor = sqrt((span / 2) ** 2 - xmotor**2)
    motor_radius = {3: 9.5, 5: 13.9, 7: 17}[prop]
    color = "Lime"
    box, cyl, rod, wire = d.box, d.cyl, d.rod, d.wire
    for sx in BOTH:
        for sy in BOTH:
            mx, my = xmotor * sx, ymotor * sy
            d.group = f"Arm {sx:+d} {sy:+d}"
            a = atan2(-mx, my)
            q = Euler((0, 0, a)).to_quaternion()
            radius = motor_radius
            L = span / 2
            w = radius * 0.80
            outline = [
                (-w * 1.4, 4),
                (-w * 1.58, 22),
                (-w * 0.73, L * 0.65),
                (-w * 0.94, L - 12),
                (-radius, L - 4),
                (-radius, L + 4),
                (-radius * 0.62, L + radius * 0.75),
                (0, L + radius),
                (radius * 0.62, L + radius * 0.75),
                (radius, L + 4),
                (radius, L - 4),
                (w * 0.94, L - 12),
                (w * 0.73, L * 0.65),
                (w * 1.58, 22),
                (w * 1.4, 4),
            ]
            d.panel("Carbon", (0, 0, -6.2), outline, 5.2, 0.48, q)

            def local(x, y, z):
                return q @ Vector((x, y, z))

            for k in range(-1, 2):
                wire(
                    "Red" if k == 1 else "Black",
                    [
                        local(k * 2.8, 16, 2),
                        local(k * 2.8, 36, -1.9),
                        local(k * 2.9, L - 21, -1.7),
                        local(k * 3.2, L - radius - 2, -1.42),
                        local(k * 2, L - radius * 0.66, -1.36),
                    ],
                    1.27,
                    7,
                    3,
                )
            for y in (0.50, 0.72):
                box("Nylon", local(0, L * y, -4.5), (w * 1.99, 5.4, 11), 1.3, q)
                box("Graphite", local(0, L * y, 1.15), (w * 1.67, 3, 0.83), 0.36, q)
            cyl(color, (mx, my, -9.9), radius + 1.85, 3.4, 24, bevel=0.91)
            outrunner(d, mx, my, 16, motor_radius, "micro" if mini else "long" if large else "race")
            for k in range(4):
                b = tau * (k + 0.5) / 4
                d.screw((mx + cos(b) * radius * 0.67, my + sin(b) * radius * 0.67, -11.88), 1.75, RX)
            if mini:
                # Double-lipped protective ducts and load-bearing spokes.
                duct = 41.2
                d.tube(color, (mx, my, 12.5), duct, 1.3, 15, 48)
                d.tube("Graphite", (mx, my, 5.4), duct + 0.45, 1.9, 2.9, 48)
                d.tube(color, (mx, my, 21.3), duct + 0.77, 2.24, 3.6, 48)
                for k in range(5):
                    b = k * tau / 5 + a
                    d.bar("Carbon", (mx, my, -5.6), (mx + cos(b) * duct, my + sin(b) * duct, 6.8), 3, 2, 0.45)
                cyl("Rubber", (mx, my, -14), 9.8, 6, 20, bevel=1.28)
            else:
                d.lathe(
                    color,
                    (mx, my, 0),
                    [
                        (radius * 0.75, -clearance + 1.7),
                        (radius * 0.96, -clearance + 3.6),
                        (radius * 1.08, -12.7),
                        (radius * 1.08, -10.1),
                    ],
                    24,
                )
                cyl("Rubber", (mx, my, -clearance + 1.35), radius * 0.72, 2.7, 22, bevel=0.62)
                for j in range(6):
                    b = j * tau / 6
                    box(
                        "Black",
                        (mx + cos(b) * radius * 1.026, my + sin(b) * radius * 1.026, -14.2),
                        (1.9, radius * 0.48, 3.52),
                        0.78,
                        (0, 0.31, b),
                    )
                # Bumper cutout wraps around the arm, clear of the prop sweep.
                for s in BOTH:
                    rod(color, local(s * radius * 0.7, L - 8, -9), local(s * radius, L + 5, -8), 1.9)
                rod(color, local(-radius * 0.94, L + 6, -8), local(radius * 0.94, L + 6, -8), 2)
    d.group = "Carbon frame"
    w, b = width, half
    outline = [
        (-w + 5, -b),
        (-w, -b + 5),
        (-w, -b * 0.59),
        (-w * 0.81, -b * 0.48),
        (-w * 0.81, -b * 0.36),
        (-w - 2, -b * 0.24),
        (-w - 2, b * 0.20),
        (-w * 0.78, b * 0.32),
        (-w * 0.78, b * 0.52),
        (-w, b * 0.59),
        (-w, b - 4),
        (-w + 4, b),
    ]
    outline += [(-x, y) for x, y in reversed(outline)]
    for z in (-1.9, roof):
        d.panel("Carbon", (0, 0, z), outline, 3.35, 0.58)
    d.panel(
        "Carbon",
        (0, 0, -9.8),
        [(-22, -16), (-15, -26), (15, -26), (22, -16), (22, 16), (15, 26), (-15, 26), (-22, 16)],
        2.4,
        0.4,
    )
    for s in BOTH:
        for j, t in enumerate((-0.88, -0.31, 0.31, 0.88)):
            x, y = s * (w - 4.3), b * t
            cyl(color if j in [0, 3] else "Graphite", (x, y, roof / 2), 2.55, roof, 12)
            for z in [2.4, roof - 2.6]:
                cyl("Gold", (x, y, z), 2.93, 2.6, 12, bevel=0.31)
            d.screw((x, y, roof + 2.26), 2.89, m="Titanium")
            d.screw((x, y, -4.08), 2.87, RX)
        for y in (-0.73, 0.66):
            box("Black", (s * w * 0.64, y * b, roof + 1.72), (w * 0.32, b * 0.13, 0.2), 0.09)
    d.group = "FC and ESC stack"
    board = w * 1.66
    for z in [2.6, 9.3, 16.8]:
        box("PCB" if z != 2.6 else "Graphite", (0, 0, z), (board, board, 1.64), 0.56)
        for s in BOTH:
            for k in range(-3, 4):
                x, y = s * (board / 2 - 1.06), k * board / 8.1
                box("Gold", (x, y, z + 0.92), (2.88, 2.42, 0.38), 0.15)
                cyl("Black", (x, y, z + 1.16), 0.59, 0.14, 7)
                if abs(k) < 3:
                    box("Black", (x * 0.7, y, z + 1.65), (2.95, 2.85, 1.84), 0.28)
                    box("Steel", (x * 0.7, y - 1.03, z + 1.65), (3, 1, 1.92), 0.19)
        box("Black", (0, 0, z + 1.83), (8.4, 8.4, 1.93), 0.36, (0, 0, 0.79))
        for s in BOTH:
            for t in BOTH:
                cyl("Gold", (board * 0.41 * s, board * 0.41 * t, z + 3.22), 1.4, 6.72, 8)
    box("Steel", (board * 0.5, 0, 19), (5.67, 9.35, 3.93), 1.13)
    box("Black", (board * 0.5 + 2.91, 0, 19), (0.21, 7.6, 2.46), 0.1)
    box("PCB", (board * 0.5 + 3.02, 0, 19), (0.21, 6.82, 0.46))
    for j in range(4):
        box("Signal" if j % 2 else "Red", (-board * 0.5, 4 * j - 6, 19), (2, 2.24, 1.85), 0.25)
    d.group = "Receiver and heat sink"
    box("Graphite", (0, -b * 0.58, 10), (w * 1.48, b * 0.52, 17), 2.03)
    for k in range(-6, 7):
        box("Titanium", (k * w * 0.111, -b * 0.59, 19.33), (1.1, b * 0.45, 3.6), 0.37)
    for k in BOTH:
        wire(
            "Black" if k > 0 else "Red",
            [
                (w * 0.63 * k, -b * 0.61, 9),
                (w * k, -b * 0.43, 5),
                (w * 0.89 * k, -b * 0.33, 5),
                (w * 0.43 * k, -b * 0.241, 3),
            ],
            1.41,
        )
    d.group = "FPV camera"
    # A narrow camera cage must fit between the two moulded duct lips.
    # The full-size side plates and outward screw bosses cross a 3" disc.
    lens = 7.19 if mini else 10.83
    rot = Euler((radians(tilt) - pi / 2, 0, 0)).to_quaternion()
    base = Vector((0, b - 0.4, roof * 0.512))

    def front(z):
        return base + rot @ Vector((0, 0, z))

    box("Graphite", base, (lens * 2.21, lens * 2.18, lens * 1.86), 2.65, rot)
    for s in BOTH:
        x = s * (8.74 if mini else lens * 1.433)
        h = roof
        cheek = [
            (-17, -h * 0.48),
            (6, -h * 0.48),
            (12, -h * 0.26),
            (12, h * 0.22),
            (2, h * 0.60),
            (-16, h * 0.50),
            (-18, h * 0.40),
            (-10, h * 0.22),
            (-10, -h * 0.18),
            (-18, -h * 0.38),
        ]
        plate = 1.56 if mini else 5.7
        d.panel(color, (x, b - 3, h * 0.5), cheek, plate, .34 if mini else 1.29, YZ)
        d.panel(
            "Carbon", (x + s * (0.92 if mini else 3), b - 3, h * 0.5),
            [(-5, -5), (4, -7), (9, 0), (4, 7), (-6, 5)],
            .49 if mini else 1.1, .18 if mini else .36, YZ,
        )
        d.screw((x + s * (1.35 if mini else 4.26), b, h * 0.5),
                1.68 if mini else 3.0, (0, pi * s / 2, 0), m="Titanium")
        for t in BOTH:
            d.screw((x + s * (1.06 if mini else 3.3), b - 10, h * 0.5 + t * h * 0.343),
                    1.25 if mini else 1.7, (0, pi * s / 2, 0))
    d.lathe(
        "Black",
        base,
        [
            (lens * 0.88, 8),
            (lens * 0.88, 10),
            (lens, 11),
            (lens, 14.6),
            (lens * 0.9, 15),
            (lens * 0.9, 17),
            (lens * 1.02, 18),
            (lens * 1.02, 19.2),
        ],
        40,
        rot,
    )
    d.tube("Steel", front(18.6), lens * 1.038, 0.66, 1.7, 40, rot)
    d.tube("Lens AR", front(19.5), lens * 0.865, 0.67, 1.1, 36, rot)
    d.lathe(
        "Lens",
        base,
        [
            (lens * 0.8, 19),
            (lens * 0.8, 19.76),
            (lens * 0.684, 20.82),
            (lens * 0.415, 21.57),
            (lens * 0.194, 21.83),
            (lens * 0.067, 21.9),
        ],
        40,
        rot,
    )
    for j in range(26):
        a = j * tau / 26
        cyl("Graphite", front(12.8) + rot @ Vector((cos(a) * lens, sin(a) * lens, 0)), 0.48, 3, 6, rot)
    box("Lime", (0, b + 1, -6), (w * 1.67, 8, 9), 2.3)
    for k in (-1, 0, 1):
        box("Graphite", (k * 6, b + 5, -6), (3.9, 1.1, 3), 0.5)
    d.group = "Receiver antennas"
    for k in BOTH:
        x = k * (7 if mini else w - 5)
        A = (x, -b + 6, roof * 0.6)
        B = (x * 1.38, -b - 10, roof + 10)
        C = (x * 1.86, -b - 22, roof + (28 if mini else 38))
        D = (x * 2.08, -b - 28, roof + (39 if mini else 54))
        rod("Gold", A, B, 2.14 if mini else 3.3)
        rod("Black", B, D, 1.73)
        rod(color, C, D, 4.2, 16)
        rod("Graphite", D, Vector(D) + (Vector(D) - Vector(C)) * 0.12, 4.3, 16)
        d.box(color, (x, -b, roof * 0.58), (6.46 if mini else 9.8, 11, roof * 0.67), 2.74)
    box("Graphite", (0, -b - 3, 9), (w * 1.55, 6, 8), 1.2)
    for k in range(5):
        box("Red" if k != 2 else "Signal", ((k - 2) * 4.62, -b - 6.3, 10), (3.92, 2.6, 2.6), 0.63)
    d.group = "Power pack"
    bw, bl, bh = {3: (31, 54, 27), 5: (42, 86, 39), 7: (54, 118, 52)}[prop]
    y = -b * 0.117
    bottom = roof + 4.8
    z = bottom + bh * 0.5
    top = bottom + bh
    box("Rubber", (0, y, roof + 3.39), (bw * 0.95, bl * 0.98, 3.6), 1.5)
    box("Graphite", (0, y, z), (bw, bl, bh), 4.32, segments=4)
    for i in range(1, 6):
        box("Nylon", (0, y, bottom + i * bh / 6), (bw + 0.25, bl - 6, 0.43), 0.16)
    for t in BOTH:
        box("Black", (0, y + t * (bl * 0.5 - 2.4), z), (bw + 1.38, 7, bh + 1), 2.88)
        for k in range(2):
            box(color, (0, y + t * (bl * 0.5 - 8 - k * 2.53), top + 0.25), (bw * 0.82, 1.3, 0.75), 0.17)
        at = y + t * bl * 0.262
        box("Nylon", (0, at, z - 3.52), (bw + 4.36, 10.2, bh + 12.1), 3.1, segments=3)
        box("Rubber", (0, at, top + 2.56), (bw + 0.9, 10.3, 0.84), 0.29)
        for s in BOTH:
            box("Graphite", (bw * 0.53 * s, at, z + bh * 0.28), (4.74, 11.93, 6.9), 0.8)
            box("Titanium", (bw * 0.53 * s, at, z + bh * 0.28), (5.3, 8.6, 1.5), 0.6)
        for j in BOTH:
            box("Titanium", (0, at + 4.42 * j, top + 3.09), (bw * 0.91, 0.34, 0.21))
    box("Black", (0, y, top + 0.2), (bw * 0.88, bl * 0.36, 0.42), 0.17)
    text = {3: "MICA", 5: "VOLT", 7: "ATLAS"}[prop]
    d.label("White", text, (0, y + 2.5, top + 0.54), bw * 0.286, (0, 0, pi), 0.18)
    d.label(
        color,
        "4S   850" if mini else "6S   6800" if large else "6S   1450",
        (0, y - 6, top + 0.54),
        bw * 0.108,
        (0, 0, pi),
    )
    d.label("White", text, (bw * 0.5 + 0.31, y, z), bw * 0.177, YZ, 0.16)
    for s in BOTH:
        x = s * 3.55
        wire(
            "Red" if s < 0 else "Black",
            [
                (x, y - bl / 2, z),
                (x, -b - 9, top - 10),
                (x, -b - 17, z - 2),
                (x, -b - 10, roof + 7),
                (x, -b + 4, roof - 1),
                (x, -b * 0.67, 10),
            ],
            2.66,
            10,
            5,
        )
    box("Amber", (0, -b - 10, roof + 8), (16, 12, 11), 1.44)
    box("Graphite", (0, -b - 5.8, roof + 7), (16.6, 4.1, 11.8), 0.83)
    for x in BOTH:
        cyl("Gold", (x * 4.25, -b - 16, roof + 7), 2.57, 1.8, 10, RX)


def lift_truck(d):
    """Compact electric ground support truck. Nose points towards the forks."""
    box, cyl, bar, rod, wire = d.box, d.cyl, d.bar, d.rod, d.wire
    yellow = "Sulfur"
    steel = "Rail"
    d.group = "Chassis"
    box("Graphite", (0, -48, 365), (923, 1782, 421), 66, segments=4)
    box("Graphite", (0, -34, 558), (1030, 1830, 189), 37)
    box("Black", (0, 170, 662), (1145, 603, 98), 21)
    for s in BOTH:
        # A bent side sill with relief around each wheel and a stepped footwell.
        profile = [
            (-998, 193),
            (-784, 159),
            (-751, 427),
            (-698, 532),
            (-609, 604),
            (-478, 639),
            (-345, 624),
            (-257, 557),
            (-192, 442),
            (-162, 175),
            (179, 174),
            (222, 420),
            (284, 562),
            (414, 668),
            (512, 699),
            (641, 698),
            (779, 634),
            (870, 518),
            (899, 340),
            (998, 391),
            (998, 812),
            (661, 812),
            (545, 761),
            (292, 637),
            (153, 450),
            (-111, 450),
            (-170, 747),
            (-968, 797),
            (-1030, 608),
        ]
        d.panel(yellow, (510 * s, -31, 0), profile, 162, 13, YZ)
        box("Rubber", (527 * s, -32, 473), (163, 276, 21), 6)
        for i in range(8):
            box("Titanium", (534 * s, -143 + i * 32, 485), (137, 10, 5), 1.5)
        box("Paint", (592 * s, -23, 293), (13, 281, 93), 4)
        boxes = [(-167, 196), (-81, 196), (2, 196), (88, 196)]
        for y, z in boxes:
            box("Graphite", (594 * s, y, z + 74), (6, 44, 93), 1, (0.31, 0, 0))
        # Top flanges over the front axles.
        d.panel(
            "Graphite",
            (475 * s, 0, 0),
            [
                (162, 493),
                (229, 642),
                (391, 733),
                (505, 756),
                (691, 755),
                (817, 707),
                (933, 634),
                (933, 667),
                (828, 742),
                (684, 788),
                (492, 788),
                (367, 768),
                (203, 663),
                (142, 506),
            ],
            280,
            10,
            YZ,
        )
        d.panel(
            yellow,
            (615 * s, 0, 0),
            [
                (198, 642),
                (375, 752),
                (494, 776),
                (697, 776),
                (823, 727),
                (931, 652),
                (931, 669),
                (829, 746),
                (701, 793),
                (485, 793),
                (366, 770),
                (190, 660),
            ],
            12,
            3,
            YZ,
        )
    d.group = "Rear casting"
    outline = [
        (-422, -1182),
        (-514, -1146),
        (-574, -1061),
        (-592, -879),
        (-589, -321),
        (-559, -142),
        (-456, -69),
        (456, -69),
        (559, -142),
        (589, -321),
        (592, -879),
        (574, -1061),
        (514, -1146),
        (422, -1182),
    ]
    d.panel(yellow, (0, 0, 836), outline, 507, 53, segments=5)
    box("Graphite", (0, -916, 493), (1031, 490, 343), 90, segments=4)
    box("Paint", (0, -1123, 403), (949, 205, 257), 50, segments=4)
    box(yellow, (0, -1090, 564), (997, 242, 139), 38, segments=4)
    box("Black", (0, -1174, 793), (806, 58, 306), 29)
    for i in range(7):
        box(steel, (0, -1207, 683 + 35 * i), (736, 28, 16), 6)
    box("Graphite", (0, -1210, 538), (382, 41, 98), 12)
    d.label("White", "SL  25 E", (0, -1233, 533), 63, RX, 0.12)
    box("Rubber", (0, -609, 1096), (922, 875, 79), 32)
    box(yellow, (0, -1045, 1103), (699, 176, 84), 39)
    for s in BOTH:
        box("Graphite", (s * 583, -821, 846), (34, 398, 250), 15)
        for i in range(5):
            box(steel, (s * 602, -821, 750 + i * 44), (27, 367, 20), 7)
        box("Black", (s * 591, -380, 874), (18, 339, 166), 9)
        q = YZ if s > 0 else Euler((pi / 2, 0, -pi / 2)).to_quaternion()
        d.label("White", "S 25", (s * 604, -380, 893), 105, q, 0.18)
        d.label(yellow, "E L E C T R I C", (s * 604, -380, 818), 30, q)
        for i in range(5):
            box("Black", (s * 592, -750 + 61 * i, 642), (17, 27, 78), 1, (0.33, 0, 0))
        box("Black", (s * 445, -1172, 978), (147, 39, 158), 18)
        for i in range(2):
            box("Brake" if i else "Amber", (s * 445, -1196, 946 + i * 64), (105, 26, 51), 10)
    # Steel wheels, recessed lug circles and a staggered two-row tread.
    for front in (False, True):
        r = 334 if front else 272
        y = 551 if front else -564
        w = 220 if front else 182
        for s in BOTH:
            d.group = ("Drive" if front else "Steer") + f" wheel {s:+d}"
            x = s * (530 if front else 526)
            q = Euler((0, s * pi / 2, 0)).to_quaternion()
            hub = Vector((x, y, r))

            def wheel(ax, dr=0, a=0):
                return hub + q @ Vector((dr * cos(a), dr * sin(a), ax))

            h = w / 2
            d.lathe(
                "Rubber",
                hub,
                [
                    (0.55 * r, -h),
                    (0.76 * r, -h),
                    (0.875 * r, -h + 13),
                    (0.95 * r, -h + 31),
                    (0.95 * r, h - 31),
                    (0.875 * r, h - 13),
                    (0.77 * r, h),
                    (0.55 * r, h),
                    (0.535 * r, h - 12),
                    (0.535 * r, -h + 12),
                ],
                40,
                q,
                True,
            )
            for i in range(26):
                for t in BOTH:
                    a = (i + t * 0.104) * tau / 26
                    rot = q @ Euler((0, 0, a)).to_quaternion() @ Euler((t * 0.19, 0, 0)).to_quaternion()
                    box(
                        "Tread",
                        wheel(t * w * 0.202, 0.934 * r, a),
                        (r * 0.13, r * 0.178, w * 0.48),
                        6.6,
                        rot,
                        1,
                    )
            d.torus("Tread", wheel(h - 2), r * 0.717, 4.4, 36, q)
            d.torus("Black", wheel(h - 3), r * 0.811, 4.1, 36, q)
            d.lathe(
                steel,
                hub,
                [
                    (r * 0.56, -h),
                    (r * 0.56, h + 6),
                    (r * 0.519, h + 11),
                    (r * 0.478, h + 4),
                    (r * 0.441, h - 38),
                    (r * 0.397, h - 44),
                    (r * 0.321, h - 43),
                    (r * 0.28, h - 13),
                    (r * 0.21, h - 6),
                ],
                32,
                q,
            )
            d.torus("Titanium", wheel(h + 7), r * 0.526, 5.2, 32, q)
            cyl("Graphite", wheel(h - 4), r * 0.239, 35, 20, q, bevel=6)
            cyl("Titanium", wheel(h + 16), r * 0.164, 23, 20, q, bevel=5)
            for k in range(8):
                a = tau * k / 8
                cyl("Black", wheel(h - 33, r * 0.399, a), r * 0.052, 25, 10, q)
                cyl("Steel", wheel(h - 12, r * 0.254, a), 13, 32, 6, q, bevel=2.1)
    d.group = "Cabin"
    box(steel, (0, -445, 1141), (582, 562, 98), 35)
    box("Rubber", (0, -415, 1190), (517, 506, 104), 43, segments=4)
    box("Seat", (0, -428, 1236), (488, 496, 122), 52, segments=5)
    box("Rubber", (0, -669, 1450), (497, 139, 511), 64, (-0.17, 0, 0), 5)
    box("Seat", (0, -604, 1450), (423, 91, 410), 42, (-0.17, 0, 0), 4)
    for i in range(5):
        box("Seat", (0, -595 + 8 * i, 1532 - i * 44), (369, 68, 41), 18, (-0.17, 0, 0))
    for s in BOTH:
        box("Rubber", (244 * s, -423, 1262), (74, 491, 163), 35, segments=4)
        bar(steel, (260 * s, -574, 1278), (283 * s, -508, 1460), 36, 43, 8)
        box("Seat", (273 * s, -420, 1440), (78, 305, 75), 30)
        cyl(steel, (s * 469, -236, 1118), 44, 40, 18, bevel=7)
    # Adjustable steering pedestal, wheel, three hydraulic levers and pedals.
    box("Graphite", (0, 585, 794), (735, 315, 255), 45)
    box(yellow, (0, 628, 894), (743, 308, 142), 40)
    shaft = Vector((0, 300, 1379))
    q = axis((0, 613, 781), shaft)
    rod(steel, (0, 613, 781), shaft, 72, 18)
    cyl("Black", shaft + q @ Vector((0, 0, -262)), 126, 297, 24, q, 18)
    cyl("Titanium", shaft + q @ Vector((0, 0, -131)), 132, 19, 24, q, 3)
    d.torus("Rubber", shaft, 174, 17, 32, q, 8)
    cyl("Black", shaft, 55, 49, 18, q, bevel=8)
    for i in range(3):
        v = Vector((sin(i * tau / 3) * 164, cos(i * tau / 3) * 164, 0))
        bar("Rubber", shaft, shaft + q @ v, 31, 17, 5)
    for j in range(3):
        top = (264 + 69 * j, 209 + 26 * j, 1320 - 38 * j)
        a = (246 + 51 * j, 456, 783)
        rod("Titanium", a, top, 11)
        cyl("Black", top, 31, 79, 14, axis(a, top), 12)
        cyl(
            "Amber" if j == 0 else "Rail",
            Vector(top) + axis(a, top) @ Vector((0, 0, 38)),
            24,
            8,
            14,
            axis(a, top),
        )
        box("Rubber", (-147 + j * 143, 290, 753), (97, 135, 19), 8, (0.34, 0, 0))
        for k in range(4):
            box("Titanium", (-147 + j * 143, 244 + k * 29, 748 + k * 10), (89, 6, 9), 1.4, (0.34, 0, 0))
    d.group = "Overhead guard"
    for s in BOTH:
        x = s * 472
        bar(steel, (x, -885, 1051), (x, -744, 2061), 73, 81, 9)
        bar(steel, (x, 617, 766), (x, 162, 2042), 71, 82, 7)
        box(steel, (x, -304, 2048), (86, 998, 88), 19)
        for y in [-720, 122]:
            d.screw((s * 520, y, 2040), 19, (0, pi / 2 * s, 0))
        box("Black", (x, 221, 1910), (171, 99, 129), 19, (0.12, 0, 0))
        box("White", (x, 276, 1904), (136, 9, 83), 4, (0.12, 0, 0))
        for j in BOTH:
            cyl("Signal", (x + j * 29, 288, 1902), 22, 15, 12, RX)
        wire(steel, [(s * 468, 566, 976), (s * 470, 470, 956), (s * 471, 304, 1446), (s * 472, 365, 1514)], 14)
        rod(steel, (s * 475, 315, 1741), (s * 574, 251, 1758), 11)
        box("Graphite", (s * 572, 232, 1784), (92, 47, 158), 16, (0, 0, 0.18 * s))
        box("Titanium", (s * 572, 210, 1784), (75, 14, 136), 6, (0, 0, 0.18 * s))
    for i in range(8):
        box(steel, (0, -766 + i * 132, 2061), (968, 65, 53), 10)
    cyl("Black", (372, -692, 2107), 62, 41, 20, bevel=6)
    d.lathe("Amber", (372, -692, 2122), [(52, 0), (52, 35), (46, 63), (32, 72)], 24)
    d.group = "Lift mast and carriage"
    for s in BOTH:
        # Nested C-profile rails, roller guide and two separate hydraulic rams.
        x = s * 347
        box(steel, (x, 923, 1164), (57, 137, 1993), 8)
        for y in [851, 996]:
            box(steel, (x, y, 1164), (123, 36, 1993), 6)
        box("Titanium", (x - 43 * s, 1015, 1164), (19, 19, 1970), 3)
        box("Graphite", (s * 226, 954, 1111), (69, 102, 1882), 8)
        cyl("Graphite", (s * 164, 918, 673), 52, 1033, 16, bevel=8)
        cyl("Steel", (s * 164, 918, 1508), 30, 930, 20, bevel=6)
        for z in [241, 1136, 1903]:
            cyl("Rail", (s * 164, 918, z), 58, 55, 16, bevel=7)
        for z in [492, 2003]:
            cyl("Titanium", (s * 227, 1020, z), 67, 79, 22, RY, bevel=6)
            cyl("Graphite", (s * 227, 1020, z), 42, 103, 14, RY, bevel=4)
        wire(
            "Black",
            [
                (x, 797, 456),
                (x * 0.67, 802, 673),
                (s * 117, 836, 1725),
                (s * 122, 929, 1994),
                (s * 131, 1036, 1904),
                (s * 118, 1046, 832),
            ],
            17,
            10,
            7,
        )
        for j in range(37):
            box("Rail" if j % 2 else "Titanium", (s * 228, 1098, 752 + j * 34), (29, 21, 32), 3)
        for z in [240, 822]:
            box(steel, (0, 1127, z), (1092, 118, 89), 8)
        box(steel, (s * 537, 1127, 688), (62, 111, 1027), 8)
        box(yellow, (s * 536, 1185, 1119), (54, 7, 147), 2)
        for k in range(3):
            box("Black", (s * 536, 1191, 1068 + k * 43), (58, 7, 24), 1, (0, 0.32, 0))
        # The tines are continuous tapered steel sections.
        path = [
            (1170, 112),
            (1191, 96),
            (1948, 96),
            (2064, 104),
            (2077, 113),
            (2077, 124),
            (1930, 144),
            (1267, 158),
            (1239, 180),
            (1239, 781),
            (1170, 781),
        ]
        d.panel("Titanium", (s * 312, 0, 0), path, 123, 6, YZ)
        box(steel, (s * 312, 1170, 777), (131, 162, 109), 11)
        d.screw((s * 312, 1257, 774), 25, (-pi / 2, 0, 0))
    for z in [2075, 1776]:
        box(steel, (0, 912, z), (781, 122, 109), 11)
    box(steel, (0, 1128, 1197), (1106, 117, 64), 10)
    for x in [-371, -176, 0, 176, 371]:
        box(steel, (x, 1127, 996), (30, 36, 339), 4)
    for i in range(2):
        rod("Titanium", (-238, 960 + i * 56, 1794), (238, 960 + i * 56, 1794), 12)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    folder = Path(args[0] if args else "build/art").resolve()
    folder.mkdir(parents=True, exist_ok=True)
    for name, n in [("volt", 5), ("atlas", 7), ("mica", 3), ("lift", 0)]:
        if len(args) > 1 and name not in args[1:]:
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        material.cache_clear()
        model = Model()
        if n:
            racing_quad(model, n)
        else:
            lift_truck(model)
        model.save(folder, name)
