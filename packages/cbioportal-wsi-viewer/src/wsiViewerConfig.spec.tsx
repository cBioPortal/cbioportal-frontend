/**
 * @jest-environment jsdom
 */
import * as React from 'react';
import { render } from '@testing-library/react';
import {
    configureWsiViewerRuntime,
    getWsiViewerRuntime,
    resetWsiViewerRuntime,
    WsiViewerConfig,
} from './wsiViewerConfig';
import {
    hashUrlState,
    WsiHashState,
    WsiUrlStateAdapter,
    writeSelectedSlideState,
} from './wsiViewStateUtils';
import { clearWsiSlideSources, getWsiSlideSource } from './wsiAuth';
import { registerTestSlide } from './wsiTestFixtures';
import {
    clearWsiThumbnailFetchCache,
    fetchWsiThumbnailBlob,
} from './wsiThumbnailFetchCache';
import WsiViewer from './WsiViewerEntry';

const mockWsiViewer = jest.fn((_props: Record<string, unknown>) => null);

jest.mock('./WSIViewer', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => mockWsiViewer(props),
}));

function makeConfig(overrides: Partial<WsiViewerConfig> = {}): WsiViewerConfig {
    return {
        buildApiUrl: (path: string) => `https://portal.example/beta/${path}`,
        ...overrides,
    };
}

function makeMemoryUrlState(): WsiUrlStateAdapter & {
    state: WsiHashState | null;
    writes: WsiHashState[];
} {
    const adapter = {
        state: null as WsiHashState | null,
        writes: [] as WsiHashState[],
        read: () => adapter.state,
        write: (state: WsiHashState) => {
            adapter.state = state;
            adapter.writes.push(state);
            return `https://host.example/view?slide=${state.slideId}`;
        },
        clear: () => {
            adapter.state = null;
        },
        currentUrl: () => 'https://host.example/view',
        subscribe: () => () => undefined,
    };
    return adapter;
}

describe('WSI viewer runtime', () => {
    afterEach(() => {
        resetWsiViewerRuntime();
        clearWsiSlideSources();
        clearWsiThumbnailFetchCache();
        window.sessionStorage.clear();
        window.history.replaceState(null, '', '/');
    });

    it('carries the image notice, trimmed, and drops a blank one', () => {
        configureWsiViewerRuntime({
            buildApiUrl: path => path,
            imageNotice: '  Images for MSK investigators only.  ',
        });
        expect(getWsiViewerRuntime().imageNotice).toBe(
            'Images for MSK investigators only.'
        );
        configureWsiViewerRuntime({
            buildApiUrl: path => path,
            imageNotice: '  ',
        });
        expect(getWsiViewerRuntime().imageNotice).toBeUndefined();
    });

    it('defaults to the #wsi: hash and requires a configured API URL builder', () => {
        const runtime = getWsiViewerRuntime();

        expect(runtime.osdPrefixUrl).toBeUndefined();
        expect(() => runtime.buildApiUrl('api/x')).toThrow(
            'WSI viewer is not configured'
        );
    });

    it('requests thumbnails through the configured fetch', async () => {
        const fetchImpl = (jest.fn(async () => ({
            ok: false,
            status: 403,
            headers: new Headers(),
        })) as unknown) as typeof fetch;
        configureWsiViewerRuntime(makeConfig({ fetchImpl }));
        registerTestSlide('study 1', 'patient-1', 'slide-1');

        await expect(
            fetchWsiThumbnailBlob(
                'https://portal.example/tiles',
                'study 1',
                getWsiSlideSource('study 1', 'slide-1')
            )
        ).rejects.toThrow('thumbnail request failed (403)');
        expect(fetchImpl).toHaveBeenCalledWith(
            expect.stringMatching(
                /^https:\/\/portal\.example\/tiles\/thumbnails\?studyId=study%201&key=slide-1&enc=/
            ),
            expect.objectContaining({ credentials: 'same-origin' })
        );
    });

    it('reports a 401 from its fetch as an expired session', async () => {
        const statuses = [401, 403, 200];
        const fetchImpl = (jest.fn(async () => ({
            status: statuses.shift(),
        })) as unknown) as typeof fetch;
        const onSessionExpired = jest.fn();
        configureWsiViewerRuntime(makeConfig({ fetchImpl, onSessionExpired }));
        const runtimeFetch = getWsiViewerRuntime().fetchImpl;

        expect((await runtimeFetch('/a')).status).toBe(401);
        expect(onSessionExpired).toHaveBeenCalledTimes(1);
        await runtimeFetch('/b');
        await runtimeFetch('/c');
        expect(onSessionExpired).toHaveBeenCalledTimes(1);
    });

    it('uses the host fetch as is without a session hook', () => {
        const fetchImpl = (jest.fn() as unknown) as typeof fetch;
        configureWsiViewerRuntime(makeConfig({ fetchImpl }));
        expect(getWsiViewerRuntime().fetchImpl).toBe(fetchImpl);
    });
});

