# ABC expression grid prototype

The prototype uses measured MERFISH RNA for the selected Zhuang-ABCA-1 or Zhuang-ABCA-2 specimen, matched by exact source cell ID. Each grid uses one specimen.

## Progressive loading

After the cell layer is verified, open **Expression grid**. In 3D you can rotate and zoom a gray sample of filtered cell positions while the measurements load. In 2D the gray preview shows coverage on the selected section. These previews carry no expression colors or scores. The progress indicator tracks the calculation and drawing stages. Selecting a different gene, resolution or view cancels superseded work.

A worker groups the filtered cells into typed arrays, preserving cell order inside each bin. Section indices allow the viewer to retrieve a slice directly. A browser without module workers runs the same calculation in batches. The section thumbnails become usable once their all-section reference is ready. The volume uses its own full reference and adds batches of up to 32,768 cubes distributed across the grid. During motion the viewer temporarily reduces the number drawn. Every eligible bin still contributes to the statistics. Inspection and CSV export wait for the completed view.

Run `node scripts/check-grid-stream.cjs http://127.0.0.1:8792 1` from the prototype directory with Chrome and Playwright available and the site served from `dist`. Substitute `2` for the other specimen. The script checks previews, interrupted loads, cube selection, heatmaps and gene changes.

## Measurements

- The default view is a rotatable 3D grid of 50 µm cubes colored by the gene-specific Z-score of mean log-normalized RNA. Switch to 25 µm for a finer grid. Every eligible measured cell contributes to one bin.
- 2D heatmaps use a single recorded section with 25 or 50 µm squares. Observed zeros are included. The 1 mm scale bar uses the same coordinate-to-pixel scale as the bins.
- Available measurements in either mode: fraction of measured cells above a chosen cutoff; above-cutoff recorded cells per projected mm² (2D) or CCF mm³ (3D). Zero cutoff means any positive recorded signal, not validated biological positivity.
- Each bin requires at least one measured cell by default. Missing and low-count squares are unavailable, never filled.
- Z reference: the selected gene's eligible bins (section-squares in 2D, CCF cubes in 3D) across **all sampled registered sections**, under the same region/type filters. Identical ML/DV squares in separate sections remain separate observations. Every eligible section-square has equal weight; sections with more eligible squares contribute more observations. Reference uses sample SD (n−1). No control population or significance inference.
- Mean and fraction Z-scores use their values directly. Density Z-scores use ln(1 + density), with the selected area or CCF-volume units; raw density is preserved. Scale clips only color at ±3; CSV retains exact scores.
- Reference is held fixed when moving between sections. Gene, filters, minimum count, square size and applicable threshold changes recalculate it. Cross-species comparisons are not supported.
- AP position is the full eligible source section's mean registered CCF AP, not bregma distance. Source IDs and registered AP range remain visible. Grid's section slider synchronizes the anatomy slice to the section's mean plane, but never changes the 3D recorded-section filter. Returning to 3D or switching ABC modes preserves the original 3D section scope.
- Anatomy comes from the existing Allen CCF template/annotation buffers at mean AP. Section warping means these are contextual outlines, not a new tissue registration. Picked square regions are counted from the actual cells' source region labels, including mixed regions.
- Coronal imaging covered one hemisphere plus a narrow region across midline. Allen removed cells beyond the registered hemisphere's midline and excluded unregistered endpoints from the CCF file; no missing hemisphere or section is mirrored or interpolated.
- The published Zhuang-ABCA-2 protocol reports 10 µm thickness and 200 µm sampling intervals for that specimen. Those are different quantities. This prototype uses warped CCF area, not verified native tissue area; native mm³ density needs native area and registration-volume mapping. No native-volume density is inferred. The separate 3D CCF cube measurement divides source-recorded centers by coordinate cube volume, retaining sampling gaps; it does not divide 2D area by section spacing or pretend each CCF cube is fully sampled.
- CSV includes selected gene, source section, AP, filters, thresholds, raw values, reference transform/scope/count and source-region counts.

Sources

- https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-1.html
- https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-2.html
- Zhang et al. (2023), https://doi.org/10.1038/s41586-023-06808-9 (tissue preparation, MERFISH imaging and CCF registration).

The 3D CSV exports cube bounds, volume, sampled cells per CCF mm³ and contributing section IDs. The 2D CSV exports a single section with projected square area and cells per projected mm². Each export includes only its own density units.

## Navigation
The grid opens in 3D. Click any preview to open a 2D heatmap. The pinned 3D grid and 2D heatmaps buttons switch between the volume and the map. Reset grid clears the cut and restores the camera without leaving the grid. The view determines the sampling geometry. Gray anatomy has no matching data. Diagonal hatching in the enlarged map marks squares below the minimum count. The CSV covers the full sampled grid in 3D or the current map in 2D.

Back to ABC cells keeps the active cell filters. Reset 3D view clears filters, cutaway, isolation and selection and fits the whole brain while retaining the selected gene. Entering ABC from Anatomy or ISH clears the previous anatomical selection.

### Coronal comparison
The five previews follow Kim et al. (2017), [Fig. 2A](https://pmc.ncbi.nlm.nih.gov/articles/PMC5870827/#F2) in layout only. We order eligible levels by Allen CCF AP position and take the middle level of each fifth, or show all if five or fewer. Previews always use the recorded sections and 2D color scale, including alongside the 3D grid. Each AP label is the mean registered position of that section. Gray tissue is the CCF reference. No missing measurements are inferred.
