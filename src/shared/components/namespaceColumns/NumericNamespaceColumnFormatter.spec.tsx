import { assert } from 'chai';
import { shallow } from 'enzyme';
import NumericNamespaceColumnFormatter, {
    WithNamespaceColumns,
} from './NumericNamespaceColumnFormatter';

const makeRow = (
    namespaceColumns: Record<string, Record<string, unknown>>
): WithNamespaceColumns[] => [{ namespaceColumns }];

describe('NumericNamespaceColumnFormatter', () => {
    it('preserves 0 in getData, sortValue, download, and renderFunction', () => {
        const row = makeRow({ custom: { count: 0 } });

        assert.strictEqual(
            NumericNamespaceColumnFormatter.getData(row, 'custom', 'count'),
            0
        );
        assert.strictEqual(
            NumericNamespaceColumnFormatter.sortValue(row, 'custom', 'count'),
            0
        );
        assert.strictEqual(
            NumericNamespaceColumnFormatter.download(row, 'custom', 'count'),
            '0'
        );

        const rendered = shallow(
            NumericNamespaceColumnFormatter.renderFunction(
                row,
                'custom',
                'count'
            )
        );
        assert.strictEqual(rendered.text(), '0');
        rendered.unmount();
    });

    it('formats non-zero numeric values for download', () => {
        assert.strictEqual(
            NumericNamespaceColumnFormatter.download(
                makeRow({ custom: { score: 0.25 } }),
                'custom',
                'score'
            ),
            '0.25'
        );
        assert.strictEqual(
            NumericNamespaceColumnFormatter.download(
                makeRow({ custom: { score: -3 } }),
                'custom',
                'score'
            ),
            '-3'
        );
    });

    it('returns null/empty string when namespace data is missing or empty', () => {
        assert.isNull(
            NumericNamespaceColumnFormatter.getData([], 'custom', 'count')
        );
        assert.strictEqual(
            NumericNamespaceColumnFormatter.download(
                makeRow({ custom: {} }),
                'custom',
                'count'
            ),
            ''
        );
        assert.strictEqual(
            NumericNamespaceColumnFormatter.download(
                makeRow({}),
                'custom',
                'count'
            ),
            ''
        );
    });
});
