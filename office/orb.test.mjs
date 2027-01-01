import test from 'node:test';
import assert from 'node:assert/strict';
import { paintOrb, signalFrame } from './public/cortex.js';

test('The orb covers every link with a solid face and keeps the arrival glow separate', () => {
  const draws = [],
    stops = [];
  const ctx = {
    globalCompositeOperation: 'lighter',
    save() {},
    restore() {},
    beginPath() {},
    arc() {},
    createRadialGradient() {
      const colors = [];
      stops.push(colors);
      return {
        addColorStop(_, color) {
          colors.push(color);
        },
      };
    },
    fillRect() {
      draws.push('halo');
    },
    fill() {
      assert.equal(this.globalCompositeOperation, 'source-over');
      assert.equal(this.globalAlpha, 1);
      assert.ok(stops.at(-1).every((color) => /^#[0-9a-f]{6}$/i.test(color)));
      draws.push('face');
    },
  };
  paintOrb(ctx, 100, 100, 28, 0);
  assert.equal(draws.at(-1), 'face');
  paintOrb(ctx, 100, 100, 28, 1);
  assert.deepEqual(draws.slice(-2), ['face', 'halo']);
});

test('A direct signal lights the rim on arrival and fades before the next flight', () => {
  for (const start of [0, 1700, 3400]) {
    const flight = signalFrame(start + 390, false, false);
    assert.deepEqual(flight, { relay: null, incoming: 0.5, glow: 0 });
    const arrival = signalFrame(start + 780, false, false);
    assert.equal(arrival.incoming, null);
    assert.equal(arrival.glow, 1);
    assert.equal(signalFrame(start + 1005, false, false).glow, 0.25);
    assert.equal(signalFrame(start + 1230, false, false).glow, 0);
  }
  assert.deepEqual(signalFrame(6000, false, false), { relay: null, incoming: null, glow: 0 });
});

test('AI handoffs light only the final destination, even across a dropped final frame', () => {
  assert.deepEqual(signalFrame(425, true, false), { relay: 0.5, incoming: null, glow: 0 });
  assert.deepEqual(signalFrame(850, true, false), { relay: null, incoming: 0, glow: 0 });
  assert.equal(signalFrame(1699, true, false).glow, 0);
  for (const arrival of [1700, 3400, 5100]) {
    assert.equal(signalFrame(arrival, true, false).glow, 1);
    assert.ok(signalFrame(arrival + 42, true, false).glow > 0.7);
  }
  assert.equal(signalFrame(5142, true, false).incoming, null);
  assert.equal(signalFrame(5550, true, false).glow, 0);
});

test('Continuous bot runs start at their own source and glow once per arrival', () => {
  for (const start of [0, 1800, 180000]) {
    assert.equal(signalFrame(start, false, true).incoming, 0);
    assert.equal(signalFrame(start + 750, false, true).glow, 0);
    assert.equal(signalFrame(start + 1500, false, true).glow, 1);
    assert.equal(signalFrame(start + 1950, false, true).glow, 0);
  }
});
