// Extract full text from a Google Drive PDF preview via the accessibility text layer.
async function harvest(page) {
  await page.waitForTimeout(4000);
  await page.evaluate(async () => {
    const sc = [...document.querySelectorAll('div')]
      .filter(e => e.scrollHeight > e.clientHeight + 500 && e.clientHeight > 200)[0];
    if (!sc) return;
    for (let y = 0; y < sc.scrollHeight; y += 500) {
      sc.scrollTop = y;
      await new Promise(r => setTimeout(r, 200));
    }
    sc.scrollTop = sc.scrollHeight;
    await new Promise(r => setTimeout(r, 1500));
  });
  return await page.evaluate(() => document.body.innerText);
}
module.exports = { harvest };
