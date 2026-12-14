import assert from 'node:assert/strict';
import { randomBytes, randomInt } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const service = 'lab5-scaffold-probe';
const metricName = 'lab5_scaffold_probe';
const metricValue = randomInt(1, 2 ** 31);
const traceId = randomBytes(16).toString('hex');
const spanId = randomBytes(8).toString('hex');
const spanName = 'lab5-scaffold-probe-span';
const logLine = 'Lab5 scaffold verification ' + traceId;
const scope = { name: 'lab5-scaffold-verifier' };
const resource = { attributes: [
  { key: 'service.name', value: { stringValue: service } },
  { key: 'service.instance.id', value: { stringValue: 'scaffold-smoke' } },
] };
const grafanaUser = process.env.GRAFANA_ADMIN_USER ?? 'admin';
const grafanaPassword = process.env.GRAFANA_ADMIN_PASSWORD ?? 'lab5-dev-grafana';
const grafanaAuth = Buffer.from(`${grafanaUser}:${grafanaPassword}`).toString('base64');

async function getJson(url, init = {}, timeout = 3000) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeout) });
  const body = await response.text();
  assert.ok(response.ok, `${url}: HTTP ${response.status} ${body.slice(0, 200)}`);
  return body ? JSON.parse(body) : {};
}

async function send(signal, payload, rejectedField) {
  const response = await getJson(`http://collector:4318/v1/${signal}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  assert.equal(Number(response.partialSuccess?.[rejectedField] ?? 0), 0,
    `Collector rejected ${signal}: ${response.partialSuccess?.errorMessage}`);
  console.log(`PASS Collector accepted OTLP ${signal}`);
}

async function eventually(label, verify) {
  const deadline = Date.now() + 45000;
  let lastError;
  do {
    try {
      return await verify();
    } catch (error) {
      lastError = error;
      await delay(500);
    }
  } while (Date.now() < deadline);
  throw new Error(`${label}: ${lastError.message}`, { cause: lastError });
}

const readiness = [
  'http://collector:13133/',
  'http://loki:3100/ready',
  'http://tempo:3200/ready',
  'http://prometheus:9090/-/ready',
  'http://grafana:3000/api/health',
];
await Promise.all(readiness.map(url => eventually(url, async () => {
  const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
  await response.body?.cancel();
  assert.ok(response.ok, `HTTP ${response.status}`);
})));
console.log('PASS Collector, Loki, Tempo, Prometheus, and Grafana readiness');

const nowNs = BigInt(Date.now()) * 1_000_000n;
await Promise.all([
  send('traces', {
    resourceSpans: [{
      resource,
      scopeSpans: [{
        scope,
        spans: [{
          traceId,
          spanId,
          name: spanName,
          kind: 2,
          startTimeUnixNano: String(nowNs - 25_000_000n),
          endTimeUnixNano: String(nowNs),
        }],
      }],
    }],
  }, 'rejectedSpans'),
  send('logs', {
    resourceLogs: [{
      resource,
      scopeLogs: [{
        scope,
        logRecords: [{
          traceId,
          spanId,
          timeUnixNano: String(nowNs),
          observedTimeUnixNano: String(nowNs),
          severityNumber: 9,
          severityText: 'INFO',
          body: { stringValue: logLine },
        }],
      }],
    }],
  }, 'rejectedLogRecords'),
  send('metrics', {
    resourceMetrics: [{
      resource,
      scopeMetrics: [{
        scope,
        metrics: [{
          name: metricName,
          description: 'Synthetic Lab5 telemetry pipeline check',
          gauge: { dataPoints: [{ timeUnixNano: String(nowNs), asDouble: metricValue }] },
        }],
      }],
    }],
  }, 'rejectedDataPoints'),
]);

function idMatches(actual, expected) {
  return typeof actual === 'string' &&
    (actual.toLowerCase() === expected || Buffer.from(actual, 'base64').toString('hex') === expected);
}

const lokiQuery = new URLSearchParams({
  query: `{service_name="${service}"} | trace_id="${traceId}" | span_id="${spanId}"`,
  start: String(nowNs - 60_000_000_000n),
  end: String(nowNs + 30_000_000_000n),
  limit: '10',
});
const prometheusQuery = new URLSearchParams({ query: metricName });
const grafanaJson = path => getJson(`http://grafana:3000/api${path}`, {
  headers: { Authorization: `Basic ${grafanaAuth}`, Accept: 'application/json' },
});

await Promise.all([
  eventually('Grafana Tempo trace query', async () => {
    const response = await grafanaJson(`/datasources/proxy/uid/tempo/api/traces/${traceId}`);
    const trace = response.trace ?? response;
    const resources = trace.batches ?? trace.resourceSpans ?? [];
    assert.ok(resources.some(batch =>
      batch.resource?.attributes?.some(attr => attr.key === 'service.name' && attr.value?.stringValue === service) &&
      batch.scopeSpans?.some(group => group.spans?.some(span =>
        span.name === spanName && idMatches(span.traceId, traceId) && idMatches(span.spanId, spanId)))),
    'Tempo has not returned the expected resource and span');
    console.log(`PASS Grafana → Tempo traceId=${traceId} spanId=${spanId} service=${service}`);
  }),
  eventually('Grafana Loki structured metadata query', async () => {
    const response = await grafanaJson(`/datasources/proxy/uid/loki/loki/api/v1/query_range?${lokiQuery}`);
    assert.equal(response.status, 'success');
    assert.ok(response.data?.result?.some(stream => stream.values?.some(([, line]) => line === logLine)),
      'Loki has not returned the expected log filtered by trace_id and span_id');
    console.log(`PASS Grafana → Loki service_name=${service} trace_id=${traceId} span_id=${spanId}`);
  }),
  eventually('Grafana Prometheus instant query', async () => {
    const response = await grafanaJson(`/datasources/proxy/uid/prometheus/api/v1/query?${prometheusQuery}`);
    assert.equal(response.status, 'success');
    assert.ok(response.data?.result?.some(sample => Number(sample.value?.[1]) === metricValue),
      'Prometheus has not scraped the submitted gauge value');
    console.log(`PASS Grafana → Prometheus ${metricName}=${metricValue}`);
  }),
  eventually('Grafana provisioning', async () => {
    const sources = await grafanaJson('/datasources');
    assert.ok(Array.isArray(sources), 'Grafana did not return data sources');
    for (const type of ['loki', 'prometheus', 'tempo']) {
      assert.ok(sources.some(source => source.uid === type && source.type === type),
        `Grafana has not provisioned the ${type} data source`);
    }
    console.log('PASS Grafana provisioned data sources loki, prometheus, and tempo');
  }),
]);
