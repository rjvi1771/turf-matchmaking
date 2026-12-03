import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';

function createDeferredResponse() {
  let resolve!: (value: Response) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('App Health Status Page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows loading state and resolves to ok using relative /api/v1/health URL', async () => {
    const deferred = createDeferredResponse();
    const fetchMock = vi.fn().mockReturnValue(deferred.promise);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(requestUrl).toBe('/api/v1/health');
    expect(requestInit.signal).toBeInstanceOf(AbortSignal);

    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText(/checking server health/i)).toBeInTheDocument();

    await act(async () => {
      deferred.resolve(jsonResponse({ status: 'ok' }, 200));
      await Promise.resolve();
    });

    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByText(/api server is healthy/i)).toBeInTheDocument();
    expect(screen.getByText(/server status:\s*ok/i)).toBeInTheDocument();
  });

  it('displays waking the server notice after 4 seconds without a response', async () => {
    const deferred = createDeferredResponse();
    const fetchMock = vi.fn().mockReturnValue(deferred.promise);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3999);
    });
    expect(screen.queryByText(/waking the server/i)).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByText(/waking the server/i)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      deferred.resolve(jsonResponse({ status: 'ok' }, 200));
      await Promise.resolve();
    });
    expect(screen.getByText(/api server is healthy/i)).toBeInTheDocument();
  });

  it('aborts the request and shows timeout error after 70 seconds', async () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        capturedSignal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(69999);
    });
    expect(capturedSignal?.aborted).toBe(false);
    expect(screen.getByText(/waking the server/i)).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(capturedSignal?.aborted).toBe(true);
    expect(screen.getByText(/timed out after 70 seconds/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('shows error state and recovers when the retry button is activated', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: 'Service temporarily down' } }, 503)
      )
      .mockResolvedValueOnce(jsonResponse({ status: 'ok' }, 200));
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(
      await screen.findByText('Service temporarily down')
    ).toBeInTheDocument();

    const retryButton = screen.getByRole('button', { name: /retry/i });
    retryButton.focus();
    expect(retryButton).toHaveFocus();

    await user.keyboard('{Enter}');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      await screen.findByText(/api server is healthy/i)
    ).toBeInTheDocument();
  });

  it('renders server text strictly as plain text without HTML or script execution', async () => {
    vi.useRealTimers();

    const xssPayload = '<img src=x onerror=alert(1)>';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ status: xssPayload }, 200))
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: '<script>alert(2)</script>' } }, 500)
      );
    vi.stubGlobal('fetch', fetchMock);

    const { container, unmount } = render(<App />);

    expect(
      await screen.findByText(`Server status: ${xssPayload}`)
    ).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    unmount();

    const secondRender = render(<App />);
    expect(
      await screen.findByText('<script>alert(2)</script>')
    ).toBeInTheDocument();
    expect(secondRender.container.querySelector('script')).toBeNull();
  });
});
