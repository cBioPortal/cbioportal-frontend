// After a frontend deploy, a page still running the previous bundle asks for
// code-split chunks that no longer exist. Reloading picks up the current
// bundle. The timestamp in sessionStorage limits this to one reload per
// window, so a chunk that keeps failing shows the error screen instead of
// reloading forever.

export const CHUNK_RELOAD_STORAGE_KEY = 'cbioportal_chunk_load_reload_at';
export const CHUNK_RELOAD_WINDOW_MS = 10 * 60 * 1000;

export function isChunkLoadError(error: any): boolean {
    if (!error) {
        return false;
    }
    if (error.name === 'ChunkLoadError') {
        return true;
    }
    const message = String(error.message ?? error);
    return /Loading (CSS )?chunk \S+ failed/i.test(message);
}

export function reloadOnceForChunkLoadError(
    error: any,
    storage: Pick<Storage, 'getItem' | 'setItem'> | null = typeof window !==
    'undefined'
        ? window.sessionStorage
        : null,
    reload: () => void = () => window.location.reload(),
    now: number = Date.now()
): boolean {
    if (!isChunkLoadError(error) || !storage) {
        return false;
    }
    try {
        const last = Number(storage.getItem(CHUNK_RELOAD_STORAGE_KEY));
        if (last && now - last < CHUNK_RELOAD_WINDOW_MS) {
            return false;
        }
        storage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
    } catch (e) {
        return false;
    }
    reload();
    return true;
}
