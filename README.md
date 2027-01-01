# SoarFPV

**[Fly on the SOARLAB website](https://www.soar-lab.org/SoarFPV/)** · [Portal workshop](https://portal.soar-lab.org/games/soarfpv) (sign-in required) · [VR guide](docs/vr.md)

English · [简体中文](README.zh-CN.md)　|　[GPL-3.0-only](LICENSE)　|　[Flight model](docs/flight-model.md)　|　[Dynamics Lab](docs/dynamics.md)　|　[Performance](docs/webgpu.md)　|　[Asset credits](docs/assets.md)

![Concept illustration for SoarFPV](public/art/cover.webp)

Fly a three-inch quad between warehouse racks, practice a landing circuit in a high-wing trainer, or start a race with friends. SoarFPV is an open browser simulator by SOAR Lab with fourteen aircraft, nine sites, four solo activities and two online game modes. The public site supports solo flight and WebRTC rooms. The self-hosted build includes a WebSocket server.

## In flight

The opening artwork is a [concept illustration](docs/cover.md). These images come from the live WebGPU renderer with the cockpit instruments enabled. See [the flight gallery](docs/flights.md) for the three camera modes and capture instructions.

| MICA 3 · Hangar Zero | SCOUT 1200 · Onboard |
| --- | --- |
| ![Warehouse gate](docs/flights/hangar.webp) | ![Trainer nose camera](docs/flights/canopy.webp) |
| **ATLAS 7 · Sierra Highline** | **VECTOR 80 · City after dark** |
| ![Granite cliffs](docs/flights/ridge.webp) | ![EDF night flight](docs/flights/tower.webp) |

## First flight

Open the [public lobby](https://www.soar-lab.org/SoarFPV/) in a browser with WebGPU and hardware acceleration. No account or installation is needed. For a hosted multiplayer room with server-side scoring, sign in to the [Portal workshop](https://portal.soar-lab.org/games/soarfpv). Pilots need to use the same site to join one another.

1. Choose **MICA 3**, **Hangar Zero** and guided practice. Lower the throttle and press **E** or **Enter** to arm.
2. Hold **W** to climb. In assist mode releasing W eases into a hover. Tap **↑** to pitch forward. Press **C** to see the aircraft and target together.
3. Try **VOLT 5** at altitude in free flight. Press **3** for Acro or **1** for Angle. Press **P** to pause. [Bind an ARM switch](#radio-switches-and-acro) or [tune an aircraft](#dynamics-lab) before the next flight.

Chinese browser locales start in Simplified Chinese and others in English. You can select System, 简体中文 or English in flight settings. The browser remembers your choice.

### Run locally

For a ready-to-run copy, download **SoarFPV-Offline.zip** from the [preview release](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.5). Extract it, open the SoarFPV folder and run `node play.mjs`. Open [the local lobby](http://127.0.0.1:8787/soarfpv/). The archive includes source, client assets and the local server. The same release has a two-screen weather demonstration. [Preview 4](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.4) includes the editable Blender hangar and soaring traces. [Preview 2](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.2) includes the standalone comparison viewer. The [first preview](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.1) also archives a 42-second bilingual flight tour, audio examples and benchmark data.

Both the archive and the development checkout require Node.js 22.14 or newer. Node.js 24 is recommended. No asset-service keys are required. To work on the source directly, run the following commands.

```sh
git clone https://github.com/NJU-SOARLAB/SoarFPV.git
cd SoarFPV
npm ci
npm run dev
```

Open the [local lobby](http://127.0.0.1:8787/soarfpv/). Use HTTPS for remote access. The renderer requires WebGPU.

## Aircraft

[Compare all five quad motors](https://www.soar-lab.org/SoarFPV/compare.html#motors) · [Assembly and clearance checks](docs/motors.md)

| Airframe | Configuration | Practice |
| --- | --- | --- |
| MICA 3 | Guarded 3″ quad, 4S, 148 mm diagonal | Indoor hover and precision gates |
| VOLT 5 | Freestyle 5″ X frame, 6S, 236 mm diagonal | Rolls, dives and racing |
| ATLAS 7 | Stretched 7″, 6S, 148 Wh | Mountain cruising and energy management |
| AURA 3S | 724 g camera quad, stabilized dual focal lengths | Tracking, slow passes and top-down composition |
| OmniNxt | 3.5″ guarded pushers, four fisheyes, 6S | Indoor research platform and sensor views |
| CIRRUS 26 | 2,600 mm electric sailplane, folding prop, T-tail, 3S | Thermal centring and ridge soaring |
| SCOUT 1200 | 1,200 mm high wing, 3S | Takeoff, coordinated turns and landing |
| VECTOR 80 | 80 mm electric ducted fan, 6S | High-speed turns and stall recovery |
| STRIX T85 | 85 N turbine, 1,650 mm span | ECU start, throttle lag and fast circuits |
| PRISM F3A | 1,940 mm electric aerobatic plane, 10S | Axial rolls and inverted flight |
| ZMO VTOL | 1,200 mm span, two tilt motors and a lift rotor, 4S | Hover, transition, cruise and deceleration |
| ZEN 550 | F3C helicopter, 550 mm blades, 6S | Hover, side slips and governed head speed |
| ZEN 700 | F3C helicopter, 700 mm blades, 12S | Precision control and negative collective |
| RIFT 580 | 580 mm blades, 12S, 3D helicopter | Fast rolls and inverted hover |

| AURA 3S | OmniNxt |
| --- | --- |
| ![Camera quad](public/previews/aura3s.webp) | ![OmniNxt](public/previews/omninxt.webp) |
| **RIFT 580** | **ZMO VTOL** |
| ![3D helicopter](public/previews/rift580.webp) | ![Tiltrotor](public/previews/zmo.webp) |

The [six-degree-of-freedom model](docs/flight-model.md) integrates at 120 Hz. Main features include individual ESCs, rotor drag, differential thrust, control surface lag, wing polars with stall blending, governor response, ground contact, wind and air density. Selected airframes draw on open hardware, published dimensions or reference flight data. Coefficients and controllers are game approximations. Do not use simulator data for real-world navigation, flight setup or safety decisions.

## Soaring and wind

| [CIRRUS 26](docs/wing-aerodynamics.md) | [Meridian Airpark](docs/meadow.md) |
| --- | --- |
| ![Polyhedral wing and T-tail](public/previews/cirrus.webp) | ![Runway, clear western circuit and eastern apron](public/previews/meadow.webp) |

Open the [cumulus preview](https://www.soar-lab.org/SoarFPV/#soaring) or [ridge preview](https://www.soar-lab.org/SoarFPV/#ridge), choose **Set up soaring**, then fly with throttle at idle. The sailplane starts airborne with its prop folded. Use **Y** for a local lift map and airflow arrows. Orange marks lift, blue marks sink. TE is total energy change in metres per second. The separate Flow reading measures vertical air motion.

**Weather** offers Beaufort 0–6 shortcuts, independent turbulence, vertical shear, thermal strength, mixing height, cloud base and terrain effects. Pick a point and altitude to inspect the horizontal map and the west–east section. **P → Wind & soaring** changes conditions during a solo flight. [Weather guide](docs/weather.md) · [Frame-time measurements](docs/weather-performance.md) · [Collision geometry](docs/collisions.md)

[Ridge forecast](docs/images/wind-ridge.png) · [One-minute power-off flight traces](docs/weather.md#one-minute-with-the-motor-disarmed)

In **Dynamics Lab → Aerodynamics**, inspect [stability derivatives and trim](docs/wing-bench.md). Compare a damping adjustment with the stock airframe, or find the speeds for minimum sink and best glide.

## Sites

| Hangar Zero | Neon Circuit |
| --- | --- |
| ![Warehouse](public/previews/hangar.webp) | ![Garage](public/previews/garage.webp) |
| **Green Valley** | **Tidal Reach** |
| ![Runway](public/previews/field.webp) | ![Turbines and bridge](public/previews/islands.webp) |
| **Sierra Highline** | **Red Mesa** |
| ![Granite valley](public/previews/sierra.webp) | ![Utah](public/previews/canyon.webp) |
| **Port Meridian** | **Night Grid** |
| ![Harbour](public/previews/docks.webp) | ![City at night](public/previews/metro.webp) |

All nine site previews use in-engine renders. Both indoor sites accept MICA 3, OmniNxt and VOLT 5. The Yosemite and Utah sites use USGS 3DEP heights and USDA NAIP imagery from 2024. Runways and obstacle layouts are fictional. See [the terrain comparison](docs/terrain-comparison.md), [sources and licences](docs/assets.md), and the [Meshy and Blender comparison](docs/mesh-comparison.md).

## Pilot controls

| Input | Action |
| --- | --- |
| Enter / B / E / K | Instant start / optional cold start / arm or disarm / motor cut |
| 1 / 2 / 3 | Angle / Horizon (quads) / Acro or manual |
| W, S / 0, 5 | Increase or decrease throttle or collective / zero or centre |
| A, D / ←, → | Yaw left or right / roll left or right |
| ↑, ↓ / left Shift | Pitch forward or pull up / temporary full rates |
| M / F / hold G | Assist or manual / flaps / wheel brakes |
| Y | Toggle airflow arrows and lift on the map |
| T | ZMO hover or wing flight |
| Z | AURA 1× / 3× or cycle OmniNxt views |
| [ / ] | Tilt AURA gimbal down / up by 5° |
| L | Retract or extend landing gear on the EDF and turbine |
| C / drag | FPV, chase or ground observer / orbit in chase |
| Space / R | Fire / reset |
| P or Esc / H | Menu / pilot guide |
| U / V / X | HUD / mute / fullscreen |

Pair Bluetooth devices with the operating system or connect a USB controller. A radio must expose at least four game axes to the browser. Focus the page, press a controller button and open the calibration panel. The initial layout is Mode 2. Throttle and yaw are on the left, pitch and roll on the right. Touch screens have two virtual sticks.

1. Pick the device. Disable spring return for a non-centring radio and lower its throttle. Centre all other axes.
2. Choose **Detect axes**. Raise throttle, yaw right, pull pitch back and roll right in turn. Hold each movement briefly and return to the starting position when prompted. For manual mapping, choose the axes and polarity and click **Capture center**.
3. Sweep both sticks to their limits, finish calibration and check the live values. Assign buttons, then save the profile. Cancelling detection leaves the original mapping intact.
4. Arm at idle. For a full cold start press **B**, wait for self-test and arm with **E**. Keep the throttle low throughout that sequence. Disconnecting pauses solo flight and neutralizes online inputs. Another identical radio on a different port cannot take over mid-flight. Select your device again if its index changes on reconnection.

Check the **Throttle / collective** bar after the sweep. It should be empty at idle (0%), half full at mid-stick (50%) and full at the top (100%). Yaw, pitch and roll show 0% at the centre. Opening **Buttons & AUX** after a full sweep keeps the detected axes. Save the profile to keep them on the next visit.

Radio calibration starts with zero deadband and zero expo. With a non-centering throttle the input stage uses only endpoints, centers and axis reversal. Spring gamepads can opt into trim. Per-aircraft curves are separate.

Training shows range, horizontal error and signed vertical error. A plumb line marks the point directly below the blue sphere. Chase view pulls back to frame both the aircraft and the target. A dashed line connects the aircraft to the centre and turns green when the hold timer is running. The cyan winged flight path marker projects ground velocity (GS) or wind-relative velocity (AS). A chevron marks travel outside the frame. AFT indicates motion behind the camera.

### Aircraft controls

- **AURA 3S** brakes when you release the sticks in Assist. Press **Z** to use the onboard camera and **[** or **]** to tilt from −90° to +45°. On **OmniNxt**, **Z** cycles through virtual front, front right, rear right, rear left and front left. Press **C** for chase.
- **RIFT 580 / ZEN** each remember five collective pitch points. Open **Flight settings → Pitch curve**, then drag or type angles. Assist commands a climb rate. Press **3** for manual collective. The 580 starts with a symmetric curve and zero pitch at center. Use negative pitch when inverted. **1** returns to Assist.
- **ZMO** has a four-step lesson at Green Valley. Press **Enter** to arm, climb to 12 m with **W** and release to hold. When prompted press **T**. The two forward nacelles tilt from 0° to 90°. Press **T** again with room to slow down, then **S** to descend. A two-position AUX switch can bind to **VTOL / fixed wing**. Forward transition is locked on the pad and below 2.1 m. Air starts use cruise.

### Headset flight

Open the game in a WebGPU and immersive WebXR browser. Choose **Fly in VR** in the lobby, or enter from a running flight. Keep your radio and calibration or enable the VR controllers. Pull the left stick down and press **A** to arm. **B** switches flight mode, **X** changes the camera, and pressing the left stick opens the headset menu. Recenter with both grips or **N**. The [VR guide](docs/vr.md) covers PICO 4 Ultra and Space Pro, the display bridge, input modes and on-device frame statistics. [Browser tests](docs/xr-entry.md) include the first-frame delay. Performance on both physical headsets still needs verification.

### Dynamics Lab

![RIFT 580 collective, thrust and head speed on the live bench](docs/images/collective.png)

Open **Dynamics Lab** in the navigation bar or from the selected aircraft in the hangar. The [interactive bench](docs/dynamics.md) runs all 14 aircraft through the flight solver. Compare stock and edited curves, step the throttle, drag a collective knot, or measure the response to a control pulse. **Save & fly** opens free flight. **P → Dynamics Lab** brings the aircraft back to the bench. Closing the bench resumes the pause menu. A new test flight applies any saved physical changes.

- **Helicopters** enter throttle hold on **K**, **E** or a switch to DISARM. The main rotor freewheels. In Assist, release **W** for mid-stick, then hold **W** at the flare cue to raise collective. Arm in flight to re-engage the governor. Manual mode uses the full pitch curve. The FPV lens sits ahead of the canopy.
- **ZMO Rate** uses a density-corrected hover thrust at mid-stick. The transition controller hands lift and control to the wing as airspeed builds. After the nacelles return upright the aircraft still has forward momentum. Leave braking room.
- **STRIX T85** models turbine spool, inlet losses, variable fuel mass and airflow separation. Watch RPM, exhaust temperature and fuel flow. Switch the power bench to **Step response** to see how quickly thrust follows a throttle change.

Physical changes apply to solo flights on this device. Custom aircraft have a separate ghost and best-time category. Multiplayer loads the common stock airframe. Bench curves and simulated flight data are intended for the game only.

### Radio switches and Acro

Open **Controls** and select the radio. Calibrate the primary axes first. In **Buttons & AUX → Two-position ARM switch** set the physical switch to motor off and click **Record DISARM**. Flip it and click **Record ARM**. Verify the two indicators, swap the positions if needed, return to DISARM and save. This works with a single AUX axis, one held button or a pair of USB contacts. A conventional push button can use **Toggle on press**. Only channels exposed to the OS are visible.

With a latched switch, lower the throttle and go from DISARM to ARM. A high switch on connection, reload or reset never starts a grounded aircraft. Releasing the switch while paused cuts drive on resume. The keyboard cut remains available. Online rooms arm automatically. Use **Learn** for Assist and the other actions. Reassigning an occupied keyboard key swaps the two bindings.

Press **M** to toggle assist, **2** for Horizon or **3** for Acro. In Acro the sticks command body rates. Release to hold attitude, manage throttle manually and press **1** to recover to Angle. Try a VOLT 5 roll at altitude with left Shift and an arrow key. The on-screen buttons show your active bindings.

**Sticks & rates** saves settings per airframe. Set travel and stick expo before adjusting Actual Rates center sensitivity, max rate and expo on each axis. The graph shows the combined target, distinct from the physical response of the motors. Non-centring transmitters start with zero input deadband and zero calibration expo. Keep stick expo at zero if your radio already shapes the signal. Throttle mid and expo apply to manual throttle. Conventional wings use direct surface inputs. The ZMO has a separate body-rate controller. See [EdgeTX inputs](https://manual.edgetx.org/bw-radios/model-select/inputs-mixes-and-outputs/inputs), [Betaflight AUX](https://betaflight.com/docs/wiki/app/auxiliary-tab) and [Actual Rates](https://betaflight.com/docs/wiki/guides/current/Rate-Calculator).

### Camera and soundtrack

Open **P → Flight settings** to adjust the camera and mix in flight. Select a graphics quality level in the lobby.

- **Digital HD** starts at 106° horizontal field of view and 60% fisheye with subtle edge fringing. **Analog** adds line jitter, scan lines, noise and chroma delay. For a rectilinear view choose **Clean** and set Fisheye to zero. Chase and ground cameras stay rectilinear.
- Fly toward the sunset between the dock cranes to see the sun flare disappear behind steelwork. Watch the light through the hangar windows or the garage strips reflected on the concrete. Adjust exposure, bloom and flare separately. On Balanced or Ultra try a 65° shutter for freestyle, 180° (1/120 s) for longer streaks, or 0° for a crisp roll. The OSD stays sharp.
- **Temporal anti-aliasing** works with 4× MSAA on Balanced and Ultra. Performance uses FXAA. Under **P → Flight settings → Upscaling**, switch between native and AMD FSR 1 in the same flight. Percentages refer to internal width and height. Start at native, then try 77% or 67% on a GPU-limited display. **Show frame rate** includes scene dimensions, P95 and GPU timing when available on a wide layout.
- Four [original loops](docs/assets.md#music) cover the menu, training and free flight, racing, and combat. Your browser may [wait for a click or keypress](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay). Toggle music in the lobby or change its volume under Sound. Select a track under **Sound → Music track** or leave it on **By activity**. The music level drops in flight. Use **Motors & wind** to reduce engine noise independently of gate cues and stall warnings. **V** mutes everything.

## Activities

- **Free flight** supports instant arming, a full cold start or an airborne start, wind, rates, camera angle and field of view.
- **Training** uses different tasks for rotorcraft and fixed wings. Practice hovering, translation and landing, or fly a circuit back to the runway.
- **Time trials** track directional gate crossings. Lime marks the current gate and cyan the next. Personal times, stars and best-run ghosts stay in local storage. **Target runs** require ten hits before timeout.
- **Online** rooms host 2–8 pilots. Choose a site, airframe and ruleset, then share the six-character room code. The host can start when every player has loaded. Race for three laps or score ten aerial eliminations. One host computes flight dynamics, line of sight, hits, respawns and scores for all pilots. Opening the menu keeps the match running.

### Room weather

In [Multiplayer](https://www.soar-lab.org/SoarFPV/#online), choose an outdoor site and open **Room weather** above **Create room**. Pick a preset or tune the wind, turbulence, terrain effects and convection. Select **Use for new room**. The host can also adjust the forecast in the lobby, on the results screen or under **P → Room weather** during a race or battle. The match keeps running while the menu is open.

Only the host can **Apply to room**. Other pilots can inspect the map, altitude section and forecasts. **Y** toggles your own airflow display. In a shared field, different positions and heights can produce different wind readings. Indoor sites stay sheltered. [How synchronization works](docs/multiplayer.md) · [Weather controls](docs/weather.md)

## Models and artwork

[Slide between matched views](https://www.soar-lab.org/SoarFPV/compare.html) of the original eight sites or choose **Meshy & studio** for the aircraft and forklifts. Zoom to 2× or 4× to compare small details.

Compare [the eight sites from matched viewpoints](docs/scenery.md). See the [20 Meshy samples](docs/meshy-gallery.md) and [five studio comparisons](docs/mesh-comparison.md) for asset selection and geometry checks. You can [export all 14 airframes to Blender](docs/assets.md#blender) with separate surface, wheel and rotor pivots.

[Rebuild the scenery](docs/art-pipeline.md) from the optional [source archive](https://github.com/NJU-SOARLAB/SoarFPV/releases/download/scenery-sources-v1/SoarFPV-Scenery-Sources-v1.zip). It includes the 15 original scenery masters and the pre-compression inputs. The in-game loader uses instanced glTF meshes, screen-space LODs and streamed KTX2 mip levels. [The asset report](docs/art-survey.json) lists budgets and silhouette checks.

## Public website

[Fly in your browser](https://www.soar-lab.org/SoarFPV/). For multiplayer, share a six-character code with trusted friends on the same site. The host's browser runs the match. Keep that tab in the foreground. Closing it ends the game. Creating or joining a room contacts PeerJS Cloud and its ICE services (STUN/TURN). Direct connections may reveal IP addresses to other pilots. Restrictive networks can prevent a connection.

## Production

**Static website**. Run `npm ci` and `npm run build:pages` and publish `dist/pages/` over HTTPS. The [Pages workflow](.github/workflows/pages.yml) deploys from main. Its WebRTC rooms are independent of rooms on a self-hosted server.

**Self-hosted server**. Use the commands below for same-origin WebSocket multiplayer, including transfer of host privileges when a pilot leaves.

```sh
npm run build
npm start
```

For an offline copy, build in a Git checkout and run `python3 tools/portable.py` with Python 3.10+. Extract `build/SoarFPV-Offline.zip` and run `node play.mjs` from the extracted directory. The loopback launcher uses the bundled dependencies. Run `node restore-public.mjs` to copy the shipped art into `source/public` and recover the editable tree without overwriting existing files.

The container runs as a non-root user. This example publishes the service only to the local host.

```sh
docker build -t soarfpv:local .
docker run --rm --read-only --cap-drop ALL -p 127.0.0.1:8787:8787 soarfpv:local
```

The Node server defaults to `127.0.0.1:8787`. Set `HOST` and `PORT` to override it. For remote play, serve `/soarfpv/` over HTTPS and proxy same-origin WebSocket upgrades on `/soarfpv/ws`. Preserve the original Host, Origin and path, and set X-Forwarded-Proto to the outer protocol. The health endpoint is `/soarfpv/healthz`. Rooms live in one server process and close on restart. Operators can add session checks at their reverse proxy. See [the protocol and proxy example](docs/multiplayer.md).

## Verification

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run e2e
npm run e2e:pages
```

For a check on your own hardware, enable **Show frame rate** in flight settings. The wide-screen graph shows the last 120 frame intervals. Fly a lap, then select **P → Export performance report**. After VR, exit to the pause menu and use the same button. The local JSON keeps up to 3,600 intervals, separates headset reprojections from stereo renders and contains no pilot identity or head poses. See [1440p, 4K and stereo results](docs/webgpu.md) for measurement limits. The most recent [canvas comparison](docs/presentation.md) also checks output pixels at native and FSR resolutions.

Drag one or two exports into the [flight report viewer](https://www.soar-lab.org/SoarFPV/reports.html). It works locally, plots slow frames and separates fresh stereo pairs from reprojections. To use both viewers offline, open the HTML files in [tools/review](tools/review) in a complete checkout or run `npm run build:review` to write two self-contained pages under `build/review`.

The browser suite builds and starts its own temporary production server. With a development server running separately, you can also check the sound graph, [measure frame times](docs/performance.md) or regenerate scene previews.

```sh
npm run audio-check
npm run bench -- field hangar sierra docks
npm run bench:sites
npm run bench:xr -- hangar field
node tools/previews.mjs --maps
node tools/capture-flight.mjs --stills hangar canopy
```

Include the aircraft, site, input method and steps to reproduce in bug reports. Accompany changes to flight behaviour, courses or rendering with relevant tests. When contributing assets, update the credits and source tooling.

## Licence

[GNU General Public License version 3](LICENSE), GPL-3.0-only. Third-party code and fonts retain their [licence notices](public/NOTICE.txt). Public-domain data and CC0 scans are listed in [the asset manifest](docs/assets.md).
