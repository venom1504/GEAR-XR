import test from 'node:test';
import assert from 'node:assert/strict';
import { layerIndex } from './public/cnn-layers.js';
import { volumeMesh, projectVolume, signalRoute, volumeRenderer } from './public/cnn-volume.js';
import { projectGraph } from './public/network.js';

const rows = [
  {
    id: 'file:runner',
    topic: 'files',
    area: 'Office',
    title: 'Runner',
    path: 'runner',
    bots: ['ml-smoke'],
  },
  { id: 'preset:ml-smoke', topic: 'ml', title: 'KNN', preset: 'ml-smoke' },
  { id: 'run:1:passed', topic: 'ml', title: 'Done', preset: 'ml-smoke' },
  { id: 'archive:1', topic: 'journalBot', title: 'KNN mentioned', source: 'Discord archive' },
];
const index = (entries) => layerIndex(projectGraph(entries), entries);
const home = { scale: 1, x: 0, y: 0, yaw: 0, pitch: 0 };

test('CNN maps one dot per category and keeps schematic curves out of recorded evidence', () => {
  for (const entries of [rows, rows.slice(0, 2), []]) {
    const model = index(entries);
    const mesh = volumeMesh(model);
    assert.deepEqual(
      mesh.columns.map((col) => col.length),
      [6, 6, 8, 6, 6],
    );
    assert.equal(mesh.ports.size, 32);
    assert.ok(mesh.wires.every(([a, b]) => b.slot.i === a.slot.i + 1));
    assert.equal(mesh.wires.length, 168);
    assert.equal(mesh.bands.size, entries.length ? 1 : 0);
    const ids = (list) => list.map((row) => row.id).sort();
    assert.deepEqual(ids(mesh.points.flatMap((p) => p.slot.group.rows)), ids(entries));
  }
  const model = index(rows);
  assert.equal(model.source('preset:ml-smoke'), model.source('run:1:passed'));
  assert.equal(model.source('archive:1').group.id, 'discord');
});

const sizes = [
  [1182, 575],
  [792, 220],
  [243, 540],
  [211, 272],
];
test('CNN columns line up with headings and stay in frame on phones and desktops', () => {
  const mesh = volumeMesh(index(rows));
  for (const [w, h] of sizes) {
    const { vertical } = projectVolume(mesh, w, h, home);
    for (const [i, col] of mesh.columns.entries()) {
      const positions = col.map((p) => (vertical ? p.y : p.x));
      assert.ok(positions.every((v) => Math.abs(v - ((i + 0.5) * (vertical ? h : w)) / 6) < 0.01));
    }
    for (let i = 0; i < 14; i++) {
      const { center } = projectVolume(mesh, w, h, {
        ...home,
        yaw: Math.sin(i) * 1.15,
        pitch: Math.cos(i) * 1.15,
      });
      for (const p of [...mesh.points, center]) {
        assert.ok(p.x >= p.r && p.y >= p.r && p.x + p.r <= w && p.y + p.r <= h);
      }
    }
  }
});

test('CNN direct signals clear unrelated neurons in the default layout', () => {
  const mesh = volumeMesh(index(rows));
  for (const [w, h] of sizes) {
    const scene = projectVolume(mesh, w, h, home);
    for (const [slot, origin] of mesh.ports) {
      const c = signalRoute(mesh, scene, slot);
      assert.deepEqual(c.slice(0, 2), [origin.x, origin.y]);
      assert.deepEqual(c.slice(-2), [scene.center.x, scene.center.y]);
      for (let i = 0; i <= 150; i++) {
        const t = i / 150,
          u = 1 - t;
        const coord = (a) =>
          u ** 3 * c[a] + 3 * u * u * t * c[a + 2] + 3 * u * t * t * c[a + 4] + t ** 3 * c[a + 6];
        const x = coord(0),
          y = coord(1);
        for (const q of mesh.points)
          if (q !== origin) assert.ok(Math.hypot(x - q.x, y - q.y) > q.r);
      }
    }
  }
});

test('CNN curves can flex while dots stay still and only supplied events send a spark', () => {
  const arcs = [],
    curves = [],
    trails = [],
    glows = [];
  const gradient = () => ({ addColorStop() {} });
  const ctx = {
    createRadialGradient: gradient,
    createLinearGradient: gradient,
    arc(...args) {
      arcs.push(args.slice(0, 3));
    },
    bezierCurveTo(...args) {
      curves.push(args);
    },
    lineTo(...args) {
      trails.push(args);
    },
    beginPath() {},
    moveTo() {},
    stroke() {},
    fill() {},
    fillRect() {},
    save() {},
    restore() {},
    clearRect() {},
    setTransform() {},
  };
  const canvas = { getContext: () => ctx, clientWidth: 1182, clientHeight: 575, offsetLeft: 0 };
  const volume = volumeRenderer(canvas, (_ctx, _x, _y, _r, glow) => glows.push(glow));
  const model = index(rows);
  const slot = model.source('run:1:passed');
  volume.update(model);
  volume.draw(0, new Set(), new Map());
  const first = arcs.splice(0),
    start = curves.splice(0);
  volume.draw(2, new Set(), new Map());
  assert.deepEqual(arcs, first);
  assert.notDeepEqual(curves, start);
  volume.draw(3, new Set(['knn']), new Map(), 'preset:ml-smoke');
  assert.equal(trails.length, 0);
  assert.deepEqual(glows, [0, 0, 0]);
  const mesh = volumeMesh(model);
  projectVolume(mesh, canvas.clientWidth, canvas.clientHeight, home);
  for (const [s, p] of mesh.ports) assert.equal(volume.pick(p.x, p.y).slot, s);
  volume.draw(4, new Set(), new Map([[slot, { incoming: 0.5, glow: 0 }]]));
  assert.equal(trails.length, 12);
  volume.draw(5, new Set(), new Map([[slot, { incoming: null, glow: 1 }]]));
  assert.equal(glows.at(-1), 1);
  volume.draw(6, new Set(), new Map());
  assert.equal(trails.length, 12);
  assert.equal(glows.at(-1), 0);
});
