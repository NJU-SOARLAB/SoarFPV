# Meadow weather and soaring performance

在同一台 RTX5880-Ada-24Q 虚拟显卡上，CIRRUS 26 收桨滑翔、积云与气流仪表全部开启时，原生极高画质的浏览器画布在 1440p 完成 57.04 FPS，在 4K 完成 34.35 FPS。两者均未达到 120 FPS。离屏纹理只用于分析渲染开销，不能代表显示帧率。

## Browser canvas

The [desktop benchmark](../tools/benchmark-client.mjs) flew a CIRRUS 26 from 160 m above the Meadow runway. Both conditions used FLOW=1. In calm air the game retains the variometer and omits airflow arrows and the wind map. The cumulus preset adds turbulence, lift, cloud shadows, volumetric clouds and the airflow HUD.

Rates include the final WebGPU queue drain. Frame, CPU and GPU times give P50 / P95 in milliseconds. The browser canvas includes presentation work. FPS counts completed submissions and does not measure the physical display's refresh rate.

| Resolution  | Forecast | Canvas FPS | Frame interval |       CPU |     GPU span | Intervals over 50 ms | Peak renderer MiB |
| ----------- | -------- | ---------: | -------------: | --------: | -----------: | -------------------: | ----------------: |
| 2560 × 1440 | Calm     |      58.40 |    20.1 / 21.3 | 2.3 / 3.0 |  4.61 / 5.39 |             1 of 210 |            415.83 |
| 2560 × 1440 | Cumulus  |      57.04 |    20.6 / 22.7 | 2.7 / 3.9 |  4.31 / 5.48 |             3 of 210 |            424.85 |
| 3840 × 2160 | Calm     |      34.39 |    27.2 / 44.1 | 2.5 / 3.3 | 8.26 / 15.80 |             3 of 210 |            593.06 |
| 3840 × 2160 | Cumulus  |      34.35 |    28.0 / 43.9 | 3.0 / 5.0 | 8.38 / 16.78 |             2 of 210 |            602.08 |

The 4K cumulus run had 22 intervals above 33.33 ms and a maximum interval of 82.0 ms. Calm air had 20 and a maximum of 113.3 ms. Individual long frames remain. The two 4K canvas rates differ by only 0.04 FPS, well within the variation expected from one short run.

## Offscreen texture

The scene, temporal history, optics, weather, physical flight and separate HUD drawing continue. The final colour goes to a full-size RGBA8 texture, bypassing browser presentation. The two-frame GPU queue controls progress. These throughput measurements cannot establish a visible 120 FPS result.

| Resolution  | Forecast | Completed frames/s | Frame interval |       CPU |    GPU span | Intervals over 50 ms | Peak renderer MiB |
| ----------- | -------- | -----------------: | -------------: | --------: | ----------: | -------------------: | ----------------: |
| 2560 × 1440 | Calm     |             276.72 |      2.9 / 7.2 | 1.6 / 2.7 | 1.78 / 4.42 |             0 of 210 |            429.90 |
| 2560 × 1440 | Cumulus  |             241.91 |      3.7 / 7.5 | 2.0 / 3.7 | 3.57 / 4.19 |             0 of 210 |            438.92 |
| 3840 × 2160 | Calm     |             186.62 |      5.0 / 6.9 | 2.2 / 3.0 | 4.61 / 7.05 |             0 of 210 |            624.70 |
| 3840 × 2160 | Cumulus  |             161.24 |      5.7 / 8.2 | 2.7 / 4.4 | 5.63 / 7.83 |             0 of 210 |            633.72 |

With weather active, offscreen throughput fell by 12.6% at 1440p and 13.6% at 4K. The load includes different flight paths and visibility. It cannot be attributed entirely to the cloud shader. The cloud volume adds one instanced scene draw and about 9 MiB of decoded texture storage. Reported renderer memory excludes browser surfaces, driver allocations and other process memory.

## What changed at 4K

Two initial 4K runs with the airflow overlay reached 16.29 and 16.87 canvas FPS. Offscreen results were 48.28 and 47.11 frames/s, with stalls roughly every tenth frame. The first run's interval P95 was 112.8 ms even though its synchronous CPU P95 was 3.7 ms and its measured GPU span P95 was 7.63 ms.

