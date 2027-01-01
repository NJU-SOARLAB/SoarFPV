# Quad motors · 四旋翼电机

[Interactive comparison · 拖动对照](https://www.soar-lab.org/SoarFPV/compare.html#motors) · [Edit the hangar · 下载机库](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.2) · [Aircraft](../README.md#aircraft)

| Previous · 更新前 | Current · 更新后 |
| --- | --- |
| ![VOLT 5 with exposed windings](images/motor-spark5-before.webp) | ![VOLT 5 bell](images/motor-spark5-after.webp) |
| ![Original top ribs](images/motor-crown-before.webp) | ![Six swept vents on the new VOLT 5](images/motor-crown-after.webp) |
| ![MICA 3 old motor](images/motor-whoop3-before.webp) | ![MICA 3 inside the duct](images/motor-whoop3-after.webp) |
| ![ATLAS 7 old motor](images/motor-atlas7-before.webp) | ![ATLAS 7 long-range motor](images/motor-atlas7-after.webp) |
| ![AURA 3S old pod and prop roots](images/motor-aura3s-before.webp) | ![AURA 3S with lowered pod](images/motor-aura3s-after.webp) |
| ![OmniNxt with a copper ring protruding](images/motor-omninxt-before.webp) | ![Inverted OmniNxt assembly](images/motor-omninxt-after.webp) |

The [Blender generator](../tools/outrunner.py) makes a continuous bell sidewall with a rolled edge and through-vents in the end cap. The stator, winding packs and motor leads stay on the arm. A small amount of enamelled copper is visible at a steep angle through the vents of the FPV and research quads. The camera motor has dark insulation. The pusher's cap faces down.

五款四旋翼的定子、绕组和三相引线都固定在机臂一侧。钟罩、桨座和紧固件随桨轴转动。正侧面由连续的金属外壳遮挡，斜看穿越机和科研机的顶盖，能从散热孔看到内部的少量绕线。AURA 3S 的白色底座和橙色饰带固定。OmniNxt 的落地垫在桨保上。MICA 3 缩窄了相机侧板和天线座，给桨尖留出空间。

| Airframe | Bell Ø, mm | Vents | GLB triangles with four bells | GLB bytes |
| --- | ---: | ---: | ---: | ---: |
| MICA 3 | 19.0 | 6 | 63,517 | 456,268 |
| VOLT 5 | 27.8 | 6 | 63,782 | 436,164 |
| ATLAS 7 | 34.0 | 7 | 65,366 | 430,844 |
| AURA 3S | 27.0 | 8 | 71,639 | 446,104 |
| OmniNxt | 21.8 | 6 | 87,463 | 645,688 |

These dimensions describe the game models. Each packed GLB contains one chassis and four placements of one bell mesh. Counts include each placement and exclude the procedural blades. The five files total 2,415,068 bytes, down from 2,506,824 in [preview 1](https://github.com/NJU-SOARLAB/SoarFPV/tree/3ad76a83872b725cd03ec2710de5019124e3735b/public/models). The frame geometry used by the flight solver, propeller diameters and RPM limits are unchanged.

The [WebGPU client](../src/view/models/quad.ts) batches all four bells into one instanced mesh. Each pose uses the associated propeller's rotation and hub centre. When all four rotors are drawn as high-speed discs, the renderer omits the engraved lettering or index marks to suppress strobing. The cap, hub and nut remain visible. In the editable exports look for `Rotor 1` through `Rotor 4`. Each carries a blade group and one of `BellFL`, `BellFR`, `BellRL`, `BellRR` in pilot order.

## Verification

- [Packed models](../tests/quad-motors.test.ts) use the real meshopt decoder. Checks cover the assembly centres, fasteners, ground clearance, stationary windings, independent instance transforms, full sidewalls and the number of open cap vents. A total of 4,320 radial rays probe three heights and 72 azimuths on each of the 20 fast-spinning assemblies.
- [Blender clearance test](../tools/verify-motors.py) uses the exported assemblies. Every blade has to engage its hub. The test checks each turning assembly against the fixed airframe at one-degree increments and checks pairwise separation of the swept disks. All 7,200 sampled poses passed in each of the GLB and Blender sets. This tests the exported geometry at discrete angles and excludes flex and manufacturing tolerances.
- [Matched views](../tools/capture-motors.mjs) use the production WebGPU hangar renderer with a close camera inside the duct where needed. The same script was run against preview 1 and the updated development build. It parks each propeller at the same angle, captures 1280 × 900 pixels and writes WebP directly from the canvas.

## Rebuild

Use [the pinned art tools](art-pipeline.md#rebuild) for Blender Python and gltfpack. The quad-only build needs no scene archives, texture encoder or asset service. The GLBs in `build/quads/public/models/` are candidates for the five matching files under `public/models/`. Inspect them before copying them into a development checkout.

```sh
npm ci
python tools/build_quads.py
node --import tsx --test tests/models.test.ts tests/quad-motors.test.ts
```

The tests read the installed files. For the next commands, run `npm run dev` first, then use a second terminal with a WebGPU-capable Chromium installation.

```sh
node tools/capture-motors.mjs
node tools/previews.mjs --fleet whoop3 spark5 atlas7 aura3s omninxt
node tools/export-fleet.mjs whoop3 spark5 atlas7 aura3s omninxt
python tools/blender_fleet.py build/airframes
python tools/verify-motors.py build/airframes
python tools/verify-motors.py build/airframes --blend
```

The last two commands also work on the extracted hangar download. Use the folder containing all five quadcopters. Run Blender tools only on trusted projects.
