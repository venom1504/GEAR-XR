const { chromium } = require(process.env.GEAR_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');
const records = require('../research/abc-atlas/abc1-expression-verification.json');
const original = require('../research/abc-atlas/verification-cells.json');
(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1512, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => {
    console.error(e);
    errors.push(e.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      console.error(msg.text().slice(0, 500));
      errors.push(msg.text());
    }
  });
  page.setDefaultTimeout(60000);
  const l = (q) => page.locator(q),
    select = (n) => page.getByRole('button', { name: 'Zhuang-ABCA-' + n, exact: true }).click();
  const count = (n) => l('#mouseCellCounts').filter({ hasText: n }).waitFor();
  const search = async (id) => {
    await l('#mouseCellId').fill(id);
    await l('#mouseCellId').press('Enter');
    await l('#mouseCellDetails').waitFor();
    return l('#mouseCellDetails').innerText();
  };
  try {
    await page.goto(process.argv[2] + '/#mouse');
    await select(1);
    await page.waitForResponse(
      (r) => r.url().endsWith('block-01.bin.gz') || r.url().endsWith('block-00.bin.gz'),
    );
    await select(2);
    await count('1,035,684');
    assert((await search(original[0].cell_id)).includes('Zhuang-ABCA-2.'));
    await select(1);
    await count('2,563,364');
    await l('#mouseCellGeneStatus').filter({ hasText: 'Met · measured RNA' }).waitFor();
    const capture = async (label) => {
      if (process.env.ABC_SCREEN)
        await page.screenshot({ path: process.env.ABC_SCREEN + label + '.png' });
    };
    await capture('genes');
    assert.match(await search(original[0].cell_id), /No matching cell/);
    for (const sym of ['Met', 'Gad2']) {
      await l('#mouseCellGene').selectOption(sym);
      await l('#mouseCellGeneStatus')
        .filter({ hasText: sym + ' · measured RNA' })
        .waitFor();
      for (const r of records
        .find((x) => x.gene === sym)
        .records.filter((r, i) => i === 0 || i === 31 || r.source_value > 0)
        .slice(0, 7)) {
        const result = await search(r.cell_id);
        assert(result.includes(sym + ': ' + r.source_value.toFixed(6) + ' '), result);
      }
    }
    await l('#cellColorSource').selectOption('estimate');
    await l('#mouseCellGeneStatus').filter({ hasText: 'estimated from neighboring' }).waitFor();
    await l('#mouseModecells').click();
    await l('#mouseCellLevel').selectOption('subclass');
    await capture('types');
    await l('#mouseCellSection').selectOption('6');
    assert.doesNotMatch(await l('#mouseCellCounts').innerText(), /2,563,364/);
    await l('#mouseCellSection').selectOption('all');
    await count('2,563,364');
    await search('invalid');
    const canvas = l('#mouseScene canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.48);
    await l('#mouseCellDetails').filter({ hasText: 'Source cell ID:' }).waitFor({ timeout: 6000 });
    const clicked = await l('#mouseCellDetails').innerText();
    assert.equal(await search(clicked.match(/Source cell ID: (\d+)/)[1]), clicked);
    console.log('Cell ID, click, section, mode switch, estimate and gene checks passed');
    await l('#mouseModegenes').click();
    await l('#cellColorSource').selectOption('measured');
    await l('#abcGridOpen').click();
    const status = l('.abc-grid-view-header [role=status]');
    await status.filter({ hasText: 'eligible cubes' }).waitFor();
    await l('.abc-grid-loading').waitFor({ state: 'hidden' });
    console.log(await status.innerText());
    assert.match(await status.innerText(), /2,563,364/);
    await capture('volume');
    await l('#abcGridMaps').click();
    await status.filter({ hasText: 'eligible squares' }).waitFor();
    await l('#abcGridSize button').filter({ hasText: '25 µm' }).click();
    await l('.abc-grid-loading').waitFor({ state: 'hidden' });
    console.log(await status.innerText());
    await capture('maps');
    await l('.abc-grid-workspace').press('Escape');
    await select(2);
    await count('1,035,684');
    assert.equal(await l('#abcGridOpen').count(), 1);
    assert.equal(await l('.abc-grid-workspace').count(), 1);
    assert.deepEqual(errors, []);
    console.log('Volume, heatmap and return to ABC-2 passed');
  } catch (e) {
    console.error((await l('body').innerText()).slice(-950));
    throw e;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
