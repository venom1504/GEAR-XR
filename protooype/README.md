# GEAR-XR prototype

The published prototype is an exact copy of the public website's release
`a4789f1d1422638cdf219c5d0574c05c4e85d48b`, synchronized December 10, 2026.
All 132 published files were compared using SHA-256.

- `dist/`: the copied public website, including its data, controls and methods page.
- `tests/`: the matching public website tests.
- `research/` and older method documents: preserved historical work, outside the served website.

Prototype-only human microarray controls, the old About page and demonstration
assets are not part of this served copy. Earlier versions remain in Git history;
a local backup also preserves the previous prototype and unfinished black theme.

Future prototype changes belong here, separate from root `dist/`. Include
`[skip render]` in prototype-only commits and deploy only `prototype-xr`.
The Render build check must validate `protooype/dist/index.html`,
`protooype/dist/assets/brain-v2.bin` and
`protooype/dist/assets/mouse-ccf/annotation.json`.
