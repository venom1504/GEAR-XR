# ABC Atlas categorical mouse-cell prototype

Jing Zhu requested categorical cell-type annotations in addition to continuous gene expression. This implementation uses the recommended **Zhuang-ABCA-2** specimen, distinct from the pre-existing Allen ISH expression demo. Production `dist/` is unchanged.

Open `index.html#mouse`, select **ABC cell types**, then choose class, subclass or neurotransmitter annotation. Search the legend, click a category, select an anatomical region, or click a 3D cell dot to inspect its source record. Use **2D slice** for anatomical reference without cell overlays. The expanded ABC viewer identifies anatomy without narrowing the cell filter. See [expression grid and estimates](EXPRESSION-GRID.md). The anatomical context becomes transparent and returns to the previous opacity when leaving cell mode.

## Where the cells came from

The [official Zhuang-ABCA-2 description](https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-2.html) reports different stages of the same specimen. Its ≈1.9 million total describes the expression-matrix set before cell-type confidence filtering, while its ≈1.2 million metadata set has passed both subclass and cluster label-transfer confidence filters. The prototype starts from that metadata, not the entire expression matrix.

| Stage | Count | Selection owner |
| --- | ---: | --- |
| Initial imaging quality control | ≈2.1 million | Source authors |
| One fractured tissue section removed | ≈2.0 million | Source authors |
| Alignment/spatial exclusions; expression-matrix set | ≈1.9 million | Source authors |
| Subclass confidence filtering | ≈1.5 million | Source authors |
| Further cluster confidence filtering; metadata | ≈1.2 million; **1,227,408 exact CSV rows** | Source authors |
| Exact-ID join to supplied registered CCF coordinates | **1,056,520** | Prototype |
| Known, non-background source anatomical label | **1,035,684** | Prototype |
| Cell centers included in the viewer download | **1,035,684** | No additional display sampling |

Approximate totals are the source authors’ rounded figures; exact totals are counted from the pinned files. Do not subtract rounded figures to infer exact exclusions. The description does not specify numerical confidence cutoffs; the prototype reuses the released metadata subset.

The exact prototype exclusions are **170,888** metadata IDs without matching registered coordinate records and **20,836** joined records with background/unmatched source anatomical labels. It does not additionally select by autism association or expression level. Region/type controls filter the eligible display set. Counts use all eligible records; they are not a living-brain census or a physical density estimate.

This is one adult wild-type male mouse, not human, childhood or autism-specific data. The coronal-section sampling produces visible layers. Points are cell centers, not cell shapes; gaps and the unregistered hemisphere are not filled with invented positions.

The supplied Zeng notebook index links the dedicated Zhuang collection. The shared viewer state resolves to two metadata-colored views (MERSCOPE v1 - Imputed Genes and 10x scRNAseq whole brain), with no gene selected. It is not a Zhuang specimen. The data choice here follows Jing’s explicit Zhuang recommendation, while the two-view link informs the anatomy/categorical-display workflow.

