/**
 * Shared stream idle-timeout guard. All four provider stream() paths route
 * their reads through this so a stalled connection (open but silent) can
 * never hang an SSE request forever. generate() has always raced a timeout;
 * streaming now has the equivalent, calibrated for long generations.
 *
 * The error message deliberately contains "timed out" — ProviderPool treats
 * timeouts as retryable/failoverable pre-token, and committed streams
 * (first token already emitted) surface the error without silent retry.
 */

export const STREAM_IDLE_TIMEOUT_MS = 60_000;

export function streamIdleTimeoutError(providerId: string, idleMs: number): Error {
  return new Error(`Provider [${providerId}] stream timed out: idle for ${idleMs}ms`);
}

export interface StreamReadGuard<T> {
  /** Race one underlying read against a reset idle timer. */
  read(): Promise<T>;
  cancel(): void;
}

/** Per-read idle guard for fetch-based (ReadableStream reader) adapters. */
export function withIdleTimeout<T>(readFn: () => Promise<T>, providerId: string, idleMs = STREAM_IDLE_TIMEOUT_MS): StreamReadGuard<T> {
  let timer: NodeJS.Timeout | null = null;
  let rejectIdle: ((err: Error) => void) | null = null;

  const idlePromise = new Promise<never>((_, reject) => {
    rejectIdle = reject;
  });

  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      rejectIdle?.(streamIdleTimeoutError(providerId, idleMs));
    }, idleMs);
    // NOTE: deliberately NOT unref'd. node:test relies on pending handles to
    // keep a test's event loop alive; an unref'd watchdog would let the
    // runner tear down before the idle timeout can fire. The timer is always
    // cleared when the read settles, so it never outlives its stream.
  };

  return {
    async read(): Promise<T> {
      arm();
      try {
        return await Promise.race([readFn(), idlePromise]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
    cancel(): void {
      if (timer) clearTimeout(timer);
      rejectIdle = null;
    },
  };
}