- Keeping the weather and switching off the airflow overlay yielded 33.88 canvas FPS and 161.45 offscreen frames/s.
- A 105-frame offscreen diagnostic skipped only the 25 × 25 radar tile copy. It reached 167.12 frames/s.
- A second diagnostic retained the copy and requested `willReadFrequently` for just that source canvas. It reached 157.66 frames/s with an 8.3 ms P95 interval. The large HUD canvas already requested this mode.

The evidence implicates the cross-canvas copy in this Chromium configuration. The [radar source](../src/view/airflow.ts) now uses the same readback preference while keeping its original resolution, contents and update cadence. The final tables include this change, the windbreak model and every applicable HUD pass. On the final build, the large difference between canvas and texture cadence points to substantial presentation or scheduling overhead. Timestamp queries do not isolate browser compositing, and CPU submission overlaps GPU work.

## Flight checks

Release coordinates were (0, 160, −46) m in world space, with 8.089 m/s true airspeed. The unpowered aircraft flies on its actual controls and integrator throughout warm-up and measurement. Each submission advances two 120 Hz physics steps. Virtual time moves continuously from 0 to 1.0 s during warm-up and to 4.5 s after the next 420 steps. The wall clock used for throughput is independent. Live runs reject a time discontinuity, aircraft replacement, touchdown, motor power or missing applicable overlay and cloud draws.

| Forecast | Measured height above runway (m) | Airspeed (m/s) | Peak wind (m/s) | Total path since release (m) | Cloud instances per frame |
| -------- | -------------------------------: | -------------: | --------------: | ---------------------------: | ------------------------: |
| Calm     |                    158.51–159.65 |      7.88–8.05 |               0 |                        35.91 |                         0 |
| Cumulus  |                    160.12–162.61 |      7.84–8.08 |            2.35 |                        39.37 |                     51–54 |

Within each weather condition the recorded flight state matched across both output targets and both resolutions. All 210 cumulus frames invoked the volume draw, tracer plot, airflow radar and lift instrument in each run. Calm runs drew the lift instrument on all 210 frames. All eight runs returned 53 complete GPU timing samples each. One measurement per configuration is a performance snapshot.

## Reproduction

These measurements used Linux x86-64, NVIDIA RTX5880-Ada-24Q vGPU, driver 570.172.18, hardware Vulkan and Playwright Chromium 156.0.8078.4 on 2027-01-01 UTC. Each cell launches a fresh browser process. The [survey](../tools/benchmark-sites.mjs) uses native Ultra, DPR 1, 4× scene MSAA, temporal AA, 2048² shadows, FPV, 18% shutter, the HUD and both output targets. It warms up for 60 frames, measures 210 and samples GPU timestamps every fourth frame. The unpaced launch flags apply only to the benchmark browser.

After installing the project dependencies and Playwright Chromium, start an isolated local development server in one terminal.

```sh
HOST=127.0.0.1 PORT=39009 npm run dev
```

Run from the same checkout in another terminal. Use a port available on your machine and match the URL. The Vulkan option here corresponds to the tested Linux adapter.

```sh
export URL=http://127.0.0.1:39009/soarfpv/
export SOAR_GPU=vulkan UNPACED=1 FRAME=cirrus FLOW=1 FRAMES=210 TRACE=1
FORECAST=calm OUTPUT=build/weather-calm node tools/benchmark-sites.mjs meadow
FORECAST=cumulus OUTPUT=build/weather-cumulus node tools/benchmark-sites.mjs meadow
```

Each directory contains separate `canvas.json` and `texture.json` results plus individual files under the matching target subdirectories. Inspect `runs[].flight` for measured state and draw counts. Use `HEIGHT=1440` or `2160` and `FRAME_TARGET=canvas` or `texture` for a subset. `FLOW=0` disables the optional airflow display. Selecting a frame, a forecast or FLOW=1 enables integrated flight. With none of these options the [original scripted survey](webgpu.md) still runs its 180°/s camera roll. A nonzero scripted roll cannot be combined with integrated flight.

Run `node --import tsx --test tests/benchmark-weather.test.mjs` for the clock, preset and instrumentation checks without a GPU.
