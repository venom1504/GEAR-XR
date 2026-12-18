# GEAR-XR prototype

The prototype starts from an exact copy of the public website's release
`a4789f1d1422638cdf219c5d0574c05c4e85d48b`, synchronized December 10, 2026.
All 132 baseline files were compared using SHA-256. `BASELINE.json` records that original copy.

## Current design preview

The prototype uses square panels and controls, Arial typography, compact headings
and flat gene rows. It retains a black background, neutral controls and whitish
human reference anatomy. Mouse Anatomy mode retains the Allen region palette;
ABC mode uses white reference anatomy around the colored cells. Cell-type colors,
RNA scales and protein confidence colors are
preserved. The original HPA data, geometry and mouse data modes are retained.
This design is published only to the prototype; the public website retains its
existing design.

- `dist/`: the copied public website, including its data, controls and methods page.
- `tests/`: the matching public website tests.
- `research/` and older method documents: preserved historical work, outside the served website.

## Human dataset modes (December 10, 2026)

- **HPA regional candidates** retains the existing ranking and protein view as the default.
- **Anatomy** uses DKT parcel colors and a cortex-opacity control.
- **Allen regional RNA** offers all 20 project genes, 62 individual probes and six
  adult reference donors. Samples are summarized within donor, then donor means receive
  equal weights. Forty of 64 surface parcels have conservative anatomical-name matches.
- **Human cell types** displays all 15,603 nucleus records and 75 labels in the linked
  Allen MTG AIT package, using source t-SNE coordinates. These are similarity coordinates,
  not anatomical positions in the cortex.
- **Human autism-study sections** browses NRXN1/CNTNAP2 experiments from donors aged
  2–14: 35 experiments and 321 real tissue sections, with age/group filters and separate
  stain/detection-mask views.

Source identities, selection rules, hashes and reproducible preparation scripts are
included under `research/`, `scripts/` and the human data assets. See `HUMAN_ALLEN.md`
and the served `methods.html#human-data`. New human datasets load only when selected.
The former About landing page and demonstration assets remain excluded. A standalone About page now lists the team, UCSC project context, contact email and citation guidance.

Future prototype changes belong here, separate from root `dist/`. Include
`[skip render]` in prototype-only commits and deploy only `prototype-xr`.
The Render build check must validate `protooype/dist/index.html`,
`protooype/dist/assets/brain-v2.bin` and
`protooype/dist/assets/mouse-ccf/annotation.json`.

## Licensing

The original prototype software is part of GEAR-XR and licensed under
[GNU AGPL version 3 only](../LICENSE) (AGPL-3.0-only).
See the [project licensing scope](../README.md#licensing) and
[separate data and third-party notices](dist/NOTICE.txt).
