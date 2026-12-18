// Run against the local viewer only. Instrument the two modules in memory, never on disk.
const { chromium } = require(process.env.GEAR_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = path.resolve(__dirname, '../dist');
const server = http.createServer((req, res) => {
  const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
  if (
    !file.startsWith(root + path.sep) ||
    !fs.statSync(file, { throwIfNoEntry: false })?.isFile()
  ) {
    res.writeHead(404).end();
    return;
  }
  const mime = {
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.wasm': 'application/wasm',
  };
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  if (file === path.join(root, 'mouse-atlas.js')) {
    res.end(
      fs
        .readFileSync(file, 'utf8')
        .replace('cells = createMouseCells(', 'cells = window.auditCells = createMouseCells('),
    );
  } else if (file === path.join(root, 'mouse-cells.js')) {
    res.end(
      fs
        .readFileSync(file, 'utf8')
        .replace(
          'pointCloud = new THREE.Points(',
          'pointCloud = window.auditCloud = new THREE.Points(',
        )
        .replace('points = decodeCellPoints(', 'points = window.auditPoints = decodeCellPoints(')
        .replace(
          'showCell(pointAt(points, hit.index)',
          'window.auditHit=hit.index; showCell(pointAt(points, hit.index)',
        ),
    );
  } else fs.createReadStream(file).pipe(res);
});
async function run() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.goto('http://127.0.0.1:' + server.address().port + '/index.html#mouse');
    for (const mode of ['ABC cell types', 'ABC gene expression']) {
      await page.getByRole('button', { name: mode, exact: true }).click();
      await page.waitForFunction(
        (gene) =>
          document
            .querySelector('#mouseCellCounts')
            ?.textContent.includes('cell centers displayed') &&
          (!gene ||
            document
              .querySelector('#mouseCellGeneStatus')
              ?.textContent.startsWith('Met · measured RNA')),
        mode === 'ABC gene expression',
        { timeout: 120000 },
      );
      const n = await page.evaluate(() => {
        const p = window.auditPoints,
          v = new DataView(p.ids.buffer, p.ids.byteOffset, p.ids.byteLength);
        window.expectedId = (i) =>
          String((v.getBigUint64(i * 16) << 64n) | v.getBigUint64(i * 16 + 8));
        return p.length;
      });
      // Isolate one indexed point per ray so overlapping points cannot mask it.
      // Aim at the independently transformed source location, not the GPU buffer.
      await page.evaluate(async () => {
        const T = await import('./assets/three.module.js');
        const { ccfToRas, rasToWorld } = await import('./mouse-cells-utils.js');
        const template = await (await fetch('./assets/mouse-ccf/template.json')).json();
        const meta = await (await fetch('./assets/mouse-cells/metadata.json')).json();
        const cloud = window.auditCloud,
          g = cloud.geometry,
          p = window.auditPoints;
        const { start, count } = g.drawRange;
        if (start !== 0 || count !== p.length || !cloud.visible)
          throw Error('Expected all source cells visible');
        const ray = new T.Raycaster();
        ray.params.Points.threshold = 0.008;
        const target = new T.Vector3(),
          hits = [];
        cloud.updateWorldMatrix(true, false);
        try {
          for (let i = 0; i < count; i++) {
            g.setDrawRange(i, 1);
            const xyz = p.positions.subarray(3 * i, 3 * i + 3);
            const ras = ccfToRas(xyz, meta.coordinate_frame.ras_affine_from_ccf_mm);
            target.fromArray(rasToWorld(ras, template)).applyMatrix4(cloud.matrixWorld);
            ray.ray.origin.copy(target).z += 1;
            ray.ray.direction.set(0, 0, -1);
            hits.length = 0;
            ray.intersectObject(cloud, false, hits);
            if (
              hits.length !== 1 ||
              hits[0].index !== i ||
              hits[0].point.distanceTo(target) > 1e-5 ||
              hits[0].distanceToRay > 1e-5
            )
              throw Error('3D ray mismatch at ' + i + ' ' + window.expectedId(i));
          }
        } finally {
          g.setDrawRange(start, count);
        }
      });
      console.log(mode, n, 'isolated 3D ray checks passed');
      const input = page.locator('#mouseCellId'),
        details = page.locator('#mouseCellDetails');
      for (const i of [0, Math.floor(n / 2), n - 1]) {
        const id = await page.evaluate((i) => window.expectedId(i), i);
        await input.fill(id);
        await input.press('Enter');
        assert.ok(await details.isVisible());
        assert.ok((await details.innerText()).includes('Source cell ID: ' + id));
      }
      await input.fill('999999999999999999999999999999999999999');
      await page.getByRole('button', { name: 'Find cell', exact: true }).click();
      assert.match(await details.innerText(), /No matching cell/);
      const canvas = page.locator('#mouseScene canvas');
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      let hits = 0;
      for (const [x, y] of [
        [0.5, 0.48],
        [0.5, 0.55],
        [0.45, 0.5],
        [0.6, 0.5],
        [0.4, 0.6],
        [0.5, 0.6],
      ]) {
        await page.evaluate(() => {
          window.auditHit = null;
        });
        await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
        const id = await page.evaluate(() =>
          window.auditHit === null ? null : window.expectedId(window.auditHit),
        );
        if (!id) continue;
        hits++;
        assert.ok(await details.isVisible());
        const before = await details.innerText();
        assert.ok(before.includes('Source cell ID: ' + id));
        await input.fill('invalid');
        await input.press('Enter');
        await input.fill(id);
        await input.press('Enter');
        assert.equal(await details.innerText(), before);
      }
      console.log(mode, hits, 'real click/search matches');
      assert.equal(hits, 6);
      if (process.argv.includes('--full')) {
        await page.evaluate(() => {
          const d = document.querySelector('#mouseCellDetails');
          d.scrollIntoView = () => {};
          d.parentElement.style.display = 'none';
        });
        for (let start = 0; start < n; start += 5000) {
          await page.evaluate(
            ({ start, end }) => {
              const input = document.querySelector('#mouseCellId'),
                d = document.querySelector('#mouseCellDetails');
              const hit = { distance: 1, index: 0 },
                ray = { params: { Points: {} }, intersectObject: () => [hit] };
              for (let i = start; i < end; i++) {
                hit.index = i;
                const id = window.expectedId(i);
                d.hidden = true;
                if (
                  !window.auditCells.pick(ray) ||
                  d.hidden ||
                  input.value !== id ||
                  !d.textContent.includes('Source cell ID: ' + id)
                )
                  throw Error('Pick mismatch ' + i + ' ' + id);
                const original = d.textContent;
                d.hidden = true;
                input.form.requestSubmit();
                if (d.hidden || d.textContent !== original)
                  throw Error('Search mismatch ' + i + ' ' + id);
              }
            },
            { start, end: Math.min(n, start + 5000) },
          );
          if (start % 200000 === 0) console.log(mode, start, 'of', n);
        }
        console.log(mode, n, 'simulated hits and ID form submissions passed');
        await page.evaluate(() => {
          const d = document.querySelector('#mouseCellDetails');
          delete d.scrollIntoView;
          d.parentElement.style.display = '';
        });
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
