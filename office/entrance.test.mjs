import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sequence, timing } from './public/entrance.js';
import { renderEffects } from './public/intro-sound.js';
import { projectGraph } from './public/network.js';
import { formationGeometry } from './public/cortex.js';
import { prepareFormation, assemble } from './public/formation.js';
import { atlas, pointSurface, unpackSurface } from './public/cortical-surface.js';

test('Office intro moves from welcome to the GEAR-XR title, lit cortex, orb and map in order', () => {
  assert.equal(sequence(0).lift, 0);
  assert.equal(sequence(0.8).reveal, 0);
  assert.ok(sequence(1.65).lift > 0.8);
  assert.ok(sequence(1.65).reveal > 0);
  assert.equal(sequence(3).reveal, 1);
  assert.equal(sequence(3).charge, 0);
  assert.ok(sequence(4).charge > 0);
  assert.ok(sequence(6.5).charge > 0.85);
  assert.equal(sequence(timing.impactAt).burst, 0);
  assert.ok(sequence(timing.impactAt + 0.1).burst > 0);
  // The burst clears completely before the first record starts to orbit.
  assert.equal(sequence(timing.gatherAt - 0.9).burst, 1);
  assert.equal(sequence(timing.gatherAt).title, 0);
  assert.equal(sequence(timing.gatherAt).subtitle, 0);
  assert.equal(sequence(timing.gatherAt).live, 0);
  assert.equal(sequence(14).subtitle, 1);
  assert.equal(sequence(9).handoff, 0);
  assert.equal(sequence(timing.duration).handoff, 1);
  assert.equal(sequence(timing.duration).opacity, 0);
  for (let ms = 0; ms <= timing.duration * 1000; ms += 17) {
    const state = sequence(ms / 1000);
    for (const value of Object.values(state)) assert.ok(value >= 0 && value <= 1);
    if (state.charge > 0) assert.equal(state.reveal, 1);
    if (state.burst > 0) assert.equal(state.charge, 1);
    if (state.subtitle > 0) assert.equal(state.burst, 1);
    if (state.burst === 1 && ms / 1000 <= timing.gatherAt) assert.equal(state.title, 0);
    if (state.live > 0) assert.equal(state.subtitle, 1);
    if (state.handoff > 0) assert.equal(state.burst, 1);
  }
});

test('Stereo fractures lead into a single louder impact with headroom and a silent ending', () => {
  const { left, right, rate } = renderEffects(timing);
  const { duration, crackAt, impactAt } = timing;
  assert.equal(left.length, Math.ceil(duration * rate));
  assert.equal(right.length, left.length);
  function peak(channel, start, end) {
    return channel
      .subarray(Math.round(start * rate), Math.round(end * rate))
      .reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  }
  for (const channel of [left, right]) {
    assert.equal(peak(channel, 0, crackAt), 0);
    const fracture = peak(channel, crackAt, impactAt);
    const impact = peak(channel, impactAt, impactAt + 0.35);
    assert.ok(fracture > 0.1 && impact > fracture);
    assert.ok(peak(channel, 0, duration) < 0.8);
    assert.equal(peak(channel, impactAt - 0.12, impactAt), 0);
    assert.equal(peak(channel, impactAt + 1.86, duration), 0);
  }
  // The first crack is on the left of the model and the second on the right.
  assert.ok(peak(left, crackAt, crackAt + 0.32) > peak(right, crackAt, crackAt + 0.32));
  assert.ok(peak(right, crackAt + 0.45, crackAt + 0.7) > peak(left, crackAt + 0.45, crackAt + 0.7));
});

test('The intro uses the GEAR-XR human atlas surface, selection and light colors', () => {
  assert.deepEqual(atlas, {
    cortex: '#a4b6c0',
    selected: '#85cebd',
    emission: '#1c5349',
    sky: '#c6eeff',
    ground: '#30413a',
    rim: '#67c6ce',
  });
});

