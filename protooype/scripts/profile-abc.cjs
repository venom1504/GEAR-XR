// Compare the existing and progressive viewers with the same browser and viewport.
const { chromium } = require(process.env.GEAR_PLAYWRIGHT || 'playwright');
(async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    for (const dataset of process.argv.slice(3)) {
      const page = await browser.newPage({ viewport: { width: 1536, height: 960 } });
      page.setDefaultTimeout(120000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') console.error(m.text().slice(0, 400));
      });
      await page.goto(process.argv[2] + '/#mouse');
      await page.locator('#mouseModegenes').waitFor();
      await page.evaluate(() => {
        performance.clearResourceTimings();
        window.t0 = performance.now();
      });
      if (dataset === '1')
        await page.getByRole('button', { name: 'Zhuang-ABCA-1', exact: true }).click();
      else await page.locator('#mouseModegenes').click();
      await page
        .locator('#mouseCellGeneStatus')
        .filter({ hasText: 'Met · measured RNA' })
        .waitFor();
      await page
        .locator('#mouseCellCounts')
        .filter({ hasText: 'cell centers displayed' })
        .waitFor();
      const full = await page.evaluate(() => performance.now() - t0);
      await page.locator('#mouseCellGene').selectOption('Gad2');
      await page
        .locator('#mouseCellGeneStatus')
        .filter({ hasText: 'Gad2 · measured RNA' })
        .waitFor();
      const profile = await page.evaluate(
        (full) => ({
          full,
          switch: performance.now() - t0 - full,
          preview: performance.getEntriesByName('abc-first-block').at(-1)?.startTime - t0,
          draw: performance.getEntriesByName('abc-first-draw').at(-1)?.startTime - t0,
          bytes: performance
            .getEntriesByType('resource')
            .filter((x) => x.name.includes('/assets/'))
            .reduce((n, r) => n + r.encodedBodySize, 0),
          heap: performance.memory?.usedJSHeapSize,
          counts: document.querySelector('#mouseCellCounts').innerText,
        }),
        full,
      );
      await page.locator('#mouseRotate').click();
      const frames = await page.evaluate(async () => {
        const samples = [];
        let prior = await new Promise(requestAnimationFrame);
        for (let i = 0; i < 60; i++) {
          const now = await new Promise(requestAnimationFrame);
          samples.push(now - prior);
          prior = now;
        }
        samples.sort((a, b) => a - b);
        return {
          median: samples[29],
          p95: samples[56],
          fps: 60000 / samples.reduce((a, b) => a + b, 0),
        };
      });
      await page.locator('#mouseRotate').click();
      await page.locator('#mouseZoomIn').click();
      await page.locator('#mouseZoomOut').click();
      console.log(
        JSON.stringify({ dataset, ...profile, frames, errors, browser: browser.version() }),
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
