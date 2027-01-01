# SoarFPV 联机对局

## 房间风场 · Room weather

[进入联机对战](https://www.soar-lab.org/SoarFPV/#online) · [风场参数](weather.md) · [服务端规则](../server/arena-game.ts)

- 房主在室外场地选择「房间风场 → 用于建房」。初次使用时沿用自己的单机气象参数，后续单独保存。房间内可以在候场、结算或对局中的 **P → 房间风场** 调整。点击「应用至全房间」才会同步。打开菜单时比赛继续，飞手自己的飞机使用中立杆量。
- 飞手可通过「查看」打开只读气象设置，拖动俯视图、剖面，预报未来的上升和下沉区。**Y** 切换本机气流显示，升降音同样独立。天气面板会接收房主更新，加入者不会把房主的天气写入自己的单机或建房设置。
- 全员共享同一套风速、吹向、湍流、风切变、地形、热气流和云层参数。风向指气流吹向。例如 270° 表示风吹向西。地形、遮挡、阵风和高度会让不同位置的实测值有所差异。室内地图无风，夜间禁用日照热气流。
- 倒计时期间气象时间停在零点。开赛后所有飞机按房间的 120 Hz 物理时钟采样，包括重生的飞机。新一局保留风场配置，气象时间随比赛重置。进行中改风不改变飞机的地速、位置、得分、重生倒计时或比赛时限。新的相对空速会立即影响飞机。固定翼竞速只在放飞和重生时按当地横风预设偏流修正角，飞手仍需自行修正后续航迹。
- Portal 由服务端保管风场，房主离开后下一位房主可继续修改。官网直连由房主浏览器运行，房主离开会关闭该房间。两个站点房间彼此独立。更新后所有飞手应刷新页面。

![房主候场时可以直接修改房间风场](images/room-host.png)

The [Node server](../server/arena.ts) and [WebRTC host worker](../src/net/room-worker.ts) both call the same [room simulation](../server/arena-game.ts). Only the current host can change weather. The server or worker checks the sender identity, validates the full numeric forecast and applies the site restrictions. It broadcasts the effective forecast immediately and includes it in every snapshot. Opening a guest chart or changing a local display setting does not send a weather command.

The host sets the 10 m reference wind. All aircraft, including respawns, use the same match time. Terrain, thermals and gusts vary across the map. Between snapshots the display extrapolates the local camera and weather by up to 75 ms. Airspeed uses ground velocity minus local air velocity. Glider energy rate comes from the simulation host. Round restarts preserve the last applied forecast and reset the weather clock. The public room protocol uses the `soarfpv-v2` signaling prefix so older clients cannot silently join with a still-air HUD.

## 官网房间 · Public website

[官网](https://www.soar-lab.org/SoarFPV/)在静态文件托管上运行。`npm run build:pages` 使用相对路径，只有选择创建或加入时才加载 [WebRTC 连接模块](../src/net/direct.ts)。[PeerJS Cloud](https://peerjs.com/docs/) 负责信令，浏览器会联系 PeerJS 默认配置中的 Google STUN 和 PeerJS TURN 服务器。直连时双方能接触到对方的网络地址，无法直连时数据可能经中继。房间不需要网站账号、摄像头或麦克风权限。不要在昵称中放敏感资料。

房主通过 [Web Worker](../src/net/room-worker.ts) 运行与 Node 服务相同的 [ArenaRoom](../server/arena-game.ts)。访客通过有序、可靠的 [RTCDataChannel](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels) 发送操纵输入。房主分配玩家编号，验证输入并广播快照。玩家只能加入自己所用版本的房间。房主可以控制本地运行环境，适合朋友间的练习，正式比赛建议用独立服务器。保持房主页在前台，关闭该页面会结束对局。官网房间不向其他玩家移交物理计算。

The static build loads networking only when you create or join. Its PeerJS Cloud signaling ID contains a random code. Player aliases and gameplay packets travel through WebRTC data channels. ICE uses Google's STUN and PeerJS TURN services. Peers may learn network addresses and a relay may carry traffic. Restrictive networks and service availability can affect connections. A worker on the host tab runs the simulation. Keep that tab in the foreground. Exiting closes the room. Use trusted peers or run an independent server for competition.

本地执行 `npm run e2e:pages` 可使用两个独立浏览器上下文和本地信令测试单人起飞、竞速、空战及离房。使用 `LIVE_ROOMS=1 npm run e2e:pages` 会通过公开信令服务和 ICE 服务器建立真实连接。

## 自建服务器 · WebSocket rooms

以下内容适用于默认的 Node 构建和内网门户。

### 接入浏览器

`src/net/client.ts` 导出 `ArenaClient`。协议类型和容量常量在 `src/net/protocol.ts`，飞行数据沿用 `src/sim/arena.ts`。建房和加入都会自动连接本站的 `/soarfpv/ws`，成功收到首帧后返回房间状态。加入只需要房间码和昵称。进入房间后，所有人按服务器返回的 `map` 和 `airframe` 加载场景与机型。

```ts
import { ArenaClient } from './net/client'
import { forecasts } from './world/weather'
import type { Sticks } from './sim/arena'

const net = new ArenaClient(undefined, true)
net.onState = (room) => updateLobbyAndScores(room)
net.onEvent = (event) => showEffect(event)
net.onError = (message) => showError(message)
net.onClose = () => returnToMenu() // 异常断线。主动 leave() 不触发。

// 二选一。连接或入房失败时 Promise 会 reject，错误也会传给 onError。
const room = await net.create({ alias, map, airframe, mode: 'race', weather: forecasts.circuit }) // 或 'battle'
// const room = await net.join(code, alias)
await loadScene(room.map, room.airframe)
net.ready()

function onWeatherButton() {
  if (net.id === net.state?.host) net.setWeather(forecasts.cumulus)
}

function onStartButton() {
  const s = net.state
  if (s && net.id === s.host && s.players.length >= 2 && (s.phase === 'lobby' || s.phase === 'result')) net.start()
}

function renderFrame(sticks: Sticks, fire: boolean) {
  net.input(sticks, fire)
  for (const player of net.state?.players ?? []) {
    const pose = net.sample(player.id) ?? player.pose
    drawAircraft(player, pose)
  }
}

// 复位按钮调用 net.reset()，退出按钮调用 net.leave()。
```

- `net.id: string` 是本机玩家 ID，`net.state: RoomState | null` 是最新完整快照，`net.me: PlayerState | undefined` 是本机玩家。状态和事件回调均可选。断开后可用同一实例重新加入，身份和成绩不保留。
- `RoomState` 包含 `code, map, airframe, mode, weather, host, round, phase, elapsed, remaining, target, winner, players`。时间单位为秒。倒计时和对局分别使用 `remaining`，对局用时为 `elapsed`。胜者 `winner` 是玩家 ID，未决或平局为 `null`。
- `players` 按名次排序，含 `id, alias, slot, pose, health, score, deaths, respawn, shield, laps, next, lastLap, bestLap, finish`。槽位 `slot` 从 0 起，适合分配颜色。血量上限 100，`respawn` 和 `shield` 为重生和保护剩余秒数。竞速的 `laps` 是已完成圈数，`next` 是下一门的下标，`lastLap, bestLap, finish` 未产生时为 `null`。目标圈数或击落数看 `target`。
- `net.sample(id)` 返回平滑后的 `Pose | undefined`，适合相机和机体渲染。远端机体在两次快照间插值。本机按线速度和机体系角速度短时外推，最多 75 毫秒，收到新状态后用 25 毫秒修正。重生、完赛和换局直接切换。计分、计时和状态判断使用原始快照。昵称作为纯文本展示。

每帧先触发 `onState`，再逐个派发该批次的 `ArenaEvent`。位置均为世界坐标，单位为米。

| 事件 `type` | 载荷                                       | 用途                                             |
| ----------- | ------------------------------------------ | ------------------------------------------------ |
| `shot`      | 射手 `id`、起终点 `from, to`、命中者 `hit` | 画曳光，未命中时 `hit` 为 `null`                 |
| `down`      | 坠机者 `id`、位置 `p`、击落者 `by`         | 爆炸与击落提示，无归属时 `by` 为 `null`          |
| `respawn`   | `id, p`                                    | 切换重生位置，重置相机跟随                       |
| `gate`      | `id, gate, laps`                           | `gate` 为刚通过的门下标，`laps` 为通过后完成圈数 |

浏览器加入时设置 `loading: true`，在 WebGPU 场景和机体准备好后发送 `ready`。房间通过 `players[].ready` 通知所有人，未加载完的队友会阻止提前倒计时。没有图形资源的测试客户端可省略 `loading`。操纵指令允许可选的布尔量 `brake`、`flaps` 和 `gearUp`（收起起落架）。ZMO 通过 `cruise` 请求固定翼巡航或垂起，快照的 `nacelle` 表示 0 至 1 的实际倾转行程。直升机可附带 `collective`，取值 −1 至 1，对应 ±14°。镜头选择和螺距曲线留在本地。显示用的电机转速、舵面、襟翼、起落架行程、总距、载荷、功率和失速状态都由服务器计算并随快照传回。

## 房间与玩法

创建房间时选定地图、机型和模式。菜单可从 `ROUND_RULES[mode]` 读取目标 `target` 和限时 `seconds`。把 6 位房间码发给同伴，输入时可忽略大小写。昵称支持 1 至 16 个字符，可用中文、字母、数字、空格、点、下划线和连字符。房间最多 8 人。房主退出后按加入顺序转交权限。对局或倒计时中只剩 1 人时回到大厅，最后一人退出立即销房。

| 阶段               | 行为                                                                |
| ------------------ | ------------------------------------------------------------------- |
| `lobby` 大厅       | 至少 2 人并且所有浏览器都完成场景加载后，由房主开局。                       |
| `countdown` 倒计时 | 3 秒内冻结空中出生位置。暂不接受加入和操纵。                        |
| `play` 对局        | 服务器开始推进飞行和计分。中途不能加入。                            |
| `result` 结算      | 冻结成绩。房主再次调用 `start()` 清分开下一局。人员变化时回到大厅。 |

### 竞速 · race

从第 0 号门开始按序通过所有门算一圈，共 3 圈，限时 600 秒。机体中心必须沿门的正方向穿过圆形开口。服务端用每个物理步的前后位置求线段与门平面的交点和通过时间，逆行、漏门、从门外绕过均不计。首次计圈从倒计时结束开始。每过一门，`score` 加 1。

首位完赛后其他人最多再飞 30 秒，全员完赛立即结算。完赛者按用时升序排名，其余人先比通过的门数，再比到下一门中心的直线距离。超时按当前排名结算。第一名成绩完全相同时平局。坠机或手动复位后等待 2 秒，在下一门前重新起飞，保留进度，计时继续。

### 空战 · battle

按住开火键沿机头方向射击，每秒 8 发，射程 160 米。服务器用射线检测最近的有效命中球，半径由场景的 `hitRadius` 决定。地形和障碍物会挡住射线和曳光。同一步内双方可互相击落。每发造成 25 点伤害，击落得 1 分。受到伤害后 5 秒内坠机或复位，分数归最近命中的对手。

坠机 2 秒后满血重生，获得 2 秒保护，主动开火会立即解除保护。先得 10 分或到达 180 秒时结算。同分时坠机少者优先，仍相同则平局。

## 服务端与部署

```ts
import { attachArena } from './arena'

const stopArena = attachArena(server, factory)
// 关服时先 stopArena()，再 server.close()。
```

`factory(map, airframe)` 对未知组合应返回 `undefined`。服务端只接管 `/soarfpv/ws` 的 WebSocket 升级，作为库使用时其他路径交给原有服务。仓库内的独立服务器关闭其余升级请求，开发模式也没有启用 Vite 热更新。用 `npm run dev` 本地开发，生产环境先 `npm run build`，再 `npm start`。局域网玩家应从同一台服务器打开网页，单独托管默认构建的前端无法提供 WebSocket 房间。

连接使用同源 `ws` 或 `wss`，必须携带与页面协议、主机名和端口匹配的浏览器 `Origin`。如由反向代理终止 TLS，请保留原始 `Host`（含非默认端口），由代理覆盖 `X-Forwarded-Proto` 并转发升级头，后端仅允许可信代理访问。以下 Nginx 片段假定已定义名为 `soarfpv` 的上游，指向同一个 Node 进程。

```nginx
location = /soarfpv/ws {
    proxy_pass http://soarfpv;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 60s;
}
```

- 房间仅存于单个进程的内存中，无账号、凭据或持久化。重启会结束所有对局。多进程随机分流会让玩家找不到同伴的房间。知道房间码的人可在开放阶段加入，房间码不提供身份认证。
- 客户端发送 JSON 文本帧，仅支持 `create, join, ready, start, weather, input, reset`。首次入房先收到 `welcome` 和玩家 ID，随后收到带完整状态和事件的 `state`。操作被拒绝时收到 `error`。油门取值 0 至 1，偏航、俯仰、横滚取值 −1 至 1，辅助和开火为布尔值。客户端每个渲染帧调用 `input`，按约 60 Hz 发包，开火状态变化时立即发送。
- `create` 可带完整的 `weather` 对象，省略时协议默认为静风。`join` 不允许携带天气。房主修改时发送 `{ type: 'weather', weather }`，字段为 `wind, windDirection, turbulence, shear, thermals, mixingHeight, cloudBase, terrainLift, mountainWave`。超限、缺项、额外字段和非数值都会被拒绝。显示和声音选项不属于网络参数。滑翔机的 `pose.vario` 表示总能量升降率，单位为 m/s。
- 服务器统一按 120 Hz 推进飞行，倒计时和对局中按 20 Hz 广播快照，大厅与结算只在变化时推送。每次事件循环最多补算 100 毫秒。出生时使用 `arena.neutral`，超过 350 毫秒没收到新输入就停火并恢复中立杆位。
- 每个进程最多 24 个房间、128 条连接。每帧上限 1024 字节，每条连接每秒补充 120 个令牌，输入消耗 1 个，其他操作消耗 12 个。过量、异常帧或发送积压超过 128 KiB 的连接会被断开。
- 每 10 秒检查连接。未入房超过 10 秒、未响应心跳超过 30 秒、房间在大厅或结算空闲超过 10 分钟时断开。客户端连接或等待首帧超过 8 秒会报错。

在仓库根目录运行 `npx tsx --test tests/arena*.test.ts tests/room-weather.test.ts tests/peer-messages.test.ts` 可单独验证房间规则和真实 WebSocket 通信。测试使用回环地址和临时端口，不需要外部服务。
