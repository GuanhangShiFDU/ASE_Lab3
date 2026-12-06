import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { issueUserToken } from '../shared/jwt.mjs';
import { createDriverLookup, createReadHandler } from '../src/http.mjs';

const signingKey = 'test-user-signing-key';
const driverToken = 'test-internal-token';
const order = {
  orderId: '1d6a9754-46fa-4f3c-9f25-85d35ffd4e1c',
  passengerId: 'passenger-1',
  driverId: 'driver-1',
  status: 'ASSIGNED',
  orderVersion: 2,
};
const driver = { driverId: order.driverId, displayName: '司机一' };
const detail = `/orders/${order.orderId}`;

function send(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(value));
}

async function listen(t, handler) {
  const server = createServer(handler);
  const started = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await started;
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

async function fixture(t, respond) {
  const calls = [];
  const logs = [];
  const driverUrl = await listen(t, (request, response) => {
    calls.push({ method: request.method, path: request.url, authorization: request.headers.authorization });
    respond(response, calls.length);
  });
  const lookupDriver = createDriverLookup({
    url: driverUrl, token: driverToken, log: (event, details) => logs.push({ event, details }),
  });
  const queryUrl = await listen(t, createReadHandler({
    model: { find: async id => id === order.orderId ? order : null },
    lookupDriver,
    signingKey,
  }));
  const token = issueUserToken({ id: order.passengerId, role: 'passenger' }, signingKey,
    Math.floor(Date.now() / 1000) + 60);
  return {
    calls,
    logs,
    async read() {
      const response = await fetch(queryUrl + detail, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, 200);
      return response.json();
    },
  };
}

function available(body) {
  assert.deepEqual(body, { ...order, driver, driverProfileStatus: 'AVAILABLE' });
}

function unavailable(body) {
  assert.deepEqual(body, { ...order, driver: null, driverProfileStatus: 'UNAVAILABLE' });
}

test('healthy Driver returns a profile via the authorized detail API', async t => {
  const { calls, read } = await fixture(t, response => send(response, 200, driver));
  available(await read());
  assert.deepEqual(calls, [{
    method: 'GET', path: '/internal/drivers/driver-1', authorization: `Bearer ${driverToken}`,
  }]);
  t.diagnostic('HTTP 200 AVAILABLE; one authorized Driver call');
});

test('a slow Driver response body times out and exhausts the bounded retry', async t => {
  const { calls, logs, read } = await fixture(t, response => {
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.write('{"driverId":');
  });
  unavailable(await read());
  assert.equal(calls.length, 2);
  assert.deepEqual(logs.filter(({ event }) => event === 'retry').map(({ details }) => details.reason), ['timeout']);
  t.diagnostic('HTTP 200 UNAVAILABLE; two attempts and one timeout retry');
});

test('one HTTP 503 is retried, then the returned profile is used', async t => {
  const { calls, logs, read } = await fixture(t, (response, attempt) => {
    send(response, attempt === 1 ? 503 : 200, driver);
  });
  available(await read());
  assert.equal(calls.length, 2);
  assert.equal(logs.filter(({ event }) => event === 'retry').length, 1);
  t.diagnostic('Driver 503 → 200 in two attempts; detail HTTP 200 AVAILABLE');
});

test('missing or invalid driver profiles degrade without retry or circuit opening', async t => {
  const { calls, logs, read } = await fixture(t, (response, attempt) => {
    if (attempt === 1) return send(response, 404, { error: { code: 'NOT_FOUND' } });
    if (attempt === 2) return send(response, 200, { ...driver, driverId: 'other-driver' });
    if (attempt === 3) {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      return response.end('invalid JSON');
    }
    return send(response, 200, driver);
  });
  for (let attempt = 1; attempt <= 3; attempt++) {
    unavailable(await read());
    assert.equal(calls.length, attempt);
  }
  available(await read());
  assert.equal(calls.length, 4);
  assert.equal(logs.some(({ event }) => event === 'retry' || event === 'circuit_open'), false);
});

test('four active driver lookups are allowed and the fifth degrades immediately', async t => {
  const held = [];
  const ready = Promise.withResolvers();
  const { calls, logs, read } = await fixture(t, (response, attempt) => {
    held.push(response);
    if (attempt === 4) ready.resolve();
  });
  const active = Promise.all(Array.from({ length: 4 }, () => read()));
  try {
    await Promise.race([ready.promise, active.then(() => assert.fail('Four Driver calls were not held'))]);
    unavailable(await read());
    assert.equal(calls.length, 4);
    assert.equal(logs.filter(({ event }) => event === 'rate_limited').length, 1);
    t.diagnostic('Five concurrent detail requests; four Driver calls, one HTTP 200 UNAVAILABLE');
  } finally {
    for (const response of held) send(response, 200, driver);
    for (const body of await active) available(body);
  }
});

test('persistent failure opens the circuit, allows one probe, and closes on recovery', async t => {
  const probeStarted = Promise.withResolvers();
  let probeResponse;
  const { calls, logs, read } = await fixture(t, (response, attempt) => {
    if (attempt <= 7) return send(response, 503, { error: { code: 'UNAVAILABLE' } });
    if (attempt === 8) {
      probeResponse = response;
      return probeStarted.resolve();
    }
    return send(response, 200, driver);
  });
  for (let failure = 1; failure <= 3; failure++) {
    unavailable(await read());
    assert.equal(calls.length, failure * 2);
  }
  unavailable(await read());
  assert.equal(calls.length, 6);
  await sleep(2100);
  unavailable(await read());
  assert.equal(calls.length, 7, 'A failed probe reopens the circuit without retrying');
  unavailable(await read());
  assert.equal(calls.length, 7, 'The reopened circuit skips subsequent calls');
  await sleep(2100);

  const probe = read();
  try {
    await Promise.race([probeStarted.promise, probe.then(() => assert.fail('Recovery did not start a probe'))]);
    unavailable(await read());
    assert.equal(calls.length, 8);
  } finally {
    if (probeResponse) send(probeResponse, 200, driver);
    available(await probe);
  }
  available(await read());
  assert.equal(calls.length, 9);
  assert.deepEqual(logs.map(({ event }) => event).filter(event => event.startsWith('circuit_')), [
    'circuit_open', 'circuit_skipped', 'circuit_half_open', 'circuit_open', 'circuit_skipped',
    'circuit_half_open', 'circuit_skipped', 'circuit_closed',
  ]);
  t.diagnostic('Six failures open the circuit; a failed single probe reopens it; one successful probe restores AVAILABLE');
});
