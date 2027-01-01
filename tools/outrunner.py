"""Original, millimetre-scale brushless motors for the five quadcopters.

Imported by workshop after the Blender Python runtime has started.
"""

from math import cos, pi, sin, tau

import bmesh
from mathutils import Euler, Quaternion, Vector, geometry


def motor_mark(d, radius, z, height, sides, reverse):
    """Wrap the etched name onto the turned barrel, respecting each facet."""
    # Outer contours and counters in units of letter height.
    marks = (
        (
            (
                (0, 0),
                (0.73, 0),
                (0.82, 0.09),
                (0.82, 0.51),
                (0.74, 0.59),
                (0.20, 0.59),
                (0.20, 0.80),
                (0.82, 0.80),
                (0.82, 1),
                (0.09, 1),
                (0, 0.91),
                (0, 0.48),
                (0.08, 0.40),
                (0.62, 0.40),
                (0.62, 0.20),
                (0, 0.20),
            ),
        ),
        (
            (
                (0.96, 0.12),
                (1.08, 0),
                (1.72, 0),
                (1.84, 0.12),
                (1.84, 0.88),
                (1.72, 1),
                (1.08, 1),
                (0.96, 0.88),
            ),
            ((1.17, 0.2), (1.17, 0.8), (1.63, 0.8), (1.63, 0.2)),
        ),
        (
            ((1.91, 0), (2.14, 0), (2.2, 0.18), (2.59, 0.18), (2.65, 0), (2.88, 0), (2.52, 1), (2.27, 1)),
            ((2.26, 0.37), (2.395, 0.75), (2.53, 0.37)),
        ),
        (
            (
                (3, 0),
                (3.21, 0),
                (3.21, 0.36),
                (3.4, 0.36),
                (3.66, 0),
                (3.93, 0),
                (3.65, 0.36),
                (3.79, 0.36),
                (3.89, 0.46),
                (3.89, 0.89),
                (3.78, 1),
                (3, 1),
            ),
            ((3.21, 0.56), (3.21, 0.8), (3.68, 0.8), (3.68, 0.56)),
        ),
    )
    step = tau / sides
    for turn in (0, pi):
        for shape in marks:
            # The printing on the dedicated pusher reads upright after mounting.
            direction = -1 if reverse else 1
            contours = [
                [Vector(((x - 2.04 + y * 0.18) * height / radius, y - 0.5, 0)) * direction for x, y in loop]
                for loop in shape
            ]
            bm = bmesh.new()
            vv = [bm.verts.new(v) for loop in contours for v in loop]
            for tri in geometry.tessellate_polygon(contours):
                bm.faces.new([vv[i] for i in tri])
            bm.normal_update()
            for k in range(-4, 5):
                bmesh.ops.bisect_plane(
                    bm,
                    geom=[*bm.verts, *bm.edges, *bm.faces],
                    dist=1e-6,
                    plane_co=(k * step, 0, 0),
                    plane_no=(1, 0, 0),
                )
            bm.verts.index_update()
            verts = []
            for v in bm.verts:
                a, h = v.co[:2]
                r = radius * cos(step / 2) / cos(a % step - step / 2) + 0.038
                verts.append(Vector((r * cos(a + turn), r * sin(a + turn), z + h * height)))
            faces = [tuple(v.index for v in f.verts) for f in bm.faces]
            bm.free()
            d.add("Etched", (verts, faces))


