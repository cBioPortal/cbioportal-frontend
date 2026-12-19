import { assert } from 'chai';
import { shallow } from 'enzyme';
import { PatientSurvival } from 'shared/model/PatientSurvival';
import { calculatePairWiseHazardRatio } from './logRankTest';
import SurvivalChart, {
    ISurvivalChartProps,
    LegendLocation,
} from './SurvivalChart';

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

describe('SurvivalChart hazard ratios', () => {
    // one patient per month, each with an event
    function makeSurvivals(count: number, firstMonth: number, step: number) {
        return Array.from({ length: count }, (_value, index) => ({
            patientId: `${firstMonth}-${index}`,
            uniquePatientKey: `${firstMonth}-${index}`,
            studyId: 'study',
            months: firstMonth + index * step,
            entryMonths: 0,
            status: true,
        })) as PatientSurvival[];
    }

    function makeGroup(value: string, legendText = value) {
        return { name: `Name ${value}`, value, legendText, color: '#000000' };
    }

    function makeChart(
        analysisGroups: ISurvivalChartProps['analysisGroups'],
        sortedGroupedSurvivals: ISurvivalChartProps['sortedGroupedSurvivals'],
        controlGroup?: string
    ) {
        const chart = new SurvivalChart({
            sortedGroupedSurvivals,
            patientToAnalysisGroups: {},
            analysisGroups,
            legendLocation: LegendLocation.CHART,
        } as ISurvivalChartProps);
        if (controlGroup) {
            chart.changeControlGroup({
                label: controlGroup,
                value: controlGroup,
            });
        }
        return chart;
    }

    function getLegendLabels(chart: SurvivalChart) {
        return chart.legendWithHazardRatio!.map(
            (entry: { name: string }) => entry.name
        );
    }

    function getHazardRatio(group: PatientSurvival[], ...rest: any) {
        // the hazard ratio of `group` relative to the first of the other groups
        return calculatePairWiseHazardRatio(
            'control',
            group,
            ...rest
        )[0].hazardInformation[1].hazardRatio.toFixed(3);
    }

    const slow = makeSurvivals(12, 10, 4);
    const fast = makeSurvivals(12, 1, 2);
    const medium = makeSurvivals(12, 4, 3);
    const tooSmall = makeSurvivals(3, 2, 5);

    it('compares with the control group when its patients come first in the data', () => {
        const chart = makeChart([makeGroup('slow'), makeGroup('fast')], {
            fast,
            slow,
        });

        const labels = getLegendLabels(chart);

        assert.equal(labels[0], 'Name fast\nControl');
        assert.include(
            labels[1],
            `Name slow\nHR: ${getHazardRatio(slow, fast)} `
        );
    });

    it('shows each hazard ratio next to its own group when a group is too small', () => {
        const chart = makeChart(
            [
                makeGroup('tooSmall'),
                makeGroup('slow'),
                makeGroup('medium'),
                makeGroup('fast'),
            ],
            { tooSmall, slow, medium, fast },
            'medium'
        );

        const labels = getLegendLabels(chart);

        assert.equal(labels[0], 'Name medium\nControl');
        assert.equal(labels[1], 'Name tooSmall\nNA');
        assert.include(
            labels[2],
            `Name slow\nHR: ${getHazardRatio(slow, medium, fast)} `
        );
        assert.include(
            labels[3],
            `Name fast\nHR: ${getHazardRatio(fast, medium, slow)} `
        );
        const tableRows = shallow(chart.tableRowsHazardRatio)
            .find('tr')
            .map(row => row.find('td').map(cell => cell.text()));
        assert.deepEqual(tableRows[0].slice(1), [
            'Name slow',
            'Name medium',
            'Name fast',
        ]);
        assert.equal(tableRows[2][0], 'Name medium');
        assert.include(
            tableRows[2][1],
            getHazardRatio(slow, medium, fast),
            'slow compared with medium'
        );
    });

    it('skips a group that left the study before the first event', () => {
        const censoredEarly = makeSurvivals(12, 0.01, 0.01).map(survival => ({
            ...survival,
            status: false,
        }));
        const chart = makeChart(
            [makeGroup('censoredEarly'), makeGroup('slow'), makeGroup('fast')],
            { censoredEarly, slow, fast },
            'slow'
        );

        const labels = getLegendLabels(chart);

        assert.equal(labels[0], 'Name slow\nControl');
        assert.equal(labels[1], 'Name censoredEarly\nNA');
        assert.include(
            labels[2],
            `Name fast\nHR: ${getHazardRatio(fast, slow)} `
        );
    });

    it('marks the control group when the legend text differs from the group value', () => {
        const chart = makeChart(
            [makeGroup('slow', '["slow"]'), makeGroup('fast', '["fast"]')],
            { slow, fast },
            'fast'
        );

        const labels = getLegendLabels(chart);

        assert.equal(labels[0], 'Name fast\nControl');
        assert.include(
            labels[1],
            `Name slow\nHR: ${getHazardRatio(slow, fast)} `
        );
    });
});
