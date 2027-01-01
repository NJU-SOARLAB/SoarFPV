# The eight flying sites · 八图同机位对照

[Interactive comparison · 拖动对比](https://www.soar-lab.org/SoarFPV/compare.html) · [Flight gallery with instruments](flights.md) · [Models, bakes and source archive](art-pipeline.md) · [Frame times](webgpu.md)

The left column uses [12d344a](https://github.com/NJU-SOARLAB/SoarFPV/tree/12d344a694941f40e7b6ae309c05a0b9cee6405d). The right uses [2705aca](https://github.com/NJU-SOARLAB/SoarFPV/tree/2705aca7e410e4e70d9b9fdaa1f88e624f378b7c). Both run the actual WebGPU renderer with native Ultra settings at 1600 × 900, 4× MSAA and temporal anti-aliasing. The camera position, aim, field of view, airframe and sample count match across each pair. These captures stop simulation time and hide the HUD and aircraft for inspection. Click an image for the full-size view.

左列是改动前的版本，右列为本次更新。两侧像素均来自游戏引擎。画面以相同机位、相同镜头和原生分辨率绘制。相机悬停时暂停世界时间，保留时域抗锯齿的完整采样。画面只用于比较场景外观，速度见[实际计时](webgpu.md)。

| Previous | Current |
| --- | --- |
| **Hangar Zero · 零号机库** | Paint, tines, tyre tracks and light scattered from the windows |
| ![Previous warehouse](scenery/hangar-before.webp) | ![Current warehouse](scenery/hangar-after.webp) |
| **Neon Circuit · 地下三层** | Ceiling strips, reflections and light between columns |
| ![Previous garage](scenery/garage-before.webp) | ![Current garage](scenery/garage-after.webp) |
| **Green Valley · 云溪航校** | Runway markings, approach lights and canopy silhouettes |
| ![Previous training field](scenery/field-before.webp) | ![Current training field](scenery/field-after.webp) |
| **Sierra Highline · 霜落山谷** | Forest, exposed rock faces and the haze layer |
| ![Previous mountains](scenery/sierra-before.webp) | ![Current mountains](scenery/sierra-after.webp) |
| **Red Mesa · 赤岩峡谷** | Stratification, dunes and shadows on the apron |
| ![Previous canyon](scenery/canyon-before.webp) | ![Current canyon](scenery/canyon-after.webp) |
| **Tidal Reach · 离岛风场** | Waterline, hull clearance, local reflections and reefs |
| ![Previous island harbour](scenery/islands-before.webp) | ![Current island harbour](scenery/islands-after.webp) |
| **Port Meridian · 临港日落** | Crane rigging, glare behind the truss and light across the water |
| ![Previous dock](scenery/docks-before.webp) | ![Current dock](scenery/docks-after.webp) |
| **Night Grid · 星港夜航** | Street-level windows, haze and highlights in shadow |
| ![Previous city](scenery/metro-before.webp) | ![Current city](scenery/metro-after.webp) |

## Reproduce the views

Start a development server from the desired revision and run [the capture tool](../tools/capture-sites.mjs) from this release. It resolves the camera and game modules on the target server. Use a separate output directory per revision. Playwright Chromium needs a hardware WebGPU adapter.

```sh
OUTPUT=build/sites URL=http://127.0.0.1:8787/soarfpv/ node tools/capture-sites.mjs
OUTPUT=build/field node tools/capture-sites.mjs field hangar
```

For the [display checks](presentation.md), set `CHECK_CANVAS=1`. The same tool captures two control frames and a flight frame per site and reports the RGB differences.

The game loads the real scene, waits for nearby streamed data if available and renders the first exposure followed by two jitter cycles. The canvas is encoded directly to WebP. Browser codecs, devices and rasterization can affect individual pixels.
