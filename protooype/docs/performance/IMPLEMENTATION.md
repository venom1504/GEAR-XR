# Zhuang-ABCA-1 in the prototype

From the mouse atlas, choose **Zhuang-ABCA-1** under **MERFISH dataset**. The first selection from Anatomy opens measured RNA. The ABC mode buttons switch between genes and cell types. The selected dataset stays active across modes. Switching specimens cancels pending work, clears filters, cell details and grid state, and releases the old geometry, material and color texture.

## How loading works

1. The offline builder partitions CCF points at the median of the widest axis five times. A fixed seed shuffles each leaf. Every 32nd point from each leaf forms the 80,128-cell overview. The other points form 32 nonoverlapping blocks. The full cell order is the overview followed by the numbered blocks. All RNA values are matched by ID in this order.
2. The viewer loads the overview first. Three concurrent requests then prioritize visible blocks and distance to the camera. The player can rotate and zoom while the remaining data arrives. Blocks are verified by SHA-256, decompressed and transformed to viewer coordinates in a module worker. Buffers transfer back without copying between threads. If worker construction is unavailable, the same decoder runs on the page. The site needs HTTPS or localhost, WebGL, Web Crypto and gzip DecompressionStream support.
3. Each block goes to its declared row interval regardless of arrival order. A final digest covers the entire aligned, unpacked cell buffer. Search, full counts and grids use the full verified cohort. A bad block stops loading and offers a retry. Browser HTTP caching follows the host headers.
4. Each block has a THREE.Points geometry and bounding sphere. During camera motion, distant dense blocks draw a deterministic subset of matching cells, reducing detail as frame intervals grow. The overview, nearby blocks and small selections keep full detail. A 140 ms idle timer restores full detail. Filtered indices retain their original row mapping.
5. Switching genes changes a scalar float attribute per point and a scale uniform. A WebGL vertex shader looks up the color in a 256-entry texture. A bounded cache holds up to three measured gene vectors. Zeros remain measured values. Missing estimates stay distinct. Neighbor estimates are optional for the cell view and never supply the measured grid.

## Rebuild and verify

Run from the prototype directory with Python 3.11+, NumPy, pandas, nibabel, h5py and SciPy. Use a separate cache outside the repository for each specimen. The builders obtain missing files listed in the pinned Allen manifest and verify their checksums. The H5AD and intermediate monolithic binary stay outside the site.

```sh
CACHE="$HOME/gear-cache/abc1"
python3 scripts/prepare_mouse_cells.py --abc1 --cache "$CACHE"
python3 scripts/prepare_mouse_cell_expression.py --abc1 --cache "$CACHE"
python3 scripts/estimate_neighbors.py --abc1-cache "$CACHE"
python3 scripts/audit_abc1.py --cache "$CACHE"
npm test
```

## Adding a larger specimen

Use a separate asset root and pin the new specimen's expression, taxonomy, metadata, coordinate and annotation sources. Verify the frame, section labels, identifier width, region codes and confidence fields before reusing the builder. Adjust the depth in spatial_chunks.py to keep leaves near 80,000 rows. Resize the overview stride if its download grows too large. Rebuild all gene and estimate arrays in the new order, add a selector and register the new paths in the viewer. Check ID uniqueness, all source labels and all packaged values with an independent audit. Add new fixture counts and test switching specimens mid-download.

All blocks ultimately load. Before moving to much larger cohorts, profile peak memory and consider a separate query index for filtering and analysis so off-screen geometry can be evicted. Display subsampling must never determine a scientific count.
