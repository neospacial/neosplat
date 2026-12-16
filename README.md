# neosplat

Make a 3D Gaussian splat from a video, on your phone. The app is one HTML file. It sends no data, and all work stays on the device.

## Use

1. Open the GitHub Pages address of this repo in Chrome.
2. Tap **Camera** or **Add files**. Record 20 to 60 seconds, and move slowly around the object.
3. Add more videos of the same object if you want. Use the same lens, size and direction.
4. Tap **Make splat**.
5. Tap **Save PLY** or **Train more**.

The browser must have WebGPU, and the page must use HTTPS.

## Develop

You need Node 20 or later and Python 3.10 or later.

    npm install
    pip install -r requirements.txt
    python3 -m playwright install chromium
    npm run build
    npm run test:math
    npm run test:bad

`CLAUDE.md` lists all commands, files and rules. `docs/PLAN-v0.3.0.md` has the plan and the measured results. `docs/START-PROMPT-v0.1.0.md` has the first prompt for Claude Code.

## Third-party code

- [Splat.js](https://github.com/arrival-space/splat.js), MIT license, in `vendor/splatjs`
- [Mediabunny](https://github.com/Vanilagy/mediabunny), MPL 2.0 license, in `vendor/splatjs/src/vendor`
