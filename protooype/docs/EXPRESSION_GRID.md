# ABC expression grid prototype

Source: Zhuang-ABCA-2 measured MERFISH RNA, with the existing exact cell-ID join.

- Default: mean supplied log2-normalized RNA in 200 × 200 µm CCF-projected squares; observed zeros are included. This is not transcript counts.
- Alternative measurements: fraction of measured cells above a chosen cutoff; above-cutoff cells per projected mm². Zero cutoff means any positive recorded signal, not validated biological positivity.
- Each square requires at least 10 measured cells by default. Missing and low-count squares are unavailable, never filled.
- Z reference: the selected gene's eligible section-squares across **all sampled registered sections**, under the same region/type filters. Identical ML/DV squares in separate sections remain separate observations. Every eligible section-square has equal weight; sections with more eligible squares contribute more observations. Reference uses sample SD (n−1). No control population or significance inference.
- Mean and fraction Z-scores use their values directly. Density Z-scores use ln(1 + cells/projected mm²); raw density is preserved. Scale clips only color at ±3; CSV retains exact scores.
- Reference is held fixed when moving between sections. Gene, filters, minimum count, square size and applicable threshold changes recalculate it. Cross-species comparisons are not supported.
- AP position is the full eligible source section's mean registered CCF AP, not bregma distance. Source IDs and registered AP range remain visible. Grid's section slider synchronizes the anatomy slice to the section's mean plane, but never changes the 3D recorded-section filter. Returning to 3D or switching ABC modes preserves the original 3D section scope.
- Anatomy comes from the existing Allen CCF template/annotation buffers at mean AP. Section warping means these are contextual outlines, not a new tissue registration. Picked square regions are counted from the actual cells' source region labels, including mixed regions.
- Coronal imaging covered one hemisphere plus a narrow region across midline. Allen removed cells beyond the registered hemisphere's midline and excluded unregistered endpoints from the CCF file; no missing hemisphere or section is mirrored or interpolated.
- Paper reports 10 µm thickness and 200 µm sampling intervals for this animal. Those are different quantities. This prototype uses warped CCF area, not verified native tissue area; native mm³ density needs native area and registration-volume mapping. No native-volume density is inferred.
- CSV includes selected gene, source section, AP, filters, thresholds, raw values, reference transform/scope/count and source-region counts.

Sources:
- https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-2.html
- Zhang et al. (2023), https://doi.org/10.1038/s41586-023-06808-9 (tissue preparation, MERFISH imaging and CCF registration).
