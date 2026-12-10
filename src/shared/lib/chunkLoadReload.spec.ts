import { assert } from 'chai';
import {
    CHUNK_RELOAD_STORAGE_KEY,
    CHUNK_RELOAD_WINDOW_MS,
    isChunkLoadError,
    reloadOnceForChunkLoadError,
} from './chunkLoadReload';

function memoryStorage() {
    const data: { [key: string]: string } = {};
    return {
        getItem: (key: string) => (key in data ? data[key] : null),
        setItem: (key: string, value: string) => {
            data[key] = value;
        },
    };
}

function chunkError() {
    const error = new Error(
        'Loading chunk 786 failed.\n(error: https://frontend.cbioportal.org/reactapp/786.e5a8bcb92b045c56.chunk.js)'
    );
    error.name = 'ChunkLoadError';
    return error;
}

describe('chunkLoadReload', () => {
    describe('isChunkLoadError', () => {
        it('recognizes webpack chunk load errors', () => {
            assert.isTrue(isChunkLoadError(chunkError()));
            assert.isTrue(
                isChunkLoadError(new Error('Loading chunk 546 failed.'))
            );
            assert.isTrue(
                isChunkLoadError(
                    new Error('Loading CSS chunk wsi-openseadragon failed.')
                )
            );
        });

        it('ignores other errors', () => {
            assert.isFalse(isChunkLoadError(undefined));
            assert.isFalse(isChunkLoadError(new Error('Network Error')));
            assert.isFalse(
                isChunkLoadError(new TypeError('x is not a function'))
            );
        });
    });

    describe('reloadOnceForChunkLoadError', () => {
        it('reloads on the first chunk load error', () => {
            const storage = memoryStorage();
            let reloads = 0;
            const reloaded = reloadOnceForChunkLoadError(
                chunkError(),
                storage,
                () => reloads++,
                1000
            );
            assert.isTrue(reloaded);
            assert.equal(reloads, 1);
            assert.equal(storage.getItem(CHUNK_RELOAD_STORAGE_KEY), '1000');
        });

        it('does not reload again within the window', () => {
            const storage = memoryStorage();
            let reloads = 0;
            const reload = () => reloads++;
            reloadOnceForChunkLoadError(chunkError(), storage, reload, 1000);
            const again = reloadOnceForChunkLoadError(
                chunkError(),
                storage,
                reload,
                1000 + CHUNK_RELOAD_WINDOW_MS - 1
            );
            assert.isFalse(again);
            assert.equal(reloads, 1);
        });

        it('reloads again after the window', () => {
            const storage = memoryStorage();
            let reloads = 0;
            const reload = () => reloads++;
            reloadOnceForChunkLoadError(chunkError(), storage, reload, 1000);
            reloadOnceForChunkLoadError(
                chunkError(),
                storage,
                reload,
                1000 + CHUNK_RELOAD_WINDOW_MS
            );
            assert.equal(reloads, 2);
        });

        it('does nothing for other errors or without storage', () => {
            let reloads = 0;
            const reload = () => reloads++;
            assert.isFalse(
                reloadOnceForChunkLoadError(
                    new Error('boom'),
                    memoryStorage(),
                    reload
                )
            );
            assert.isFalse(
                reloadOnceForChunkLoadError(chunkError(), null, reload)
            );
            const throwing = {
                getItem: () => {
                    throw new Error('blocked');
                },
                setItem: () => {},
            };
            assert.isFalse(
                reloadOnceForChunkLoadError(chunkError(), throwing, reload)
            );
            assert.equal(reloads, 0);
        });
    });
});
