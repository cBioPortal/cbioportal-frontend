export function sleep(ms: number) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// A new browser tab has to download and start the whole app before it is ready,
// which can take much longer than the default timeout on a slow connection.
export const NEW_WINDOW_READY_TIMEOUT_MS = 60000;

/**
 * Resolves once `predicate` returns true. Rejects if it is still false after
 * `timeoutMs`, or if `predicate` throws.
 */
export function sleepUntil(
    predicate: () => boolean,
    intervalMs: number = 100,
    timeoutMs: number = 2000
) {
    return new Promise<void>((resolve, reject) => {
        // Compare clock time rather than counting ticks: browsers slow down the
        // timers of background tabs, so ticks can be much further apart.
        const start = Date.now();
        const interval = setInterval(() => {
            let done: boolean;
            try {
                done = predicate();
            } catch (e) {
                clearInterval(interval);
                reject(e);
                return;
            }
            if (done) {
                clearInterval(interval);
                resolve();
            } else if (Date.now() - start > timeoutMs) {
                clearInterval(interval);
                // Reject rather than throw: an error thrown inside the interval
                // callback cannot reach the caller and leaves this promise pending.
                reject(new Error('sleepUntil timeout'));
            }
        }, intervalMs);
    });
}
