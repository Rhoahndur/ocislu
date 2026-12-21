# ocislu

**Ocislu** is an offline 3D print toolpath simulator and live USB printer controller. Watch a nozzle deposit filament layer by layer, click any path to see the exact G-code line behind it, and connect to a Creality CR-10 V2 over USB directly from Chrome to calibrate and print with live 3D progress sync.

Everything runs locally in your browser with no server, account, or npm dependencies.

## Build on a Mac

Requires Xcode Command Line Tools (with Clang supporting `wasm32`) and Node.js 20 or newer.

```sh
make
open Ocislu.html
```

This builds a self-contained **Ocislu.html** (~223 KiB) and a native **build/ocislu** CLI. Open `Ocislu.html` in desktop Chrome or Brave (WebGL 2, WebAssembly, and Web Workers; Web Serial for USB printer control).

## Simulator & G-code inspection

- Drop any local single-tool text `.gcode` file into the viewer, or pick one of the built-in examples (**SundAI ice cream**, **Helix vessel**, **Bridge bracket**, **Calibration cube**).
- Click any path to inspect its XYZ position, extrusion change, speed, and exact source line. Jump directly by line number or layer.
- Open **Checks** for skipped commands, assumptions, and optional machine-volume bounds.

| Control | Action |
| --- | --- |
| Drag / Shift + drag | Orbit / pan |
| Wheel or pinch | Zoom around the pointer |
| 3 / T / F / Shift + F | 3D / top / fit model / fit all moves |
| Space / Home / End | Play or pause / restart / finish |
| Left / right arrows | Step one G-code motion instruction |
| Up / down arrows | Jump to next / previous layer |
| Stack / Isolate / Below / Range | Show print so far, one layer, earlier layers, or a range |
| Travel / Future / Nozzle | Toggle travel moves, faint upcoming paths, or nozzle marker |
| ? | Open in-app shortcuts |

## CR-10 V2 USB control & printing

Open the **Printer** tab in the right sidebar (or click **Connect Printer** in the header) in Chrome or Brave:

- **Connect & monitor**: Connects over Web Serial at the confirmed **250000 baud** (`Marlin 2.0_DW5 TM3D SSMDBB`), reads firmware identity, and polls live nozzle and bed temperatures. Confirm the printer is idle before connecting because opening USB resets the controller.
- **Home, leveling & Z-offset**: Run **Home XYZ** (`G28` + `M114`), **Read leveling** (`M420 V` + `M851`), **Auto-level · G29**, **Enable mesh** (`M420 S1`), live or idle Z-offset babystepping (**Closer −0.05** / **Higher +0.05** via `M290`), and **Save · M500**.
- **PLA preparation**: Heat nozzle (`200°C`), heat bed (`60°C`), **Cooldown** (heaters and fan off), and **Test extrusion · 5 mm** (guarded by hot-nozzle and clearance checks).
- **Local print jobs & live 3D sync**: Generates two validated CR-10 V2 PLA jobs locally with no external slicer needed — a 1-layer **First-layer test** and a 5-layer **SundAI embossed badge** (50 × 50 × 1.04 mm, physically verified on December 20, 2026). Both can be previewed, saved as `.gcode` for an SD card, or streamed over USB with **Pause**, **Resume**, **Cancel**, **E-stop (`M112`)**, Screen Wake Lock, serial event log, and 1× real-time 3D nozzle sync.

Keep the Mac lid open and the printer's physical power switch within reach during USB prints. See [docs/CR10_V2.md](docs/CR10_V2.md) for the verified hardware profile, print parameters, and pre-run checklist.

Saved printable G-code files live in `models/` (`CR10V2-SundAI-badge.gcode` and `CR10V2-first-layer-test.gcode`) and can be regenerated with `make print-files`.

## Scope & limits

- Supports plain-text single-tool Marlin and Klipper G-code (`G0`/`G1`, XY `G2`/`G3` arcs, `G20`/`G21`, `G90`/`G91`, `M82`/`M83`, `G92`, `G4`) exported from PrusaSlicer, Cura, or OrcaSlicer. Rejects binary `.bgcode`, volumetric extrusion, and multi-tool jobs.
- Import limits: 512 MiB, 12 million lines, 5 million segments, 256 KiB per line (UTF-8).
- A preview cannot predict warping, adhesion, or collisions. See [docs/VALIDATION.md](docs/VALIDATION.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and [PRINT_PLAN.md](PRINT_PLAN.md).

## CLI and tests

```sh
build/ocislu part.gcode
build/ocislu --klipper part.gcode
make test          # C++ engine, Wasm parity, print jobs, serial transport & bundle tests
make test-serial   # macOS C++ USB diagnostic tests (no hardware required)
make print-files   # Export printable CR-10 V2 .gcode files to models/
make sanitize      # Address/UndefinedBehavior sanitizer check
make bench         # 1-million-move parser benchmark
```
