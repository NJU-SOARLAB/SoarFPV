"""Blender source for the open airfield sheds, pallet racking and cargo.

Dimensions in mm. Front faces +Y in modelling space or -Z in glTF.
python tools/structures.py build/art
"""

import random
import sys
from pathlib import Path
from math import pi, sin, cos, tau

sys.path.insert(0, str(Path(__file__).resolve().parent))
from workshop import BOTH, RX, Model, bpy, material, surfaces

surfaces.update(
    {
        "Clad": ("cad1d0", 0.28, 0.52),
        "Aluminium": ("a1afb3", 0.53, 0.45),
        "Zinc": ("778789", 0.54, 0.5),
        "Glass": ("354f65", 0.52, 0.16),
        "Flashing": ("324150", 0.39, 0.46),
        "Porcelain": ("ede8cf", 0.14, 0.5),
        "Primer": ("d05c29", 0.19, 0.43),
        "Vermilion": ("d54314", 0.24, 0.36),
        "Concrete": ("787a77", 0.0, 0.87),
        "Rack": ("205c8f", 0.25, 0.38),
        "Card": ("b07b48", 0.012, 0.85),
        "Kraft": ("d3ad77", 0.012, 0.85),
        "Paper": ("b79667", 0.012, 0.79),
        "Tape": ("d0ae74", 0.11, 0.38),
        "Plastic": ("316578", 0.1, 0.51),
        "Pine": ("b18452", 0.018, 0.77),
        "Cord": ("48525b", 0.56, 0.51),
        "Crimp": ("928b7d", 0.44, 0.61),
    }
)
face = (pi / 2, 0, pi)
opposite = (pi / 2, 0, -pi / 2)


