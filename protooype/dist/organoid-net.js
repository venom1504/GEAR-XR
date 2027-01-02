// The two trained organoid networks, run in the browser. Pure functions, shared with the tests.
export const BIN = 0.01;
export const LAGS = [
  [0, 1],
  [1, 2],
  [2, 5],
  [5, 10],
  [10, 20],
  [20, 50],
];
export const RINGS = [
  [0, 1],
  [1, 100],
  [100, 250],
  [250, 600],
];
export const HORIZONS = [
  [0, 1],
  [1, 2],
  [2, 5],
  [5, 10],
  [10, 20],
];
const CELL = 175;

// Returns every layer's values so the page can draw the real calculation.
export function forward(net, input, activation) {
  const z = input.map((v, i) => (v - net.mu[i]) / net.sd[i]);
  const layers = [z];
  net.layers.forEach((layer, depth) => {
    const last = layers[layers.length - 1];
    const out = layer.w.map((row, j) => {
      let sum = layer.b[j];
      for (let i = 0; i < row.length; i++) sum += row[i] * last[i];
      if (depth === net.layers.length - 1) return sum;
      return activation === 'tanh' ? Math.tanh(sum) : Math.max(0, sum);
    });
    layers.push(out);
  });
  return layers;
}

// counts: one Uint16Array per electrode of running totals, one entry per 10 ms boundary.
export function prepareMoment(record) {
  const n = record.x.length;
  const rings = RINGS.map(([low, high]) =>
    record.active.map((i) => {
      const near = [];
      for (let j = 0; j < n; j++) {
        const d = Math.hypot(record.x[i] - record.x[j], record.y[i] - record.y[j]);
        if (d >= low && d < high) near.push(j);
      }
      return near;
    }),
  );
  const mean = (list) => list.reduce((s, j) => s + record.base[j], 0) / Math.max(1, list.length);
  const all = record.base.reduce((s, v) => s + v, 0) / n;
  const baseline = record.active.map((_, k) => [
    ...rings.map((r) => Math.log(mean(r[k]) + 0.05)),
    Math.log(all + 0.05),
  ]);
  return { rings, baseline };
}

export function momentInputs(record, prepared, bin) {
  const n = record.x.length;
  const windows = LAGS.map(([near, far]) => {
    const rate = new Float32Array(n);
    let total = 0;
    for (let j = 0; j < n; j++) {
      const c = record.counts[j];
      rate[j] = c[bin - near] - c[bin - far];
      total += rate[j];
    }
    return { rate, total: total / n, seconds: (far - near) * BIN };
  });
  return record.active.map((_, k) => {
    const out = [];
    for (const ring of prepared.rings) {
      const list = ring[k];
      for (const w of windows) {
        let sum = 0;
        for (let q = 0; q < list.length; q++) sum += w.rate[list[q]];
        out.push(Math.log1p(sum / Math.max(1, list.length) / w.seconds));
      }
    }
    for (const w of windows) out.push(Math.log1p(w.total / w.seconds));
    out.push(...prepared.baseline[k]);
    return out;
  });
}

// Predicted firing rate (spikes per second) in each of the five future windows.
export function momentRates(net, input, baseRate) {
  const layers = forward(net, input, 'relu');
  const out = layers[layers.length - 1];
  return {
    layers,
    rates: out.map((v) => baseRate * Math.exp(Math.max(-6, Math.min(6, v)))),
  };
}

// Expected spikes in the next 50 ms.
export function expectedSoon(rates) {
  return rates[0] * 0.01 + rates[1] * 0.01 + rates[2] * 0.03;
}

export function weekInputs(source, targetDay) {
  const grid = new Map(source.cells.map((c, i) => [c, source.values[i]]));
  const all = source.values.reduce((s, v) => s + v, 0) / source.values.length;
  const ring = (cell, r) => {
    const cx = Math.floor(cell / 100);
    const cy = cell % 100;
    const found = [];
    for (let a = -r; a <= r; a++)
      for (let b = -r; b <= r; b++)
        if (Math.max(Math.abs(a), Math.abs(b)) === r) {
          const v = grid.get((cx + a) * 100 + cy + b);
          if (v !== undefined) found.push(v);
        }
    return found.length ? found.reduce((s, v) => s + v, 0) / found.length : all;
  };
  return source.cells.map((c, i) => [
    source.values[i],
    ring(c, 1),
    ring(c, 2),
    all,
    source.activeShare,
    source.sttc ?? 0,
    source.day,
    targetDay - source.day,
  ]);
}

export function weekValue(net, input) {
  const layers = forward(net, input, 'tanh');
  return { layers, value: input[0] + layers[layers.length - 1][0] };
}

export const cellCentre = (cell) => [
  (Math.floor(cell / 100) + 0.5) * CELL,
  ((cell % 100) + 0.5) * CELL,
];
export const toRate = (value) => Math.max(0, 10 ** value - 0.01);

export function decode16(text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Uint16Array(bytes.buffer);
}

// Spikes are stored as [millisecond, electrode] pairs measured from the start of the clip.
export function unpackDay(day, clipSeconds) {
  const pairs = decode16(day.spikes);
  const bins = Math.round(clipSeconds / BIN);
  const counts = day.x.map(() => new Uint16Array(bins + 1));
  const times = [];
  for (let k = 0; k < pairs.length; k += 2) {
    const bin = Math.min(bins - 1, Math.floor(pairs[k] / (BIN * 1000)));
    counts[pairs[k + 1]][bin + 1]++;
    times.push([pairs[k], pairs[k + 1]]);
  }
  for (const c of counts) for (let b = 1; b <= bins; b++) c[b] += c[b - 1];
  const active = day.base.flatMap((v, i) => (v >= 0.1 ? [i] : []));
  return { ...day, counts, times, active, bins };
}
