import { assert } from 'chai';
import { createMemoryHistory } from 'history';
import { syncHistoryWithStore } from 'mobx-react-router';
import ExtendedRouterStore from 'shared/lib/ExtendedRouterStore';
import ResultsViewURLWrapper, {
    USER_SETTINGS_QUERY_PARAM,
} from 'pages/resultsView/ResultsViewURLWrapper';

describe('ResultsViewURLWrapper bookmark user settings', () => {
    const clinicallist = [
        { stableId: 'SUBTYPE', sortOrder: 'ASC', gapOn: false },
        { stableId: 'DFS_STATUS', sortOrder: 'ASC', gapOn: true },
    ];

    let routingStore: ExtendedRouterStore;

    beforeEach(() => {
        routingStore = new ExtendedRouterStore();
        const memoryHistory = createMemoryHistory();
        syncHistoryWithStore(memoryHistory, routingStore);
        memoryHistory.push(
            `/results/oncoprint#${USER_SETTINGS_QUERY_PARAM}=${encodeURIComponent(
                JSON.stringify({ clinicallist })
            )}`
        );
    });

    it('reads the clinical tracks from the hash', () => {
        const wrapper = new ResultsViewURLWrapper(routingStore);
        assert.deepEqual(
            wrapper.oncoprintSelectedClinicalTracks as any,
            clinicallist
        );
        wrapper.destroy();
    });

    it('gives the settings to every wrapper made before the hash is cleared', () => {
        const discarded = new ResultsViewURLWrapper(routingStore);
        const mounted = new ResultsViewURLWrapper(routingStore);
        assert.deepEqual(
            mounted.oncoprintSelectedClinicalTracks as any,
            clinicallist
        );
        discarded.destroy();
        mounted.destroy();
    });

    it('keeps the settings after the hash is cleared', () => {
        const wrapper = new ResultsViewURLWrapper(routingStore);
        wrapper.clearBookmarkUserSettingsHash();
        assert.equal(routingStore.location.hash, '');
        assert.deepEqual(
            wrapper.oncoprintSelectedClinicalTracks as any,
            clinicallist
        );
        wrapper.destroy();
    });
});
