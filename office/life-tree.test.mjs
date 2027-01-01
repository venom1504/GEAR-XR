import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectGraph, hitTest } from './public/network.js';
import { growTree, projectTree, branchLabels } from './public/life-tree.js';
import { firingSources } from './public/achievements.js';

const rows = [
  { id: 'commit:1', title: 'Check input', topic: 'release', paths: ['input.js'], branch: 'main' },
  { id: 'file:1', title: 'Input', topic: 'files', path: 'input.js', bots: ['ml-smoke'] },
  { id: 'check:1', title: 'Test input', topic: 'tests', fileId: 'file:1' },
  { id: 'preset:ml-smoke', title: 'KNN', topic: 'ml', preset: 'ml-smoke' },
  { id: 'run:1:1', title: 'Checked', topic: 'ml', preset: 'ml-smoke', status: 'passed' },
  { id: 'agent:1', title: 'ChatGPT connected', topic: 'team', source: 'AI connection',
    authorized: true, credit: 'Alex', agent: 'abc' },
  { id: 'note:1', title: 'Save', topic: 'team', source: 'Shared chat', provider: 'ChatGPT',
    credit: 'Alex', agent: 'abc', connectionId: 'agent:1' },
];

test('Life Tree keeps the real graph and the firing paths for people, AI and ML checks', () => {
  const g = projectGraph(rows);
  const edges = g.links.map(e => e.id);
  const tree = growTree(g);
  const {visible} = projectTree(tree, g, 1080, 720, 0.45, 0.25, 1);
  assert.deepEqual(g.links.map(e => e.id), edges);
  assert.equal(tree.sites.size, g.nodes.size - 1);
  assert.equal(visible.length, tree.sites.size);
  assert.equal(new Set(visible.map(e => e.a)).size, tree.sites.size);
  assert.ok(g.links.find(e => e.relay && e.a.person && e.b.id === 'agent:1'));
  assert.ok(g.links.some(e => e.a.id === 'check:1' && e.b.id === 'file:1' && !visible.includes(e)));
  assert.deepEqual(firingSources(g, rows.slice(-1)), new Set(['agent:1']));
  assert.deepEqual(firingSources(g, [rows[4]]), new Set(['preset:ml-smoke']));
  for (const route of g.routes.values()) assert.ok(visible.includes(route));
  for (const e of g.links) {
    assert.ok(e.points.every(Number.isFinite));
    assert.ok(Math.hypot(e.points[0] - e.a.xp, e.points[1] - e.a.yp) < 0.001);
    assert.ok(Math.hypot(e.points.at(-2) - e.b.xp, e.points.at(-1) - e.b.yp) < 0.001);
  }
  const leaf = g.nodes.get('run:1:1');
  assert.equal(hitTest(g.nodes.values(), visible, leaf.xp, leaf.yp), leaf);
  const branch = g.routes.get('preset:ml-smoke');
  assert.ok(branch.points.length > 26, 'A completed run must leave the bot on its own limb');
  assert.equal(hitTest([], [branch], branch.points[4], branch.points[5]), branch);
});

test('Life Tree separates branch labels while preserving the projected signal paths', () => {
  const entries = Array.from({length: 48}, (_, i) => ({
    node: {id:i, xp:325 + i*2, yp:192 + i%3}, width: 120 + i,
  }));
  const original = structuredClone(entries);
  const result = branchLabels(entries, 1000, 585, 38);
  assert.equal(result.length, entries.length);
  assert.deepEqual(entries, original);
  for (const east of [true,false]) {
    const side = result.filter(tag => tag.east === east);
    for (const [index,tag] of side.entries()) {
      assert.ok(tag.y >= 10 && tag.y < 585-38-10);
      assert.ok(east ? tag.x + tag.width < 1000 : tag.x > tag.width);
      if (index) assert.ok(tag.y - side[index-1].y >= tag.step);
    }
  }
  assert.deepEqual(branchLabels(entries, 390, 650), []);
  assert.deepEqual(branchLabels(entries, 900, 218), []);
});

test('Life Tree handles an empty map, first record and partial timeline', () => {
  for (let i = 0; i <= rows.length; i++) {
    const g = projectGraph(rows.slice(0, i));
    const tree = growTree(g);
    const {visible} = projectTree(tree, g, 320, 355, 0, 0, 1);
    assert.equal(visible.length, g.nodes.size - 1);
    assert.equal(g.core.yp, 355 * 0.715);
    for (const n of g.nodes.values()) {
      assert.ok(n.xp > 0 && n.xp < 320 && n.yp > 0 && n.yp < 355);
    }
  }
});

test('Life Tree fits a large archive on a phone and keeps the canopy reachable when zooming', () => {
  const g = projectGraph(Array.from({ length: 1100 }, (_, i) => ({
    id: 'file:' + i, topic: i % 3 ? 'files' : 'tests', title: 'Source ' + i,
  })));
  const tree = growTree(g);
  projectTree(tree, g, 390, 620, 0, 0, 1);
  const coords = () => Array.from(g.nodes.values(), n => [n.xp, n.yp]);
  const original = coords();
  assert.ok(original.every(([x,y]) => x > 16 && x < 374 && y >= 52 && y < 620));
  projectTree(tree, g, 1250, 700, 0, 0, 3);
  assert.ok(coords().filter(([x,y]) => x > 0 && x < 1250 && y > 0 && y < 700).length > 100);
  projectTree(tree, g, 390, 620, Math.PI/3, 0.3, 1);
  assert.notDeepEqual(coords(), original);
  projectTree(growTree(g), g, 390, 620, 0, 0, 1);
  assert.deepEqual(coords(), original);
});
