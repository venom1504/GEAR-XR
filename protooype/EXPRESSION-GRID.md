# ABC expression grid and coronal slices

In the mouse prototype, open **ABC gene expression → Expression grid**. Choose 50 µm (default) or 25 µm per side. These are analysis bins. The underlying reference anatomy remains at 50 µm display resolution.

- **2D heatmaps** project measured centers from a single recorded section onto the CCF medial–lateral and dorsal–ventral axes. At 50 µm, a square represents 0.0025 mm² of projected area.
- **3D grid** bins registered AP, DV and ML positions across sections. A 50 µm cube represents 0.000125 mm³ of reference space. Gaps between sections stay empty. Density describes sampled centers per CCF volume, not the true density of native tissue.
- **2D slice** above the brain enlarges the anatomy and slider. Both ABC modes default to projecting a whole recorded section whose mean AP is nearest the current plane, within 250 µm. The separate thin mode shows registered centers within ±50 µm. Curved sections can intersect a flat plane in separate patches. Outlines are approximate in projection. No cells are mirrored or interpolated into unsampled areas.

## Measurements

Each bin defaults to mean Allen log2-normalized RNA including zeros, with at least one measured cell. Single-cell bins are noisy. Increase the minimum to exclude them. Fraction counts values strictly above the threshold divided by cells in the bin. Density divides that count by the full square area or cube volume, including at tissue boundaries. A zero threshold means any positive recorded value.

Z-scores use the mean and sample SD across eligible bins for the selected gene and filters across all sampled sections. Each bin has equal weight. Density uses ln(1 + density) before standardization. The reference stays fixed during slice navigation. Scores require positive SD and at least two eligible bins. Colors saturate at ±3 SD. CSV exports preserve unclipped scores. These descriptive scores do not establish significance.

## Experimental single-cell estimates

Run `python3 scripts/estimate_neighbors.py` here with NumPy and SciPy installed. The script verifies the registered cell file and the 20 packaged gene vectors, and writes separate files to `dist/assets/mouse-neighbors`. Select **Cell colors → Neighbor estimate** to display them in ABC gene mode. The cell inspector keeps the measurement visible. Summaries, grids and exports only use measurements.

For each target, use the unweighted mean of the nearest 3–8 other cell centers within 50 µm in 3D CCF coordinates, restricted to the same recorded section and parcellation index. Fewer than three neighbors gives NaN (gray). The neighborhood is fixed before display filters. The target's own expression never enters its prediction. This spatial baseline differs from methods that incorporate expression similarity or reference RNA sequencing, such as [SPRITE](https://academic.oup.com/bioinformatics/article/40/Supplement_1/i521/7700857).

937,763 of 1,035,684 cells had support. The manifest records per-gene leave-one-cell-out RMSE against measured log RNA and a global mean excluding that cell. The local estimate reduced error for 18/20 genes. Aldh1l1 and Chat had higher error. This comparison does not establish recovery of true expression or generalization across specimens. Smoothing can mix cell types and induce [spurious associations](https://f1000research.com/articles/7-1740). Do not use it for differential expression.

Source data and attribution follow [ABC_CELLS.md](ABC_CELLS.md) and the [Allen Zhuang-ABCA-2 release](https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-2.html).
