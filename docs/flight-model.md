# 飞行模型 · Flight model

SoarFPV 使用公制和六自由度刚体模型。项目的目标是让不同机型有不同的启动、能量管理和操纵特性。机型是原创调校，参数没有经过厂家数据、风洞或实机遥测标定。请勿把游戏数据用于真机配平、选型或安全判断。

All aircraft are original simulated designs, with tuned estimates of lift, drag, inertia, thrust and controller gains. They have not been fitted to flight logs, wind-tunnel data or manufacturer telemetry. The simulator is for recreation and practice. It is unsuitable for real aircraft design, setup or safety decisions.

## 状态与积分 · State and integration

- [Flight](../src/sim/flight.ts) advances at **120 Hz**. The world frame is right handed. At zero attitude, +X is right, +Y is up and forward is −Z. Rates are body-frame radians per second. The orientation quaternion maps body to world. Each step updates velocities before position and normalizes the incremental quaternion.
- [Dynamics](../src/sim/aero.ts) subtracts the local wind, transforms velocity into body axes and applies gravity after rotating aerodynamic and propulsive forces back to world axes. Principal-axis Euler equations include inertia cross coupling. Sea-level density is 1.225 kg/m³ and the density approximation decays exponentially with altitude. High terrain changes available thrust and dynamic pressure.
- [Site](../src/world/site.ts) uses shared terrain heights and deterministic obstacle placements. A spatial grid filters swept segment tests. The bridge stays use finite segment-to-capsule sweeps with the same endpoints as the visible cables. Course crossings use the sign of the distance to the gate plane and the radial distance of the interpolated crossing. In multiplayer the server carries out these checks, scoring and hit tests.
- 飞行器的碰撞包络和复杂地物采用简化外形。高空树冠、细管、路面装饰和桨尖不会逐三角形判碰。轮胎接地按质心高度、姿态、下沉速度和简化侧向摩擦求解，未模拟每根减震支柱。渲染帧卡顿时，本地单次追赶限于 250 ms，联机服务端限于 100 ms。

## 动力启动 · Start interlocks

`off → check → ready → start → live` is the power sequence. Automatic and manual starts use the same sequence. At a throttle input above 4% the machine will not start. Raising the throttle during spool-up returns to ready. A power cut leaves momentum and residual modelled rotor inertia. Empty energy sets `cut`. An obstacle or a hard landing latches `crashed` until reset.

通电自检持续 1.2 秒。固定翼依次检查三个舵面，四轴模拟电调解锁和怠速，直升机模拟陀螺就绪和主旋翼缓启，涡喷用起动机、点火确认、加速和怠速四段时间曲线。斜坡和音效都是游戏近似。各机型的自检后等待时间取自 [机队参数](../src/sim/fleet.ts)。

## 多旋翼 · Quads

Independent motors use first-order ESC dynamics. A signed X mixer maps a force command and body torques to squared rotor rates with saturation. Each motor contributes thrust, an arm moment and a spin-dependent yaw reaction. Long-range frames have distinct pitch and roll moment arms. Modelled effects include ground effect, quadratic body drag, speed-dependent rotor drag, energy-dependent available thrust and cubic motor power.

自稳模式将杆量映射到倾角与升降速度，近中位加入速度阻尼和倾斜推力补偿。手动模式改为机体系角速度指令，可做倒飞姿态和翻滚。穿越机仍只有正向桨推力。杆量曲线、飞控增益和电机响应是三个独立环节。机体桨轴与混控尺寸有[几何回归测试](../tests/models.test.ts)。

## 固定翼 · Fixed wings

For the wing section, (q=ρ(V_y²+V_z²)/2). Lift and drag use (qSC_L) and (qSC_D). Attached lift is linear in angle of attack plus a flap increment. A smooth transition around the configured stall angle blends into a separated flat-plate curve. The induced term is (C_L²/(πeAR)), where (AR=b²/S). Lateral force depends on sideslip. Rolling, pitching and yawing moments include rate damping, dihedral, static pitch stability and control authority.

固定翼区分螺旋桨、涵道和小型涡喷的响应与前进速度修正。自稳模式使用配平估计、坡度保持和协调转弯辅助。手动模式保留失速后舵效下降和气动阻尼。副翼、升降舵、方向舵和襟翼都有响应时间。起飞滑跑时有前轮转向、滚动阻力和刹车。机库的失速值是海平面洁净构型估算。瞬时失速指示结合分离程度和空速。

涵道和涡喷机可以按 L 收放起落架。地面锁定，空中起飞默认收起。舵机行程可逆，分别约 1.42 秒和 2.10 秒。放轮增加阻力。进近时请看起落架状态，未完全锁定就接地会判定失败。含水域的高度表以水面和地表的较高者为准。接地使用地表法向相对速度，陡坡会触发地形碰撞。

