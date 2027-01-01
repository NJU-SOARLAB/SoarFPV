# Measuring performance · WebGPU 性能与复测

**[Current 1440p, 4K and stereo profiles](webgpu.md)** · [All eight sites and repeatable commands](webgpu.md#reproduce) · [Scenery pipeline](art-pipeline.md) · [Headset reports](vr.md)

[本轮逐图性能报告](webgpu.md)以桌面独显原生极高画质、每秒 120 帧为目标。下方保留 1080p 历史结果供复查。

渲染器直接创建 WebGPU 后端。极高档默认使用完整设备像素比、4× MSAA、时域抗锯齿、2048² 太阳阴影、环境反射、近景模型、地表细节、环境光遮蔽和辉光。分辨率不会因为掉帧自动降低。视锥裁剪作用于可见实例和投影物两套列表，镜头外的物体仍能向镜头内投影。地形网格重复使用索引，高度和法线常驻存储缓冲区，切换层级时只更新变化的区块。

The renderer directly uses WebGPU. Ultra defaults to native device pixel ratio, 4× MSAA, temporal anti-aliasing and all visual passes. Spatial upscaling is opt-in. Terrain topology is shared, with one instanced draw per active grid resolution. The [material pipeline](art-pipeline.md) includes Meshopt geometry, embedded KTX2 mip tails and larger PBR chains fetched along each approach. Static file compression runs at build time. The [frame queue](../src/view/frame-queue.ts) allows up to two outstanding frames. The optional wide-screen readout plots the latest 120 frame intervals and recomputes their P95 twice per second. Pausing or resetting clears the sample window.

## 镜头与超分辨率 · Camera and FSR 1

飞行时按 **P → 飞行设置** 可直接切换分辨率和时域抗锯齿。观察同一机位右上角的 FPS、P95 和 GPU 毫秒数。GPU 数值取绘制阶段的低频异步计时，设备不提供时间戳时自动隐藏。若超分降低了 GPU 绘制时间，整帧仍可能受物理、浏览器合成或显示刷新限制。默认原生，用户选择的档位会保存。

- **Temporal resolve.** [Projection history](../src/view/reprojection.ts) offsets the scene camera over eight paired sub-pixel locations and restores its exact matrices before drawing instruments. [History rejection](../src/view/temporal.ts) reprojects camera motion using reversed depth, clips old colour to a 3×3 neighbourhood and gives less weight to inconsistent depth, rapid turns and disocclusions. Switching camera station, a cut, reset or a size change restarts history. The reprojector estimates scene motion from the camera. It has no per-object motion vectors for other pilots or moving propellers. Turn it off for direct 4× MSAA. The Performance tier uses spatial FXAA.
- **FSR 1.** The [WGSL implementation](../src/view/spatial.ts) uses [edge-adaptive spatial upsampling and contrast-adaptive sharpening](https://gpuopen.com/manuals/fidelityfx_sdk/techniques/super-resolution-spatial/). Lighting, shadows, bloom, AO and exposure stay in the selected quality tier. The scale applies to both dimensions. The 77%, 67% and 50% buttons correspond to 1/1.3, 1/1.5 and 1/2. A 3840 × 2160 display with 67% selected uses a 2560 × 1440 scene. ACES and the display transform run once before EASU. RCAS is the presentation shader. The OSD and UI do not go through the upscaler. The scene retains its MSAA and the fullscreen triangles use one sample. Reconstructed detail can be softer, especially on thin distant geometry. There is no frame generation.
- **Shutter.** The display-independent [60 Hz sensor model](flight-model.md) samples along each pixel's rotational arc and range-dependent translation. The camera turn, position and depth determine the spread. The effect is independent of TAA and only runs in the Balanced and Ultra FPV views.
- **Timing.** [Raw results](benchmark-imaging.json) use Chromium 156.0.8078.4, an NVIDIA RTX5880-Ada-24Q virtual GPU on a shared Linux host, the Ultra tier, 4× MSAA, temporal AA, the OSD and an 18% shutter. Each run warms up 60 frames then measures 140 at a scripted 540°/s roll. Every fourth frame uses GPU timestamps. Each row below is one run per setting, first native then 67%. The JSON includes the 50% trials at 4K. CPU scheduling and browser presentation make small differences unreliable.

| Output | Site | Native GPU draw p50 | FSR 67% GPU draw p50 | Native completed FPS | FSR 67% completed FPS |
| --- | --- | ---: | ---: | ---: | ---: |
| 2560 × 1440 | Green Valley | 5.85 ms | 5.22 ms | 37.36 | 36.72 |
| 2560 × 1440 | Hangar Zero | 5.64 ms | 5.01 ms | 39.26 | 38.53 |
| 2560 × 1440 | Port Meridian | 5.51 ms | 5.06 ms | 39.56 | 42.49 |
| 3840 × 2160 | Green Valley | 10.50 ms | 8.37 ms | 12.22 | 15.88 |
| 3840 × 2160 | Hangar Zero | 10.17 ms | 7.39 ms | 12.68 | 14.51 |
| 3840 × 2160 | Port Meridian | 8.98 ms | 5.74 ms | 12.25 | 15.11 |

The GPU drawing interval excludes visibility preparation. Completed FPS includes JavaScript, queue backpressure, browser pacing and a final GPU drain. At 1440p the measured draw interval fell on all three maps, while end-to-end throughput fell slightly on two. At 4K all three maps completed more frames with 67%. These are test-host measurements. Choose settings by timing a representative route on the target device.

<a id="edge-tests"></a>

### 边缘稳定性 · Edge stability

[Image readback test](../tools/alias-check.mjs) · [Measurements and crop coordinates](benchmark-aliasing.json). The camera observes Green Valley from 9 m at 1280 × 720. Exposure time is zero and the HUD is excluded. After 19 warmup frames the test measures 19 static frames and 28 frames of slow roll at 0.04° per step. Each pair of numbers in the JSON is the RMS of the first and second frame differences in 8-bit display luma. The second difference is a proxy for high-frequency temporal change. It includes true motion and does not measure optical resolution.

| Slow roll, RMS second difference ↓ | 4× MSAA | 4× MSAA + temporal |
| --- | ---: | ---: |
| Full image | 7.181 | 1.605 |
| Hangar roofs | 15.501 | 2.831 |
| Treetops | 6.697 | 1.382 |
| Runway | 6.939 | 1.766 |

The slow-roll image has less high-frequency change with accumulation. At complete rest the temporal subpixel pattern leaves some residual variation. The full-screen first difference was 0.285 luma levels with accumulation and 0.000 without. Receiver illumination enters history before the shutter and lens. In a separate run with the same new scenery but receiver shadows applied after history, the stationary first difference was 1.207 and the slow-roll second difference was 2.574. [Prior order and readbacks](benchmark-shadow-order.json). Select direct MSAA for a static capture. No readback runs during normal play.

The [projection check](../tools/marker-check.mjs) runs after the image test. With temporal AA and FSR 67% enabled it renders a magenta sphere 14 m down a known velocity ray. The tool compares the centroid of the actual sphere in the reconstructed 1280 × 720 image against the OSD projection. Across two GS and two wind-relative AS cases including a fully inverted view, errors were 0.126, 0.073, 0.314 and 0.009 pixels. This checks camera projection and composition. It does not establish the accuracy of the aerodynamic model.

## Reproduce

```sh
npm ci
npx playwright install chromium
npm run dev
```

Run the benchmark in another terminal.

```sh
SITES="hangar field sierra docks garage canyon islands metro"
FRAMES=240 VERIFY=1 TRACE=1 OUTPUT=bench.json npm run bench -- $SITES
UNPACED=1 FRAMES=300 VERIFY=1 TRACE=1 OUTPUT=unpaced.json npm run bench -- $SITES
for mode in native fsr67 fsr50; do
  UPSCALE=$mode TEMPORAL=1 SHUTTER=18 CAMERA=fpv ROLL_DPS=540 WIDTH=3840 HEIGHT=2160 UNPACED=1 SAMPLE_EVERY=4 FRAMES=140 OUTPUT=flight-$mode.json npm run bench -- field hangar docks
done
OUTPUT=alias.json node tools/alias-check.mjs
CAMERA=fpv ROLL_DPS=540 WIDTH=1600 HEIGHT=900 UNPACED=1 SAMPLE_EVERY=4 FRAMES=220 OUTPUT=roll.json npm run bench -- hangar field docks
```

- The default viewport is 1920 × 1080 at DPR 1. Use `WIDTH`, `HEIGHT`, `FRAMES`, `URL` and `CHROME` to override the profile. The URL must point to the development server so the harness can import the same TypeScript modules.
- On a controlled Linux test host with a working hardware Vulkan ICD, `SOAR_GPU=vulkan` enables the headless test configuration. These are test process flags. The application does not set browser flags. Check the recorded vendor and `isFallbackAdapter` before comparing runs. GPU timestamps require adapter support.
- The optional FPV replay rotates the aircraft at the requested degrees per second. The shutter measures the resulting camera motion. Set `SHUTTER` between 0 and 100, `TEMPORAL=0` for MSAA alone and `UPSCALE` to native, fsr77, fsr67 or fsr50. The regular benchmark defaults to the chase view with no added roll. Use the same camera, resolution and speed for a comparison.
- The first 60 frames warm pipelines and textures. A deterministic trajectory overrides the test pose each frame. The normal simulation, chase camera, OSD and WebGPU passes still run. This benchmark measures rendering and UI with local simulation, excluding initial load, sound, human input and multiplayer latency.
- `fps` counts render callbacks per elapsed second. **completedFps** includes the final wait for the GPU queue. Neither is a physical monitor counter. `frameMs` reports intervals, `cpuMs` the synchronous game loop and `gpuMs` the sampled GPU pass span. These overlap. Never add them or turn a single subsystem's rate into display FPS. The default GPU sample interval is six frames, adjustable with `SAMPLE_EVERY`. Zero disables timestamp queries.
- `UNPACED=1` asks the Chromium test process to disable its frame-rate limiter and GPU vsync. The compositor, driver or virtual GPU can still pace frames. The tool still waits for work to finish. `TRACE=1` retains individual samples. The fixed 120 Hz physics clock has no bearing on monitor refresh.

The definitions follow the browser's [animation timing](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) and [queue completion](https://developer.mozilla.org/en-US/docs/Web/API/GPUQueue/onSubmittedWorkDone) APIs. An animation callback is not proof of a presented frame. The current target is 120 FPS, which gives a full-frame budget of 8.33 ms.

## Historical runs · 早期版本实测

### 逐图复测 · Interleaved 1080p Ultra results

[版本 `5765397`](https://github.com/NJU-SOARLAB/SoarFPV/commit/576539763a81209f017d997b7d746b360f58a003) 包含[岩层、山体遮挡和物体贴地更新](terrain-comparison.md)。每张地图运行两次，使用相同的机型与相机轨迹。每次从新的 Chromium 进程开始，先预热 60 帧，再测 240 帧。第一张图先用默认调度再关闭限帧，第二张图反过来，以此交替。八张图默认调度为 **50.51–59.99 FPS**，关闭浏览器限帧后为 **59.88–69.23 FPS**。表中的 P95 为帧间隔，单位是毫秒。后两列为两种调度模式各自的场景启动时间，单位是秒。保留全部慢帧。

The [interleaved harness](../tools/paired-benchmark.mjs) launches a fresh Chromium process for each case. It alternates order at each site. The [16 runs](benchmark-terrain.json) used a shared NVIDIA RTX5880-Ada-24Q virtual GPU, driver 570.172.18 and Chromium 156.0.8078.4. All cases checked hardware WebGPU, 1920 × 1080 at DPR 1, 4× MSAA, 2048² sun shadows, reversed depth, post-processing and HUD. Results include a GPU queue drain. P95 columns are milliseconds. Start columns are seconds to the first completed scene render.

```sh
VERIFY=1 TRACE=1 FRAMES=240 OUTPUT=paired.json node tools/paired-benchmark.mjs
```

| Map | FPS | P95 | Unpaced FPS | Unpaced P95 | Start (s) | Unpaced start (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 零号机库 · hangar | 59.99 | 16.8 | 63.20 | 21.7 | 2.41 | 2.45 |
| 地下三层 · garage | 59.25 | 16.9 | 63.48 | 21.1 | 1.26 | 1.29 |
| 云溪航校 · field | 58.77 | 17.1 | 61.91 | 21.6 | 5.15 | 5.58 |
| 霜落山谷 · sierra | 57.82 | 16.9 | 62.34 | 22.3 | 4.94 | 4.95 |
| 赤岩峡谷 · canyon | 59.01 | 16.8 | 63.51 | 22.5 | 4.41 | 4.18 |
| 离岛风场 · islands | 50.51 | 36.4 | 69.23 | 22.2 | 5.08 | 4.78 |
| 临港日落 · docks | 57.43 | 16.9 | 59.88 | 21.4 | 4.51 | 4.62 |
| 星港夜航 · metro | 58.26 | 17.1 | 60.19 | 37.4 | 4.45 | 3.83 |

Linux `cpuPsiAvg10` records system CPU pressure over the preceding 10 seconds at the start and end of each case. The boundary samples ranged from 0.01% to 1.14%. Shared-host contention and presentation scheduling remain uncontrolled. The two modes use the same scene quality.

After timing, the harness checked both camera and light buffers at five additional poses per site and mode. The [CPU reference](../tools/visibility-check.mjs) includes the attachment offsets and tests the compacted matrices and colors. It also compared cached and uncached rendering of the rocky sites from the same buffers. All 40 pairs produced identical 1920 × 1080 RGBA readbacks on this run. This comparison covers the cache toggle within the same revision.

### 离岛风场慢帧复查 · Extended island flight

逐图测试中，离岛风场默认调度的 240 帧有 36 个帧间隔超过 25 ms，完成帧率为 50.51 FPS，P95 为 36.4 ms。保留原结果，另用新的浏览器进程按相同设置[延长到 1,800 帧](benchmark-islands.json)。完成帧率为 **54.82 FPS**，P95 为 **32.6 ms**。最初 240 帧有 32 个间隔超过 25 ms，后续 1,560 帧有 116 个。共享主机的调度有波动，这两次测量无法确定每个慢帧的成因。

The extended run used the same path generator, pacing, native resolution and effects in a new Chromium process. Across 1,800 measured intervals, 148 exceeded 25 ms. The slowest interval was 88.8 ms. The JSON also retains six consecutive 300-frame summaries. Both runs include their entire measured interval and the queue drain.

```sh
FRAMES=1800 VERIFY=1 TRACE=1 OUTPUT=islands.json npm run bench -- islands
```

## 场景加载 · Scene startup

`startupMs` 从 WebGPU 设备就绪后开始，到场景首次渲染并等待显卡队列完成时结束。计时不含打开大厅、下载游戏代码、申请设备、真人操作或公网往返。这里使用 localhost。四张场地各增加约 0.42–0.57 MiB 的光照文件，初次加载可能受网速影响。进入同一地图时，已校验的光照数据可在当前页面内复用。

This [separate comparison](benchmark-loading.json) used two fresh processes per revision per site. The first pass alternated which revision ran first. The second pass reversed that order at every site. The earlier [3ba74cf](https://github.com/NJU-SOARLAB/SoarFPV/commit/3ba74cf30f1c23140498f270f74e30f48bd85576) checkout was instrumented with the same startup timer, retaining its original terrain loader. All values below are means in milliseconds. With two observations each these describe individual runs, with no estimate of significance.

| Map | Terrain before | Terrain after | Build before | Build after | Total before | Total after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 云溪航校 · field | 0.1 | 12.8 | 602.2 | 521.2 | 5326.3 | 5228.6 |
| 霜落山谷 · sierra | 92.4 | 86.3 | 451.9 | 343.6 | 5143.1 | 4964.1 |
| 赤岩峡谷 · canyon | 84.2 | 93.0 | 226.2 | 121.8 | 4262.5 | 4696.5 |
| 离岛风场 · islands | 0.1 | 10.3 | 471.6 | 327.8 | 5393.0 | 4973.8 |

- **Terrain** includes elevation and lighting file requests, decompression and validation. The earlier procedural maps could return immediately here because light was computed during construction.
- **Build** includes the collision scene, actor placement, horizon or cover preparation, render objects and asset request setup. The new code precomputes terrain horizons offline and prepares per-flight ground cover and anchor slots.
- **Total** also includes the remaining asynchronous assets, environment, shader compilation, post-processing and initial queue completion. The raw rows distinguish `assets` from `firstFrame` at the final asset notification. Renderer setup and file requests can overlap.

这四组样本中，场景构建平均少用约 81–144 毫秒。首帧总等待在云溪航校、霜落山谷和离岛风场分别缩短约 98、179、419 毫秒，在赤岩峡谷增加 434 毫秒。峡谷在最后一个资源通知之后多花约 403 毫秒，这段也包括着色器和显卡等待。每个组合仅测两次，无法从中分离主机波动或单项改动的影响。

The original Green Valley build had a procedural terrain loader that could complete within one clock tick. Its zero reading is retained. Two system pressure fields for that observation are unavailable and marked null. The terrain and scene timings are complete. In Red Mesa, the average total increased by 434 ms, including about 403 ms in the final compilation and rendering interval.

## 更新前的交替测量 · Previous interleaved runs

[版本 `3a0f9fe`](https://github.com/NJU-SOARLAB/SoarFPV/commit/3a0f9fe5e2ea7c344af4bb2edf472af25ffaa956) 使用相同的地图、机型与相机轨迹，各跑两次。每次从新的 Chromium 进程开始，先预热 60 帧，再测 240 帧。第一张图先用默认调度再关闭限帧，第二张图反过来，以此交替。八张图默认调度为 **49.77–58.99 FPS**，解除浏览器限帧后为 **51.89–61.42 FPS**。以下 P95 为帧间隔，单位是毫秒。所有数据保留慢帧。

The [interleaved harness](../tools/paired-benchmark.mjs) launches a fresh Chromium process for each case. It alternates the order at each site so the second mode does not always run later. The [16 measurements in run order](benchmark-paired.json) used a shared NVIDIA RTX5880-Ada-24Q virtual GPU, driver 570.172.18 and Chromium 156.0.8078.4. Every case checked hardware WebGPU, 1920 × 1080 at DPR 1, 4× MSAA, 2048² sun shadows, reversed depth, post-processing and HUD. Results include a GPU queue drain. P95 columns are milliseconds.

```sh
VERIFY=1 TRACE=1 FRAMES=240 OUTPUT=paired.json node tools/paired-benchmark.mjs
```

| Map | FPS | P95 | Unpaced FPS | Unpaced P95 |
| --- | ---: | ---: | ---: | ---: |
| 零号机库 · hangar | 55.91 | 25.9 | 58.78 | 24.5 |
| 地下三层 · garage | 57.42 | 16.9 | 61.42 | 34.0 |
| 云溪航校 · field | 52.69 | 32.6 | 51.89 | 38.6 |
| 霜落山谷 · sierra | 49.77 | 36.5 | 52.99 | 38.3 |
| 赤岩峡谷 · canyon | 57.70 | 17.0 | 56.58 | 23.1 |
| 离岛风场 · islands | 57.78 | 17.7 | 55.39 | 23.4 |
| 临港日落 · docks | 58.99 | 17.0 | 56.84 | 38.5 |
| 星港夜航 · metro | 54.06 | 32.2 | 54.77 | 37.9 |

Linux `cpuPsiAvg10` records system CPU pressure over the preceding 10 seconds at the start and end of each case. These samples ranged from 0.00% to 0.77%. Host contention and presentation scheduling remain uncontrolled. The two modes share the same scene quality. A repeat is useful for a particular device.

After timing, the harness checked indirect buffer contents at five additional poses per site and mode. On the four rocky sites it compared frames rendered from the same buffers with and without the cache. Across 40 comparisons, at most 3 RGBA channels per 1920 × 1080 frame differed by more than three levels. The largest individual channel difference was 22, with a maximum mean absolute error of 0.00000651 on a 0–255 scale.

## Consecutive runs · 早先的顺序测量

此前用 [`a13186c`](https://github.com/NJU-SOARLAB/SoarFPV/commit/a13186ce2d18f55a33322ec7cc0d234559ab9dc3) 在八张地图飞行。默认调度的完成帧率为 **50.06–58.35 FPS**，关闭浏览器限帧后为 **25.14–53.02 FPS**。保留慢帧、尾部等待和两组测试中帧率较低的结果。10,000 FPS 只有 0.1 ms 的整帧预算，本次未达到。

两轮按顺序进行，未隔离共享主机上的其他作业。Linux CPU 压力指标 `some avg60` 在默认调度测试结束时为 5.34%，关闭限帧测试结束时为 24.55%。这些值是两个结束时刻的系统读数。两轮差值含负载变化，不能归因于限帧开关。

Chromium headless shell 156.0.8078.4 ran WebGPU on an NVIDIA RTX5880-Ada-24Q virtual GPU with driver 570.172.18 on a shared Linux host. The adapter identified itself as NVIDIA Lovelace with `isFallbackAdapter=false`. Every timed run checked native 1920 × 1080, DPR 1, 4× MSAA, reversed depth, 2048² shadows, post-processing and HUD. Use this as a sample for these trajectories. Concurrent workloads and browser scheduling affect results. CPU pressure (Linux PSI, `some avg60`) rose from 5.34% at the end of the default run to 24.55% at the end of the unpaced run. These sequential runs do not establish a causal effect of disabling the limiter.

[Default pacing, 240 frames per site](benchmark-paced.json) · [Limiter disabled, 300 frames per site](benchmark-unpaced.json). All time columns are in milliseconds. CPU, GPU span and GPU draw are medians from the default run.

| Map | FPS | P95 | CPU | GPU span | GPU draw | Unpaced FPS | Unpaced P95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 零号机库 · hangar | 53.52 | 29.1 | 3.50 | 5.12 | 5.12 | 53.02 | 27.4 |
| 云溪航校 · field | 58.35 | 17.7 | 4.10 | 9.74 | 4.50 | 33.30 | 52.6 |
| 霜落山谷 · sierra | 56.34 | 24.7 | 4.10 | 9.67 | 4.99 | 28.46 | 69.9 |
| 临港日落 · docks | 57.24 | 21.2 | 3.00 | 10.60 | 4.39 | 33.86 | 51.4 |
| 地下三层 · garage | 54.13 | 31.6 | 2.50 | 4.28 | 4.28 | 32.70 | 56.2 |
| 赤岩峡谷 · canyon | 52.78 | 33.2 | 4.60 | 11.16 | 5.12 | 31.70 | 51.8 |
| 离岛风场 · islands | 50.06 | 36.6 | 3.60 | 11.87 | 4.78 | 25.14 | 69.9 |
| 星港夜航 · metro | 55.54 | 21.4 | 2.90 | 11.08 | 4.33 | 33.54 | 50.2 |

- **GPU span** covers the first timed compute or render pass through the end of the last timed pass, including gaps. **GPU draw** measures the rendering region after visibility preparation. **GPU compact** in the JSON covers [instance compaction](../src/view/visibility.ts). These intervals can overlap CPU work and include scheduling gaps.
- **Draw accounting** separates direct renderer counters from indirect buffers. `lastIndirect` contains the final visible counts for the camera and the shadow pass. `memoryMiB` comes from the renderer's own memory accounting. Both are diagnostics. Initial asset loading and shader compilation are outside the timed window.
- **Visual checks** run after the timing window. With `VERIFY=1`, the [reference checker](../tools/visibility-check.mjs) reads back the indirect arguments, matrices and colours, then checks five more camera poses per site. The CPU reference allows a 2 mm tolerance around frustum and distance boundaries. Atomic appends can change instance order.
- **Rock bundles** were compared against ordinary draws on the same GPU buffers. Across 40 full-resolution comparisons in the two runs, at most 3 of 8,294,400 RGBA channel samples in any frame differed by more than 3 levels. The largest single-channel difference was 22 and the worst mean absolute difference was 0.00000663 on a 0–255 scale. Small edge differences remain possible.

## Paired measurement · 同机位交替测量

为了单独检查渲染缓存，在每张有岩石的地图选取 120 个相机位置。每个位置只计算一次可见列表，交替先画直接提交或缓存提交，再画另一种。两次使用同一组实例、阴影和后处理。计时从渲染调用开始，分别在同步返回和 GPU 队列完成时取值，排除动画回调的等待时间。每张图另有 10 对预热。结果包含负差值和慢帧。

[Render bundle experiment](../tools/bundle-check.mjs) · [Recorded results](benchmark-bundles.json). Each pair renders the same pose and buffers with the rock bundle first or second on alternating passes. The test measures the rendering call only. It excludes visibility preparation, dynamics and HUD. All columns are milliseconds. Positive differences mean less time with caching. The median of paired differences can differ from the difference of two medians.

| Map | Direct CPU median | Bundled CPU median | Paired CPU median saved | CPU difference Q1 … Q3 | Paired completion median saved |
| --- | ---: | ---: | ---: | ---: | ---: |
| field | 6.9 | 6.7 | +0.5 | -2.1 … +2.9 | +0.9 |
| sierra | 6.3 | 6.2 | +0.1 | -1.7 … +1.9 | +0.1 |
| canyon | 2.9 | 2.7 | +0.2 | -0.8 … +0.9 | +0.0 |
| islands | 6.3 | 6.5 | +0.1 | -2.6 … +2.1 | +0.1 |

The measured CPU savings are small compared with the spread of the paired samples. This does not establish a consistent improvement in displayed FPS. Reproduce after starting the development server.

```sh
BUNDLE_PAIRS=120 FRAMES=60 SAMPLE_EVERY=0 VERIFY=1 TRACE=1 OUTPUT=pairs.json npm run bench -- field sierra canyon islands
```

## Earlier measurements · 过往测量

[Earlier runs](benchmark-history.json) retain two intermediate builds on this machine. Revision `028e3ef` ran during heavy concurrent CPU work and recorded 36.52–55.39 FPS under default pacing. Revision `6717c1f` recorded 39.44–57.10 FPS and introduced the denser valley, revised sunlight and bounded shot batches. Revision `a13186c` also includes the finer outer terrain grid and controller changes. Workload and content differ, so these runs cannot isolate the speedup from any single change. The [original baseline](https://github.com/NJU-SOARLAB/SoarFPV/blob/32e8a73/docs/performance.md) predates the new art and lighting.

各轮测试的地图细节与共享主机负载有差异。不能把两次测量的差值归功于某一个优化，也不能把单个 GPU 阶段的耗时换算成玩家看到的帧率。录像按固定步长采样，播放速率与这里的实测结果彼此独立。
