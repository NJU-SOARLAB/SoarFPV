# Flying in a headset · 头显飞行

Use [the public lobby](https://www.soar-lab.org/SoarFPV/) or [Portal](https://portal.soar-lab.org/games/soarfpv) on a secure origin. The experience requires both WebGPU and an immersive WebXR runtime. PICO 4 Ultra and PICO Space Pro are the intended standalone devices. Browser and OS builds matter. The menu checks the actual APIs instead of matching a device name.

在头显浏览器打开[官网大厅](https://www.soar-lab.org/SoarFPV/)或 [Portal 游戏工坊](https://portal.soar-lab.org/games/soarfpv)。可用时大厅会显示 **VR 飞行**。也可以在飞行设置中重新检测。选择机型和地图，准备场景后，在 VR 面板中选择操纵设备和视角，面朝前方点 **进入 VR**。从飞行中的眼镜图标或暂停菜单进入，会延续当前架次。设备需要同时支持 WebGPU 和沉浸式 WebXR。

![Hangar Zero through both eyes with a head-tracked instrument panel](images/xr-hangar.webp)

*Two simultaneous eye views from the WebGPU renderer with the IWER test runtime. This is a browser capture. A headset applies its own lens correction.*

## First flight

1. Start with MICA 3 in Hangar Zero. Pick a ground start. Select **Fly in VR** and let the scene finish loading. You can also enter during a flight from the goggles button or pause menu.
2. Keep your radio or keyboard, or choose **VR controllers**. Select **Seated** and **Level horizon** if you prefer heading and head movement without aircraft bank and pitch. **Aircraft** follows the selected camera. The headset supplies field of view, eye separation and optical offsets.
3. Face forward and choose **Enter VR**. A fresh user gesture is required by the browser. To arm on the ground, lower throttle fully before sending the arm command.
4. Look at a menu item and press a trigger to select it. A gaze or transient-pointer selection event also works if the runtime sends one. Select **Exit VR** to return to the monitor and its pause screen. Online matches keep running during local menus.

| Action · 功能 | VR controllers · VR 双摇杆 | Radio or keyboard · 遥控器或键盘 |
| --- | --- | --- |
| Throttle or collective / yaw · 油门或总距 / 偏航 | Left stick · 左杆 | Calibrated channels or W/S and A/D |
| Pitch / roll · 俯仰 / 横滚 | Right stick · 右杆 | Calibrated channels or arrow keys |
| ARM / DISARM · 解锁 / 上锁 | A | Assigned switch or E, K to cut |
| Flight mode · 飞行模式 | B | Assigned switch or M |
| Camera · 切换视角 | X | C |
| Tilt / gear / flaps / sensor · 机型功能 | Y by aircraft | T / L / F / Z |
| Brake / fire · 刹车 / 发射 | Left / right trigger | G / Space |
| Menu · 暂停菜单 | Press left stick | P |
| Reset aircraft · 飞机复位 | Hold right stick for 1 s | R |
| Recenter head · 头部居中 | Squeeze both grips in VR controller mode | N or assigned switch |

**Incremental** throttle holds its last value with the spring stick released. **Absolute** maps the stick directly and returns to half. In assisted hover the spring center commands zero climb. In a helicopter with throttle hold the same axis drives collective. Switching off a quad removes drive immediately.

选择 **增量油门** 时推拉改变油门，松杆保持原值。**直接油门** 会随弹簧回到 50%。自稳悬停时中杆定高。直升机空中停机后仍可控总距。手柄断线会暂停本地飞行，重新连接后先让摇杆回中。使用遥控器时，沿用原有校准与两段开关。按 **N** 或在 VR 双摇杆模式下同时按握把可重新居中。

[Measured entry delays and sustained redraws](xr-entry.md) · [Original session reports](benchmark-entry.json)

## Entering and leaving a flight

Opening **Fly in VR** from the lobby prepares the stereo materials while nearby textures load. A private 64 × 32 HDR target exercises both viewport paths. The headset settings are shown over the selected site's preview. The first actual tracked pair uses the headset's native viewports. The small preparation surface never reaches the headset. The monitor lens and its full-resolution history are allocated if you return to desktop flight.

从大厅点 **VR 飞行** 时，游戏会在加载近景的同时准备双眼材质。设置页显示所选地图的预览图。进入头显后以系统提供的双眼视口和投影绘制。取消或拒绝授权都可以回到本架次继续普通飞行。单机暂停时切换到头显会保留原来的画面，联机对局在菜单打开时继续运行。

开发机没有连接 PICO 真机。浏览器仿真下，云溪航校每眼 2160 × 2160，点击进入到首对画面完成 WebGPU 绘制的三轮中位数，原生路径约 370 毫秒，显示桥约 524 毫秒。后续每秒分别重绘 20.46 和 21.50 对，未达到目标刷新率。详见[包含显示阶段的实测](xr-entry.md)。

## Rendering and diagnostics

- [XRRig](../src/view/xr/rig.ts) transforms each physical eye separately, including cant, off-axis projection and the WebGPU reversed depth convention. The two frusta share conservative scene visibility. Seated head travel is limited to 8 cm, free travel to 35 cm. Rotation only removes head translation while preserving IPD.
- [Stereo](../src/view/xr/stereo.ts) uses one WebGPU HDR scene target, separate eye viewports, shared shadows, 4× MSAA on Balanced and Ultra, and a final per-eye WGSL pass with ACES, eye-local highlights and correctly projected instruments. The headset owns lens correction. Monitor fisheye, shutter blur and history filtering are not applied to the headset image.
- [Output](../src/view/xr/layer.ts) prefers the [WebXR/WebGPU binding](https://immersive-web.github.io/webxr-webgpu-binding/) on compatible devices. [PICO’s WebXR overview](https://developer.picoxr.com/document/web/webxr/) documents WebGPU in the web runtime but not directly inside an OS 6 XR session. For a compositor that accepts only XRWebGLLayer, the final WebGPU frame is transferred by a WebGL 2 framebuffer blit. This narrow presentation path has no scene shaders, mesh rendering or JavaScript pixel readback. Where supported, the browser [transfers the completed image](https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas/transferToImageBitmap) to an ImageBitmap for the blit. The bridge closes each bitmap immediately after the upload. The original canvas transfer remains available on browsers without OffscreenCanvas WebGPU. Without a WebGPU device the flight cannot start.
- [Input](../src/view/xr/controllers.ts) uses the [xr-standard gamepad layout](https://www.w3.org/TR/webxr-gamepads-module-1/#xr-standard-gamepad-mapping) and the [PICO 4 Ultra controller profile](https://github.com/immersive-web/webxr-input-profiles/blob/main/packages/registry/profiles/pico/pico-4u.json). The sessions use local space and feature detection. The simulator stores preferences locally and does not send head poses to other pilots.
- If two scene submissions are already in flight, the display pass can reproject each eye's last HDR view using the newest rotation. It has no information about newly exposed surfaces or translation. The pause report after exit separates these presentations from new stereo renders. It reports the active scene rate, P95 inter-render interval across up to 3,600 recent samples, per-eye pixels and the runtime's nominal refresh where available. Frame rate does not measure motion-to-photon latency.

退出 VR 后可在暂停菜单查看单眼分辨率、设备报告的刷新率、实际重绘帧率、P95 帧间隔及旋转重投影次数。重投影不计入场景帧率。运行时会申请设备支持的 72–120 Hz 档位，实际刷新率由头显决定。

### Capture a session on your headset

Launch a flight, use both head rotation and translation during a lap, then **Exit VR → Export performance report**. Export before starting another session. The browser saves `soarfpv-performance.json` locally. No telemetry is uploaded. The separate `desktop` and `xr` records can be absent. XR does not require the desktop frame counter. Check the reported eye dimensions and nominal refresh rate along with the active seconds, fresh stereo pairs, reprojections and interval distribution. A runtime can omit nominal refresh. Add the headset model and software versions yourself when comparing devices.

退出头显会话，在暂停菜单选择 **导出性能报告**。无需预先打开桌面帧率显示。建议在同一张图上复飞同一段航线，分别查看单眼尺寸、双眼重绘、旋转重投影和 P95。文件只保存在浏览器本地。换头显对比时请自行标注机型与系统版本。

Open the [local report viewer](https://www.soar-lab.org/SoarFPV/reports.html) and choose a file for each column. Frame times use a shared vertical scale. The **Auto** line follows the headset rate if reported, otherwise 120 Hz. Use **Show full range** to include the height of large outliers. All intervals contribute to the statistics at either scale.

[飞行性能对照](https://www.soar-lab.org/SoarFPV/reports.html)可以各放一份来自 PICO 4 Ultra 和 Space Pro 的记录。建议使用相同机型、地图、镜头和航线。两栏纵轴共用刻度，自动参考线优先使用头显报告的刷新率。切换全幅可以查看最慢的几帧。缩放图表不会排除慢帧。

On a machine with a connected development headset and PICO CLI, list the device first and substitute its identifier in the following command.

```sh
pico-cli device list --format json
pico-cli url launch --url https://www.soar-lab.org/SoarFPV/ --device "$DEVICE_ID"
```

The test host was Linux with no PICO device attached. PICO CLI 1.0.0 reported an unsupported emulator platform and found no installable bundle. See [PICO emulator requirements](https://developer.picoxr.com/zh/document/spatial-toolkit/install-pico-emulator/). PICO 4 Ultra and PICO Space Pro both need validation with the actual browser and firmware in use.

## Validation

```sh
node --import tsx --test tests/xr-*.test.ts
npx playwright test e2e/xr.spec.ts
```

The [browser tests](../e2e/xr.spec.ts) run the production bundle against a real WebGPU device with [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) providing test-only tracking and presentation. They exercise both transport paths, outdoor entry and return to the monitor with instanced boulders, local JSON export, arm interlocks, keyboard and dual-stick control, lost input, gaze selection and session re-entry. An incomplete stereo pair or unavailable output pauses scene advancement. A continuous loss opens the pause menu at 250 ms and ends the session at five seconds. A held trigger must be released before it can confirm a new selection. Artificial queue delays exercise the rotational presentation path. Image checks inspect both eyes for contrast and disparity. IWER stays out of the shipped application.

For a [reproducible GPU stress test](webgpu.md#stereo-rendering), start the development server, then run the following in a second terminal. Width and height apply to **each eye**.

```sh
WIDTH=2160 HEIGHT=2160 FRAMES=240 WARMUP=48 IN_FLIGHT=2 OUTPUT=stereo.json npm run bench:xr -- hangar field garage sierra docks islands canyon metro
```

[The test](../tools/benchmark-xr.mjs) synthesizes two poses, a moving head and centred control inputs. It executes the flight loop at a virtual 120 Hz, acquires both eyes, renders the world, shadows and instruments, and submits to two texture layers. The throughput clock is real wall time through the final GPU fence. The tool rejects missing renders, active reprojections, a wrong IPD or viewport, blank imagery and duplicated eyes. The scanline check runs after the timing window. It excludes the headset runtime, presentation bridge and display.

These checks do not certify frame rate or controller feel on physical PICO units. Use the per-session report on each target build for on-device results. Include the headset model, OS and browser versions, aircraft, site and quality when reporting a performance issue.