describe('hashUrlState', () => {
    afterEach(() => {
        window.history.replaceState(null, '', '/');
    });

    it('writes, reads and clears the #wsi: hash', () => {
        const href = hashUrlState.write({
            slideId: 'slide 1',
            x: 10.4,
            y: 20.6,
            z: 1.5,
        });

        expect(window.location.hash).toBe(
            '#wsi:slide=slide%201&x=10&y=21&z=1.500000'
        );
        expect(href).toBe(window.location.href);
        expect(hashUrlState.currentUrl()).toBe(window.location.href);
        expect(hashUrlState.read()).toEqual({
            slideId: 'slide 1',
            x: 10,
            y: 21,
            z: 1.5,
        });

        hashUrlState.write({ slideId: 'slide-2' });
        expect(window.location.hash).toBe('#wsi:slide=slide-2');

        hashUrlState.clear();
        expect(window.location.hash).toBe('');
        expect(hashUrlState.read()).toBeNull();
    });

    it('notifies subscribers of hash navigation until unsubscribed', () => {
        const listener = jest.fn();
        const unsubscribe = hashUrlState.subscribe(listener);

        window.dispatchEvent(new HashChangeEvent('hashchange'));
        unsubscribe();
        window.dispatchEvent(new HashChangeEvent('hashchange'));

        expect(listener).toHaveBeenCalledTimes(1);
    });
});

describe('writeSelectedSlideState', () => {
    it('keeps the stored viewport and skips writes for the selected slide', () => {
        const urlState = makeMemoryUrlState();
        urlState.state = { slideId: 'slide-1', x: 1, y: 2, z: 3 };

        expect(writeSelectedSlideState(urlState, 'slide-1')).toBe(
            'https://host.example/view'
        );
        expect(urlState.writes).toEqual([]);

        expect(writeSelectedSlideState(urlState, 'slide-2')).toBe(
            'https://host.example/view?slide=slide-2'
        );
        expect(urlState.writes).toEqual([
            { slideId: 'slide-2', x: 1, y: 2, z: 3 },
        ]);
    });
});

describe('WsiViewer', () => {
    afterEach(() => {
        resetWsiViewerRuntime();
        mockWsiViewer.mockClear();
    });

    it('uses the installed host services and passes the viewer settings', () => {
        const fetchImpl = (jest.fn() as unknown) as typeof fetch;
        const renderLoading = () => 'loading';
        configureWsiViewerRuntime(
            makeConfig({
                osdPrefixUrl: '/osd/',
                fetchImpl,
            })
        );

        render(
            <WsiViewer
                authScope="user-a"
                showDownload={true}
                renderLoading={renderLoading}
                patientId="P 1"
                studyId="study/1"
                tileServerUrl="https://tiles.example"
                height={600}
            />
        );

        expect(getWsiViewerRuntime()).toEqual(
            expect.objectContaining({
                osdPrefixUrl: '/osd/',
                fetchImpl,
            })
        );
        expect(mockWsiViewer).toHaveBeenCalledWith(
            expect.objectContaining({
                authScope: 'user-a',
                showDownload: true,
                renderLoading,
                tileServerUrl: 'https://tiles.example',
                patientId: 'P 1',
                studyId: 'study/1',
            })
        );
    });
});
