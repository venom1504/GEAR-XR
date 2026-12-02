# Mouse-view performance

The mouse renderer redraws on camera changes, damping, auto-rotation, resizing or data/display changes. It stops once the view settles and while the document is hidden. Cell-only filter updates redraw the cell layer and slice without rebuilding the unchanged anatomical color/index arrays. Cell legend search uses the already-computed scope totals.

The display-quality control is exclusive to ABC cell mode. Anatomy and ISH expression restore their usual device pixel ratio (up to 2). Within ABC cell mode, Balanced display quality caps device pixel ratio at 1.25; High resolution allows up to 2. Both retain the full cell records, measured coordinates, anatomy and category counts. This changes render resolution, not source-data sampling.

Local headless Chrome at 1440×1000: the prior renderer issued 177 drawElements calls over one idle second; the optimized renderer issued zero. Auto-rotation still issued 90 calls over half a second in both versions. After settling, the optimized view again issued zero calls. These are draw-call measurements on the test machine, not a guaranteed speedup on every device. The 30 MB compressed cell download and initial verification/decoding remain necessary.

Validation: 23 data tests and optional browser regression checks covering the GPU depth test, cell picking, region/category/section filters, all three slice planes, mode changes, human-atlas navigation and mobile overflow.
