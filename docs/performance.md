# WebGPU 性能与复测 · Measuring performance

渲染器直接创建 WebGPU 后端。极高档使用完整设备像素比、4× MSAA、2048² 太阳阴影、环境反射、近景模型、地表细节、环境光遮蔽和辉光。分辨率不会因为掉帧自动降低。视锥裁剪作用于可见实例和投影物两套列表，镜头外的物体仍能向镜头内投影。地形网格重复使用索引，高度和法线常驻存储缓冲区，切换层级时只更新变化的区块。

The renderer directly uses WebGPU. Ultra maintains native device pixel ratio, anti-aliasing and all visual passes. Terrain topology is shared, with one instanced draw per active grid resolution. PBR material constants are packed into vertex attributes on authored machinery. Static file compression runs at build time. The [frame queue](../src/view/frame-queue.ts) allows up to two outstanding frames. The optional wide-screen readout plots the latest 120 frame intervals and recomputes their P95 twice per second. Pausing or resetting clears the sample window.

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
```

- The default viewport is 1920 × 1080 at DPR 1. Use `WIDTH`, `HEIGHT`, `FRAMES`, `URL` and `CHROME` to override the profile. The URL must point to the development server so the harness can import the same TypeScript modules.
- On a controlled Linux test host with a working hardware Vulkan ICD, `SOAR_GPU=vulkan` enables the headless test configuration. These are test process flags. The application does not set browser flags. Check the recorded vendor and `isFallbackAdapter` before comparing runs. GPU timestamps require adapter support.
- The first 60 frames warm pipelines and textures. A deterministic trajectory overrides the test pose each frame. The normal simulation, chase camera, OSD and WebGPU passes still run. This benchmark measures rendering and UI with local simulation, excluding initial load, sound, human input and multiplayer latency.
- `fps` counts render callbacks per elapsed second. **completedFps** includes the final wait for the GPU queue. Neither is a physical monitor counter. `frameMs` reports intervals, `cpuMs` the synchronous game loop and `gpuMs` the sampled GPU pass span. These overlap. Never add them or turn a single subsystem's rate into display FPS. The default GPU sample interval is six frames, adjustable with `SAMPLE_EVERY`. Zero disables timestamp queries.
- `UNPACED=1` asks the Chromium test process to disable its frame-rate limiter and GPU vsync. The compositor, driver or virtual GPU can still pace frames. The tool still waits for work to finish. `TRACE=1` retains individual samples. The fixed 120 Hz physics clock has no bearing on monitor refresh.

The definitions follow the browser's [animation timing](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) and [queue completion](https://developer.mozilla.org/en-US/docs/Web/API/GPUQueue/onSubmittedWorkDone) APIs. An animation callback is not proof of a presented frame. At 10,000 frames/s the entire frame budget would be 0.1 ms. The measured renderer is well above this budget.

## 逐图复测 · Interleaved 1080p Ultra results

[版本 `3a0f9fe`](https://github.com/NJU-SOARLAB/SoarFPV/commit/3a0f9fe5e2ea7c344af4bb2edf472af25ffaa956) 使用相同的地图、机型与相机轨迹，各跑两次。每次从新的 Chromium 进程开始，先预热 60 帧，再测 240 帧。第一张图先用默认调度再关闭限帧，第二张图反过来，以此交替。八张图默认调度为 **49.77–58.99 FPS**，解除浏览器限帧后为 **51.89–61.42 FPS**。以下 P95 为帧间隔，单位是毫秒。所有数据保留慢帧。10,000 FPS 要求整帧在 0.1 ms 内完成，本次未达到。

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
