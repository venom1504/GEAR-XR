// Optional offline asset build. The server serves the checked-in mesh as-is.
// npm install --ignore-scripts --no-save --package-lock=false meshoptimizer@0.25.0
// node build-intro-model.mjs
// Derived from GEAR-XR's BigBrain gray matter cortical surfaces, registered
// to ICBM152 2009b symmetric, via ../dist/assets/brain.json and brain-v2.bin.
// Original data and this adapted mesh: CC BY-NC-SA 4.0. See
// ../dist/assets/BIGBRAIN_LICENSE.txt and the source URLs in brain.json.
// Changes: recenter, rotate (x,z,-y), simplify, bake occlusion and precentral mask.
// +X right, +Y superior, +Z posterior. Original dimensions in millimetres.
// brain.mesh: uint32 vertex count, then 12 bytes per vertex (3 int16 positions
// at 32767 / 91 units/mm, 3 normalized int8 normals, uint8 sky accessibility,
// uint8 precentral mask, zero padding byte), then uint16 triangle index triples.
// All multi-byte fields are little endian.
import { MeshoptSimplifier } from 'meshoptimizer';
import { readFileSync, writeFileSync } from 'node:fs';

const atlas = JSON.parse(readFileSync(new URL('../dist/assets/brain.json', import.meta.url)));
const src = readFileSync(new URL('../dist/assets/brain-v2.bin', import.meta.url));
if (atlas.version !== 2 || atlas.units !== 'millimetres')
  throw Error('Expected the GEAR-XR v2 atlas in millimetres');
const center = atlas.bounds[0].map((v, j) => (v + atlas.bounds[1][j]) / 2);
const n = atlas.regions.reduce((v, r) => v + r.vertexCount, 0);
const pos = new Float32Array(n * 3);
const normals = [],
  mask = new Uint8Array(n);
const tri = new Uint32Array(atlas.regions.reduce((v, r) => v + r.indexCount, 0));
let start = 0,
  nextIndex = 0;
for (const region of atlas.regions) {
  const p = new Float32Array(
    src.buffer,
    src.byteOffset + region.positionOffset,
    region.vertexCount * 3,
  );
  const norm = new Float32Array(
    src.buffer,
    src.byteOffset + region.normalOffset,
    region.vertexCount * 3,
  );
  const indices = new Uint32Array(
    src.buffer,
    src.byteOffset + region.indexOffset,
    region.indexCount,
  );
  for (let i = 0; i < region.vertexCount; i++) {
    const j = 3 * i,
      k = start + i;
    pos[3 * k] = p[j] - center[0];
    pos[3 * k + 1] = p[j + 2] - center[2];
    pos[3 * k + 2] = center[1] - p[j + 1];
    normals.push([norm[j], norm[j + 2], -norm[j + 1]]);
    mask[k] = region.name === 'precentral' ? 255 : 0;
  }
  for (const index of indices) {
    if (index >= region.vertexCount) throw Error('Out-of-range parcel index');
    tri[nextIndex++] = start + index;
  }
  start += region.vertexCount;
}
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => a.map((v) => v / (Math.hypot(...a) || 1));
const point = (i) => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]];

// Cosine-weighted sky visibility. Rasterize the original triangles from
// uniformly spaced directions on a Fibonacci sphere. Units below are pixels.
const views = 80,
  side = 448,
  scale = side / 200;
const depth = new Float32Array(side * side);
const X = new Float32Array(n),
  Y = new Float32Array(n),
  Z = new Float32Array(n);
const open = new Float32Array(n),
  total = new Float32Array(n);
