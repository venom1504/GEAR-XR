import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { edgeColumns, labelPlan, layouts, mapLighting, viewColor } from './public/network-views.js';
import { contributionLines, groups, hitTest, projectGraph } from './public/network.js';
import { formationGeometry } from './public/cortex.js';
import { atlas } from './public/cortical-surface.js';

const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url)));
const sources = ['release', 'checks', 'files', 'tests', 'journalBot', 'updatesBot', 'statusBot'];
const ids = [...sources, ...catalog.map((c) => 'preset:' + c.id)];
const dimensions = new Map(
  ids.map((id) => [
    id,
    {
      w: sources.includes(id) ? 197 : 176,
      h: sources.includes(id) ? 26 : 22,
      hub: sources.includes(id),
    },
  ]),
);

test('Source colors cover the whole Network and preserve the other views', () => {
  assert.equal(layouts.indexOf('edge-labels'), 4);
  assert.equal(layouts.indexOf('organic-network'), 5);
  for (const [topic, group] of Object.entries(groups)) {
    assert.match(viewColor(3, { topic }), /^#[0-9a-f]{6}$/i);
    assert.equal(viewColor(3, { id: topic }), viewColor(3, { topic }));
    assert.equal(viewColor(1, { topic }), group[3]);
  }
  assert.equal(
    new Set(
      ['ml', 'ids', 'tests', 'release', 'files', 'checks', 'statusBot', 'team'].map((topic) =>
        viewColor(3, { topic }),
      ),
    ).size,
    8,
  );
  assert.equal(viewColor(3, { topic: 'journalBot' }), viewColor(3, { topic: 'updatesBot' }));
});

test('Network and Edge labels share the cool atlas palette with distinct signal colors', () => {
  const network = layouts.indexOf('brain');
  const networkColors = mapLighting(network);
  assert.equal(networkColors.focus, atlas.sky);
  assert.equal(networkColors.trace, '#e4f7ff');
  assert.equal(viewColor(network, { topic: 'files' }), atlas.cortex);
  const edge = layouts.indexOf('edge-labels');
  const colors = mapLighting(edge);
  assert.equal(colors.trace, atlas.selected);
  assert.equal(viewColor(edge, { topic: 'files' }), atlas.cortex);
  for (const topic of Object.keys(groups)) {
    const color = viewColor(edge, { topic });
    assert.equal(viewColor(edge, { id: topic }), color);
    assert.notEqual(color, viewColor(5, { topic }));
  }
  const person = { person: true, items: [{ id: 'commit:1' }, { id: 'push:2' }] };
  assert.deepEqual([...contributionLines(person, colors.contributions).values()], [atlas.sky, atlas.selected]);
  assert.deepEqual([...contributionLines(person, networkColors.contributions).values()], [atlas.sky, '#8fb9d9']);
  for (const form of layouts.keys()) {
    if (form === edge || form === network) continue;
    assert.equal(mapLighting(form).trace, '#ffae56');
    assert.deepEqual([...contributionLines(person, mapLighting(form).contributions).values()], ['#ffcf8e', '#ff6851']);
  }
});

test('Network boosts isolated lines while keeping dense fans below active signals', () => {
  const graph = projectGraph([
    ...Array.from({ length: 100 }, (_, i) => ({
      id: 'file:' + i, topic: 'files', title: 'File ' + i, source: 'Project files',
    })),
    { id: 'check:1', topic: 'tests', title: 'Check', fileId: 'file:0', source: 'Node.js test' },
  ]);
  for (const edge of graph.links) edge.points = new Float32Array(26);
  const density = (form) => formationGeometry(graph, form).links.map(l => l.width * l.opacity);
  const network = density(layouts.indexOf('brain'));
  const other = density(layouts.indexOf('edge-labels'));
  const dense = graph.links.findIndex(e => e.b.id === 'files');
  const sparse = graph.links.findIndex(e => e.b.id === 'tests');
  const cross = graph.links.findIndex(e => e.b.id === 'file:0');
  assert.ok(network[sparse] > network[cross] && network[cross] > network[dense]);
  assert.ok(network[dense] > other[dense] * 1.5);
  assert.ok(network[sparse] < 0.4);
});

test('Edge labels uses exactly the visible sources, including new and partial history', () => {
  for (const visible of [ids, ids.slice(4, 14), [...ids, 'agent:one', 'preset:new-test'], []]) {
    const columns = edgeColumns(visible);
    assert.deepEqual(columns.flat().sort(), [...visible].sort());
  }
  const [left, right] = edgeColumns(ids);
  assert.ok(Math.abs(left.length - right.length) <= 1);
});

function layout(edge, zoom = 1, priority = new Set()) {
  return labelPlan({
    columns: edgeColumns(ids),
    dimensions,
    w: 1500,
    h: 720,
    bottom: 40,
    edge,
    compact: false,
    zoom,
    priority,
  }).rows;
}

test('Captions stay separate from the orb, each other and the space for teammate names', () => {
  for (const edge of [true, false])
    for (const zoom of [1, 2, 4]) {
      const rows = layout(edge, zoom);
      assert.equal(rows.size, ids.length);
      const used = [{ x: -75, y: -31, w: 150, h: 98 }];
      for (const [id, { rect, leader }] of rows) {
        if (edge) assert.ok(leader && rect, id);
        if (!rect) continue;
        assert.ok(
          rect.x >= -750 && rect.y >= -360 && rect.x + rect.w <= 750 && rect.y + rect.h <= 320,
          id,
        );
        for (const b of used)
          assert.ok(
            rect.x >= b.x + b.w ||
              b.x >= rect.x + rect.w ||
              rect.y >= b.y + b.h ||
              b.y >= rect.y + rect.h,
            id,
          );
        used.push(rect);
      }
    }
});

test('Organic zoom reveals more names and a running check gets a label even when zoomed out', () => {
  const start = layout(false),
    zoomed = layout(false, 2);
  const names = (rows) => [...rows.values()].filter((v) => v.rect).length;
  assert.ok(names(start) < names(zoomed));
  const id = 'preset:ml-smoke';
  assert.ok(!start.get(id).rect);
  assert.ok(layout(false, 1, new Set([id])).get(id).rect);
});

test('A hub with a detached name can also be picked by its actual point', () => {
  const hub = { hub: true, xp: 40, yp: 50 };
  assert.equal(hitTest([hub], [], 41, 51, 5, true), hub);
  assert.equal(hitTest([hub], [], 41, 51), undefined);
});
