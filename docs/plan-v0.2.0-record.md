# neosplat: design and test plan v0.2.0

Dec 15, 2026 · the user

## Decisions

The app uses one camera, and it uses the Splat.js solver and trainer as its base. Accuracy of the splat is the first priority, and speed is the second. "neosplat" is a working name.

**Input decision, December 15, 2026:** the app uses any video, from the camera or from a file, and it accepts more than one video of the same object. It does not use a second camera, the motion sensors or the AR camera. This decision replaces all the text below that uses those inputs. The rolling-shutter correction must use the motion between frames instead of the gyroscope.

**Phone GPU result:** 2.18 billion splat blends and 158 million gradient adds each second, with no speed loss after 30 seconds. The phone can train a splat.

1. **Use the main rear camera only.** With the same number of images, one lens at 0.5 m was as accurate as two lenses at 1 m in our simulation.
2. **Use the Splat.js solver and trainer.** Its solver found the known test cameras with a position error of 0.04% of the distance. Its training gradients agree with numeric checks.
3. **Add dense depth before the training.** In our test, 350 steps from dense depth gave a better score than 500 steps from sparse points.
4. **Correct two phone errors that Splat.js does not correct.** These are the lens center and the rolling shutter. Each one increased the point error by about 50% in our test.
5. **Use AR poses only as a start value.** The solver must always correct them, because accuracy is more important than time.
6. **Save each capture as a dataset file.** The same HTML file opens it on a PC for a longer, better training run.

