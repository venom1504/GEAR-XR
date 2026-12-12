import { planes, voxelOffset } from './mouse-annotation-utils.js';
// Preview coordinates -> same display coordinates as the original anatomy mesh.
export function voxelToWorld(p, metadata) {
  const ras = metadata.preview_affine_ras_mm
    .slice(0, 3)
    .map((row) => row[0] * p[0] + row[1] * p[1] + row[2] * p[2] + row[3]);
  const c = metadata.display_ras_center_mm,
    s = metadata.display_scale_world_units_per_mm;
  return [(ras[0] - c[0]) * s, (ras[2] - c[2]) * s, -(ras[1] - c[1]) * s];
}
export function worldToVoxel(world, metadata) {
  const c = metadata.display_ras_center_mm,
    s = metadata.display_scale_world_units_per_mm;
  const ras = [world[0] / s + c[0], -world[2] / s + c[1], world[1] / s + c[2]];
  return ras.map((x, i) =>
    Math.round((x - metadata.preview_affine_ras_mm[i][3]) / metadata.preview_affine_ras_mm[i][i]),
  );
}
export function cutGeometry(metadata, plane, index, keepHigh = true) {
  const v = planes[plane],
    shape = metadata.preview_dimensions;
  if (!v || !Number.isInteger(index) || index < 0 || index >= shape[v.axis])
    throw Error('Invalid cut section');
  const p = [0, 0, 0];
  p[v.axis] = index;
  const corners = [
    [-0.5, -0.5],
    [shape[v.u] - 0.5, -0.5],
    [shape[v.u] - 0.5, shape[v.v] - 0.5],
    [-0.5, shape[v.v] - 0.5],
  ].map(([u, w]) => {
    const q = [...p];
    q[v.u] = u;
    q[v.v] = w;
    return voxelToWorld(q, metadata);
  });
  const origin = voxelToWorld(p, metadata),
    next = [...p];
  next[v.axis]++;
  const delta = voxelToWorld(next, metadata).map((x, i) => x - origin[i]),
    len = Math.hypot(...delta);
  const normal = delta.map((x) => ((keepHigh ? 1 : -1) * x) / len);
  return { corners, normal, constant: -normal.reduce((s, n, i) => s + n * origin[i], 0) };
}
export function cutVoxel(world, metadata, plane, index) {
  const p = worldToVoxel(world, metadata);
  p[planes[plane].axis] = index;
  return voxelOffset(p, metadata.preview_dimensions) < 0 ? null : p;
}
// Only actual, directly annotated layer siblings. Never invent layer 4 in areas without it.
export function corticalLayers(region, regions) {
  if (!region) return [];
  const layered = /,\s*layer\s+[\d/]+[ab]?$/i.test(region.name),
    parent = layered ? region.path.at(-2) : region.identifier;
  return regions.filter(
    (r) =>
      r.descendant_voxel_count > 0 &&
      r.path.at(-2) === parent &&
      /,\s*layer\s+[\d/]+[ab]?$/i.test(r.name),
  );
}

// GPU texture storage has fixed dimensions. Reallocate on plane-size changes,
// but reuse the texture for scrolling through equally sized slices.
export function createSliceTexture(canvas, makeTexture) {
  let texture = null,
    width = 0,
    height = 0;
  return {
    resize(w, h) {
      if (texture && width === w && height === h) return texture;
      texture?.dispose();
      canvas.width = w;
      canvas.height = h;
      width = w;
      height = h;
      texture = makeTexture(canvas);
      return texture;
    },
  };
}
// Cut-depth always increases toward the retained tissue, regardless of axis or side.
export function cutDepth(index, max, keepHigh) {
  return keepHigh ? index : max - index;
}
export function cutIndex(depth, max, keepHigh) {
  return keepHigh ? depth : max - depth;
}
export function maskCutPixels(image, labels, shape, plane, index, includeLabel) {
  const view = planes[plane],
    p = [0, 0, 0];
  p[view.axis] = index;
  let count = 0;
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      p[view.u] = x;
      p[view.v] = image.height - 1 - y;
      const label = labels[voxelOffset(p, shape)];
      if (label && includeLabel(label)) count++;
      else image.data[(y * image.width + x) * 4 + 3] = 0;
    }
  return count;
}
