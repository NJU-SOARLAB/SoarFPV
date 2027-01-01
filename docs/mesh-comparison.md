# Meshy 与 Blender 同棚对比 · Asset comparison

[拖动对比 · Interactive comparison](https://www.soar-lab.org/SoarFPV/compare.html)

五组模型均在 Blender Cycles 中渲染。每一组共用相机、灯光、色彩管理与地面，按最长水平边等比缩放，机头对齐。5 寸机均不装桨，便于检查电机。下图是原始模型的离线产品照。游戏通过 WebGPU 实时渲染压缩模型和参数化机体。

Each pair uses the same camera, studio lights, floor, colour management and render settings. The longest horizontal edge sets scale. Both quads have bare shafts for inspection. These are Cycles renders of the source assets. In flight the game draws packed GLB assets and procedural aircraft with WebGPU.

| Meshy · meshy-7.5 | Blender · workshop.py |
| --- | --- |
| ![Generated quad](images/meshy-quad.webp) | ![VOLT 5](images/blender-quad.webp) |
| ![Generated quad from above](images/meshy-top.webp) | ![VOLT 5 from above](images/blender-top.webp) |
| ![Generated lift truck](images/meshy-lift.webp) | ![S 25 E](images/blender-lift.webp) |

## 四轴与叉车 · Quads and forklifts

- **多旋翼**。Meshy 还原了碳纤维纹理、接插件和四个独立电机。俯视时左右臂并不对称。按平均轴距 236 mm 归一化，样品两条对角线约为 216 mm 和 256 mm，相差约 17%。直接把真 X 的螺旋桨装上去会偏心。游戏里三款四轴机都用原创建模，电机支点和力矩臂来自相同尺寸。7 寸机纵向拉长，3 寸机加了完整桨保。
- **叉车**。生成版的车身曲面和漆面磨损很自然，适合远景和重复摆放。手建版有明确的货叉截面、链条节距、油缸、车轮和驾驶台，适合近距离穿行。零号机库左右两侧各有一种。
- **Aircraft**. The generated carbon finish and wiring read well, but the two diagonal wheelbases differ by about 17% of their mean. The simulated ESCs, motor torque arms and animated props use dimensions from the authored hulls. The stretched seven-inch geometry and the guarded three-inch version share that tooling.
- **Forklifts**. Meshy supplies convincing paint wear and rounded castings. The authored truck has explicit tines, cylinders, chain links, tread blocks and controls. Both appear in Hangar Zero.

The VOLT 5 pictures and figures use the [ventilated motor bells](motors.md). Its size is the intermediate GLB before mesh compression. The remaining rows record the original studio comparison. The current WebGPU build uses a new [quantized, silhouette-tested bake](art-pipeline.md) for the yellow Meshy forklift. Its near mesh has 58,144 triangles, its base GLB is 1.78 MiB and its higher-resolution maps stream separately.

| Studio candidate | Triangles | GLB, MiB | Named materials |
| --- | ---: | ---: | ---: |
| Meshy quad, evaluation only | 50,000 | 2.61 | 1 |
| VOLT 5, Blender | 63,782 | 0.93 | 21 |
| Meshy forklift | 37,800 | 2.68 | 1 |
| S 25 E, Blender | 62,736 | 1.02 | 14 |

The Meshy originals had 70,000 triangles each and PBR textures. Runtime candidates use different geometry and texture budgets. A smaller file can require more draw calls. These figures are measurements of the particular exports, not a speed or quality score for either tool. The generated quad is kept out of the game download.

## 固定翼和直升机 · Fixed wings and helicopters

下面三组把 Meshy 原始 GLB 与游戏参数化模型放进同一套 Blender Cycles 灯光中。对照时按生成提示统一配置，练习机不装螺旋桨，喷气机收起轮架，直升机不装主尾桨。右侧原型由游戏的机体、蒙皮和控制面代码生成，再导入 Blender。两边都用原始外形，没有用后期修图消除瑕疵。

| Meshy · meshy-7.5 | SoarFPV · Three.js → Blender |
| --- | --- |
| ![Generated high-wing trainer](images/meshy-trainer.webp) | ![SCOUT 1200](images/soar-trainer.webp) |
| ![Generated sport jet](images/meshy-jet.webp) | ![STRIX T85](images/soar-turbine.webp) |
| ![Generated helicopter](images/meshy-heli.webp) | ![ZEN 700](images/soar-zen700.webp) |

- 生成练习机的前三点轮架和机身曲面很完整。按翼展 1.2 米归一化，两个主轮最低点相差约 0.01 毫米，前轮约高 4.5 毫米。这是静态模型坐标，前轮的差值也与机身摆放角度有关。
- 生成喷气机的进气道、座舱融合和漆面过渡很自然，直升机的旋翼头与尾撑也有丰富细节。三份样品各自只有一个节点，不能直接绕独立铰链驱动舵面、折叠起落架或转动旋翼。飞行版保留了各个转轴和转速通道。
- 同棚检查也暴露了自建版的细节问题。SCOUT 1200 曾经有一小块座舱玻璃穿出机翼。修正了玻璃、翼座和支柱的截面，并根据翼型布置四个安装螺钉。图中为修正后的版本。

Each comparison uses the same Blender setup and the configuration in the corresponding prompt. The trainer has no propeller blades, the jet has retracts up and the helicopter has no main or tail blades. The right column is exported from the game's own procedural airframes. The generated cockpit transitions, painted surfaces and helicopter linkages work well as still models. Each original has one mesh node. Moving parts would require separation and pivot placement before they could respond to controls.

| Shape in the comparison | Original Meshy nodes / triangles | SoarFPV export nodes / triangles |
| --- | ---: | ---: |
| Trainer | 1 / 70,000 | 68 / 42,668 |
| Sport jet | 1 / 70,000 | 45 / 36,846 |
| Helicopter | 1 / 70,000 | 28 / 26,468 |

Counts include parent transforms. They describe the static comparison exports, not the number of draw calls. For the trainer measurement, divide the original model's 1,200 mm reference span by its Z extent of 1.90322554. The minimum Y values over Z < −0.11 and Z > 0.11 are −0.31326419 and −0.31327873. For the nose wheel, use |Z| < 0.11 and X < −0.32, giving −0.30615234. These figures describe one pose and do not predict ground handling. The [20-sample sheet](meshy-gallery.md) lists the production choices.

## Measurement and reproduction

For this specific generated quad, take the upper shaft tips in the original glTF coordinates, using x and z quadrants with |x| and |z| > 0.38 and y > −0.061. The centres of the bounding boxes of the four clusters give diagonals 1.68426 and 1.99335 in the file's arbitrary units. Divide both by their mean, then multiply by 236 mm. This is a geometric check of a single sample.

[workshop.py](../tools/workshop.py) is the editable source of all four authored models. Run under Python with Blender’s bpy module. The tested version was 5.3.1. A Blender installation can run the same script via `blender -b --python tools/workshop.py -- build/art`. [product_shot.py](../tools/product_shot.py) accepts an input file, output PNG, alignment angle in degrees and a view. The generated models used −90° and the authored ones used 0°. For the procedural airframes, [export the comparison GLBs](assets.md#blender) before running the same script. GPU acceleration is optional for baking.

```sh
python tools/workshop.py build/art
python tools/product_shot.py build/art/volt.glb build/art/volt.png 0 hero
python tools/product_shot.py build/art/volt.glb build/art/top.png 0 top
python tools/product_shot.py build/art/lift.glb build/art/lift.png 0 hero
python tools/build_quads.py build/quads
```

The motor pivots and material names survive export so the flight client can animate each bell and apply each pilot's livery. See [asset sources](assets.md) for credits and processing details.
