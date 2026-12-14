// need to mock this module to prevent circular references from breaking the tests
jest.mock('shared/components/plots/PlotsTab.tsx');

import { assert } from 'chai';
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
});
