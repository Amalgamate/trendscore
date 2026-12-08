/**
 * Harvest full text from KICD curriculum design PDFs hosted on Google Drive.
 *
 * The Drive /preview endpoint renders a PDF in a JS viewer that exposes an
 * accessibility text layer in the top document's innerText. Only the pages
 * that have been scrolled into view are present in that layer, so we walk the
 * viewer's scroll container to force every page to render before reading.
 *
 * Usage: node extract-kicd.js <manifest.json> <outdir>
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const manifest = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const outDir = process.argv[3] || 'text';
fs.mkdirSync(outDir, { recursive: true });

async function harvest(page) {
  await page.waitForTimeout(6000);
  await page.evaluate(async () => {
    const sc = [...document.querySelectorAll('div')]
      .filter(e => e.scrollHeight > e.clientHeight + 500 && e.clientHeight > 200)[0];
    if (!sc) return;
    for (let y = 0; y < sc.scrollHeight; y += 450) {
      sc.scrollTop = y;
      await new Promise(r => setTimeout(r, 180));
    }
    sc.scrollTop = sc.scrollHeight;
    await new Promise(r => setTimeout(r, 1500));
  });
  return await page.evaluate(() => document.body.innerText);
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36' });
  const page = await ctx.newPage();

  for (const doc of manifest) {
    const outFile = path.join(outDir, doc.id + '.txt');
    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 5000) {
      console.log(`SKIP  ${doc.id} (${doc.label}) - already extracted`);
      continue;
    }
    const url = `https://drive.google.com/file/d/${doc.driveId}/preview`;
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      const text = await harvest(page);
      const pages = (text.match(/Page \d+ of \d+/g) || []).length;
      fs.writeFileSync(outFile, text, 'utf8');
      console.log(`OK    ${doc.id} (${doc.label}) - ${text.length} chars, ${pages} page markers`);
    } catch (e) {
      console.log(`FAIL  ${doc.id} (${doc.label}) - ${e.message.split('\n')[0]}`);
    }
  }

  await browser.close();
})();
