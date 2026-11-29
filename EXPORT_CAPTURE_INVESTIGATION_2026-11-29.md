# 4K export investigation — 2026-11-29

## Goal

Speed up `Whatever - s1.mp4` while retaining 3840 × 2160, 60 fps, lossless frame capture, quality-18 H.264 output, and unchanged visual/audio content. The live export was not interrupted. Two earlier completed copies of this 61.048125-second video were byte-for-byte identical (SHA-256 `c8f5bbd387948e5fc03863c33a149fd66b51157cb3a1c667217d6154e2a9fb19`).

## Measured bottleneck

A read-only copy of the saved workspace was rendered for its first 2 seconds (120 frames) at the same 4K/60 automatic settings. The existing path took **25.21 s**, selected Intel D3D11 graphics and Quick Sync H.264, and used two workers. Direct RGBA capture fell back because the scene needs browser compositing; the completed path used PNG screenshots. Worker-summed timing was 28.17 s for capture/transfer and 8.22 s for seek/drawing; those sums overlap and must not be added to the 25.21-second wall time. The exporter identified **frame capture / transfer** as the bottleneck.

The scene has one timeline with an original visual and three continuations. It uses Three.js/WebGL with HTML typography over the canvas. The parent document uses iframes to select the active continuation. The current direct-canvas eligibility check rejects this composited layout, so the isolated Rust solid-color prototype cannot accelerate it.

## First-export experiments

All trials used the same two-second 4K/60 source and quality settings, ran sequentially, and disabled caching. They are individual trials, not statistical guarantees.

- Existing CDP PNG screenshot path, two workers: **25.21 s**.
- Playwright's standard PNG screenshot path, two workers: **40.71 s**. Its decoded video matched the reference exactly, but it was slower.
- Existing CDP PNG path, one worker: **26.94 s**.
- Existing CDP PNG path, three workers: **26.67 s**.
- CDP capture limited to the viewport: **28.30 s**.
- CDP capture from the view rather than the surface: failed with `Unable to capture screenshot`.

No tested screenshot or worker setting improved the first export. The experimental CDP settings were removed; the production PNG capture path and two-worker default remain as before. These results focus the next first-export work on a new lossless compositor capture method or a carefully validated hybrid renderer, not a settings toggle.

Local evidence (ignored by Git): `test-results/current-export-profile*.json` and the associated MP4 files. The temporary profiling script is `test-results/profile-current-export.mts`.

## Exact completed-video reuse

The exporter now checks the SHA-256-validated completed-video cache automatically for deterministic, offline, seek-based MP4/MKV/WebM exports. Frame caching remains opt-in because filling it can slow a cold export. A verified cache hit copies the exact previous encoded file, so video and audio bytes are unchanged. Cache keys still include the source document, audio, output settings, browser/graphics/font/FFmpeg environment, capture mode, and encoder settings. The existing 512 MiB/7-day completed-video cache limit remains in place. A cached browser-composited output is checked before retrying a previously unsupported direct-capture path.

On the actual four-part project, the two-second cold cache-fill export took **24.09 s**. A warm hit before the fallback-lookup improvement took **2.53 s**. After that improvement, the warm hit took **0.88 s**. All three MP4 files have the same SHA-256: `290781d0165282b719da4a1fa1e262db546741c981a18f277c8363dc679013aa`. This result applies to an identical repeat export after a cache entry has been created; the first full-length export remains slow.

Validation: `npx vitest run tests/export-improvements.test.ts` passed 4 tests, including automatic byte-for-byte reuse and compositing fallback reuse. `npm run build` passed. The local app server was not running when this investigation ended, so the next server launch will load the rebuilt code.

## Subsequent iframe seek improvement

The browser path now caches Playwright iframe element handles while continuing to read each iframe's current visibility and `data-start` on every frame. This removes repeated frame-to-element lookup without assuming that scene visibility or start offsets are constant. On the same 120-frame 4K/60 `Whatever` sample, an earlier baseline took 25.21 s (8.22 s worker-summed seek time); the revised run took 20.58 s (4.20 s worker-summed seek time). These are individual runs and do not establish a guaranteed 18% speedup. The two MP4s were byte-identical with SHA-256 `290781d0165282b719da4a1fa1e262db546741c981a18f277c8363dc679013aa`. Capture/transfer still dominated at 25.49 s worker-summed, overlapping the wall time. The revised run's evidence is `test-results/current-export-profile-cached-element.json` and its MP4. TypeScript checking and the 4 targeted export tests passed.

This improvement uses the browser renderer. The Rust/wgpu probe remains limited to a solid-color fixture and cannot render this project's Three.js, canvas textures, HTML text, and nested iframe composition. A native backend needs feature coverage and frame-by-frame visual validation before it can serve this project without quality changes.

## Lossless compositor capture follow-up

On six actual 4K frames, Chromium's quality-100 WebP screenshots decoded to the same RGBA pixel hashes as PNG, but each WebP capture took roughly 450–510 ms versus 145–180 ms for the existing fast PNG capture. PNG without `optimizeForSpeed` also decoded identically but took roughly 266–290 ms. Neither encoding is suitable for faster exports.

