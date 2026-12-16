# neosplat plan v0.3.0

This plan replaces v0.2.0. The old plan is in `plan-v0.2.0-record.md`. It contains two-camera, sensor and AR sections that are not valid now.

## Decisions

1. Use any video, from the camera or a file. Accept more than one video of the same object.
2. Use Splat.js for the features, solver, trainer and PLY export.
3. Add dense depth, a lens center correction and a rolling-shutter correction.
4. Do not use a second camera. In a simulation, two lenses at 1 m gave the same accuracy as one lens at 0.5 m.

## Measured results

All tests used synthetic images and a software GPU, unless the row says phone.

| Test | Result |
| --- | --- |
| Solver, Standard setting, 12 known cameras | 0.044% position, 0.022 degrees, 0.12% focal length |
| Solver, Quick setting | 0.072% position, 0.051 degrees, 0.27% focal length |
| Lens center 10 px wrong | Point error 0.131 mm to 0.209 mm |
| Rolling shutter 4 px | Point error 0.131 mm to 0.192 mm |
| Sparse start, 500 steps | 22.7 dB |
| Dense start, 500 steps, 8% fewer splats | 24.3 dB |
| Two overlapping videos | 54 of 54 frames connected |
| Phone GPU | 2.18 billion blends and 158 million gradient adds each second, no loss in 30 s |

We do not have a result from a real video yet. The phone model is also not known.

## Current version: v0.1.0

It records or loads videos, finds sharp frames, solves the cameras, trains, shows the 3D view and saves a PLY file.

| Setting | Image | Steps | Splats | Frames | Solver | Color |
| --- | --- | --- | --- | --- | --- | --- |
| Fast | 640 px | 8,000 | 150,000 | 100 | Quick | No view effect |
| Accurate | 960 px | 15,000 | 300,000 | 140 | Standard | First degree |

## Next phases

1. **v0.1.x: real phone test.** Get the steps each second, frames used, score and a screenshot from one real video. Correct the errors that this test finds. Set Fast and Accurate from the measured speed.
2. **v0.2: accurate solver.** Solve the lens center (`cx`, `cy`) with a weak limit near the image center. Correct the rolling shutter from the motion between frames, because the app does not use the gyroscope. Done when `tools/ba_errors.mjs` shows both error cases within 10% of the ideal case.
3. **v0.3: dense depth.** Move `tools/mvs.py` to WebGPU. Use it to make flat seed splats on the surfaces. Keep sparse points where depth fails. Done when real photos get a better score on unseen frames in the same total time.
4. **v0.4: speed.** Find features while the video loads. Target: a splat in 5 minutes on the phone.
5. **v0.5: keep the work.** Save frames, poses and the splat in browser storage. Add a project file, so a PC can continue the training.
6. **v1.0: full app.** Coverage help, README and minified file.

## Dense depth method

For each frame, use 4 near frames. Test 64 to 160 distances, at even steps of 1/distance, between limits from the sparse points. Compare small image areas with normalized correlation, and use the best 2 of the 4 frames. Keep a pixel only if 2 other frames agree within 1%. Then join the points, reduce them to one for each small cell, and calculate the surface direction from the near points.

## Open questions for the user

| Question | Default |
| --- | --- |
| Objects or rooms first? | Objects, 0.3 m to 2 m away |
| Can a PC do a longer training run? | Yes, with the same file |
| Must the page open in airplane mode after the first visit? | No. This needs a second small file |