test('The canvas fallback lights cracks separately and keeps both atlas colors during the burst', () => {
  const colors = [];
  let overlays = 0;
  const ctx = {
    clearRect() { colors.length = 0; },
    fillRect() { colors.push(this.fillStyle); },
    drawImage() { overlays++; },
  };
  const mask = { getContext: () => ({ drawImage() {} }) };
  const canvas = {
    width: 240, height: 240, getContext: () => ctx,
    ownerDocument: { createElement: () => mask },
  };
  const vertices = new Uint8Array(24);
  vertices[12 + 10] = 255; // Second vertex belongs to the selected region.
  const surface = pointSurface(canvas, { count: 2, vertices }, { width: 32 });
  for (const [charge, burst] of [[0, 0], [0.5, 0], [1, 0], [1, 0.18], [1, 0.6]]) {
    overlays = 0;
    surface.draw(120, 120, 220, 0, 0, charge, burst);
    assert.deepEqual(colors, [atlas.cortex, atlas.selected]);
    assert.equal(overlays > 0, charge > 0 && burst < 0.25);
  }
});

test('The intro cortex has valid faces, smooth normals, and a precentral accent on both hemispheres', () => {
  const buffer = readFileSync(new URL('public/brain.mesh', import.meta.url));
  const { count, vertices, indices } = unpackSurface(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length),
  );
  assert.ok(count > 30000);
  assert.ok(indices.length >= 3 * count);
  assert.ok(indices.every((index) => index < count));
  const data = new DataView(vertices.buffer, vertices.byteOffset, vertices.byteLength);
  const accent = new Set();
  for (let i = 0; i < vertices.length; i += 12) {
    const norm = Math.hypot(data.getInt8(i + 6), data.getInt8(i + 7), data.getInt8(i + 8));
    assert.ok(Math.abs(norm - 127) < 1);
    if (data.getUint8(i + 10)) accent.add(Math.sign(data.getInt16(i, true)));
  }
  assert.ok(accent.has(1) && accent.has(-1));
  assert.throws(() => unpackSurface(new ArrayBuffer(4)), /Invalid cortex/);
});

test('The intro draws only visible records and their actual links, with no activity or text replay', () => {
  const canvas = { getBoundingClientRect: () => ({ width: 600, height: 400 }) };
  const graph = projectGraph([
    { id: 'file:x', topic: 'files', title: 'Current file', source: 'Project files' },
    { id: 'test:y', topic: 'tests', fileId: 'file:x', title: 'Test', source: 'Automated tests' },
  ]);
  for (const n of graph.nodes.values()) Object.assign(n, { xp: 180, yp: 100, depth: 0.2 });
  for (const link of graph.links) link.points = new Float32Array([180, 100, 200, 160, 300, 200]);
  const scene = prepareFormation({ canvas, ...formationGeometry(graph) });
  assert.equal(scene.dots.filter(p => p.record).length, 2);
  assert.equal(scene.links.length, graph.links.length);
  assert.ok(scene.dots.every(p => p.x === -120 && p.y === -100 && !p.item && !p.id));
  assert.equal(graph.nodes.get('file:x').xp, 180);
  assert.doesNotMatch(JSON.stringify(scene), /Current file|Test|file:x/);
  for (const link of scene.links) {
    assert.ok(link.at >= link.from.arrive && link.at >= (link.to?.arrive ?? 0));
  }
  let dots = 0, strokes = 0;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, translate() {}, scale() {}, rotate() {}, fill() {},
    lineTo(x, y) { assert.ok(Number.isFinite(x) && Number.isFinite(y)); },
    arc(x, y, r) { assert.ok(Number.isFinite(x + y) && r > 0); dots++; },
    stroke() { strokes++; },
  };
  assemble(ctx, scene, 0, 400, 60, 0, 1);
  assert.equal(dots + strokes, 0);
  assemble(ctx, scene, 5, 400, 28, 1, 1);
  assert.equal(strokes, graph.links.length);
  assert.equal(dots, graph.nodes.size - 1);
  const empty = prepareFormation({ canvas, ...formationGeometry(projectGraph([])) });
  dots = strokes = 0;
  assemble(ctx, empty, 2, 400, 50, 0, 1);
  assert.equal(dots + strokes, 0);
});
