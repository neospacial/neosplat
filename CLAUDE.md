# neosplat

neosplat is one offline HTML file that makes a 3D Gaussian splat from one or more videos. The phone makes a fast preview and guides the capture. A PC makes the accurate splat from the same videos, with the same file.
Read `docs/PLAN-v0.4.0.md` before you start a phase.

## Rules

- **Privacy:** Do not write the personal information of the user in this repository. This includes the first name, the full name, the email address and all other personal details. This rule applies to code, comments, app text, plans, documents, file names, branch names, commit messages and pull requests. Write "the user" as an alternative. Before each commit, examine the changes for personal information and remove it.
- **Output:** `index.html` is a build result. Do not edit it. Edit `src/` or `vendor/splatjs/src/`, then run `npm run build`.
- **One file:** the app must operate with no network calls, no CDN and no second file. The only exception is the first page load.
- **Priorities on the phone, in this order:** 1. speed of the preview. 2. enough good video for the PC.
- **Priorities on the PC, in this order:** 1. accuracy of the splat. 2. speed.
- **Inputs:** any video, from the camera or a file, and more than one video. Do not use a second camera, the motion sensors or AR.
- **Language:** write all text in ASD-STE100 Simplified Technical English. This includes the app text, documents, commit messages and replies.
- **Version:** change it in `package.json` only. Each build also writes `dist/neosplat-v<version>.html`. Put the version in the name of all files that you give to the user.
- **Style:** black screen, yellow main button, as few words as possible. It must look like the user's neocamera app.
- **Claims:** measure before you say that a change is better. Tell the user if a test used synthetic data or the software GPU.
- **Third-party code:** keep the Splat.js MIT text and the Mediabunny notice in the built file. Record each change to the vendor code in `vendor/CHANGES.md`.

## Commands

| Command | Use | Time on a software GPU |
| --- | --- | --- |
| `npm run build` | Make `index.html` and the `dist` copy | 1 s |
| `npm run test:math` | Solver math, the lens center and rolling-shutter corrections, the capture coverage, the blur check and the project file | 10 s |
| `npm run test:bad` | Bad input files and camera recording | 20 s |
| `npm run test:app` | Two videos to a splat, 3D view and PLY file | 6 to 9 min |
| `npm run test:accuracy` | Camera error against 12 known cameras, and gradients | 3 min |
| `npm run test:train` | Sparse start against dense start | 20 min |
| `npm run serve` | Local page at http://localhost:8000 | |

Set `NEOSPLAT_GPU=1` to run a test on the real GPU in Google Chrome. It is much faster. This mode is not tested yet.

## Files

- `src/main.js`: the full app (home, camera, pipeline, 3D view, capture guide). `src/cover.js`: the sides around the object that have frames. `src/live.js`: the blur check while recording. `src/project.js`: the project file (a ZIP file with the videos). `src/index.html`: page and styles.
- `build.mjs`: puts the app, the workers and the licenses into one file.
- `vendor/splatjs/`: Splat.js, commit a84620c. Important files: `src/session.js`, `src/sfm/sfm.js`, `src/sfm/ba.js` (solver), `src/gs/init.js` (seed splats), `src/gs/trainer.js`, `src/io/video.js` (sharp frames).
- `tools/`: tests. `tools/mvs.py` is the Python prototype of dense depth.
- `out/`: test results, not in git.

## Facts that cost time to find

- Headless Chromium here cannot show a WebGPU canvas. It reads as black, even for a plain red canvas. `tools/e2e.py` renders to a texture and reads that.
- The software GPU queues steps fast but completes them slowly. Wait for `queue.onSubmittedWorkDone()` before you measure speed.
- `sfm.js` starts its workers with `new URL(..., import.meta.url)`. `build.mjs` replaces exactly 3 of these calls and stops if the number changes.
- The solver uses one focal length and one image size for all frames. The app thus rejects videos with different sizes.
- Phone Chrome needs HTTPS for the camera and WebGPU. A file opened from phone storage does not operate.
- With `lowMem: true`, the frame pixels are deleted after `seed()`. A second `seed()` needs a new `load()`.
- Useful address options: `?log` (console log and `window.__ns`), `q` (`fast` or `pc`), `steps`, `px`, `splats`, `frames`, `near`.
