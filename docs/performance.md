# WebGPU 性能与复测 · Measuring performance

渲染器直接创建 WebGPU 后端。极高档使用完整设备像素比、4× MSAA、2048² 太阳阴影、环境反射、近景模型、地表细节、环境光遮蔽和辉光。分辨率不会因为掉帧自动降低。视锥裁剪作用于可见实例和投影物两套列表，镜头外的物体仍能向镜头内投影。地形网格重复使用索引，高度和法线常驻存储缓冲区，切换层级时只更新变化的区块。

The renderer directly uses WebGPU. Ultra maintains native device pixel ratio, anti-aliasing and all visual passes. Terrain topology is shared, with one instanced draw per active grid resolution. PBR material constants are packed into vertex attributes on authored machinery. Static file compression runs at build time. The live frame queue allows at most two outstanding frames so stale controls cannot build up for seconds.

## Reproduce

```sh
npm ci
npx playwright install chromium
npm run dev
```

Run the benchmark in another terminal.

```sh
FRAMES=240 TRACE=1 OUTPUT=bench.json npm run bench -- hangar field sierra docks garage canyon islands metro
```

- The default viewport is 1920 × 1080 at DPR 1. Use `WIDTH`, `HEIGHT`, `FRAMES`, `URL` and `CHROME` to override the profile. The URL must point to the development server so the harness can import the same TypeScript modules.
- On a controlled Linux test host with a working hardware Vulkan ICD, `SOAR_GPU=vulkan` enables the headless test configuration. These are test process flags. The application does not set browser flags. Check the recorded vendor and `isFallbackAdapter` before comparing runs. GPU timestamps require adapter support.
- The first 60 frames warm pipelines and textures. A deterministic trajectory overrides the test pose each frame. The normal simulation, chase camera, OSD and WebGPU passes still run. This benchmark measures rendering and UI with local simulation, excluding initial load, sound, human input and multiplayer latency.
- `fps` counts render callbacks per elapsed second. **completedFps** includes the final wait for the GPU queue. Neither is a physical monitor counter. `frameMs` reports intervals, `cpuMs` the synchronous game loop and `gpuMs` the sampled GPU pass span. These overlap. Never add them or turn a single subsystem's rate into display FPS. The default GPU sample interval is six frames, adjustable with `SAMPLE_EVERY`. Zero disables timestamp queries.
- `UNPACED=1` asks the Chromium test process to disable its frame-rate limiter and GPU vsync. The compositor, driver or virtual GPU can still pace frames. The tool still waits for work to finish. `TRACE=1` retains individual samples. The fixed 120 Hz physics clock has no bearing on monitor refresh.

The definitions follow the browser's [animation timing](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) and [queue completion](https://developer.mozilla.org/en-US/docs/Web/API/GPUQueue/onSubmittedWorkDone) APIs. An animation callback is not proof of a presented frame. At 10,000 frames/s the entire frame budget would be 0.1 ms. The measured renderer is well above this budget.

## Baseline · 1080p Ultra

The following run used Chromium headless shell 156.0.8078.4 with hardware WebGPU on an NVIDIA RTX5880-Ada-24Q virtual GPU, driver 570.172.18. These measurements describe this machine and these trajectories. They are not hardware requirements or a guaranteed frame rate.
Revision `a31f4f8`. [Default pacing, 240 frames per site](benchmark-paced.json) and [limiter disabled, 300 frames](benchmark-unpaced.json). Frame intervals and GPU medians below are from the default run.

| Map | Completed FPS | p95 interval (ms) | Median GPU (ms) | Limiter disabled, completed FPS |
| --- | ---: | ---: | ---: | ---: |
| hangar | 59.11 | 16.9 | 4.21 | 59.26 |
| field | 59.73 | 16.9 | 3.65 | 59.43 |
| sierra | 58.91 | 16.9 | 3.83 | 59.26 |
| docks | 58.77 | 16.9 | 4.21 | 60.56 |
| garage | 59.50 | 16.9 | 4.33 | 56.77 |
| canyon | 57.91 | 17.4 | 4.32 | 54.93 |
| islands | 54.20 | 32.7 | 4.30 | 62.81 |
| metro | 57.09 | 19.6 | 4.11 | 63.83 |

上述基线保留慢帧。浏览器提交、GPU 完成和屏幕呈现是不同的观测量。关闭浏览器限帧不保证提高吞吐量，不能以提交速度代替实测完成速度。
