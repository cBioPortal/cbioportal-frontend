import { assert } from 'chai';
import { shallow } from 'enzyme';
import { PatientSurvival } from 'shared/model/PatientSurvival';
import { calculatePairWiseHazardRatio } from './logRankTest';
import SurvivalChart, {
    ISurvivalChartProps,
    LegendLocation,
} from './SurvivalChart';

function getPValueLabelText(pValue: number) {
    const chart = new SurvivalChart({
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
        pValue,
    } as ISurvivalChartProps);

    return (chart as any).pValueText.props.text;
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
