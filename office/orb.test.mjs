import test from 'node:test';
import assert from 'node:assert/strict';
import { fillOrbTexture, paintOrb, signalFrame } from './public/cortex.js';

test('The Second Brain has a stable white-hot core, opaque interior and irregular fringe', () => {
  const width = 224, radius = width / 4;
  const data = new Uint8ClampedArray(width * width * 4);
  fillOrbTexture({ width, data });
  const edge = [];
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const d = Math.hypot(x + 0.5 - width / 2, y + 0.5 - width / 2) / radius;
      const i = (y * width + x) * 4;
      if (d < 0.1) assert.ok(data[i + 1] > 240 && data[i + 2] > 240);
      if (d <= 0.85) assert.equal(data[i + 3], 255);
      if (Math.abs(d - 1.1) < 0.01) edge.push(data[i + 3]);
      if (d >= 2) assert.equal(data[i + 3], 0);
    }
  }
  assert.ok(Math.max(...edge) - Math.min(...edge) > 80);
  const again = new Uint8ClampedArray(data.length);
  fillOrbTexture({ width, data: again });
  assert.deepEqual(again, data);
});

test('Network and Edge labels share the cool orb without changing the silhouette or other maps', () => {
  const texture = (form) => {
    const image = { width: 112, data: new Uint8ClampedArray(112 * 112 * 4) };
    fillOrbTexture(image, form);
    return image.data;
  };
  const warm = texture(0), cool = texture(4);
  assert.deepEqual(texture(3), cool);
  const rim = (56 * 112 + 82) * 4;
  assert.ok(warm[rim] > warm[rim + 2] && cool[rim] < cool[rim + 2]);
  for (let p = 3; p < cool.length; p += 4) assert.equal(cool[p], warm[p]);
  assert.deepEqual(texture(5), warm);
});

test('The orb covers links with the same texture before and during the arrival glow', () => {
  const draws = [];
  const texture = {
    createImageData: (width, height) => ({ width, data: new Uint8ClampedArray(width * height * 4) }),
    putImageData() { draws.push('build'); },
  };
  const sprite = { getContext: () => texture };
  const ctx = {
    canvas: { ownerDocument: { createElement: () => sprite } },
    globalCompositeOperation: 'lighter',
    save() {},
    restore() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    fillRect() { draws.push('halo'); },
    drawImage(image, x, y, width, height) {
      assert.equal(this.globalCompositeOperation, 'source-over');
      assert.equal(this.globalAlpha, 1);
      assert.equal(image, sprite);
      assert.deepEqual([x + width / 2, y + height / 2], [100, 100]);
      draws.push('face');
    },
  };
  paintOrb(ctx, 100, 100, 28, 0);
  assert.equal(draws.at(-1), 'face');
  paintOrb(ctx, 100, 100, 28, 1);
  assert.deepEqual(draws.slice(-2), ['face', 'halo']);
  assert.equal(draws.filter((draw) => draw === 'build').length, 1);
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
