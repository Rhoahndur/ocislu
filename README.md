# ocislu

**Ocislu** is an offline 3D toolpath viewer and motion simulator for filament prints. Watch a nozzle deposit material, isolate a layer, then select a path to see the exact instruction that produced it. It works with local, single-tool text G-code.

## Build on a Mac

Use Xcode or its Command Line Tools with a Clang build that supports `wasm32`, plus Node.js 20 or newer. This project uses Make and Node built-ins. No npm packages or local server are needed.

```sh
make
open Ocislu.html
```

The build produces a self-contained **Ocislu.html** and a native **build/ocislu** executable. The HTML file is portable and can be opened directly in a modern desktop browser with WebGL 2, WebAssembly and Web Workers enabled. It contains the shaders, parser, controls and three procedural examples.

To inspect a real job, use **Open G-code** or drag one sliced file into the viewer. Files stay on the machine. An optional USB connection reads firmware and temperatures locally. Ocislu does not upload files or execute their commands on the printer.

## Try the simulator

1. The default **SundAI ice cream** sample is a 40 mm square stencil with through-cut lettering and ice cream. Use **Download STL** to slice the model for printing. Its [design notes](models/README.md) describe the dimensions and engraving. Choose **Helix vessel** from the filename menu for a taller example. Press Space and follow the nozzle. Change the speed or drag the timeline. The vessel sample starts partway through the job. Imports open at the end so you can inspect the whole model immediately.
2. Choose **Bridge bracket** from the filename menu. Go to **layer 71** and select **Isolate** to see the bridge. Select **Below** to see the structure underneath. Click **Support** in the feature key to hide or restore the support paths.
3. Click a path. The inspector shows XYZ in millimeters, the whole instruction's extrusion change, requested feed rate and numbered source lines. Enter a line number to jump directly. When a line has no indexed motion, the pane identifies the nearby move being displayed.
4. Open **Checks** for skipped commands and assumptions. Use **Settings** to choose Marlin or Klipper and optionally supply the printer's origin and build volume. No bed dimensions are assumed until enabled.

| Control | Action |
| --- | --- |
| Drag / Shift + drag | Orbit / pan |
| Wheel or pinch | Zoom around the pointer |
| 3 / T / F / Shift + F | 3D / top / fit model / fit all moves |
| Space / Home / End | Play or pause / restart / finish |
| Left / right arrows | Step a complete G-code motion instruction |
| Up / down arrows | Jump to the next or previous layer |
| Stack / Isolate / Below / Range | Show the print so far, one layer, earlier layers or a bounded interval |
| Travel / Future / Nozzle | Toggle non-depositing moves, faint upcoming paths or the nozzle marker |
| ? | Open the in-app guide |

Feature colors depend on the slicer's comments. Motion colors distinguish travel, deposition, retraction, priming and dwell. Speed colors use the requested extrusion speed in mm/s. The nominal time includes known feed rates and modeled dwells. A slicer's time estimate appears separately when recognized.

## Scope

- Targets plain text exports from PrusaSlicer, Cura and OrcaSlicer. The test matrix covers generated examples of their conventions. Native export comparisons are still pending. See [validation](docs/VALIDATION.md).
- Supports G0/G1, common XY G2/G3 arcs, G20/G21, G90/G91, M82/M83, G92 and basic G4. The interpreter tracks retraction balance, coordinate offsets and layer hints. Unknown operations can create gaps in the preview. The first known XYZ position anchors the path.
- Use linear filament distances and a single tool. Export text instead of binary G-code. Slice STL and 3MF models externally first. The viewer rejects recognized volumetric or multi-tool jobs. The built-in samples are generated for inspection only and contain no printer start sequence.
- The print size uses XY centerline extents and height from Z zero. Marked custom purge lines are excluded from model fit when other deposition exists. Filament measures deposition after retraction recovery. Bead widths are approximate. Timings exclude acceleration, heaters, firmware delays and unknown macros.
- The preview cannot predict warping, adhesion, physical collisions or print success. Check the [plan](PRINT_PLAN.md) for follow-up work.
- Import limits are 512 MiB of input, 12 million lines, 5 million segments and 256 KiB per line. Use UTF-8 with LF or CRLF endings.

## CLI and tests

```sh
build/ocislu part.gcode
build/ocislu --klipper part.gcode
make test
make sanitize
make bench
```

The CLI streams a summary and writes interpretation notes to stderr. It defaults to Marlin. Use `--klipper` explicitly for that dialect. Use `-` for stdin. The internal `--raw` output is the native binary move layout for parity tests, not a printer file.

The C++20 engine in [core/engine.hpp](core/engine.hpp) builds for both native arm64 and WebAssembly. The worker parses bounded chunks and transfers compact numeric indexes. WebGL 2 renders instanced segments and caches completed geometry during forward playback. See [architecture and compatibility](docs/ARCHITECTURE.md) for design tradeoffs.

The CR-10 V2 now has a separate macOS USB diagnostic. Build it with `make serial`, list ports with `./build/cr10-check --list`, and run its virtual serial tests with `make test-serial`. See the [confirmed hardware settings and connection procedure](docs/CR10_V2.md). In desktop Chrome or Brave with Web Serial enabled, **Connect Printer** opens the browser USB chooser and displays live firmware and temperatures. Confirm the printer is idle before opening the port, since this machine resets when a serial connection opens. The view uses the confirmed 250000 baud setting and polls temperatures every few seconds. Its PLA preparation controls can set the nozzle to 200°C, the bed to 60°C, turn both heaters off, and test 5 mm of extrusion after a hot-nozzle and clearance check. These require explicit clicks and an idle printer. Home XYZ homes the idle printer and reads back its coordinates without reopening USB. Read bed leveling displays the firmware's current mesh report without moving the head. Disconnecting does not turn off heaters or stop motion. Replay remains independent of the printer.
