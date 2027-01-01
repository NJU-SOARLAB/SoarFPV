# 飞行模型 · Flight model

SoarFPV 使用公制和六自由度刚体模型。项目的目标是让不同机型有不同的启动、能量管理和操纵特性。部分尺寸和系数参考公开资料或飞行记录，控制器和整机动态为游戏近似。请勿把游戏数据用于真机配平、选型或安全判断。

Some aircraft use public reference dimensions or coefficients estimated from flight data. Inertia, thrust curves and controller gains include tuned estimates. These models have no independent flight validation. The simulator is for recreation and practice. It is unsuitable for real aircraft design, setup or safety decisions.

## 状态与积分 · State and integration

- [Flight](../src/sim/flight.ts) advances at **120 Hz**. The world frame is right handed. At zero attitude, +X is right, +Y is up and forward is −Z. Rates are body-frame radians per second. The orientation quaternion maps body to world. Each step updates velocities before position and normalizes the incremental quaternion.
- [Dynamics](../src/sim/aero.ts) subtracts the local wind, transforms velocity into body axes and applies gravity after rotating aerodynamic and propulsive forces back to world axes. Principal-axis Euler equations include inertia cross coupling. Sea-level density is 1.225 kg/m³ and the density approximation decays exponentially with altitude. High terrain changes available thrust and dynamic pressure.
- [Site](../src/world/site.ts) uses shared terrain heights and deterministic obstacle placements. A spatial grid filters swept segment tests. The bridge stays use finite segment-to-capsule sweeps with the same endpoints as the visible cables. Course crossings use the sign of the distance to the gate plane and the radial distance of the interpolated crossing. In multiplayer the server carries out these checks, scoring and hit tests.
- [场景碰撞](collisions.md)按树干、树冠和模型局部体积分开检测，飞行器的机翼、机身和桨盘随姿态扫掠。高空树冠、细管、路面装饰和桨尖不会逐三角形判碰。轮胎接地按质心高度、姿态、下沉速度和简化侧向摩擦求解，未模拟每根减震支柱。渲染帧卡顿时，本地单次追赶限于 250 ms，联机服务端限于 100 ms。

## 动力启动 · Start interlocks

**E**, **Enter** or a rising ARM switch edge makes a low-throttle aircraft live immediately. The engine and rotor models still take time to develop thrust. The turbine starts at hot idle. **B** selects the separate cold sequence `off → check → ready → start → live`. Throttle above 4% blocks arming and aborts cold spool-up. The exception is a helicopter already in autorotation, where the stick controls blade pitch and the governor can re-engage at the current head speed. Empty energy sets `cut`. An obstacle or hard landing latches `crashed` until reset. [Start and radio tests](../tests/arm.test.ts) cover both paths and measured switch detents.

常规解锁立即生效。按 B 选择冷启动后，通电自检持续 1.2 秒。固定翼依次检查三个舵面，四轴模拟电调解锁和怠速，直升机模拟陀螺就绪和主旋翼缓启，涡喷用起动机、点火确认、加速和怠速四段时间曲线。斜坡和音效都是游戏近似。各机型的自检后等待时间取自 [机队参数](../src/sim/fleet.ts)。

## 多旋翼 · Quads

Independent motors use first-order ESC dynamics. A signed X mixer maps a force command and body torques to squared rotor rates with saturation. Each motor contributes thrust, an arm moment and a spin-dependent yaw reaction. Long-range frames have distinct pitch and roll moment arms. Modelled effects include ground effect, quadratic body drag, speed-dependent rotor drag, energy-dependent available thrust and cubic motor power.

自稳模式将杆量映射到倾角与升降速度，近中位加入速度阻尼和倾斜推力补偿。手动模式改为机体系角速度指令，可做倒飞姿态和翻滚。穿越机仍只有正向桨推力。杆量曲线、飞控增益和电机响应是三个独立环节。机体桨轴与混控尺寸有[几何回归测试](../tests/models.test.ts)。

AURA commands speed in Assist, damps drift using ground velocity and levels the onboard camera against the horizon. The nominal 74° horizontal lens has a second setting with three times the focal length. Pitch rotates about the gimbal, with a first-order heading follow. OmniNxt models a 660 g all-up research platform with four guarded pusher rotors. Rotor shafts are 53.5 mm either side of each centreline, 44 mm below the CG. The virtual front camera sits 120 mm ahead of the CG. Four offset fisheyes are 17 mm above it, at 45°, 135°, 225° and 315°, with 147 mm between neighbouring stations. The nominal 135° flying view crops the nominal 220° sensor. The [measured rig](../src/sim/omninxt.json) supplies the motor locations, 1,200–35,000 RPM range and camera extrinsics. It uses the research paper's 660 g configuration. The other simulator's 800 g payload configuration, controller arm approximation and inertia tensor are separate from this tuning. There is no calibrated raw camera stream, VIO, depth estimation or autonomy stack.

