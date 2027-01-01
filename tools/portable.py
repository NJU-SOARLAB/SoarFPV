"""Package an existing npm run build output and the editable Git project for offline use.

Run in a SoarFPV checkout. The portable launcher binds to loopback. It uses the
same production server and raw file manifest without redundant compressed variants.
"""

import base64
import hashlib
import json
import os
import subprocess
import tempfile
import zipfile
from pathlib import Path

target = Path("build/SoarFPV-Offline.zip")
target.parent.mkdir(parents=True, exist_ok=True)
revision = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
catalog = json.loads(Path("dist/catalog.json").read_text(encoding="utf-8"))
tracked = subprocess.check_output(["git", "ls-files", "-z"]).decode().strip("\0").split("\0")
client = Path("dist/client")
prefix = "SoarFPV/"
start = """import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
process.env.HOST = '127.0.0.1'
await import('./dist/server.mjs')
"""
notice = f"""SoarFPV · 本地运行 / Offline build
======================================

解压整个文件夹，安装 Node.js 22.14+ 或 24。打开终端进入本目录运行
node play.mjs

浏览器打开 http://127.0.0.1:8787/soarfpv/ 。请启用硬件加速，需要可用的 WebGPU 设备。
如果端口被占用，设置环境变量 PORT。用 Ctrl+C 退出。不需要 npm 安装或外部服务。
建议从 MICA 3 → 零号机库 → 飞行练习开始。油门归零，按 E 或 Enter 启动，按住 W 爬升，C 切换视角，P 打开菜单。
蓝牙手柄需先在操作系统配对，再在「控制器与标定」里自动识别四轴和采样。

Extract this entire folder. In a terminal with Node.js 22.14+ or Node 24, run
node play.mjs

Open http://127.0.0.1:8787/soarfpv/ in a hardware-accelerated WebGPU browser.
Use PORT for a different port. Ctrl+C stops the local service. No npm install is needed.
Try MICA 3 → Hangar Zero → Training. With throttle low press E or Enter to arm, W to lift off,
C to cycle cameras and P for the menu. Pair a controller before opening Controls & calibration.

收桨滑翔练习可打开 http://127.0.0.1:8787/soarfpv/#soaring 或 #ridge，点「配置滑翔练习」后开始飞行。
按 Y 切换气流显示，按 P 暂停后选择「风场与滑翔」。
For the sailplane visit http://127.0.0.1:8787/soarfpv/#soaring or #ridge. Choose Set up soaring and start
with idle throttle. Y toggles airflow. Press P and select Wind & soaring to change weather in flight.

联机在 http://127.0.0.1:8787/soarfpv/#online 选择室外地图，房主可在建房、候场、结算和对局菜单中设置风场。
For multiplayer open http://127.0.0.1:8787/soarfpv/#online and choose an outdoor site. The host can
apply room weather before launch and from the flight menu. Y toggles your own airflow display.

直接用浏览器打开 source/tools/review/reports.html 可对照本机与头显报告。
同一文件夹的 compare.html 可以拖动查看场景和模型对照。
For offline flight and art comparisons open source/tools/review/reports.html
or source/tools/review/compare.html in your browser.

本地启动器仅监听回环地址。局域网或公网多人部署请看官方仓库。
The launcher binds only to loopback. See the main repository for HTTPS multiplayer deployment.
All assets, the Node server and ws are local. This archive omits redundant HTTP compression sidecars.

GPL-3.0-only · LICENSE
Asset and dependency notices · dist/client/NOTICE.txt, source/docs/assets.md
Source checkout · https://github.com/NJU-SOARLAB/SoarFPV/tree/{revision}
The source directory contains the editable project. The public files are stored once, unchanged,
in dist/client. Run node restore-public.mjs to copy them into source/public. From source/ follow
README.md or README.zh-CN.md for development. Rebuilding needs npm and the development dependencies.
"""
restore = (
    """import { mkdir, copyFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { constants } from 'node:fs'
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const files = """
    + json.dumps([p[7:] for p in tracked if p.startswith("public/")], indent=2)
    + """
for (const name of files) {
  const path = resolve('source/public', name)
  await mkdir(dirname(path), { recursive: true })
  try {
    await copyFile(resolve('dist/client', name), path, constants.COPYFILE_EXCL)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
}
console.log('source/public is ready. Existing files were preserved.')
"""
)


def add_sources(archive):
    # Store each static asset just once. The restore script copies those
    # exact bytes, keeping any existing edits in the destination project.
    for path in tracked:
        name = Path(path)
        if name.is_symlink():
            raise ValueError(f"Unexpected source symlink {path}")
        if path.startswith("public/"):
            key = path.removeprefix("public/")
            if key not in catalog or (client / key).read_bytes() != name.read_bytes():
                raise ValueError(f"Run npm run build again after changing {path}")
        else:
            archive.write(name, prefix + "source/" + path)


def add_server(archive):
    for filename in ["LICENSE", "dist/server.mjs", "package.json"]:
        archive.write(filename, prefix + filename)
    for item in Path("node_modules/ws").rglob("*"):
        if item.is_file() and not item.is_symlink():
            archive.write(item, prefix + item.as_posix())
    for name, entry in catalog.items():
        if name != "index.html" and not name.startswith("assets/") and "public/" + name not in tracked:
            raise ValueError(f"Unexpected file in the client build: {name}")
        file = client / name
        data = file.read_bytes()
        digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode()[:20]
        if len(data) != entry["size"] or digest != entry["digest"]:
            raise ValueError(f"Build digest mismatch for {name}")
        entry.pop("br", None)
        entry.pop("gzip", None)
        archive.write(file, prefix + file.as_posix())
    archive.writestr(prefix + "dist/catalog.json", json.dumps(catalog, separators=(",", ":")))


with tempfile.TemporaryDirectory(dir=target.parent) as work:
    pending = Path(work) / target.name
    with zipfile.ZipFile(pending, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=3) as z:
        z.writestr(prefix + "START.txt", notice)
        z.writestr(prefix + "play.mjs", start)
        z.writestr(prefix + "restore-public.mjs", restore)
        add_sources(z)
        add_server(z)
    with zipfile.ZipFile(pending) as z:
        failure = z.testzip()
        if failure:
            raise ValueError(f"ZIP checksum failed for {failure}")
    os.replace(pending, target)
print(target, target.stat().st_size, "bytes,", len(catalog), "client files,", revision)