for (let pass = 0; pass < views; pass++) {
  const z = (2 * pass + 1) / views - 1,
    r = Math.sqrt(1 - z * z),
    theta = pass * Math.PI * (3 - Math.sqrt(5));
  const front = [r * Math.cos(theta), r * Math.sin(theta), z];
  const right = unit(cross([0, 0, 1], front)),
    up = cross(front, right);
  depth.fill(-Infinity);
  for (let i = 0; i < n; i++) {
    const p = point(i);
    X[i] = dot(p, right) * scale + side / 2;
    Y[i] = dot(p, up) * scale + side / 2;
    Z[i] = dot(p, front) * scale;
  }
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i],
      b = tri[i + 1],
      c = tri[i + 2];
    const x = X[a],
      y = Y[a],
      bx = X[b] - x,
      by = Y[b] - y,
      cx = X[c] - x,
      cy = Y[c] - y;
    const det = bx * cy - by * cx;
    if (det <= 0) continue;
    const left = Math.ceil(Math.min(x, X[b], X[c])),
      top = Math.ceil(Math.min(y, Y[b], Y[c]));
    const bottom = Math.max(y, Y[b], Y[c]),
      last = Math.max(x, X[b], X[c]);
    for (let v = top; v <= bottom; v++)
      for (let u = left; u <= last; u++) {
        const s = (u - x) * cy - (v - y) * cx,
          t = (v - y) * bx - (u - x) * by;
        if (s < 0 || t < 0 || s + t > det) continue;
        const p = v * side + u,
          d = Z[a] + (s * (Z[b] - Z[a]) + t * (Z[c] - Z[a])) / det;
        if (d > depth[p]) depth[p] = d;
      }
  }
  for (let i = 0; i < n; i++) {
    const normal = normals[i],
      w = dot(normal, front);
    if (w <= 0) continue;
    total[i] += w;
    // Offset just outside the surface to avoid self-shadow at grazing angles.
    const u = Math.round(X[i] + dot(normal, right)),
      v = Math.round(Y[i] + dot(normal, up));
    if (Z[i] + w + 0.75 >= depth[v * side + u]) open[i] += w;
  }
}

// Weld the parcel seams, then collapse edges using both geometry and lighting.
// Keeping neighboring folds separate prevents light leaking through tiny gaps.
const ids = new Map();
const remap = new Uint32Array(n);
const attributes = new Float32Array(n * 4);
for (let i = 0; i < n; i++) {
  const p = point(i).join(',');
  if (!ids.has(p)) ids.set(p, i);
  remap[i] = ids.get(p);
  attributes.set(normals[i], 4 * i);
  attributes[4 * i + 3] = open[i] / (total[i] || 1);
}
await MeshoptSimplifier.ready;
const [indices] = MeshoptSimplifier.simplifyWithAttributes(
  tri.map((i) => remap[i]),
  pos,
  3,
  attributes,
  4,
  [0.28, 0.28, 0.28, 0.2],
  null,
  114000 * 3,
  1,
);
// Filter down to the display resolution along the surface only. In particular,
// don't blur normals across opposite sides of a deep fold.
const ring = new Map();
for (let i = 0; i < indices.length; i++) {
  const a = indices[i],
    b = indices[i % 3 === 2 ? i - 2 : i + 1];
  if (!ring.has(a)) ring.set(a, []);
  ring.get(a).push(b);
}
function soften(values, stride, amount) {
  const src = values.slice();
  for (const [i, neighbors] of ring) {
    for (let j = 0; j < stride; j++) {
      let sum = 0;
      for (const k of neighbors) sum += src[k * stride + j];
      values[i * stride + j] += amount * (sum / neighbors.length - src[i * stride + j]);
    }
  }
}
soften(pos, 3, 0.4);
soften(attributes, 4, 0.66);
soften(attributes, 4, 0.36);
const [compact, count] = MeshoptSimplifier.compactMesh(indices);
if (count > 65535) throw Error('Mesh exceeds 16-bit indices');
const out = Buffer.alloc(4 + 12 * count + 2 * indices.length);
out.writeUInt32LE(count);
for (let i = 0; i < n; i++) {
  if (i >= compact.length || compact[i] >= count) continue;
  const offset = 4 + 12 * compact[i],
    normal = unit(attributes.subarray(i * 4, i * 4 + 3));
  for (let j = 0; j < 3; j++) {
    out.writeInt16LE(Math.round((pos[3 * i + j] * 32767) / 91), offset + j * 2);
    out.writeInt8(Math.round(normal[j] * 127), offset + 6 + j);
  }
  out.writeUInt8(Math.round(255 * attributes[4 * i + 3]), offset + 9);
  out.writeUInt8(mask[i], offset + 10);
}
indices.forEach((v, i) => out.writeUInt16LE(v, 4 + 12 * count + 2 * i));
writeFileSync(new URL('public/brain.mesh', import.meta.url), out);
console.log(count, 'vertices,', indices.length / 3, 'triangles,', out.length, 'bytes');
