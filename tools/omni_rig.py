"""Measure an optional local OmniNxt research reference without importing its code.

python tools/omni_rig.py /path/to/tools-OmniNxtSimulator > src/sim/omninxt.json

Only numerical measurements are emitted. No vertices or materials are copied.
See docs/assets.md for the source revision and the reference frames.
"""
import ast
import json
import math
from pathlib import Path
import sys
from pxr import Usd, UsdGeom, UsdPhysics

root = Path(sys.argv[1]) / 'apps' / 'vehicles'
scene = Usd.Stage.Open(str(root / 'assets' / 'omninxt.usd'), load=Usd.Stage.LoadNone)
if UsdGeom.GetStageUpAxis(scene) != 'Z' or UsdGeom.GetStageMetersPerUnit(scene) != 1:
    raise ValueError('Expected a Z-up scene in metres')

body = scene.GetPrimAtPath('/vehicle/body')
cg = UsdPhysics.MassAPI(body).GetCenterOfMassAttr().Get()
hinges = [UsdPhysics.RevoluteJoint(p).GetLocalPos0Attr().Get()
          for p in scene.Traverse() if p.IsA(UsdPhysics.RevoluteJoint)]
if len(hinges) != 4 or len({(abs(x), abs(y), z) for x,y,z in hinges}) != 1:
    raise ValueError('Expected a symmetric four-rotor frame')
x, y, z = hinges[0]
extents = UsdGeom.BBoxCache(Usd.TimeCode.Default(), ['default','render']).ComputeLocalBound(body)
extent = extents.ComputeAlignedRange()

# Extract literal fields only. Simulation software, ROS and Isaac Lab are
# not dependencies of the measurement tool.
configs = {}
for a in ast.walk(ast.parse((root / 'omninxt.py').read_text())):
    if not (isinstance(a, ast.Assign) and isinstance(a.value, ast.Dict)
            and isinstance(a.targets[0], ast.Name)):
        continue
    fields = {}
    for key, value in zip(a.value.keys, a.value.values):
        try:
            fields[ast.literal_eval(key)] = ast.literal_eval(value)
        except (ValueError, TypeError):
            pass
    configs[a.targets[0].id] = fields

def mm(metres):
    return round(metres * 1000, 2)

def mount(name):
    # Forward/left/up -> right/up/back. Azimuth is clockwise from the nose.
    c = configs[name + '_camera_config']
    front, left, up = c['position']
    yaw = round(math.degrees(math.atan2(-left, front)))
    if name != 'mono_depth':
        w, _, _, qz = c['quaternion']
        if abs(yaw + math.degrees(2 * math.atan2(qz,w))) > .1:
            raise ValueError('Expected radially oriented cameras')
    return dict(right=mm(-left) or 0, up=mm(up-cg[2]), back=mm(-front), yaw=yaw)

print(json.dumps(dict(
    motorX=mm(abs(y)), motorZ=mm(abs(x)), hubY=mm(z-cg[2]),
    ground=mm(extent.GetMin()[2]-cg[2]),
    width=mm(extent.GetSize()[1]), length=mm(extent.GetSize()[0]),
    idleRPM=int(configs['config']['min_rpm']), maxRPM=int(configs['config']['max_rpm']),
    fullFov=int(configs['right_front_camera_config']['fov']),
    mounts=[mount(name) for name in ('mono_depth', 'right_front', 'right_back', 'left_back', 'left_front')]
), indent=2))
