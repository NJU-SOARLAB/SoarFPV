# Wind and soaring

[Preview cumulus](https://www.soar-lab.org/SoarFPV/#soaring) · [Preview the ridge](https://www.soar-lab.org/SoarFPV/#ridge) · [Meridian Airpark](meadow.md) · [Wing dynamics](wing-aerodynamics.md) · [Performance](weather-performance.md)

![Cumulus over Meridian Airpark with the sampling point in the first thermal and the eastward tilt below cloud base](images/wind-cumulus.png)

## First flight

1. Open **Weather** from the lobby. Select **Meridian Airpark** and **Cumulus**. The orange region near the runway is a rising column of air. Drag across the map to move the probe. The W–E section follows its latitude. Drag vertically in the section to change the height of the slice. Both canvases also accept arrow keys. Hold Shift for 100 m steps. Choose **Release** to probe the actual release point or **Aircraft** during a flight. The Home key does the same when the map or section has focus.
2. Choose **Set up soaring**. The shortcut selects CIRRUS 26, Meridian Airpark, Assist, airborne free flight and airflow guidance. From still air it selects the cumulus preset. Other configured winds are kept. To fly your existing aircraft with a new forecast, use **Apply weather** instead. Closing the preview discards the draft.
3. Fly with the throttle down. A normal release starts around 160 m above the runway, heading north. The folding prop stops and the glider flies on stored energy. A physical radio keeps control of the throttle. **0** brings keyboard throttle to idle. **C** cycles cameras and **Y** toggles airflow. Both keys can be reassigned.
4. Watch the map, the variometer and the wings. With the cumulus preset, rising air crosses the initial track. Bank gently to stay near the strongest climb. A blue patch around the core marks compensating sink. Look upwind of the cloud when searching at lower altitude.
5. Select **P → Wind & soaring** to inspect the air at the aircraft, try a different forecast or turn the variometer sound off. Applying weather leaves the flight position and airframe intact. The **+1 min** and **+3 min** samples preview later weather without advancing your flight.

For ridge practice, choose **Ridge lift** before the airborne start. The probe starts on the windward face at the release height. West wind crosses the eastern ridge. The glider releases on its windward face, with an initial crab into the crosswind. Counter drift to stay on the rising side. **Lee waves** adds alternating bands downstream of terrain in stronger winds.

![Ridge release marker and east-west section, showing the windward lift band and leeward sink](images/wind-ridge.png)

## One minute with the motor disarmed

The [flight trace](../tools/soaring-trace.ts) releases a stock CIRRUS 26, disarms the motor, leaves Assist on and holds the sticks neutral for 7,200 physics steps. It checks for powered thrust and ground contact on every step. Height change uses runway datum, so flying over sloping terrain cannot produce an apparent gain. The first two flights share the same release. The ridge exercise starts higher, faster and farther east.

| Practice | Initial airspeed (m/s) | Initial height (m) | Height at 60 s (m) | Change (m) |
| --- | ---: | ---: | ---: | ---: |
| Calm | 8.09 | 160.0 | 138.8 | −21.2 |
| Cumulus | 8.09 | 160.0 | 196.5 | +36.5 |
| Ridge | 12.03 | 391.2 | 472.0 | +80.8 |

In both lift exercises the aircraft eventually drifts out of rising air. The final vertical wind and total energy readings are negative despite the net altitude gain. Try turning back into the core before the lift tone stops. The CSV records one sample per second including position, airspeed, vertical wind and the filtered instrument. The instrument starts at zero as it acquires a previous sample.

## Multiplayer

1. Go to [Multiplayer](https://www.soar-lab.org/SoarFPV/#online), select an outdoor site and choose **Room weather**. The first draft uses your solo forecast unless you have already saved a hosting forecast. **Use for new room** remembers it separately. Joining someone else’s room leaves both forecasts intact.
2. As host, edit the weather in the lobby, on the results screen or in **P → Room weather**. **Apply to room** sends the full forecast. Closing the editor discards unsent changes. A pilot joining the lobby while you edit sees the last applied weather. During the match the aircraft continues to fly with neutral controls while a menu is open.
3. As guest, inspect the current forecast and move the probe. The map follows changes from the host. The marker follows your aircraft while the map is open. Choose **Aircraft** to return the sample to your current position. **Y** and the variometer sound preference stay local.

The host sets the reference conditions. A sheltered aircraft near a hangar and a glider on the ridge experience different winds. To check matching readings on the runway, choose **Calm**, then **Force 3**, **270° W**, zero **Vertical shear** and zero **Ridges & shelter**. Both pilots should see a 4.4 m/s horizontal flow toward the west with airflow enabled.

![A guest inspects the shared forecast and keeps local control of the airflow and vario](images/room-weather.png)

## Controls and units

The 10 m wind is a horizontal reference over open ground. Bearings give the direction the air **moves toward**. A westerly wind moves toward 090° E. The north end of the runway is −Z and east is +X. Map height, cloud base and the top of the convective layer use the local runway as zero. The flight altitude tape shows height above the local surface.

| Beaufort shortcut | 10 m reference in m/s | Descriptive band |
| ---: | ---: | --- |
| 0 | 0.0 | Calm |
| 1 | 1.0 | Light air |
| 2 | 2.5 | Light breeze |
| 3 | 4.4 | Gentle breeze |
| 4 | 6.7 | Moderate breeze |
| 5 | 9.4 | Fresh breeze |
| 6 | 12.3 | Strong breeze |

A shortcut sets the background speed only. The continuous slider covers 0–16 m/s. Choose **Calm** to zero the wind, gusts and convection together. The band limits follow the [US National Weather Service Beaufort table](https://www.weather.gov/media/wrh/online_publications/TMs/TM-218.pdf#page=76). The [Met Office wind measurement guide](https://weather.metoffice.gov.uk/guides/observations/how-we-measure-wind) explains the reference height and the importance of local exposure.

Turbulence is a target three-component RMS fluctuation in m/s. The four buttons set 0, 0.3, 0.8 or 1.6 m/s. The fine control allows up to 3 m/s. The value at a point also depends on height and shelter. Wind shear changes the strength of the near-surface logarithmic profile. Ridges and shelter set the response to slopes, buildings and vegetation. A separate lee-wave control needs a background speed above 3 m/s.

**Thermal strength** sets the characteristic updraft speed. **Mixing top** caps the convective layer. **Condensation level** determines whether a developing column forms a visible cumulus cloud. Set it above the cap to practise finding lift under a blue sky. Night sites have no solar convection. Indoor sites remain in still air. Outdoor races and battles use the host’s [room weather](multiplayer.md).

## What the instruments show

- **Flow** measures vertical air motion at the centre of the aircraft. **TE** measures the rate of change of total energy height, `h + V_air²/(2g)`, smoothed over 0.72 s. A pull-up trades speed for height. An unpowered aircraft can therefore gain height briefly while its TE reading stays near zero or negative. A running motor contributes energy.
- With a stopped sailplane motor, a rising TE reading above +0.18 m/s produces short pulses. The repetition rate and pitch increase with climb. Below −1.45 m/s the instrument gives a lower sink warning. The middle band is quiet. Stall and gear warnings take priority on the XR instrument.
- The local radar projects the surrounding vertical wind at the current height. Dots retain up to 45 seconds of motion. The optional arrows follow wind parcels in world coordinates with the current camera projection and lens. Their length is scaled for legibility. Read the numeric instrument for speed.
- Orange indicates lift and blue indicates sink. The forecast uses a slice at constant height above runway datum. A shaded high ridge can intersect the slice, in which case the probe indicates that the selected point is below terrain. The map uses an interpolated grid. The selected probe evaluates the full solver, so small turbulent structures can differ from a colour pixel.

## Model and limitations

[WindField](../src/world/weather.ts) is a deterministic function of position, time, terrain, site layout and the forecast. The same function drives the flight integrator, the windsocks, the chart and the training overlay. Fixed wings sample the centre and both sides at 70% of the semispan. The left-to-right differential is transformed to body coordinates once and passed to the [wing solver](../src/sim/wing-model.ts). This allows a local gust to roll the aircraft.

The turbulent component sums 24 seeded spatial waves with velocity polarizations perpendicular to each wave vector, distributed in logarithmic bands from about 1.4 to 154 m. The field advects with the background wind, evolves slowly and uses a one-third power velocity scale across bands. The wake approximation combines deficits from [nearby windbreaks](../src/world/shelter.ts). Slope lift samples the local terrain along the flow, widening the support with height. Lee waves use a damped upstream terrain convolution. These are engineering approximations, with no real-time weather feed or site-specific atmospheric measurements.

Thermal triggers are tied to dry ground, including warm fields on the new map. Columns tilt downwind, drift, grow, weaken and decay. The radial profile has a rising core and a broader negative term with the same horizontal integral in an unbounded plane. The top of the mixing layer limits the vertical profile. The approach draws on [Michael Allen's updraft model](https://ntrs.nasa.gov/citations/20060004052) and the [FAA Glider Flying Handbook, soaring techniques](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/glider_handbook/gfh_chapter_10.pdf). The [FAA handbook](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/glider_handbook) also covers compensated variometers and the distinction between air movement and aircraft climb.

The [WebGPU layer](../src/view/clouds.ts) ray-marches eight baked density and illumination volumes at active condensation points. Volumes are sorted, culled and instanced. A moving transmittance map approximates shadows on terrain. Directional shading, condensation, cloud edges, the terrain shadow footprint and wake strength are approximate. The simulation omits full moisture transport, precipitation, icing and thunderstorms. The wind model is intended for game practice.

## Reproduce

```sh
node --import tsx --test tests/weather.test.ts tests/clouds.test.ts tests/windsock.test.ts tests/telemetry.test.ts tests/meadow.test.ts
npm run e2e -- e2e/weather.spec.ts
node --import tsx tools/soaring-trace.ts > soaring.csv
node tools/cloud-atlas.mjs
```

With the development server running, `node tools/capture-flight.mjs under clearance soar` replays the tree, tower and thermal passes using fixed stick inputs. The capture advances the flight clock deterministically. Use the [benchmark procedure](weather-performance.md) to measure display performance.

## 中文速查

[中文风场界面](images/wind-cumulus-zh.png) · [卷云动导数试验台](images/wing-damping-zh.png)

- 从「风场」选择「子午线飞行营地 → 积云热气流 → 配置滑翔练习」，保持低油门，进入自由飞行。键盘 **0** 收油，**Y** 控制气流箭头与雷达着色，**P** 暂停后能改风场。配置滑翔练习会切换机型与飞场。希望保留自己的机型时，点「应用风场」。
- 10 米风速是开阔地基准。风向表示吹向，090° 表示由西向东。风级按钮只调平均风速。「静风」预设会同时关闭阵风与热气流。地图和云底相对跑道，飞行高度表相对当地地面。
- 点击俯视图移动取样点，在东西剖面拖动改变高度。橙色上升，蓝色下沉。点「放飞点」或「本机」重置取样位置和高度，也可聚焦地图后按 Home。TE 显示总能量升降率，气流读数显示空气本身的垂直速度。收桨后声音越密，净爬升越强。山脊练习选择「山脊滑翔」，从东侧山脊的迎风面开始。
- 热气流达到凝结高度才形成可见积云。凝结高度高于混合层顶时，晴空下也可以盘升。这个风场用作游戏训练，不对应实时天气。室内保持静风。室外联机由房主统一设置，可在候场、结算和比赛菜单「房间风场」里修改。访客可看图和预报，气流显示与升降音由每人单独选择。
