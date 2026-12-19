import { assert } from 'chai';
import CategoricalNamespaceColumnFormatter from './CategoricalNamespaceColumnFormatter';
import { WithNamespaceColumns } from './NumericNamespaceColumnFormatter';

const makeRow = (
    namespaceColumns: Record<string, Record<string, unknown>>
): WithNamespaceColumns[] => [{ namespaceColumns }];

describe('CategoricalNamespaceColumnFormatter', () => {
    it('returns the value for a namespace column', () => {
        const row = makeRow({ custom: { label: 'driver' } });

        assert.strictEqual(
            CategoricalNamespaceColumnFormatter.getData(row, 'custom', 'label'),
            'driver'
        );
        assert.strictEqual(
            CategoricalNamespaceColumnFormatter.download(
                row,
                'custom',
                'label'
            ),
            'driver'
        );
    });

    it('returns null/empty string for an empty data array', () => {
        assert.isNull(
            CategoricalNamespaceColumnFormatter.getData([], 'custom', 'label')
        );
        assert.isNull(
            CategoricalNamespaceColumnFormatter.sortValue([], 'custom', 'label')
        );
        assert.strictEqual(
            CategoricalNamespaceColumnFormatter.download([], 'custom', 'label'),
            ''
        );
    });

    it('returns null/empty string when the namespace or column is missing', () => {
        assert.isNull(
            CategoricalNamespaceColumnFormatter.getData(
                makeRow({}),
                'custom',
                'label'
            )
        );
        assert.strictEqual(
            CategoricalNamespaceColumnFormatter.download(
                makeRow({ custom: {} }),
                'custom',
                'label'
            ),
            ''
        );
    });

    it('treats dotted namespace and column names as single keys', () => {
        const row = makeRow({ 'my.ns': { 'col.a': 'x' } });

        assert.strictEqual(
            CategoricalNamespaceColumnFormatter.getData(row, 'my.ns', 'col.a'),
            'x'
        );
    });

    it('keeps 0 and false in download for mixed-type columns', () => {
        assert.strictEqual(
            CategoricalNamespaceColumnFormatter.download(
                makeRow({ custom: { flag: 0 } }),
                'custom',
                'flag'
            ),
            '0'
        );
        assert.strictEqual(
            CategoricalNamespaceColumnFormatter.download(
                makeRow({ custom: { flag: false } }),
                'custom',
                'flag'
            ),
            'false'
        );
    });
});
