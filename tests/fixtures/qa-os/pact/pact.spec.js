const assert = require('node:assert/strict');
const { MatchersV3, PactV3 } = require('@pact-foundation/pact');

const { like } = MatchersV3;

const provider = new PactV3({
  consumer: 'LupinWeb',
  provider: 'LupinApi',
  dir: '/work/pacts',
});

describe('pact', function () {
  this.timeout(120_000);

  it('records a consumer interaction and satisfies it against the mock', async () => {
    provider
      .given('a user exists')
      .uponReceiving('a request for a user')
      .withRequest({ method: 'GET', path: '/users/1' })
      .willRespondWith({
        status: 200,
        headers: { 'Content-Type': 'application/json' },
        body: like({ id: 1, name: 'Ada' }),
      });

    await provider.executeTest(async (mock) => {
      const response = await fetch(`${mock.url}/users/1`);
      const body = await response.json();
      assert.equal(body.name, 'Ada');
    });
  });
});
