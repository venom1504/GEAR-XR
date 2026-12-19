const { chromium } = require(process.env.GEAR_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(90000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.text().includes('Grid worker unavailable'))
        errors.push(m.text().slice(0, 160));
    });
    const l = (s) => page.locator(s);
    const status = l('.abc-grid-view-header p');
    const waiting = l('.abc-grid-loading');
    const volume = l('.abc-grid-volume-canvas canvas');
    const heat = l('.abc-grid-charts figure > canvas');
    const fine = l('#abcGridSize button:first-child'),
      coarse = l('#abcGridSize button:last-child');
    const ready = async (pattern) => {
      await status.filter({ hasText: pattern }).waitFor();
      await waiting.waitFor({ state: 'hidden' });
      console.log(await status.innerText());
      assert(await l('.abc-grid-main > button').isEnabled());
    };
    const capture = async (name) => {
      if (process.env.ABC_SCREEN)
        await page.screenshot({ path: process.env.ABC_SCREEN + name + '.png' });
    };
    await page.goto(process.argv[2] + '/#mouse');
    const first = process.argv[3] !== '2';
    await page
      .getByRole('button', { name: 'Zhuang-ABCA-' + (first ? '1' : '2'), exact: true })
      .click();
    await l('#mouseCellGeneStatus').filter({ hasText: 'Met · measured RNA' }).waitFor();
    await l('#abcGridOpen:enabled').click();
    await waiting.waitFor();
    assert(await l('.abc-grid-main > button').isDisabled());
    await volume.waitFor();
    await capture('preview');
    await ready(first ? /925,001 eligible cubes/ : /377,359 eligible cubes/);
    await capture('ready');
    const cut = l('.abc-grid-volume input[type=range]');
    await fine.click();
    await waiting.waitFor();
    await cut.press('ArrowRight');
    await volume.hover();
    await page.mouse.wheel(0, -60);
    await ready(first ? /1,839,059 eligible cubes/ : /eligible cubes/);
    assert.equal(await cut.inputValue(), '1');
    await l('.abc-grid-volume-tools button').first().click();
    assert.equal(await cut.inputValue(), '0');
    const box = await volume.boundingBox();
    for (const x of [0.46, 0.39, 0.55, 0.27, 0.63]) {
      await page.mouse.click(box.x + box.width * x, box.y + box.height * 0.49);
      if ((await l('.abc-grid-picked').innerText()).includes('Cube AP')) break;
    }
    assert.match(await l('.abc-grid-picked').innerText(), /Cube AP.*measured cells/);
    await coarse.click();
    await waiting.waitFor();
    await l('#abcGridMaps').click();
    await fine.click();
    await waiting.waitFor();
    await capture('maps-loading');
    await ready(/eligible squares/);
    assert.match(await l('.abc-grid-caption').innerText(), /25 × 25/);
    await capture('maps');
    assert.deepEqual(await heat.evaluate((c) => [c.width, c.height]), [2400, 1700]);
    await l('.abc-levels button').first().click();
    assert.equal(await l('.abc-levels [aria-current]').count(), 1);
    await l('#abcGridScale').selectOption('raw');
    await l('#abcGridGene').selectOption('Gad2');
    await l('.abc-grid-legend').filter({ hasText: 'Gad2' }).waitFor();
    await ready(/eligible squares/);
    await l('#abcGridVolume').click();
    await waiting.waitFor();
    await page.keyboard.press('Escape');
    await l('.abc-grid-workspace').waitFor({ state: 'hidden' });
    await l('#abcGridOpen').click();
    await ready(/Gad2.*eligible cubes/);
    assert.deepEqual(errors, []);
    console.log(
      'Preview, camera, cube picking, superseded calculations, section selection, gene switching and reopen passed.',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