def bell_shell(d, r, skirt, shoulder, flange, seat, apertures, n, camera):
    """Turn one continuous outside wall and machine the swept top windows.

    The curved vents share their boundary with the two skins of the cap.
    No solid disc behind the openings and no gaps through the can wall.
    """
    metal = "Graphite" if camera else "Anodized"
    step = n // apertures
    assert step * apertures == n
    left, right = 1, step - 2
    inner, outer = flange / r + 0.057, 0.748 if camera else 0.777
    # Consecutive rings in meridional section. The upper two and lower
    # two vent rings are joined explicitly at the edges of each cutout.
    profile = [
        (0.856, skirt, "Graphite"),
        (0.958, skirt, metal),
        (0.994, skirt + 0.27, metal),
        (0.994, skirt + 0.63, "Lathe cut"),
        (1, skirt + 0.78, metal),
        (1, shoulder - 1.28, metal),
        (0.987, shoulder - 1.11, "Graphite"),
        (0.987, shoulder - 0.88, "Lathe cut"),
        (1, shoulder - 0.71, metal),
        (1, shoulder - 0.41, metal),
        (0.969, shoulder, metal),
        (0.917, shoulder + 0.26, metal),
        (outer, shoulder + 0.51, metal),
        (inner, shoulder + 0.98, metal),
        (flange / r, shoulder + 1.15, metal),
        (flange / r * 0.91, seat - 0.12, metal),
        (flange / r * 0.86, seat, "Graphite"),
        (0.21, seat, "Graphite"),
        (0.21, shoulder - 0.63, "Graphite"),
        (inner, shoulder - 0.46, "Black"),
        (outer, shoulder - 0.94, "Black"),
        (0.856, shoulder - 1.21, "Graphite"),
    ]
    ports = (12, 13, 19, 20)
    points, faces, mats = [], [], []

    def face(vertices, mat):
        faces.append(vertices)
        mats.append(mat)

    for k, (ratio, h, _) in enumerate(profile):
        for i in range(n):
            phase = i * tau / n
            size, height = r * ratio, h
            if k in ports:
                # A shallow diagonal, narrowing towards the central boss.
                # Ease the four corners, keeping room for a polished bevel.
                out = k in (12, 20)
                u = i % step
                width = (0.245 if camera else 0.395) * (1 if out else 0.828)
                if left <= u <= right:
                    nominal = (u - (left + right) / 2) / step
                    mapped = (u - (left + right) / 2) / (right - left) * width
                    phase += tau / apertures * (mapped - nominal)
                    if u in (left, right):
                        size += (0.016 if out else -0.016) * (-r)
                phase += 0.088 if out else -0.108
            elif k in (14, 15, 16, 17, 18):
                phase -= 0.108
            elif k == 11:
                phase += 0.045
            points.append(Vector((size * cos(phase), size * sin(phase), height)))
    for k, (_, _, material) in enumerate(profile):
        nxt = (k + 1) % len(profile)
        for i in range(n):
            if k in (12, 19) and left <= i % step < right:
                continue
            j = (i + 1) % n
            face((k * n + i, k * n + j, nxt * n + j, nxt * n + i), material)

    for slot in range(apertures):
        start, end = slot * step + left, slot * step + right
        boundary = [(12, i) for i in range(start, end + 1)] + [(13, i) for i in range(end, start - 1, -1)]
        top = [k * n + i for k, i in boundary]
        low = [(20 if k == 12 else 19) * n + i for k, i in boundary]
        rim = []
        for j, (k, i) in enumerate(boundary):
            p = points[top[j]]
            w = p.xy.normalized()
            inset = -0.10 if k == 12 else 0.10
            arc = 0.095 if i == start else -0.095 if i == end else 0
            rim.append(len(points))
            points.append(p + Vector((w.x * inset - w.y * arc, w.y * inset + w.x * arc, -0.15)))
        for j in range(len(top)):
            a = j - 1
            face((top[a], top[j], rim[j], rim[a]), metal)
            face((rim[a], rim[j], low[j], low[a]), "Graphite")
    d.add(mats, (points, faces))


def winding(d, center, q, r, floor, top, camera):
    """Recessed enamelled end turns over the fixed stator teeth."""
    # The camera motor has dark insulation over the end turns.
    rows = (
        (-0.146, floor),
        (-0.146, top - 0.72),
        (-0.098, top - 0.14),
        (0, top),
        (0.098, top - 0.14),
        (0.146, top - 0.72),
        (0.146, floor),
    )
    turns = 3
    vertices, faces = [], []
    for i in range(2 * turns + 1):
        x = r * (0.494 + 0.224 * i / (2 * turns))
        ridge = 0 if i % 2 else -0.24
        for j, (y, z) in enumerate(rows):
            vertices.append(Vector((x, r * y, z + (ridge if 0 < j < len(rows) - 1 else 0))))
    for i in range(2 * turns):
        for j in range(len(rows)):
            a = i * len(rows) + j
            b = i * len(rows) + (j + 1) % len(rows)
            faces.append((a, a + len(rows), b + len(rows), b))
    last = 2 * turns * len(rows)
    faces.extend([tuple(range(len(rows))), tuple(reversed(range(last, last + len(rows))))])
    for j in range(12):
        d.add(
            "Hub" if camera else "Copper", (vertices, faces), center, q @ Quaternion((0, 0, 1), j * tau / 12)
        )


