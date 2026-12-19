const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const [dir, out] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1600, height: 1060 }, deviceScaleFactor: 1 });
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.svg'))) {
    await p.setContent(`<html><body style="margin:0">${fs.readFileSync(path.join(dir, f), 'utf8')}</body></html>`);
    await p.locator('svg').screenshot({ path: path.join(out, f.replace('.svg', '.png')) });
  }
  await b.close();
})();
