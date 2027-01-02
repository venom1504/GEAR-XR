# Brain Organoids section (early prototype)

Open `#organoid`. It shows recorded activity from mouse dorsal forebrain organoids in 3D and two small trained networks that forecast it. Recorded, predicted and compared views are always labelled and coloured apart.

## Data

- DANDI [001374](https://dandiarchive.org/dandiset/001374) (CC BY 4.0), from Hernandez et al., Stem Cell Reports 2026, doi 10.1016/j.stemcr.2026.102832.
- All 155 dorsal organoid recordings whose file names give chip, cell line, day and date. One is excluded (chip 23196, a single recording at about ten times the firing rate of the other day-28 recordings).
- `research/organoid/extract_spikes.py` reads 31.25 s from the middle of each raw file, takes out the common signal, band-passes at 300–6000 Hz and marks troughs below five times the noise. One trough is kept within 0.5 ms and 60 µm. These are spikes per electrode, not sorted neurons.
- The April and June 2024 series on one chip are treated as different organoids: day number and date give different start dates. The train and test split is by chip, so neither can leak into the other.

## Networks

| | Next moments | Weeks ahead |
| --- | --- | --- |
| Input | 35 values: the last 500 ms at the electrode, in three surrounding rings and on the whole chip, plus usual rates | 8 values from one early recording, per 175 µm patch |
| Size | 35 → 24 → 12 → 5 | 8 → 16 → 8 → 1 |
| Output | Firing rate in five windows up to 200 ms ahead | Firing rate in that patch on a later day |

## Results on organoids the scored network never saw

Averages across organoids, with 95% bootstrap intervals.

Next 10 ms, bits gained per spike over each electrode's usual rate (13 organoids, 90 recordings):

| Method | Score |
| --- | --- |
| Full network | 0.35 (0.21 to 0.49) |
| Straight-line model, same inputs | 0.24 (0.13 to 0.36) |
| Network without other electrodes' recent activity | 0.22 (0.13 to 0.31) |

- The gain falls to 0.04 at 100–200 ms.
- Choosing which electrodes fire in the next 50 ms is only slightly better than always choosing the usual busiest: 36.0% against 34.3%.
- On the separate June batch the network beat the usual rate in 7 of 11 organoids, mean 0.21 (0.02 to 0.42).

Days 28–35 to days 45–52, typical miss per patch (11 organoids, 93 day pairs):

| Method | Miss |
| --- | --- |
| Straight-line model | 3.9× (3.6 to 4.3) |
| Network | 4.1× (3.6 to 4.5) |
| Nothing changes | 4.7× (4.1 to 5.6) |
| Average organoid that day | 6.7× (6.1 to 7.5) |

The network does not beat the straight-line model for weeks ahead.

## Limits

- The translucent body is illustrative. No scan of these organoids was found, and the chip records only the surface touching it.
- Linked pairs show synchrony, not anatomical connections. Using other electrodes' activity improves the forecast; that does not prove one causes the other.
- Firing maps compare patches recorded on both days. Unrecorded patches are never filled with zero.
- The series shown ends on day 52.

## Rebuild

From a folder holding `assets_001374.json` (the DANDI asset list: `path`, `asset_id`), run `python extract_spikes.py 0 1`, then call the functions in `research/organoid/build.py`: `score_weeks`, `score_moments`, `score_checks`, `export`, `fixture`. `results.json` holds the scores shown on the page.
