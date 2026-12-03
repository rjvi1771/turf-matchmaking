import { useCallback, useEffect, useRef, useState } from 'react';

export const HEALTH_ENDPOINT = '/api/v1/health';
export const WAKING_DELAY_MS = 4000;
export const OVERALL_TIMEOUT_MS = 70000;

export type HealthState =
  | { status: 'loading' }
  | { status: 'waking' }
  | { status: 'ok'; serverStatus: string }
  | { status: 'error'; message: string };

interface HealthPayload {
  status?: unknown;
  error?: {
    message?: unknown;
  };
}

export function App() {
  const [state, setState] = useState<HealthState>({ status: 'loading' });
  const activeControllerRef = useRef<AbortController | null>(null);

  const checkHealth = useCallback(() => {
    activeControllerRef.current?.abort();

    const controller = new AbortController();
    activeControllerRef.current = controller;

    let settled = false;
    let timedOut = false;

    setState({ status: 'loading' });

    const wakingTimer = globalThis.setTimeout(() => {
      if (!settled && activeControllerRef.current === controller) {
        setState({ status: 'waking' });
      }
    }, WAKING_DELAY_MS);

    const timeoutTimer = globalThis.setTimeout(() => {
      if (!settled && activeControllerRef.current === controller) {
        timedOut = true;
        settled = true;
        globalThis.clearTimeout(wakingTimer);
        controller.abort();
        setState({
          status: 'error',
          message:
            'Request timed out after 70 seconds. The server did not respond.',
        });
      }
    }, OVERALL_TIMEOUT_MS);

    const cleanupTimers = () => {
      globalThis.clearTimeout(wakingTimer);
      globalThis.clearTimeout(timeoutTimer);
    };

    void (async () => {
      try {
        const response = await globalThis.fetch(HEALTH_ENDPOINT, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });

        if (settled || activeControllerRef.current !== controller) {
          return;
        }

        let payload: HealthPayload | null = null;
        try {
          payload = (await response.json()) as HealthPayload;
        } catch {
          payload = null;
        }

        if (settled || activeControllerRef.current !== controller) {
          return;
        }

        settled = true;
        cleanupTimers();

        if (!response.ok) {
          const serverErr =
            typeof payload?.error?.message === 'string'
              ? payload.error.message
              : `Server responded with HTTP ${response.status}.`;
          setState({ status: 'error', message: serverErr });
          return;
        }

        if (typeof payload?.status !== 'string') {
          setState({
            status: 'error',
            message: 'Received an unexpected response from the server.',
          });
          return;
        }

        setState({ status: 'ok', serverStatus: payload.status });
      } catch (err) {
        if (settled || activeControllerRef.current !== controller) {
          return;
        }

        settled = true;
        cleanupTimers();

        if (timedOut) {
          setState({
            status: 'error',
            message:
              'Request timed out after 70 seconds. The server did not respond.',
          });
          return;
        }

        const errorMessage =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to reach the server.';
        setState({ status: 'error', message: errorMessage });
      }
    })();

    return () => {
      settled = true;
      cleanupTimers();
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const cancel = checkHealth();
    return cancel;
  }, [checkHealth]);

  const isBusy = state.status === 'loading' || state.status === 'waking';

  return (
    <div className="page-shell">
      <header className="page-header">
        <h1 className="page-title">Turf Matchmaking</h1>
        <p className="page-subtitle">Service connectivity and API readiness</p>
      </header>

      <main>
        <section className="health-card" aria-labelledby="health-heading">
          <h2 id="health-heading" className="card-heading">
            API Health Status
          </h2>

          <div
            className="status-panel"
            role="status"
            aria-live="polite"
            aria-busy={isBusy}
          >
            {state.status === 'loading' && (
              <>
                <span className="status-badge status-loading">Checking</span>
                <p className="status-message">Checking server health...</p>
              </>
            )}

            {state.status === 'waking' && (
              <>
                <span className="status-badge status-waking">Waking</span>
                <p className="status-message">
                  Waking the server. Free-tier hosting can take up to 60 seconds
                  to respond.
                </p>
              </>
            )}

            {state.status === 'ok' && (
              <>
                <span className="status-badge status-ok">Online</span>
                <p className="status-message">API server is healthy.</p>
                <p className="status-detail">
                  Server status: {state.serverStatus}
                </p>
              </>
            )}

            {state.status === 'error' && (
              <>
                <span className="status-badge status-error">Unavailable</span>
                <p className="status-message">{state.message}</p>
                <button
                  type="button"
                  className="retry-button"
                  onClick={checkHealth}
                >
                  Retry
                </button>
              </>
            )}
          </div>
        </section>
      </main>

      <footer className="page-footer">
        <p>Requests are proxied to the API through relative /api paths.</p>
      </footer>
    </div>
  );
}

export default App;
