# Dynamics Lab · 动力学试验台

![Collective sweep](images/collective.png)

试验台直接使用 [SoarFPV 机队](../src/sim/fleet.ts)的 14 架模拟机型。点机名或预览图换机，拖动曲线或图下滑块读取同一采样点的仪表、数据和原厂值。键盘可聚焦滑块后使用方向键、Home 和 End。播放键沿横轴扫描，准星按钮跳到当前曲线的特征点。

**保存调校** 按机型保存在本机。机体参数在下一次单机起飞时应用，联机使用原厂机体。摇杆、角速度和总距曲线沿用控制器设置。青色试验条件仅影响当前测试。单项可点回转箭头还原，底栏可放弃尚未保存的修改。整机恢复原厂会同时重置该机型的物理参数和操纵曲线，确认后仍可在保存前撤销。

All 14 models use the simulator's own parameters and preview images. Select the aircraft name to switch models. Drag the cursor, focus the slider and use the arrow keys, or play a sweep. The two colored traces initially show the first two readings. On the wing derivative and glide pages, select another reading to change the cyan trace. Traces in the same unit share a scale. A dashed trace appears where the stock result differs under identical test conditions. The crosshair button jumps to a measured sample.

**Save tune** writes the selected aircraft's settings on this device. Airframe changes take effect on the next solo launch. Multiplayer keeps stock airframes. Stick curves, rates and collective share the controller profile. Cyan test inputs are temporary. The arrow beside an edited field restores its initial factory value. The footer undo action returns to the last save. A full reset includes the radio profile and stays in the draft until saved.

## 读图与试验方法 · Reading the bench

| 试验         | 操作与读数                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 动力         | 改标称推力看推力与推重比，改标称功率看能耗。切到阶跃响应再调动力时间常数。ZMO 可分别测试垂起和巡航。                                  |
| 固定翼气动   | 设空速和襟翼，扫迎角。荧光绿为升力，青色为阻力，橙色深浅取自分离程度。点最大升阻比可定位对应的迎角。                                  |
| 固定翼动导数 | 点导数名称选择纵向、横航向或舵效。可调 6 项机体参数并保存试飞。点读数标题切换青色曲线，在局部导数、耦合载荷和初始加速度变化之间对照。 |
| 配平与滑翔   | 按空速扫下沉率和滑翔比。点击最小下沉或最佳滑翔可放大低速区并跳到对应配平点。准星切换全速域。橙色区间没有可用的配平解。                |
| 旋翼机气动   | 调整前向、侧向或垂向等效阻力面积，试验方向随之切换。克服阻力的功率是沿该方向的阻力与空速之积。                                        |
| 直升机总距   | 拖动五个节点，或在右侧输入角度。可试负总距和非单调曲线。手动模式使用这条曲线，自稳模式由飞控控制总距。                                |
| 操控         | 分轴调舵量、摇杆 Expo 和适用机型的 Actual Rates。静态横轴是杆位，读数是打杆 0.25 秒后的实际响应。切到脉冲试验可观察回中后的变化。     |

The [bench solver](../src/sim/bench-solver.ts) uses the [flight model](flight-model.md) under explicit boundary conditions.

