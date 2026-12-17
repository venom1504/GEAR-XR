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
    await whole();
    await click('#abcGridOpen');
    const tiles = loc('.abc-levels button');
    await tiles.nth(4).waitFor();
    console.log(await tiles.allTextContents());
    const cube = loc('.abc-grid-volume canvas');
    await cube.waitFor();
    const viewSwitch = loc('#abcGridVolume');
    assert.equal(await viewSwitch.getAttribute('aria-pressed'), 'true');
    await click('#abcGridMaps');
    assert(await cube.isHidden());
    await viewSwitch.click();
    await cube.waitFor();
    assert.equal(await loc('.abc-grid-jumps button').count(), 1);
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
    await select('#abcGridScale', 'raw');
    console.log(await loc('.abc-grid-legend').innerText());
    await click('.abc-grid-advanced summary');
    await select('#abcGridSample', 'section');
    await tiles.first().click();
    assert.equal(await loc('.abc-levels [aria-current]').count(), 1);
    await select('#abcGridScale', 'z');
    await select('#abcGridGene', { index: 1 });
    await p.waitForFunction(() =>
      document.querySelector('.abc-grid-legend').textContent.includes('Slc17a7'),
    );
    assert.equal(await viewSwitch.getAttribute('aria-pressed'), 'false');
    await loc('.abc-grid-workspace').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const bounds = await viewSwitch.boundingBox();
    assert(bounds && bounds.y >= 0 && bounds.y < 60, '3D grid switch stays pinned');
    await click('#abcGridVolume');
    await cube.waitFor();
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
