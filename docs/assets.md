# 素材与来源 · Asset provenance

游戏构建不需要下载第三方素材。渲染时所有纹理、模型、字体、地形和天空都由本站提供。游戏不会连接 Meshy、外部图床、遥测或广告服务器。以下脚本只用于美术资产的离线重建。

The client loads all runtime assets from its own origin. Normal builds do not need Blender, a Python environment, an API key or any asset service. The optional tools below are for rebuilding art.

[Editable source archive and detailed build instructions](art-pipeline.md) · [Packed asset measurements](art-survey.json)

## 自制素材 · Original work

The project is distributed under [GPL-3.0-only](../LICENSE) with the third-party and public-domain materials described below. [NOTICE.txt](../public/NOTICE.txt) retains the software and font notices. The cover is an original generated illustration. [Its prompt](cover.md) and the twenty [model prompts](meshy-prompts.json) are included for transparency. The hangar and site cards are real renderer output.

- [Blender workshop](../tools/workshop.py) builds MICA 3, VOLT 5, ATLAS 7 and the yellow S 25 E forklift in millimetres. [Structures](../tools/structures.py) builds the airport hangar and pallet racks. [Village and maintenance](../tools/village.py) builds the alpine lodge, red barn and tooling bench. Exported GLBs use metres, right-handed axes and +Y up.
- [Camera drones](../tools/camera_drones.py) builds the two additional Blender hulls. AURA 3S is an original camera quad in the [Air 3S](https://www.dji.com/air-3s/specs) mass and lens class. RIFT 580 uses original geometry and controls for the 580 mm blade class. Its reference for rotor size is the [RAW 580 manual](https://helidigital.com/manuals/raw580.pdf#page=3). The ZMO model is built in code with articulated forward rotors, rear lift motor and a mixed V-tail. See the [public airframe overview](https://docs.px4.io/main/en/frames_vtol/vtol_tiltrotor_omp_hobby_zmo_fpv). Brand names identify references and do not imply endorsement.
- OmniNxt is a reconstruction of the [open HKUST platform](https://github.com/HKUST-Aerial-Robotics/OmniNxt/tree/79ce1d4b69a5a8c861417716adaac00c2bc6f594) from the upstream parts list, system photos and the [research paper](https://arxiv.org/abs/2403.20085). Credit goes to the OmniNxt authors and contributors. The frame, guards, motor stations, compute unit and camera assembly were modelled here in Blender. The game distributes its own meshes. The upstream CAD, code, illustrations and firmware are not bundled.
- [Motor bells](motors.md) share one mesh per aircraft. [Blender geometry](../tools/outrunner.py) keeps the windings in the stationary chassis. [The simulator](../src/view/models/quad.ts) drives each bell from the corresponding propeller shaft.
- [Moving models](../src/view/models) provide the propellers, rotors, control surfaces, fixed wings and helicopters. [Gates](../src/view/gates.ts), the [built environment](../src/view/airfield.ts), [city facades](../src/view/facades.ts) and [water](../src/view/landscape.ts) use original geometry, materials and shaders.
- [EngineSound](../src/view/sound.ts) builds the live audio graph from oscillators, filtered noise, stereo panning and short reflections. All motor sounds are synthesized in real time.

<a id="music"></a>

### 原创音乐 · Soundtrack

这四段无歌词配乐使用 OpenAI Sound 为 SoarFPV 原创生成，经过剪辑、对拍、首尾交叉淡化和响度调整，随项目按 GPL-3.0-only 发布。游戏只从站内读取成品，不需要在线音乐服务或 API 密钥。

The four original instrumentals were generated for SoarFPV using OpenAI Sound. Each was edited into a beat-aligned loop with a crossfade, levelled near −18 LUFS with peak headroom and encoded as 48 kHz stereo MP3 at 160 kb/s. The tracks are distributed with the project under GPL-3.0-only. [Music](../src/view/music.ts) decodes the selected cue, keeps the lobby buffer for the return flight and fades between cues.

| Cue | Used during | Approximate loop |
| --- | --- | --- |
| [Apron Lights](../public/music/apron.mp3) | Lobby and aircraft selection | 75 s |
| [Thermals](../public/music/thermals.mp3) | Free flight and training | 78 s |
| [Late Apex](../public/music/apex.mp3) | Time trial and online racing | 71 s |
| [Vector Shift](../public/music/vector.mp3) | Target practice and air battle | 66 s |

## 地形 · Terrain

Credit for the elevations goes to the **U.S. Geological Survey, 3D Elevation Program**. The [public 3DEP products](https://www.usgs.gov/3d-elevation-program/about-3dep-products-services) are available from [The National Map](https://apps.nationalmap.gov/downloader/). [dem.py](../tools/dem.py) lists the three source TIFFs and reads the 1 m bare-earth grids. Each playfield spans a 5.12 km square with a 2.5 m base grid and a 1.024 km square 1 m central inset. Heights use row-wise deltas quantized to 5 cm.

Credit for the RGB orthophotography goes to **USDA Farm Production and Conservation Business Center, Geospatial Enterprise Operations, National Agriculture Imagery Program**. [NAIP imagery](https://registry.opendata.aws/naip/) is distributed as public-domain data with attribution. [aerial.py](../tools/aerial.py) lists the eight 60 cm tiles from July 2024 and retrieves them from the [Planetary Computer catalog](https://planetarycomputer.microsoft.com/dataset/naip). RGB mosaics are 4096 × 4096 pixels at 1.25 m per pixel.

| Site | Elevation project | UTM origin, metres | Rotation |
| --- | --- | --- | --- |
| Sierra Highline | CA Yosemite NP 2019 D19 | EPSG 26911, 266800 E, 4178250 N | π/2 radians |
| Red Mesa | UT West East B22 | EPSG 26912, 595650 E, 4256400 N | 0.416 radians |

地形与影像采用相同的投影、旋转和局部原点。跑道做过整平，建筑、植被、场景高度着色和赛线属于游戏创作。各地图的名称、飞行区域和天气都为模拟设置，不能作为真实航行资料。The runway has been graded. Scenery, races, vegetation and material blends are fictional. These maps are unsuitable for navigation.

### 山体光照 · Terrain lighting

地形、日照方向或高程数据有变化时运行 `npm run bake-light`。四张地图的[光照图](../public/light)都随游戏分发，生成器从碰撞地形按 2.5 米间距取样，在九个略有差异的角度上计算投影，以 2 × 2 像素为一组取均值，保存为 1024² 灰度数据。赤岩峡谷和霜落山谷使用两组斜向石纹，填补正射航拍中看不到的岩壁细节。

The [offline generator](../tools/horizon.ts) follows the simulation's height surface. Down-sun sweeps estimate directional visibility and local curvature modulates diffuse light. The browser fetches the appropriate gzip file alongside the elevation data. [Contact and distant shadows](../src/view/ground-light.ts) are rebuilt for the actual trees, boulders and cacti in each flight because the course clearances depend on the aircraft. The slope projection is approximate. Close to the camera the active shadow map takes over.

## Meshy

We used the [Meshy v2 API](https://docs.meshy.ai/en/api/v2) offline with original text prompts and no uploaded reference material. The [published API terms on ownership](https://help.meshy.ai/en/articles/16102098-can-i-use-meshy-assets-commercially) identify the API user as the owner of the generated results. They are distributed here as part of SoarFPV. Source settings were `meshy-7.5`, `meshy-7` textures, 4K PBR, triangular remesh, a 70,000 face target and GLB export. Evaluation used 20 results. No paid API operations run on checkout, build, test or gameplay.

- Runtime filenames under [public/models](../public/models) are `forklift.glb` and the `mesh-` prefixed assets. These include airport vehicles, control tower, tug, mobile cabinet, radar antenna, road cars, cargo ship, cranes, villa, lighthouse and sandstone. The scenes normalize their bounds and reuse instances.
- The quad, trainer, jet, helicopter and tree samples were evaluated without shipping their meshes. The [sample sheet](meshy-gallery.md) covers all 20 originals. The [studio comparison](mesh-comparison.md) covers the quad, forklift, trainer, jet and helicopter. Generation is stochastic. The packed models and original prompts in this repository can be used without another paid generation.
- The current build uses Blender Decimate, a high-to-low Cycles bake and a second mask comparison after vertex quantization. Fourteen atlases use KTX2 with embedded small mips and on-demand full levels. The sandstone reference shares the scan LOD path. Meshoptimizer decodes all 65 GLBs locally.

### OmniNxt geometry

The checked-in [rig measurements](../src/sim/omninxt.json) come from [UAV-Swarm/tools-OmniNxtSimulator](https://github.com/UAV-Swarm/tools-OmniNxtSimulator/tree/0af68935b129308064a628fa9aa504fc35aca81e) at revision `0af68935`. The [vehicle definition](https://github.com/UAV-Swarm/tools-OmniNxtSimulator/blob/0af68935b129308064a628fa9aa504fc35aca81e/apps/vehicles/omninxt.py) describes camera extrinsics and motor speed bounds. For the shafts, use the four actual revolute joint anchors in the USD, relative to the body centre of mass. The model and the flight mixer read the same 151.32 mm diagonal. The Blender file adds the battery and leads. The USD and its visual assets are not redistributed.

从已下载完整 LFS 文件的本地研究项目复测时，安装 `usd-core`，运行下列命令。脚本读取关节和数值常量，按机体前、左、上转换到游戏的右、上、后坐标。运行和构建游戏均可直接使用已提交的数据。

```sh
mkdir -p build
python tools/omni_rig.py /path/to/tools-OmniNxtSimulator > build/omninxt.json
diff -u src/sim/omninxt.json build/omninxt.json
```

### Image reconstruction

[Spatial upscaling](../src/view/spatial.ts) adapts [FidelityFX Super Resolution 1](https://github.com/GPUOpen-Effects/FidelityFX-FSR) and the [Three.js FSR1 node](https://threejs.org/docs/pages/FSR1Node.html) for WebGPU. Edge-adaptive upsampling runs once into a display-sized texture. The final pass performs contrast-adaptive sharpening. The project carries the [MIT notices](../public/NOTICE.txt) for both references.

## Blender

启动开发服务器并安装 Playwright 的 Chromium 后，在仓库根目录执行以下命令。首条命令导出十四架完整停放状态的飞机。第二条命令把它们转成使用米制单位的 Blender 文件，保存贴图和独立的旋翼、轮架、机轮及舵面转轴，再逐个重开校验。原始机架和机场道具仍使用下文中的 Blender 制作脚本。

[Download the hangar](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.4) to edit all fourteen airframes directly. The GLB and Blender pairs share the same object transforms. The packed projects were reopened with Blender 5.3.1. The camera and light rig are in a separate collection. The Shading workspace uses a relative file browser path.

With the development server running, use the [fleet exporter](../tools/export-fleet.mjs) to write full-scale GLBs. The optional [Blender importer](../tools/blender_fleet.py) requires bpy or Blender with its glTF importer. It creates editable metric scenes with packed images and a separate Studio collection for lighting. The parked models retain named control pivots. Controller logic, motor physics and the high-speed shutter effect remain in the game code.

```sh
node tools/export-fleet.mjs --comparisons
python tools/blender_fleet.py build/airframes
# Alternatively, with Blender on PATH
blender -b --python tools/blender_fleet.py -- build/airframes
```

The `--comparisons` option adds three stripped configurations in the same folder. Pass individual IDs to export a subset, for example `node tools/export-fleet.mjs whoop3 trainer zen700`. Use a fresh `OUTPUT` directory to keep edits separate from regenerated assets. Blender files are independent exports. Changes made to those files do not automatically update the flight model.

```sh
for name in trainer turbine zen700; do
  python tools/product_shot.py "build/airframes/$name-comparison.glb" "build/airframes/$name.png" 0 hero
done
```

## Poly Haven

These scans, material maps and skies are [CC0 assets from Poly Haven](https://polyhaven.com/license). Author names follow the source catalog. Modified versions may have simplified geometry, selected variants, new UVs, compressed textures or view-dependent impostors. The listed authors are credited for their source work and do not endorse the game.

### Models

| Runtime basename | Source | Artist credits |
| --- | --- | --- |
| `scrub.glb` | [wild_rooibos_bush](https://polyhaven.com/a/wild_rooibos_bush) | James Ray Cock, Jenelle van Heerden |
| `twigs.glb` | [dry_branches_medium_01](https://polyhaven.com/a/dry_branches_medium_01) | Rico Cilliers |
| `gravel.glb` | [sand_rocks_small_01](https://polyhaven.com/a/sand_rocks_small_01) | Rob Tuytel, Rico Cilliers |
| `duplex.glb` | [namaqualand_boulders_01](https://polyhaven.com/a/namaqualand_boulders_01) | Greg Zaal, Jenelle van Heerden |
| `fin.glb` | [namaqualand_cliff_02](https://polyhaven.com/a/namaqualand_cliff_02) | Dario Barresi, Rico Cilliers |
| `talus.glb` | [namaqualand_rocks_01](https://polyhaven.com/a/namaqualand_rocks_01) | Greg Zaal, Jenelle van Heerden |
| `lichen.glb` | [rock_moss_set_01](https://polyhaven.com/a/rock_moss_set_01) | Kless Gyzen |
| `sorrel.glb` | [shrub_sorrel_01](https://polyhaven.com/a/shrub_sorrel_01) | Rico Cilliers |
| `stump.glb` | [tree_stump_02](https://polyhaven.com/a/tree_stump_02) | Rob Tuytel |
| `escarpment.glb` | [coastal_cliff_04](https://polyhaven.com/a/coastal_cliff_04) | Rob Tuytel, Rico Cilliers |
| `coastal.glb` | [island_tree_01](https://polyhaven.com/a/island_tree_01) | Rob Tuytel, Rico Cilliers |
| `coastal2.glb` | [island_tree_02](https://polyhaven.com/a/island_tree_02) | Rob Tuytel, Rico Cilliers |
| `cooler.glb` | [exterior_aircon_unit](https://polyhaven.com/a/exterior_aircon_unit) | Monsta3D |
| `hydrant.glb` | [fire_hydrant](https://polyhaven.com/a/fire_hydrant) | Gonçalo Felício |
| `pendant.glb` | [hanging_industrial_lamp](https://polyhaven.com/a/hanging_industrial_lamp) | Kuutti Siitonen |
| `sconce.glb` | [industrial_caged_sconce](https://polyhaven.com/a/industrial_caged_sconce) | Ulan Cabanilla |
| `cart.glb` | [industrial_storage_cart](https://polyhaven.com/a/industrial_storage_cart) | Jule Bielitz |
| `factory-window.glb` | [modular_factory_facade](https://polyhaven.com/a/modular_factory_facade) | James Ray Cock |
| `valve.glb` | [modular_industrial_pipes_01](https://polyhaven.com/a/modular_industrial_pipes_01) | Jorge Camacho |
| `case.glb` | [wooden_crate_01](https://polyhaven.com/a/wooden_crate_01) | James Ray Cock |
| `crate.glb` | [wooden_crate_02](https://polyhaven.com/a/wooden_crate_02) | James Ray Cock, Jurita Burger |
| `tank.glb` | [industrial_pastic_container](https://polyhaven.com/a/industrial_pastic_container) | Galo Benivegna |
| `barrier.glb` | [concrete_road_barrier_02](https://polyhaven.com/a/concrete_road_barrier_02) | Amal Kumar |
| `lamp.glb` | [industrial_wall_lamp](https://polyhaven.com/a/industrial_wall_lamp) | Kuutti Siitonen |
| `dolly.glb` | [hand_truck](https://polyhaven.com/a/hand_truck) | Mutanzom3D |
| `barrel.glb` | [barrel_03](https://polyhaven.com/a/barrel_03) | Serhii Khromov |
| `bush.glb` | [shrub_03](https://polyhaven.com/a/shrub_03) | Rico Cilliers |
| `grass.glb` | [grass_medium_01](https://polyhaven.com/a/grass_medium_01) | Rob Tuytel, Rico Cilliers |
| `slab.glb` | [rock_face_01](https://polyhaven.com/a/rock_face_01) | Dario Barresi |
| `granite.glb` | [rock_face_02](https://polyhaven.com/a/rock_face_02) | Dario Barresi, Rico Cilliers |
| `stone.glb` | [boulder_01](https://polyhaven.com/a/boulder_01) | Rico Cilliers |
| `sandstone.glb` | [namaqualand_boulder_02](https://polyhaven.com/a/namaqualand_boulder_02) | Greg Zaal, Rico Cilliers |
| `mesa.glb` | [namaqualand_cliff_01](https://polyhaven.com/a/namaqualand_cliff_01) | Jenelle van Heerden, Rico Cilliers |
| `reef.glb` | [coastal_cliff_01](https://polyhaven.com/a/coastal_cliff_01) | Rob Tuytel, Rico Cilliers |
| `log.glb` | [dead_tree_trunk](https://polyhaven.com/a/dead_tree_trunk) | Rob Tuytel |
| `street.glb` | [street_lamp_01](https://polyhaven.com/a/street_lamp_01) | Josh Dean |
| `fir.glb` | [fir_tree_01](https://polyhaven.com/a/fir_tree_01) | Rob Tuytel, Rico Cilliers |
| `pine.glb` | [pine_tree_01](https://polyhaven.com/a/pine_tree_01) | Rob Tuytel, Rico Cilliers |
| `sapling.glb` | [pine_sapling_small](https://polyhaven.com/a/pine_sapling_small) | Rob Tuytel, Rico Cilliers |

### Terrain and architecture

| Runtime basename | Source | Artist credits |
| --- | --- | --- |
| `aerial_grass_rock` | [aerial_grass_rock](https://polyhaven.com/a/aerial_grass_rock) | Rob Tuytel |
| `aerial_rocks_02` | [aerial_rocks_02](https://polyhaven.com/a/aerial_rocks_02) | Rob Tuytel |
| `rock_face` | [rock_face](https://polyhaven.com/a/rock_face) | Greg Zaal, Dario Barresi |
| `grass_ground` | [grass_ground](https://polyhaven.com/a/grass_ground) | Charlotte Baglioni |
| `red_sand` | [red_sand](https://polyhaven.com/a/red_sand) | Rohit Seervi |
| `sandstone_cracks` | [sandstone_cracks](https://polyhaven.com/a/sandstone_cracks) | Rob Tuytel |
| `snow_field_aerial` | [snow_field_aerial](https://polyhaven.com/a/snow_field_aerial) | Rob Tuytel |
| `coast_sand_01` | [coast_sand_01](https://polyhaven.com/a/coast_sand_01) | Rob Tuytel |
| `dirt_aerial_02` | [dirt_aerial_02](https://polyhaven.com/a/dirt_aerial_02) | Rob Tuytel |
| `rock_face_03` | [rock_face_03](https://polyhaven.com/a/rock_face_03) | Dario Barresi, Rico Cilliers |
| `hangar_concrete_floor` | [hangar_concrete_floor](https://polyhaven.com/a/hangar_concrete_floor) | Dimitrios Savva |
| `concrete_wall_004` | [concrete_wall_004](https://polyhaven.com/a/concrete_wall_004) | Dario Barresi, Charlotte Baglioni |
| `asphalt_02` | [asphalt_02](https://polyhaven.com/a/asphalt_02) | Rob Tuytel |
| `corrugated_iron_02` | [corrugated_iron_02](https://polyhaven.com/a/corrugated_iron_02) | Jenelle van Heerden, Sergej Majboroda |
| `metal_plate` | [metal_plate](https://polyhaven.com/a/metal_plate) | Rob Tuytel |

### Sailplane and convective weather

The [CIRRUS 26](../src/view/models/sailplane.ts) uses original procedural geometry, shared [wing dimensions](../src/sim/planform.ts) and generated liveries. The [cloud atlas generator](../tools/cloud-atlas.mjs) produces eight original RG8 volume fields. Run `node tools/cloud-atlas.mjs` to rebuild `public/sky/cumulus.gz`. The [WebGPU shader](../src/view/clouds.ts) integrates their density and sunlight in the active weather layer. [Meridian Airpark](meadow.md) uses original terrain and [procedural farmland](../src/view/meadow-farms.ts). These assets ship under the project license.

### HDR sky panoramas

| Runtime basename | Source | Artist credits |
| --- | --- | --- |
| `kloofendal_48d_partly_cloudy_puresky.hdr` | [kloofendal_48d_partly_cloudy_puresky](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal, Jarod Guest |
| `qwantani_sunset_puresky.hdr` | [qwantani_sunset_puresky](https://polyhaven.com/a/qwantani_sunset_puresky) | Greg Zaal, Jarod Guest |
| `qwantani_late_afternoon_puresky.hdr` | [qwantani_late_afternoon_puresky](https://polyhaven.com/a/qwantani_late_afternoon_puresky) | Greg Zaal, Jarod Guest |
| `qwantani_moonrise_puresky.hdr` | [qwantani_moonrise_puresky](https://polyhaven.com/a/qwantani_moonrise_puresky) | Greg Zaal, Jarod Guest |

### Rebuild optional assets

For a reproducible rebuild from local inputs, follow [the scenery driver](art-pipeline.md). It does not access any provider. For new geodata or replacement scans the separate tools below fetch their named sources. The [Poly Haven API](https://polyhaven.com/our-api) has its own usage terms. Use Python with requests, NumPy, Pillow, affine and rasterio for geodata, and a Python version matching the installed bpy release for Blender. Source scans can require several gigabytes of disk space.

```sh
# Extract the verified scenery archive under build/ before the first edit.
# Run the next two copies only in a new working tree.
mkdir -p build/source-models build/source-textures
cp -R build/sources/public/models/. build/source-models/
cp -R build/sources/public/textures/. build/source-textures/
python tools/dem.py --cache build/usgs
python tools/aerial.py --cache build/naip
python tools/materials.py
python tools/scans.py --cache build/scans

python tools/workshop.py build/art
python tools/camera_drones.py build/art
python tools/structures.py build/art
python tools/village.py build/art
for name in mica volt atlas aura omninxt; do
  gltfpack -i "build/art/$name.glb" -o "build/source-models/$name.glb" -kn -km -ke -vp 16
done
for name in shed racking barn bench lodge; do
  gltfpack -i "build/art/$name.glb" -o "build/source-models/$name.glb" -km
done

python tools/forest.py build/scans/fir_tree_01/selected.gltf build/art/fir.png
python tools/forest.py build/scans/pine_tree_01/selected.gltf build/art/pine.png
for key in island_tree_01 island_tree_02; do
  python tools/forest.py "build/scans/$key/$key.gltf" "build/art/$key.png" --broad
done
for key in fir pine island_tree_01 island_tree_02; do
  ffmpeg -i "build/art/$key.png" -quality 89 -c:v libwebp "build/source-textures/$key.webp"
done
```

Choose only the commands for the assets you want to change. The texture fetcher skips existing files. Move the working copy of a specific file aside to refetch it. The terrain and sky tools write directly to the project, so inspect those changes separately. Keep the verified archive intact. Once the [machinery](art-pipeline.md) is baked in `build/prepared/bakes`, repack the edited sources as follows.

```sh
mkdir -p build/edited/public
npm run rock-lods -- build/source-models build/source-models/rock-indices.json
node tools/pack-geometry.mjs build/source-models build/prepared/bakes build/edited/public build/edited/mesh-report.json
python tools/texture_mips.py build/source-textures build/edited/textures
mkdir -p build/edited/public/textures
cp build/edited/textures/*.ktx2 build/edited/public/textures/
```

Review the output before installation and rerun `node tools/region-mips.mjs` after replacing the regional textures. The [rock index generator](../tools/rock-lods.mjs) uses Meshoptimizer on the reference vertex ordering. The mountain light mask is baked offline. Footprints reflect the current flight's actual obstacles.

See [the asset comparison](mesh-comparison.md) for quad and forklift candidate selection. Author credits refer to the original source assets. [scans.py](../tools/scans.py) records the exact node selections. Source images ending in `-normal.jpg` and `-rough.jpg` carry OpenGL-style tangent normals and linear roughness.

With the dev server running, `node tools/previews.mjs` captures both the aircraft and scene cards. Use `--fleet` or `--maps` to limit the work, and add site IDs after `--maps` to restrict it further. All previews require WebGPU.
