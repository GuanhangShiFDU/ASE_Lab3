import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import contract from '../contracts/driver-profile.contract.json' with { type: 'json' };
import { issueUserToken } from '../shared/jwt.mjs';
import { createDriverLookup, createReadHandler } from '../src/http.mjs';

const signingKey = 'contract-passenger-signing-key';
const internalToken = 'contract-driver-internal-token';

async function listen(t, handler) {
  const server = createServer(handler);
  const ready = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await ready;
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

for (const interaction of contract.interactions) {
  test(`Order Query consumer contract: ${interaction.id}`, async t => {
    const { request, response, consumer } = interaction;
    assert.equal(request.authentication, 'internal-bearer');

    const calls = [];
    const driverUrl = await listen(t, (incoming, outgoing) => {
      calls.push({
        method: incoming.method,
        path: incoming.url,
        authorization: incoming.headers.authorization,
      });
      const body = response.status === 200
        ? { ...response.body, online: false, available: false, currentOrderId: null }
        : response.body;
      outgoing.writeHead(response.status, { 'Content-Type': response.contentType });
      outgoing.end(JSON.stringify(body));
    });
    const order = {
      orderId: '1d6a9754-46fa-4f3c-9f25-85d35ffd4e1c',
      passengerId: 'passenger-1',
      driverId: consumer.driverId,
      status: 'ASSIGNED',
      orderVersion: 2,
    };
    const queryUrl = await listen(t, createReadHandler({
      model: { find: async id => id === order.orderId ? order : null },
      lookupDriver: createDriverLookup({ url: driverUrl, token: internalToken }),
      signingKey,
    }));
    const passengerToken = issueUserToken(
      { id: order.passengerId, role: 'passenger' },
      signingKey,
      Math.floor(Date.now() / 1000) + 60,
    );
    const detail = await fetch(`${queryUrl}/orders/${order.orderId}`, {
      headers: { Authorization: `Bearer ${passengerToken}` },
      signal: AbortSignal.timeout(5000),
    });

    assert.equal(detail.status, 200);
    assert.deepEqual(await detail.json(), { ...order, ...consumer });
    assert.deepEqual(calls, [{
      method: request.method,
      path: request.path,
      authorization: `Bearer ${internalToken}`,
    }]);
    t.diagnostic(`Driver HTTP ${response.status}; detail HTTP 200 ${consumer.driverProfileStatus}`);
  });
}
