# Vendor code

- **Splat.js:** https://github.com/arrival-space/splat.js, commit a84620c05f210a304b2d8de1d5c9f19d3657126f, MIT license. Only `src`, `tests/unit` and `data/synthetic` are here. One unit test that needs the Splat.js app was removed.
- **Mediabunny:** `splatjs/src/vendor/mediabunny.min.mjs`, from Splat.js, MPL 2.0 license. Do not change it.

## Changes to Splat.js

`build.mjs` changes the worker start calls during the build only.

### v0.1.2: frame matching on a phone GPU

- `src/sfm/gpumatch.js`: each GPU submit does a maximum of 1,000,000,000 descriptor comparisons (`opts.work`). Before, one submit did up to 96 MB of results, approximately 3 × 10^10 comparisons. On a phone, this long task can stop the GPU. A submit that does not complete in 120 s (`opts.timeoutMs`) is stopped. If the GPU fails after some pairs, the function keeps the finished pairs and gives `results.failed`.
- `src/sfm/sfm.js`: the CPU matches only the pairs that the GPU did not complete. The CPU matching sends a progress event every 40 pairs. New options: `sfm.gpuMatchWork`, `sfm.gpuMatchTimeoutMs`.
- The match results do not change. Test: 66 of 66 pairs are identical to the old code (synthetic descriptors, software GPU).
