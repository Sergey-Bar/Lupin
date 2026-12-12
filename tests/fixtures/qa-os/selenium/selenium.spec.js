const assert = require('node:assert/strict');
const { Builder } = require('selenium-webdriver');

describe('selenium', function () {
  this.timeout(120_000);
  let driver;

  before(async () => {
    driver = await new Builder()
      .usingServer('http://127.0.0.1:4444')
      .withCapabilities({
        browserName: 'chrome',
        'goog:chromeOptions': {
          binary: process.env.CHROME_PATH,
          args: [
            '--headless',
            '--no-sandbox',
            '--disable-dev-shm-usage',
            '--disable-crash-reporter',
            '--disable-breakpad',
            `--user-data-dir=/tmp/chrome-profile-${process.pid}`,
          ],
        },
      })
      .build();
  });

  after(async () => {
    await driver?.quit();
  });

  it('renders a heading', async () => {
    await driver.get('data:text/html;charset=utf-8,%3Ch1%3ELupin%3C%2Fh1%3E');
    assert.equal(await driver.findElement({ css: 'h1' }).getText(), 'Lupin');
  });
});
