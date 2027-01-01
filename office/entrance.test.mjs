import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sequence, timing } from './public/entrance.js';
import { renderEffects } from './public/intro-sound.js';
import { atlas, unpackSurface } from './public/cortical-surface.js';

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
  assert.equal(sequence(9).subtitle, 1);
  assert.equal(sequence(9).handoff, 0);
  assert.equal(sequence(timing.duration).handoff, 1);
  assert.equal(sequence(timing.duration).opacity, 0);
  for (let ms = 0; ms <= timing.duration * 1000; ms += 17) {
    const state = sequence(ms / 1000);
    for (const value of Object.values(state)) assert.ok(value >= 0 && value <= 1);
    if (state.charge > 0) assert.equal(state.reveal, 1);
    if (state.burst > 0) assert.equal(state.charge, 1);
    if (state.subtitle > 0) assert.ok(state.burst > 0);
    if (state.burst === 1) assert.equal(state.subtitle, 1);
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
    assert.equal(peak(channel, 0, 0.07), 0);
    const fracture = peak(channel, crackAt, impactAt);
    const impact = peak(channel, impactAt, impactAt + 0.35);
    assert.ok(fracture > 0.1 && impact > fracture);
    assert.ok(peak(channel, 0, duration) < 0.8);
    assert.equal(peak(channel, duration - 0.24, duration), 0);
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
