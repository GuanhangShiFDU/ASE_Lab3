import { hostname } from 'node:os';
import { context, logs, SeverityNumber, trace } from '@opentelemetry/api';

const severity = { INFO: SeverityNumber.INFO, WARN: SeverityNumber.WARN, ERROR: SeverityNumber.ERROR };

export function createEventLogger(service) {
  const instance = hostname();
  return (level, event, attributes, activeContext = context.active()) => {
    const timestamp = new Date();
    const span = trace.getSpanContext(activeContext);
    const body = JSON.stringify({
      time: timestamp.toISOString(), level, service, instance, event,
      ...(span && trace.isSpanContextValid(span) ? { trace_id: span.traceId, span_id: span.spanId } : {}),
      ...attributes,
    });
    console.log(body);
    logs.getLogger(service).emit({
      timestamp, severityText: level, severityNumber: severity[level], body,
      attributes: { event, ...attributes }, context: activeContext,
    });
  };
}
