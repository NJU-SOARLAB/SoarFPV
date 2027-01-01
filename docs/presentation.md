# Browser presentation

[All runs and pixel comparisons](benchmark-presentation.json) · [Scenery and render passes](webgpu.md) · [Headsets](xr-entry.md) · [Source](../src/view/gpu.ts)

On the test host, the eight sites completed **50.76–61.14 FPS at 1440p** and **30.99–35.16 FPS at 4K**. The per-site median change was +11.8% at 1440p and +3.4% at 4K. Both resolutions remain below the 120 FPS target.

The final flight pass covers the monitor and writes alpha one. All scene copies and history samples use internal targets. When the browser exposes the expected [canvas configuration](https://developer.mozilla.org/en-US/docs/Web/API/GPUCanvasContext/getConfiguration), the game now requests a [render attachment](https://developer.mozilla.org/en-US/docs/Web/API/GPUCanvasContext/configure) for the display and uses the alpha written by the shader. The previous setting also allowed an explicit GPU copy from the display texture and asked the browser to force opacity. The transparent hangar, 2D instruments and the headset’s own targets keep their separate configurations.

No render scale, sample count, texture level or visual effect was changed between the [control](https://github.com/NJU-SOARLAB/SoarFPV/tree/5ed8f10663aebdf9aaf2084ad3e389ded1776f52) and [flight build](https://github.com/NJU-SOARLAB/SoarFPV/tree/2984af27682105c638c2730048591ea3c9e98e0d). Each run recorded the actual configuration as well as the measured draw times. Browser behaviour and driver interoperability vary. This change can affect compositor and scheduling costs even if the main GPU scene time stays similar.

## Measurement

Linux x86-64, Chromium 156.0.8078.4, hardware Vulkan, NVIDIA RTX5880-Ada-24Q virtual GPU, driver 570.172.18. The [desktop protocol](webgpu.md#reproduce) used 60 warm-up frames and 210 measured submissions, including the final WebGPU queue drain. There were 53 timestamp samples in every run. The builds ran consecutively for each site and resolution. We reversed their order between resolutions and alternated the resolution order between sites. Each cell represents one run. Wall time includes browser scheduling. No monitor scanout time was measured.

Native Ultra, DPR 1, 4× MSAA, TAA, 2048-square shadows, 180°/s FPV roll, 18% shutter and HUD. The two main timing columns report median synchronous frame work and the median GPU timestamp span. The P95 column measures submission intervals with scheduler variation and waits. Memory is the current build's peak renderer estimate. It excludes driver memory and browser surfaces.

### 2560 × 1440

| Site | FPS before → after | Change | P95 interval, ms | P50 CPU, ms | P50 GPU, ms | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hangar Zero | 53.92 → 60.37 | +12.0% | 37.00 → 21.20 | 2.30 → 2.20 | 4.80 → 5.09 | 438 |
| Green Valley | 52.58 → 58.67 | +11.6% | 29.10 → 22.80 | 2.90 → 3.00 | 4.66 → 4.59 | 716 |
| Neon Circuit | 55.84 → 61.14 | +9.5% | 21.20 → 21.00 | 1.70 → 1.70 | 4.14 → 3.93 | 222 |
| Sierra Highline | 50.74 → 57.96 | +14.2% | 37.60 → 23.00 | 2.90 → 3.10 | 4.88 → 4.79 | 716 |
| Port Meridian | 52.47 → 59.49 | +13.4% | 37.00 → 21.30 | 2.30 → 2.20 | 4.41 → 4.40 | 485 |
| Tidal Reach | 51.75 → 53.32 | +3.0% | 37.00 → 37.30 | 3.00 → 3.10 | 4.30 → 4.62 | 631 |
| Red Mesa | 51.79 → 50.76 | -2.0% | 37.40 → 38.30 | 2.70 → 2.70 | 4.65 → 4.49 | 619 |
| Night Grid | 48.75 → 54.86 | +12.5% | 38.00 → 23.20 | 2.70 → 2.60 | 4.77 → 4.87 | 425 |

### 3840 × 2160

| Site | FPS before → after | Change | P95 interval, ms | P50 CPU, ms | P50 GPU, ms | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hangar Zero | 32.55 → 33.75 | +3.7% | 45.40 → 43.80 | 2.60 → 2.60 | 9.78 → 9.59 | 711 |
| Green Valley | 33.04 → 34.08 | +3.1% | 44.90 → 44.40 | 3.40 → 3.50 | 9.83 → 8.87 | 893 |
| Neon Circuit | 33.67 → 34.41 | +2.2% | 44.80 → 44.30 | 1.90 → 1.90 | 9.55 → 9.58 | 399 |
| Sierra Highline | 32.29 → 34.37 | +6.4% | 46.70 → 44.20 | 3.30 → 3.40 | 9.00 → 8.90 | 893 |
| Port Meridian | 33.16 → 35.16 | +6.0% | 45.70 → 44.00 | 2.60 → 2.60 | 10.12 → 8.58 | 663 |
| Tidal Reach | 31.23 → 32.19 | +3.1% | 46.50 → 45.90 | 3.40 → 3.40 | 9.37 → 8.19 | 809 |
| Red Mesa | 30.38 → 30.99 | +2.0% | 51.40 → 60.20 | 2.90 → 3.00 | 12.70 → 9.45 | 797 |
| Night Grid | 31.59 → 33.41 | +5.8% | 45.80 → 44.70 | 2.90 → 2.90 | 11.98 → 8.55 | 609 |

## Red Mesa repeats

In the survey above the 1440p run was 2.0% slower. At 4K the P95 submission interval rose from 51.4 to 60.2 ms. We ran two more pairs at each resolution, using 600 submissions and 150 GPU samples per run. We reversed the order of the two builds and the two resolutions between rounds. The previous build ran first at 4K in round 1 and at 1440p in round 2. The original table and site medians exclude these repeats.

| Resolution | Round | FPS before → after | Change | P95 interval, ms | P95 GPU, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4K | 1 | 31.29 → 30.05 | -4.0% | 46.0 → 61.6 | 17.17 → 17.62 |
| 1440p | 1 | 46.25 → 48.91 | +5.8% | 38.5 → 38.2 | 8.23 → 7.92 |
| 1440p | 2 | 50.41 → 55.85 | +10.8% | 37.9 → 22.0 | 7.28 → 7.35 |
| 4K | 2 | 32.46 → 32.74 | +0.9% | 46.0 → 46.0 | 17.17 → 16.34 |

The longer 1440p runs both gained throughput. At 4K, one repeat lost throughput and showed the same long intervals as the survey. The other was nearly even. The GPU timestamps alone do not account for the difference in submission intervals. These runs show substantial variation on this host. They do not establish a consistent gain at 4K in Red Mesa.

## Image checks

We compared frame 17 from the [fixed cameras](../tools/capture-sites.mjs) after pinning the sensor clock, with the aircraft and HUD hidden. The original and updated variants used fresh browser pages. Both exported WebP successfully. The measurements use raw RGBA8 readback before encoding. All alpha samples were 255. Across eight native Ultra views, three FSR settings, native FXAA and a second 4K field view, seven of 72,162,000 colour components differed by 1/255. No component differed by more. Repeating three control views without changing the configuration also showed two one-level differences over 33,523,200 components. This bounds the observed change for the tested frames.

Start a dev server with `npm run dev`, then run the checks in a second terminal. The capture tool writes a JSON file for each case with the actual attachment settings, digests and differences. It also renders a second control for each site. Output verification requires a recent Chromium with WebGPU and `GPUCanvasContext.getConfiguration`.

```sh
export CHECK_CANVAS=1
node tools/capture-sites.mjs
WIDTH=3840 HEIGHT=2160 node tools/capture-sites.mjs field
UPSCALE=fsr77 node tools/capture-sites.mjs field
QUALITY=medium UPSCALE=fsr67 node tools/capture-sites.mjs docks
QUALITY=low node tools/capture-sites.mjs garage
QUALITY=low UPSCALE=fsr50 node tools/capture-sites.mjs metro
```

The earlier [paired views](scenery.md) and [offscreen throughput](webgpu.md) remain keyed to their original revisions. The on-screen measurements on this page apply specifically to the final colour surface.
