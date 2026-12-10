import { assert } from 'chai';
import { MobxPromise } from 'cbioportal-frontend-commons';
import { getCivicEntry, ICivicVariantIndex } from 'cbioportal-utils';

import { DiscreteCopyNumberData, Mutation } from 'cbioportal-ts-api-client';
import {
    fetchCivicGenes,
    fetchCivicVariants,
    getCivicCNAVariants,
} from './CivicUtils';
import {
    getCivicGenes,
    getExpectedCivicEntry,
    getMutationCivicVariants,
    getMutationData,
} from '../../test/CivicMockUtils';

describe('CivicUtils', () => {
    describe('getCivicCNAVariants', () => {
        const civicVariants: ICivicVariantIndex = {
            RAF1: {
                Amplification: {
                    id: 591,
                    name: 'Amplification',
                    description: '',
                    url: 'https://civicdb.org/variants/591/summary',
                    evidenceCounts: {},
                },
                Deletion: {
                    id: 592,
                    name: 'Deletion',
                    description: '',
                    url: 'https://civicdb.org/variants/592/summary',
                    evidenceCounts: {},
                },
            },
        };
        const uppercaseCivicVariants: ICivicVariantIndex = {
            RAF1: {
                AMPLIFICATION: {
                    id: 591,
                    name: 'AMPLIFICATION',
                    description: '',
                    url: 'https://civicdb.org/variants/591/summary',
                    evidenceCounts: {},
                },
                DELETION: {
                    id: 592,
                    name: 'DELETION',
                    description: '',
                    url: 'https://civicdb.org/variants/592/summary',
                    evidenceCounts: {},
                },
            },
        };

        it('returns uppercase amplification for copy-number alteration 2', () => {
            const copyNumberData = [
                { alteration: 2 } as DiscreteCopyNumberData,
            ];

            assert.deepEqual(
                getCivicCNAVariants(
                    copyNumberData,
                    'RAF1',
                    uppercaseCivicVariants
                ),
                { RAF1: uppercaseCivicVariants.RAF1.AMPLIFICATION }
            );
        });

        it('returns uppercase deletion for copy-number alteration -2', () => {
            const copyNumberData = [
                { alteration: -2 } as DiscreteCopyNumberData,
            ];

            assert.deepEqual(
                getCivicCNAVariants(
                    copyNumberData,
                    'RAF1',
                    uppercaseCivicVariants
                ),
                { RAF1: uppercaseCivicVariants.RAF1.DELETION }
            );
        });

        it('returns amplification for copy-number alteration 2', () => {
            const copyNumberData = [
                { alteration: 2 } as DiscreteCopyNumberData,
            ];

            assert.deepEqual(
                getCivicCNAVariants(copyNumberData, 'RAF1', civicVariants),
                { RAF1: civicVariants.RAF1.Amplification }
            );
        });

        it('returns deletion for copy-number alteration -2', () => {
            const copyNumberData = [
                { alteration: -2 } as DiscreteCopyNumberData,
            ];

            assert.deepEqual(
                getCivicCNAVariants(copyNumberData, 'RAF1', civicVariants),
                { RAF1: civicVariants.RAF1.Deletion }
            );
        });
    });

    const emptyMutationData: MobxPromise<Mutation[]> = {
        result: [],
        status: 'complete' as 'complete',
        peekStatus: 'complete',
        isPending: false,
        isError: false,
        isComplete: true,
        error: undefined,
    };

    const emptyUncalledMutationData: MobxPromise<Mutation[]> = {
        result: [],
        status: 'complete' as 'complete',
        peekStatus: 'complete',
        isPending: false,
        isError: false,
        isComplete: true,
        error: undefined,
    };

    describe('fetchCivicData', () => {
        it("won't fetch civic genes if there are no mutations", done => {
            fetchCivicGenes(emptyMutationData, emptyUncalledMutationData).then(
                (data: any) => {
                    assert.deepEqual(data, {});
                    done();
                }
            );
        });

        it("won't fetch civic variants if there are no mutations", done => {
            fetchCivicVariants(
                {},
                emptyMutationData,
                emptyUncalledMutationData
            ).then((data: any) => {
                assert.deepEqual(data, {});
                done();
            });
        });
        it("won't fetch civic variants if there are no civic genes", done => {
            fetchCivicVariants({}).then((data: any) => {
                assert.deepEqual(data, {});
                done();
            });
        });
    });

    describe('getCivicEntry', () => {
        it('properly creates a civic entry', () => {
            let civicGenes = getCivicGenes();

            let civicVariants = getMutationCivicVariants();

            let mutation = getMutationData();

            let expectedCivicEntry = getExpectedCivicEntry();

            assert.deepEqual(
                getCivicEntry(mutation, civicGenes, civicVariants),
                expectedCivicEntry,
                'Equal Civic Entry'
            );
        });
    });
});
