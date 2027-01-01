# WebGPU frame times at 1440p and 4K

[Back to SoarFPV](../README.md) · [Latest display test](presentation.md) · [Scenery pass data](benchmark-studio.json) · [Stereo data](benchmark-stereo.json) · [Image tests](performance.md#edge-tests) · [Scenery production](art-pipeline.md)

**The target is 120 FPS (8.33 ms).** The latest [monitor presentation test](presentation.md) recorded **50.76–61.14 FPS at 1440p** and **30.99–35.16 FPS at 4K** at native Ultra. See the [stereo entry report](xr-entry.md) for the measurements with a browser XR compositor. Neither outcome certifies a physical headset.

最新的[桌面画布测试](presentation.md)使用原生极高画质，1440p 为 50.76–61.14 FPS，4K 为 30.99–35.16 FPS。开发机没有稳定达到 120 FPS。[头显显示实测方法与仿真记录](xr-entry.md)单独列出双眼重绘。下文保留场景版本的数据，便于重现实验。

## Scenery release

The eight sites in the scenery release completed **48.88–56.26 FPS at 1440p** and **31.84–33.25 FPS at 4K**. The target remains open. Native scene throughput was higher when the presentation path was removed. Headset validation needs separate hardware.

本次用 NVIDIA RTX5880-Ada-24Q 虚拟显卡测试。测试机上的浏览器画布没有达到 120 FPS。原生极高画质下，1440p 的完成速率为 48.88–56.26 FPS，4K 为 31.84–33.25 FPS。关闭窗口呈现后，4K 离屏每秒完成 126.38–166.31 帧。离屏数据仅用于分析渲染负载。头显还要看实际浏览器、佩戴设备和合成器。[头显实测方法](vr.md)和游戏内的本机性能报告可用于复测。

## Native Ultra

The numbers below include the final GPU queue drain. The three time columns list **P50 / P95 in milliseconds**. Each row compares the [previous build](https://github.com/NJU-SOARLAB/SoarFPV/tree/12d344a694941f40e7b6ae309c05a0b9cee6405d) to the [scenery release](https://github.com/NJU-SOARLAB/SoarFPV/tree/2705aca7e410e4e70d9b9fdaa1f88e624f378b7c). Artwork, lighting and flight code also changed. The differences capture the whole update and cannot be attributed to an individual optimization.

### 2560 × 1440

| Site | Prior FPS | Current FPS | Change | Interval | Main thread | GPU span | Renderer MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hangar Zero | 49.11 | 52.79 | +7.5% | 20.30 / 36.00 | 2.30 / 3.00 | 4.81 / 6.86 | 568 → 438 |
| Green Valley | 47.09 | 52.90 | +12.3% | 21.10 / 36.90 | 3.10 / 4.20 | 4.71 / 5.71 | 1052 → 716 |
| Neon Circuit | 52.43 | 56.26 | +7.3% | 19.90 / 21.00 | 1.80 / 2.30 | 4.30 / 5.42 | 267 → 222 |
| Sierra Highline | 51.67 | 52.71 | +2.0% | 20.90 / 36.60 | 3.00 / 4.40 | 4.61 / 7.50 | 1071 → 716 |
| Port Meridian | 53.77 | 52.09 | -3.1% | 20.40 / 37.10 | 2.30 / 3.00 | 4.44 / 7.25 | 893 → 485 |
| Tidal Reach | 50.62 | 48.88 | -3.4% | 21.10 / 38.50 | 3.10 / 4.20 | 4.80 / 9.75 | 1091 → 631 |
| Red Mesa | 49.46 | 50.21 | +1.5% | 20.90 / 38.10 | 2.80 / 3.70 | 4.61 / 7.28 | 1005 → 619 |
| Night Grid | 48.15 | 50.80 | +5.5% | 20.80 / 38.10 | 2.70 / 3.40 | 4.58 / 7.67 | 782 → 425 |

### 3840 × 2160

| Site | Prior FPS | Current FPS | Change | Interval | Main thread | GPU span | Renderer MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hangar Zero | 17.33 | 33.20 | +91.6% | 27.20 / 45.00 | 2.50 / 3.40 | 9.92 / 17.87 | 823 → 711 |
| Green Valley | 17.05 | 33.25 | +95.0% | 27.10 / 44.30 | 3.40 / 4.70 | 11.97 / 16.77 | 1211 → 893 |
| Neon Circuit | 18.36 | 33.08 | +80.2% | 28.30 / 45.40 | 1.90 / 2.60 | 9.06 / 17.77 | 427 → 399 |
| Sierra Highline | 18.12 | 32.32 | +78.4% | 30.00 / 37.40 | 3.40 / 5.90 | 8.62 / 17.03 | 1230 → 893 |
| Port Meridian | 18.36 | 33.13 | +80.4% | 27.80 / 44.80 | 2.60 / 3.90 | 8.29 / 13.58 | 1053 → 662 |
| Tidal Reach | 18.18 | 31.84 | +75.1% | 28.40 / 46.40 | 3.40 / 4.50 | 8.64 / 17.14 | 1251 → 809 |
| Red Mesa | 17.12 | 32.71 | +91.1% | 28.40 / 45.30 | 3.00 / 4.50 | 9.54 / 17.19 | 1165 → 796 |
| Night Grid | 17.51 | 32.96 | +88.2% | 27.90 / 44.90 | 2.90 / 3.90 | 8.47 / 16.14 | 941 → 610 |

The median per-site change was +3.8% at 1440p and +84.3% at 4K. The 4K ratios ranged from 1.75–1.95×. Short runs fluctuate with the host scheduler, GPU sharing and browser composition. At 1440p the port and island runs were 3.1% and 3.4% slower respectively. Treat small differences as inconclusive. The current P95 window intervals range from 21.0–38.5 ms at 1440p to 37.4–46.4 ms at 4K.

- **Interval** measures time to the next submission opportunity, including waiting on the bounded queue and the browser callback.
- **Main thread** covers the synchronous game loop, input and HUD work, scene traversal and WebGPU submission. It can include synchronous API waits.
- **GPU span** uses timestamp queries from the first measured GPU pass to the last. This interval can include command gaps and scheduling. The pass breakdown below helps locate expensive work. CPU and GPU columns overlap.
- **Renderer MiB** is the peak allocation estimate reported by Three.js. It excludes browser surfaces, driver allocations, some custom GPU resources and the rest of the process. The measured renderer footprint fell by 17.0–45.6% at 1440p and 6.5–37.1% at 4K.

### Repeat runs on the two coastal sites

The first 1440p pass showed a small regression on both sites with animated water. To check that result we ran another **600 frames per site, build and round** at the same settings. The second round reversed both the order of the sites and the order of the builds. [All eight raw runs](benchmark-coast.json) include 150 GPU samples each. The original survey above is unchanged.

| Site | Round | Previous → updated FPS | P95 interval, ms | P95 GPU span, ms |
| --- | ---: | ---: | ---: | ---: |
| Port Meridian | 1 | 51.30 → 53.60 | 36.6 → 36.8 | 16.10 → 7.26 |
| Port Meridian | 2 | 52.25 → 52.61 | 36.8 → 37.0 | 15.85 → 5.38 |
| Tidal Reach | 1 | 50.84 → 48.93 | 37.2 → 38.3 | 16.80 → 7.40 |
| Tidal Reach | 2 | 50.74 → 50.99 | 37.4 → 37.4 | 16.25 → 7.58 |

The port improved in both repeat runs. The island results went in opposite directions. The shorter GPU spans did not translate into a consistent reduction in the window's P95 interval. A desktop display with a known refresh rate is still needed to check the 8.33 ms target.

## Where the time goes

Current **4K canvas**, median milliseconds. The first four columns are main-thread timings. The final four are individual GPU passes. Each median is computed independently. The full results include shadow, temporal, depth and visibility passes and the light shafts in Hangar Zero.

| Site | Sim + scene | Cull submit | Draw submit | OSD | Scene GPU | GTAO | Bloom | Lens / output |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Hangar Zero | 0.30 | 0.00 | 1.80 | 0.30 | 1.28 | 3.42 | 0.15 | 0.41 |
| Green Valley | 0.40 | 0.30 | 2.40 | 0.40 | 1.06 | 0.69 | 0.15 | 0.46 |
| Neon Circuit | 0.20 | 0.00 | 1.30 | 0.30 | 0.81 | 3.76 | 0.15 | 0.42 |
| Sierra Highline | 0.30 | 0.30 | 2.30 | 0.40 | 1.17 | 0.70 | 0.15 | 0.44 |
| Port Meridian | 0.30 | 0.10 | 1.80 | 0.40 | 0.84 | 0.62 | 0.15 | 0.50 |
| Tidal Reach | 0.40 | 0.30 | 2.30 | 0.40 | 0.79 | 0.62 | 0.15 | 0.53 |
| Red Mesa | 0.40 | 0.30 | 1.80 | 0.40 | 1.14 | 0.65 | 0.15 | 0.46 |
| Night Grid | 0.40 | 0.20 | 1.90 | 0.30 | 0.79 | 0.75 | 0.16 | 0.49 |

- **Indoors.** GTAO occupies 3.42 ms in the hangar and 3.76 ms in the garage. Close receivers cover most of the frame. On supporting devices [the optics pass](../src/view/optics.ts) copies depth sample zero into a cache-friendly R32F image, preserving the source depth buffer. The resolve accumulates the receiver's local lighting before the lens and shutter. [Image measurements](performance.md) include tree and roof edges and a projected flight-vector target.
- **Terrain.** [Tile submission](../src/view/terrain-grid.ts) preserves all vertex samples, triangle winding and skirts. Small strips reuse vertices, opaque props precede terrain and nearby patches are sorted at each quadtree refresh. Independent camera and light lists preserve off-camera shadow casters. The volume and screen-space effects have explicit [extent and visibility limits](art-pipeline.md#materials-and-lighting).
- **City and port.** [Conservative occluders](../src/view/occlusion.ts) remove instances hidden behind fully opaque structures. Wave and contact cues use ship footprints. Atmospheric scattering runs on the sight line. [Bloom](../src/view/bloom.ts) shares the same five-level HDR pyramid across the image and encodes its compute dispatches in one submission.
- **Compositor.** Surface acquisition happens before control sampling and scene submission. Very large HUDs request a CPU-backed 2D canvas to avoid stalling WebGPU behind the text and plot layer. The actual backing store is chosen by the browser. This leaves both the scene and instrument resolution intact.

### Visibility checks

The [readback check](../tools/visibility-check.mjs) compares instance selection against the CPU reference, including the independent light list. [Eight sites and five camera turns per site](benchmark-visibility.json) passed at 1344 × 756. Four sites also compare rock bundles with direct draws on identical buffers. The largest channel difference was 4/255. The maximum fraction of channel samples differing by more than three levels was below 0.000025%. Readbacks run outside the timing window. Scenes without GPU-compacted objects report zero instances.

```sh
WIDTH=1344 HEIGHT=756 FRAMES=44 VERIFY=1 PROFILE=1 CAMERA=fpv ROLL_DPS=180 UNPACED=1 SAMPLE_EVERY=5 OUTPUT=visibility.json node tools/benchmark.mjs hangar field garage sierra docks islands canyon metro
```

## Assets and memory

Local 4K canvas test. Startup runs from the terrain request to the first submitted frame's GPU fence, after device creation. Asset counts sum resource-timing `decodedBodySize` entries for terrain, sky, lighting, models, codecs, textures and regional levels. The second value includes transfers completed during warm-up and the flight. This measurement excludes the HTML shell, UI and music. It does not estimate Internet download time. JS heap is a final sample, sensitive to garbage collection. Texture and storage sizes are end-of-run renderer estimates in MiB.

| Site | Local startup, s | Prior assets, MiB | Current start → end, MiB | JS heap | Textures | Storage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hangar Zero | 3.17 → 2.99 | 17.0 | 45.7 → 45.7 | 126.7 | 700.9 | 0.0 |
| Green Valley | 6.71 → 4.92 | 40.1 | 77.0 → 103.8 | 268.1 | 846.5 | 21.4 |
| Neon Circuit | 2.03 → 1.84 | 6.9 | 16.8 → 16.8 | 76.9 | 397.4 | 0.0 |
| Sierra Highline | 5.67 → 5.24 | 54.7 | 96.4 → 123.2 | 327.2 | 844.4 | 29.0 |
| Port Meridian | 4.76 → 3.67 | 33.0 | 88.6 → 115.4 | 223.1 | 640.1 | 5.1 |
| Tidal Reach | 5.84 → 4.49 | 41.9 | 76.9 → 118.0 | 270.7 | 767.3 | 17.3 |
| Red Mesa | 5.53 → 4.47 | 49.7 | 92.7 → 119.6 | 294.1 | 763.6 | 17.9 |
| Night Grid | 4.56 → 3.73 | 27.6 | 66.9 → 89.1 | 193.2 | 588.6 | 5.4 |

The higher-resolution PBR content increases downloads and can increase JavaScript memory during decoding. The previous release had smaller, flatter materials. During these 4K flights the new build loaded 16.8–123.2 MiB per site. [Region selection](../src/view/streaming.ts) and [mip range requests](../src/view/region-fetch.ts) keep unused full-size maps off the critical path. The decoded GPU block format depends on the device. Shader compilation runs alongside nearby refinement.

## Presentation control

An independent [control](../tools/benchmark-presentation.mjs) uses the same browser, two-slot queue, resolution and callback policy. The first row counts idle browser callbacks. The second changes one WebGPU clear colour each frame. The third adds a full-size 2D canvas with forty changing text strings and a reticle. All entries are rates per wall second. No simulator code is loaded.

| Control | 1440p | 4K |
| --- | ---: | ---: |
| Animation callbacks only | 57.52 | 57.61 |
| WebGPU animated clear | 42.10 | 43.72 |
| Clear + canvas gauges | 65.78 | 38.25 |

Even the colour-only surface stayed below 120 FPS on this host. This demonstrates substantial presentation overhead in this configuration. There is no observation of physical scanout or evidence of a specific hardware frame cap. A local test on the intended GPU and display is necessary.

## Render throughput

The [texture diagnostic](../tools/benchmark-client.mjs) replaces the last surface with an unpresented texture of the same dimensions. It still runs the game loop, culling, eye-independent monitor postprocessing and instrument code. It bypasses canvas presentation and browser composition, and advances render nodes once per frame. The queue is limited to two outstanding frames. Final GPU drain is included. Rates are completed render jobs per wall second. Only the canvas test above uses the browser animation clock for all samples.

| Site | 1440p frames/s | Slot interval | 4K frames/s | Slot interval |
| --- | ---: | ---: | ---: | ---: |
| Hangar Zero | 220.63 → 228.71 | 3.90 / 8.00 | 47.52 → 126.38 | 8.10 / 8.80 |
| Green Valley | 192.91 → 196.12 | 4.00 / 7.90 | 42.11 → 144.88 | 6.40 / 8.70 |
| Neon Circuit | 215.58 → 244.58 | 3.80 / 7.80 | 49.14 → 126.62 | 7.60 / 8.90 |
| Sierra Highline | 178.54 → 208.91 | 4.30 / 8.10 | 47.67 → 136.51 | 7.10 / 8.90 |
| Port Meridian | 240.14 → 235.96 | 3.30 / 7.00 | 54.79 → 166.31 | 5.40 / 8.00 |
| Tidal Reach | 215.63 → 203.29 | 3.60 / 7.70 | 52.22 → 147.12 | 5.70 / 8.60 |
| Red Mesa | 192.08 → 206.82 | 3.80 / 8.30 | 48.52 → 140.49 | 6.50 / 8.70 |
| Night Grid | 227.22 → 248.99 | 3.10 / 7.20 | 51.50 → 156.11 | 5.70 / 8.20 |

These results answer whether rendering can service the requested rate without the presentation path. They do not count displayed frames. P95 intervals above 8.33 ms indicate a long tail even when the average throughput exceeds 120.

## Stereo rendering

The table below measures rendering without a compositor. The separate [browser session comparison](xr-entry.md) includes XR entry, browser presentation and any rotational reprojections between fresh pairs. It also documents the small native test where sustained throughput decreased.

[The headset workload](../tools/benchmark-xr.mjs) uses a 4,320 × 2,160 HDR target, separate 2,160 × 2,160 output layers, 64 mm eye spacing, a moving head, 90° vertical field of view, 4× MSAA and 2,048² shadows. Each run uses 48 warm-up pairs and 240 measured pairs under queue backpressure. The simulation advances at 120 Hz on a synthetic clock. Its two simulated seconds are independent of wall time. The final image check samples 25,920 scene pixels per eye outside the instrument panel. A displayed stereo pair would also need a headset runtime, presentation and lens warp.

| Site | Pairs/s | Slot interval | CPU submit | Redraws | Reprojects | Disparate samples |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hangar Zero | 221.36 | 4.30 / 9.00 | 1.20 / 4.60 | 240 | 0 | 70.8% |
| Green Valley | 190.54 | 4.50 / 10.40 | 1.70 / 4.80 | 240 | 0 | 70.3% |
| Neon Circuit | 306.36 | 3.40 / 5.90 | 0.80 / 3.40 | 240 | 0 | 54.5% |
| Sierra Highline | 196.18 | 4.50 / 8.70 | 1.60 / 4.50 | 240 | 0 | 71.7% |
| Port Meridian | 227.25 | 3.90 / 8.00 | 1.20 / 3.70 | 240 | 0 | 61.9% |
| Tidal Reach | 189.45 | 4.40 / 10.40 | 1.90 / 4.90 | 240 | 0 | 69.0% |
| Red Mesa | 198.45 | 4.30 / 9.60 | 1.40 / 4.30 | 240 | 0 | 62.9% |
| Night Grid | 218.76 | 3.90 / 9.90 | 1.30 / 3.90 | 240 | 0 | 57.5% |

The test target is a desktop GPU. No PICO runtime, headset thermals or motion-to-photon delay was measured. [The VR guide](vr.md) covers device startup, controls, loss of tracking and on-device reports. Headset optics use each eye's own projection. The monitor's distortion, temporal history and camera shutter are deliberately separate.

## Reproduce

The test on 2027-01-01 UTC used Linux x86-64, an NVIDIA RTX5880-Ada-24Q vGPU, driver 570.172.18 and Playwright Chromium 156.0.8078.4 with a hardware Vulkan backend. One browser process per desktop site, target and resolution. Alternate resolution order at each site. The current and previous suites ran separately on the same machine. The [measurement harness](../tools/benchmark-sites.mjs) was also copied to the baseline tree with its matching benchmark client and profilers. No simulator module from the current release was used in the baseline. Each cell uses a single run. All slow intervals remain in the sample.

- Native DPR 1, 4× MSAA, temporal anti-aliasing, 2048² shadow map, FPV optics, HUD and the default 18% shutter setting. There is no dynamic resolution. No FSR or frame generation is used.
- Indoor MICA 3 or outdoor VOLT 5. The bench submits a repeatable trajectory with a 180°/s roll, 60 virtual frames/s and a 120 Hz physics step. Each desktop run warms up for 60 frames, then records 210. GPU timing samples every fourth frame, including the first, for 53 samples in every run. The benchmark excludes audio and network matches.
- Chromium is asked to disable limiter and GPU vsync in the diagnostic runs. The game changes no user or driver settings. Use `UNPACED=0` to measure ordinary browser scheduling. `SOAR_GPU=vulkan` is specific to this Linux test setup.

```sh
npm ci
npx playwright install chromium
npm run dev
```

From another terminal with a hardware WebGPU adapter, run the commands below. The desktop suite writes each result as it completes. Keep a different directory for each build. To limit the workload, specify one or more site IDs after `--`, set `HEIGHT=1440` or `2160`, or select `FRAME_TARGET=canvas` or `texture`.

```sh
OUTPUT=build/benchmarks npm run bench:sites
UNPACED=1 FRAMES=210 OUTPUT=build/presentation.json node tools/benchmark-presentation.mjs
WIDTH=2160 HEIGHT=2160 FRAMES=240 WARMUP=48 OUTPUT=build/stereo.json npm run bench:xr -- hangar field garage sierra docks islands canyon metro
OUTPUT=build/alias.json node tools/alias-check.mjs
```

For an actual session, enable **Show frame rate**, fly a lap and choose **Pause → Export performance report**. The wide-screen HUD covers the last 120 intervals. The local JSON includes up to 3,600 intervals and separates headset scene renders and rotation reprojections. GPU draw time is optional and smoothed. No report leaves the device unless you share it. A slow display, foreground application or driver can affect a real session. [Earlier 1080p runs and detailed timing definitions](performance.md) document the development history.
