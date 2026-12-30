# neosplat plan v0.4.0

This plan replaces v0.3.0. The old plan is in `PLAN-v0.3.0.md`.

## Decisions

1. **Two jobs, one file.** The phone makes a fast preview and guides the capture. A PC makes the accurate splat from the same videos, with the same HTML file. On the PC, time is not important.
2. **Phone priorities, in this order:** 1. speed of the preview. 2. enough good video for the PC. The preview does not need to be accurate.
3. **PC priorities, in this order:** 1. accuracy of the splat. 2. speed.
4. More videos and more angles are acceptable. The app must tell the user what to record next.
5. Use any video, from the camera or a file. Do not use a second camera, the motion sensors or AR.
6. Use Splat.js for the features, solver, trainer and PLY export.

## Measured results on the phone

Phone: Samsung Galaxy Z Flip5 (SM-F731U1), Adreno 740 GPU, Opera Mobile 104 (Chromium 156).

| Test | Version | Result |
| --- | --- | --- |
| Probe: GPU | probe 0.0.1 | 1.56 billion blends and 133 million gradient adds each second. No loss after 30 s. |
| Probe: camera lock | probe 0.0.1 | Focus locks. Exposure lock makes the image approximately 9 times darker. White balance does not lock. |
| Probe: rear lenses | probe 0.0.1 | Main lens 24 mm equivalent, automatic focus. Ultra-wide lens 13 mm equivalent, fixed focus. |
| Fast, 100 frames | v0.1.2 | GPU lost during matching after 444 of 3,350 pairs. CPU completed. 100 of 100 cameras, 0.55 px. Training did not start (lost device). |
| Fast, 80 frames | v0.1.3 | 80 of 80 cameras, 0.27 px, 14,232 points. 8,006 steps, 75,289 splats, score 22.6 dB. Approximately 15 minutes in total. PLY saved. |
| Accurate, 80 frames | v0.1.3 | Failed: training images 166 MB, binding limit 134 MB. Corrected in v0.1.4, not tested yet. |
| SIFT, 100 frames | v0.1.2 | 19.5 s, 1,178 features for each frame |

Step times from the v0.1.5 logs, 80 frames of the same video:

| Step | Fast | Accurate |
| --- | --- | --- |
| Read the video | 17 s | 18 s |
| Prepare the frames | 7 s | 9 s |
| Find details (SIFT) | 27 s (second pass 15 s) | 74 s |
| Compare the frames (2,260 pairs) | 80 s | 750 s |
| Solve the cameras | 88 s (second trial 41 s) | 220 s |
| Training | 309 s (8,006 steps, 25.9 each second) | Stopped. Estimate 30 min. |
| Total | 8:48 | |

v0.2.0 Preview on the phone, same video, 60 frames: total 2:28 (Fast 8:48). Read 16 s, prepare 6 s, SIFT 9 s, compare 623 pairs 5 s, solve 32 s (60 of 60 cameras, 0.32 px), training 81 s (3,000 steps, 37 each second). The PLY is usable as a preview. Problem: floaters block the view from some directions.

v0.2.1 and v0.2.2 on the phone: the near-camera filter removed 0 splats at 0.25 × the median depth. Only 14 splats were nearer than 0.5 ×. The user found that the floaters are only in directions that the video did not cover. Thus the filter is not the solution. More directions in the capture are the solution (v0.3). The filter stays at 0.25 as a safety limit. At 0.75 ×, it would remove good splats (1,562 in the synthetic scene, 16,161 on the phone).

## Phases

1. **v0.1.5: measure.** Done. Add a time for each step to the log, and a "Save log" button. Add "Save video" for videos that the app recorded, so that the PC can use them. Get one log from Fast and one from Accurate on the phone.
2. **v0.2: fast preview.** Change Fast to "Preview". Make it as fast as possible on the phone. Start with the slowest step in the measured log. Options: fewer frames, smaller images, fewer training steps, a smaller focal search, find features while the video loads. Target: a preview in 3 minutes.
3. **v0.3: capture guide.** v0.3.0 does the part after the preview: a ring that shows the 8 sides and the top, yellow dots for the camera positions in the 3D view, and a text that names the sides with no frames. v0.5.1: the user found that a PC run showed only the front side for a video that covered all sides on the phone. Probable cause: the guide used the point median as the object center, and the PC solve has many more points on the background. The center now comes from the camera view directions (the point nearest to all of them), with the point median only for a forward capture. Test: a full circle with a far wall gave 36 frames on one side before, and 8 sides now. v0.3.1 does the part while recording: "Slower" shows when the live image is blurred (test with a fake camera video: blurred from 4 s to 7 s, warning from 4.6 s to 7.1 s). The original text of this phase: tell the user to move more slowly when the frames become blurred. After the preview: show the camera path around the object, and the directions that have no frames. Tell the user to record a new video for each gap. Then make the preview again with all videos.
4. **v0.4: PC run.** v0.4.0: "Accurate" is now "PC" (Standard solver, up to 300 sharp frames, 1280 px, 30,000 steps, SH degree 3, up to 1,000,000 splats). A computer selects PC first, a phone selects Preview first. "Save project" writes one ZIP file with all videos and `project.json`. "Add files" opens it. Exposure correction (`expComp` without pose optimization) was tested and not used: synthetic scene, software GPU, 2,500 steps, brightness changes of up to ±8%: test score 26.97 dB without it, 26.60 dB with it. Not measured on a real PC yet. The original text of this phase: Change Accurate to "PC". Use the Standard solver, all sharp frames, large images and many steps. Add a project file with the videos, so the PC can open all of them at once.
5. **v0.5: accurate solver (PC).** v0.5.0: done in the solver, for the PC setting only. The final solver passes solve the lens center (limit 0.5% of the image width) and one rolling-shutter readout time. The row shift comes from the camera motion between the neighbor frames of the same video (frame times from the video). `tools/ba_errors.mjs` now uses a smooth 30 s camera path with hand movement, and a rolling shutter from that motion (the old case moved each frame in a random direction). Results, synthetic data: lens center 10 px off 77% worse than ideal, corrected 0%. Rolling shutter 12 ms 54% worse, corrected 3% (solved 14.3 ms). Both errors 94% worse, corrected 5%. No errors, with the corrections: 0%. Random shake of 0.5 degrees for each frame: the correction still decreases the error by 32%. 12 known cameras (`npm run test:accuracy`): 0.043% position, 0.022 degrees, 0.10% focal, the same as or better than Standard without the corrections. Test video (software GPU): the same solve as v0.4.0 (28 of 28 cameras, 0.37 px), lens center within 1.5 px of the image center, readout time near 0. Not measured on a real video yet. The original text of this phase: Solve the lens center (`cx`, `cy`) and correct the rolling shutter, as in plan v0.3.0, phase 2.
6. **v0.6: dense depth (PC).** Move `tools/mvs.py` to WebGPU, as in plan v0.3.0, phase 3.
7. **v1.0: full app.** README and minified file.

## Rules for speed work

- Measure on the phone before and after each change. The software GPU in the test container is not similar to the phone GPU.
- A speed change to the preview must not make the PC result worse.
