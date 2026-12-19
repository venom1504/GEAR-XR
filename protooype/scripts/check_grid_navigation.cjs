const { chromium } = require(process.env.GEAR_PLAYWRIGHT || 'playwright'),
  assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1366, height: 810 } });
    const errors = [];
    p.on('pageerror', (e) => {
      console.log(e.message);
      errors.push(e.message);
    });
    p.setDefaultTimeout(process.env.GEAR_QA_URL ? 110000 : 15000);
    const loc = (s) => p.locator(s),
      click = async (s) => loc(s).first().click(),
      select = (s, v) => p.selectOption(s, v);
    await p.goto((process.env.GEAR_QA_URL || 'http://127.0.0.1:8817/') + '#mouse');
    await loc('#mouseModegenes').waitFor();
    await click('#mouseRegionList button');
    await click('#mouseIsolate');
    await click('#mouseCutawayToggle');
    await click('#mouseModegenes');
    await p.waitForSelector('#abcGridOpen:enabled');
    async function whole() {
      assert(await loc('#mouseIsolate').isDisabled());
      assert.equal(await loc('#mouseCutawayToggle').getAttribute('aria-pressed'), 'false');
      assert.equal(await loc('#mouseCellSection').inputValue(), 'all');
      const msg = await loc('#mouseCellCounts').textContent();
      console.log(msg.slice(0, 95));
      assert.match(msg, /1,035,684 cell centers displayed/);
    }
    async function checkCsv(volume) {
      await loc('.abc-grid-loading').waitFor({ state: 'hidden' });
      const step = Number(await loc('#abcGridSize [aria-pressed="true"]').getAttribute('value'));
      const [download] = await Promise.all([
        p.waitForEvent('download'),
        p.getByText('Download grid values (CSV)', { exact: true }).click(),
      ]);
      const data = require('node:fs')
        .readFileSync(await download.path(), 'utf8')
        .trim()
        .split('\n');
      const parse = (line) => line.slice(1, -1).split('","');
      const cols = parse(data.shift());
      const density = cols.indexOf(
        volume ? 'sampled_cells_per_ccf_mm3' : 'cells_per_projected_mm2',
      );
      const positive = cols.indexOf('cells_above_threshold');
      const dimension = cols.indexOf(volume ? 'ccf_cube_volume_mm3' : 'projected_area_mm2');
      assert(density >= 0 && dimension >= 0 && positive >= 0 && data.length);
      assert(!cols.includes(volume ? 'cells_per_projected_mm2' : 'sampled_cells_per_ccf_mm3'));
      for (const line of data) {
        const row = parse(line);
        assert(Math.abs(Number(row[dimension]) - step ** (volume ? 3 : 2)) < 1e-9);
        assert(Math.abs(row[positive] / row[dimension] - row[density]) < 1e-6);
      }
      console.log('Verified CSV', cols[density], data.length);
    }
    await whole();
    await click('#abcGridOpen');
    const tiles = loc('.abc-levels button');
    await tiles.nth(4).waitFor();
    console.log(await tiles.allTextContents());
    const cube = loc('.abc-grid-volume canvas');
    await cube.waitFor();
    const viewSwitch = loc('#abcGridVolume');
    assert.equal(await viewSwitch.getAttribute('aria-pressed'), 'true');
    async function checkToolbar() {
      const buttons = loc('.abc-grid-switch button');
      const positions = () =>
        buttons.evaluateAll((items) =>
          items.map((item) => {
            const { x, y } = item.getBoundingClientRect();
            return [x, y];
          }),
        );
      for (const [width, height] of [
        [1366, 810],
        [1024, 600],
        [390, 740],
      ]) {
        await p.setViewportSize({ width, height });
        if (width <= 600 && (await viewSwitch.getAttribute('aria-pressed')) === 'true')
          await click('#continueOnPhone');
        const pane = loc(width <= 600 ? '.abc-grid-body' : '.abc-grid-main');
        await pane.evaluate((el) => (el.scrollTop = 0));
        const initial = await positions();
        assert.equal(initial.length, 2);
        assert(initial.every(([x, y]) => x >= 0 && y >= 0 && y < 60));
        const bar = await loc('.abc-grid-view-header').boundingBox();
        assert((await pane.boundingBox()).y >= bar.y + bar.height, 'Data starts below the toolbar');
        for (const fraction of [0.5, 1, 0]) {
          const offset = await pane.evaluate((el, f) => {
            el.scrollTop = (el.scrollHeight - el.clientHeight) * f;
            return el.scrollTop;
          }, fraction);
          if (fraction) assert(offset > 0, 'Data panel scrolled');
          if (fraction === 1) {
            await buttons.first().click({ trial: true });
            await buttons.last().click({ trial: true });
            if (process.env.GEAR_SCREENSHOT)
              await p.screenshot({ path: `/tmp/gear-scrolled-${width}.png` });
          }
          assert.deepEqual(await positions(), initial, 'View buttons stay stationary');
        }
      }
      await p.setViewportSize({ width: 1366, height: 810 });
      console.log('Fixed toolbar verified at desktop, small laptop and phone sizes');
    }
    await checkToolbar();
    await click('#abcGridMaps');
    assert(await cube.isHidden());
    await viewSwitch.click();
    await cube.waitFor();
    assert.equal(await loc('.abc-grid-jumps button').count(), 1);
    await checkCsv(true);
    await loc('.abc-grid-main').evaluate((el) => (el.scrollTop = 0));
    const cut = loc('.abc-grid-volume input[type="range"]');
    await cut.press('End');
    await click('.abc-grid-volume-tools button');
    assert.equal(await cut.inputValue(), '0');
    if (process.env.GEAR_SCREENSHOT) await p.screenshot({ path: '/tmp/grid-rotatable.png' });
    await tiles.nth(2).click();
    assert(await cube.isHidden());
    if (process.env.GEAR_SCREENSHOT) await p.screenshot({ path: process.env.GEAR_SCREENSHOT });
    const map = await loc('.abc-grid-charts figure > canvas').boundingBox();
    assert(map.y + map.height <= 810, 'Heatmap fits laptop screen');
    assert.equal(await loc('#abcGridDisplay,#abcGridGeometry').count(), 0);
    await tiles.nth(2).click();
    assert(await loc('.abc-grid-charts figure > canvas').isVisible());
    assert.equal(await loc('.abc-levels [aria-current]').count(), 1);
    await select('#abcGridMetric', 'density');
    await loc('.abc-grid-loading').waitFor({ state: 'hidden' });
    await select('#abcGridScale', 'raw');
    console.log(await loc('.abc-grid-legend').innerText());
    assert.equal(await loc('#abcGridSample,#abcGridSlab').count(), 0);
    assert.match(await loc('.abc-grid-legend').innerText(), /mm²/);
    assert.doesNotMatch(await loc('.abc-grid-workspace').innerText(), /mm³/);
    await checkCsv(false);
    await tiles.first().click();
    assert.equal(await loc('.abc-levels [aria-current]').count(), 1);
    await select('#abcGridScale', 'z');
    await select('#abcGridGene', { index: 1 });
    await p.waitForFunction(() =>
      document.querySelector('.abc-grid-legend').textContent.includes('Slc17a7'),
    );
    assert.equal(await viewSwitch.getAttribute('aria-pressed'), 'false');
    await checkToolbar();
    await loc('.abc-grid-main').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const bounds = await viewSwitch.boundingBox();
    assert(bounds && bounds.y >= 0 && bounds.y < 60, '3D grid switch stays pinned');
    await click('#abcGridVolume');
    await cube.waitFor();
    await loc('.abc-grid-loading').waitFor({ state: 'hidden' });
    assert.equal(await loc('.abc-grid-main').evaluate((el) => el.scrollTop), 0);
    assert(await loc('.abc-grid-charts figure > canvas').isHidden());
    assert.match(
      await loc('.abc-grid-view-header > p').first().innerText(),
      /1,035,684 measured cells/,
    );
    await tiles.last().click();
    assert(await cube.isHidden());
    await click('.abc-grid-jumps button');
    await whole();
    assert.equal(await loc('#mouseCellGene').inputValue(), 'Slc17a7');
    await click('#mouseRegionList button');
    await click('#mouseIsolate');
    await click('#mouseCutawayToggle');
    await select('#mouseCellSection', '15');
    await click('#mouseReset');
    await whole();
    await click('#mouseModeanatomy');
    await click('#mouseRegionList button');
    await click('#mouseModecells');
    await whole();
    await click('#mouseCellLegend button');
    await click('#mouseReset');
    await whole();
    assert.deepEqual(errors, []);
    console.log('Passed');
  } finally {
    await browser.close();
  }
})();
