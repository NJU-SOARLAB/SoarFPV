# 飞行实拍 · In-engine flights

下图取自浏览器里运行的游戏，包含飞行仪表。全部 16 张画面在原生极高画质、1920 × 1080 英文界面下采集。每段只设置初始机位、飞机状态和操纵输入，后续轨迹由 120 Hz 的飞行模型计算。练习机和 ZMO 从冷启动开始，其余片段从各自的空中起点开始。游戏实时帧率另见[性能测量](performance.md)。

These are browser captures with the flight instruments on. The [input scripts](../tools/sorties.mjs) set initial conditions and pilot commands. The integrator produces the motion, RPM, control surfaces, scores and impacts. The original twelve shots span 60 seconds. The full schedule, including the four additional aircraft, is sampled on a fixed clock that can run slower than real time. [Wall-clock measurements](performance.md) are recorded separately.

| 00:00 · MICA 3 · 机库穿门 / Indoor gates | 00:05 · SCOUT 1200 · 冷启动起飞 / Cold start |
| --- | --- |
| ![Hangar Zero](flights/hangar.webp) | ![Green Valley takeoff](flights/runway.webp) |
| **00:15 · SCOUT 1200 · 机载视角 / Onboard** | **00:18.8 · ATLAS 7 · 山谷巡航 / Highline** |
| ![Trainer nose camera](flights/canopy.webp) | ![Granite cliffs](flights/ridge.webp) |
| **00:23.3 · STRIX T85 · 越桥 / Bridge crossing** | **00:29.8 · ZEN 700 · 港区侧飞 / Side flight** |
| ![Turbine over the strait](flights/bridge.webp) | ![Harbour cranes](flights/dock.webp) |
| **00:34.8 · VOLT 5 · 地库竞速 / Garage gates** | **00:39.3 · PRISM F3A · 手动滚转 / Manual roll** |
| ![Neon circuit](flights/neon.webp) | ![Roll in the canyon](flights/roll.webp) |
| **00:43.3 · MICA 3 · 定向打靶 / Targets** | **00:46 · VECTOR 80 · 夜航 / City flight** |
| ![Target practice](flights/pad.webp) | ![City after dark](flights/tower.webp) |
| **00:51 · VECTOR 80 · 放轮通场 / Gear pass** | **00:55.5 · ZEN 550 · 低空悬停 / Hover** |
| ![Pilot view](flights/flyby.webp) | ![Helicopter at the flight line](flights/low.webp) |

| 01:00 · AURA 3S · 云台跟拍 / Gimbal | 01:05.2 · OmniNxt · 室内穿行 / Research quad |
| --- | --- |
| ![AURA 3S](flights/gimbal.webp) | ![OmniNxt](flights/lab.webp) |
| **01:09.5 · RIFT 580 · 负总距倒飞 / Inverted** | **01:15.8 · ZMO · 倾转过渡 / Transition** |
| ![Negative collective](flights/inverted.webp) | ![Tiltrotor transition](flights/tilt.webp) |

## 复现 · Reproduction

按 [中文 README](../README.zh-CN.md) 启动开发服务器。下列命令需要支持 WebGPU 的 Chromium 和带有 libx264、AAC 编码器的 FFmpeg。可用 `--stills` 单独生成 PNG，或输入一个或多个片段名。默认输出路径是 `build/flight`。中断后可用 `--resume` 接续同一份源码。修改场景、模型或渲染设置后，请使用新目录或从头录制。

Start the development server as described in the [English README](../README.md). Use WebGPU-capable Chromium and install FFmpeg with libx264 and AAC support. In another terminal, run any of these commands.

```sh
npx playwright install chromium
LOCALE=en-US node tools/capture-flight.mjs --stills
node tools/capture-flight.mjs --stills hangar canopy ridge
node tools/capture-flight.mjs --stills gimbal lab inverted tilt
node tools/capture-flight.mjs
node tools/capture-flight.mjs --resume
LOCALE=en-US FPS=30 WIDTH=1280 HEIGHT=720 OUTPUT=build/flight-en node tools/capture-flight.mjs
```

The default profile is 1920 × 1080, Ultra, 60 samples/s, Simplified Chinese and stereo at 48 kHz. `--stills` advances physics to the requested view without rendering every earlier frame. The gallery uses WebP exports at the capture size. All 16 images here were captured using `LOCALE=en-US` and `--stills` with two eight-sample temporal cycles leading into the capture. The monitor uses the default optical settings and native resolution. For a fresh capture after source changes, omit `--resume` or use an empty `OUTPUT` directory.

[Capture code](../tools/capture-flight.mjs) records only the game viewport. The same [Web Audio graph](../src/view/sound.ts) renders from each frame's telemetry and events into an OfflineAudioContext. The reel joins the original PCM before a single AAC encode. No microphone, desktop audio, backing music or external sound files are used. Shot timing is reproducible. Noise, GPU rasterization and codecs can vary.

[Regression tests](../tests/sorties.test.mjs) exercise each flight, including the trainer's climb, the inverted part of the roll, the two target hits and the EDF gear extension. The [browser suite](../e2e/simulator.spec.ts) separately measures the dominant blade tone against on-screen RPM, checks reaction to throttle and verifies mute, pause and resume.
