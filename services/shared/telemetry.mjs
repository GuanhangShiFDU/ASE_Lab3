import { register } from 'node:module';
import { hostname } from 'node:os';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { RuntimeNodeInstrumentation } from '@opentelemetry/instrumentation-runtime-node';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { NodeSDK } from '@opentelemetry/sdk-node';

// Install the instrumentation hook before the service imports its ESM modules.
register('@opentelemetry/instrumentation/hook.mjs', import.meta.url);

const sdk = new NodeSDK({
  resource: resourceFromAttributes({ 'service.instance.id': hostname() }),
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: request => request.url === '/health',
      disableOutgoingRequestInstrumentation: true,
    }),
    new UndiciInstrumentation(),
    new RuntimeNodeInstrumentation(),
  ],
});
sdk.start();

process.once('SIGTERM', async () => {
  try {
    await sdk.shutdown();
    process.exit(0);
  } catch (error) {
    console.error('[telemetry] shutdown failed', error.message);
    process.exit(1);
  }
});
