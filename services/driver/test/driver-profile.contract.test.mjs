import assert from 'node:assert/strict';
import { test } from 'node:test';
import contract from '../../../contracts/driver-profile.contract.json' with { type: 'json' };

const base = process.env.DRIVER_BASE_URL ?? 'http://127.0.0.1:18103';
const token = process.env.LAB3_INTERNAL_TOKEN ?? 'lab3-dev-internal-token';

async function verifyResponse(request, expected, headers) {
  const response = await fetch(new URL(request.path, base), {
    method: request.method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, expected.status, request.path);
  assert.equal(response.headers.get('content-type')?.split(';')[0], expected.contentType);
  assert.partialDeepStrictEqual(await response.json(), expected.body);
}

for (const { id, request, response } of contract.interactions) {
  test(`Driver provides ${id} according to the Order Query contract`, async () => {
    assert.equal(request.authentication, 'internal-bearer');
    await verifyResponse(request, response, { Authorization: `Bearer ${token}` });
  });
}

test('Driver requires internal bearer authorization for profile lookup', async () => {
  await verifyResponse(contract.interactions[0].request, contract.missingCredentials, {});
});
