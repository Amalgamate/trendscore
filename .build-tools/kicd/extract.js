module.exports = async (page) => {
  return await page.evaluate(() => {
    const t = document.body.innerText;
    return t;
  });
};
