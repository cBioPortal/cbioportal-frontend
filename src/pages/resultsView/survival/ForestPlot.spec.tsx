import * as React from 'react';
import { assert } from 'chai';
import { render } from '@testing-library/react';
import ForestPlot, {
    formatHazardRatio,
    getForestPlotTicks,
} from './ForestPlot';
import { CoxRowType } from './coxFactors';

describe('ForestPlot', () => {
    it('picks ticks around the confidence intervals', () => {
        assert.deepEqual(getForestPlotTicks([{ lowerCI: 0.9, upperCI: 1.1 }]), [
            0.5,
            1,
            2,
        ]);
        assert.deepEqual(getForestPlotTicks([{ lowerCI: 0.3, upperCI: 7 }]), [
            0.2,
            0.5,
            1,
            2,
            5,
            10,
        ]);
        const extreme = getForestPlotTicks([{ lowerCI: 1e-9, upperCI: 1e9 }]);
        assert.equal(extreme[0], 0.01);
        assert.equal(extreme[extreme.length - 1], 100);
    });

    it('formats hazard ratios', () => {
        assert.equal(formatHazardRatio(2.345), '2.35');
        assert.equal(formatHazardRatio(1.0004), '1.0004');
        assert.equal(formatHazardRatio(1), '1.00');
        assert.equal(formatHazardRatio(123456), '>1000');
    });

    it('shows references, estimates and categories without events', () => {
        const row = { factorLabel: 'Stage', patientCount: 10, eventCount: 5 };
        const { container } = render(
            <ForestPlot
                rows={[
                    { ...row, type: CoxRowType.REFERENCE, category: 'I' },
                    {
                        ...row,
                        type: CoxRowType.CATEGORY,
                        category: 'II',
                        covariateName: 'stage: II',
                    },
                    {
                        ...row,
                        type: CoxRowType.NO_EVENTS,
                        category: 'X',
                        eventCount: 0,
                    },
                ]}
                covariates={[
                    {
                        name: 'stage: II',
                        coefficient: Math.log(2),
                        standardError: 0.2,
                        hazardRatio: 2,
                        lowerCI: 1.35,
                        upperCI: 2.96,
                        zScore: 3.47,
                        pValue: 0.0005,
                    },
                ]}
            />
        );
        const rows = Array.from(
            container.querySelectorAll('[data-test="forestPlotRow"]')
        ).map(r => r.textContent || '');
        assert.equal(rows.length, 3);
        assert.include(rows[0], 'Reference');
        assert.include(rows[1], '2.00 (1.35–2.96)<0.001');
        assert.include(rows[2], 'Not estimated: no events');
    });
});
