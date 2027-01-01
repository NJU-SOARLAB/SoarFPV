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

每份原始 GLB 都有 70,000 个三角面。15 个场景模型的原件共 525.91 MiB，运行时基础 GLB 合计 19.33 MiB，近景合计 511,064 个三角面。14 套按需获取的高清 PBR 贴图另计 120.31 MiB。四架生成样机和一棵树仅供评估。实际植被采用公开扫描素材。

Each original GLB has a single node, one material and 70,000 triangles. The table counts the highest-detail level once per asset. GLB sizes include embedded mip tails. The 120.31 MiB of separate regional textures are streamed by projected size and location. See [production details and editable sources](art-pipeline.md) and [per-asset measurements](art-survey.json).

| Asset | Original MiB | Near triangles | Base GLB MiB | In game |
| --- | ---: | ---: | ---: | --- |
| 平衡重叉车 · Forklift | 32.71 | 58,144 | 1.78 | [forklift.glb](../public/models/forklift.glb) |
| 机场消防车 · Fire tender | 32.79 | 41,100 | 1.24 | [mesh-fire.glb](../public/models/mesh-fire.glb) |
| 牵引车 · Tug | 36.61 | 29,000 | 1.05 | [mesh-tug.glb](../public/models/mesh-tug.glb) |
| 移动电源车 · Generator | 35.33 | 24,100 | 0.97 | [mesh-utility.glb](../public/models/mesh-utility.glb) |
| 工具柜 · Tool cabinet | 31.46 | 19,099 | 1.21 | [mesh-cabinet.glb](../public/models/mesh-cabinet.glb) |
| 塔台 · Tower | 37.01 | 37,099 | 1.48 | [mesh-tower.glb](../public/models/mesh-tower.glb) |
| 雷达站 · Radar station | 38.46 | 42,331 | 1.18 | [mesh-satel.glb](../public/models/mesh-satel.glb) |
| 厢式车 · Van | 24.32 | 36,258 | 1.39 | [mesh-van.glb](../public/models/mesh-van.glb) |
| 双门轿跑 · Coupé | 24.04 | 15,699 | 1.20 | [mesh-coupe.glb](../public/models/mesh-coupe.glb) |
| 掀背车 · Hatchback | 24.56 | 16,600 | 1.21 | [mesh-hatch.glb](../public/models/mesh-hatch.glb) |
| 山地木屋 · Lodge | 45.35 | 39,432 | 1.24 | [mesh-villa.glb](../public/models/mesh-villa.glb) |
| 灯塔 · Lighthouse | 38.30 | 41,848 | 1.11 | [mesh-lighthouse.glb](../public/models/mesh-lighthouse.glb) |
| 集装箱船 · Container ship | 36.16 | 42,100 | 1.64 | [mesh-cargo.glb](../public/models/mesh-cargo.glb) |
| 码头吊机 · Harbour crane | 43.41 | 62,200 | 1.98 | [mesh-crane.glb](../public/models/mesh-crane.glb) |
| 砂岩 · Sandstone | 45.42 | 6,054 | 0.65 | [mesh-rock.glb](../public/models/mesh-rock.glb) |
| 针叶树 · Fir tree | 47.43 | — | — | 仅评估 · Trial |
| 5 寸机样品 · 5″ quad | 35.43 | — | — | 仅评估 · Trial |
| 高翼练习机 · Trainer | 21.57 | — | — | 仅评估 · Trial |
| 运动喷气机 · Sport jet | 22.48 | — | — | 仅评估 · Trial |
| F3C 机身 · F3C body | 29.58 | — | — | 仅评估 · Trial |
