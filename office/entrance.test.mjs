import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sequence, timing } from './public/entrance.js';
import { renderEffects, renderAttachments } from './public/intro-sound.js';
import { projectGraph } from './public/network.js';
import { formationGeometry } from './public/cortex.js';
import { prepareFormation, assemble } from './public/formation.js';
import { atlas, pointSurface, unpackSurface } from './public/cortical-surface.js';
import { ignition, sweep } from './public/radiance.js';
import { mapLighting } from './public/network-views.js';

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
  // Hold on the orb by itself before the first record moves.
  assert.equal(sequence(timing.gatherAt - 0.9).burst, 1);
  assert.equal(sequence(timing.gatherAt).title, 0);
  assert.equal(sequence(timing.gatherAt).subtitle, 0);
  assert.equal(sequence(timing.gatherAt).live, 0);
  assert.equal(sequence(timing.capturedAt).title, 0);
  assert.equal(sequence(timing.capturedAt).live, 0);
  assert.equal(sequence(timing.capturedAt + 1).subtitle, 1);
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

test('Each attachment has a stereo contact, with a bounded final latch and no cues for an empty map', () => {
  assert.equal(renderAttachments([]).left.length, 0);
  const records = [
    { arrive: 0.84, dx: -0.9, seed: 0.05 },
    { arrive: 1.55, dx: 0.9, seed: 0.29 },
    { arrive: 2.12, dx: 0.5, seed: 0.7 },
  ];
  const { left, right, rate } = renderAttachments(records);
  const peak = (channel, start, end) => channel
    .subarray(Math.round(start * rate), Math.round(end * rate))
    .reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  for (const channel of [left, right]) {
    assert.equal(peak(channel, 0, 0.70), 0);
    for (const { arrive } of records) {
      assert.ok(peak(channel, arrive, arrive + 0.06) > 0.035);
    }
    assert.equal(peak(channel, 2.61, 2.62), 0);
  }
  assert.ok(peak(left, 0.84, 0.91) > peak(right, 0.84, 0.91));
  assert.ok(peak(right, 1.55, 1.62) > peak(left, 1.55, 1.62));
  const canvas = { getBoundingClientRect: () => ({ width: 700, height: 400 }) };
  const dots = Array.from({ length: 1157 }, (_, i) => ({
    x: i % 600, y: i % 400, seed: i / 1157, record: true,
  }));
  const scene = prepareFormation({ canvas, dots, links: [] });
  const rush = renderAttachments(scene.records);
  for (const channel of [rush.left, rush.right]) {
    assert.ok(peak(channel, 0, 7) < 0.75);
    assert.ok(peak(channel, scene.finish, scene.finish + 0.08) > 0.1);
  }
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

test('The welcome, burst and attachment highlights use the cool Network palette', () => {
  const css = readFileSync(new URL('public/entrance.css', import.meta.url), 'utf8');
  const theme = readFileSync(new URL('public/style.css', import.meta.url), 'utf8');
  const network = mapLighting();
  assert.ok(theme.includes('--accent: ' + network.pulse));
  assert.ok(theme.includes('--bright: ' + atlas.sky));
  for (const name of ['accent', 'bright', 'primary', 'muted']) {
    assert.ok(css.includes('var(--' + name + ')'));
    assert.ok(!css.includes('--' + name + ':'));
  }
  const colors = new Set();
  const gradient = () => ({ addColorStop(_, color) { colors.add(color); } });
  const ctx = {
    createLinearGradient: gradient, createRadialGradient: gradient,
    save() {}, restore() {}, translate() {}, scale() {}, beginPath() {}, arc() {}, fillRect() {},
    moveTo() {}, lineTo() {}, bezierCurveTo() {}, stroke() {}, fill() { colors.add(this.fillStyle); },
  };
  sweep(ctx, 800, 600, 0.45, 1);
  ignition(ctx, 400, 300, 440, 0.25, 0.1);
  assert.ok(colors.has(atlas.sky));
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }) };
  const dot = { x: 120, y: 120, seed: 0.4, depth: 0, record: true, color: atlas.cortex };
  const scene = prepareFormation({ canvas, dots: [dot], links: [] });
  assemble(ctx, scene, dot.travel / 2, 400, 300, 0, 1);
  assert.ok(colors.has(network.spark) && colors.has(network.trace));
  for (const color of colors)
    assert.ok(parseInt(color.slice(5, 7), 16) >= parseInt(color.slice(1, 3), 16), color);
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

test('Magnetic pull starts one by one, accelerates and captures every record before the map appears', () => {
  const canvas = { getBoundingClientRect: () => ({ width: 600, height: 400 }) };
  for (const count of [1, 2, 3, 4, 5, 20, 1157, 10000]) {
    const dots = Array.from({ length: count }, (_, i) => ({
      x: 180, y: 100, record: true, seed: (count - i) / count,
    }));
    const { records, finish } = prepareFormation({ canvas, dots, links: [] });
    assert.equal(new Set(records).size, count);
    assert.equal(records[0].delay, 0);
    let gap = Infinity;
    for (let i = 1; i < count; i++) {
      const prev = records[i - 1], next = records[i];
      const interval = next.arrive - prev.arrive;
      assert.ok(next.delay > prev.delay && next.travel < prev.travel);
      if (i <= 3) assert.ok(next.delay > prev.arrive);
      assert.ok(interval > 0 && interval < gap);
      gap = interval;
    }
    assert.ok(timing.gatherAt + finish <= timing.capturedAt + 1e-9);
    if (count > 1000) {
      assert.ok(gap < 0.002 && timing.gatherAt + finish > timing.capturedAt - 0.05);
      assert.ok(records[Math.floor(count / 3)].arrive < finish - 1.2);
    }
  }
});

test('A lone spark speeds inward and the orb only reacts when it lands', () => {
  const canvas = { getBoundingClientRect: () => ({ width: 390, height: 820 }) };
  const dot = { x: 230, y: 100, depth: 0.4, record: true, seed: 0.07, color: '#ffa06a' };
  const scene = prepareFormation({ canvas, dots: [dot], links: [] });
  const positions = [];
  const gradient = () => ({ addColorStop() {} });
  const ctx = {
    save() {}, restore() {}, beginPath() {}, translate() {}, scale() {}, fill() {}, fillRect() {},
    moveTo() {}, lineTo() {}, stroke() {}, createLinearGradient: gradient, createRadialGradient: gradient,
    arc(x, y) {
      assert.ok(Math.abs(x) < 195 && Math.abs(y) < 410);
      positions.push(Math.hypot(x, y));
    },
  };
  const draw = age => assemble(ctx, scene, age, 195, 410, 0, 1);
  for (const u of [0.1, 0.5, 0.9]) assert.equal(draw(u * dot.travel), 0);
  assert.equal(positions.length, 3);
  const [start, mid, end] = positions;
  assert.ok(start > mid && mid > end && mid - end > 2 * (start - mid));
  assert.ok(draw(dot.arrive) > 0);
  assert.equal(draw(dot.arrive + 0.5), 0);
});

test('The growing strand and incoming spark meet at the same joint on the attachment frame', () => {
  const canvas = { getBoundingClientRect: () => ({ width: 800, height: 600 }) };
  const dot = { x: 615, y: 300, color: '#fc7241', record: true, depth: 0, seed: 0.12 };
  const points = new Float32Array([615, 300, 520, 300, 428, 300]);
  const spoke = { from: dot, points, trunk: true, opacity: 0.23 };
  const scene = prepareFormation({ canvas, dots: [dot], links: [spoke] });
  function frame(t) {
    const lines = [], beads = [], saved = [];
    let scale = 1, origin = 0, tip;
    const gradient = () => ({ addColorStop() {} });
    const ctx = {
      save() { saved.push([scale, origin]); },
      restore() { [scale, origin] = saved.pop(); },
      scale(x) { scale *= x; }, translate(x) { origin += x * scale; },
      beginPath() {}, moveTo() {}, fillRect() {}, fill() {},
      createLinearGradient: gradient, createRadialGradient: gradient,
      lineTo(x) { tip = x * scale + origin; },
      stroke() { lines.push(tip); },
      arc(x) { beads.push(x * scale + origin); },
    };
    assemble(ctx, scene, t, 400, 300, 0, 1);
    return { tip: lines[0], x: beads[0], count: beads.length };
  }
  const halfway = frame(dot.arrive / 2);
  assert.ok(halfway.tip > 28 && halfway.tip < halfway.x);
  const incoming = frame(dot.arrive - 0.00001);
  const locked = frame(dot.arrive);
  assert.equal(locked.count, 1);
  assert.ok(Math.abs(incoming.x - locked.x) < 0.02);
  assert.ok(Math.abs(locked.tip - locked.x) < 1e-5);
  assert.ok(Math.abs(incoming.tip - locked.tip) < 0.02);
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
  assert.equal(scene.records.length, 2);
  for (const hub of scene.dots.filter(p => !p.record)) {
    const first = scene.links.find(e => e.to === hub);
    const trunk = scene.links.find(e => e.from === hub && e.trunk);
    assert.ok(hub.arrive > first.from.delay && hub.arrive < first.from.arrive);
    assert.equal(trunk.at, first.start);
    assert.equal(first.at, first.from.arrive);
  }
  assert.equal(scene.links.length, graph.links.length);
  assert.ok(scene.dots.every(p => p.x === -120 && p.y === -100 && !p.item && !p.id));
  assert.equal(graph.nodes.get('file:x').xp, 180);
  assert.doesNotMatch(JSON.stringify(scene), /Current file|Test|file:x/);
  for (const link of scene.links) {
    assert.ok(link.at >= link.from.arrive && link.at >= (link.to?.arrive ?? 0));
  }
  let dots = 0, strokes = 0;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, translate() {}, scale() {}, moveTo() {}, fill() {},
    createRadialGradient() { return { addColorStop() {} }; }, fillRect() {},
    lineTo(x, y) { assert.ok(Number.isFinite(x) && Number.isFinite(y)); },
    arc(x, y, r) { assert.ok(Number.isFinite(x + y) && r > 0); dots++; },
    stroke() { strokes++; },
  };
  assemble(ctx, scene, 0, 400, 60, 0, 1);
  assert.equal(dots + strokes, 0);
  assemble(ctx, scene, timing.capturedAt - timing.gatherAt + 0.8, 300, 200, 1, 1);
  assert.equal(strokes, graph.links.length);
  assert.equal(dots, graph.nodes.size - 1);
  const empty = prepareFormation({ canvas, ...formationGeometry(projectGraph([])) });
  dots = strokes = 0;
  assemble(ctx, empty, 2, 400, 50, 0, 1);
  assert.equal(dots + strokes, 0);
});
