import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sequence } from './public/entrance.js';
import { unpackSurface } from './public/cortical-surface.js';

test('Office intro moves from welcome to the GEAR-XR title, lit cortex, orb and map in order', () => {
  assert.equal(sequence(0).lift, 0);
  assert.equal(sequence(0.8).reveal, 0);
  assert.ok(sequence(1.4).lift > 0.8);
  assert.ok(sequence(1.4).reveal > 0);
  assert.equal(sequence(2).reveal, 1);
  assert.equal(sequence(2).charge, 0);
  assert.ok(sequence(3).charge > 0);
  assert.ok(sequence(4).charge > 0.85);
  assert.equal(sequence(4).burst, 0);
  assert.ok(sequence(4.8).burst > 0.5);
  assert.equal(sequence(5.5).subtitle, 1);
  assert.equal(sequence(5.5).handoff, 0);
  assert.equal(sequence(7.4).handoff, 1);
  assert.equal(sequence(7.4).opacity, 0);
  for (let ms = 0; ms <= 7400; ms += 17) {
    const state = sequence(ms / 1000);
    for (const value of Object.values(state)) assert.ok(value >= 0 && value <= 1);
    if (state.charge > 0) assert.equal(state.reveal, 1);
    if (state.burst > 0) assert.equal(state.charge, 1);
    if (state.subtitle > 0) assert.ok(state.burst > 0);
    if (state.burst === 1) assert.equal(state.subtitle, 1);
    if (state.handoff > 0) assert.equal(state.burst, 1);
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
