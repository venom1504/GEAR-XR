import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  voxelToWorld,
  worldToVoxel,
  cutGeometry,
  cutVoxel,
  corticalLayers,
} from '../dist/mouse-cutaway-utils.js';
import { planes, voxelOffset } from '../dist/mouse-annotation-utils.js';
const base = new URL('../dist/assets/mouse-ccf/', import.meta.url),
  metadata = JSON.parse(fs.readFileSync(new URL('template.json', base))),
  regions = JSON.parse(fs.readFileSync(new URL('regions.json', base))).regions;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} != ${b}`);
test('cut face matches the existing RAS/world transformation in every plane', () => {
  for (const [plane, v] of Object.entries(planes)) {
    const index = Math.floor(metadata.preview_dimensions[v.axis] / 2),
      g = cutGeometry(metadata, plane, index);
    for (const p of g.corners)
      close(
        g.normal.reduce((s, n, i) => s + n * p[i], g.constant),
        0,
      );
    for (const p of [[0, 0, 0], [20, 30, 40], metadata.preview_dimensions.map((n) => n - 1)])
      assert.deepEqual(worldToVoxel(voxelToWorld(p, metadata), metadata), p);
    const p = [20, 30, 40];
    p[v.axis] = index;
    assert.deepEqual(cutVoxel(voxelToWorld(p, metadata), metadata, plane, index), p);
  }
});
test('clipping discards the removed side and side reversal preserves the same cut position', () => {
  for (const [plane, v] of Object.entries(planes)) {
    const index = 60,
      high = cutGeometry(metadata, plane, index, true),
      low = cutGeometry(metadata, plane, index, false);
    const distance = (s, p) => s.normal.reduce((a, n, i) => a + n * p[i], s.constant);
    for (const delta of [-20, 0, 20]) {
      const p = [40, 40, 40];
      p[v.axis] = index + delta;
      const w = voxelToWorld(p, metadata);
      close(distance(high, w), -distance(low, w));
      if (delta) assert.equal(distance(high, w) > 0, delta > 0);
      else close(distance(high, w), 0);
    }
  }
});
test('cut picking preserves exact internal annotation labels instead of nearest outer surface', () => {
  const bytes = gunzipSync(fs.readFileSync(new URL('annotation-u16.bin.gz', base))),
    labels = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  for (const name of ['Thalamus', 'Caudoputamen', 'Primary motor area, Layer 6a']) {
    const r = regions.find((r) => r.name === name);
    assert.ok(r?.representative_voxel, name);
    for (const [plane, v] of Object.entries(planes)) {
      const voxel = cutVoxel(
        voxelToWorld(r.representative_voxel, metadata),
        metadata,
        plane,
        r.representative_voxel[v.axis],
      );
      assert.deepEqual(voxel, r.representative_voxel);
      assert.ok(
        new Set([r.value, ...r.descendant_values]).has(
          labels[voxelOffset(voxel, metadata.preview_dimensions)],
        ),
      );
    }
  }
  assert.equal(cutVoxel(voxelToWorld([-20, 20, 20], metadata), metadata, 'coronal', 20), null);
  assert.throws(() => cutGeometry(metadata, 'coronal', -1));
});
test('layer choices are actual available siblings and do not invent missing layers', () => {
  const motor = regions.find((r) => r.name === 'Primary motor area'),
    layer1 = regions.find((r) => r.name === 'Primary motor area, Layer 1');
  const a = corticalLayers(motor, regions),
    b = corticalLayers(layer1, regions);
  assert.deepEqual(
    a.map((r) => r.value),
    b.map((r) => r.value),
  );
  assert.ok(a.some((r) => /Layer 6a$/i.test(r.name)));
  assert.ok(!a.some((r) => /Layer 4$/i.test(r.name)));
  assert.ok(a.every((r) => r.descendant_voxel_count > 0 && r.path.at(-2) === motor.identifier));
  assert.deepEqual(
    corticalLayers(
      regions.find((r) => r.name === 'Thalamus'),
      regions,
    ),
    [],
  );
});

test('switching differently sized planes reallocates GPU texture storage and releases old images', async () => {
  const { createSliceTexture } = await import('../dist/mouse-cutaway-utils.js');
  const { CanvasTexture } = await import('../dist/assets/three.core.js');
  const canvas = { width: 0, height: 0 },
    state = createSliceTexture(canvas, (c) => new CanvasTexture(c));
  let released = 0;
  const coronal = state.resize(228, 160);
  coronal.addEventListener('dispose', () => released++);
  assert.equal(state.resize(228, 160), coronal);
  const sagittal = state.resize(264, 160);
  assert.notEqual(sagittal, coronal);
  assert.equal(released, 1);
  assert.deepEqual([sagittal.image.width, sagittal.image.height], [264, 160]);
  sagittal.addEventListener('dispose', () => released++);
  const horizontal = state.resize(228, 264);
  assert.equal(released, 2);
  assert.notEqual(horizontal, sagittal);
  assert.equal(state.resize(228, 264), horizontal);
  horizontal.addEventListener('dispose', () => released++);
  state.resize(228, 160);
  assert.equal(released, 3);
});
test('increasing cut depth removes more tissue consistently on either side of all planes', async () => {
  const { cutDepth, cutIndex } = await import('../dist/mouse-cutaway-utils.js');
  for (const [plane, view] of Object.entries(planes))
    for (const high of [false, true]) {
      const max = metadata.preview_dimensions[view.axis] - 1;
      let prior = Infinity;
      for (const depth of [0, Math.floor(max / 4), Math.floor(max / 2), max]) {
        const index = cutIndex(depth, max, high);
        assert.equal(cutDepth(index, max, high), depth);
        const remaining = high ? max - index : index;
        assert.ok(remaining <= prior, plane);
        prior = remaining;
      }
    }
});
test('empty end slices have no opaque cut pixels; real pixels retain original colors', async () => {
  const { maskCutPixels } = await import('../dist/mouse-cutaway-utils.js');
  const bytes = gunzipSync(fs.readFileSync(new URL('annotation-u16.bin.gz', base))),
    labels = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
  for (const plane of ['coronal', 'horizontal', 'sagittal']) {
    const view = planes[plane],
      shape = metadata.preview_dimensions,
      width = shape[view.u],
      height = shape[view.v];
    const make = () => ({
      width,
      height,
      data: new Uint8ClampedArray(width * height * 4).fill(255),
    });
    let im = make();
    const n = maskCutPixels(im, labels, shape, plane, shape[view.axis] - 1, () => true);
    assert.equal(im.data.filter((_, i) => i % 4 === 3).filter((a) => a > 0).length, n);
    if (plane === 'sagittal') assert.equal(n, 0);
    im = make();
    const count = maskCutPixels(
      im,
      labels,
      shape,
      plane,
      Math.floor(shape[view.axis] / 2),
      () => true,
    );
    assert.ok(count > 0);
    for (let i = 0; i < im.data.length; i += 4)
      assert.deepEqual([...im.data.slice(i, i + 3)], [255, 255, 255]);
    const none = make();
    assert.equal(
      maskCutPixels(none, labels, shape, plane, Math.floor(shape[view.axis] / 2), () => false),
      0,
    );
  }
});