The target for the phone is a usable splat less than 5 minutes after the capture stops. [PocketGS](https://arxiv.org/html/2601.17354) shows that this is possible in a native iPhone 15 app. We do not know yet if a browser on your phone can do it.

## What two lenses and the motion sensors give

A 300 mm walk gives depth about 15 times more accurate than the two lenses give at one moment. Depth error increases with the square of the distance and decreases with the baseline.

```latex
\sigma_z = \frac{z^2}{b}\sqrt{\left(\frac{\sigma_{px}}{f_1}\right)^2 + \left(\frac{\sigma_{px}}{f_2}\right)^2}
```

Here *z* is distance, *b* is the space between the two views, and *f* is focal length in pixels. The table uses a 24 mm wide lens, a 72 mm telephoto lens, 1920 px frames and a 0.5 px match error. Your lens data will replace these values.

| Pair of views | Error at 0.5 m | Error at 1 m | Error at 2 m | Error at 3 m |
| --- | --- | --- | --- | --- |
| Two lenses, 15 mm apart | 7 mm | 27 mm | 110 mm | 247 mm |
| Wide lens, phone moves 100 mm | 1.4 mm | 5.5 mm | 22 mm | 50 mm |
| Wide lens, phone moves 300 mm | 0.5 mm | 1.8 mm | 7 mm | 17 mm |

### What the different focal lengths do

Different focal lengths do not give depth. Two lenses at the same point see the same rays, and the telephoto image is only a crop with more pixels. The space between the lenses gives the depth.

The telephoto lens gives about 3 times more pixels on each millimeter of the object. A wide lens at one third of the distance gives the same detail.

### Simulation result: one lens or two

Two lenses help only when you cannot move nearer. The simulation calculates the best possible point error for an object 0.4 m wide, with a 0.3 px match error.

| Capture | Images | Median point error |
| --- | --- | --- |
| One lens at 1 m | 100 | 0.139 mm |
| One lens at 0.5 m | 100 | 0.067 mm |
| Two lenses at 1 m, 50 moments | 100 | 0.063 mm |
| One lens at 1 m | 200 | 0.094 mm |
| One lens at 0.5 m | 200 | 0.046 mm |
| Two lenses at 1 m, 100 moments | 200 | 0.044 mm |

The result did not change when the lens distance was unknown. Thus the fixed distance between the lenses gives size, but not a better shape. The size error was about 1.4%, even with a lens distance known to 0.2 mm.

The simulation does not include blur, focus limits or time differences between the lenses. Those effects make two lenses worse, not better.

### What the known lens distance gives

- **Real scale.** Structure from motion alone does not know the size of the scene. The known distance gives that size.
- **Fewer unknowns.** One pose describes both lenses. For 150 moments, the pose solver has 916 unknowns, not 1,816. A dense solve then needs about 8 times less work.
- **Fast matches.** The app searches for a match along one line, not across the full image.

The lens angle must be accurate. An angle error of 0.05° between the lenses gives a scale error of about 6% at 1 m. The solver must thus correct the angle itself. Optical stabilization also moves the lens, so the solver permits a small image shift for each frame.

### What the motion sensors give

| Sensor data | Use | Do not use it for |
| --- | --- | --- |
| Gyroscope | Rotation between frames, rolling-shutter correction, blur warning | Rotation for a full capture without image correction |
| Accelerometer tilt | Up direction, and a soft limit on roll and pitch | Position |
| Accelerometer motion | A rough scale check for less than 1 second | Path of the phone |

The accelerometer cannot give the path of the phone. A tilt error of 0.5° becomes a position error of 4 cm after 1 second and more than 4 m after 10 seconds.

The gyroscope makes the pose search much smaller. With a known rotation, two point matches are sufficient to find the direction of motion. With half of the matches incorrect, the search needs about 16 tries, not 145.

## Capture paths and platform limits

The app uses the main rear camera. Paths A, B and D are not necessary now. They stay here as a record, in case a later version must capture objects that you cannot go near.

| Path | How it operates | Strong point | Weak point |
| --- | --- | --- | --- |
| A. Two camera streams | The page opens two rear cameras with `getUserMedia` | This is your design, in one HTML file | Not all phones show or permit both lenses |
| B. Lens change by zoom | One stream, and the zoom value changes the lens | Can reach a lens that has no separate entry | The two lenses do not operate at the same moment |
| C. WebXR with camera access | The phone AR system gives an image, a pose in meters and possibly depth | No pose search, real scale | One lens only, AR system must be installed |
| D. Small Android app | The same HTML in an app, with native camera code | Two lenses with factory calibration and better time data | Not a web page, and some phones still hide the telephoto lens |

### Known limits

- **iPhone browsers.** When a page opens a second camera, iOS [stops the first one](https://bugs.webkit.org/show_bug.cgi?id=238492). Path A is thus not possible there.
- **Android lens list.** Android can [show one camera for a group of lenses](https://developer.android.com/media/camera/camera2/camera-enumeration). The page then cannot select the telephoto lens by name.
- **Samsung telephoto.** Developers report that some Galaxy phones [do not show the telephoto lens to other apps](https://forum.developer.samsung.com/t/accessing-telephoto-lens-using-camera2-or-camerax-in-s21-ultra/13843). On such a phone, path D does not help.
- **Raw camera access.** Chrome on Android can give [camera images with matched poses](https://groups.google.com/a/chromium.org/g/blink-dev/c/LoCH4tthbsI) in an AR session.
- **Secure page.** Cameras, motion sensors and WebXR need an HTTPS page. A file opened from phone storage will not operate correctly. GitHub Pages is sufficient, and the page makes no network calls after it loads.

### Selection rule

1. Always capture with the main rear camera at its best resolution, with exposure, focus and white balance locked.
2. If path C gives images of 1920 × 1080 or more, use the AR camera. Its poses make the solver faster and give the real size.
3. If the AR images are smaller or cannot be locked, use the normal camera. The solver then finds all poses from the images.
4. In the two cases, the solver makes the final poses.

## Device tests

The file `neosplat-probe-v0.0.1.html` does tests 1 to 8 in about 5 minutes. Put it on an HTTPS page, open it in Chrome on the phone, and do the tests in order. Then save the ZIP file and send it back.

Tests 3 and 4 are now optional, because the app uses one camera. Tests 2, 5, 7 and 8 are the most important.

| Test | What you do | What the result decides |
| --- | --- | --- |
| 1. System | Tap Run | If the trainer can run in WebGPU, and its memory limits |
| 2. Lens list | Point the phone at a detailed object 1 m away | Which lenses the page can open, and their frame sizes |
| 3. Two cameras | Keep the phone still | Path A: pass or fail, frame rate and time offset |
| 4. Zoom sweep | Keep the phone still | Path B: if zoom changes the lens |
| 5. Camera lock | Keep the phone still | If exposure, focus and color can stay constant |
| 6. Motion sensors | Put the phone on a table | Sensor rate and noise |
| 7. GPU speed | Wait for 40 seconds | Splat limit, training size and heat effect |
| 8. AR camera | Move the phone slowly for 15 seconds | Path C: image size, pose rate and depth |

### Pass limits

- **Two cameras:** both streams stay on for 4 seconds, at 15 frames each second or more, and show different views.
- **Motion sensors:** 50 samples each second or more.
- **Camera lock:** the camera accepts and keeps the manual exposure and white balance values.
- **AR camera:** image width of 1280 px or more, and poses in 90% of the frames.

### Later tests

These tests need code from a later phase.

1. **Lens calibration.** Photograph a checkerboard on a PC screen from 15 angles. This gives focal length, distortion and lens center.
2. **Time offset.** Shake the phone slowly for 10 seconds. The app compares image motion with gyroscope data to find the delay.
3. **Scale.** Capture a box with a known size. The target is a size error of less than 1%.
4. **Heat.** Do a full capture and training run two times with no pause. The target is less than 25% speed loss.

## Capture design

The app saves only sharp frames, and the screen tells you where to move. Blur is the largest quality risk. Near images are the best way to increase accuracy.

### Frame selection

1. Lock exposure, white balance and focus before the first frame.
2. Use a short exposure. At 1/100 s, the image stays sharp only below 4.5° of rotation each second. At 1/500 s, the limit is 22° each second.
3. Make a candidate frame when the phone moves 50 mm or turns 5°.
4. Compare 8 frames near that point, and keep the sharpest one.
5. Save the frame with its time value and the motion sensor data.

### Rolling shutter

The sensor reads the image line by line. If one image takes 20 ms, a turn of 30° each second moves the last line by about 13 px. The app uses the gyroscope to correct each line, and it does not save frames above 10° each second.

### Capture screen

- **View:** the camera image fills the screen.
- **Coverage:** a dome around the object fills in as you capture each direction.
- **Warnings:** "Slower", "More light" and "Too near" show one at a time.
- **Control:** one record button with pause and resume, as in neocamera.

### Capture path

- **Object:** one circle at 1 m to connect all views. Then three circles at about 0.5 m, at low, middle and high angles.
- **Detail:** one slow pass at 0.3 m on areas that need detail. Stop at the nearest distance that the lens can focus.
- **Room:** walk sideways along the walls. Do not stand in one position and turn, because rotation alone gives no depth.

### Dataset file

One capture is one ZIP file. It contains JPEG images, the motion sensor log, lens data, poses and the sparse points. It also contains a `transforms.json` file, so other splat tools can use it. With 150 moments, it is approximately 100 MB to 200 MB.

## Compute pipeline

Four of the eight steps run while you move the phone. Dense depth is the most important step for quality on a short time budget.

*Diagram: Most of the work is done while you capture (neosplat compute pipeline · 8 steps and the PC route)*

### Steps 1 to 3: poses

- **Features:** the SIFT code from Splat.js finds points in each saved frame. In our test, the Standard setting decreased the angle error from 0.051° to 0.022° compared with Quick, so it is the default.
- **Live poses:** AR poses or the gyroscope give a start value, so the app can show coverage during the capture.
- **Fewer image pairs:** the app compares each frame with about 10 near frames and some far frames.
- **Loop closure:** the far frames connect the start and end of each circle. This removes slow drift.

### Step 5: the solver

The solver makes the difference between the predicted and measured image points as small as possible. Splat.js has the correct base: a Levenberg-Marquardt solver, a Huber loss and a Schur complement, all with 64-bit numbers. We add the parts that a phone needs.

```latex
\min_{T_i,\,X_j,\,K}\ \sum_{i,j} \rho\!\left(\left\| \pi\big(K,\, T_i(\tau_{ij})\, X_j\big) - u_{ij} \right\|^2\right) + \lambda_c \left\| c - c_0 \right\|^2 + \lambda_a \sum_i \left\| \log\!\big(T_i\,(T_i^{AR})^{-1}\big) \right\|^2
```

- **Lens center *c*:** Splat.js keeps it at the middle of the image. A 10 px error increased the point error from 0.131 mm to 0.209 mm in our test. We solve it.
- **Line time *τ*:** each image line has its own pose, from the gyroscope. A 4 px rolling shutter increased the point error to 0.192 mm.
- **AR poses:** they set the real size and the start position. Their weight is small, so the image points decide the final pose.
- **Speed:** the Splat.js solver needed 3.8 s here for 150 images, 10,000 points and 119,641 measurements. It is fast enough.

### Step 4: depth maps

For each saved moment, the GPU tests 64 distances for each pixel at 384 × 288. It compares 4 near views and keeps the distance with the best match. Then it makes the result smooth along four directions and removes pixels that other views do not agree with.

The sparse points set the near and far limits. This keeps the 64 distances in the useful range.

### Step 6: seed splats

Each good depth pixel becomes a flat disk on the surface, with the correct size, direction and color. The app merges disks in small cells until it has 100,000 to 200,000.

We tested this with the Splat.js trainer. The test had 9 training images, 3 unseen images, 256 px images and about 12,000 splats. Larger scores are better.

| Training steps | Sparse start | Dense start |
| --- | --- | --- |
| 0 | 12.1 dB | 13.6 dB |
| 100 | 17.7 dB | 19.6 dB |
| 200 | 19.7 dB | 21.6 dB |
| 350 | 21.6 dB | 23.4 dB |
| 500 | 22.7 dB | 24.3 dB |

Dense depth reached the same score in about 200 steps that sparse points reached in 350 steps. [PocketGS](https://arxiv.org/html/2601.17354) also measured a loss of 2.5 dB without dense depth. Our test used one small synthetic scene, so we must repeat it with real photos.

### Step 7: training

Each training step draws the splats from one saved view, compares the result with the photo, and corrects the splats.

1. **Project** each splat to the screen and remove the splats that are out of view.
2. **Sort** the splats by screen tile and depth with a GPU radix sort.
3. **Draw** each 16 × 16 tile from front to back in a compute shader.
4. **Compare** with the photo: 80% absolute difference and 20% structure difference (SSIM).
5. **Go back** through each tile in the same order and add the corrections for each splat.
6. **Update** position, size, rotation, opacity and color with the Adam method.

Splat.js already does these steps. We set these rules for our app:

- **Near and far images cause zoom errors.** A minimum splat size, set from the nearest view, prevents this.
- **Brightness changes between frames.** The camera lock prevents most of them. The trainer corrects the remainder.
- **More color data on the PC.** First-degree spherical harmonics need 23 values for each splat. Third-degree needs 59.
- **The phone preset of Splat.js is not our default.** It uses 480 px images and no view effect. We prefer accuracy, so we start at 960 px and decrease it only if the phone is too slow.

### Reference code

[Splat.js](https://github.com/arrival-space/splat.js) is the base. It has the MIT license, and its core uses no outside libraries. We copy the necessary code into our HTML file and keep the license text in a comment.

| Part | Source |
| --- | --- |
| Features, matching and first poses | Splat.js |
| Pose solver | Splat.js, plus lens center, rolling shutter and AR start values |
| Dense depth and seed splats | New |
| Trainer, viewer and PLY export | Splat.js |
| Capture screen, frame selection and dataset file | New |

## Time and memory budget

The target is 5 minutes after the capture stops and less than 1.5 GB of memory. These values are targets, not measurements. Test 7 will replace them with data from your phone.

| Work after the capture stops | Target time |
| --- | --- |
| Last depth maps | 15 s |
| Full solve | 10 s |
| Seed splats | 5 s |
| Training, 500 to 2,000 steps at 640 to 960 px | 120 s to 240 s |
| Save the PLY file | 5 s |

For comparison, PocketGS uses 31 seconds for geometry and 255 seconds in total on an iPhone 15. It is a native app and it makes about 168,000 splats with 500 steps. A browser will probably be slower.

### Memory

| Data | Size |
| --- | --- |
| 300,000 splats with training data | 110 MB |
| 64 photos in GPU memory, 960 × 720 | 177 MB |
| 150 depth maps, 384 × 288, 16-bit | 33 MB |
| Sort, tile and gradient buffers | 150 MB to 300 MB |

All 300 photos in GPU memory would need 830 MB. The app thus keeps 64 photos in GPU memory and changes them during training. The other photos stay as JPEG files in browser storage.

### Order of savings

If your phone is too slow, decrease the load in this order:

1. Decrease the training image size from 960 px to 640 px.
2. Decrease the splat limit from 200,000 to 100,000.
3. Use one color for each splat, with no view effect.
4. Show a preview on the phone and do the full training on the PC.

## Build phases

Each phase gives one file that you can test on the phone. With Splat.js as the base, a phone capture can become a splat in the second phase.

1. **v0.0.x: device probe.** Done when we have your ZIP report.
2. **v0.1: first full path.** Simple one-camera capture, dataset file, and the Splat.js solver, trainer and viewer in one HTML file. Done when the phone makes a splat with no network calls.
3. **v0.2: accurate solver.** Lens center, rolling shutter and AR start values. Done when the synthetic point error is within 10% of the best possible value.
4. **v0.3: dense depth and seeds.** Done when real photos get a better score on unseen images than the sparse start, in the same time.
5. **v0.4: live pipeline.** Features, poses and depth run during the capture. Done when a splat is ready in 5 minutes.
6. **v0.5: PC mode.** Longer training, more splats and third-degree color.
7. **v1.0: full app.** Coverage dome, warnings, README and minified file.

### Test data

A small script will make synthetic scenes with exact poses, sensor noise and rolling shutter. Each solver step can then be checked against known values before we use real photos.

## Risks

The largest risk is the training speed on your phone. Test 7 gives a first value, and a run of the Splat.js page on the phone gives a better one.

| Risk | Effect | Solution |
| --- | --- | --- |
| The phone trains too slowly | Low quality in the time limit | Use the phone for a preview, and train on the PC |
| Optical stabilization moves the lens | Lens center error | Solve the lens center, with a small shift for each frame if necessary |
| The browser crops or stabilizes the video | Focal length changes between frames | Compare the frame with a photo, and solve the focal length |
| The phone becomes hot | Training becomes slow | Use a fixed time limit, and continue on the PC |
| The browser closes the page for too much memory | Lost capture | Write each frame to browser storage immediately |
| Smooth, shiny or moving objects | Holes and blurred areas | Show low-confidence areas, and mask changes between views |
| Our synthetic tests are too simple | Wrong design decision | Repeat each test with real photos before v1.0 |

## Open questions

Each question has a default. The default applies if you do not change it.

| Question | Default |
| --- | --- |
| Which phone model do you use? | The probe reads it |
| What do you want to capture first: objects or rooms? | Objects, 0.3 m to 2 m away |
| Can the final training run on a PC when you want more detail? | Yes, with the same HTML file |
| Must the page open in airplane mode after the first visit? | No. This needs a second small file |
| Is "neosplat" the final name? | Yes |

## Sources

We made the depth, blur, drift and memory calculations for this plan. We also ran the simulation, solver and training tests on December 15, 2026, with Splat.js commit a84620c. The other facts come from these pages.

- [PocketGS: on-device training on a phone](https://arxiv.org/html/2601.17354)
- [Splat.js: pose solve and training in a browser](https://github.com/arrival-space/splat.js)
- [WebKit bug 238492: two cameras at the same time](https://bugs.webkit.org/show_bug.cgi?id=238492)
- [Android: camera enumeration](https://developer.android.com/media/camera/camera2/camera-enumeration)
- [Android: multi-camera API](https://developer.android.com/media/camera/camera2/multi-camera?hl=en)
- [Samsung developer forum: telephoto access](https://forum.developer.samsung.com/t/accessing-telephoto-lens-using-camera2-or-camerax-in-s21-ultra/13843)
- [Chromium: WebXR raw camera access](https://groups.google.com/a/chromium.org/g/blink-dev/c/LoCH4tthbsI)
