# Flying in a headset · 头显飞行

Use [the public lobby](https://www.soar-lab.org/SoarFPV/) or [Portal](https://portal.soar-lab.org/games/soarfpv) on a secure origin. The experience requires both WebGPU and an immersive WebXR runtime. PICO 4 Ultra and PICO Space Pro are the intended standalone devices. Browser and OS builds matter. The menu checks the actual APIs instead of matching a device name.

在头显浏览器打开[官网大厅](https://www.soar-lab.org/SoarFPV/)或 [Portal 游戏工坊](https://portal.soar-lab.org/games/soarfpv)。可用时大厅会显示 **VR 飞行**。也可以在飞行设置中重新检测。选择机型和地图，准备场景后，在 VR 面板中选择操纵设备和视角，面朝前方点 **进入 VR**。从飞行中的眼镜图标或暂停菜单进入，会延续当前架次。设备需要同时支持 WebGPU 和沉浸式 WebXR。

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

## Rendering and diagnostics

- [XRRig](../src/view/xr/rig.ts) transforms each physical eye separately, including cant, off-axis projection and the WebGPU reversed depth convention. The two frusta share conservative scene visibility. Seated head travel is limited to 8 cm, free travel to 35 cm. Rotation only removes head translation while preserving IPD.
- [Stereo](../src/view/xr/stereo.ts) uses one WebGPU HDR scene target, separate eye viewports, shared shadows, 4× MSAA on Balanced and Ultra, and a final per-eye WGSL pass with ACES, eye-local highlights and correctly projected instruments. The headset owns lens correction. Monitor fisheye, shutter blur and history filtering are not applied to the headset image.
- [Output](../src/view/xr/layer.ts) prefers the [WebXR/WebGPU binding](https://immersive-web.github.io/webxr-webgpu-binding/) on compatible devices. [PICO’s WebXR overview](https://developer.picoxr.com/document/web/webxr/) documents WebGPU in the web runtime but not directly inside an OS 6 XR session. For a compositor that accepts only XRWebGLLayer, the final WebGPU frame is transferred by a WebGL 2 framebuffer blit. This narrow presentation path has no scene shaders, mesh rendering or JavaScript pixel readback. Without a WebGPU device the flight cannot start.
- [Input](../src/view/xr/controllers.ts) uses the [xr-standard gamepad layout](https://www.w3.org/TR/webxr-gamepads-module-1/#xr-standard-gamepad-mapping) and the [PICO 4 Ultra controller profile](https://github.com/immersive-web/webxr-input-profiles/blob/main/packages/registry/profiles/pico/pico-4u.json). The sessions use local space and feature detection. The simulator stores preferences locally and does not send head poses to other pilots.
- If two scene submissions are already in flight, the display pass can reproject each eye's last HDR view using the newest rotation. It has no information about newly exposed surfaces or translation. The pause report after exit separates these presentations from new stereo renders. It reports the active scene rate, P95 inter-render interval across up to 3,600 recent samples, per-eye pixels and the runtime's nominal refresh where available. Frame rate does not measure motion-to-photon latency.

退出 VR 后可在暂停菜单查看单眼分辨率、设备报告的刷新率、实际重绘帧率、P95 帧间隔及旋转重投影次数。重投影不计入场景帧率。运行时会申请设备支持的 72–120 Hz 档位，实际刷新率由头显决定。

## Validation

```sh
node --import tsx --test tests/xr-*.test.ts
npx playwright test e2e/xr.spec.ts
```

The [browser tests](../e2e/xr.spec.ts) run the production bundle against a real WebGPU device with [IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) providing test-only tracking and presentation. They exercise both transport paths, arm interlocks, keyboard and dual-stick control, lost input, gaze selection and session re-entry. Artificial queue delays exercise the rotational presentation path. Image checks inspect both eyes for contrast and disparity. IWER stays out of the shipped application.

These checks do not certify frame rate or controller feel on physical PICO units. Use the per-session report on each target build for on-device results. Include the headset model, OS and browser versions, aircraft, site and quality when reporting a performance issue.
