# Starting a stereo flight

[VR guide](vr.md) · [Raw measurements](benchmark-entry.json) · [Reproduction tool](../tools/benchmark-xr-entry.mjs) · [Compare two exported reports](https://www.soar-lab.org/SoarFPV/reports.html)

The first draw in a headset uses two camera viewports. Compiling the desktop lens first used to delay these materials until after the pilot entered VR. A direct VR start now prepares the two-camera variants while the game streams textures. It defers the monitor's anti-aliasing history and post-processing until a desktop view is requested. The game renders both eyes at the runtime's requested size. All scene rendering uses WebGPU.

The headset presentation path also changed. Browsers offering WebXR with WebGPU can still take the resolved images directly. On an XRWebGLLayer compositor the bridge transfers a completed image from an OffscreenCanvas, blits it and closes the handle. The original WebGPU canvas transfer is available if the browser lacks that API. No game data is sent by the report viewer.

## Measurements

Each cell compares [the scenery release](https://github.com/NJU-SOARLAB/SoarFPV/tree/2705aca7e410e4e70d9b9fdaa1f88e624f378b7c) with [the adjusted startup and frame transfer](https://github.com/NJU-SOARLAB/SoarFPV/tree/5ed8f10663aebdf9aaf2084ad3e389ded1776f52). Times are milliseconds. **Neither column used a physical PICO.** Both include browser emulation on Linux, a shared RTX5880-Ada-24Q, driver 570.172.18 and Chromium 156.0.8078.4 using hardware Vulkan. A virtual refresh setting does not determine display performance.

| Site | Per eye | Output | Settings ready | Enter to first fence | Longest early interval | Fresh pairs/s | P95 interval |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Field | 2160 × 2160 | Native | 5777.1 → 4930.4 | 1688.0 → 370.4 | 1096.5 → 323.1 | 20.42 → 20.46 | 92.8 → 83.5 |
| Field | 2160 × 2160 | Bridge | 5652.2 → 4850.9 | 1654.7 → 523.9 | 1516.2 → 407.7 | 11.32 → 21.50 | 130.8 → 69.0 |
| Field | 640 × 800 | Native | 5253.8 → 4839.9 | 1054.0 → 125.8 | 852.8 → 80.8 | 59.50 → 54.96 | 16.9 → 33.3 |
| Field | 640 × 800 | Bridge | 5303.0 → 4828.7 | 1105.2 → 171.4 | 1022.4 → 92.0 | 20.62 → 38.62 | 77.5 → 40.5 |
| Hangar | 640 × 800 | Native | 2968.4 → 2481.5 | 1066.8 → 140.2 | 847.4 → 108.6 | 56.25 → 56.69 | 17.0 → 23.8 |
| Hangar | 640 × 800 | Bridge | 3132.7 → 2679.9 | 1135.7 → 181.0 | 1053.4 → 111.2 | 20.28 → 41.02 | 71.4 → 39.3 |

- **Settings ready** runs from the lobby's VR action to the enabled entry button. **Enter to first fence** runs from the pilot's next click to completion of the first submitted WebGPU pair. The latter includes session acquisition and queue completion. It stops short of physical scanout and does not measure motion-to-photon latency.
- **Longest early interval** includes the largest gap among the first 20 successive redraw intervals. **Fresh pairs/s** and **P95 interval** use the next 120 intervals. The rate uses total elapsed time. Rotation reprojections consume time but never increment the fresh-pair count. Each metric is the median of three complete runs, with the order of the two builds reversed on alternate rounds.
- **Native** uses an emulated XRGPUBinding. **Bridge** uses emulated XRWebGLLayer presentation through a real WebGL 2 framebuffer blit. The web graphics and CPU cost of desktop emulation is included. The [offscreen scene test](webgpu.md#stereo-rendering) measures a different workload.
- The two outputs differ in compositor work. Both use a stationary neutral headset and a parked aircraft, with native Ultra, 4× scene MSAA and sound muted. The hangar uses MICA 3 and the field uses VOLT 5. The smaller viewport is a diagnostic control. No active headset session is dynamically resized by the simulator. Each run opens a fresh browser and reads a report through the pause menu. Both builds served the same local uncompressed asset set, without network rooms.

At 2160 × 2160 per eye, the bridge had a shorter first wait and higher sustained redraw rate on this host. The native path improved startup with little change in sustained rate. The 640 × 800 native field control decreased from 59.50 to 54.96 pairs/s and both small native cases had longer P95 intervals. Faster entry did not guarantee smoother tracking. The host did not maintain 120 fresh pairs/s. Measure each real headset with its OS, browser and controller before drawing conclusions about comfort.

本表用浏览器的 IWER 运行时进行三轮交替测试。左右眼分别绘制，头显合成器由桌面浏览器模拟。数据包含初始化停顿和重投影造成的重绘间隔。这里没有连接 PICO 真机。低于目标帧率的情况保留在原始记录里。两台设备的本地记录可在[性能对照页](https://www.soar-lab.org/SoarFPV/reports.html)逐帧查看。

## Reproduce

Build each revision and start it locally. Set `URL` to the version under test and optionally `BASELINE_URL` to the first build. Both versions must support exporting performance reports. The reference run used a copy of each portable build. Run the commands from a checkout containing the measurement tool and its Playwright dependencies. Width describes the **whole side-by-side display**. The browser launch options in this example select Vulkan on the Linux test host.

```sh
export URL=http://127.0.0.1:18873/soarfpv/
export BASELINE_URL=http://127.0.0.1:18872/soarfpv/
export SOAR_GPU=vulkan ROUNDS=3 FRAMES=120
WIDTH=4320 HEIGHT=2160 OUTPUT=large.json node tools/benchmark-xr-entry.mjs field
WIDTH=1280 HEIGHT=800 OUTPUT=control.json node tools/benchmark-xr-entry.mjs hangar field
```

The `report` object within each run is valid input to the standalone viewer. Keep the host name and measurement conditions alongside any run that you export.