- **Power and collective** run the production `Dynamics.update` and `tuneSticks` on a restrained stand. Body rates are zeroed before each update. Airflow, clearance, density and state of charge stay fixed. Each steady point starts independently. For first-order actuators the solver applies five long constant-command intervals followed by a 120 Hz sample. A helicopter starts at its governed setpoint and iterates shaft work at 120 Hz until speed and power converge or the settling limit is reached. The turbine starts at the commanded steady RPM. Its fuel setting affects mass, and the fourth reading is flow in mL/min. The tachometer includes exhaust temperature. The [regression suite](../tests/dynamics.test.ts) compares all 14 against separate 120 Hz runs. RPM is the model's normalized shaft speed scaled by maximum RPM. Current comes from [pack telemetry](../src/sim/telemetry.ts) including avionics. Rated power and thrust are independent model coefficients. Mass changes scale all principal inertias with fixed geometry.
- **Step response** starts from running idle, or mid collective on a governed helicopter. After the step, every point is one 120 Hz update. The t₉₀ shortcut selects the first sample reaching 90% of the change to the new settled thrust, including downward steps. Stock lag sets the common time window. The thrust-to-weight shortcut uses the nearest sample at the first rising crossing of one, defaulting to peak thrust-to-weight if there is no crossing. It does not establish trimmed flight.
- **Wing aerodynamics** sample the shared `wingPolar` from −30° to +30° in 0.25° increments. The two forces are ½ρV²S times the respective coefficients, excluding thrust and landing gear. The L/D shortcut selects the largest sampled lift-to-drag ratio.
- **Derivatives and glide** use the [same wing model](../src/sim/wing-model.ts) as flight. Open the [wing bench guide](wing-bench.md) for the 27 derivatives, signs, normalization, tuning limits and still-air trim conditions.
- **Rotor aerodynamics** use the restrained forces in body axes. The upward sweep removes rotor thrust from the vertical force. Drag power is mechanical work per second against resistance. The cruise shortcut uses nominal speed.
- **Controls** use fresh `Flight.launch` states 120 m above flat terrain in still air. Wings start at cruise speed, including ZMO in forward flight. Quads and helicopters start from hover. In a stick sweep, the measurement follows 30 manual flight steps at each deflection. A pulse holds the selected input for 0.5 s then releases for 1 s. The rate shortcut selects the largest absolute body rate. The other trace shows the commanded body rate for rotors and the surface input for wings.
- **Collective** uses the shared five control points at 0%, 25%, 50%, 75% and 100% stick with linear interpolation within ±14°. The stand reads actual collective after actuator settling. The wing and blade outlines are angle indicators. They do not represent measured airfoil sections.

所有读数用于模拟器内比较。飞行模型和电池模型包含近似，请勿用于真机调校、选型或安全判断。These are simulation results only. They are unsuitable for real aircraft configuration or safety decisions.

## 集成与验证 · Integration and verification

[The page](../src/ui/dynamics/index.ts) returns a teardown function. The fly callback receives the original fleet object. Solo launches use `configuredFrame(original)`. The hangar reads the same profile to show updated specifications. Online room creation and joining use stock frames. [Airframe storage](../src/sim/airframe-tuning.ts) accepts bounded, model-specific scalar overrides at `soar.fpv.airframe.v1.<id>`. Unknown keys or invalid values invalidate the record. Empty or invalid records preserve factory identity. The page never creates a second radio record. It reads `tuneFor`, saves via `storeTune`, then updates the shared cache. No bench input or modified frame is serialized into a multiplayer message.

Run `node_modules/.bin/tsx --test tests/dynamics.test.ts tests/wing-bench.test.ts` for numerical and persistence checks and `npm run typecheck` for integration types. To check the UI, compare stock and edited curves, switch models with unsaved edits, drag a collective point on touch and desktop, reopen controller settings, then reset and save. Repeat in both languages. The [fixed-wing browser tests](../e2e/wing-bench.spec.ts) cover chart switching, airframe persistence, a solo test flight, trim transfer, and narrow layouts.

## 交互参考 · Design references

- [RealFlight 9.5 Aircraft Editor](https://www.horizonhobby.com/on/demandware.static/-/Sites-horizon-master/default/Manuals/RealFlight-9.5-Manual.pdf#page=146) separates aircraft physics, electronics and radio settings. The bench keeps the selected aircraft and its test results visible beside the active controls.
- [Betaflight PID Tuning and Rate Profiles](https://betaflight.com/docs/wiki/app/pid-tuning-tab) pairs rate and throttle settings with live response previews. Here the cursor connects the adjustment to both commanded and simulated response.
- [Rotorflight Rates](https://doc.rotorflight.org/stable/configurator/tabs/rates/) distinguishes collective pitch in degrees from rotational demands in degrees per second. The helicopter page plots pitch and signed thrust together while keeping cyclic rates separate.
- [EdgeTX Inputs, Mixes & Outputs](https://manual.edgetx.org/color-radios/model-settings/inputs-mixes-and-outputs) describes the order of stick processing. The lab uses the simulator's existing [radio functions](../src/sim/rates.ts) so travel and stick expo precede the flight controller.

这些资料用于研究交互方式。页面布局、仪表与图表为独立实现，机型图来自项目现有预览，外部模拟器的素材和参数未引入。