The successful change avoids Chromium's explicit screenshot clip when the requested output exactly equals the browser viewport. Unlike the earlier "viewport-only" experiment, this request **omits the clip parameter entirely**. On six representative 4K frames, clipped and whole-viewport PNG files were byte-identical; whole-viewport capture calls took roughly 89–112 ms versus 145–221 ms with the clip. Scaled or oversized exports retain the existing explicit bounds.

An end-to-end 120-frame test of the saved scene took 19.36 s and 18.81 s on two whole-viewport runs. A same-code clipped run between them took 22.64 s. All three complete MP4s were byte-identical with SHA-256 `290781d0165282b719da4a1fa1e262db546741c981a18f277c8363dc679013aa`. The measured improvement is for this 2-second sample on this machine, not a promise for every scene or the whole 61-second job. Evidence: `test-results/current-export-profile-{native-viewport,native-viewport-repeat,matched-clipped}.json` and MP4 files; exploratory screenshot files and `test-results/probe-webp-capture.mts` are ignored local artifacts.

The exporter also skips the single-canvas trial for visual continuations or explicit iframes, because those require browser compositing. This avoids a known failed attempt but was not independently shown to reduce wall time amid run-to-run capture variation. The browser renderer and existing quality settings remain in use. TypeScript checking and 12 targeted export tests passed.

## Full-scene follow-up and compositor stream gate

The subsequent live export was observed at 179/3663 and 302/3663 frames 16.36 seconds apart, or 7.52 frames/s during that window. The export later disappeared from the app without a new completed file in `.framescript/exports`; no final diagnostics for that job are available. Its worker had started after the rebuilt worker file was written, so the capture changes were available to that run. Do not infer a full-project speedup from the short benchmark.

A read-only 30-frame sequence sample was taken 0.5 seconds into each of the four visual parts using the same 4K browser capture path. The four wall times were 7.46, 6.52, 8.06, and 6.36 seconds, respectively. Worker-summed capture times were 7.42, 6.53, 8.70, and 6.49 seconds; worker-summed seek times were 1.06, 0.86, 1.52, and 0.89 seconds. These sums overlap across two workers. Capture/transfer was the reported bottleneck in all four parts; the third part was the slowest sample. Evidence: `test-results/current-export-segments.json` and `test-results/profile-current-segments.mts` (ignored local files).

Chromium `Page.startScreencast` was prototyped as a compositor-driven PNG stream. With `sendLastFrame: true`, it returned stale frames. With that setting disabled, a 30-frame sample in the first part and a 30-frame sample in the third part matched all corresponding screenshot PNG bytes, but a 120-frame sample crossing the first continuation boundary had four mismatched frames. Waiting for a `requestAnimationFrame` did not fix the synchronization: a repeat had 18 mismatches. The stream is therefore **not eligible for production** under the exact-output quality gate. The useful uncontended 30-frame stream sample took 3.93 s versus 5.41 s for screenshots, but that speed result cannot justify routing an export through a path that shifts frames. Evidence: ignored `test-results/compare-screencast.mts` and `test-results/screencast-compare-*.json`.

The remaining architectural work is a compositor-to-encoder path with a deterministic per-frame acknowledgment, or a native renderer that implements and validates this project's actual scene features. The project audit found four parts with approximately 350 KB of JavaScript using Three.js custom shaders, instanced meshes, lighting, blending, geometry, and HTML overlays. The current Rust solid-color fixture cannot render these features.

Chromium's `Page.startScreenRecording` was also tested as a no-PNG path. During 60 explicit seeks spanning one animation second, it recorded 77 AV1 frames over 5.19 wall seconds at an average 14.84 fps. It follows real time rather than the requested frame timestamps, changes the codec, and cannot be substituted for the deterministic 60-frame MP4 export. A D3D12 ANGLE trial fell back to SwiftShader and took 63.00 seconds for the 120-frame slice, versus about 19 seconds on the existing Intel D3D11 path; its output bytes differed. Both trials were rejected and no production route was changed. Evidence: ignored `test-results/probe-screen-recording.mts`, `test-results/screen-recording-probe.bin`, and `test-results/current-export-profile-d3d12.json`.

## Completed cold 4K/60 investigation

The saved `Whatever` workspace was exported in full twice with caching disabled, 3840 × 2160, 60 fps, 3,663 frames, lossless PNG capture, the same quality-18 Quick Sync H.264 setting, and included audio. These are individual measurements on the local Intel UHD 730 machine, not a guarantee for every project or machine.

| Route | Full export wall time | Capture time, summed across workers | Output SHA-256 |
| --- | ---: | ---: | --- |
| One Chromium process, two pages (baseline) | 634.00 s (10m34s) | 1,039.06 s | `c8f5bbd387948e5fc03863c33a149fd66b51157cb3a1c667217d6154e2a9fb19` |
| Two Chromium processes, one page each | 455.70 s (7m36s) | 817.64 s | `c8f5bbd387948e5fc03863c33a149fd66b51157cb3a1c667217d6154e2a9fb19` |

