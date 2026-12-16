# Start prompt for Claude Code

Copy the text below into Claude Code, in the root of the repo.

```text
You continue the development of neosplat. It is one offline HTML file that makes a 3D Gaussian splat from one or more videos, on a phone. GitHub Pages serves index.html from this repo.

First, read CLAUDE.md, docs/PLAN-v0.3.0.md and vendor/CHANGES.md. Then read src/main.js and build.mjs. Follow the rules in CLAUDE.md.

Do this before you change any code:
1. Install the tools as README.md tells you.
2. Run npm run build, and make sure that git shows no change to index.html.
3. Run npm run test:math and npm run test:bad.
4. Tell me in a short list: what passed, what failed, and if this computer has a real GPU that the tests can use (NEOSPLAT_GPU=1).

State of the project:
- v0.1.0 is complete. It operates in tests with synthetic videos on a software GPU.
- It has not been tested with a real video or a full training run on a phone.
- My priorities are 1. accuracy of the splat, 2. speed.
- Splat.js is the base. Our new work is the lens center and rolling-shutter corrections in the solver (v0.2), and dense depth before the training (v0.3).

Next, ask me for the result of the first real phone test: steps each second, frames used, score and a screenshot. If I have no result yet, start phase v0.2 in the plan. Work on a new branch, measure before and after with tools/ba_errors.mjs and npm run test:accuracy, and show me the numbers before you merge.
```
