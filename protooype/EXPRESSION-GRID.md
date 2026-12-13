# ABC expression grid

Prototype only: Allen mouse atlas → ABC gene expression → Expression grid.

Uses existing exact-cell-ID-aligned Zhuang-ABCA-2 measured RNA and registered cell centers. One real recorded coronal section at a time; no interpolation across section gaps. Region and cell-type filters intersect the section. The cutaway changes 3D visibility only, not grid inclusion.

Each CCF-projected square has a chosen side length (default 0.2 mm, area 0.04 mm²). Density is **cells with RNA > chosen threshold divided by full projected square area**, in cells/projected mm². This combines cell abundance and expressing-cell fraction. It is not RNA molecules per mm². Boundary squares are not tissue-fraction corrected; registered CCF projected area is not native tissue area. Minimum measured cells per square defaults to 10; excluded or empty squares are missing rather than zero.

Alternate metrics: fraction above threshold, or mean of supplied Allen log2-normalized RNA including zeros. Normalized log values must not be summed as molecules. Threshold default is zero; this is an exploratory setting, not a validated biological cutoff.

Z = (square metric − reference mean) / sample SD (denominator n−1). Every eligible square in the current section/filters has equal weight. Settings and filters change the reference. Reference count, mean and SD are shown. Fewer than two squares or zero SD gives unavailable Z. Blue/white/red show below/near/above average; color clips at ±3, while CSV retains exact scores. This is descriptive spatial standardization, not a significance test, autism/control inference or cross-species normalization.

No mm³ mode: effective sampled tissue thickness/volume and a tissue-occupancy mask have not been verified. Recorded-section spacing does not establish sampled volume. Real observed zeros remain zeros; missing data remain missing. CSV includes raw metrics, settings, filters, coordinates and reference statistics.

Source: https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-2.html

Checks include independent synthetic density, threshold, zero/missing-value and sample-SD calculations; exact section/filter isolation; constant-reference handling; and real Met-section count conservation (35,396 cells, 835 with RNA > 0).