def outrunner(d, x, y, hub, radius, style):
    """Fixed stator and a separate outside rotor. Local +Z points at the prop."""
    # Distances from the blade plane. The pusher uses the very same
    # stack, rotated as a unit so the vents face the underside.
    base, skirt, shoulder, flange, spokes, sides = {
        "micro": (-19.6, -15.1, -4.35, 4.55, 6, 42),
        "race": (-19.6, -15.1, -5.00, 6.45, 6, 48),
        "long": (-19.6, -15.1, -5.55, 7.10, 7, 56),
        "camera": (-12.3, -10.5, -4.45, 7.75, 8, 48),
        "pusher": (-19.6, -14.8, -4.35, 4.95, 6, 36),
    }[style]
    r = radius
    reverse = style == "pusher"
    small = style in ("micro", "pusher")
    camera = style == "camera"
    center = (x, y, hub)
    q = Euler((pi if reverse else 0, 0, 0)).to_quaternion()
    tag = "Bell" + ("F" if y > 0 else "R") + ("R" if x > 0 else "L")
    assert tag not in d.bells
    d.bells[tag] = (center, reverse, flange)
    # The end turns sit behind the lip and well below the bridge.
    # The fixed base overlaps the winding radius, closing the view from below.
    ledge = skirt - 0.32
    d.lathe(
        "Graphite",
        center,
        [
            (0.85 * r, base),
            (0.942 * r, base + 0.32),
            (0.942 * r, ledge - 0.32),
            (0.91 * r, ledge),
            (0.797 * r, ledge),
            (0.797 * r, skirt + 1.18),
            (0.45 * r, skirt + 1.18),
            (0.45 * r, shoulder - 1.66),
        ],
        30,
        q,
    )
    winding(d, center, q, r, skirt + 1.12, shoulder - 1.89, camera)
    if "Bell" in d.parts:
        return

    fixed_group = d.group
    d.group = "Bell"
    seat = -1.68 if small else -2.33 if camera else -2.52
    bell_shell(d, r, skirt, shoulder, flange, seat, spokes, sides, camera)
    if not camera:
        motor_mark(d, r, (skirt + shoulder - 0.50) * 0.5, min(2.65, r * 0.155), sides, reverse)
    # The prop root fits inside a solid boss, even on the folding camera prop.
    thickness = 1.48 if small else 2.05 if camera else 2.44
    d.lathe(
        "Hub" if camera or reverse else "Lime",
        (0, 0, 0),
        [
            (flange * 0.88, seat),
            (flange, seat + 0.28),
            (flange, thickness - 0.39),
            (flange * 0.93, thickness),
        ],
        28,
    )
    if small:
        d.cyl("Graphite", (0, 0, 1.71), flange * 0.82, 0.51, 24, bevel=0.14)
        d.cyl("Titanium", (0, 0, 2.01), 1.03, 0.45, 16, bevel=0.13)
        for side in (-1, 1):
            d.screw((side * 2.59, 0, 2.19), 0.92)
    elif camera:
        d.lathe("Graphite", (0, 0, 0), [(6.6, 1.99), (6.6, 2.74), (5.07, 3.7), (3.55, 3.88)], 32)
        d.cyl("Hub", (0, 0, 3.76), 3.72, 0.52, 28, bevel=0.18)
        for side in (-1, 1):
            d.screw((side * 5.12, 0, 3.28), 0.96)
            d.box("Etched", (side * 2.57, 0, 4.04), (0.62, 3.18, 0.12), 0.04, segments=1)
    else:
        d.lathe("Titanium", (0, 0, 0), [(5.23, 2.42), (5.48, 2.61), (5.48, 3.05), (4.63, 3.43)], 32)
        d.lathe(
            "Graphite",
            (0, 0, 0),
            [
                (4.58, 3.30),
                (4.78, 3.58),
                (4.78, 5.69),
                (4.17, 6.32),
                (3.52, 6.32),
                (3.27, 5.95),
                (3.27, 3.30),
            ],
            6,
            close=True,
        )
        d.tube("Hub", (0, 0, 5.52), 3.42, 1.12, 1.34, 28)
        d.lathe("Titanium", (0, 0, 0), [(2.48, 2.8), (2.48, 6.98), (2.10, 7.31)], 24)
        for h in (6.33, 6.74):
            d.tube("Steel", (0, 0, h), 2.56, 0.14, 0.16, 20)
    d.group = fixed_group
