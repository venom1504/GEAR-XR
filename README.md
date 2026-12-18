# GEAR-XR

A browser-based 3D viewer for reference brain anatomy, measured RNA expression,
and cell-type annotations. This is a student-developed research prototype; it is
not a diagnostic tool or a validated model of autism or childhood development.

[Open-source software · AGPL-3.0-only](#licensing) · [Main viewer](dist/) · [Prototype](protooype/)

## Current views

| View | Data shown | Interpretation |
| --- | --- | --- |
| Human cortical gene expression | BigBrain-derived cortical surface, DKT labels, HPA regional RNA evidence and a 20-gene candidate library | Expression studies and reference anatomy come from different specimens. Anatomical-name matching is not pointwise registration. |
| ABC mouse gene expression | Measured Zhuang-ABCA-2 RNA for 20 packaged mouse genes, joined to registered cell centers | Adult wild-type mouse RNA; not protein abundance, human development, or an autism case/control comparison. |
| ABC mouse cell types | Class, subclass and neurotransmitter annotations on the same eligible cell centers | Taxonomy assignments and confidence scores, not directly measured cell functions. |
| Allen mouse ISH expression | Six genes across separate source experiments and regional summaries | Different specimens and earlier anatomical boundaries; not a voxel-registered expression overlay. |
| Protein structures | Independent supplied structures and predicted models for the human library | Separate coordinates and scale. The cell/nucleus transition is schematic; RNA does not establish local protein abundance. |

The ABC viewer includes all 1,035,684 eligible, labeled, CCF-registered cells in
its pinned release. Coverage gaps and source-section spacing are preserved;
no cells are mirrored or interpolated. Its 20 packaged measured genes differ
from the human candidate library. Met is the only symbol overlap; an unmeasured
gene is unavailable, not zero.

The public website uses `dist/`. The separate preview uses `protooype/dist/`.
The historical spelling `protooype` is retained for deployment compatibility.
The preview was reset to an exact copy of public release `a4789f1` on December 10,
2026. It now previews a black background and neutral anatomy on that baseline;
the public design remains unchanged. Historical prototype research remains
outside its published directory.

## Run locally

Serve the static files from the repository root:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8765/`. Use a modern browser with WebGL, streaming fetch,
Web Crypto and gzip decompression support. Localhost provides a secure context
for the integrity checks. The first ABC load transfers approximately 30 MB and
prepares over a million cell records. Its loader reports progress for each named
step, rather than estimating an overall completion percentage.

For the preview, serve `protooype/dist` instead. Neither site requires a frontend
build step. Runtime Three.js modules are supplied in the assets directory.

## Viewer controls

Drag to rotate. Use +/− to zoom, or hold Ctrl/⌘ while scrolling. Ordinary
scrolling stays with the page. Camera controls use the same text labels across
human and mouse views. Headset entry is shown only when immersive VR is supported.

In protein view, predicted residues below confidence 50 are hidden by default;
the labeled checkbox shows the complete supplied chain. The model is framed
around the displayed coordinates, and the source file remains unchanged.

Methods, limitations and references are collected at `methods.html`, linked from
every atlas. Detailed source tables and processing records remain available.

## Checks and maintenance

With Node.js 22 or newer:

```sh
npm ci
npm run format:check
npm test
npm test --prefix protooype
```

`npm run format` formats app-owned top-level JavaScript, CSS and HTML in both
published directories. Scientific JSON, binary datasets, original research
inputs and vendored libraries are deliberately excluded. The formatter version
is pinned in `package-lock.json`.

GitHub Actions runs formatting and both data-test suites on pushes and pull
requests. The workflow is in `.github/workflows/checks.yml`. Tests cover source
checksums, exact cell identifiers, coordinate transforms, expression joins,
regional rankings, missing values, selection boundaries and measured loading
progress. They do not establish biological validity or substitute for expert
review.

Optional browser regression checks are in `scripts/check_cells_browser.cjs` and
`scripts/check_cell_expression_browser.cjs`. They require Playwright and an
installed Chrome browser; set `GEAR_PLAYWRIGHT` to its module path and
`GEAR_QA_URL` to the local server. Physical headset validation remains separate.

### Audit ABC cell IDs

In either ABC mode, use **Find by source cell ID** to open a registered cell's
details. Paste the complete decimal ID. Filters stay in place.

Run the following from the repository root with Python 3.10+, Node 22+, Chrome,
and Playwright (installed locally or via the GEAR_PLAYWRIGHT path above).

```sh
python3 scripts/audit_cell_ids.py --full
```

For the deployed sites, use one of these commands:

```sh
python3 scripts/audit_cell_ids.py --live main --full
python3 scripts/audit_cell_ids.py --live prototype --full
```

Live mode prints the target URL and captures the files served to a fresh Chrome
session. It compares all eligible cell records with the pinned Allen CSVs.
Both ABC modes get three reference ID searches, invalid input checks and six
canvas clicks compared with search results. With --full, the checker also
submits every ID to the deployed form in each mode, checking coordinates,
section and ID, plus measured Met values in expression mode. This happens in
the browser, with layout and scrolling suppressed for the batch. It does not
send one server request per cell. Only local mode runs isolated 3D rays.
Use --live main without --full to skip the exhaustive form loop.
A network error or a release incompatible with the pinned data fails the run.
There is no fallback to a local viewer.

The initial run caches the two Allen CSVs (~375 MB) in ~/.cache/gear-abc.
Use --cache PATH to reuse existing cells.csv and coords.csv. Later runs use the
cached copies after checking their hashes. No model calls or API keys are needed.
In local mode, omit --full for just the Python source comparison. Any failure exits nonzero.

The audit reproduces the eligibility rules and compares every exported row
in order, including the full ID, CCF position, region, section, cluster and
confidence fields. It does not re-download the expression matrix.
The local browser test starts a temporary server. In each mode it casts one
ray per isolated point, clicks six positions in the combined scene, then
simulates each hit index and submits the search form to compare panel text.
The exhaustive panel loop suppresses scrolling and layout. It checks the
default gene (Met) in expression mode. Overlapping points can obscure one
another at a given camera angle.

## Code organization

- `dist/atlas-ui.js`: dataset navigation and lazy mouse-view loading.
- `dist/app.js`: human cortical and independent molecular views.
- `dist/mouse-atlas.js`: mouse anatomy, camera, region selection and slices.
- `dist/mouse-cells.js`: ABC modes, cell annotations and selection controls.
- `dist/mouse-cell-expression.js`: measured ABC RNA selection and legend.
- `dist/*-utils.js`: data decoding, coordinate/filter helpers and loading counts.
- `scripts/`: extraction, source verification and optional browser checks.
- `research/`: pinned manifests, source audits and verification fixtures.
- `tests/`: data and calculation checks.

## Sources and reproducibility

- [ABC cell processing and RNA methods](ABC_CELLS.md).
- [Earlier Allen ISH expression methods](MOUSE_EXPRESSION.md).
- [Human RNA sources and anatomical crosswalk](dist/assets/expression-methods.html).
- [Human regional candidate ranking methods](dist/assets/regional-ranking-methods.html).
- [Brain atlas references](dist/assets/ATLAS_REFERENCES.txt).

Derived browser files retain source identifiers, provenance and checksums.
Extraction scripts read official pinned inputs; large downloads belong in an
external cache rather than the repository. Consult each method document for
its input versions, dependencies, exclusions and limitations before rebuilding.

## Scope and limitations

The current measurements do not provide a childhood/adolescent developmental
timeline or establish the cause of autism. Future developmental-data integration
requires appropriate source data, anatomical mapping and scientific review.
No expression values should be inferred from an absent gene, missing region or
gap in spatial coverage. Numerical checks confirm implementation consistency,
not clinical usefulness, causal claims or exact biological boundaries.

## Licensing

Copyright © 2026 GEAR-XR contributors.

All original GEAR-XR software published in this repository is licensed under
the [GNU Affero General Public License, version 3 only](LICENSE)
(AGPL-3.0-only), unless a file explicitly states otherwise. This includes
the [main viewer](dist/), [prototype](protooype/), data-processing scripts,
research software, verification tools and tests. Both viewers run directly
from their browser source files. The software comes without warranty to
the extent permitted by law.

You may use, modify and redistribute the viewer code, including commercially,
under the license terms. If you run a modified version over a network, prominently
offer its users the corresponding source of that version at no charge. See
sections 4–6 and 13 for source and notice obligations.

The software license excludes scientific datasets, anatomical models,
research records, documentation, branding and media. It grants no trademark
rights. Third-party code and materials retain their own licenses. See the
[main viewer notices](dist/NOTICE.txt) and [prototype notices](protooype/dist/NOTICE.txt).
The [BigBrain license](dist/assets/BIGBRAIN_LICENSE.txt) includes a
noncommercial restriction. Check the applicable terms before redistributing
or commercially using the full bundle.
