# Meshy 样品清单 · Generated asset sheet

这里列出 20 个独立生成结果。图片来自生成服务随模型提供的预览，保留原像素尺寸和透明通道并转为 WebP。它们用于查看构图和外形。判断入库时还检查了原始 GLB、部件划分、尺寸与游戏内效果。可参阅[提示词](meshy-prompts.json)、[同棚渲染](mesh-comparison.md)和[飞行实拍](flights.md)。

These preview images came with the generated assets and were encoded as WebP. They illustrate the raw designs. For a consistent camera and lighting see the [Cycles comparisons](mesh-comparison.md). For the runtime result see the [flight gallery](flights.md).

| 平衡重叉车 · Forklift | 机场消防车 · Fire tender | 牵引车 · Tug | 移动电源车 · Generator |
| --- | --- | --- | --- |
| ![Forklift](meshy/forklift.webp) | ![Fire tender](meshy/fire.webp) | ![Tug](meshy/tug.webp) | ![Generator](meshy/utility.webp) |

| 工具柜 · Tool cabinet | 塔台 · Tower | 雷达站 · Radar station | 厢式车 · Van |
| --- | --- | --- | --- |
| ![Tool cabinet](meshy/cabinet.webp) | ![Tower](meshy/tower.webp) | ![Radar station](meshy/satel.webp) | ![Van](meshy/van.webp) |

| 双门轿跑 · Coupé | 掀背车 · Hatchback | 山地木屋 · Lodge | 灯塔 · Lighthouse |
| --- | --- | --- | --- |
| ![Coupé](meshy/coupe.webp) | ![Hatchback](meshy/hatch.webp) | ![Lodge](meshy/villa.webp) | ![Lighthouse](meshy/lighthouse.webp) |

| 集装箱船 · Container ship | 码头吊机 · Harbour crane | 砂岩 · Sandstone | 针叶树 · Fir tree |
| --- | --- | --- | --- |
| ![Container ship](meshy/cargo.webp) | ![Harbour crane](meshy/crane.webp) | ![Sandstone](meshy/rock.webp) | ![Fir tree](meshy/pine.webp) |

| 5 寸机样品 · 5″ quad | 高翼练习机 · Trainer | 运动喷气机 · Sport jet | F3C 机身 · F3C body |
| --- | --- | --- | --- |
| ![5″ quad](meshy/volt.webp) | ![Trainer](meshy/trainer.webp) | ![Sport jet](meshy/jet.webp) | ![F3C body](meshy/heli.webp) |

## 入库情况 · Runtime conversion

每份原始 GLB 都有 70,000 个三角形、1 个节点和 1 份材质。15 份场景模型从 525.91 MiB 打包为 19.47 MiB，共 334,334 个三角形。四架生成样机保留用于外观评估。林地使用基于实景扫描生成的多面树冠，配合实例剔除和地面遮蔽。

Each original GLB contained a single node, a single material and 70,000 triangles. The table counts triangle primitives in the exported file once, before instancing or runtime LOD selection. Sizes are binary MiB on disk before HTTP transfer compression. Evaluation assets are excluded from the game download.

| Asset | Original MiB | Packed triangles | Packed MiB | In game |
| --- | ---: | ---: | ---: | --- |
| 平衡重叉车 · Forklift | 32.71 | 37,800 | 2.68 | [forklift.glb](../public/models/forklift.glb) |
| 机场消防车 · Fire tender | 32.79 | 31,000 | 1.56 | [mesh-fire.glb](../public/models/mesh-fire.glb) |
| 牵引车 · Tug | 36.61 | 22,000 | 0.96 | [mesh-tug.glb](../public/models/mesh-tug.glb) |
| 移动电源车 · Generator | 35.33 | 20,498 | 0.87 | [mesh-utility.glb](../public/models/mesh-utility.glb) |
| 工具柜 · Tool cabinet | 31.46 | 12,998 | 0.53 | [mesh-cabinet.glb](../public/models/mesh-cabinet.glb) |
| 塔台 · Tower | 37.01 | 28,498 | 2.24 | [mesh-tower.glb](../public/models/mesh-tower.glb) |
| 雷达站 · Radar station | 38.46 | 21,000 | 1.40 | [mesh-satel.glb](../public/models/mesh-satel.glb) |
| 厢式车 · Van | 24.32 | 18,998 | 0.71 | [mesh-van.glb](../public/models/mesh-van.glb) |
| 双门轿跑 · Coupé | 24.04 | 12,996 | 0.60 | [mesh-coupe.glb](../public/models/mesh-coupe.glb) |
| 掀背车 · Hatchback | 24.56 | 14,498 | 0.65 | [mesh-hatch.glb](../public/models/mesh-hatch.glb) |
| 山地木屋 · Lodge | 45.35 | 19,000 | 0.99 | [mesh-villa.glb](../public/models/mesh-villa.glb) |
| 灯塔 · Lighthouse | 38.30 | 22,998 | 1.34 | [mesh-lighthouse.glb](../public/models/mesh-lighthouse.glb) |
| 集装箱船 · Container ship | 36.16 | 33,998 | 2.33 | [mesh-cargo.glb](../public/models/mesh-cargo.glb) |
| 码头吊机 · Harbour crane | 43.41 | 31,998 | 1.91 | [mesh-crane.glb](../public/models/mesh-crane.glb) |
| 砂岩 · Sandstone | 45.42 | 6,054 | 0.71 | [mesh-rock.glb](../public/models/mesh-rock.glb) |
| 针叶树 · Fir tree | 47.43 | — | — | 仅评估 · Trial |
| 5 寸机样品 · 5″ quad | 35.43 | — | — | 仅评估 · Trial |
| 高翼练习机 · Trainer | 21.57 | — | — | 仅评估 · Trial |
| 运动喷气机 · Sport jet | 22.48 | — | — | 仅评估 · Trial |
| F3C 机身 · F3C body | 29.58 | — | — | 仅评估 · Trial |
