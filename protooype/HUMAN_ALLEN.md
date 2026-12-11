# Human data modes in the prototype

This is a prototype-only addition. Root `dist/`, the production website, and mouse
features are unchanged. The initial human view remains the existing HPA ranking
and protein viewer. The new selector adds four complementary modes.

## Anatomy and adult regional RNA

BigBrain/DKT geometry is retained. Anatomy mode uses the FreeSurfer label colors;
an opacity control runs from 15% to 100%, initially 100%. No geometry is changed.

The Allen Human Brain Atlas snapshot contains all 20 project genes, 62 probes and
3,702 tissue samples from six donors aged 24–57. Each probe remains separate. The
lowest probe ID is the default, not a quality recommendation. Detection/reliability
filtering is not applied. KMT5B is recovered via historical SUV420H1 and verified
using Entrez ID 51111.

Forty of 64 DKT parcels have conservative same-name matches, respecting hemisphere
and retaining source subdivisions. The other 24 parcels are unmapped. Values are
mean log2 normalized microarray signals within each donor, then an equal-weight
mean across available donors. Empty regions remain missing, not zero; hemispheres
are never mirrored. This is an approximate anatomical-name crosswalk, not a spatial
registration, voxel map, protein map or pediatric/autism-control dataset. CSV
exports contain the selected region's exact source wells, values, areas and donors.

## Human cell types

All 15,603 `obs` records in Allen's `Human_MTG_SMART_seq_08082025.h5ad` package
are included, covering 75 types and eight adult reference donors. The original
publication reports 15,928 nuclei; this viewer reports the actual linked package
count and does not infer why the release counts differ. Unknown age remains missing.

Source t-SNE coordinates are explicitly joined to metadata by nucleus ID. The graph
shows transcriptomic similarity rather than anatomical positions. No cells are
scattered into BigBrain. Filters select donor, cell class and type; the palette can
show class, subclass or type. A nucleus can be inspected by click or ID search and
visible records exported. The UI palette is categorical display styling, not a
source anatomical segmentation. The extraction uses HTTP range reads to retrieve
less than 5 MB of metadata without the 1.9 GB expression matrix.

## Human autism-study ISH sections

The complete saved Allen Product 26 catalog identifies 35 NRXN1/CNTNAP2 experiments,
including autism and control donors aged 2–14. All 321 non-failed source sections are
listed. Age/group filters select actual specimens, not a developmental time series.
The slider selects real source section numbers and does not assume uniform physical
spacing. Original stain and Allen detection-mask views are separate. Detection-mask
colors represent detection probability, not calibrated cross-donor RNA concentrations.
No case/control effect is estimated, and no images are registered to BigBrain.

The viewer loads detailed original-color images directly from Allen with
`downsample=3&quality=100` (about 16 times the pixels of the earlier preview).
No grayscale, brightness or contrast filters are applied. Fit, drag-to-pan, zoom
and a 1:1 image-pixel button change only the viewport, preserving the aspect ratio.
A direct Allen viewer link opens the source's full scan. Loading and errors remain
visible until the detailed image is ready. The 70 original low-resolution previews
are retained as archived source assets with their recorded hashes.

## Sources and reproduction

- [Allen microarray documentation](https://brain-map.org/support/documentation/human-brain-atlas-microarray-data)
- [Hawrylycz et al., 2012](https://doi.org/10.1038/nature11405)
- [Allen MTG taxonomy and h5ad source](https://brain-map.org/our-research/cell-type-taxonomies/human-mtg-smart-seq-taxonomy)
- [Hodge et al., 2019](https://doi.org/10.1038/s41586-019-1506-7)
- [Allen human ISH documentation](https://brain-map.org/support/documentation/human-brain-atlas-in-situ-hybridization-ish-data)
- [Allen terms](https://alleninstitute.org/legal/terms-of-use)

`research/human-allen` contains the original query responses, URLs and hashes.
`research/human-cells/manifest.json` pins the h5ad ETag, retrieved source blocks and
output hash. `research/human-ish` preserves the complete catalog, expanded experiment
records, exact queries and cached-image checksums.

From `protooype/`, run `python3 scripts/prepare_human_allen.py`,
`python3 scripts/prepare_human_ish.py`, or `python3 scripts/prepare_human_cells.py`.
The cell extractor requires numpy/h5py and network access. The ISH builder caches
source images using the saved verified experiment response. Run `npm test` to
verify source identities, count reconciliation, missing values, donor weighting,
filter intersections and image hashes.
