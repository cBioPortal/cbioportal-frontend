import { assert } from 'chai';
import { shallow } from 'enzyme';
import { Mutation } from 'cbioportal-ts-api-client';
import {
    TableCellStatus,
    TableCellStatusIndicator,
} from 'cbioportal-frontend-commons';
import TumorAlleleFreqColumnFormatter from './TumorAlleleFreqColumnFormatter';

const makeMutation = (tumorAltCount: number, tumorRefCount: number): Mutation =>
    ({
        tumorAltCount,
        tumorRefCount,
    } as Mutation);

describe('TumorAlleleFreqColumnFormatter', () => {
    it('preserves 0 frequency in getSortValue, getTextValue, isVisible, and renderFunction', () => {
        const mutations = [makeMutation(0, 50)];

        assert.strictEqual(
            TumorAlleleFreqColumnFormatter.getSortValue(mutations),
            0
        );
        assert.strictEqual(
            TumorAlleleFreqColumnFormatter.getTextValue(mutations),
            '0.0000'
        );
        assert.isTrue(TumorAlleleFreqColumnFormatter.isVisible([mutations]));

        const rendered = shallow(
            TumorAlleleFreqColumnFormatter.renderFunction(mutations)
        );
        assert.strictEqual(rendered.find('span').text(), '0.0000');
        rendered.unmount();
    });

    it('formats non-zero frequencies for display and download', () => {
        assert.strictEqual(
            TumorAlleleFreqColumnFormatter.getTextValue([makeMutation(25, 75)]),
            '0.25'
        );
        assert.strictEqual(
            TumorAlleleFreqColumnFormatter.getTextValue([makeMutation(1, 199)]),
            '0.0050'
        );
    });

    it('returns null/empty/NA when read counts are missing, negative, or 0/0', () => {
        const cases: Mutation[][] = [
            [],
            [makeMutation(-1, 10)],
            [makeMutation(10, -1)],
            [makeMutation(0, 0)],
        ];

        for (const mutations of cases) {
            assert.isNull(
                TumorAlleleFreqColumnFormatter.getSortValue(mutations)
            );
            assert.strictEqual(
                TumorAlleleFreqColumnFormatter.getTextValue(mutations),
                ''
            );
            assert.isFalse(
                TumorAlleleFreqColumnFormatter.isVisible([mutations])
            );

            const element = TumorAlleleFreqColumnFormatter.renderFunction(
                mutations
            );
            assert.strictEqual(element.type, TableCellStatusIndicator);
            assert.strictEqual(element.props.status, TableCellStatus.NA);
        }
    });
});
