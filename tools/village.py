"""Create two alpine building types and an RC maintenance bench, in mm.
Run with Python + bpy or Blender's background interpreter as for structures.py.
"""

from pathlib import Path
from math import atan2, hypot
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from workshop import Model, material, BOTH, RX, bpy
from structures import surfaces

surfaces.update(
    {
        "Timber": ("9b6646", 0.02, 0.72),
        "Walnut": ("583c31", 0.02, 0.68),
        "Clay": ("944538", 0.02, 0.86),
        "Cedar": ("b45a39", 0.04, 0.72),
        "Siding": ("c35c43", 0.035, 0.86),
        "Slate": ("424c52", 0.23, 0.63),
        "Plaster": ("dfd6c3", 0.01, 0.85),
        "Warm": ("f3c37d", 0.03, 0.36),
        "Sill": ("d4c6ac", 0.06, 0.77),
        "Foundation": ("78716a", 0.015, 0.89),
        "Panel": ("232b40", 0.52, 0.25),
        "Gasket": ("262629", 0.09, 0.75),
    }
)


def roof(d, half, depth, wall, rise, barn):
    b = d.box
    d.group = "Roof structure"
    slope = atan2(rise, half)
    length = hypot(half, rise)
    paint = "Zinc" if barn else "Slate"
    for side in BOTH:
        rot = (0, side * slope, 0)
        cx = side * half / 2
        mid = wall + rise / 2
        b(paint, (cx, 0, mid), (length + 230, depth * 2, 140), 0, rot)
        for i in range(-16, 17):
            b("Flashing" if barn else "Zinc", (cx, i * depth / 16, mid + 81), (length + 240, 29, 52), 0, rot)
        for sign in BOTH:
            b("Walnut", (cx, sign * (depth - 53), mid - 149), (length + 451, 156, 221), 0, rot)
            b("Sill", (cx, sign * (depth + 31), mid - 144), (length + 460, 29, 128), 0, rot)
            b("Flashing", (cx, sign * (depth + 43), mid + 11), (length + 292, 51, 74), 0, rot)
        b("Graphite", (side * half, 0, wall - 81), (210, 2 * depth, 171))
        for sign in BOTH:
            x = side * (half - 317)
            y = sign * (depth - 552)
            d.rod("Zinc", (x, y, 91), (x, y, wall), 51, 8)
            d.rod("Zinc", (x, y, wall - 166), (side * half, y, wall - 47), 52, 8)
            for z in [473, 1850, 3045]:
                d.cyl("Flashing", (x, y, z), 63, 51, 8)
        if not barn and side == 1:
            d.group = "Solar collectors"
            for j in range(-2, 3):
                x = side * half * 0.55
                z = mid - 0.05 * rise + 228
                b("Aluminium", (x, j * 1540, z), (length * 0.56, 1501, 109), 0, rot)
                b("Panel", (x, j * 1540, z + 74), (length * 0.546, 1450, 58), 0, rot)
                for i in range(-4, 5):
                    b("Zinc", (x, j * 1540 + i * 142, z + 112), (length * 0.54, 9, 9), 0, rot)
    b("Graphite", (0, 0, wall + rise + 58), (280, 2 * depth + 185, 116))
    if not barn:
        d.group = "Stone chimney"
        b("Foundation", (-2510, -2384, wall + 1335), (992, 846, 3114))
        for k in range(7):
            b("Concrete", (-2510, -2384, wall + 1841 + k * 163), (1033, 884, 27))
        b("Flashing", (-2510, -2384, wall + 2950), (1290, 1149, 174))
        for x in [-2704, -2291]:
            d.cyl("Zinc", (x, -2384, wall + 3249), 145, 541, 12)
            d.cyl("Graphite", (x, -2384, wall + 3547), 195, 104, 12)


def window(d, x, y, z, w, h, normal, warm=False):
    def item(m, dist, dz, width, depth, height, offset=0):
        if normal[0]:
            d.box(m, (x + normal[0] * dist, y + offset, z + dz), (depth, width, height))
        else:
            d.box(m, (x + offset, y + normal[1] * dist, z + dz), (width, depth, height))

    item("Walnut", 46, 0, w + 211, 143, h + 167)
    item("Warm" if warm else "Glass", 125, 0, w, 41, h)
    item("Sill", 159, 0, 62, 37, h)
    item("Sill", 157, h * 0.18, w, 37, 63)
    item("Sill", 144, -h * 0.5 - 87, w + 300, 245, 92)
    for side in BOTH:
        item("Flashing", 121, 0, 35, 63, h, side * w * 0.5)


