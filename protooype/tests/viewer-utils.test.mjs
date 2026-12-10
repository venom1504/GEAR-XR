import test from 'node:test';
import assert from 'node:assert/strict';
import { fitDistance, immersiveVRAvailable, wheelZoomRequested } from '../dist/viewer-utils.js';

test('camera fits the full box at wide and narrow aspect ratios', () => {
  const size = [4, 2, 3], fov = Math.PI / 4;
  // An axis-aligned camera must account for both projected width and front-face depth.
  const wide = fitDistance(size, [0, 0, 1], fov, 2, 1.1);
  assert.ok(Math.abs(wide - (1.5 + 1.1 / Math.tan(fov / 2))) < 1e-10);
  const narrow = fitDistance(size, [0, 0, 1], fov, 0.5, 1.1);
  assert.ok(narrow > wide);
  // Independently project every corner for the oblique default view.
  const d = [1.1, 0.75, 1.4];
  const norm = Math.hypot(...d), forward = d.map(x => x / norm);
  const yaw = Math.atan2(d[0], d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
  for (const aspect of [0.5, 1, 2]) {
    const distance = fitDistance(size, d, fov, aspect);
    for (const x of [-2, 2]) for (const y of [-1, 1]) for (const z of [-1.5, 1.5]) {
      const horizontal = Math.cos(yaw) * x - Math.sin(yaw) * z;
      const vertical = -Math.sin(pitch) * Math.sin(yaw) * x + Math.cos(pitch) * y - Math.sin(pitch) * Math.cos(yaw) * z;
      const depth = distance - (x * forward[0] + y * forward[1] + z * forward[2]);
      assert.ok(depth > 0);
      assert.ok(Math.abs(horizontal / (depth * Math.tan(fov / 2) * aspect)) <= 1 / 1.1 + 1e-10);
      assert.ok(Math.abs(vertical / (depth * Math.tan(fov / 2))) <= 1 / 1.1 + 1e-10);
    }
  }
  assert.ok(Number.isFinite(fitDistance(size, [0, 1, 0], fov, 1)));
  for (const direction of [[0, 0, 0], [Infinity, 1, 1], [1, 2]])
    assert.throws(() => fitDistance(size, direction, fov, 1));
  assert.throws(() => fitDistance([-1, 1, 1], d, fov, 1));
  assert.throws(() => fitDistance(size, d, fov, Infinity));
});

test('headset control is available only when immersive VR is supported', async () => {
  assert.equal(await immersiveVRAvailable(undefined), false);
  assert.equal(await immersiveVRAvailable({}), false);
  assert.equal(await immersiveVRAvailable({ isSessionSupported: async mode => mode === 'immersive-vr' }), true);
  assert.equal(await immersiveVRAvailable({ isSessionSupported: async () => false }), false);
  assert.equal(await immersiveVRAvailable({ isSessionSupported: async () => { throw Error('Blocked'); } }), false);
});

test('ordinary scrolling is reserved for the page; modified scrolling requests zoom', () => {
  assert.equal(wheelZoomRequested({}), false);
  assert.equal(wheelZoomRequested({ shiftKey: true }), false);
  assert.equal(wheelZoomRequested({ ctrlKey: true }), true);
  assert.equal(wheelZoomRequested({ metaKey: true }), true);
});
