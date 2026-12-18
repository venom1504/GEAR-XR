// Called by audit_cell_ids.py. Capture actual browser responses without modifying the site.
const { chromium } = require(process.env.GEAR_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const [origin, output, flag] = process.argv.slice(2);
const digest = (b) => crypto.createHash('sha256').update(b).digest('hex');
const fixtures = require('../research/abc-atlas/verification-cells.json');
async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1600, height: 1100 },
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(90000);
    const errors = [],
      files = new Map();
    page.on('pageerror', (e) => errors.push(e.message));
    const wanted = [
      'mouse-cells/metadata.json',
      'mouse-cells/cells.bin.gz',
      'mouse-ccf/regions.json',
      'mouse-cell-expression/Met.f32.gz',
    ];
    // Chrome can evict the 32 MB response before inspection. Retain the
    // original bytes and pass them to the viewer without a second request.
    await page.route(origin + '/assets/**', async (route) => {
      const url = new URL(route.request().url());
      const key = wanted.find((k) => url.pathname === '/assets/' + k);
      if (!key) return route.continue();
      try {
        const response = await route.fetch({ timeout: 90000, maxRedirects: 0 });
        assert(response.ok(), key + ' HTTP ' + response.status());
        const body = await response.body();
        files.set(key, body);
        await route.fulfill({ response, body });
      } catch (error) {
        errors.push(error.message);
        console.error(error.message);
        await route.abort();
      }
    });
    await page.goto(origin + '/#mouse', { waitUntil: 'domcontentloaded' });
    assert.equal(new URL(page.url()).origin, origin);
    let meta;
    for (const mode of ['ABC cell types', 'ABC gene expression']) {
      const gene = mode === 'ABC gene expression';
      await page.getByRole('button', { name: mode, exact: true }).click();
      await page
        .locator('#mouseCellCounts')
        .filter({ hasText: 'cell centers displayed' })
        .waitFor();
      if (gene)
        await page
          .locator('#mouseCellGeneStatus')
          .filter({ hasText: 'Met · measured RNA' })
          .waitFor();
      if (!gene) {
        for (const key of wanted.slice(0, 3)) {
          assert(files.has(key), 'Missing live download: ' + key);
          const dest = path.join(output, key);
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, files.get(key));
        }
        meta = JSON.parse(fs.readFileSync(path.join(output, wanted[0])));
        const packed = fs.readFileSync(path.join(output, wanted[1]));
        assert.equal(digest(packed), meta.point_sha256);
        console.log('Live cells SHA-256', meta.point_sha256);
        assert.equal(gunzipSync(packed).length, meta.uncompressed_bytes);
      } else {
        const ref = require('../dist/assets/mouse-cell-expression/metadata.json');
        assert.equal(
          meta.point_sha256,
          ref.cell_point_sha256,
          'Live ID ordering differs from pinned Met release',
        );
        assert.equal(
          digest(files.get(wanted[3])),
          ref.genes.find((g) => g.symbol === 'Met').sha256,
        );
      }
      const input = page.locator('#mouseCellId'),
        details = page.locator('#mouseCellDetails');
      async function search(id) {
        await input.fill(id);
        await input.press('Enter');
        await details.waitFor();
        return details.innerText();
      }
      for (const rec of [fixtures[0], fixtures[Math.floor(fixtures.length / 2)], fixtures.at(-1)]) {
        const text = await search(rec.cell_id);
        assert(text.split('\n').includes('Source cell ID: ' + rec.cell_id));
        assert(text.includes(rec.source.brain_section_label));
        if (gene) assert.match(text, /Met: \d+\.\d+/);
      }
      const canvas = page.locator('#mouseScene canvas');
      for (const [x, y] of [
        [0.5, 0.48],
        [0.5, 0.55],
        [0.45, 0.5],
        [0.6, 0.5],
        [0.4, 0.6],
        [0.5, 0.6],
      ]) {
        assert.match(await search('invalid'), /No matching cell/);
        await canvas.scrollIntoViewIfNeeded();
        const box = await canvas.boundingBox();
        await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
        await details.filter({ hasText: 'Source cell ID:' }).waitFor({ timeout: 5000 });
        const text = await details.innerText();
        const id = text.match(/Source cell ID: (\d+)/)[1];
        assert.match(await search('invalid'), /No matching cell/);
        assert.equal(await search(id), text);
      }
      console.log(mode, '3 reference searches and 6 live click/search matches');
      if (flag === '--full') await allSearches(page, meta, gene);
      if (origin === 'https://prototype-xr.onrender.com' || origin.startsWith('http://127.0.0.1:'))
        await checkPrototype(page, meta, gene, flag === '--full');
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
async function allSearches(page, meta, gene) {
  // Reuse the browser cache; verify the exact same payload before deriving IDs.
  const hash = gene
    ? require('../dist/assets/mouse-cell-expression/metadata.json').genes.find(
        (g) => g.symbol === 'Met',
      ).sha256
    : null;
  await page.evaluate(
    async ({ meta, hash }) => {
      async function unpack(file, expected) {
        const buf = await (await fetch('/assets/' + file, { cache: 'force-cache' })).arrayBuffer();
        const sum = await crypto.subtle.digest('SHA-256', buf);
        if (
          Array.from(new Uint8Array(sum), (x) => x.toString(16).padStart(2, '0')).join('') !==
          expected
        )
          throw Error('Payload changed: ' + file);
        return new Response(
          new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip')),
        ).arrayBuffer();
      }
      const buf = await unpack('mouse-cells/cells.bin.gz', meta.point_sha256);
      const rna = hash
        ? new Float32Array(await unpack('mouse-cell-expression/Met.f32.gz', hash))
        : null;
      const v = new DataView(buf),
        layout = meta.point_layout;
      const input = document.querySelector('#mouseCellId'),
        d = document.querySelector('#mouseCellDetails');
      d.scrollIntoView = () => {};
      d.parentElement.style.display = 'none';
      window.checkBatch = (start, end) => {
        for (let i = start; i < end; i++) {
          const offset = layout.ids.offset + 16 * i;
          const id = String((v.getBigUint64(offset) << 64n) | v.getBigUint64(offset + 8));
          const section = meta.sections[v.getUint16(layout.sections.offset + 2 * i, true)];
          const xyz = [0, 1, 2]
            .map((j) => v.getFloat32(layout.positions.offset + 12 * i + j * 4, true).toFixed(4))
            .join(', ');
          d.hidden = true;
          input.value = id;
          input.form.requestSubmit();
          const text = d.textContent;
          if (
            d.hidden ||
            text.match(/Source cell ID: (\d+)/)?.[1] !== id ||
            !text.includes('Section ' + section) ||
            !text.includes(xyz + ' mm') ||
            (rna && !text.includes('Met: ' + rna[i].toFixed(6) + ' '))
          )
            throw Error('Live search mismatch at ' + i + ' ID ' + id);
        }
      };
    },
    { meta, hash },
  );
  for (let start = 0; start < meta.rendered_cells; start += 5000) {
    const end = Math.min(start + 5000, meta.rendered_cells);
    await page.evaluate(([s, e]) => window.checkBatch(s, e), [start, end]);
    if (end % 200000 === 0 || end === meta.rendered_cells)
      console.log('Live ID searches', end, 'of', meta.rendered_cells);
  }
  await page.evaluate(() => {
    const d = document.querySelector('#mouseCellDetails');
    delete d.scrollIntoView;
    d.parentElement.style.display = '';
    delete window.checkBatch;
  });
}
async function checkPrototype(page, meta, gene, full) {
  const r = require('../protooype/dist/assets/mouse-additional/release.json');
  assert.equal(meta.rendered_cells + r.count + r.other, r.total);
  const details = page.locator('#mouseCellDetails'),
    input = page.locator('#mouseCellId');
  // Warm the on-demand catalog and gene vector before the batched form checks.
  await input.fill('65197607276762659329319733135742329329');
  await input.press('Enter');
  await details.filter({ hasText: gene ? 'Met:' : 'No released cell-type annotation' }).waitFor();
  assert.match(await details.innerText(), /Unverified location/);
  await page.evaluate(
    async ({ r, gene }) => {
      async function read(record) {
        const bytes = await (await fetch('/assets/mouse-additional/' + record.file)).arrayBuffer();
        const sum = await crypto.subtle.digest('SHA-256', bytes);
        if (
          Array.from(new Uint8Array(sum), (b) => b.toString(16).padStart(2, '0')).join('') !==
          record.sha256
        )
          throw Error('Supplement checksum mismatch: ' + record.file);
        return new Response(
          new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')),
        ).arrayBuffer();
      }
      const placed = new DataView(await read(r.registered)),
        other = new DataView(await read(r.catalog));
      const extra = gene ? new Float32Array(await read(r.genes.Met)) : null;
      const values = new Float32Array(r.other);
      if (gene) {
        const buf = await read(r.sparse.Met),
          n = buf.byteLength / 8;
        const rows = new Uint32Array(buf, 0, n),
          rna = new Float32Array(buf, n * 4, n);
        rows.forEach((row, j) => {
          values[row] = rna[j];
        });
      }
      const input = document.querySelector('#mouseCellId'),
        d = document.querySelector('#mouseCellDetails');
      d.scrollIntoView = () => {};
      d.parentElement.style.display = 'none';
      window.checkExtra = async (start, end) => {
        for (let i = start; i < end; i++) {
          const mapped = i < r.count,
            j = i - r.count;
          const v = mapped ? placed : other,
            offset = mapped ? 25 * r.count + 16 * i : 16 * j;
          const id = String((v.getBigUint64(offset) << 64n) | v.getBigUint64(offset + 8));
          input.value = id;
          input.form.requestSubmit();
          if (!mapped) {
            // The loaded catalog and RNA lookups resolve in microtasks.
            for (
              let k = 0;
              k < 12 && (!d.textContent.includes(id) || (gene && !d.textContent.includes('Met:')));
              k++
            )
              await Promise.resolve();
          }
          const text = d.textContent;
          const warning = mapped ? 'Unverified region' : 'Unverified location';
          const value = gene ? (mapped ? extra[i] : values[j]) : null;
          if (
            d.hidden ||
            text.match(/Source cell ID: (\d+)/)?.[1] !== id ||
            !text.includes(warning) ||
            (!mapped &&
              (!text.includes(r.sections[other.getUint8(16 * r.other + j)]) ||
                text.includes('CCF (AP'))) ||
            (gene && !text.includes('Met: ' + value.toFixed(6) + ' '))
          )
            throw Error('Additional record mismatch: ' + id + ' ' + text);
        }
      };
    },
    { r, gene },
  );
  const size = r.count + r.other;
  if (full) {
    for (let s = 0; s < size; s += 5000) {
      const end = Math.min(s + 5000, size);
      await page.evaluate(([a, b]) => window.checkExtra(a, b), [s, end]);
      if (end % 200000 === 0 || end === size)
        console.log('Additional ID searches', end, 'of', size);
    }
  } else {
    for (const i of [0, r.count, r.count + r.typed, size - 1])
      await page.evaluate((i) => window.checkExtra(i, i + 1), i);
  }
  await page.evaluate(() => {
    const d = document.querySelector('#mouseCellDetails');
    delete d.scrollIntoView;
    d.parentElement.style.display = '';
    delete window.checkExtra;
  });
  console.log(
    full ? r.total + ' source IDs checked in this mode' : 'Additional coverage samples passed',
  );
  if (gene) {
    await page.locator('#abcGridOpen').click();
    const grid = page.locator('.abc-grid-workspace');
    await grid.locator('.abc-grid-verified').filter({ hasText: 'Verified cells only' }).waitFor();
    await grid.locator('.abc-grid-loading').waitFor({ state: 'hidden' });
    const status = await grid.locator('.abc-grid-view-header [role=status]').innerText();
    assert.match(status.replace(/[^0-9a-z ]/gi, ''), /1035684 measured cells/);
    await page.locator('#abcGridMaps').click();
    await grid.locator('.abc-grid-verified').waitFor();
    await grid
      .locator('.abc-grid-view-header [role=status]')
      .filter({ hasText: 'eligible squares' })
      .waitFor();
    console.log('Verified-only grid and heatmap passed:', status);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
