import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cubeWorldCenter, visibleCubes } from '../dist/abc-grid-3d-utils.js';
const meta = JSON.parse(
  readFileSync(new URL('../dist/assets/mouse-cells/metadata.json', import.meta.url)),
);
const template = JSON.parse(
  readFileSync(new URL('../dist/assets/mouse-ccf/template.json', import.meta.url)),
);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7);
test('3D cube centers use all three CCF axes and the existing brain transform', () => {
  const frame = meta.coordinate_frame.ras_affine_from_ccf_mm,
    step = 0.2;
  const base = cubeWorldCenter({ layer: 30, row: 20, col: 28 }, step, frame, template);
  const ap = cubeWorldCenter({ layer: 31, row: 20, col: 28 }, step, frame, template);
  const dv = cubeWorldCenter({ layer: 30, row: 21, col: 28 }, step, frame, template);
  const ml = cubeWorldCenter({ layer: 30, row: 20, col: 29 }, step, frame, template);
  close(ap[2] - base[2], 0.04);
  close(ap[0], base[0]);
  close(ap[1], base[1]);
  close(dv[1] - base[1], -0.04);
  close(ml[0] - base[0], 0.04);
});
test('3D instances retain observed zeros but omit missing, low-count and unavailable Z values', () => {
  const bins = [
    { value: 0, z: -1 },
    { value: 2, z: 1 },
    { value: null, z: null },
    { value: 1, z: null },
  ];
  assert.deepEqual(visibleCubes(bins), [bins[0], bins[1], bins[3]]);
  assert.deepEqual(visibleCubes(bins, 'z'), [bins[0], bins[1]]);
});