On the EDF and turbine the L key commands the landing gear. A weight-on-wheels interlock, reversible travel, extension-dependent clearance, drag, touchdown checks and two position-dependent sounds share one actuator state. Air starts have the gear stowed. In multiplayer the server owns travel and contact. There is no structural or hydraulic failure model.

## 直升机 · Helicopters

The two F3C-style machines use a head-speed governor with collective-dependent droop. Cyclic commands tilt the rotor thrust vector with first-order lag. The tail balances reaction torque and commands yaw. The model includes translational lift, ground effect and reduced lift in slow descending flight. Manual collective can command negative thrust. Endurance is integrated from approximate power in watts and energy in Wh, including an equivalent energy budget for the turbine.

直升机不是逐桨段求解。当前模型简化了旋翼入流、挥舞耦合和涡环状态，没有完整自转着陆、动态失速、结构弹性或桨叶破损模型。所有机型使用独立的力学步长和渲染频率。高速桨盘的视觉模糊不会改变实际转速或音调。

## 飞行画面与声音 · View and sound

The FPV camera uses the aircraft attitude and a configurable mount tilt. The chase camera filters yaw, pitch and bank separately and shortens its boom near obstructions. The ground pilot tracks by apparent size. The OSD draws airspeed, altitude above the surface, attitude, heading, RPM, load or AoA, vertical speed, course direction and energy from the current simulation.

青色圆标指向飞机的地面参考速度方向。水平地速 GS 与空速 AS 在有风时可以不同。俯仰梯按镜头视场投影，倒飞和大仰角时仍沿真实地平线方向。电池开路电压由剩余能量的经验曲线估计，再按等效串联电阻和当前功率解出负载电压。该表为游戏内估算，不适用于真实电池。

The cyan flight path marker projects the ground-relative velocity as a direction through the FPV camera. Below 0.6 m/s or out of frame the symbol disappears. Battery readings solve P = I (Vₒ꜀ − IR) with an illustrative open-circuit voltage curve and a pack-size resistance estimate. They do not feed back into the energy integrator. See [telemetry](../src/sim/telemetry.ts) and [instrument tests](../tests/telemetry.test.ts).

[镜头模型](../src/view/lens.ts)用同一径向函数来回映射渲染画面和仪表坐标。半径按屏幕半对角线归一化，调整鱼眼强度时补偿画幅中心线的水平视场。准星、目标和航迹标记随光线移动，文字在成像后单独绘制。[画面处理](../src/view/optics.ts)在 HDR 空间中计算高光扩散、眩光和色差，遮挡测试使用场景深度和亮度。快门拖影估算相机平移和转动造成的光流，不模拟每个独立物体的快门运动。

The FPV lens maps output radius *r* to perspective radius *tan(r θ) / tan(θ)*. The OSD uses the inverse mapping for projected points. Both radii use the half-diagonal in physical pixels. A zero lens angle gives identity. The sensor effects approximate the image characteristics of a camera and analog link. They do not model RF propagation or encode a video signal. See [projection tests](../tests/lens.test.ts).

[Web Audio](../src/view/sound.ts) follows actual simulated motor states. A blade passage tone is RPM × blade count ÷ 60. Separate voices add shaft orders, turbulence, wind and collective-dependent blade slap. The ground listener applies a bounded radial Doppler shift. Stereo shot direction comes from the listener transform. Startup, gear contact, flap movement, gate passage, hits and warnings have independent envelopes. Run `npm run audio-check` against the dev server to render and check nine short signal sweeps in an OfflineAudioContext.

## 阅读与验证 · References and validation

The aerodynamic conventions follow NASA Glenn’s [lift equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/) and [drag coefficient](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-coefficient/) introductions. Rotor drag and helicopter terminology are informed by the [UZH rotor-drag study](https://rpg.ifi.uzh.ch/docs/RAL18_Faessler.pdf) and the [FAA Helicopter Flying Handbook](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/helicopter_flying_handbook). The [FMS Ranger](https://www.fmshobby.com/products/fms-1220mm-48-ranger) and [iFlight long-range class](https://shop.iflight.com/iflight-quads-cat25/long-range-quads-cat325/Chimera7-Pro-V2-6S-HD-RTF-Pro1898) illustrate the aircraft categories. SoarFPV has no manufacturer affiliation. No manufacturer meshes or liveries are used.

The [flight tests](../tests/flight.test.ts) exercise cold starts, aborted spools, rotation, climb, trim, turns, stall, energy consumption and power loss. The [site tests](../tests/site.test.ts) cover every supported map and aircraft combination, multiplayer start locations and race-gate restarts. They check model consistency, not real-world flight fidelity.
