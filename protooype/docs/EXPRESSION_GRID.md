# ABC expression grid prototype

Source: Zhuang-ABCA-2 measured MERFISH RNA, with the existing exact cell-ID join.

- Default: recorded above-threshold cell centers per 0.2 × 0.2 × 0.2 mm CCF cube (0.008 mm³), with gene-specific Z colors on the rotatable 3D expression grid; raw sampled-cell density remains selectable. Every recorded cell contributes to one cube. This is sampled cells/CCF mm³, not native tissue density or an unbiased tissue census. The map displays a coronal slab of cube faces; AP depth traverses the observed coordinate range.
- Sampling and grid settings → Recorded section: mean supplied log2-normalized RNA, fraction above threshold or cells/projected mm² in section-squares. Observed zeros are included; log-normalized RNA is not transcript counts. Cube/square spacing can be 0.1, 0.2, 0.5 or 1 mm. The 1 mm scale bar uses exactly the same coordinate-to-pixel scale as the bins.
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

Slab CSV fields include AP slab bounds, cube volume, sampled cells per CCF mm³, and the source sections contributing to each cube. The 2D density column is blank for slabs. Z-reference scope identifies cubes versus section-squares.

## Navigation
The grid opens in 3D. Click any preview to open a 2D heatmap. The pinned 3D grid and 2D heatmaps buttons switch between the volume and the map. Reset grid clears the cut and restores the camera without leaving the grid. Sampling determines whether the squares summarize cells within a CCF slab or a recorded tissue section. Gray anatomy has no matching data. Diagonal hatching in the enlarged map marks squares below the minimum count. The CSV covers the full sampled grid in 3D or the current map in 2D. Slabs report AP bounds and contributing source section IDs instead of assigning an unrelated navigation section.

Back to ABC cells keeps the active cell filters. Reset 3D view clears filters, cutaway, isolation and selection and fits the whole brain while retaining the selected gene. Entering ABC from Anatomy or ISH clears the previous anatomical selection.

### Coronal comparison
The five previews follow Kim et al. (2017), [Fig. 2A](https://pmc.ncbi.nlm.nih.gov/articles/PMC5870827/#F2) in layout only. We order eligible levels by Allen CCF AP position and take the middle level of each fifth, or show all if five or fewer. Each preview uses the full grid's color limits and gene reference. Click to inspect a slab or source section. AP values are CCF slab centers or mean registered positions in mm, distinct from bregma coordinates. Gray tissue is the CCF reference. No missing measurements are inferred. Our MERFISH bins differ from the study's labeled neuron counts in spherical neighborhoods.