def home(d, barn=False):
    b = d.box
    half = 4910 if barn else 5210
    depth = 5710 if barn else 4660
    wall = 4850 if barn else 5760
    rise = 2910 if barn else 2380
    d.group = "Foundation"
    b("Foundation", (0, 0, 330), (half * 2 + 160, depth * 2 + 160, 660))
    d.group = "Siding and corner posts"
    panel = "Clay" if barn else "Plaster"
    beam = "Sill" if barn else "Walnut"
    b(panel, (0, 0, wall / 2 + 237), (2 * half, 2 * depth, wall - 514))
    if not barn:
        b("Timber", (0, 0, wall * 0.755), (2 * half + 56, 2 * depth + 56, wall * 0.459))
    for s in BOTH:
        y = depth * s
        x = half * s
        d.panel(
            "Cedar" if barn else "Timber", (0, y, wall - 43), [(-half, 0), (half, 0), (0, rise)], 118, rot=RX
        )
        for i in range(-19, 20):
            width = i * (half - 128) / 19
            h = wall - 690 if barn else wall / 2 - 229
            b("Siding" if barn else "Pine", (width, y + s * 35, wall - h / 2 - 30), (56, 77, h))
            b(
                "Siding" if barn else "Timber",
                (x + s * 36, i * (depth - 144) / 19, wall - h / 2 - 30),
                (82, 52, h),
            )
        for side in BOTH:
            b(beam, (x, y * side, wall / 2), (203, 188, wall + 168))
        for z in [673, wall - 111]:
            b(beam, (0, y + 71 * s, z), (2 * half + 76, 128, 186))
            b(beam, (x + 68 * s, 0, z), (124, 2 * depth + 84, 164))
        for side in BOTH:
            d.bar(beam, (0, y + 112 * s, wall + rise), (side * half, y + 112 * s, wall), 147, 141)
            d.bar(beam, (0, y + 112 * s, wall + 42), (side * half * 0.51, y + 112 * s, wall + rise * 0.49), 144)
        d.bar(beam, (0, y + 113 * s, wall + 69), (0, y + 113 * s, wall + rise), 138)
        d.group = "Windows"
        if barn:
            for k in [-2, -1, 0, 1, 2]:
                window(d, x, k * 1970, 3278, 1044, 745, (s, 0))
            d.group = "Rolling doors"
            for side in BOTH:
                cx = side * 1315
                b("Walnut", (cx, y + s * 132, 1810), (2607, 186, 3521))
                for k in range(8):
                    b("Cedar", (cx + (k - 3.5) * 311, y + s * 229, 1807), (301, 26, 3419))
                for direction in BOTH:
                    d.bar(
                        "Sill",
                        (cx - 1180, y + s * 264, 1801 + direction * 1612),
                        (cx + 1180, y + s * 264, 1801 - direction * 1612),
                        121,
                    )
                b("Sill", (side * 2597, y + s * 258, 1790), (132, 107, 3561))
            b("Flashing", (0, y + s * 237, 3662), (6571, 151, 149))
            window(d, 0, y, wall + 774, 1171, 974, (0, s))
        else:
            for i in [-1, 0, 1]:
                for z in [1660, 4300]:
                    window(d, x, 2820 * i, z, 1421, 1503, (s, 0), i == 1 and z > 3000)
                    if i or z > 2000:
                        window(d, i * 3240, y, z, 1771, 1517, (0, s))
            d.group = "Doors and outdoor lights"
            b("Walnut", (0, y + s * 65, 1513), (1442, 211, 2272))
            b("Timber", (0, y + s * 185, 1397), (1222, 71, 2030))
            for i in [-1, 1]:
                b("Glass", (i * 263, y + s * 232, 1806), (424, 71, 895))
            b("Gold", (486, y + s * 285, 1397), (174, 68, 54))
            for i in [-1, 1]:
                b("Signal", (926 * i, y + 211 * s, 2188), (143, 153, 283))
                b("Graphite", (926 * i, y + 211 * s, 2337), (219, 203, 59))
            d.group = "Balconies"
            b("Walnut", (0, y + s * 648, 3155), (2 * half + 52, 1332, 202))
            for i in range(-14, 15):
                b("Timber", (i * 342, y + s * 1276, 3719), (134, 116, 891))
            b("Walnut", (0, y + s * 1276, 4150), (9961, 181, 128))
            for i in [-1, 1]:
                b("Timber", (i * 4652, y + s * 1273, 1812), (135, 136, 2807))
                d.bar("Walnut", (i * 4191, y + s * 211, 2157), (i * 4191, y + s * 1259, 3043), 121)
            for i in range(4):
                b("Foundation", (0, y + s * (881 - 155 * i), 96 * i + 50), (2238, 1691 - i * 310, 104))
    roof(d, half + 518, depth + 552, wall, rise, barn)