Sources, checksum manifest, coordinate audit, exclusions, limitations, licensing and access plans are in `dist/assets/mouse-cells/methods.html` and `metadata.json`. Source data are CC BY 4.0. The [project software license](README.md#licensing) excludes these third-party assets.

Rebuild:

```
python scripts/prepare_mouse_cells.py --cache /path/to/external/cache
npm test
```

Python dependencies: numpy, pandas, nibabel. Rebuild verifies MD5 against the pinned official manifest and records SHA-256. Registered CCF AP/DV/ML coordinates are transformed to the existing anatomical RAS origin without mirroring. A nearest-25 µm label audit agrees for 92.81% of 10,357 checked cells; source region assignments are preserved for mismatches.

The approximately 30 MB gzip binary uses typed arrays rather than allocating a million JavaScript records. Its schema, SHA-256, excluded-source counts and registration audit are recorded in `metadata.json`; source IDs are retained losslessly. The original sampled JSON artifact remains as a historical download, but the viewer uses the full binary.

## December 2 visualization review

The coordinate audit in `research/abc-atlas/coordinate-audit.json` matched all 1,035,684 included cell IDs, coordinates and region assignments to the original official CCF table. Maximum coordinate roundoff is below 0.000001 mm. The included set has 54 source-section IDs. The registered sections can be warped; distances between their mean AP coordinates are not section thicknesses. Reproduce with `python scripts/audit_mouse_cell_coordinates.py --coordinates /external/cache/coords.csv`.

Cell markers now have round silhouettes, alpha one and depth writes, drawn after the transparent anatomical context. Rear markers no longer blend through front markers. Marker size is adjustable, anatomical context can be hidden, and a recorded-section selector filters the existing records without moving them. Section, region and category counts use the same intersected records. The coronal slice centers on a selected section’s mean position; it does not flatten the section.

Run the optional GPU and browser checks with Playwright available: `GEAR_PLAYWRIGHT=/path/to/playwright node scripts/check_cells_browser.cjs` after serving `dist` at port 8774. The GPU check verifies front/back order independence and round-marker corners in the presence of transparent anatomical context.


## Measured RNA on the same cells

Choose **ABC gene expression** above the brain to load measured RNA directly. Its gene selector and continuous legend appear immediately below the selected-region header, before the slice controls. **ABC cell types** opens categorical annotation colors separately; **Allen ISH expression** retains the earlier source-region measurements. This uses the official Zhuang-ABCA-2 log2 matrix, version 20230830 (1,915,594 cells × 1,122 genes; normalization metadata `log2p`), not the Human Brain Atlas and not the separate Allen ISH experiments. The matrix MD5 is verified against the pinned manifest. Every displayed cell joins to a source matrix row by its exact cell ID; existing coordinates, exclusions and categories are retained.

The demo packages 20 measured mouse genes: Met, Slc17a7, Slc17a6, Slc32a1, Gad2, Pvalb, Reln, Aqp4, Aldh1l1, Sox10, Cux2, Rorb, Calb1, Calb2, Chat, Th, Slc6a3, Slc6a4, Drd1 and Drd2. **Met is the only overlap with the current 20 human candidate symbols.** These mouse marker/receptor genes are not a replacement autism candidate list. Gene search distinguishes a measured but unpackaged gene from a gene absent from the 1,122-gene panel. Neither is displayed as zero.

One gene file is loaded on demand, SHA-256 checked, and decoded into one float32 per existing cell. At most three arrays are cached. RNA colors use the fixed gene-wide 99th percentile as an upper display limit (falling back to maximum for sparse genes); clipping affects colors only. Clicked values retain source precision. Regional/section/type filters retain the same scale; summaries average source log values. Zero is a recorded matrix value; gray is unavailable/loading. Data are measured RNA from an adult wild-type male mouse, not protein abundance or autism/developmental data.

Rebuild: `python scripts/prepare_mouse_cell_expression.py --cache /tmp/gear-abc` (numpy, h5py). Large source inputs remain outside Git. Derived checksums, source URLs, panel and ranges: `dist/assets/mouse-cell-expression/metadata.json`. Independent source-ID/value fixtures: `research/abc-atlas/expression-verification.json`. Browser checks: `scripts/check_cell_expression_browser.cjs`.

## Gene pattern projection in the mouse prototype

Choose **Zhuang-ABCA-1** or **Zhuang-ABCA-2**, then **ABC gene expression → Cell colors → Gene pattern projection**. Select an algorithm, review its example and choose **Run projection**. Click a cell or search for its source ID to read its score. The examples use hand-written weights for demonstration. Use weights from an analysis on a compatible expression scale for research.

Choose **Example data** to inspect the four-gene example, **1,122 genes** to search the measured panel and set weights, or **Load file** to import your own pattern. Switching views preserves your selection and your file text within the active specimen. The measured single-gene demo and grid retain their original 20 genes.

The full-panel projection loads selected genes on demand. For all 1,122 genes with unit weights, it reads a precomputed sum for PCA, mean for a single NMF pattern or detection count for Binary Gene Count. These are computed from the same verified expression vectors. Custom patterns accumulate one vector at a time. Rebuild from the repository root with `python3 protooype/scripts/build_projection_panel.py /path/to/Zhuang-ABCA-1-log2.h5ad` using NumPy and h5py. ABCA-2 uses the main viewer’s existing packaged measurements.

For **Load file**, paste a list or load a text, CSV or TSV file up to 64 KB. Each row starts with a gene symbol or mouse Ensembl ID. A paired ID and symbol are accepted with a `gene_identifier,gene_symbol` header. Include up to eight named pattern columns for weighted analyses. For example, this two-pattern input works with both NMF options.

```csv
Gene,Set_A,Set_B
Slc17a7,1,0
Slc17a6,1,0.2
Gad2,0,1
Slc32a1,0.2,1
```

The four options follow the [gEAR Projection Tool](https://github.com/IGS/gEAR/wiki#projection-tool). This viewer uses its own browser implementation. Given expression vector `x` for a cell and gene-by-pattern weights `W`, the methods work as follows.

| Algorithm | Per-cell result |
| --- | --- |
| Principal Component Analysis (PCA) | Compute `Wᵀx` using the supplied loadings. There is no fitting, centering or scaling. An unweighted list gives a sum. |
| Least-squares optimization for NMF | Fit all pattern coefficients together by minimizing the squared difference between `Wc` and `x`. Coefficients can be negative. |
| Fixed gene weights in NMF re-run | Solve the same problem with fixed weights and nonnegative coefficients using an active-set solver. |
| Binary Gene Count | Count genes with measured expression above zero in an unweighted list. |

Both NMF methods require independent columns of nonnegative weights. Unknown or duplicate genes, mismatched identifiers and invalid weights stop the run. The browser checks each vector's checksum and cell count before scoring. It uses Allen log2-normalized measurements in the original cell order. Scores stay separate from the measured RNA used for the expression grid. Region, cell-type and section filters update the summary while preserving the specimen-wide color scale. For signed scores, blue is negative and orange is positive.

Run `npm test` from the prototype directory for numerical and input tests. With the prototype served locally and Playwright and Chrome available, run `node scripts/check-projection.cjs http://127.0.0.1:8797` to check both specimens, source cell readouts, grid isolation, file handling and cancellation.