The two-process full export was **178.30 s / 28.1% faster** and byte-for-byte identical to both this baseline and the older complete reference. Both runs reported 3,663 frames and the same Intel D3D11 graphics path and Quick Sync encoder. Worker-summed capture times overlap and are not wall times. Evidence: `test-results/full-export-profile-1795939476852/` and `test-results/full-export-2-browsers-1795953804852/` (ignored by Git). The independent decoded comparison found exactly 3,663 frames in each file, identical frame metadata, identical audio PCM, and **zero changed video frames** (`scripts/compare-export-frames.ts`). The baseline decoded at 3840 × 2160, 60 fps, with 48 kHz mono AAC.

The previously vanished live job remains unexplained. The server process survived, retention did not remove an active or fresh export, and there were no Windows System 4101 display-reset or Application Error 1000/1001 events in the relevant window. The two complete diagnostic exports demonstrate that the current pipeline can finish this project, but do not establish why the app job disappeared. Export failures are currently only published over the live event stream, so a disconnected client can lose the reason.

### Where the time goes

Sixty consecutive frames were sampled around 25%, 50%, and 75% of every visual part. The slowest window was part 1 at 75%: 20.66 s wall, 13.44 s for full-frame captures, 5.19 s for 16 × 16 captures after the same seeks, and 223.5 MB of PNG data. Another heavy window, part 2 at 50%, took 20.03 s and produced 238.8 MB of PNG data. Lighter windows took roughly 10–13 s. Seek work was around 1.8–2.3 s per 60 frames. A diagnostic `gl.finish()` measured less than 1.2 ms total per window, including a repeated slow-window probe with a live WebGL context on all 60 frames. This does not mean GPU rendering is free: the CDP trace contained substantial WebGL work, and `gl.finish()` is not a complete measure of compositor work.

The slowest-window CDP trace had no data loss. It contained roughly 4.83 s of nested GPU-process WebGL events, 0.73 s in copy-result send events, and 0.17 s in GPU copy-output events over 20.59 s wall. These event durations overlap and should not be added. The evidence supports capture/transport and content-dependent compositor work as costs; it does not isolate a single serialization point. During the one-browser full run, descendant GPU 3D engine counters averaged about 50.8% across 162 samples with about 2.93 GB mean shared GPU memory. During an early 120-sample segment of the two-browser run, those counters averaged about 62.9% and 4.44 GB. Process-engine percentages are not whole-GPU saturation measurements. Evidence: `test-results/scene-segment-profile-*/`, the trace summary script, and each full-export folder's hardware samples.

### Candidate gates and use

The 120-frame opening trial took 20.30 s with one browser/two pages, 15.72 s with two browsers, and 14.95 s with three browsers. All opening files matched the reference SHA. A 120-frame window crossing the first continuation boundary took 16.09 s, 13.01 s, and 13.26 s respectively. **Three browsers failed the boundary gate:** 50 of 120 decoded video frames changed, while audio matched. Two browsers matched the boundary MP4 byte-for-byte and subsequently matched the entire full export byte-for-byte. The three-browser route is rejected. Omitting the identity body transform matched output in these short trials but gave no material speed improvement, so it remains off.

The separate-browser implementation is behind `RenderTuning.browserProcesses`, defaulting to one process. The app export worker accepts `FRAMESCRIPT_EXPORT_BROWSER_PROCESSES=2` as an explicit opt-in. Set that environment variable **before starting the server** to use the validated two-process route; omit it to retain the established one-process route. It is validated for this saved project and local graphics environment, not guaranteed to improve or preserve exact output for other projects or machines. The completed-video cache keys distinguish the two routes. The Rust/wgpu solid-color prototype remains disconnected from this real project.

From PowerShell, stop the current development server, then start the opt-in route with `$env:FRAMESCRIPT_EXPORT_BROWSER_PROCESSES='2'; npm run dev`. That setting applies only to that PowerShell session and child processes. An already running server does not pick it up.

The additional browser is launched after the completed-video cache lookup, so a warm cache hit does not pay its startup cost. After that small lifecycle change, a repeated 120-frame boundary trial remained byte-identical: 17.78 s with one browser and 13.34 s with two. The original multi-browser benchmark script mistakenly counted audio packet hashes along with video frame hashes in its first stored `frameCount` field; its MP4 SHA results were unaffected. The script now selects the video stream explicitly, and the repeat correctly reports 120 video frames.

The Chromium `IsolateSandboxedIframes` feature name was found in the installed binary. Repeating the 120-frame boundary screencast comparison with that feature disabled left **one mismatched frame**, so this flag does not meet the quality gate and screencast remains excluded. The diagnostic per-scene document probe compared 18 timestamps; three PNGs differed. Their decoded RGBA hashes also differed, so removing iframe composition is likewise excluded without further scene-specific fixes. Evidence: `test-results/screencast-compare-*.json` and `test-results/flat-scene-probe-1795954434749/` (ignored by Git).
