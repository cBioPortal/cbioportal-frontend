import { assert } from 'chai';
import { EmbeddingPoint } from '../EmbeddingTypes';

jest.mock('@deck.gl/layers', () => ({
    ScatterplotLayer: class {
        public props: any;
        constructor(props: any) {
            this.props = props;
        }
    },
}));

import { createScatterplotLayer, POINT_RADIUS_DATA_UNITS } from './layerUtils';

describe('createScatterplotLayer', () => {
    const s1: EmbeddingPoint = {
        x: 0,
        y: 0,
        patientId: 'P1',
        sampleId: 'P1-S1',
        color: '#ff0000',
        isInCohort: true,
    };
    const s2: EmbeddingPoint = {
        x: 1,
        y: 1,
        patientId: 'P1',
        sampleId: 'P1-S2',
        color: '#00ff00',
        isInCohort: true,
    };

    it('matches local selectedPoints by sampleId so a second sample of the same patient is not selected', () => {
        const layer: any = createScatterplotLayer(
            [s1, s2],
            [s1],
            [],
            () => {},
            () => {}
        );
        assert.equal(layer.props.getRadius(s1), 0.05);
        assert.equal(layer.props.getRadius(s2), POINT_RADIUS_DATA_UNITS);
        assert.deepEqual(layer.props.getFillColor(s1), [255, 0, 0, 255]);
        assert.deepEqual(layer.props.getFillColor(s2), [200, 200, 200, 255]);
    });

    it('matches external selectedPatientIds by patientId', () => {
        const other: EmbeddingPoint = {
            x: 2,
            y: 2,
            patientId: 'P2',
            sampleId: 'P2-S1',
            color: '#0000ff',
            isInCohort: true,
        };
        const layer: any = createScatterplotLayer(
            [s1, s2, other],
            [],
            ['P1'],
            () => {},
            () => {}
        );
        assert.equal(layer.props.getRadius(s1), 0.05);
        assert.equal(layer.props.getRadius(s2), 0.05);
        assert.equal(layer.props.getRadius(other), POINT_RADIUS_DATA_UNITS);
    });

    it('preserves each selectionColor when selections are driven via data with no local selectedPoints', () => {
        const sel1: EmbeddingPoint = {
            ...s1,
            selectionColor: '#2e7d32',
        };
        const sel2: EmbeddingPoint = {
            ...s2,
            selectionColor: '#c2185b',
        };
        const layer: any = createScatterplotLayer(
            [sel1, sel2],
            [],
            [],
            () => {},
            () => {}
        );
        assert.deepEqual(layer.props.getFillColor(sel1), [255, 0, 0, 255]);
        assert.deepEqual(layer.props.getFillColor(sel2), [0, 255, 0, 255]);
        assert.deepEqual(layer.props.getLineColor(sel1), [46, 125, 50]);
        assert.deepEqual(layer.props.getLineColor(sel2), [194, 24, 91]);
    });
});
