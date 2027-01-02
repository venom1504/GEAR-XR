import test from 'node:test';
import assert from 'node:assert/strict';
import { layerIndex } from './public/cnn-layers.js';
import { volumeMesh, projectVolume } from './public/cnn-volume.js';
import { projectGraph } from './public/network.js';

const rows = [
  {
    id: 'file:gene',
    topic: 'files',
    title: 'Expression data',
    path: 'research/mouse-expression.csv',
  },
  {
    id: 'file:runner',
    topic: 'files',
    area: 'Office',
    title: 'Runner',
    path: 'runner',
    bots: ['ml-smoke'],
  },
  { id: 'preset:ml-smoke', topic: 'ml', title: 'KNN', preset: 'ml-smoke' },
  { id: 'test:runner', topic: 'tests', area: 'Office', title: 'Check', fileId: 'file:runner' },
  { id: 'run:1:passed', topic: 'ml', title: 'Done', preset: 'ml-smoke' },
  { id: 'archive:1', topic: 'journalBot', title: 'KNN mentioned', source: 'Discord archive' },
];
const meshFor = (entries) => volumeMesh(layerIndex(projectGraph(entries), entries));
const home = { scale: 1, x: 0, y: 0, yaw: 0, pitch: 0 };

test('3D layers distinguish record points, cross-layer links and surface texture', () => {
  const mesh = meshFor(rows);
  assert.deepEqual([...mesh.records.keys()].sort(), rows.map((r) => r.id).sort());
  assert.ok(mesh.fabric.every((p) => !p.row));
  assert.deepEqual(mesh.fibers.map((pair) => pair.map((p) => p.row.id)).sort(), [
    ['file:runner', 'preset:ml-smoke'],
    ['file:runner', 'test:runner'],
  ]);
  assert.ok(mesh.threads.every((p) => p.slot.group.rows.length > 0));
  const history = meshFor(rows.slice(0, 2));
  assert.equal(history.fibers.length, 0);
  assert.equal(history.records.size, 2);
  assert.equal(meshFor([]).threads.length, 0);
});

test('3D orbit keeps all dots and the orb visible until explicitly zoomed', () => {
  const mesh = meshFor(rows);
  for (const [w, h] of [
    [1180, 572],
    [211, 550],
    [780, 162],
    [205, 273],
  ]) {
    for (let i = 0; i < 14; i++) {
      const { center, radius } = projectVolume(
        mesh,
        w,
        h,
        { ...home, yaw: i * 0.49, pitch: Math.sin(i) * 1.2 },
        i * 1.35,
      );
      assert.ok(
        center.x >= radius &&
          center.y >= radius &&
          center.x + radius <= w &&
          center.y + radius <= h,
      );
      assert.ok(
        mesh.points.every(
          (p) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h && Number.isFinite(p.z),
        ),
      );
    }
  }
});

test('ambient movement deforms the surface in depth and respects a frozen clock and camera reset', () => {
  const mesh = meshFor(rows);
  const snapshot = (time, view = home) => {
    projectVolume(mesh, 1200, 550, view, time);
    return [...mesh.records.values()].map((p) => [p.x, p.y, p.z]);
  };
  const first = snapshot(1);
  assert.deepEqual(snapshot(1), first);
  assert.ok(snapshot(2).every((p, i) => p[2] !== first[i][2]));
  const rotated = snapshot(1, { ...home, yaw: 0.7 });
  assert.ok(rotated.every((p, i) => p[0] !== first[i][0] && p[2] !== first[i][2]));
  const zoom = snapshot(1, { ...home, scale: 2 });
  assert.ok(zoom.every((p, i) => Math.abs(p[0] - 600 - 2 * (first[i][0] - 600)) < 0.0001));
  assert.deepEqual(snapshot(1), first);
});
