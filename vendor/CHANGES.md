# Vendor code

- **Splat.js:** https://github.com/arrival-space/splat.js, commit a84620c05f210a304b2d8de1d5c9f19d3657126f, MIT license. Only `src`, `tests/unit` and `data/synthetic` are here. One unit test that needs the Splat.js app was removed.
- **Mediabunny:** `splatjs/src/vendor/mediabunny.min.mjs`, from Splat.js, MPL 2.0 license. Do not change it.

## Changes to Splat.js

`build.mjs` changes the worker start calls during the build only.

### v0.1.2: frame matching on a phone GPU

- `src/sfm/gpumatch.js`: each GPU submit does a maximum of 1,000,000,000 descriptor comparisons (`opts.work`). Before, one submit did up to 96 MB of results, approximately 3 × 10^10 comparisons. On a phone, this long task can stop the GPU. A submit that does not complete in 120 s (`opts.timeoutMs`) is stopped. If the GPU fails after some pairs, the function keeps the finished pairs and gives `results.failed`.
- `src/sfm/sfm.js`: the CPU matches only the pairs that the GPU did not complete. The CPU matching sends a progress event every 40 pairs. New options: `sfm.gpuMatchWork`, `sfm.gpuMatchTimeoutMs`.
- The match results do not change. Test: 66 of 66 pairs are identical to the old code (synthetic descriptors, software GPU).

### v0.1.3: GPU loss during the solve

- Phone test (Galaxy Z Flip5, Opera): with 1e9 comparisons in each submit, the GPU was lost after 444 of 3,350 pairs (`VK_ERROR_DEVICE_LOST`). The CPU completed the matching and the solve (100 of 100 cameras, 0.55 px). The training then used the lost device and did not start.
- `src/sfm/gpumatch.js`: the first submit does 3e7 comparisons (`opts.workStart`). Each next submit is scaled from the measured time to 100 ms (`opts.targetMs`), with a maximum of `opts.work`. The log gives the number of submits and the longest submit time.
- `src/session.js`: new `_dropLostGpu()`. Before the solve and before `seed()`, a lost device that the session owns is replaced with a new device.

### v0.1.4: training images larger than one storage binding

- Phone test (Galaxy Z Flip5, Accurate, 80 frames at 960 px): "training targets (166MB) exceed the device binding limit (134MB)".
- `src/gs/trainer.js`: the training images are split into pages. Each page holds whole images and fits in one storage binding. Each bind group that reads the images has one copy for each page. `_writeTrainUniforms(u, ci)` binds the page of camera `ci` (`_usePage`). The error now comes only if one image is larger than the binding limit, or if all images are larger than `maxBufferSize`. New option `trainer.targetPageBytes` sets a smaller page for tests.
- Test (synthetic data, software GPU): before training, the score of each of the 12 cameras is identical with 1, 4 and 12 pages. After 200 steps: 1 page 18.75 and 18.83 dB, 4 pages 18.63 and 18.70 dB (normal run-to-run variation), with the same speed.

### v0.2.0: fast phone preview

- `src/sfm/sfm.js`: new option `siftRescue: false`. It skips the second SIFT pass on feature-poor images. On the phone this pass took 14.6 s of 27 s.
- The app also uses the existing options `graph: 'walk'` and `finalTrials: 1` for the preview.

### v0.2.1: floaters near the cameras

- Phone test v0.2.0: the preview PLY is usable, but from some directions splats very near the camera block the view.
- `src/session.js`: new option `nearCull` (a fraction) and new methods `_nearCamTest()` and `cullNearCameras()`. A splat is a floater if it is in the view of a training camera, in front of it, and nearer than `nearCull` × the median depth of the solved points for that camera. At the end of training, the floaters get opacity 0 (not drawn, not in the PLY). During refine, the same test relocates them (through `trainer.hullKill`).
- Test (synthetic data, software GPU): no splat removed from the clean scene, and the score did not change (21.09 dB). With 200 floaters put in front of one camera: score 21.75 to 15.84 dB, the filter removed 200 splats, score 21.44 dB.

### v0.2.2: diagnostics

- `src/session.js`: the near-camera filter log also gives the number of live splats in view and nearer than 0.5 and 0.75 × the median depth. Phone test v0.2.1: the filter removed 0 of 59,024 splats at 0.25. Synthetic scene, software GPU: 0 at 0.5, 1,562 good splats at 0.75 (thus 0.75 is too wide).

### v0.3.0

- No change to the vendor code. The capture guide is in `src/cover.js` and `src/main.js`.

### v0.3.1

- No change to the vendor code. `src/live.js` copies the focus score of `src/io/video.js` for the live blur check.

### v0.4.0

- No change to the vendor code.
- Tested and removed: `expComp` without `camOpt` in `src/gs/trainer.js`. Synthetic scene, software GPU, 2,500 steps, brightness changes of up to ±8% on the training images: test score 26.97 dB without it, 26.60 dB with it.

### v0.5.0: lens center and rolling shutter (PC setting)

- `src/sfm/ba.js`: the global block has 7 values (was 4): log f, k1, k2, log aspect, cx, cy and a rolling-shutter readout time. New options `refinePP`, `ppCenter`, `ppSigma` (weak limit of the lens center near the image center) and `refineRS`, `rsSigma`, `rsStart`, `rsMaxDt`. The problem takes `camTime` (seconds) and `camSeq` (video id). The camera motion for the rolling shutter comes from the neighbor frames at the current poses (`motionNeighbors()`, `rotLog()`). With the options off, the result is the same as before (`tools/ba_errors.mjs`, old cases: same values).
- `src/sfm/sfm.js`: `runGlobalBA` uses the new options in the passes named "pass" and "final" (not the interim passes, not for rigs or locked intrinsics) when `sfmOpts.refinePP` / `sfmOpts.refineRS` are set. `sfmOpts.frameTime` (frame name → { t, seq }) gives the frame times. The solved lens center goes to all cameras (K) and to the result (`cxFeat`, `cyFeat`, `rollingShutter`). `sfmOpts.ppSigma` is a fraction of the image width.
- `src/session.js`: `undistortFrames` uses the solved lens center (`recon.cxFeat`, `recon.cyFeat`) when it has one.

### v0.5.1

- No change to the vendor code. The capture guide (`src/cover.js`) finds the object center from the camera view directions.
