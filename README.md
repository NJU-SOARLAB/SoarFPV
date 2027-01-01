# SoarFPV

**[在 SOARLAB 官网开始飞行](https://www.soar-lab.org/SoarFPV/)**　·　免安装，使用支持 WebGPU 的浏览器

[English](README.en.md) · 简体中文　|　[GPL-3.0-only](LICENSE)　|　[机体与气动](docs/flight-model.md)　|　[联机协议](docs/multiplayer.md)　|　[素材来源](docs/assets.md)

![SoarFPV 概念封面](public/art/cover.webp)

SoarFPV 是 SOAR Lab 的开源浏览器飞行模拟器。用 3 寸小机穿过仓库货架，用 1.2 米高翼练习机飞起落航线，或者和朋友开一局竞速、空战。9 款机型和 8 张地图都可以在本地使用。程序自带对局服务器，账号与云端素材服务均非运行依赖。

## 飞行画面

上图为[概念封面](docs/cover.md)。下面是带仪表的 WebGPU 实机截图，点击可查看原尺寸。完整的[十二段飞行记录](docs/flights.md)包含三种视角和每段的复现方法。

| MICA 3 · 零号机库穿门 | SCOUT 1200 · 从机头看进近线 |
| --- | --- |
| ![机库 FPV](docs/flights/hangar.webp) | ![练习机机载相机](docs/flights/canopy.webp) |
| **ATLAS 7 · 霜落山谷巡航** | **VECTOR 80 · 星港夜航** |
| ![7 寸长航时](docs/flights/ridge.webp) | ![电涵道夜航](docs/flights/tower.webp) |

## 三分钟起飞

安装 Node.js 22.14 或更新版本，推荐 Node.js 24。需要可用的 **WebGPU** 适配器、支持硬件加速的浏览器，以及 HTTPS 或 localhost 安全上下文。渲染器只有 WebGPU 一条路径。浏览器无法建立设备时，游戏会给出诊断提示。

```sh
git clone https://github.com/NJU-SOARLAB/SoarFPV.git
cd SoarFPV
npm ci
npm run dev
```

打开 [本地飞行大厅](http://127.0.0.1:8787/soarfpv/)。第一次建议选择 **MICA 3 → 零号机库 → 飞行练习**。油门归零后按 Enter，等到已解锁再按住 W 爬升。自稳模式松开 W 会逐渐停止爬升，轻按 ↑ 向前飞。按 C 可切到第三人称观察机体。按 P 暂停，可以随时打开操作指南。

界面首次打开跟随浏览器语言。中文环境使用简体中文，其他语言使用英语。在右上角的「飞行设置 → 语言」可选择跟随系统、简体中文或 English。选择保存在当前浏览器。飞行中切换语言会保留当前场景。

## 机库

| 机型 | 构型 | 适合练习 |
| --- | --- | --- |
| MICA 3 云雀 | 3″ 全桨保，4S，148 mm 轴距 | 室内悬停、窄门、小油门 |
| VOLT 5 疾电 | 5″ X 架，6S，236 mm 轴距 | 花飞、翻滚、竞速 |
| ATLAS 7 逐风 | 7″ 长轴距，6S，148 Wh | 山谷巡航、航线和能量管理 |
| SCOUT 1200 领航员 | 1200 mm 上单翼，3S | 滑跑、协调转弯、进近与刹停 |
| VECTOR 80 长空 | 80 mm 电涵道，6S | 高速转弯与失速恢复 |
| STRIX T85 隼 | 85 N 涡喷，1650 mm 翼展 | ECU 启动、提前加油门和高速航线 |
| PRISM F3A 棱镜 | 1940 mm 电动特技机，10S | 轴向滚转、倒飞与组合动作 |
| ZEN 550 青羽 | F3C，550 mm 桨叶，6S | 定点、侧移与定速控制 |
| ZEN 700 白鹭 | F3C，700 mm 桨叶，12S | 大惯量、负总距和精准操纵 |

[六自由度模型](docs/flight-model.md)以 120 Hz 推进。不同机型分别模拟电机响应、机体阻力、气动舵效、升阻曲线、失速过渡、主尾旋翼以及接地摩擦。机型均为原创游戏设计，参数未用真机遥测校准。游戏数据不适合用于真机配平、导航或飞行安全判断。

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

以上预览均由游戏引擎渲染。两张室内地图开放给 3 寸和 5 寸四轴。两张实测地形地图使用 USGS 3DEP 高程和 USDA NAIP 2024 航拍图，包含整平跑道和虚构场景。详见[山体和远景前后对照](docs/terrain-comparison.md)、[署名、许可与制作流程](docs/assets.md)及 [Meshy 与 Blender 的同棚对比](docs/mesh-comparison.md)。

## 操作与标定

| 按键 | 操作 |
| --- | --- |
| Enter / B / E / K | 一键启动 / 通电 / 解锁或上锁 / 立即上锁 |
| 1 / 2 / 3 | 自稳 / Horizon 半自稳（多旋翼）/ Acro 或手动 |
| W、S / 0、5 | 增减油门或总距 / 归零、居中 |
| A、D / ←、→ | 左右偏航 / 左右横滚 |
| ↑、↓ / 左 Shift | 低头、抬头 / 临时增大杆量 |
| M / F / 按住 G | 切换自稳与手动 / 收放襟翼 / 刹车 |
| L | 收放涵道与涡喷机的起落架 |
| C / 鼠标拖动 | 切换 FPV、追尾和地面视角 / 在追尾视角环绕观察 |
| 空格 / R | 发射 / 复位 |
| P 或 Esc / H | 暂停或打开菜单 / 操作指南 |
| U / V / X | 切换仪表 / 静音 / 全屏 |

蓝牙手柄先与操作系统配对，USB 手柄或遥控器需提供至少四个浏览器可读的游戏控制轴。保持页面在前台，拨动摇杆或按一次设备按键，再打开「控制器与标定」。默认美国手，左杆是油门和偏航，右杆是俯仰和横滚。也支持触屏双摇杆。

1. 选择设备。非回中遥控器先关闭「油门自动回中」，油门拉到底，其他轴放回中位。
2. 点击「自动识别四轴」，按提示依次提高油门、向右偏航、向后拉俯仰、向右横滚。一次只动一个轴，保持片刻，按提示回到起始位置。也可以手动选轴和反向，再点「记录中位并开始标定」。
3. 沿边缘转满全部摇杆，点「完成行程采样」。用实时读数检查方向和全行程，再调整死区、Expo 和按键分配。点「保存并使用手柄 / 遥控器」保存配置。取消识别不会覆盖原配置。
4. 解锁前持续压低油门。自检或缓启时提前推油门会阻止启动。断连后单机会暂停，联机会回到中立输入。另一个同型号手柄不会自动接管飞行。若重连后系统更换了设备编号，在标定面板重新选择。

### 发射机、特技和 Rates

在大厅打开「键位与遥控器」。键盘下点任意功能即可改键，已占用键会互换。使用遥控器时，先标定四轴，再打开「按键与开关」，在「解锁 / 上锁」和「自稳 / 手动」旁分别点「识别」并拨动实际开关。可以手选 B 按钮或额外轴的正向、反向。使用 USB 摇杆模式时，先在发射机中将开关混控到输出通道。浏览器只能读取操作系统实际收到的轴和按钮。

- 解锁用瞬时按键或两段开关。开关在连接时已经拨高不会自动启动，先回低再拨高。暂停时拨回低位，恢复飞行会先上锁。启动期间保持最低油门。如果被拒绝，降到底再操作。联机由对局服务统一解锁。
- 两段模式开关对应自稳和手动。三段开关使用额外轴，多旋翼中间档是 Horizon。M 在自稳与手动间切换，左上角显示实时绑定并可点击。
- 试飞 VOLT 5 可先选高空开阔处，按 3 切至 Acro，按住左 Shift 加方向键给满杆。松杆保持当前姿态，按 1 回到自稳。Acro 和 Horizon 需要自己控油，先预留高度。
- 「摇杆与角速度」按机型保存。先设置摇杆舵量和 Expo，再调整 Actual Rates 三轴中心灵敏度、最大角速度（°/s）与 Expo。图表显示经过两层处理的目标值。实体发射机已有 Expo 时，先将游戏内的摇杆 Expo 设为 0。油门另有中点和 Expo，自稳的升降率控制维持线性。固定翼采用舵面控制，转速受空速影响。
- 设计依据见 [EdgeTX 输入](https://manual.edgetx.org/bw-radios/model-select/inputs-mixes-and-outputs/inputs)、[Betaflight AUX](https://betaflight.com/docs/wiki/app/auxiliary-tab) 和 [Actual Rates](https://betaflight.com/docs/wiki/guides/current/Rate-Calculator)。模式逻辑与预设针对本模拟器调校。

### FPV 相机与配乐

飞行中按 **P → 飞行设置**，可以随时调整镜头与声音。画质档位在大厅选择。

- **数字高清**默认使用 106° 水平视场、60% 鱼眼和轻微边缘色差。**模拟图传**加入行抖动、扫描线、噪声和色彩延迟。偏好平直画面可选 **清晰** 并将鱼眼拉到 0。追尾和地面视角保持直线投影。
- 在临港日落迎着夕阳沿吊机飞，可以观察眩光被吊臂遮挡。去零号机库看窗光，去地下三层看灯带辉光和反射。曝光、辉光与眩光可分别调节。极高画质的快门拖影取决于转动和近景速度，设为 0 可关闭。仪表文字始终清晰。
- 大厅、自由飞行与练习、竞速、打靶与对战各有一首[原创循环配乐](docs/assets.md#music)。浏览器可能要求先[点击或按键](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)。点大厅的播放按钮可单独开关音乐。在「声音 → 配乐选择」可以固定播放一首，或切回「跟随场景」。飞行时配乐会减弱。动力与风声、音乐可以独立调节。调低动力声不影响过门提示和失速告警。V 控制总静音。

## 模式与联机

- **自由飞行**可以冷启动或从空中开始，可调风速、风向、视场角、相机仰角和杆量。
- **飞行练习**按机型引导悬停、侧移、返场，或起飞、转弯、进近与着陆。
- **穿门计时**按方向穿越黄绿色当前门，青色标记下一门。成绩、星级和最佳航迹保存在本机。**定向打靶**需要在时限内击中十个浮标。
- **联机对战**支持 2–8 人。房主选好地图、机型和赛制，再把六位房间码交给同伴。所有人加载完成后由房主开始。竞速三圈，空战先得十分获胜。对局主机统一计算运动、遮挡、命中、重生和计分。对局中打开菜单不会暂停其他玩家。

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

[20 份 Meshy 样品](docs/meshy-gallery.md)包括 15 份入库模型和 5 份评估样品。[五组同棚对照](docs/mesh-comparison.md)展示了选型依据。可将[九架整机导出到 Blender](docs/assets.md#blender)检查舵面、桨叶和起落架。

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

[性能测试说明](docs/performance.md)记录了硬件、分辨率、帧时间和显卡队列口径。极高画质按设备像素比渲染，不动态降低分辨率。打开「飞行设置 → 显示帧率」，宽屏会额外显示最近 120 帧的间隔曲线和 P95，便于观察卡顿。提交飞行模型、关卡或图形改动时，请给出机型、地图、输入模式与复现步骤，并更新相应测试。修改资源时一并更新来源和制作脚本。

## 许可

本项目采用 [GNU GPL 第三版](LICENSE)（GPL-3.0-only）。第三方代码与字体保留[各自的许可](public/NOTICE.txt)，公共领域数据和 CC0 扫描件的来源见[素材清单](docs/assets.md)。
