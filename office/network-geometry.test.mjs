import test from 'node:test';
import assert from 'node:assert/strict';
import { groups, hitTest, projectGraph } from './public/network.js';
import { recordPositions, networkCurve } from './public/network-geometry.js';

const topics = Object.keys(groups);
const records = Array.from({ length: 1200 }, (_, i) => ({
  id: 'record:' + i, topic: topics[i % topics.length], title: 'Record ' + i,
}));
const blocked = [
  { x: -75, y: 30, w: 150, h: 30 },
  { x: -155, y: -142, w: 125, h: 26 },
  { x: 40, y: 108, w: 112, h: 22 },
];
const core = { xp: 750, yp: 448, core: true };
const link = (a, b, trunk = false) => ({ a, b, trunk, points: new Float32Array(26), bend: 0.07 });

for (const edge of [true, false]) {
  const view = edge ? 'Edge labels' : 'Organic network';
  const options = { edge, width: edge ? 940 : 1296, height: 720, cx: core.xp, cy: core.yp };
  test(view + ' keeps every record on the map, clear of labels and stable across updates', () => {
    const graph = projectGraph(records);
    const anchors = new Set(['brain', ...graph.topics.keys(), 'record:0']);
    for (const size of [options, { edge, width: 355, height: 485 }]) {
      const layout = { ...size, anchors, blocked };
      const points = recordPositions(graph, layout);
      assert.equal(points.size, records.length - 1);
      for (const [id, { x, y, z }] of points) {
        assert.ok(!anchors.has(id) && graph.nodes.has(id));
        assert.ok(Math.abs(x) < size.width / 2 && Math.abs(y) < size.height / 2);
        assert.ok(Math.hypot(x, y) > 30);
        assert.ok(z >= -0.5 && z <= 0.5);
        assert.ok(!blocked.some(b => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h));
      }
      const nextGraph = projectGraph([...records, { ...records[1], id: 'new-record' }]);
      const next = recordPositions(nextGraph, layout);
      assert.ok(next.delete('new-record'));
      assert.deepEqual(next, points);
    }
  });

  test(view + ' handles a completely occluded map with bounded work', () => {
    const graph = projectGraph(records.slice(0, 20));
    const points = recordPositions(graph, {
      edge, width: 100, height: 70, anchors: new Set(['brain', ...graph.topics.keys()]),
      blocked: [{ x: -80, y: -80, w: 160, h: 160 }],
    });
    assert.equal(points.size, 20);
    for (const p of points.values()) assert.ok(Number.isFinite(p.x + p.y + p.z));
  });

  test(view + ' brings signals to the rim and connects contributions at the exact fork', () => {
    const person = { xp: 440, yp: 750, person: true };
    const trunk = link(person, core, true);
    networkCurve(trunk, { ...options, radius: 28 });
    const p = trunk.points;
    let distance = Infinity;
    for (let i = 0; i < p.length; i += 2) {
      const next = Math.hypot(p[i] - core.xp, p[i + 1] - core.yp);
      assert.ok(next < distance);
      distance = next;
    }
    assert.ok(Math.abs(distance - 27.5) < 0.001);
    person.fork = { xp: p[12], yp: p[13] };
    const commit = link({ xp: 829, yp: 151 }, person);
    networkCurve(commit, options);
    assert.deepEqual([...commit.points.slice(-2)], [p[12], p[13]]);
    for (const e of [trunk, commit]) {
      assert.deepEqual([...e.points.slice(0, 2)], [e.a.xp, e.a.yp]);
      for (let i = 0; i < e.points.length; i += 2) {
        const x = e.points[i], y = e.points[i + 1];
        assert.ok(x >= e.left && x <= e.right && y >= e.top && y <= e.bottom);
        assert.equal(hitTest([], [e], x, y), e);
      }
    }
  });
}

test('Edge labels wraps cross-map links around the orb', () => {
  const edge = link({ xp: 350, yp: 448 }, { xp: 1150, yp: 448, hub: true });
  networkCurve(edge, { edge: true, width: 940, height: 720, cx: 750, cy: 448 });
  assert.ok(Math.abs(edge.points[13] - 448) > 240);
  assert.equal(hitTest([], [edge], 750, 448), undefined);
});
