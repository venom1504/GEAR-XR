const { chromium } = require(process.env.GEAR_PLAYWRIGHT || 'playwright');
const assert = require('node:assert/strict');

// Pick a verified cell with only Gad2 detected in the example. Its projection
// is easy to check analytically, including the negative unconstrained score.
function fixture(specimen) {
  const prefix = specimen === 1 ? 'abc1-' : '';
  const records = require('../research/abc-atlas/' + prefix + 'expression-verification.json');
  const [a, b, c, d] = ['Slc17a7', 'Slc17a6', 'Gad2', 'Slc32a1'].map(
    (gene) => records.find((r) => r.gene === gene).records,
  );
  return c.find(
    (r, i) =>
      r.source_value > 0 &&
      [a, b, d].every((vector) => vector[i].cell_id === r.cell_id && vector[i].source_value === 0),
  );
}

(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && /shader|webgl/i.test(m.text())) errors.push(m.text().slice(0, 400));
  });
  const l = (id) => page.locator('#' + id);
  const wait = (id, hasText) => l(id).filter({ hasText }).waitFor();
  const run = l('mouseProjectionRun');
  const status = l('mouseProjectionStatus');
  const capture = async (name) => {
    if (process.env.ABC_SCREEN)
      await page.screenshot({ path: process.env.ABC_SCREEN + name + '.png' });
  };
  try {
    await page.goto((process.argv[2] || 'http://127.0.0.1:8797') + '/#mouse');
    for (const specimen of [2, 1]) {
      const count = specimen === 1 ? '2,563,364' : '1,035,684';
      if (specimen === 2) await l('mouseModegenes').click();
      else await page.getByRole('button', { name: 'Zhuang-ABCA-1', exact: true }).click();
      await wait('mouseCellCounts', count);
      await wait('mouseCellGeneStatus', 'Met · measured RNA');
      const { cell_id, source_value: x } = fixture(specimen);
      const checkScore = async (name, value) => {
        await l('mouseCellId').fill(cell_id);
        await l('mouseCellId').press('Enter');
        const details = await l('mouseCellDetails').innerText();
        assert(
          details.includes(name + ' · ' + Number(Math.fround(value).toPrecision(5)) + ' '),
          details,
        );
      };
      await l('cellColorSource').selectOption('projection');
      const algo = l('mouseProjectionAlgorithm');
      assert.equal(await algo.locator('option').count(), 4);
      for (const method of ['pca', 'ls', 'nmf', 'binary']) {
        await algo.selectOption(method);
        await run.click();
        await status
          .filter({ hasText: /cells scored/ })
          .or(page.locator('.projection-error'))
          .waitFor();
        assert(
          (await status.innerText()).includes(count + ' cells scored'),
          await status.innerText(),
        );
        await wait('mouseCellGeneSummary', count);
        if (method === 'pca') {
          await capture('pca-' + specimen);
          assert.match(await l('mouseCellGeneScale').innerText(), /-/);
          await checkScore('Contrast', -0.5 * x);
        } else if (method === 'binary') await checkScore('Detected genes', 1);
        else {
          // For this example W'W has diagonal 2.04 and off-diagonal 0.4.
          const det = 2.04 ** 2 - 0.4 ** 2;
          await checkScore('Set_A', method === 'ls' ? (-0.4 * x) / det : 0);
          await l('mouseProjectionPattern').selectOption({ index: 1 });
          await checkScore('Set_B', method === 'ls' ? (2.04 * x) / det : x / 2.04);
        }
        console.log('ABCA-' + specimen, method, await status.innerText());
      }

      await l('abcGridOpen').click();
      await page
        .locator('.abc-grid-view-header [role=status]')
        .filter({ hasText: 'Met' })
        .filter({ hasText: 'measured cells' })
        .waitFor();
      await l('abcGridGene').selectOption('Pvalb');
      await page
        .locator('.abc-grid-view-header [role=status]')
        .filter({ hasText: 'Pvalb' })
        .filter({ hasText: 'measured cells' })
        .waitFor();
      await page.getByRole('button', { name: 'Back to ABC cells' }).click();
      await checkScore('Detected genes', 1);
      const choose = (name) =>
        l('projectionSources').getByRole('button', { name, exact: true }).click();
      await choose('1,122 genes');
      const checks = page.locator('#projectionList input[type=checkbox]');
      assert.equal(await checks.count(), 1122);
      await l('projectionSearch').fill('Htr7');
      await page.locator('#projectionList input[value=Htr7]').check();
      await run.click();
      await wait('mouseProjectionStatus', '1 gene · ' + count + ' cells scored');
      await l('projectionSearch').fill('');
      await l('projectionAll').click();
      await run.click();
      await wait('mouseProjectionStatus', '1,122 genes · ' + count + ' cells scored');
      await capture('panel-' + specimen);
      // Independently read the score for this same source row from the checked release.
      const sourceDir = specimen === 1 ? 'abc1/' : '';
      const readScore = (name) => {
        const file = require('node:path').join(
          __dirname,
          '../dist/assets',
          sourceDir,
          'mouse-cell-expression/panel',
          name + '.f32.gz',
        );
        return require('node:zlib')
          .gunzipSync(require('node:fs').readFileSync(file))
          .readFloatLE(fixture(specimen).index * 4);
      };
      await checkScore('Detected genes', readScore('binary'));
      for (const [method, key] of [
        ['pca', 'sum'],
        ['ls', 'mean'],
        ['nmf', 'mean'],
      ]) {
        await algo.selectOption(method);
        await run.click();
        await wait('mouseProjectionStatus', '1,122 genes · ' + count + ' cells scored');
        await checkScore('Pattern 1', readScore(key));
      }
      await algo.selectOption('binary');
      await choose('Example data');
      assert.match(await l('mouseProjectionInput').inputValue(), /Slc17a7/);
      await choose('Load file');
      await l('mouseProjectionInput').fill('Htr7');
      await choose('1,122 genes');
      assert.equal(await page.locator('#projectionList input:checked').count(), 1122);
      await choose('Load file');
      assert.equal(await l('mouseProjectionInput').inputValue(), 'Htr7');
      await run.click();
      await wait('mouseProjectionStatus', '1 gene · ' + count + ' cells scored');
      console.log('Full catalog, selection, all-gene count and saved file input passed');
      await l('mouseProjectionInput').fill('NotAGene');
      await run.click();
      await wait('mouseProjectionStatus', 'unavailable');
      assert(await l('mouseCellGeneScale').isHidden());
      await algo.selectOption('pca');
      await page.locator('#mouseProjection input[type=file]').setInputFiles({
        name: 'weights.tsv',
        mimeType: 'text/tab-separated-values',
        buffer: Buffer.from('Gene\tCustom\nGad2\t-2'),
      });
      await page.waitForFunction(() =>
        document.getElementById('mouseProjectionInput').value.includes('Custom'),
      );
      await run.click();
      await wait('mouseProjectionStatus', 'cells scored');
      await checkScore('Custom', -2 * x);
      await run.evaluate((b) => {
        b.click();
        b.click();
      });
      await wait('mouseProjectionStatus', 'canceled');
      // Corrupt one local browser response only, leaving packaged data intact.
      const url = '**/mouse-cell-expression/Gad2.f32.gz';
      const corrupt = (route) => route.fulfill({ status: 200, body: 'broken' });
      await page.context().route(url, corrupt);
      await run.click();
      await status.filter({ hasText: /checksum mismatch|cells scored/ }).waitFor();
      assert.match(await status.innerText(), /checksum mismatch/);
      assert(await l('mouseCellGeneScale').isHidden());
      await page.context().unroute(url, corrupt);

      const genes = await l('mouseCellGene')
        .locator('option')
        .evaluateAll((options) => options.map((o) => o.value));
      assert.equal(genes.length, 20);
      await algo.selectOption('binary');
      await l('mouseProjectionInput').fill(genes.join('\n'));
      await run.click();
      await wait('mouseProjectionStatus', '20 genes · ' + count + ' cells scored');
      const prefix = specimen === 1 ? 'abc1-' : '';
      const measurements = require(
        '../research/abc-atlas/' + prefix + 'expression-verification.json',
      );
      const detected = measurements.filter(
        (g) => g.records.find((r) => r.cell_id === cell_id).source_value > 0,
      ).length;
      await checkScore('Detected genes', detected);
      console.log('Damaged file rejected, verified 20-gene count');
      await l('cellColorSource').selectOption('estimate');
      await wait('mouseCellGeneStatus', 'estimated from neighboring');
      await l('cellColorSource').selectOption('measured');
      await wait('mouseCellGeneStatus', 'Pvalb · measured RNA');
      assert.equal(await l('mouseCellGene').inputValue(), 'Pvalb');
      console.log('Grid, input, cancellation, measurement and estimate modes passed');
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    console.error(errors, await page.locator('#mouseGeneQuickPanel').allInnerTexts());
    await capture('error');
    throw error;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
