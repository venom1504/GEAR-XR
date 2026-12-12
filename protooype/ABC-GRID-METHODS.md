# ABC expression grid prototype

Prototype-only addition. Open Allen CCF Mouse Brain → ABC gene expression → Grid & graph. Existing 3D cell colors remain individual-cell RNA; analysis colors describe grid squares. Start with the most populated available section when none is selected. Returning to 3D keeps that section selected; choose All registered sections in the source panel to restore the whole dataset.

## Measurements

Use the existing checksum-aligned Zhuang-ABCA-2 measured RNA arrays and registered cell coordinates. No new cells, mirroring, interpolation, or gene values are generated. All finite observations matching the selected recorded section, anatomical region, and cell-type filters enter the analysis.

Grid squares use registered CCF medial-lateral (coordinate 3) and dorsal-ventral (coordinate 2) positions, in mm. Edges are anchored at multiples of the selected side length from CCF coordinate zero. Sections may be warped in anterior-posterior coordinates: this is a **2D projected section**, not native tissue area. Every square uses its full projected area, including boundary squares; there is no tissue-fraction correction.

- Density: number of eligible cells with RNA strictly above the chosen threshold / projected square area in mm². These are **cells/projected mm²**, not RNA molecules/mm², protein density, or a total-tissue census.
- Fraction: cells above threshold / cells with finite RNA measurements in the square.
- Mean RNA: arithmetic mean of the supplied Allen log2-normalized RNA values, including zeros. Log values are not summed as molecules.

Default side length is 0.2 mm (area 0.04 mm²), threshold 0, minimum 10 measured cells. Threshold is an exploratory setting, not a validated biological expression cutoff. Squares with fewer observations are excluded from the reference and colored gray. Empty squares are unobserved, not measured zero. Missing coverage remains missing.

## Z-score and graph

For the selected measurement, each eligible square has equal weight. Reference mean μ is the arithmetic mean of eligible square values, and sample SD s uses denominator n−1. Z = (square value−μ)/s. Reference is **the current section, gene, region/type filters, grid size, threshold and minimum count**. The UI reports reference n, mean and SD. Fewer than two eligible squares or zero SD gives unavailable Z, never fabricated zero.

This is spatial standardization within one section, not a population standard score, significance test, autism/control comparison, or cross-species normalization. Scores must not be compared across different references as if they shared one baseline. Color clipping at ±3 affects display only. The histogram and CSV retain exact values. Histogram shows number of eligible squares in each measurement/Z interval; it is not a donor distribution or statistical test.

CSV records all observed squares, eligibility, raw measurements, exact Z, CCF edges, settings, filter labels and reference statistics. Values excluded by minimum count retain descriptive raw columns but have blank grid value/Z.

## Why no mm³

The loaded records establish registered cell centers and sections, not a verified effective sampled tissue volume. Section spacing alone cannot establish sampled thickness or tissue occupancy. Therefore a volumetric RNA/cell density is not claimed. A future mm³ mode requires verified sampling geometry and a defined tissue mask before normalization.

Sources: [Allen Zhuang-ABCA-2](https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-2.html), [NIST standard scores](https://www.itl.nist.gov/div898/software/dataplot/refman2/auxillar/standard.htm).

Validation: synthetic area/section/filter/threshold/zero/missing-data/sample-SD/constant-reference cases; real Met section count and threshold-count conservation; existing prototype regression suite. This is exploratory analysis for scientific review.

## Internal-region navigation

The mouse viewer also offers **Explore inside brain**. It clips the existing annotation-derived surfaces and ABC point cloud at the same coronal/horizontal/sagittal position as the 2D slice. A textured face uses the original template slice and the existing label/cell overlay, without inventing cell measurements between sections. The cut-face click looks up the exact annotation voxel; removed surfaces and cells cannot intercept the click. Other side reverses the retained half. Close cutaway removes clipping; it does not reset region/type/recorded-section filters.

A cortical-layer selector appears only where the official annotation contains available layer siblings for that area. Layer 1, 2/3, 4, 5, 6a and 6b are not assumed to exist in every region. These are source anatomical annotations, not a new layer inference from RNA. Selecting a layer updates the existing region selection and ABC region filter; Isolate region exposes its complete annotation-derived surface. Anatomical slicing depth and cortical-layer identity are separate controls. The human atlas is unchanged.
