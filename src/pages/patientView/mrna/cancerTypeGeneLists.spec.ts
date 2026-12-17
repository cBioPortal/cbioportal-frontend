import { assert } from 'chai';
import {
    cancerTypeGeneListsFor,
    ICancerTypeGeneListConfig,
    parseCancerTypeGeneListsConfig,
} from './cancerTypeGeneLists';

const CONFIG: ICancerTypeGeneListConfig[] = [
    { cancerTypes: ['Breast Cancer'], genes: ['ESR1', 'PGR', 'esr1'] },
    {
        cancerTypes: ['Breast Cancer', 'Ovarian Cancer'],
        label: 'HR genes',
        description: 'Hormone receptor genes',
        genes: ['ESR1', 'AR'],
    },
    { cancerTypes: ['Glioma'], genes: ['EGFR'] },
    { cancerTypes: ['Melanoma'], genes: [' '] },
];

describe('cancerTypeGeneLists', () => {
    describe('parseCancerTypeGeneListsConfig', () => {
        it('returns undefined when unset so defaults apply', () => {
            assert.isUndefined(parseCancerTypeGeneListsConfig(''));
            assert.isUndefined(parseCancerTypeGeneListsConfig('  '));
            assert.isUndefined(parseCancerTypeGeneListsConfig(undefined));
        });

        it('returns no lists for invalid JSON or a non-array', () => {
            assert.deepEqual(parseCancerTypeGeneListsConfig('{oops'), []);
            assert.deepEqual(parseCancerTypeGeneListsConfig('{"a":1}'), []);
        });

        it('keeps valid entries and skips invalid ones', () => {
            const parsed = parseCancerTypeGeneListsConfig(
                JSON.stringify([
                    { cancerTypes: ['Glioma'], genes: ['EGFR'] },
                    { cancerTypes: 'Glioma', genes: ['EGFR'] },
                    { cancerTypes: ['Glioma'] },
                    { cancerTypes: ['Glioma'], genes: ['EGFR'], label: 3 },
                ])
            );
            assert.deepEqual(parsed, [
                { cancerTypes: ['Glioma'], genes: ['EGFR'] },
            ]);
        });

        it('treats an empty array as "no lists"', () => {
            assert.deepEqual(parseCancerTypeGeneListsConfig('[]'), []);
        });
    });

    describe('cancerTypeGeneListsFor', () => {
        it('gives one list per matching entry for each cancer type', () => {
            const lists = cancerTypeGeneListsFor(
                ['Breast Cancer', 'Glioma'],
                CONFIG
            );
            assert.deepEqual(
                lists.map(l => [l.cancerType, l.label, l.genes]),
                [
                    ['Breast Cancer', 'Breast Cancer genes', ['ESR1', 'PGR']],
                    ['Breast Cancer', 'HR genes', ['ESR1', 'AR']],
                    ['Glioma', 'Glioma genes', ['EGFR']],
                ]
            );
            assert.equal(lists[1].description, 'Hormone receptor genes');
            assert.equal(
                new Set(lists.map(l => l.id)).size,
                lists.length,
                'ids are unique'
            );
        });

        it('matches cancer types case-insensitively, once each', () => {
            const lists = cancerTypeGeneListsFor(
                ['ovarian cancer', 'Ovarian Cancer'],
                CONFIG
            );
            assert.deepEqual(
                lists.map(l => [l.cancerType, l.label]),
                [['ovarian cancer', 'HR genes']]
            );
        });

        it('skips cancer types without lists and lists without genes', () => {
            assert.deepEqual(
                cancerTypeGeneListsFor(['Melanoma', 'Unknown'], CONFIG),
                []
            );
        });
    });
});