## 固定翼 · Fixed wings

The [wing model](wing-aerodynamics.md) evaluates two lifting panels with separate local wind, rate effects, downwash and separation lag. Dynamic pressure uses air-relative speed. Aspect ratio, efficiency, flap, gear, ground clearance and separation affect drag. [The bench](wing-bench.md) exposes the coefficients, trims the same solver and reports glide speed and sink. Six stability and cross-coupling terms can be changed per aircraft in solo flight. Values are simulation estimates. The implementation uses public aerodynamic literature and original code.

[The wind field](weather.md) combines height-dependent flow, turbulent eddies, local shelter, ridge lift, lee waves and thermals. For a glider the [total-energy instrument](../src/sim/telemetry.ts) differentiates height plus airspeed squared divided by twice gravity. The separate air reading comes directly from the local vertical wind.

左右翼在实际翼展位置单独采样来流，分别计算分离与再附着。动导数、下洗迟滞和滚偏耦合作用于真实积分的力和力矩。俯仰、滚转及偏航阻尼等六项参数支持单机调校。盘升时，TE 显示总能量变化，「气流」单独显示垂直风。

固定翼区分螺旋桨、涵道和小型涡喷的响应与前进速度修正。自稳模式使用配平估计、坡度保持和协调转弯辅助。手动模式保留失速后舵效下降和气动阻尼。副翼、升降舵、方向舵和襟翼都有响应时间。起飞滑跑时有前轮转向、滚动阻力和刹车。机库的失速值是海平面洁净构型估算。瞬时失速指示结合分离程度和空速。

涵道和涡喷机可以按 L 收放起落架。地面锁定，空中起飞默认收起。舵机行程可逆，分别约 1.42 秒和 2.10 秒。放轮增加阻力。进近时请看起落架状态，未完全锁定就接地会判定失败。含水域的高度表以水面和地表的较高者为准。接地使用地表法向相对速度，陡坡会触发地形碰撞。

On the EDF and turbine the L key commands the landing gear. A weight-on-wheels interlock, reversible travel, extension-dependent clearance, drag, touchdown checks and two position-dependent sounds share one actuator state. Air starts have the gear stowed. In multiplayer the server owns travel and contact. There is no structural or hydraulic failure model.

### STRIX T85

