# Validation record

Tested on an Apple silicon MacBook Air running macOS 26.6 with Apple Clang 21 and Node 26.15.1. These checks used command-line tools only.

## Automated coverage

- `make test` compiles the native suite and WebAssembly engine. It compares coordinates, extrusion, time, feature tags and line numbers, then tests file rejection, cross-chunk indexing, seeking, filters and complete-command stepping. The packaged HTML is exercised in a JavaScript runtime with a real worker and simulated DOM and graphics boundaries.
- `node tests/matrix.mjs --write` writes 12 **synthetic** regression samples under build/fixtures. The matrix covers PrusaSlicer, Cura and OrcaSlicer comment conventions, Marlin and Klipper interpretation, and a calibration cube and a bridge bracket. It checks layer counts, features, filament, bounds and first, middle and final layer endpoints. Do not print these files.
- `make sanitize` runs the native tests with AddressSanitizer and UndefinedBehaviorSanitizer.
- `make graphics ANGLE_DIR="/path/to/angle/libraries"` requires Python 3, libEGL.dylib, libGLESv2.dylib and the SwiftShader backend. It replays renderer commands into an offscreen ES3 surface. A fresh cached draw and an incremental one matched byte for byte. Picking the nozzle endpoint returned segment 109,140. This test does not measure Mac GPU throughput or browser layout.
- `make bench` generates a synthetic 27,006,009-byte job with one million deposits and 499 Z moves. Three Node runs produced a preview batch in 4.7–4.8 ms and finished indexing in 94–96 ms. Peak process memory before exporting a fixture was about 194 MiB. The final index occupies 60,029,964 bytes. The native CLI took roughly 0.05 seconds. Times exclude browser startup, file selection, rendering and display latency.

## Pending verification

1. Export the same two models from the three native slicers with both firmware targets. Record versions, machine and material profiles, nozzle width, layer height and export flags. Compare each file with its own native preview at the first, middle and final layer. Investigate any missing moves or supported linear endpoints off by more than 0.01 mm. Native slicers were unavailable during this build.
2. On the target laptop, open the local HTML in a WebGL 2 browser and import build/million.gcode. Check for first visible paths within two seconds, at least 30 fps while orbiting, and response within 100 ms after a seek. Check cancel and re-import. CLI benchmarks cannot establish these browser targets.
3. Run the five-owner study described in the plan. Compare time and errors when tracing a long travel and a first-layer gap against each owner's usual slicer. No user-study results have been collected.
