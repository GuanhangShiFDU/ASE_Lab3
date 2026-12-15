import { createServer } from 'node:http';
import { context, metrics, trace } from '@opentelemetry/api';
import { checkDatabase, createDatabase } from '../shared/database.mjs';
import { createEventLogger } from '../shared/event-logger.mjs';
import { createInboxHandler, initializeInbox } from './inbox.mjs';
import { createReadModel, initializeReadModel, startProjector } from './read-model.mjs';
import { createDriverLookup, createReadHandler } from './http.mjs';

const service = 'order-query';
const detailRoute = '/orders/{id}';
const detailAttributes = { 'http.route': detailRoute, 'http.request.method': 'GET' };
const log = createEventLogger(service);
const port = Number(process.env.PORT ?? 3000);
const token = process.env.LAB3_INTERNAL_TOKEN;
const signingKey = process.env.LAB3_AUTH_SIGNING_KEY;
if (!token || !signingKey || token === signingKey) throw Error('Order Query needs distinct service and user credentials');

const database = createDatabase();
await initializeInbox(database);
await initializeReadModel(database);

const meter = metrics.getMeter(service);
const detailDuration = meter.createHistogram('lab5_order_query_detail_duration', {
  description: 'Server-side duration of Order Query detail responses',
  unit: 's',
  advice: { explicitBucketBoundaries: [0.001, 0.0025, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5] },
});
const detailResults = meter.createCounter('lab5_order_query_detail_results', {
  description: 'Business results of Order Query detail requests',
});
for (const result of ['complete', 'not_assigned', 'degraded', 'error']) {
  detailResults.add(0, { ...detailAttributes, result });
}

const receiveEvent = createInboxHandler(database, token);
const read = createReadHandler({
  model: createReadModel(database), signingKey,
  lookupDriver: createDriverLookup({
    url: process.env.DRIVER_URL ?? 'http://driver:3000', token,
    log(event, details) {
      const level = ['circuit_closed', 'circuit_half_open'].includes(event) ? 'INFO' : 'WARN';
      log(level, `driver_lookup_${event}`, { dependency: 'driver', ...details });
    },
  }),
  startDetailObservation(response) {
    const start = performance.now();
    response.once('finish', () => {
      detailDuration.record((performance.now() - start) / 1000, {
        ...detailAttributes, 'http.response.status_code': response.statusCode,
      });
    });
    const requestContext = context.active();
    const span = trace.getSpan(requestContext);
    span?.setAttribute('http.route', detailRoute);
    span?.updateName(`GET ${detailRoute}`);
    return result => {
      detailResults.add(1, { ...detailAttributes, result });
      span?.setAttribute('app.order_query.result', result);
      const level = result === 'error' ? 'ERROR' : result === 'degraded' ? 'WARN' : 'INFO';
      log(level, 'order_query_detail', {
        ...detailAttributes,
        'http.response.status_code': result === 'error' ? 503 : 200, result,
      }, requestContext);
    };
  },
});

createServer(async (request, response) => {
  if (request.method === 'POST' && request.url === '/internal/order-events') {
    return receiveEvent(request, response);
  }
  if (request.method === 'GET' && request.url === '/health') {
    const ready = await checkDatabase(database);
    response.writeHead(ready ? 200 : 503, {
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    });
    return response.end(JSON.stringify({ status: ready ? 'ok' : 'unavailable', service }));
  }
  return read(request, response);
}).listen(port, '0.0.0.0', () => {
  console.log(`[${service}] listening on port ${port}`);
  startProjector(database);
});
