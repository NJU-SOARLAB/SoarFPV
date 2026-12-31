# 地形与远景 · Terrain at altitude

同一机位对照。左列是[原版](https://github.com/NJU-SOARLAB/SoarFPV/tree/3ba74cf30f1c23140498f270f74e30f48bd85576)，右列是[更新版](https://github.com/NJU-SOARLAB/SoarFPV/tree/576539763a81209f017d997b7d746b360f58a003)。两边都用游戏的 WebGPU 场景和极高画质，1280 × 720，垂直视场角 61°。为方便观察地表，画面中没有玩家飞机和仪表。

Each pair uses the same camera position, view target, time of day and VOLT 5 course layout. These are renderer captures. For normal flight with the simulator's instruments, see the [flight reel gallery](flights.md).

| 更新前 · Before | 更新后 · After |
| --- | --- |
| ![Red Mesa before](terrain/canyon-before.webp) | ![Red Mesa after](terrain/canyon-after.webp) |
| ![Sierra Highline before](terrain/sierra-before.webp) | ![Sierra Highline after](terrain/sierra-after.webp) |
| ![Green Valley before](terrain/field-before.webp) | ![Green Valley after](terrain/field-after.webp) |

- **赤岩峡谷**。正射航拍在陡壁上缺少侧向细节。把岩石的裂隙沿两个斜方向投影，再按高度、坡度和矿物颜色分层。车辙只保留在机场周围。
- **霜落山谷**。远处松林和巨石的投影随太阳方向变化。投影长度按坡度修正。接近物体时使用实时阴影贴图。
- **云溪航校**。林缘树木和岩块按各自的底部坐标贴合当前地表。峡谷的仙人掌也使用同一算法。碰撞检测使用的原始高程不受视距和画质选项影响。

## 落点测试 · Surface checks

远处地形减少三角形数量时，原始高程和屏幕上画出的表面会有差别。[地形锚点](../src/view/terrain-pins.ts)只更新本次切换网格的区块。树干、树冠和近景模型使用同一高度差。一块岩石的三个细节层级共用同一个偏移量。[WebGPU 可见性计算](../src/view/visibility.ts)同时更新物体的包围球，以及用于主画面和阴影的两组实例矩阵。

The [regression test](../tests/terrain-pins.test.ts) constructs an independent plane from the three terrain samples under each object. It checks nine camera poses in the four mountainous or coastal sites. The figures below count object/pose observations inside the frustum, including objects behind other surfaces. They do not represent distinct objects or necessarily visible pixels.

| Observation | Result |
| --- | ---: |
| Placements evaluated | 51,280 |
| Uncorrected positive base gaps projecting to more than one pixel | 73 |
| Largest uncorrected screen-space gap | 20.04 px |
| Positive base gaps over 1 mm after attachment | 0 |
| Largest residual between the corrected height and the reference plane | 0.025 mm |

The residual measures the height interpolation only. It excludes detailed mesh shape, deliberately buried geometry and geographic survey errors. The screenshot comparison and the placement test use the same view definitions. The 1 mm threshold is a software regression tolerance.

```sh
npx tsx --test tests/terrain-pins.test.ts tests/terrain-grid.test.ts tests/ground-light.test.ts
```

| Frame | Camera, metres | Looking at, metres |
| --- | --- | --- |
| Red Mesa | 43, 62, 234 | 210, 63, 79 |
| Sierra Highline | −74, 204, 440 | −172, 121, 187 |
| Green Valley | −190, 106, 128 | −3, 9, 22 |

[资源来源和离线光照 / Terrain assets](assets.md) · [帧率测量 / Frame measurements](performance.md)
