# Meshy 与 Blender 同棚对比 · Asset comparison

两组模型均在 Blender Cycles 中渲染。每一组共用相机、灯光、色彩管理与地面，按最长水平边等比缩放，机头对齐。5 寸机均不装桨，便于检查电机。下图是原始模型的离线产品照。游戏使用压缩后的 GLB 和实时 WebGPU 渲染。

Each pair uses the same camera, studio lights, floor, colour management and render settings. The longest horizontal edge sets scale. Both quads have bare shafts for inspection. These are Cycles renders of the source assets. In flight the game draws packed GLB files in real time.

| Meshy · meshy-7.5 | Blender · workshop.py |
| --- | --- |
| ![Generated quad](images/meshy-quad.webp) | ![VOLT 5](images/blender-quad.webp) |
| ![Generated quad from above](images/meshy-top.webp) | ![VOLT 5 from above](images/blender-top.webp) |
| ![Generated lift truck](images/meshy-lift.webp) | ![S 25 E](images/blender-lift.webp) |

## 结论 · Findings

- **多旋翼**。Meshy 还原了碳纤维纹理、接插件和四个独立电机。俯视时左右臂并不对称。按平均轴距 236 mm 归一化，样品两条对角线约为 216 mm 和 256 mm，相差约 17%。直接把真 X 的螺旋桨装上去会偏心。游戏里三款四轴机都用原创建模，电机支点和力矩臂来自相同尺寸。7 寸机纵向拉长，3 寸机加了完整桨保。
- **叉车**。生成版的车身曲面和漆面磨损很自然，适合远景和重复摆放。手建版有明确的货叉截面、链条节距、油缸、车轮和驾驶台，适合近距离穿行。零号机库左右两侧各有一种。
- **Aircraft**. The generated carbon finish and wiring read well, but the two diagonal wheelbases differ by about 17% of their mean. The simulated ESCs, motor torque arms and animated props use dimensions from the authored hulls. The stretched seven-inch geometry and the guarded three-inch version share that tooling.
- **Forklifts**. Meshy supplies convincing paint wear and rounded castings. The authored truck has explicit tines, cylinders, chain links, tread blocks and controls. Both appear in Hangar Zero.

| Runtime candidate | Triangles | GLB, MiB | Material groups |
| --- | ---: | ---: | ---: |
| Meshy quad, evaluation only | 50,000 | 2.61 | 1 |
| VOLT 5, Blender | 63,934 | 1.09 | 17 |
| Meshy forklift | 37,800 | 2.68 | 1 |
| S 25 E, Blender | 62,736 | 1.02 | 14 |

The Meshy originals had 70,000 triangles each and PBR textures. Runtime candidates use different geometry and texture budgets. A smaller file can require more draw calls. These figures are measurements of the particular exports, not a speed or quality score for either tool. The generated quad is kept out of the game download.

### Measurement and reproduction

For this specific generated quad, take the upper shaft tips in the original glTF coordinates, using x and z quadrants with |x| and |z| > 0.38 and y > −0.061. The centres of the bounding boxes of the four clusters give diagonals 1.68426 and 1.99335 in the file's arbitrary units. Divide both by their mean, then multiply by 236 mm. This is a geometric check of a single sample.

[workshop.py](../tools/workshop.py) is the editable source of all four authored models. Run under Python with Blender’s bpy module. The tested version was 5.3.1. A Blender installation can run the same script via `blender -b --python tools/workshop.py -- build/art`. [product_shot.py](../tools/product_shot.py) accepts an input file, output PNG, alignment angle in degrees and a view. The generated models used −90° and the authored ones used 0°. GPU acceleration is optional for baking.

```sh
python tools/workshop.py build/art
python tools/product_shot.py build/art/volt.glb build/art/volt.png 0 hero
python tools/product_shot.py build/art/volt.glb build/art/top.png 0 top
python tools/product_shot.py build/art/lift.glb build/art/lift.png 0 hero
for name in mica volt atlas; do
  gltfpack -i "build/art/$name.glb" -o "public/models/$name.glb" -tw -tq 10 -km
done
gltfpack -i build/art/lift.glb -o public/models/lift.glb -tw -tq 9 -km
```

The model names must survive export so the flight client can set each pilot's livery. See [asset sources](assets.md) for credits and processing details.