The [turbojet model](../src/sim/turbojet.ts) maps commanded RPM to an ECU-limited spin-up and spin-down. Static thrust is nonlinear in RPM. Inlet momentum reduces net thrust as airspeed grows. The 1,480 mL tank contributes 1.184 kg at full fuel. The engine estimates exhaust gas temperature (EGT), shaft speed, net thrust and fuel flow. The full-power static target is 85 N at 325 mL/min. The engine is a fitted surrogate using [JetCat idle and temperature data](https://www.jetcat.de/de/productdetails/produkte/jetcat/produkte/RC%20ENGINES/Engines/p100_rx-bl), [Xicoy X85 specifications](https://www.xicoyturbines.com/X85kk.html) and the [K-85G bench review](https://www.bvmjets.com/images/KingTech/K85G-Review.pdf).

The [wing solver](../src/sim/jet-wing.ts) evaluates local airflow, separation and reattachment lag, tail trim, speed-dependent control authority, flap effects and reduced induced drag near the surface. Compare the steady polar in the lab with [transient and approach tests](../tests/turbojet.test.ts). At sea level the simulated engine reaches 90% of an idle-to-full thrust change in about 2.38 s. A 60% to 100% step takes about 0.68 s. The same command change on descent can give different thrust because inlet speed, density and initial RPM differ.

涡喷按实际燃油体积扣减质量。排气温度、转速、净推力和瞬时油耗来自同一动力状态。机翼采用分区气动力与动态分离模型。台架扫迎角读取稳态系数，飞行中的快速拉杆会经过分离与再附着过程。标称参数只用于模拟器。

### ZMO VTOL

[倾转模型](../src/sim/tiltrotor.ts)在同一刚体上积分三副旋翼和机翼。垂起时两台前电机与尾部升力桨分担重力。切入固定翼时，前桨随舵机向前倾转，前向空速不足时限制倾转角。机翼逐步接管升力，尾桨减速停转。切回悬停时，控制器限制抬头角并在自稳状态下抑制地速。切换指令只改变目标，保留惯性、来流、姿态和当前舵机行程。

The 1.65 kg model uses a 1.2 m span, 0.1896 m² reference area and a fitted attached-flow approximation of Cₗ = 0.27 + 4.5α (radians) and Cᴅ = 0.057 + 0.072 Cₗ² before flap and separation corrections. Tilt travels at up to 27.9°/s forward and 37.8°/s back. The in-game interlock requires 2.1 m of clearance for a forward transition. [Regression flights](../tests/special.test.ts) check the no-wind hover and 16.5 m/s cruise operating points, continuity through both transitions and landing after the lesson. A separate matrix covers sea level and 1,950 m in still air and five wind headings at 3, 6 and 10 m/s. Each run begins with the same cold start and ends with a return to hover on unobstructed, level terrain. The controller, motor mixer and power curve are simplified. These operating points are simulation targets.

In **Rate**, neutral roll and pitch command zero body rate. At mid-stick the vertical thrust schedule follows local air density. During conversion a limited pitch-trim term assists the handoff while dynamic pressure shifts moment authority between the wing controls and rotors. Full conversion requires about 13 m/s forward equivalent airspeed. Strong pilot commands override the trim. Both end positions retain rate control. Keep room for deceleration after the reverse transition. The [Rate regression suite](../tests/rate-transition.test.ts) includes interrupted transitions, gusts, low altitude and intentional power loss. See [PX4 Acro](https://docs.px4.io/main/en/flight_modes_fw/acro) and [transition tuning](https://docs.px4.io/main/en/config_vtol/vtol_quad_configuration#transition-tuning) for the control concepts.

角速度模式按动压调节舵面与桨的力矩分配，转换中临时配平，转换结束后保持手动角速度控制。垂起时中杆提供悬停推力，仍需手动调高。持续低油门、过大坡度或返悬前没有减速仍可能导致撞地。

## 直升机 · Helicopters

The two F3C-style machines and the RIFT 580 use a head-speed governor with collective-dependent droop. Cyclic commands tilt the rotor thrust vector with first-order lag. The tail balances reaction torque and commands yaw. The model includes translational lift, ground effect and reduced lift in slow descending flight. Manual collective can command negative thrust. Battery endurance follows electrical power and pack energy in Wh.

[Autorotation](../src/sim/autorotation.ts) integrates rotor kinetic energy, ½Iω², from shaft work, axial flow through the tilted disk, induced power, blade profile losses and bearing friction. The freewheel isolates a stopped motor. Collective, cyclic and tail control remain active with speed-dependent authority. Forward speed and a flare can exchange kinetic energy with the rotor. Blade mass is estimated as 8.5% of takeoff mass for the pair. This is a lumped model with estimated inertia and losses. See the FAA Helicopter Flying Handbook on [rotor aerodynamics](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/helicopter_flying_handbook/hfh_ch02.pdf#page=25) and [autorotation](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/helicopter_flying_handbook/hfh_ch11.pdf#page=3).

To replay the [simulated descent](../tests/autorotation.test.ts), begin at 40 m above a flat surface in still sea-level air. In Assist press **K** at a hover. Leave the collective centered, then hold **W** from about 5 m on the ZEN 550 and RIFT 580 or 6 m on the ZEN 700. The on-screen cue is an estimate. Manual, high-density-altitude and fast approaches need different timing. The simulation does not move the aircraft to the ground or cap sink speed.

停机后主桨保留动能，下降气流可以继续驱动旋翼。总距、周期变距与尾桨仍受转速限制。提总距过早可能提前耗尽转速，太晚会重着陆。提示仅供游戏内练习，真实飞机的惯量和控制器未经标定。

手动模式根据杆量的 0%、25%、50%、75%、100% 五个节点，对螺距角分段线性插值。每个节点在 ±14° 内可独立设置。RIFT 580 默认采用 ±12.5° 对称曲线，ZEN 默认常规曲线。自稳时飞控接管总距，键盘切回手动时反查最接近当前输出的杆位。实体发射机保持物理杆位。桨夹角、旋翼载荷、声音和联机姿态共用计算后的总距。

[Pitch profiles](../src/sim/rates.ts) store five degrees-of-pitch values per helicopter. Manual mode commands collective directly, bypassing throttle expo. Assist uses climb rate. [Capture tests](../tests/sorties.test.mjs) fly the manual 580 roll with stock rate curves, sustain negative collective while inverted and recover upright.

直升机不是逐桨段求解。当前模型简化了旋翼入流、挥舞耦合和涡环状态，没有完整自转着陆、动态失速、结构弹性或桨叶破损模型。所有机型使用独立的力学步长和渲染频率。高速桨盘的视觉模糊不会改变实际转速或音调。

## 飞行画面与声音 · View and sound

The FPV camera uses the aircraft attitude and a configurable mount tilt. The chase camera filters yaw, pitch and bank separately and shortens its boom near obstructions. The ground pilot tracks by apparent size. The OSD draws airspeed, altitude above the surface, attitude, heading, RPM, load or AoA, vertical speed, course direction and energy from the current simulation.

青色翼形标记指向所选地速或空速矢量。水平地速 GS 与空速 AS 在有风时可以不同。俯仰梯按镜头视场投影，倒飞和大仰角时仍沿真实地平线方向。电池开路电压由剩余能量的经验曲线估计，再按等效串联电阻和当前功率解出负载电压。该表为游戏内估算，不适用于真实电池。

The cyan flight path marker projects the selected velocity ray through the active camera. The [pixel test](performance.md#边缘稳定性--edge-stability) verifies the optical path with the actual scene and upscaler. GS uses world velocity. AS subtracts local wind. The marker hides below 0.6 m/s, uses an edge guide outside the field of view and flags rearward rays. See [projection tests](../tests/instruments.test.ts). Battery readings solve P = I (Vₒ꜀ − IR) with an illustrative open-circuit voltage curve and a pack-size resistance estimate. They do not feed back into the energy integrator. See [telemetry](../src/sim/telemetry.ts) and [instrument tests](../tests/telemetry.test.ts).

[镜头模型](../src/view/lens.ts)用同一径向函数来回映射渲染画面和仪表坐标。半径按屏幕半对角线归一化，调整鱼眼强度时补偿画幅中心线的水平视场。准星、目标和航迹标记随光线移动，文字在成像后单独绘制。[画面处理](../src/view/optics.ts)在 HDR 空间中计算高光扩散、眩光和色差，遮挡测试使用场景深度和亮度。快门根据相机本身的运动计算，随物距区分平移视差。跟随云台、机身固定相机以及各鱼眼镜头都使用自身位姿。其他独立运动的物体没有逐物体速度缓冲。

The FPV lens maps output radius *r* to perspective radius *tan(r θ) / tan(θ)*. The OSD uses the inverse mapping for projected points. Both radii use the half-diagonal in physical pixels. A zero lens angle gives identity. The sensor effects approximate the image characteristics of a camera and analog link. They do not model RF propagation or encode a video signal. See [projection tests](../tests/lens.test.ts).

[Exposure](../src/view/exposure.ts) measures quaternion deltas and optical centre translation on successive poses. A full turn corresponds to 1/60 s independent of display refresh. A 180° shutter therefore integrates 1/120 s at both 60 and 144 Hz. Reversed depth reconstructs inverse distance. The kernel integrates along the projected curved trajectory in scene-linear HDR with up to 31 samples on Ultra or 15 on Balanced. It limits sample spread and rejects incompatible parallax at depth edges. The scene resolves before the sensor response and OSD. A fixed onboard nose is protected by a depth threshold. This camera-motion approximation cannot reveal hidden surfaces or independently reconstruct a moving opponent. [GPU probes](../e2e/imaging.spec.ts) cover the rotation centre, a line at the frame edge, sky, a near surface and a fixed cowl.

[Web Audio](../src/view/sound.ts) follows actual simulated motor states. A blade passage tone is RPM × blade count ÷ 60. Separate voices add shaft orders, turbulence, wind and collective-dependent blade slap. The ground listener applies a bounded radial Doppler shift. Stereo shot direction comes from the listener transform. Startup, gear contact, flap movement, gate passage, hits and warnings have independent envelopes. Run `npm run audio-check` against the dev server to render and check thirteen short signal sweeps in an OfflineAudioContext.

## 阅读与验证 · References and validation

The aerodynamic conventions follow NASA Glenn’s [lift equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/) and [drag coefficient](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-coefficient/) introductions. Rotor drag and helicopter terminology are informed by the [UZH rotor-drag study](https://rpg.ifi.uzh.ch/docs/RAL18_Faessler.pdf) and the [FAA Helicopter Flying Handbook](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/helicopter_flying_handbook). The [FMS Ranger](https://www.fmshobby.com/products/fms-1220mm-48-ranger) and [iFlight long-range class](https://shop.iflight.com/iflight-quads-cat25/long-range-quads-cat325/Chimera7-Pro-V2-6S-HD-RTF-Pro1898) illustrate the aircraft categories. SoarFPV has no manufacturer affiliation. No manufacturer meshes or liveries are used.

The [flight tests](../tests/flight.test.ts) exercise cold starts, aborted spools, rotation, climb, trim, turns, stall, energy consumption and power loss. The [site tests](../tests/site.test.ts) cover every supported map and aircraft combination, multiplayer start locations and race-gate restarts. They check model consistency, not real-world flight fidelity.
