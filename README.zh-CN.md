# SoarFPV

**[官网直接起飞](https://www.soar-lab.org/SoarFPV/)**　·　[Portal 游戏工坊](https://portal.soar-lab.org/games/soarfpv)（需要登录）　·　[VR 飞行指南](docs/vr.md)

[English](README.md) · 简体中文　|　[GPL-3.0-only](LICENSE)　|　[机体与气动](docs/flight-model.md)　|　[动力学试验台](docs/dynamics.md)　|　[联机协议](docs/multiplayer.md)　|　[素材来源](docs/assets.md)

![SoarFPV 概念封面](public/art/cover.webp)

SoarFPV 是 SOAR Lab 的开源浏览器飞行模拟器。用 3 寸小机穿过仓库货架，用 1.2 米高翼练习机飞起落航线，或者和朋友开一局竞速、空战。14 款机型和 9 张地图都可以在本地使用。程序自带对局服务器，账号与云端素材服务均非运行依赖。

## 飞行画面

上图为[概念封面](docs/cover.md)。下面是带仪表的 WebGPU 实机截图，点击可查看原尺寸。完整的[飞行记录](docs/flights.md)包含三种视角和每段的复现方法。

| MICA 3 · 零号机库穿门 | SCOUT 1200 · 从机头看进近线 |
| --- | --- |
| ![机库 FPV](docs/flights/hangar.webp) | ![练习机机载相机](docs/flights/canopy.webp) |
| **ATLAS 7 · 霜落山谷巡航** | **VECTOR 80 · 星港夜航** |
| ![7 寸长航时](docs/flights/ridge.webp) | ![电涵道夜航](docs/flights/tower.webp) |

## 三分钟起飞

用支持 WebGPU 的浏览器打开[官网大厅](https://www.soar-lab.org/SoarFPV/)，开启硬件加速即可游玩，无需安装或注册。需要服务器主持比赛时，可以登录 [Portal 游戏工坊](https://portal.soar-lab.org/games/soarfpv)。联机飞手要从同一个站点进入。

1. 选择 **MICA 3 → 零号机库 → 飞行练习**。油门归零后按 **E** 或 **Enter** 立即解锁。
2. 按住 **W** 爬升，自稳模式松开 W 会逐渐停止爬升。轻按 **↑** 向前飞。按 **C** 切换第三人称，同时观察机体和目标球。
3. 花飞可以用 **VOLT 5** 在自由飞行中从空中开始。按 **3** 进入角速度模式，按 **1** 回到自稳。按 **P** 暂停后可打开操纵说明或动力学试验台。

界面默认跟随浏览器语言。中文环境使用简体中文，其他语言使用英语。在「飞行设置 → 语言」中可选择跟随系统、简体中文或 English。浏览器保存你的选择，飞行中切换语言会保留当前场景。

### 在本地运行

从[预览版发布页](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.5)下载 **SoarFPV-Offline.zip**。解压后进入 SoarFPV 目录，运行 `node play.mjs`，打开[本地大厅](http://127.0.0.1:8787/soarfpv/)。包内包含完整源码、游戏资源和服务端，无需安装 npm 依赖。本版附带房间风场双端实录。[预览版 4](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.4)保留了可编辑的 Blender 机库和关电机试飞数据。[第二个预览版](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.2)提供独立对照页。[首个预览版](https://github.com/NJU-SOARLAB/SoarFPV/releases/tag/v0.1.0-preview.1)保留了 42 秒双语字幕飞行演示、声音和测试资料。

离线包和源码都需要 Node.js 22.14 或更新版本，推荐 Node.js 24。游戏运行无需素材服务的密钥。要从源码开发，请运行以下命令。

```sh
git clone https://github.com/NJU-SOARLAB/SoarFPV.git
cd SoarFPV
npm ci
npm run dev
```

打开 [本地飞行大厅](http://127.0.0.1:8787/soarfpv/)。跨设备访问需使用 HTTPS。渲染器要求 WebGPU，无法建立设备时会给出诊断提示。

## 机库

[五款四旋翼电机特写对照](https://www.soar-lab.org/SoarFPV/compare.html#motors) · [钟罩、绕组与桨叶间隙检查](docs/motors.md)

| 机型 | 构型 | 适合练习 |
| --- | --- | --- |
| MICA 3 云雀 | 3″ 全桨保，4S，148 mm 轴距 | 室内悬停、窄门、小油门 |
| VOLT 5 疾电 | 5″ X 架，6S，236 mm 轴距 | 花飞、翻滚、竞速 |
| ATLAS 7 逐风 | 7″ 长轴距，6S，148 Wh | 山谷巡航、航线和能量管理 |
| AURA 3S 云镜 | 724 g，双焦段增稳云台 | 平顺跟拍、侧移、俯视构图 |
| OmniNxt 全景感知 | 3.5″ 下置桨，四角鱼眼，6S | 室内科研平台、分方向观察 |
| CIRRUS 26 卷云 | 2600 mm 电动滑翔机，折叠桨与 T 尾，3S | 热气流盘升、迎风坡滑翔 |
| SCOUT 1200 领航员 | 1200 mm 上单翼，3S | 滑跑、协调转弯、进近与刹停 |
| VECTOR 80 长空 | 80 mm 电涵道，6S | 高速转弯与失速恢复 |
| STRIX T85 隼 | 85 N 涡喷，1650 mm 翼展 | ECU 启动、提前加油门和高速航线 |
| PRISM F3A 棱镜 | 1940 mm 电动特技机，10S | 轴向滚转、倒飞与组合动作 |
| ZMO VTOL 倾转垂起 | 1200 mm，双倾转与尾部升力桨，4S | 垂起、转换、固定翼巡航与返悬停 |
| ZEN 550 青羽 | F3C，550 mm 桨叶，6S | 定点、侧移与定速控制 |
| ZEN 700 白鹭 | F3C，700 mm 桨叶，12S | 大惯量、负总距和精准操纵 |
| RIFT 580 赤隼 | 580 mm 主桨，12S，3D 直升机 | 正负总距、快滚与倒飞悬停 |

| AURA 3S | OmniNxt |
| --- | --- |
| ![云镜](public/previews/aura3s.webp) | ![OmniNxt](public/previews/omninxt.webp) |
| **RIFT 580** | **ZMO VTOL** |
| ![赤隼](public/previews/rift580.webp) | ![ZMO](public/previews/zmo.webp) |

[六自由度模型](docs/flight-model.md)以 120 Hz 推进。不同机型分别模拟电机响应、机体阻力、气动舵效、升阻曲线、失速过渡、主尾旋翼以及接地摩擦。部分机型参考开放平台、公开规格或飞行记录，气动和控制均为游戏近似。游戏数据不适合用于真机配平、导航或飞行安全判断。

## 风场与滑翔

| [CIRRUS 26 卷云](docs/wing-aerodynamics.md) | [子午线飞行营地](docs/meadow.md) |
| --- | --- |
| ![卷云滑翔机](public/previews/cirrus.webp) | ![西侧净空、东侧机坪与山脊](public/previews/meadow.webp) |

打开[积云预览](https://www.soar-lab.org/SoarFPV/#soaring)或[山脊预览](https://www.soar-lab.org/SoarFPV/#ridge)，点击「配置滑翔练习」，保持油门最低，回到大厅开始飞行。卷云从空中释放，收油折桨。按 **Y** 查看气流箭头和小地图升沉区，橙色上升、蓝色下沉。TE 显示总能量升降率，「气流」显示空气本身的垂直速度。收油时提示音越密，净爬升越强。

大厅「风场」可设置蒲福 0–6 级风、湍流、垂直风切变、热气流、混合层顶、云底和地形效应。点选地图与东西剖面查看采样点，预报按钮可看一分钟、三分钟后的分布。单机飞行时按 **P → 风场与滑翔** 可以直接改天气。详见[风场说明](docs/weather.md)、[性能记录](docs/weather-performance.md)和[碰撞说明](docs/collisions.md)。

[风场与东西剖面实拍](docs/images/wind-cumulus-zh.png) · [卷云俯仰阻尼曲线](docs/images/wing-damping-zh.png)

在「动力学试验台 → 气动分析」中查看[动导数和配平极曲线](docs/wing-bench.md)，调整三轴阻尼、滚偏耦合等参数，再与原厂机对照试飞。

## 选场地

| 零号机库 · 货架与桁架 | 地下三层 · 低净空夜赛 |
| --- | --- |
| ![零号机库](public/previews/hangar.webp) | ![地下三层](public/previews/garage.webp) |
| **云溪航校 · 山谷跑道** | **离岛风场 · 跨海大桥** |
| ![云溪航校](public/previews/field.webp) | ![离岛风场](public/previews/islands.webp) |
| **霜落山谷 · 优胜美地** | **赤岩峡谷 · 犹他高原** |
| ![霜落山谷](public/previews/sierra.webp) | ![赤岩峡谷](public/previews/canyon.webp) |
| **临港日落 · 吊机堆场** | **星港夜航 · 城市高架** |
| ![临港日落](public/previews/docks.webp) | ![星港夜航](public/previews/metro.webp) |

以上预览均由游戏引擎渲染。两张室内地图支持 MICA 3、OmniNxt 和 VOLT 5。两张实测地形地图使用 USGS 3DEP 高程和 USDA NAIP 2024 航拍图，包含整平跑道和虚构场景。详见[山体和远景前后对照](docs/terrain-comparison.md)、[署名、许可与制作流程](docs/assets.md)及 [Meshy 与 Blender 的同棚对比](docs/mesh-comparison.md)。

## 操作与标定

| 按键 | 操作 |
| --- | --- |
| Enter / B / E / K | 一键启动 / 可选冷启动 / 解锁或上锁 / 立即停机 |
| 1 / 2 / 3 | 自稳 / Horizon 半自稳（多旋翼）/ Acro 或手动 |
| W、S / 0、5 | 增减油门或总距 / 归零、居中 |
| A、D / ←、→ | 左右偏航 / 左右横滚 |
| ↑、↓ / 左 Shift | 低头、抬头 / 临时增大杆量 |
| M / F / 按住 G | 切换自稳与手动 / 收放襟翼 / 刹车 |
| Y | 切换气流箭头和小地图升沉区 |
| T | ZMO 垂起与固定翼巡航互切 |
| Z | AURA 1× / 3× 切换，OmniNxt 循环切换虚拟前视与四颗鱼眼 |
| [ / ] | AURA 云台向下 / 向上调 5° |
| L | 收放涵道与涡喷机的起落架 |
| C / 鼠标拖动 | 切换 FPV、追尾和地面视角 / 在追尾视角环绕观察 |
| 空格 / R | 发射 / 复位 |
| P 或 Esc / H | 暂停或打开菜单 / 操作指南 |
| U / V / X | 切换仪表 / 静音 / 全屏 |

蓝牙手柄先与操作系统配对，USB 手柄或遥控器需提供至少四个浏览器可读的游戏控制轴。保持页面在前台，拨动摇杆或按一次设备按键，再打开「控制器与标定」。默认美国手，左杆是油门和偏航，右杆是俯仰和横滚。也支持触屏双摇杆。

1. 选择设备。非回中遥控器先关闭「油门自动回中」，油门拉到底，其他轴放回中位。
2. 点击「自动识别四轴」，按提示依次提高油门、向右偏航、向后拉俯仰、向右横滚。一次只动一个轴，保持片刻，按提示回到起始位置。也可以手动选轴和反向，再点「记录中位并开始标定」。
3. 沿边缘转满全部摇杆，点「完成行程采样」。用实时读数检查方向和全行程，再分配按键。点「保存并使用手柄 / 遥控器」保存配置。取消识别不会覆盖原配置。
4. 低油门直接解锁。要体验冷启动，按 **B** 手动通电，自检后按 **E**，缓启结束前保持低油门。断连后单机会暂停，联机会回到中立输入。另一个同型号手柄不会自动接管飞行。若重连后系统更换了设备编号，在标定面板重新选择。

采满行程后，检查「油门 / 总距」条。最低杆应为空（0%），中杆半格（50%），最高杆满格（100%）。偏航、俯仰和横滚在中位显示 0%。采满行程后直接进入「按键与开关」会保留识别出的轴号和方向，记得在退出前保存。

遥控器的轴映射默认零死区、零 Expo。关闭「油门自动回中」时，标定只做行程、中位和反向处理。回中手柄若有漂移，可展开「回中手柄微调」。主动配置的机型摇杆与飞控曲线仍然生效。

飞行练习顶部持续显示目标距离、水平偏差和带方向的高差，满足速度和姿态要求后开始计时。蓝色垂线连接球心和地面落点。第三人称跟拍会拉开距离，尽量把飞机和目标一起放进画面。虚线从机身指向球心，满足悬停条件后转成绿色。FPV 中带短翼的青圈是速度矢量标，默认按地面航迹 GS 投影。在飞行设置切到 AS 可观察扣除风速后的方向。超出视场时用指向标，速度指向相机后方时显示「向后」。

### 专用操纵

- **AURA 3S** 在自稳下松杆减速。按 **Z** 进入机载镜头，使用 **[** 和 **]** 在 −90° 到 +45° 间调整拍摄方向。**OmniNxt** 的 **Z** 按虚拟前视、右前、右后、左后、左前顺序循环。按 **C** 返回追尾视角。
- **RIFT 580 / ZEN** 在「飞行设置 → 螺距曲线」中拖动五个点或输入角度，每款直升机分别保存。自稳时油门杆控制升降率，按 **3** 切到手动才直接使用曲线。RIFT 默认 3D 对称曲线，中杆为 0°，倒飞时用负总距。按 **1** 返回自稳。
- **ZMO** 建议从「云溪航校 → 飞行练习」开始。按 **Enter** 立即解锁，**W** 爬升到 12 m 后松开，保持到读秒结束。按 **T** 进入巡航，观察短舱从 0° 转到 90°。按提示再次按 **T**，留出减速距离，再用 **S** 降落。可把「垂起 / 固定翼」绑到两段开关。地面和低于 2.1 m 时禁止切入巡航。自由飞行的空中起飞从巡航开始。

### VR 头显

在支持 WebGPU 和沉浸式 WebXR 的头显浏览器打开大厅，点 **VR 飞行**，或从已开始的架次进入。选择保留遥控器标定或启用 VR 双摇杆。左杆拉到底按 **A** 解锁，**B** 切模式，**X** 切视角，按左摇杆暂停。双握把或 **N** 重新居中。[头显指南](docs/vr.md)涵盖 PICO 4 Ultra 和 Space Pro、画面提交、控制器和退出后的帧时报告。

[VR 启动和持续帧率对照](docs/xr-entry.md)采用桌面浏览器仿真。两台 PICO 的真机表现仍需验证。

### 动力学试验台

![RIFT 580 五点螺距曲线、推力和旋翼转速](docs/images/collective.png)

从大厅导航栏、机库或单机暂停菜单进入[动力学试验台](docs/dynamics.md)。可对照原厂曲线，调整质量、推力、响应时间、气动参数、螺距与摇杆曲线。「保存并试飞」按当前机型进入自由飞行，**P** 可回到试验台。机体修改下次单机起飞生效，改装机成绩与幽灵单独记录。联机统一使用原厂机体。

- **直升机** 在空中按 **K**、**E** 或拨到 DISARM，电机停转，旋翼靠惯性和上升气流继续旋转。自稳模式松开 **W** 回中下滑，在近地提示亮起时按住 **W** 提总距收尾。再次解锁可恢复动力。手动模式保留正负总距。FPV 镜头移到舱罩前方。
- **ZMO 角速度模式** 在中杆提供随空气密度修正的悬停推力。转换按空速交接旋翼和舵面控制。返悬后仍有前飞惯性，要留出减速距离。
- **STRIX T85** 的动力台可观察油门阶跃、推力、瞬时油耗与排气温度。飞行时油耗还会改变实际重量。以上数据仅用于模拟器。

### 发射机、两段开关与角速度

在大厅打开「键位与遥控器」，选中并标定遥控器。进入「按键与开关 → 电机两段开关」，把开关放在停机端，点「记录 DISARM」。拨到另一端，点「记录 ARM」。拨回检查两端指示。方向相反可点「对调两端」，确认后保存。

支持单路辅助轴、一个保持按钮，以及两端分别对应一个按钮的遥控器。先在发射机把开关输出到 USB，浏览器只能读取操作系统收到的轴和按键。其余功能点「识别」后拨动开关即可。键盘下点任意功能可改键，已占用键会互换。

- 设置两段开关后，低油门从 DISARM 拨到 ARM 即启动，拨回即停机。连接、复位或刷新时开关已在 ARM 端不会自行启动，需先拨回再解锁。暂停时拨回，恢复飞行会先停机。键盘 K 保留紧急停机。普通瞬时按钮可选「按下切换」。联机由房间统一解锁。
- 两段模式开关对应自稳和手动。三段开关使用额外轴，多旋翼中间档是 Horizon。M 在自稳与手动间切换，左上角显示实时绑定并可点击。
- 试飞 VOLT 5 可先选高空开阔处，按 3 切至 Acro，按住左 Shift 加方向键给满杆。松杆保持当前姿态，按 1 回到自稳。Acro 和 Horizon 需要自己控油，先预留高度。
- 「摇杆与角速度」按机型保存。先设置摇杆舵量和 Expo，再调整 Actual Rates 三轴中心灵敏度、最大角速度（°/s）与 Expo。图表显示经过两层处理的目标值。摇杆 Expo 默认为 0。实体发射机已有曲线时，可保留该值。油门另有中点和 Expo，自稳的升降率控制维持线性。固定翼采用舵面控制，转速受空速影响。
- 设计依据见 [EdgeTX 输入](https://manual.edgetx.org/bw-radios/model-select/inputs-mixes-and-outputs/inputs)、[Betaflight AUX](https://betaflight.com/docs/wiki/app/auxiliary-tab) 和 [Actual Rates](https://betaflight.com/docs/wiki/guides/current/Rate-Calculator)。模式逻辑与预设针对本模拟器调校。

### FPV 相机与配乐

飞行中按 **P → 飞行设置**，可以随时调整镜头与声音。画质档位在大厅选择。

- **数字高清**默认使用 106° 水平视场、60% 鱼眼和轻微边缘色差。**模拟图传**加入行抖动、扫描线、噪声和色彩延迟。偏好平直画面可选 **清晰** 并将鱼眼拉到 0。追尾和地面视角保持直线投影。
- 在临港日落迎着夕阳沿吊机飞，可以观察眩光被吊臂遮挡。去零号机库看窗光，去地下三层看灯带辉光和反射。曝光、辉光与眩光可分别调节。均衡和极高档的 FPV 镜头使用可调快门。建议花飞先试 65°，想要更长的拖影可试 180°（1/120 秒），关闭时设为 0°。仪表单独绘制。
- **时域抗锯齿**默认开启。均衡和极高档同时使用 4× MSAA，性能档使用 FXAA。按 **P → 飞行设置 → 超分辨率** 可在同一次飞行中切换原生与 AMD FSR 1。77%、67%、50% 表示内部渲染的宽高比例。开启「显示帧率」可在宽屏查看渲染尺寸、P95 和可用的 GPU 计时。先在原生试飞，显卡吃紧时再比较 77% 或 67%。
- 大厅、自由飞行与练习、竞速、打靶与对战各有一首[原创循环配乐](docs/assets.md#music)。浏览器可能要求先[点击或按键](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)。点大厅的播放按钮可单独开关音乐。在「声音 → 配乐选择」可以固定播放一首，或切回「跟随场景」。飞行时配乐会减弱。动力与风声、音乐可以独立调节。调低动力声不影响过门提示和失速告警。V 控制总静音。

## 模式与联机

- **自由飞行**可以一键解锁、手动冷启动或从空中开始，可调风速、风向、视场角、相机仰角和杆量。
- **飞行练习**按机型引导悬停、侧移、返场，或起飞、转弯、进近与着陆。
- **穿门计时**按方向穿越黄绿色当前门，青色标记下一门。成绩、星级和最佳航迹保存在本机。**定向打靶**需要在时限内击中十个浮标。
- **联机对战**支持 2–8 人。房主选好地图、机型和赛制，再把六位房间码交给同伴。所有人加载完成后由房主开始。竞速三圈，空战先得十分获胜。对局主机统一计算运动、遮挡、命中、重生和计分。对局中打开菜单不会暂停其他玩家。

### 房间风场

在[联机对战](https://www.soar-lab.org/SoarFPV/#online)选择室外地图，点「创建房间」上方的「房间风场」，选择预设或手动调节风速、风向、湍流、地形和热气流，再点「用于建房」。等待飞手、比赛结算时都能修改。竞速或空战进行中，按 **P → 房间风场 → 应用至全房间** 可立即调整，打开菜单不会暂停比赛。

仅房主能修改全房间的气象条件。其他飞手可以查看风场地图、剖面和预报。**Y** 只切换本机气流显示。全员共用同一个空间风场，不同位置和高度的风速读数可能不同。室内地图保持静风。[同步方式](docs/multiplayer.md) · [风场说明](docs/weather.md)

## 官网与联机

[官网版](https://www.soar-lab.org/SoarFPV/)支持单人模式和 2–8 人 WebRTC 联机。约好在同一版游戏中输入六位房间码。官网由房主浏览器运行对局，房主需要保持页面在前台，退出将结束房间。创建或加入房间才会使用 PeerJS Cloud 和 STUN/TURN 服务。网络受限时可能无法连接，直连时其他飞手可能看到你的 IP 地址。只与信任的朋友分享房间码。

## 构建和部署

**静态网站**　运行 `npm ci` 和 `npm run build:pages`，将 `dist/pages/` 部署到 HTTPS 站点。主分支通过 [GitHub Actions](.github/workflows/pages.yml) 发布。只上传公开客户端、对局线程、素材和许可资料。

**自建服务器**　使用下列命令构建。WebSocket 房间由 Node 服务运行，房主退出时可以交接。两种部署的房间互相独立。

```sh
npm run build
npm start
```

在 Git 工作目录完成构建后，可用 Python 3.10+ 执行 `python3 tools/portable.py`，生成 `build/SoarFPV-Offline.zip`。完整解压后在包内执行 `node play.mjs`，即可用本机浏览器访问同一个地址，无需联网安装依赖。此入口仅监听回环地址。执行 `node restore-public.mjs` 可将素材复制回随包提供的 `source/public`，保留已有编辑。

也可以直接用 Docker。该命令只对本机开放。

```sh
docker build -t soarfpv:local .
docker run --rm --read-only --cap-drop ALL -p 127.0.0.1:8787:8787 soarfpv:local
```

默认监听 `127.0.0.1:8787`，可通过 `HOST` 和 `PORT` 调整。远程玩家使用同一 HTTPS 域名访问 `/soarfpv/`，反向代理须保留路径、Host 和 Origin，将 `/soarfpv/ws` 升级为同源 WebSocket，并传递正确的外层协议。健康检查为 `/soarfpv/healthz`。服务端房间保存在进程内，重启会结束对局。静态网站请使用上面的官网构建。内网门户可在入口另加登录验证。参见[部署和协议细节](docs/multiplayer.md)。

## 美术与模型

[拖动分界线对照原图](https://www.soar-lab.org/SoarFPV/compare.html)，可在八张地图与 Meshy、自建模型之间切换，支持 2 倍和 4 倍同步放大。

[八张地图的同机位对比](docs/scenery.md)展示了场景变化。[20 份 Meshy 样品](docs/meshy-gallery.md)包括 15 份入库模型和 5 份评估样品。[五组同棚对照](docs/mesh-comparison.md)展示了选型依据。可将[14 架整机导出到 Blender](docs/assets.md#blender)检查舵面、桨叶和起落架。

可下载[素材源包](https://github.com/NJU-SOARLAB/SoarFPV/releases/download/scenery-sources-v1/SoarFPV-Scenery-Sources-v1.zip)，按[制作指南](docs/art-pipeline.md)重新烘焙和打包。游戏使用 glTF 实例化、基于投影误差的细节分级以及 KTX2 贴图分段加载。[素材报告](docs/art-survey.json)列出各模型的面数预算和轮廓校验结果。

## 开发与验证

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run e2e
npm run e2e:pages
```

端到端测试会自动构建并临时启动生产服务。音频检查、资源预览和帧时测试在另一个终端对已运行的开发服务执行。

```sh
npm run audio-check
npm run bench -- field hangar sierra docks
node tools/previews.mjs --maps
node tools/capture-flight.mjs --stills hangar canopy
```

[八图原生 1440p、4K 和双眼测试](docs/webgpu.md)记录了硬件、分辨率、帧时间和显卡队列口径。[最新画布对照](docs/presentation.md)也包含原生和 FSR 的逐像素检查。极高画质默认以设备像素比渲染，只有手动启用 FSR 才会降低内部渲染尺寸。打开「飞行设置 → 显示帧率」，宽屏会额外显示最近 120 帧的间隔曲线和 P95，便于观察卡顿。

打开帧率显示后飞一圈，按 **P → 导出性能报告** 即可在本地下载 JSON。退出 VR 后可直接导出上一段头显记录。报告最多保留 3,600 个间隔，分开统计双眼重绘和旋转重投影，不含飞手身份或头部位姿。复测整套地图可用 `npm run bench:sites`，双眼离屏测试用 `npm run bench:xr`。

把一份或两份报告放入[飞行性能对照](https://www.soar-lab.org/SoarFPV/reports.html)，可以逐帧看卡顿，比较头显双眼重绘和旋转重投影。报告只在浏览器本地解析。完整仓库里的 [tools/review](tools/review) 两页均可直接离线打开，也可运行 `npm run build:review` 生成两个可单独携带的 HTML 文件。

提交飞行模型、关卡或图形改动时，请给出机型、地图、输入模式与复现步骤，并更新相应测试。修改资源时一并更新来源和制作脚本。

## 许可

本项目采用 [GNU GPL 第三版](LICENSE)（GPL-3.0-only）。第三方代码与字体保留[各自的许可](public/NOTICE.txt)，公共领域数据和 CC0 扫描件的来源见[素材清单](docs/assets.md)。
