# Mouse MERFISH viewer before streaming

The baseline is the prototype at commit `468b4e5`. Zhuang-ABCA-2 remains the default. Its mouse viewer loads metadata, fetches a single gzip binary, verifies its digest, unpacks typed arrays and prepares one Three.js Points object for 1,035,684 cells. The geometry uses a buffer of point positions and vertex colors. Each gene has a separate float32 gzip file aligned to this fixed cell order. Gene switches reuse positions but prepare colors on the CPU.

This already avoids individual cell meshes and loading all genes at once. The main delay for a larger specimen is that the first cell must wait for the whole positions and annotations file. One bounding sphere also provides little help when only a small part of the cloud is in view. Simply adding more points increases the work needed to recolor a gene and draw each frame.

The new specimen has 2,616,328 registered coordinates. Of these, 2,563,364 have a region in the viewer's ontology. A single gzip file for this cohort at level 4 was 83,541,284 bytes locally. The new layout trades a small increase in total bytes for early display, independent spatial bounds and incremental decoding. It still keeps a full CPU copy for accurate filtering, ID lookup and grids.

## Data boundaries

The [Allen Zhuang-ABCA-1 release](https://alleninstitute.github.io/abc_atlas_access/descriptions/Zhuang-ABCA-1.html) provides separate expression, metadata and coordinate tables. The log2 matrix has 4,167,870 rows and 1,122 genes. The cell metadata has 2,846,908 rows. We join by cell_label and exclude 52,964 registered cells with background or unmatched region labels. We do not assign coordinates to additional matrix rows. The viewer packages the same 20 genes as the existing demo. Both specimens use Allen CCF coordinates, but each has its own cells, regions present, sampling, gene scales and grid statistics.