def shed(d):
    b, rod, beam = d.box, d.rod, d.bar
    d.group = "Footings and timber runners"
    for s in BOTH:
        b("Concrete", (s * 11370, 0, 183), (255, 10800, 366))
        for k in range(5):
            y = k * 2650 - 5300
            b("Flashing", (s * 11170, y, 2660), (175, 78, 5320))
            for f in BOTH:
                b("Zinc", (s * 11170, y + f * 79, 2660), (242, 29, 5320))
            for z in [900, 2670, 3940, 4907]:
                b("Aluminium", (s * 11224, y, z), (94, 2557, 87))
            for i in range(5):
                b("Primer" if i % 2 == 0 else "Graphite", (s * 11170, y, i * 183 + 327), (248, 202, 183))
        rod("Zinc", (s * 11510, -5270, 155), (s * 11510, -5270, 5400), 57)
        for j in range(4):
            d.cyl("Flashing", (s * 11510, -5270, 623 + 1460 * j), 66, 54, 10)
    d.group = "Side cladding"
    for s in BOTH:
        x = s * 11370
        b("Clad", (x, 0, 2770), (86, 10887, 5430))
        b("Primer", (x + s * 48, 0, 862), (28, 10910, 1210))
        b("Flashing", (x + s * 59, 0, 263), (38, 10936, 227))
        for i in range(66):
            y = i * 163 - 5318
            b("Aluminium", (x + s * 44, y, 3428), (42, 22, 3920))
            b("Primer", (x + s * 61, y, 859), (37, 22, 1210))
        for z in [1478, 1562, 3838, 4929]:
            b("Flashing", (x + s * 92, 0, z), (48, 10939, 55))
        for k in range(4):
            y = 2594 * k - 3886
            for t in BOTH:
                xx = x + t * 122
                b("Flashing", (xx, y, 4392), (41, 2371, 970))
                b("Glass", (xx + t * 24, y, 4392), (14, 2236, 836))
                b("Zinc", (xx + t * 41, y, 4493), (39, 2260, 49))
                for j in [-1, 0, 1]:
                    b("Aluminium", (xx + t * 42, y + 563 * j, 4392), (53, 34, 872))
            b("Zinc", (x + 91 * s, y, 4927), (233, 2458, 59), 0, (0, 0.12 * s, 0))
        # Side exit, threshold, push bar, inspection window and awning.
        for t in BOTH:
            xx = x + t * 105
            b("Flashing", (xx, 3851, 1170), (121, 1270, 2340))
            b("Aluminium", (xx + 79 * t, 3851, 1110), (78, 1061, 2220))
            b("Flashing", (xx + 124 * t, 3851, 1639), (26, 611, 494))
            b("Glass", (xx + 153 * t, 3851, 1639), (36, 542, 419))
            b("Zinc", (xx + 161 * t, 3851, 1052), (65, 865, 68))
            b("Signal", (xx + 100 * t, 3851, 2553), (160, 854, 69))
            b("Flashing", (xx + 100 * t, 3851, 2623), (188, 919, 96))
    d.group = "Gable wall"
    b("Clad", (0, -5390, 2695), (22789, 123, 5390))
    d.panel("Clad", (0, -5390, 5390), [(-11400, -6), (11400, -6), (0, 849)], 119, rot=RX)
    for j in range(-35, 36):
        x = j * 319
        b("Aluminium", (x, -5464, 2715), (28, 40, 5389))
        if j % 6 == 0:
            b("Flashing", (x, -5235, 2727), (136, 209, 5454))
    for z in [549, 938, 2715, 3800, 5240]:
        b("Zinc", (0, -5228, z), (22629, 76, 75))
    for s in BOTH:
        # Vent stacks and electric switchgear mounted to the wall.
        x = s * 8960
        b("Flashing", (x, -5259, 3950), (1273, 282, 1261))
        for i in range(12):
            b("Zinc", (x, -5110, 3449 + 92 * i), (1120, 66, 78), 0, (0.46, 0, 0))
        for k in range(3):
            b("Aluminium", (s * 8190 + k * 456, -5150, 1394), (414, 322, 860), 24)
            b("Flashing", (s * 8190 + k * 456, -4977, 1518), (258, 26, 217))
            for j in range(3):
                d.cyl(
                    "Red" if j == 1 else "Signal",
                    (s * 8190 + k * 456 + j * 88 - 88, -4957, 1260),
                    21,
                    21,
                    8,
                    RX,
                )
        for i in range(4):
            rod("Graphite", (x + i * 55, -5207, 1481), (x + i * 55, -5207, 3294), 17)
    # Roller shutter at the back, inset vision panels.
    b("Flashing", (0, -5265, 2072), (8655, 225, 4144))
    for i in range(20):
        b("Aluminium" if i not in (6, 7) else "Primer", (0, -5122, 101 + i * 197), (8196, 77, 186))
    for j in range(7):
        b("Graphite", ((j - 3) * 1134, -5058, 2292), (979, 62, 451), 20)
        b("Glass", ((j - 3) * 1134, -5014, 2292), (889, 34, 374), 12)
    d.group = "Roof trusses"
    for j in range(-2, 3):
        y = j * 2630
        b("Flashing", (0, y, 5271), (22711, 108, 116))
        for s in BOTH:
            beam("Zinc", (0, y, 6130), (s * 11338, y, 5460), 108, 88)
            for i in range(10):
                x = (i + 0.5) * 1112 * s
                h = 6078 - i * 66
                beam("Zinc", (x - 556 * s, y, 5301), (x, y, h), 65)
                beam("Zinc", (x + 556 * s, y, 5301), (x, y, h), 65)
        for k in range(-2, 3):
            b("Flashing", (3760 * k, y, 5187), (2125, 192, 86))
            b("Signal", (3760 * k, y, 5136), (1996, 121, 37))
    d.group = "Sliding door tracks"
    for z in [5144, 5265, 5397]:
        b("Flashing", (0, 5399, z), (23000, 188, 68))
    b("Primer", (0, 5509, 5327), (23020, 105, 335))
    b("Zinc", (0, 5570, 5549), (23050, 149, 91))
    for s in BOTH:
        b("Flashing", (11232 * s, 5375, 2620), (272, 328, 5240))
        for j in range(6):
            b("Sulfur" if j % 2 else "Black", (11233 * s, 5557, 365 + j * 196), (272, 34, 196))
        for x in [2018, 6791, 10702]:
            b("Graphite", (s * x, 5600, 5340), (436, 152, 194))
            b("Signal", (s * x, 5688, 5340), (342, 52, 104))
    d.group = "Standing seam roof"
    for s in BOTH:
        angle = s * 0.066
        b("Zinc", (s * 5732, 0, 5813), (11610, 11241, 155), 0, (0, angle, 0))
        for k in range(-19, 20):
            b("Aluminium", (s * 5732, k * 278, 5901), (11560, 22, 45), 0, (0, angle, 0))
        b("Flashing", (s * 11520, 0, 5419), (270, 11230, 212))
        for q in BOTH:
            vx = 5732 * s
            b("Flashing", (vx, 5614 * q, 5805), (11532, 92, 230), 0, (0, angle, 0))
            b("Primer", (vx, 5668 * q, 5791), (11532, 28, 118), 0, (0, angle, 0))
        for j in (-1, 0, 1):
            y = j * 3233
            b("Flashing", (s * 4313, y, 6040), (5747, 1125, 113), 0, (0, angle, 0))
            b("Glass", (s * 4313, y, 6101), (5633, 1060, 52), 0, (0, angle, 0))
            for i in range(-3, 4):
                b("Aluminium", (s * (4313 + i * 773), y, 6140 - i * 51), (50, 1115, 34), 0, (0, angle, 0))
    b("Aluminium", (0, 0, 6236), (370, 11330, 103))
    for x in (-8563, 8563):
        for y in (-3053, 3053):
            b("Flashing", (x, y, 5849), (1451, 1355, 430), 18)
            b("Aluminium", (x, y, 6106), (1460, 1377, 136), 17)
            d.cyl("Black", (x, y, 6177), 534, 24, 24)
            for j in range(7):
                a = j * tau / 7
                b("Zinc", (x + cos(a) * 238, y + sin(a) * 238, 6200), (498, 146, 22), 0, (0, 0, a + 0.28))
            for k in range(-4, 5):
                b("Flashing", (x + k * 116, y, 6233), (22, 1090, 22))
            for s in BOTH:
                for z in range(4):
                    b("Zinc", (x, y + s * 694, 5733 + z * 83), (1374, 28, 31))
    b("Flashing", (0, 5682, 5664), (3560, 68, 770))
    d.label("White", "S O A R", (0, 5723, 5655), 621, face, 0.17)


