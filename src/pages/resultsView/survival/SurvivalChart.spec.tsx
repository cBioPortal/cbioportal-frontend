import { assert } from 'chai';
import SurvivalChart, { ISurvivalChartProps } from './SurvivalChart';

function getChart(props: Partial<ISurvivalChartProps>) {
    return new SurvivalChart({
        sortedGroupedSurvivals: {},
        patientToAnalysisGroups: {},
        analysisGroups: [],
        totalCasesHeader: '',
        statusCasesHeader: '',
        medianMonthsHeader: '',
        title: '',
        xAxisLabel: '',
        yAxisLabel: '',
        yLabelTooltip: '',
        xLabelWithEventTooltip: '',
        xLabelWithoutEventTooltip: '',
        fileName: '',
        ...props,
    } as ISurvivalChartProps);
}

function getPValueLabelText(pValue: number) {
    return (getChart({ pValue }) as any).pValueText.props.text;
}

describe('SurvivalChart', () => {
    it('displays a lower bound when the log-rank p-value is zero', () => {
        assert.equal(getPValueLabelText(0), 'Logrank Test P-Value: <10^-10');
    });

    it('displays a lower bound when the log-rank p-value is below 10^-10', () => {
        assert.equal(
            getPValueLabelText(1e-12),
            'Logrank Test P-Value: <10^-10'
        );
    });

    it('preserves the existing precision for larger p-values', () => {
        assert.equal(
            getPValueLabelText(0.005),
            'Logrank Test P-Value: 5.000e-3'
        );
    });

    describe('landmark analysis of left truncated data', () => {
        // [months of entry, months of exit, status]
        type Survival = [number, number, number];

        const LANDMARK = 10;
        // The last patient of each group leaves before the landmark, and some
        // patients of the late group only enter after it.
        const early: Survival[] = [
            [1.0, 15.7, 1],
            [2.4, 19.7, 1],
            [0.1, 36.3, 1],
            [0.9, 108.7, 1],
            [3.3, 12.9, 1],
            [0.6, 20.1, 0],
            [2.1, 27.0, 1],
            [0.3, 28.4, 1],
            [1.9, 25.4, 0],
            [2.9, 50.8, 1],
            [3.2, 11.8, 0],
            [0.9, 67.3, 1],
            [0.5, 4.1, 1],
        ];
        const late: Survival[] = [
            [14.0, 46.9, 1],
            [22.3, 38.8, 0],
            [23.2, 47.0, 1],
            [20.5, 91.7, 1],
            [7.1, 29.3, 0],
            [1.1, 19.1, 1],
            [12.5, 20.7, 1],
            [13.4, 19.4, 0],
            [5.7, 17.2, 0],
            [12.5, 15.9, 1],
            [10.0, 17.3, 1],
            [16.2, 30.5, 1],
            [0.8, 4.4, 1],
        ];

        function getSurvivals(group: string, survivals: Survival[]) {
            return survivals.map(([entryMonths, months, status], i) => ({
                patientId: `${group}${i}`,
                studyId: 'study',
                uniquePatientKey: `${group}${i}`,
                entryMonths,
                months,
                status: status === 1,
            }));
        }

        const chart = getChart({
            sortedGroupedSurvivals: {
                early: getSurvivals('early', early),
                late: getSurvivals('late', late),
            },
        });

        // The expected p-value is that of the score test of a Cox model with
        // delayed entry, calculated with `PHReg(..., entry=...)` of statsmodels
        // for the patients who leave after the landmark.
        it('uses the entry times for the p-value', () => {
            assert.approximately(
                chart.logRankAtLandmarkPVal([LANDMARK])!,
                0.578074,
                0.000001
            );
        });

        // calculated by hand from the observed and expected events
        it('uses the entry times for the hazard ratio', () => {
            const [, lateGroup] = chart.hazardRatioAtLandmark([LANDMARK])!;

            assert.approximately(
                lateGroup.hazardInformation[0].hazardRatio,
                1.29664,
                0.001
            );
        });
    });
});
