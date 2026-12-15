import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const [project, output, ...extra] = process.argv.slice(2);
assert.ok(!extra.length && /^(ase-lab5-71350633|ase-lab5-incident(?:-[a-z0-9][a-z0-9_-]*)?)$/.test(project ?? ''),
  'Usage: node scripts/lab5-incident.mjs <ase-lab5-incident-unique-name> [evidence.json]. Use a fresh dedicated project.');
assert.ok(!output || !existsSync(output), 'Choose a new evidence file.');
const user = process.env.GRAFANA_ADMIN_USER ?? 'admin';
const password = process.env.GRAFANA_ADMIN_PASSWORD ?? 'lab5-dev-grafana';
const basic = Buffer.from(`${user}:${password}`).toString('base64');
const cwd = fileURLToPath(new URL('../', import.meta.url));
const composeArgs = ['compose', '-p', project, '-f', 'compose.yaml', '-f', 'compose.lab4.yaml', '-f', 'compose.lab5.yaml'];
const title = 'Lab5 Order Query business failure';
const uid = 'lab5-order-query-business-failure';
const group = 'lab5-order-query-slo';
const folder = 'Lab5';
const counter = 'lab5_order_query_detail_results_total';
const detailRoute = 'job="order-query",http_route="/orders/{id}"';
const passengerId = 'passenger-1';
const driverId = 'driver-1';
const trip = {
  pickup: { label: '人民广场', longitude: 121.475, latitude: 31.23 },
  dropoff: { label: '虹桥站', longitude: 121.327, latitude: 31.197 },
};
const report = { project, alert: { uid, title, group, folder }, phases: [], traces: {} };
let interrupted;
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { interrupted = signal; });

function compose(args, stdio = 'pipe') {
  return execFileSync('docker', [...composeArgs, ...args], { cwd, stdio, encoding: 'utf8', timeout: 90_000 });
}

function containerId(service) {
  const id = compose(['ps', '-q', service]).trim();
  assert.match(id, /^[a-f0-9]{12,64}$/, `Expected one running ${service} in ${project}`);
  const options = '{"project":{{json (index .Config.Labels "com.docker.compose.project")}},"service":{{json (index .Config.Labels "com.docker.compose.service")}},"running":{{json .State.Running}}}';
  const identity = JSON.parse(execFileSync('docker', ['inspect', '--format', options, id],
    { cwd, encoding: 'utf8', timeout: 15_000 }));
  assert.deepEqual(identity, { project, service, running: true });
  return id;
}

function origin(service, internalPort, expectedPort) {
  containerId(service);
  const match = /^(?:127\.0\.0\.1|0\.0\.0\.0):(\d+)$/m.exec(compose(['port', service, String(internalPort)]));
  assert.ok(match, `No published IPv4 port for ${project}/${service}`);
  if (expectedPort) assert.equal(match[1], expectedPort, `${service} published port`);
  return `http://127.0.0.1:${match[1]}`;
}

const gateway = origin('frontend', 80, process.env.FRONTEND_PORT);
const grafana = origin('grafana', 3000, process.env.GRAFANA_PORT);
const driverContainer = containerId('driver');

async function eventually(label, verify, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'not ready';
  while (Date.now() < deadline) {
    assert.ok(!interrupted, `Interrupted by ${interrupted}`);
    try {
      const result = await verify();
      if (result) return result;
    } catch (error) {
      lastError = error.message;
    }
    await delay(300);
  }
  assert.fail(`${label}: ${lastError}`);
}

async function request(path, { method = 'GET', body, token, traceparent, expected = [200] } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (traceparent) headers.traceparent = traceparent;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method === 'POST') headers['Idempotency-Key'] = randomUUID();
  const response = await fetch(gateway + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5500),
  });
  assert.ok(expected.includes(response.status), `${method} ${path}: unexpected HTTP ${response.status}`);
  return { status: response.status, data: await response.json() };
}

async function login(accountId) {
  const { data } = await request('/api/auth/login', { method: 'POST', body: { accountId } });
  assert.equal(data.account.id, accountId);
  assert.equal(typeof data.token, 'string');
  return data.token;
}

