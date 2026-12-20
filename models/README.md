The SundAI stencil is 40 × 40 × 0.8 mm, intended as four 0.2 mm layers. The ice-cream outline and lettering pass all the way through. The square's outside edge supplies the border. There is no backing under the cutouts. The dark regions in the SVG are holes.

Enclosed regions are attached to the main sheet by approximately 1.2 mm stencil bridges. These preserve the cone, scoop and enclosed letter counters. The mesh is a single connected solid. A 0.8 mm sheet will be flexible. Physical strength has not been tested.

Open Ocislu.html to inspect the sample. It opens in top view at the completed shape. Use Download STL for a model to import into your slicer. Select the CR-10 V2 profile with a 0.4 mm nozzle, 0.2 mm layers and the stencil flat on the bed. Four solid layers should cover its thickness. Supports and a raft are unnecessary for this flat geometry. Review the actual slicer's paths and time estimate before printing.

The illustrative preview takes approximately 6 minutes 29 seconds at 40 mm/s deposition and 100 mm/s travel. It retracts only before travel exceeding 2 mm, instead of retracting at every fill line. The goal is a print under 10 minutes. This nominal preview excludes acceleration, heat-up and the printer start sequence, so it cannot establish a ten-minute hardware deadline. Use the actual slicer's estimate to confirm the budget. The sample replay is not a printer-ready job.

Run `make sundai-model` to regenerate SundAI-plaque.stl and SundAI-plaque.svg. The STL is generated locally and excluded from version control. The HTML can also generate the same STL directly. Units are millimeters. Cutout boundaries use a 0.2 mm grid. Tests check closed edges, consistent face orientation, dimensions, volume, connectivity, four-layer preview, cutout clearance and a nominal duration below eight minutes.

Letter outlines were generated from macOS Helvetica Neue Bold using tools/sundai-lettering.cpp. The flattened outlines for the word are checked in as web/sundai-letters.mjs, so the normal build does not require the font or CoreText. The design scales the original contours to the smaller stencil.
