import { voxelOffset } from './mouse-annotation-utils.js';

// Only registered CCF coordinates are used. A flat reference plane cannot follow
// the warping of a source tissue section; cell-assigned regions stay separate.
export function sectionAnatomy({ template, labels, volume, frame, ap }) {
  const a = template.preview_affine_ras_mm;
  const shape = template.preview_dimensions;
  const plane = Math.round((frame[1][0] * ap + frame[1][3] - a[1][3]) / a[1][1]);
  const width = shape[0],
    height = shape[2];
  const ids = new Uint16Array(width * height),
    intensities = new Uint8Array(width * height);
  if (plane >= 0 && plane < shape[1]) {
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = voxelOffset([x, plane, height - 1 - y], shape);
        ids[y * width + x] = labels[i];
        intensities[y * width + x] = volume[i];
      }
  }
  const ml = (x) => (a[0][0] * x + a[0][3] - frame[0][3]) / frame[0][2];
  const dv = (y) => (a[2][2] * (height - 1 - y) + a[2][3] - frame[2][3]) / frame[2][1];
  return {
    ids,
    intensities,
    width,
    height,
    plane,
    ml0: ml(-0.5),
    ml1: ml(width - 0.5),
    dv0: dv(-0.5),
    dv1: dv(height - 0.5),
  };
}
export function gridRegionCounts(points, indices, section, step, apBin = null) {
  const squares = new Map();
  for (const i of indices) {
    if (
      apBin === null
        ? points.sections[i] !== section
        : Math.floor(points.positions[i * 3] / step) !== apBin
    )
      continue;
    const x = points.positions[i * 3 + 2],
      y = points.positions[i * 3 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const key = `${Math.floor(x / step)},${Math.floor(y / step)}`;
    let counts = squares.get(key);
    if (!counts) squares.set(key, (counts = new Map()));
    const region = points.regions[i];
    counts.set(region, (counts.get(region) || 0) + 1);
  }
  return squares;
}
