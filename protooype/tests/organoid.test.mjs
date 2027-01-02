import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import {
  expectedSoon,
  momentInputs,
  momentRates,
  prepareMoment,
  unpackDay,
  weekInputs,
  weekValue,
} from '../dist/organoid-net.js';

const url = (p) => new URL(p, import.meta.url);
const json = (p) => JSON.parse(readFileSync(url(p), 'utf8'));
const ASSETS = '../dist/assets/organoid/';
const nets = json(ASSETS + 'networks.json');
const results = json(ASSETS + 'results.json');
const answers = json('fixtures/organoid.json');
const organoid = (id) => json(`${ASSETS}organoid-${id}.json`);

test('the browser network gives the same firing rates as the trained PyTorch network', () => {
  const data = organoid(answers.organoid);
  const day = unpackDay(
    data.days.find((d) => d.day === answers.day),
    data.clip,
  );
  const prepared = prepareMoment(day);
  for (const expected of answers.moments) {
    const k = day.active.indexOf(expected.electrode);
    const input = momentInputs(day, prepared, expected.bin)[k];
    const { rates } = momentRates(nets.moments, input, day.base[expected.electrode]);
    rates.forEach((v, h) =>
      assert.ok(
        Math.abs(v - expected.rates[h]) < 0.01 * expected.rates[h] + 0.005,
        `${v} vs ${expected.rates[h]}`,
      ),
    );
    assert.ok(expectedSoon(rates) >= 0);
  }
});

test('the browser weeks-ahead network matches PyTorch patch by patch', () => {
  const source = organoid(answers.organoid).days.find((d) => d.day === answers.weekFrom);
  const made = weekInputs(source, answers.weekTo).map((v) => weekValue(nets.weeks, v).value);
  assert.equal(made.length, answers.weeks.length);
  answers.weeks.forEach(([cell, value], i) => {
    assert.equal(source.cells[i], cell);
    assert.ok(Math.abs(made[i] - value) < 0.003, `${made[i]} vs ${value}`);
  });
});

test('recorded spikes refer to real electrodes inside the clip and the chip', () => {
  for (const { id, days } of results.organoids) {
    const data = organoid(id);
    assert.deepEqual(
      data.days.map((d) => d.day),
      days,
    );
    for (const raw of data.days) {
      const day = unpackDay(raw, data.clip);
      assert.ok(day.times.length > 0);
      for (const [ms, e] of day.times) assert.ok(ms < data.clip * 1000 && e < day.x.length);
      assert.ok(day.x.every((x) => x >= 0 && x <= 3850));
      assert.ok(day.y.every((y) => y >= 0 && y <= 2100));
      for (const [a, b] of day.links) assert.ok(a < day.x.length && b < day.x.length);
    }
  }
});

test('patches that were not recorded early are left out of the forecast, not filled with zero', () => {
  const data = organoid(results.organoids[0].id);
  const [first] = data.days;
  assert.equal(weekInputs(first, 49).length, first.cells.length);
  const everything = new Set(data.days.flatMap((d) => d.cells));
  assert.ok(everything.size > first.cells.length);
});

test('the section states its comparison, its limits and its sources, and stays small', () => {
  for (const task of ['moments', 'weeks']) {
    assert.ok(results[task].bars.some((b) => b.network));
    assert.ok(results[task].bars.some((b) => !b.network));
  }
  const text = results.notes.flat().join(' ');
  assert.match(text, /illustrat/i);
  assert.match(text, /never saw/i);
  assert.ok(results.sources.some(([, href]) => href.includes('001374')));
  const size = readdirSync(url(ASSETS)).reduce((s, f) => s + statSync(url(ASSETS + f)).size, 0);
  assert.ok(size < 2_000_000, `${size} bytes`);
});
