import { setTimeout as delay } from 'node:timers/promises';

const ATTEMPT_TIMEOUT_MS = 350;
const RETRY_DELAY_MS = 100;
const MAX_IN_FLIGHT = 4;
const FAILURE_THRESHOLD = 3;
const COOLDOWN_MS = 2000;

async function fetchDriver(url, token, driverId) {
  const signal = AbortSignal.timeout(ATTEMPT_TIMEOUT_MS);
  try {
    const response = await fetch(new URL(`/internal/drivers/${encodeURIComponent(driverId)}`, url), {
      headers: { Authorization: `Bearer ${token}` },
      signal,
      redirect: 'manual',
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return {
        driver: null,
        failureReason: `http_${response.status}`,
        retryReason: response.status >= 500 ? `http_${response.status}` : null,
      };
    }

    const profile = await response.json();
    const driver = profile?.driverId === driverId && typeof profile.displayName === 'string'
      ? { driverId, displayName: profile.displayName } : null;
    return { driver, failureReason: driver ? null : 'invalid_profile', retryReason: null };
  } catch (error) {
    const failureReason = signal.aborted ? 'timeout' : error instanceof SyntaxError ? 'invalid_json' : 'network';
    return { driver: null, failureReason, retryReason: failureReason === 'invalid_json' ? null : failureReason };
  }
}

export function createDriverLookup({
  url, token, log = (event, details) => console.info('[order-query:driver]', event, details ?? ''),
}) {
  let circuit = { failures: 0 };
  let inFlight = 0;

  return async driverId => {
    const state = circuit;
    const probing = state.retryAt !== undefined;
    if (probing && (performance.now() < state.retryAt || state.probing)) {
      log('circuit_skipped');
      return null;
    }
    if (inFlight >= MAX_IN_FLIGHT) {
      log('rate_limited', { limit: MAX_IN_FLIGHT });
      return null;
    }
    if (probing) {
      state.probing = true;
      log('circuit_half_open');
    }

    inFlight++;
    try {
      let result = await fetchDriver(url, token, driverId);
      if (result.retryReason && !probing && state === circuit) {
        log('retry', { reason: result.retryReason });
        await delay(RETRY_DELAY_MS);
        if (state === circuit) result = await fetchDriver(url, token, driverId);
      }
      // Requests admitted before a circuit transition cannot change the new state.
      if (state === circuit) {
        if (result.retryReason) {
          if (probing || ++state.failures >= FAILURE_THRESHOLD) {
            circuit = { retryAt: performance.now() + COOLDOWN_MS };
            log('circuit_open', { reason: result.retryReason, cooldownMs: COOLDOWN_MS });
          }
        } else if (probing) {
          circuit = { failures: 0 };
          log('circuit_closed');
        } else {
          state.failures = 0;
        }
      }
      if (result.failureReason) log('failed', { reason: result.failureReason });
      return result.driver;
    } finally {
      inFlight--;
    }
  };
}
