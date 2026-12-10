import NormalAlleleFreqColumnFormatter from './NormalAlleleFreqColumnFormatter';
import { initMutation } from 'test/MutationMockUtils';
import { TableCellStatusIndicator } from 'cbioportal-frontend-commons';
import { Mutation } from 'cbioportal-ts-api-client';
import { assert } from 'chai';
import { mount } from 'enzyme';

describe('NormalAlleleFreqColumnFormatter', () => {
    const noNormalReads = [
        initMutation({ normalAltCount: 0, normalRefCount: 23 }),
    ];
    const missingCounts = [
        initMutation({ normalAltCount: -1, normalRefCount: -1 }),
    ];
    const noCoverage = [initMutation({ normalAltCount: 0, normalRefCount: 0 })];
    const undefinedCounts = [
        Object.assign(initMutation({}), {
            normalAltCount: undefined,
            normalRefCount: undefined,
        }),
    ];

    function rendersNA(mutations: Mutation[]) {
        return mount(NormalAlleleFreqColumnFormatter.renderFunction(mutations))
            .find(TableCellStatusIndicator)
            .exists();
    }

    it('shows a normal frequency of 0 instead of NA', () => {
        assert.equal(
            NormalAlleleFreqColumnFormatter.getSortValue(noNormalReads),
            0
        );
        assert.equal(
            NormalAlleleFreqColumnFormatter.getTextValue(noNormalReads),
            '0.0000'
        );
        assert.isFalse(rendersNA(noNormalReads));
        assert.equal(
            mount(
                NormalAlleleFreqColumnFormatter.renderFunction(noNormalReads)
            ).text(),
            '0.0000'
        );
    });

    it('shows NA when the normal read counts are missing', () => {
        assert.isNull(
            NormalAlleleFreqColumnFormatter.getSortValue(missingCounts)
        );
        assert.equal(
            NormalAlleleFreqColumnFormatter.getTextValue(missingCounts),
            ''
        );
        assert.isTrue(rendersNA(missingCounts));
    });

    it('shows NA when there are no normal reads at all', () => {
        assert.isNull(NormalAlleleFreqColumnFormatter.getSortValue(noCoverage));
        assert.equal(
            NormalAlleleFreqColumnFormatter.getTextValue(noCoverage),
            ''
        );
        assert.isTrue(rendersNA(noCoverage));
    });

    it('shows NA when the normal read counts are not defined', () => {
        assert.isNull(
            NormalAlleleFreqColumnFormatter.getSortValue(undefinedCounts)
        );
        assert.isTrue(rendersNA(undefinedCounts));
    });
});
