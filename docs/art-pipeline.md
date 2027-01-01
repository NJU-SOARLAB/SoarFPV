# Scenery and aircraft production

The [simulator](https://www.soar-lab.org/SoarFPV/) ships with its finished assets. This guide is for editing those assets. No generation service or API key is used during a build, a flight or the steps below.

[Source archive · 595.31 MiB](https://github.com/NJU-SOARLAB/SoarFPV/releases/download/scenery-sources-v1/SoarFPV-Scenery-Sources-v1.zip) · [Checksums](https://github.com/NJU-SOARLAB/SoarFPV/releases/download/scenery-sources-v1/SoarFPV-Scenery-Sources-v1.sha256) · [Per-mesh budgets and bake results](art-survey.json) · [Credits](assets.md)

The archive contains 15 original scene models, 65 uncompressed input or comparison GLBs, eight rock index pairs in a single JSON file, and the 37 source images. The 14 equipment and building masters have 70,000 triangles each. The fifteenth master is the sandstone reference. The photographs, DEMs, Blender work and generated models have separate provenance in the credits. The rejected evaluation aircraft and tree are not game inputs.

## Rebuild

Use Node.js 22.14 or newer with `npm ci`, Python compatible with bpy, NumPy, Pillow, [Blender](https://www.blender.org/) bpy 5.3.1, [gltfpack](https://github.com/zeux/meshoptimizer) 1.3 and [KTX-Software](https://github.com/KhronosGroup/KTX-Software) 4.4.2. Put `ktx` and `gltfpack` on PATH or set `KTX` and `GLTFPACK` to the respective executables. Work from the repository root. The first full rebuild runs Cycles on the CPU and can take several minutes.

```sh
mkdir -p build
curl -fL 'https://github.com/NJU-SOARLAB/SoarFPV/releases/download/scenery-sources-v1/SoarFPV-Scenery-Sources-v1.zip' -o build/SoarFPV-Scenery-Sources-v1.zip
printf '%s  %s\n' '4ebc0e4700d7ffb9ddef5db54d07fe0c5d24377d1083bde9bef6da90c44acf75' 'build/SoarFPV-Scenery-Sources-v1.zip' | sha256sum -c -
python -m zipfile -e build/SoarFPV-Scenery-Sources-v1.zip build
python tools/rebuild-scenery.py --verify-only
npm ci
python tools/rebuild-scenery.py --threads 3
python tools/compare-scenery.py
```

The [driver](../tools/rebuild-scenery.py) verifies the inputs, writes intermediate data under `build/prepared/` and leaves the runtime untouched. Keep the verified reference tree intact. To change an individual source, use the individual tools on a working copy. Pass `--resume` to the driver only to continue the same build. Delete a changed asset's intermediate directory to invalidate its bake. Different versions of Blender, the packer or the transcoder can change meshes or encoded blocks.

[The comparison tool](../tools/compare-scenery.py) checks the file list, computes byte identity and compares every mip of changed KTX2 textures after decoding to RGBA8. Add `--exact` to fail on any byte difference. In [a clean CPU rebuild](art-rebuild.json) with three threads, the 65 GLBs, rock index, 37 standalone textures and 40 of the 42 regional maps were byte-identical. The forklift tangent texture differed at 18 texels and the freighter at 13 across two mips. The largest channel difference was 2/255 and the largest normal deviation was 0.90°. After the motor update, a second run regenerated all five aircraft, reused the original comparison bakes and produced the same match counts. A GPU-specific block transcode can add a separate error.

Review the candidate images, silhouette scores and counts before copying files. The filenames in the source archive match [the pre-compression revision](https://github.com/NJU-SOARLAB/SoarFPV/tree/6a99595b7bfd5169b670de82011b47f19f03fd28/public). The old GLBs for the five quadcopters have static motors. The driver replaces them in its staging directory using [the parametric aircraft sources](motors.md). These five models can also be built independently of the scenery pack.

```sh
cp -R build/prepared/public/. public/
node tools/region-mips.mjs
node tools/region-mips.mjs --check
npm run typecheck
npm test
npm run build
```

The decoder is bundled and does not load JavaScript from a CDN. For a decoder rebuild, check out [Basis Universal b76a431c](https://github.com/BinomialLLC/basis_universal/tree/b76a431c6a39c07fe8bb2edf1cbf44781150ed6b), activate Emscripten 4.0.15 and run `sh tools/build-transcoder.sh /path/to/basis_universal`. The static bindings support a CSP without general JavaScript evaluation. The [license](../public/LICENSE-Basis.txt) and [component notices](../public/NOTICE.txt) accompany the binary.

## Geometry

[Decimation and baking](../tools/bake-machinery.py) preserve the original UVs. The [silhouette test](../tools/silhouette.py) rasterizes the original, previous and candidate models from eight angles in a common 768 × 768 frame. It increases the budget if either the worst or mean intersection-over-union misses its target. [The finish step](../tools/finish-machinery.py) repeats the test after vertex quantization. These tests compare projected masks. They do not measure topology, animation or material accuracy.

| Category | GLBs | Near cap per model | Largest model | All near | All medium | All far |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Aircraft | 5 | 90,000 | 87,463 | 351,767 | 351,767 | 351,767 |
| Landmark | 2 | 70,000 | 62,736 | 124,936 | 44,144 | 14,790 |
| Equipment | 13 | 64,000 | 58,144 | 442,810 | 179,033 | 123,881 |
| Vegetation | 10 | 24,000 | 23,477 | 96,083 | 40,321 | 12,662 |
| Architecture | 5 | 20,000 | 19,180 | 54,264 | 24,144 | 7,074 |
| Outcrop | 8 | 6,500 | 6,054 | 26,082 | 3,322 | 722 |
| Prop | 22 | 7,000 | 6,500 | 72,684 | 33,310 | 9,069 |

The totals count each GLB once. The five aircraft include all four placements of the shared motor bell in each GLB. Terrain placements and procedural propeller blades are excluded. Wings, helicopters and moving parts use [separate geometry and pivots](../src/view/models/). Flight dynamics and collision surfaces do not depend on the render LOD.

[The packer](../tools/pack-geometry.mjs) encodes shared vertex buffers and separate index levels with [Meshoptimizer](../tools/geometry-codec.mjs). Fifty-two props, structures and plant assets select index levels from estimated screen-space error. The eight rock meshes use their own reduced index sets. The near, middle and far totals are 1,168,626, 676,041 and 519,965 triangles. The encoded mesh views total 14,754,481 bytes for 31,966,916 decoded bytes. Texture payloads are excluded from that comparison.

The terrain preserves the same height samples, winding and diagonal with eight-cell strips for vertex reuse. Nearer tile bounds are submitted first when a new quadtree is selected. Opaque props precede terrain, so the depth test can reject covered fragments before sampling the rock and soil layers. In an immersive session the same indirect rock draws move to an ordinary group. The per-eye viewport commands require a render pass encoder. The cached bundle is rebuilt on return to a single view.

The threshold to enter a reduced level is 0.55 estimated pixels, with a 0.70-pixel return threshold. [The camera selector](../src/view/model-lod.ts) accounts for scale, field of view, off-axis magnification and both eyes. Shadow selection uses the light's pixel density. [Instances](../src/view/visibility.ts) have separate camera and light lists. The [occlusion pass](../src/view/occlusion.ts) rejects fully hidden spheres behind conservative opaque interiors in the city and port. It does not use the last mono frame to cull a new eye.

## Materials and lighting

- **PBR** uses sRGB base colour, linear tangent normals and packed occlusion, roughness and metalness. A selected-to-active bake carries high-resolution normal detail to the game mesh. Cycles evaluates ambient occlusion. A curvature and upward-facing mask guides worn paint, exposed metal and dust. Fine scratches also change normals and roughness. [Runway materials](../src/view/pavement.ts) use a second projection on close approach.
- **KTX2** uses UASTC with per-level Zstandard compression. The [mip generator](../tools/texture_mips.py) filters each image offline, normalizes normal maps and applies the standalone image flip before encoding. glTF atlases use glTF orientation. Each device requests one supported block format, BC, ASTC or ETC2. Without those optional features it receives RGBA texels through WebGPU.
- **Light transport** combines a sky reflection probe, an [irradiance volume](../src/view/irradiance-bake.ts) and the direct lights. At load time a worker voxelizes the current props and terrain and samples 32 directions per active probe for coloured single-bounce lighting. The volume covers the indoor room or a 252 × 42 × 360 m outdoor region around the flight line. It fades into the distant environment and does not rebake moving aircraft. The effect is an isotropic diffuse approximation.
- **Near shadows** combine the sun map, GTAO and short screen-space light rays on Ultra. [Landing shadows](../src/view/landing-shadow.ts) estimate local contact from airframe components, attitude, gear and height above the actual runway or terrain. They also work with a hidden FPV airframe. Screen-space contact cannot reveal an offscreen occluder.
- **Atmosphere** integrates an exponential height layer along each sight line. Interior dust uses three samples of the light volume and the hangar also marches its lit shafts. [The bloom pass](../src/view/bloom.ts) thresholds HDR colour, filters five scales and recombines them in one WebGPU compute pass. The display applies the selected camera response, grading and ACES. On devices with filterable 32-bit float textures, random receiver queries reuse a single-channel 32-bit copy of depth sample zero. MSAA geometry and temporal rejection still use the original attachment. The temporal resolve accumulates receiver light before lens distortion and exposure integration. [Headset rendering](vr.md) keeps each eye's own projection and optical treatment.

## Streaming

The game loads the compressed base scene and complete embedded mip tails first. It compiles materials while the closest atlases are fetched and decoded. The first frame waits for those requests to settle. A 96 m sector grid schedules the larger PBR atlases. Selection uses the current frustum, both XR views where available, and a 2.5 s sweep along the velocity vector. A full atlas stays warm for eight seconds after its last use. Base, tangent and ORM maps change together. A failed refinement leaves the previous valid material visible.

Each 1536 or 2048 atlas can load a 768 or 1024 level first. [The range index](../src/view/region-prefix.json) records the offset of mip zero. The [fetcher](../src/view/region-fetch.ts) keeps a bounded compressed prefix, asks for the remaining bytes as the aircraft closes in, and validates the response before assembly. Strong validators use `If-Range`. With weak or absent validators the assembled bytes must match the published digest. A host that ignores the byte range can supply the complete image in one response. A flight that approaches every prop can ultimately transfer all the high-resolution data.

Normal builds serve `.ktx2` as `image/ktx2` and `.wasm` as `application/wasm`. A custom proxy should preserve HTTP byte ranges and strong ETags for `regions/`. Keep the local worker and WebAssembly permissions from [the server](../server/client-files.ts). See [performance](performance.md) for GPU measurements.

## 中文速查

普通构建和飞行直接使用仓库中的成品。要重新烘焙，请下载上方源包，在仓库根目录按命令解压并校验。工具先把结果写入 `build/prepared/public/`。确认八角度轮廓、近景材质和三角面预算后再安装，并重新生成分段索引。全程无需 Meshy 密钥，也不会调用付费服务。

近处使用烘焙后的高精度网格和 PBR 纹理。远处根据投影误差独立选择主视图和阴影的细节级别。室内使用整间房间的间接光探针，室外探针覆盖起降区，远处使用环境光和地形光照遮罩。该方案近似一次漫反射，无法反映所有动态物体对环境的影响。
