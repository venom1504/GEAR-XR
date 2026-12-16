# ABC expression grid prototype

Source: Zhuang-ABCA-2 measured MERFISH RNA, with the existing exact cell-ID join.

- Default: recorded above-threshold cell centers per 0.2 × 0.2 × 0.2 mm CCF cube (0.008 mm³), with gene-specific Z colors in the rotatable 3D view; raw sampled-cell density remains selectable. Every recorded cell contributes to one cube. This is sampled cells/CCF mm³, not native tissue density or an unbiased tissue census. The map displays a coronal slab of cube faces; AP depth traverses the observed coordinate range.
- 2D mode remains available: mean supplied log2-normalized RNA, fraction above threshold or cells/projected mm² in section-squares. Observed zeros are included; log-normalized RNA is not transcript counts. Cube/square spacing can be 0.1, 0.2, 0.5 or 1 mm. The 1 mm scale bar uses exactly the same coordinate-to-pixel scale as the bins.
- Available measurements in either mode: fraction of measured cells above a chosen cutoff; above-cutoff recorded cells per projected mm² (2D) or CCF mm³ (3D). Zero cutoff means any positive recorded signal, not validated biological positivity.
- Each square requires at least 10 measured cells by default. Missing and low-count squares are unavailable, never filled.
- Z reference: the selected gene's eligible bins (section-squares in 2D, CCF cubes in 3D) across **all sampled registered sections**, under the same region/type filters. Identical ML/DV squares in separate sections remain separate observations. Every eligible section-square has equal weight; sections with more eligible squares contribute more observations. Reference uses sample SD (n−1). No control population or significance inference.
- Mean and fraction Z-scores use their values directly. Density Z-scores use ln(1 + density), with the selected area or CCF-volume units; raw density is preserved. Scale clips only color at ±3; CSV retains exact scores.
- Reference is held fixed when moving between sections. Gene, filters, minimum count, square size and applicable threshold changes recalculate it. Cross-species comparisons are not supported.
- AP position is the full eligible source section's mean registered CCF AP, not bregma distance. Source IDs and registered AP range remain visible. Grid's section slider synchronizes the anatomy slice to the section's mean plane, but never changes the 3D recorded-section filter. Returning to 3D or switching ABC modes preserves the original 3D section scope.
- Anatomy comes from the existing Allen CCF template/annotation buffers at mean AP. Section warping means these are contextual outlines, not a new tissue registration. Picked square regions are counted from the actual cells' source region labels, including mixed regions.
- Coronal imaging covered one hemisphere plus a narrow region across midline. Allen removed cells beyond the registered hemisphere's midline and excluded unregistered endpoints from the CCF file; no missing hemisphere or section is mirrored or interpolated.
- Paper reports 10 µm thickness and 200 µm sampling intervals for this animal. Those are different quantities. This prototype uses warped CCF area, not verified native tissue area; native mm³ density needs native area and registration-volume mapping. No native-volume density is inferred. The separate 3D CCF cube measurement divides source-recorded centers by coordinate cube volume, retaining sampling gaps; it does not divide 2D area by section spacing or pretend each CCF cube is fully sampled.
- CSV includes selected gene, source section, AP, filters, thresholds, raw values, reference transform/scope/count and source-region counts.

Sources:
- https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-2.html
- Zhang et al. (2023), https://doi.org/10.1038/s41586-023-06808-9 (tissue preparation, MERFISH imaging and CCF registration).

3D CSV fields include AP slab bounds, cube volume, sampled cells per CCF mm³, and the source sections contributing to each cube. The 2D density column is blank in 3D mode. Z-reference scope identifies cubes versus section-squares.

## Rotatable 3D display

The volume grid now defaults to a genuine 3D instanced-cube rendering of every eligible observed AP/DV/ML bin, using the same CCF-to-RAS-to-world transform as the brain. A transparent approximate template shell supplies context. Cubes use 94% of their bin side length to make neighboring faces distinguishable; measurements and exported bin volumes use the full coordinate bin. Missing and low-count bins are omitted; measured zeros remain. No interpolation or hemisphere mirroring.

Drag (or arrow keys on the focused canvas) rotates; +/- zooms. Reveal interior clips from front to back. Clipping affects display only, not the measurements, baseline or full-grid CSV export. Cube selection gives its source region counts, AP/ML/DV bounds, sampled density, RNA mean, fraction and Z-score. The default Z palette and raw values use the same global gene-specific reference and legend across 3D and flat views. The previous slab map is available under Display → Flat slice map; 2D section-square analysis also remains available. Closing the grid does not change ABC source-cell section filters.

### Coronal comparison
The five previews follow Kim et al. (2017), [Fig. 2A](https://pmc.ncbi.nlm.nih.gov/articles/PMC5870827/#F2) in layout only. We order eligible levels by Allen CCF AP position and take the middle level of each fifth, or show all if five or fewer. Each preview uses the full grid's color limits and gene reference. Click to inspect a slab or source section. AP values are CCF slab centers or mean registered positions in mm, distinct from bregma coordinates. Gray tissue is the CCF reference. No missing measurements are inferred. Our MERFISH bins differ from the study's labeled neuron counts in spherical neighborhoods.
