import { expect, test } from '@playwright/test';

test('reaches the API through the proxy of the web server', async ({
  request,
}) => {
  const response = await request.get('/api/health');

  expect(response.status()).toBe(200);
});
