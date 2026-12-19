# Prototype browser checks

Local test on macOS 26.6.2 arm64, headless Chrome 159.0.8154.112 at 1536 × 960. Three alternating runs per real specimen in fresh browser contexts over localhost. Times are medians with the observed range in parentheses. The timer starts before selecting the dataset or ABC gene mode, after the mouse controls appear.

| Metric | ABCA-2, original loader | ABCA-1, progressive loader |
| --- | ---: | ---: |
| Eligible cells | 1,035,684 | 2,563,364 |
| Cell blocks | 1 | 33 |
| First overview draw, ms | No overview | 126.3 (119.3–140.9) |
| Counts and measured Met ready, ms | 939.0 (934.5–942.3) | 1,351.7 (1,338.4–1,362.4) |
| Switch from Met to Gad2, ms | 137.1 (121.4–139.3) | 99.3 (94.1–99.7) |
| Encoded asset bytes through gene switch | 35,163,912 | 89,126,490 |
| Reported JS heap after switch, MB | 247.3 | 379.9 |
| Median / p95 animation interval during rotation, ms | 16.7 / 16.7 | 16.7 / 16.7 |

The ABCA-1 preview uses 2,639,563 of 83,683,900 compressed cell bytes. The viewer draws it while additional blocks load. The preview mark records a Three.js draw submission. Readiness and gene switching use visible status text. Animation intervals sample 60 requestAnimationFrame callbacks per run, roughly 60 callbacks/s in both cases. These measurements do not establish headset or GPU throughput. JS heap is a snapshot, not peak process or GPU memory. Results compare different cohorts and cannot isolate the speedup of any one technique. Network performance on the hosted site will vary. No synthetic extrapolations, device comparisons or WebGPU claims are included.

## Repeat

Serve the prototype with `python3 -m http.server 8792 --bind 127.0.0.1 --directory dist`. From a second terminal in the prototype directory, with Chrome and Playwright available, run the following. Set GEAR_PLAYWRIGHT to the module path if it is installed externally.

```sh
node scripts/profile-abc.cjs http://127.0.0.1:8792 1 2 1 2 1 2
node scripts/check-abc1.cjs http://127.0.0.1:8792
```

The browser checks exercised cancellation, switching back to ABCA-2, cell selection and ID lookup, sections, measured genes, estimates, 3D grids and 25 µm heatmaps. The unit tests reassembled blocks in reverse order and rejected a damaged block and an incomplete manifest. The separate Python source audit checked all 2,563,364 records and all 51,267,280 packaged float32 measurements. No mismatches were found. Coordinates and confidence scores use the documented packing tolerances in the audit script. This checks data preservation during processing, not biological accuracy of the original registration.
