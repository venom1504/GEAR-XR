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
preserved. Data, geometry, source measurements and selection controls are unchanged.
This design is published only to the prototype; the public website retains its
existing design.

- `dist/`: the copied public website, including its data, controls and methods page.
- `tests/`: the matching public website tests.
- `research/` and older method documents: preserved historical work, outside the served website.

Prototype-only human microarray controls, the old About page and demonstration
assets are not part of this served copy. Earlier versions remain in Git history;
a local backup also preserves the previous prototype and original theme draft.

Future prototype changes belong here, separate from root `dist/`. Include
`[skip render]` in prototype-only commits and deploy only `prototype-xr`.
The Render build check must validate `protooype/dist/index.html`,
`protooype/dist/assets/brain-v2.bin` and
`protooype/dist/assets/mouse-ccf/annotation.json`.