def bench(d):
    b = d.box
    d.group = "Sliding tool drawers"
    for side in BOTH:
        x = side * 840
        b("Graphite", (x, 0, 443), (593, 730, 806), 26)
        for s in BOTH:
            b("Rubber", (x + s * 212, 0, 44), (69, 608, 88))
        for k in range(6):
            z = 125 + k * 125
            b("Rack" if side < 0 else "Primer", (x, 364, z), (556, 38, 113), 8)
            b("Aluminium", (x, 389, z + 29), (477, 43, 22), 6)
            b("Paper", (x + 176, 386, z - 17), (94, 5, 29))
    d.group = "Butcher block"
    b("Pine", (0, 0, 888), (2504, 837, 85), 9)
    for i in range(11):
        b("Timber", (0, i * 74 - 370, 931), (2483, 3, 3))
    b("Graphite", (0, 66, 936), (1097, 577, 12))
    d.group = "Tool wall"
    b("Rack", (0, -363, 1485), (2318, 73, 1036), 19)
    for s in BOTH:
        b("Flashing", (s * 1162, -363, 1459), (69, 94, 1217))
    for i in range(-27, 28):
        for j in range(8):
            b("Graphite", (i * 39, -323, 1103 + j * 102), (12, 7, 9))
    for k in range(7):
        x = k * 69 - 953
        d.rod("Steel", (x, -271, 1282), (x, -271, 1540 + k * 32), 9, 8)
        d.cyl("Rubber", (x, -271, 1216), 24, 146, 8)
        d.cyl("Sulfur", (x, -271, 1201), 25, 58, 8)
    for i in range(6):
        x = 109 + i * 159
        b("Plastic", (x, -221, 1586), (139, 194, 101), 9)
        b("White", (x, -118, 1586), (88, 8, 33))
        b("Graphite", (x, -207, 1649), (129, 174, 4))
    b("Flashing", (0, -186, 2041), (2460, 438, 83), 11)
    b("Signal", (0, -102, 1997), (2140, 266, 12))
    d.group = "Solder station"
    b("Rail", (-820, 15, 1059), (529, 421, 254), 15)
    b("Black", (-820, 233, 1075), (465, 22, 163), 5)
    b("Signal", (-908, 245, 1102), (189, 6, 55))
    for x in [-730, -656]:
        d.cyl("Aluminium", (x, 255, 1074), 24, 39, 12, RX)
    d.wire(
        "Black", [(-825, 245, 1029), (-777, 337, 933), (-398, 321, 959), (-317, 178, 952), (-411, 85, 997)], 6
    )
    d.group = "Chargers and LiPo cases"
    for i in range(3):
        x = 621 + i * 168
        b("Black", (x, 27, 994), (147, 252, 121), 9)
        b("Amber", (x, 77, 1055), (151, 43, 10))
        b("Lime", (x, 148, 1005), (113, 16, 54))
        d.wire("Red", [(x, -61, 1042), (x - 44, -123, 1139), (x + 22, -133, 1183), (x + 44, -183, 1046)], 5)
    for s in BOTH:
        b("Titanium", (s * 156, -238, 1338), (63, 158, 479))
        d.rod("Steel", (s * 156, -159, 1551), (s * 237, 81, 1324), 11)
        d.cyl("Graphite", (s * 237, 81, 1324), 59, 32, 18)
        d.cyl("Signal", (s * 237, 81, 1306), 49, 8, 18)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    folder = Path(args[0] if args else "build/art").resolve()
    folder.mkdir(parents=True, exist_ok=True)
    for name, fn in [("lodge", home), ("barn", lambda m: home(m, True)), ("bench", bench)]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        material.cache_clear()
        model = Model()
        fn(model)
        model.save(folder, name)