async function grafanaJson(path) {
  const response = await fetch(grafana + path, {
    headers: { Authorization: `Basic ${basic}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(3500),
  });
  assert.equal(response.status, 200, `${path}: unexpected Grafana HTTP ${response.status}`);
  return response.json();
}

async function prom(query) {
  const search = new URLSearchParams({ query });
  const response = await grafanaJson(`/api/datasources/proxy/uid/prometheus/api/v1/query?${search}`);
  assert.equal(response.status, 'success', `Prometheus query failed: ${query}`);
  assert.equal(response.data.resultType, 'vector', `Expected a Prometheus vector for ${query}`);
  const [sample, ...more] = response.data.result;
  assert.ok(!more.length, `More than one sample for ${query}`);
  const number = Number(sample?.value[1] ?? 0);
  assert.ok(Number.isFinite(number), `${query} returned a non-finite number`);
  return number;
}

async function loadAlert() {
  const enrolled = await eventually('Provisioned Grafana alert rule', async () => {
    const data = await grafanaJson(`/api/v1/provisioning/alert-rules/${uid}`);
    assert.equal(data.uid, uid);
    assert.equal(data.title, title);
    assert.equal(data.ruleGroup, group);
    assert.equal(data.for, '20s');
    assert.equal(data.noDataState, 'NoData');
    assert.equal(data.execErrState, 'Error');
    assert.equal(Boolean(data.isPaused), false);
    return data;
  });
  const meta = await grafanaJson(`/api/folders/${enrolled.folderUID}`);
  assert.equal(meta.title, folder);
  console.error(`PASS ${new Date().toISOString()} Grafana provisioned alert ${uid}, folder=${folder}, group=${group}, for=${enrolled.for}`);
}

async function alertState() {
  const response = await grafanaJson('/api/prometheus/grafana/api/v1/rules');
  assert.equal(response.status, 'success');
  const entries = response.data.groups.find(candidate => candidate.name === group);
  assert.ok(entries, `Missing live Grafana rule group ${group}`);
  const rule = entries.rules.find(candidate => candidate.name === title || candidate.uid === uid);
  assert.ok(rule, `Missing live Grafana alert ${title}`);
  assert.ok(!/error|failing/i.test(rule.health ?? ''), `Grafana evaluator error: ${rule.lastError || rule.health}`);
  assert.ok(!rule.lastError, `Grafana evaluator error: ${rule.lastError}`);
  return { state: rule.state === 'normal' ? 'inactive' : rule.state, evaluationTime: rule.lastEvaluation ?? entries.lastEvaluation };
}

async function evidence() {
  const [complete, degraded, error, classified, failed, http5xx, rps, p95Seconds] = await Promise.all([
    prom(`sum(${counter}{${detailRoute},result="complete"}) or vector(0)`),
    prom(`sum(${counter}{${detailRoute},result="degraded"}) or vector(0)`),
    prom(`sum(${counter}{${detailRoute},result="error"}) or vector(0)`),
    prom(`sum(increase(${counter}{${detailRoute}}[1m])) or vector(0)`),
    prom(`sum(increase(${counter}{${detailRoute},result=~"degraded|error"}[1m])) or vector(0)`),
    prom(`sum(increase(lab5_order_query_detail_duration_seconds_count{${detailRoute},http_response_status_code=~"5.."}[1m])) or vector(0)`),
    prom(`sum(rate(lab5_order_query_detail_duration_seconds_count{${detailRoute}}[1m])) or vector(0)`),
    prom(`histogram_quantile(0.95, sum by (le) (rate(lab5_order_query_detail_duration_seconds_bucket{${detailRoute}}[1m]))) >= 0`),
  ]);
  return { complete, degraded, error, classified, failed, failureRatio: classified ? failed / classified : 0,
    http5xx, rps, p95Seconds };
}

function logState(phase, status, metrics, requests, profileStatus) {
  const observedAt = new Date().toISOString();
  const record = { phase, observedAt, ...status, requests, statusCode: 200, profileStatus, ...metrics };
  report.phases.push(record);
  console.error(`PASS ${observedAt} ${phase} ${JSON.stringify(record)}`);
}

async function detail(path, token, profileStatus, traceparent) {
  const { status, data } = await request(path, { token, traceparent });
  assert.equal(status, 200);
  assert.equal(data.status, 'ASSIGNED');
  assert.equal(data.driverProfileStatus, profileStatus);
  if (profileStatus === 'UNAVAILABLE') assert.equal(data.driver, null);
  else assert.equal(data.driver?.driverId, driverId);
}

async function traceSample(path, token, profileStatus) {
  const traceId = randomBytes(16).toString('hex');
  const callerSpanId = randomBytes(8).toString('hex');
  const requestTime = new Date().toISOString();
  await detail(path, token, profileStatus, `00-${traceId}-${callerSpanId}-01`);
  return { traceId, callerSpanId, requestTime, profileStatus, statusCode: 200 };
}

function attributes(values = []) {
  return Object.fromEntries(values.map(({ key, value }) => [key, value.stringValue ?? value.intValue]));
}

function hexId(id, byteCount) {
  if (id?.length === byteCount * 2 && /^[a-fA-F0-9]+$/.test(id)) return id.toLowerCase();
  const bytes = Buffer.from(id ?? '', 'base64');
  assert.equal(bytes.length, byteCount, 'Unexpected Tempo ID length');
  return bytes.toString('hex');
}

async function traceSpans(traceId) {
  const result = await grafanaJson(`/api/datasources/proxy/uid/tempo/api/traces/${traceId}`);
  const trace = result.trace ?? result;
  return (trace.batches ?? trace.resourceSpans ?? []).flatMap(batch => {
    const service = attributes(batch.resource?.attributes)['service.name'];
    return (batch.scopeSpans ?? []).flatMap(scope => (scope.spans ?? []).map(span => {
      const fields = attributes(span.attributes);
      const kind = String(span.kind).replace('SPAN_KIND_', '');
      return {
        traceId: hexId(span.traceId, 16), spanId: hexId(span.spanId, 8),
        parentSpanId: span.parentSpanId ? hexId(span.parentSpanId, 8) : null, service,
        kind: ({ '2': 'SERVER', '3': 'CLIENT' })[kind] ?? kind,
        name: span.name, durationMs: Number(BigInt(span.endTimeUnixNano) - BigInt(span.startTimeUnixNano)) / 1e6,
        result: fields['app.order_query.result'], statusCode: Number(fields['http.response.status_code']) || undefined,
        errorType: fields['error.type'], error: [2, '2', 'STATUS_CODE_ERROR'].includes(span.status?.code),
      };
    }));
  });
}

async function correlatedLog(span, sample, event, severity) {
  const { traceId, spanId, service } = span;
  const filter = (key, value) => ` | ${key}=${JSON.stringify(value)}`;
  const logql = `{service_name=${JSON.stringify(service)}}` + filter('trace_id', traceId)
    + filter('span_id', spanId) + filter('event', event) + filter('severity_text', severity);
  const time = BigInt(Date.parse(sample.requestTime)) * 1_000_000n;
  const params = new URLSearchParams({ query: logql, start: String(time - 2_000_000_000n), end: String(time + 15_000_000_000n) });
  const response = await grafanaJson(`/api/datasources/proxy/uid/loki/loki/api/v1/query_range?${params}`);
  assert.equal(response.status, 'success');
  const row = response.data.result.flatMap(stream => stream.values)[0];
  assert.ok(row, `Missing correlated Loki ${event} record`);
  const line = JSON.parse(row[1]);
  assert.equal(line.trace_id, traceId);
  assert.equal(line.span_id, spanId);
  assert.equal(line.event, event);
  assert.equal(line.level, severity);
  assert.equal(line.service, service);
  assert.ok(Number.isFinite(Date.parse(line.time)));
  return { time: line.time, event, service, level: severity, traceId, spanId, result: line.result, reason: line.reason, logql };
}

async function correlate(sample) {
  const normal = sample.profileStatus === 'AVAILABLE';
  const severity = normal ? 'INFO' : 'WARN';
  const result = normal ? 'complete' : 'degraded';
  return eventually(`Tempo and Loki correlation for ${sample.traceId}`, async () => {
    const allSpans = await traceSpans(sample.traceId);
    const query = allSpans.find(span => span.service === 'order-query' && span.kind === 'SERVER');
    assert.equal(query?.parentSpanId, sample.callerSpanId);
    assert.equal(query.statusCode, 200);
    assert.equal(query.result, result);
    const clients = allSpans.filter(span => span.parentSpanId === query.spanId && span.kind === 'CLIENT');
    const driver = allSpans.find(span => span.service === 'driver' && span.kind === 'SERVER');
    const logs = [await correlatedLog(query, sample, 'order_query_detail', severity)];
    assert.equal(logs[0].result, result);
    if (normal) {
      assert.ok(driver && clients.some(span => span.spanId === driver.parentSpanId && span.statusCode === 200));
      assert.equal(driver.statusCode, 200);
      logs.push(await correlatedLog(driver, sample, 'driver_profile_lookup', 'INFO'));
    } else {
      assert.equal(driver, undefined);
      assert.equal(clients.length, 2, 'Expected initial lookup and one retry');
      assert.ok(clients.every(span => span.error));
      logs.push(await correlatedLog(query, sample, 'driver_lookup_retry', 'WARN'));
      logs.push(await correlatedLog(query, sample, 'driver_lookup_failed', 'WARN'));
    }
    const spans = [query, ...clients, ...(driver ? [driver] : [])];
    assert.ok(spans.every(span => span.traceId === sample.traceId && span.durationMs > 0));
    return { ...sample, spans, logs };
  });
}

async function waitDuringTraffic(path, token, expectedProfile, visitMetricState, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  let requests = 0;
  let knownState;
  while (Date.now() < deadline) {
    assert.ok(!interrupted, `Interrupted by ${interrupted}`);
    await detail(path, token, expectedProfile);
    requests++;
    if (requests % 3 === 0) {
      const [rule, metrics] = await Promise.all([alertState(), evidence()]);
      knownState = { ...rule, ...metrics };
      if (visitMetricState(rule, metrics, requests)) return;
    }
    await delay(300);
  }
  assert.fail(`${expectedProfile} did not reach the expected alert state after ${requests} requests: ${JSON.stringify(knownState)}`);
}

async function verifyAlert(path, token) {
  const healthy = await traceSample(path, token, 'AVAILABLE');
  await waitDuringTraffic(path, token, 'AVAILABLE', (rule, metrics, requests) => {
    if (rule.state !== 'inactive' || metrics.classified < 5 || metrics.failureRatio !== 0 || metrics.rps <= 0) return false;
    assert.equal(metrics.http5xx, 0);
    logState('healthy', rule, metrics, requests + 1, 'AVAILABLE');
    return true;
  });

  let pending;
  let outage;
  assert.equal(origin('frontend', 80, process.env.FRONTEND_PORT), gateway);
  assert.equal(containerId('driver'), driverContainer);
  try {
    report.driverStoppedAt = new Date().toISOString();
    console.error(`${report.driverStoppedAt} stopping isolated Driver`);
    compose(['stop', 'driver'], ['ignore', 2, 2]);
    outage = await traceSample(path, token, 'UNAVAILABLE');
    await waitDuringTraffic(path, token, 'UNAVAILABLE', (rule, metrics, requests) => {
      if (rule.state === 'pending' && !pending) {
        assert.equal(metrics.http5xx, 0);
        logState('outage_pending', rule, metrics, requests + 1, 'UNAVAILABLE');
        pending = rule.evaluationTime ?? new Date().toISOString();
      }
      if (rule.state !== 'firing') return false;
      assert.ok(pending, 'The alert fired before verifier observed pending');
      assert.ok(metrics.classified >= 5 && metrics.failureRatio > 0.2 && metrics.rps > 0);
      assert.equal(metrics.http5xx, 0);
      logState('outage_firing', rule, metrics, requests + 1, 'UNAVAILABLE');
      return true;
    });
  } finally {
    report.driverRestartAt = new Date().toISOString();
    console.error(`${report.driverRestartAt} restarting isolated Driver`);
    compose(['start', '--wait', 'driver'], ['ignore', 2, 2]);
  }

  await eventually('Driver rejoined; Order Query again returns AVAILABLE', async () => {
    const { data } = await request(path, { token });
    return data.driverProfileStatus === 'AVAILABLE';
  });
  report.driverProfileRecoveredAt = new Date().toISOString();
  await waitDuringTraffic(path, token, 'AVAILABLE', (rule, metrics, requests) => {
    if (rule.state !== 'inactive' || metrics.classified < 5 || metrics.failureRatio !== 0 || metrics.rps <= 0) return false;
    assert.equal(metrics.http5xx, 0);
    logState('recovery', rule, metrics, requests, 'AVAILABLE');
    return true;
  });
  [report.traces.healthy, report.traces.outage] = await Promise.all([correlate(healthy), correlate(outage)]);
  for (const [phase, trace] of Object.entries(report.traces)) {
    console.error(`PASS ${phase} Tempo and Loki correlate trace ${trace.traceId}`);
  }
}

await loadAlert();
await eventually('Prometheus scrapes Collector through Grafana', async () => {
  assert.equal(await prom('up{job="lab5-collector"}'), 1);
  return true;
});
await eventually('Grafana initialized the rule state', () => alertState());
assert.equal(await prom(`sum(${counter}{${detailRoute}}) or vector(0)`), 0,
  'Detail traffic already exists. Start the exercise with a new Compose project.');
const [passengerToken, driverToken] = await Promise.all([login(passengerId), login(driverId)]);
const { data: driverStatus } = await request('/api/drivers/me/status', { token: driverToken });
const { data: existing } = await request('/order-query/orders/current', { token: passengerToken });
assert.equal(existing.order, null, 'Use an isolated deployment without an active test order');
assert.equal(driverStatus.currentOrderId, null, 'Driver fixture already has an active test order');
let orderId;
try {
  if (!driverStatus.online) await request('/api/drivers/me/status', { method: 'PUT', token: driverToken, body: { online: true } });
  const { data: created } = await request('/order/orders', {
    method: 'POST', body: trip, token: passengerToken, expected: [201],
  });
  orderId = created.orderId;
  assert.equal(typeof orderId, 'string');
  const offer = await eventually('Dispatch offers this order to the test driver', async () => {
    const { data } = await request('/api/drivers/me/offers', { token: driverToken });
    return data.offers.find(candidate => candidate.orderId === orderId);
  });
  await request(`/api/offers/${offer.offerId}/accept`, {
    method: 'POST', token: driverToken, expected: [200, 202],
  });
  await eventually('Assigned order projection', async () => {
    const { data: { order } } = await request('/order-query/orders/current', { token: passengerToken });
    return order?.orderId === orderId && order.status === 'ASSIGNED' && order.driverProfileStatus === 'AVAILABLE';
  });
  report.orderId = orderId;
  console.error(`Test order ${orderId}`);
  await verifyAlert(`/order-query/orders/${orderId}`, passengerToken);
} finally {
  if (orderId) {
    try {
      await request(`/order/orders/${orderId}/cancel`, {
        method: 'POST', token: passengerToken, expected: [200, 409],
      });
    } catch (error) {
      console.warn(`Test order cleanup: ${error.message}`);
    }
  }
  if (!driverStatus.online) {
    try {
      await request('/api/drivers/me/status', {
        method: 'PUT', token: driverToken, body: { online: false },
      });
    } catch (error) {
      console.warn(`Test driver cleanup: ${error.message}`);
    }
  }
}
const json = `${JSON.stringify(report, null, 2)}\n`;
if (output) {
  writeFileSync(output, json, { flag: 'wx' });
  console.error(`Evidence saved to ${output}`);
} else {
  process.stdout.write(json);
}