def racking(d):
    b = d.box
    rng = random.Random(6641)
    d.group = "Uprights"
    for s in BOTH:
        for x in (-2960, 0, 2960):
            y = s * 987
            b("Rack", (x, y, 3010), (101, 131, 6020))
            b("Graphite", (x, y + s * 67, 2978), (25, 7, 5104))
            b("Flashing", (x, y, 24), (285, 291, 42))
            b("Sulfur", (x, y, 236), (175, 175, 407))
            for j in range(7):
                d.bar("Rack", (x, -975, 120 + 829 * j), (x, 975, 896 + j * 829), 49, 32)
                b("Rack", (x, 0, 227 + 829 * j), (63, 1935, 55))
    for floor in range(4):
        z = 181 + 1455 * floor
        d.group = f"Bay {floor + 1}"
        for sign in BOTH:
            b("Primer", (0, sign * 1001, z), (5981, 131, 135))
            b("Vermilion", (0, sign * 1069, z + 13), (5981, 14, 14))
            for j in (-2, -1, 0, 1, 2):
                b("Zinc", (1127 * j, 0, z), (116, 1922, 99))
        for j in range(4):
            x = (j - 1.5) * 1453
            if floor == 3 and j == 1:
                continue
            b("White", (x, 1074, z), (367, 15, 86))
            b("Graphite", (x + 63, 1083, z), (172, 8, 53))
            for c in range(5):
                b("Graphite", (x - 137 + c * 19, 1083, z), (6 + c % 2 * 5, 9, 60))
            # Two-way fork entries and a slatted wood deck.
            for s in [-1, 0, 1]:
                b("Pine", (x + s * 557, 0, z + 122), (112, 1690, 96))
            for k in range(-4, 5):
                b("Paper", (x, k * 188, z + 195), (1297, 151, 63))
            kind = (floor * 3 + j) % 4
            h = rng.randint(783, 1128)
            if kind == 1:
                b("Plastic", (x, 0, z + 635), (1205, 1611, 819), 50)
                for sign in BOTH:
                    b("Crimp", (x, sign * 817, z + 645), (1240, 32, 96))
                    for i in range(-2, 3):
                        b("Crimp", (x + i * 239, sign * 821, z + 645), (14, 36, 816))
                b("Cord", (x, 0, z + 1069), (1219, 1630, 42))
                d.cyl("Red", (x, 0, z + 1119), 128, 85, 14)
            else:
                count = 2 if kind == 0 else 1
                for k in range(count):
                    xx = x + (k - (count - 1) / 2) * 633
                    width = 1237 / count
                    rows = 2 if kind == 2 else 1
                    for row in range(rows):
                        hh = h / rows
                        level = z + 226 + (row + 0.5) * hh
                        card = rng.choice(["Card", "Kraft", "Paper"])
                        b(card, (xx, 0, level), (width, 1649, hh - 9), 13, segments=1)
                        b("Tape", (xx, 0, level + hh * 0.5 - 5), (83, 1655, 6))
                        b("Tape", (xx, 828, level + hh * 0.5 - 63), (83, 12, 126))
                        b("Porcelain", (xx - width * 0.18, 829, level + hh * 0.17), (239, 11, 160))
                        for m in range(5):
                            b(
                                "Graphite",
                                (xx - width * 0.18 - 65 + m * 27, 836, level + hh * 0.17 + 27),
                                (10 + 7 * (m % 2), 8, 57),
                            )
                        for m in range(2):
                            b(
                                "Graphite",
                                (xx - width * 0.18 - 10, 836, level + hh * 0.17 - 28 - 24 * m),
                                (133 + m * 31, 8, 8),
                            )
                        if kind != 0:
                            for side in BOTH:
                                b("Cord", (xx + side * width * 0.36, 0, level), (22, 1659, hh + 4))
                                b("Card", (xx + side * width * 0.36, 830, level + hh * 0.5 - 49), (91, 14, 90))


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    folder = Path(args[0] if args else "build/art").resolve()
    folder.mkdir(parents=True, exist_ok=True)
    for name, create in [("shed", shed), ("racking", racking)]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        material.cache_clear()
        model = Model()
        create(model)
        model.save(folder, name)
