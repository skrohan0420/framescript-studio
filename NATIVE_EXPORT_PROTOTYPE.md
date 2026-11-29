# Native export experiment — 2026-11-29

## Objective and status

Find a faster 4K/60 export path without reducing frame rate, resolution, effects, or final video quality. This is an isolated benchmark prototype. The application's export button still uses the established browser renderer; no project format or production export behavior was changed.

The prototype renders an offscreen 3840 × 2160 RGBA texture with Rust and wgpu on the Intel UHD 730. It reads each frame into a bounded CPU buffer, pipes raw RGBA to the same FFmpeg Quick Sync H.264 settings used by the current exporter (quality 20), and verifies the video. It does **not** claim GPU-to-encoder zero-copy transfer.

## Controlled experiment

The fixture is a full-frame, opaque RGB color that changes deterministically every frame. The browser renders it on a 2D canvas; wgpu clears an offscreen texture to the same integer RGB values. Both paths use 60 fps, 4K, one render worker, lossless RGBA capture, `h264_qsv`, quality 20, and the Intel UHD 730. The browser path uses hardware graphics explicitly to avoid comparing the GPU prototype against SwiftShader. Audio and caches are absent.

| Run | Browser export | Native export plus verification | Decoded frame differences |
| --- | ---: | ---: | ---: |
| 120 frames (2 seconds) | 14.134 s | 3.172 s | 0 / 120 |
| 600 frames (10 seconds) | 67.494 s | 13.746 s | 0 / 600 |

The 10-second controlled run is **4.91× faster** on the reported wall-time measure. It is one run per duration on this machine, not a general speed guarantee. In the 600-frame browser run, capture/transfer consumed 59.701 seconds; the native run spent 5.515 seconds on drawing and GPU readback and 6.775 seconds writing frames to FFmpeg. The extra post-run `framemd5` checks are excluded from both timings; the native timing includes a full decode verification to match the browser export's verification stage. The browser exporter also performs a hardware-encoder availability probe, while the native command assumes QSV is available; that small setup difference is included in the reported wall times.

Quality gate: both videos decoded to exactly 600 frames at 3840 × 2160 with a 1/60 time base. Their ordered decoded-frame records have the same SHA-256, `1013da176a522bcfe5515dab93ac87f56e41d3c5c31d9d333e419242af32a791`. The 120-frame run also matched on every decoded frame. This proves equal final output **for this fixture**; it does not establish parity for text, gradients, antialiasing, CSS, Three.js, audio, or a complete user project.

Evidence is in the ignored local directories `test-results/native-export-probe/1795929872102/` (120 frames, hardware graphics) and `test-results/native-export-probe/1795929900373/` (600 frames). Each contains both MP4s, per-frame records, and `results.json`. The earlier 120-frame automatic-graphics probe is in `1795929822064/`; it used browser SwiftShader and is excluded from the hardware-matched result.

A later 120-frame hardware-graphics rerun took 22.043 seconds in the browser and 5.126 seconds natively including verification (4.30×). All 120 decoded frames again matched exactly. Both paths were slower than the first 120-frame run, illustrating why a few synthetic runs cannot predict the performance of an arbitrary user scene. Evidence: `test-results/native-export-probe/1795930407440/`.

## How to reproduce

On Windows, install a Rust GNU toolchain and a compatible MinGW GCC linker. Build the prototype:

```powershell
$env:CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER = 'x86_64-w64-mingw32-gcc'
cd experiments/native-export-probe
cargo +stable-x86_64-pc-windows-gnu build --release --target x86_64-pc-windows-gnu
cd ../..
npx tsx scripts/benchmark-native-probe.ts 600 hardware
```

`x86_64-w64-mingw32-gcc` must be on `PATH`. The benchmark writes new timestamped results under `test-results/native-export-probe/` and fails if it cannot use the expected RGBA/QSV path, if frame count or dimensions change, or if video decoding fails. It records decoded frame differences; quality passes only when that count is zero. The main Rust source is `experiments/native-export-probe/src/main.rs`.

## Decision and next gate

This result justifies continuing the prototype, **not** shipping a replacement renderer. The current project format accepts arbitrary HTML, CSS, and JavaScript, while this prototype implements only a deterministic color frame. A useful native backend needs a structured scene model and an explicit browser fallback for existing unsupported scenes.

A compatibility audit of the saved 4K Three.js timeline confirms the gap. That scene generates textures with the browser's 2D canvas, creates thousands of Three.js points, meshes, and sprites, uses additive and normal blending, animates camera paths and materials, and depends on the existing browser/Three.js rasterization. The prototype currently supports none of those operations. Routing that timeline through it would replace the requested visuals with a color frame, so the production selector must reject it. Even a new native 3D implementation can produce different antialiasing, color, and blending pixels; matching the browser output requires explicit validation.

The user's current `Whatever` workspace was inspected read-only on 2026-11-29. It is 3840 × 2160 at 60 fps for 61.048125 seconds (3,663 output frames), with one scene plus three visual continuations. The first segment uses Three.js on a WebGL canvas and places HTML typography and indicators above it. The export's direct-canvas eligibility check rejects extra DOM elements that require browser compositing, so the native solid-color probe cannot accelerate this export, and the existing direct WebGL capture path is ineligible for at least the first segment. The current running export was left untouched. Actual per-job capture mode and bottleneck can be confirmed from **Render details** after it completes; this paragraph is a source audit, not a measured timing for that job.

The next gate is a representative animated scene with actual shapes, text, gradients, and 3D effects from FrameScript Studio. Compare the complete video, including audio and visual samples at scene boundaries, at the same 4K/60 and quality settings. If the native output differs, treat it as a quality failure rather than accepting a faster but degraded export. Only after that gate should the native path be considered for the export UI. The existing real Three.js baseline is documented in `EXPORT_BENCHMARK_4K60_2026-11-03.md`: 2,074 frames in 309.38 seconds, with capture/transfer the largest cost.
