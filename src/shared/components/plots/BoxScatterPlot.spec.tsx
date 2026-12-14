// need to mock this module to prevent circular references from breaking the tests
jest.mock('shared/components/plots/PlotsTab.tsx');

import { assert } from 'chai';
import _ from 'lodash';
import BoxScatterPlot, { IBaseBoxScatterPlotPoint } from './BoxScatterPlot';

const point = (sampleId: string, value: number) => ({ sampleId, value } as any);

describe('BoxScatterPlot', () => {
    describe('patientLinePlotData', () => {
        it("collects each patient's points across boxes", () => {
            const plot = new BoxScatterPlot<IBaseBoxScatterPlotPoint>({
                data: [
                    {
                        label: 'Primary',
                        data: [point('P1-a', 1), point('P2-a', 2)],
                    },
                    { label: 'Recurrence', data: [point('P1-b', 3)] },
                ],
                renderLinePlot: true,
                samplesForPatients: [
                    { P1: ['P1-a', 'P1-b'] },
                    { P2: ['P2-a'] },
                ],
            } as any);

            const lines = plot.patientLinePlotData;
            assert.deepEqual(Object.keys(lines), ['P1', 'P2']);
            assert.sameMembers(
                lines.P1.map(d => d.sampleId),
                ['P1-a', 'P1-b']
            );
            assert.deepEqual(
                lines.P2.map(d => d.sampleId),
                ['P2-a']
            );
        });
    });

    it('gives a shared sample id to each patient, without repeats', () => {
        const plot = new BoxScatterPlot<IBaseBoxScatterPlotPoint>({
            data: [{ label: 'Primary', data: [point('S', 1)] }],
            renderLinePlot: true,
            samplesForPatients: [{ P1: ['S'] }, { P2: ['S'] }, { P1: ['S'] }],
        } as any);

        const lines = plot.patientLinePlotData;
        assert.equal(lines.P1.length, 1);
        assert.equal(lines.P2.length, 1);
    });

    it('handles cohorts with very many patients', () => {
        const plot = new BoxScatterPlot<IBaseBoxScatterPlotPoint>({
            data: [{ label: 'Primary', data: [point('S0', 1)] }],
            renderLinePlot: true,
            samplesForPatients: _.range(200000).map(i => ({
                [`P${i}`]: [`S${i}`],
            })),
        } as any);

        assert.equal(plot.patientLinePlotData.P0.length, 1);
    });

    describe('batched drawing', () => {
        const plotWith = (numPoints: number, extraProps = {}) =>
            new BoxScatterPlot<IBaseBoxScatterPlotPoint>({
                data: [
                    {
                        label: 'a',
                        data: _.range(numPoints).map(i => point(`${i}`, i)),
                    },
                ],
                ...extraProps,
            } as any);

        it('starts above 5,000 points', () => {
            assert.isFalse(plotWith(5000).useBatchedPoints);
            assert.isTrue(plotWith(5001).useBatchedPoints);
        });

        it('is not used with a custom point component', () => {
            const plot = plotWith(5001, {
                customSamplePointComponent: () => null,
            });
            assert.isFalse(plot.useBatchedPoints);
        });

        it('shows the tooltip on hover and hides it after a delay', () => {
            jest.useFakeTimers();
            const plot = plotWith(1) as any;
            const { onPointOver, onPointOut } = plot.batchedPointEvents;
            const model = { x: 1, y: 2, datum: point('0', 0) };

            onPointOver(model);
            assert.strictEqual(plot.scatterPlotTooltipModel, model);
            assert.isTrue(plot.scatterPlotTooltipHelper.pointHovered);

            onPointOut();
            assert.isTrue(plot.scatterPlotTooltipHelper.pointHovered);
            jest.advanceTimersByTime(250);
            assert.isFalse(plot.scatterPlotTooltipHelper.pointHovered);
            jest.useRealTimers();
        });
    });
});
