/**
 * @jest-environment jsdom
 */
import * as React from 'react';
import { render } from '@testing-library/react';
import {
    TimelineStore,
    TimelineTrackSpecification,
} from 'cbioportal-clinical-timeline';
import { ClinicalEvent } from 'cbioportal-ts-api-client';
import SampleManager from 'pages/patientView/SampleManager';
import PatientViewMutationsDataStore from '../mutation/PatientViewMutationsDataStore';
import TimelineWrapper from './TimelineWrapper';
import { ClinicalEventTypeExtension } from './clinicalEventTypeExtension';

const mockTimeline = jest.fn((_props: { store: TimelineStore }) => null);

jest.mock('cbioportal-clinical-timeline', () => ({
    ...jest.requireActual('cbioportal-clinical-timeline'),
    Timeline: (props: { store: TimelineStore }) => mockTimeline(props),
}));

const SAMPLE = 'PATIENT-1-S1';

function event(
    eventType: string,
    days: number,
    attributes: Record<string, string>
): ClinicalEvent {
    return {
        eventType,
        patientId: 'PATIENT-1',
        startNumberOfDaysSinceDiagnosis: days,
        attributes: Object.entries(attributes).map(([key, value]) => ({
            key,
            value,
        })),
    } as ClinicalEvent;
}

const DATA = [
    event('Status', 5, { STATUS: 'Alive' }),
    event('Imaging', 920, { SUBTYPE: 'CT', SAMPLE_ID: SAMPLE }),
    event('Sequencing', 962, { SAMPLE_ID: SAMPLE }),
];

const renderTooltip = () => null;
const trackEventConfig = jest.fn(() => ({
    trackTypeMatch: /^IMAGING$/i,
    configureTrack: (track: TimelineTrackSpecification) => {
        (track.tracks || []).forEach(t => (t.renderTooltip = renderTooltip));
    },
}));

const IMAGING: ClinicalEventTypeExtension = {
    eventType: 'Imaging',
    sortOrder: { label: 'Imaging', after: 'Sequencing' },
    trackStructure: ['SUBTYPE'],
    trackEventConfig,
};

function renderTracks(extensions?: ClinicalEventTypeExtension[]) {
    render(
        <TimelineWrapper
            dataStore={{} as PatientViewMutationsDataStore}
            data={DATA}
            caseMetaData={{
                color: { [SAMPLE]: '#ff0000' },
                label: { [SAMPLE]: '1' },
                index: { [SAMPLE]: 0 },
            }}
            sampleManager={{} as SampleManager}
            width={1000}
            samples={[]}
            mutationProfileId="study_1_mutations"
            eventTypeExtensions={extensions}
        />
    );
    const props =
        mockTimeline.mock.calls[mockTimeline.mock.calls.length - 1][0];
    return props.store.data.map(d => d.track);
}

describe('TimelineWrapper event type extensions', () => {
    beforeEach(() => {
        mockTimeline.mockClear();
        trackEventConfig.mockClear();
    });

    it("places, splits and renders an extension's track", () => {
        const tracks = renderTracks([IMAGING]);
        const types = tracks.map(t => t.type);

        expect(types.indexOf('IMAGING')).toBe(types.indexOf('SEQUENCING') + 1);
        const ct = tracks.find(t => t.type === 'CT')!;
        expect(ct.renderTooltip).toBe(renderTooltip);
        expect(trackEventConfig).toHaveBeenCalledWith(
            expect.objectContaining({ label: { [SAMPLE]: '1' } }),
            DATA
        );
    });

    it('keeps the position and rows on a GENIE BPC page, whose config replaces the defaults', () => {
        window.history.pushState({}, '', '/patient?studyId=genie_bpc_test');
        try {
            const types = renderTracks([IMAGING]).map(t => t.type);
            expect(types.indexOf('IMAGING')).toBe(
                types.indexOf('SEQUENCING') + 1
            );
            expect(types).toContain('CT');
        } finally {
            window.history.pushState({}, '', '/');
        }
    });

    it('draws the generic track without extensions', () => {
        const tracks = renderTracks();

        expect(tracks.find(t => t.type === 'CT')).toBeUndefined();
        expect(tracks.find(t => t.type === 'IMAGING')!.renderTooltip).toBe(
            undefined
        );
    });
});
