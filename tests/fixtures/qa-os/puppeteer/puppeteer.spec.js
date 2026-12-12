const assert = require('node:assert/strict');
const puppeteer = require('puppeteer-core');

describe('puppeteer', function () {
  this.timeout(60_000);
  let browser;
  let page;

  before(async () => {
    browser = await puppeteer.launch({
      executablePath: process.env.CHROME_PATH,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    page = await browser.newPage();
  });

  after(async () => {
    await browser.close();
  });

  it('renders a heading', async () => {
    await page.setContent('<h1>Lupin</h1>');
    assert.equal(await page.$eval('h1', (element) => element.textContent), 'Lupin');
  });
});
