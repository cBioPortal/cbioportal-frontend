/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { ClinicalEvent } from 'cbioportal-ts-api-client';
import ClinicalEventsTables from './ClinicalEventsTables';
import { ClinicalEventTypeExtension } from './clinicalEventTypeExtension';

jest.mock('config/config', () => ({
    getServerConfig: () => ({ skin_hide_download_controls: 'show' }),
}));

function event(eventType: string, note: string): ClinicalEvent {
    return ({
        eventType,
        patientId: 'P-1',
        startNumberOfDaysSinceDiagnosis: 10,
        attributes: [{ key: 'NOTE', value: note }],
    } as unknown) as ClinicalEvent;
}

const EXTENSION: ClinicalEventTypeExtension = {
    eventType: 'Imaging',
    renderTableCell: (column, row, header) =>
        column === 'NOTE' ? (
            <em>{row[header.indexOf('NOTE')].toUpperCase()}</em>
        ) : (
            undefined
        ),
};

describe('ClinicalEventsTables', () => {
    it("renders an extension's cells for its event type only", () => {
        render(
            <ClinicalEventsTables
                clinicalEvents={[
                    event('IMAGING', 'scan'),
                    event('TREATMENT', 'dose'),
                ]}
                eventTypeExtensions={[EXTENSION]}
            />
        );

        expect(screen.getByText('SCAN').tagName).toBe('EM');
        expect(screen.getByText('dose').tagName).toBe('SPAN');
    });

    it('keeps the generic cells without extensions', () => {
        render(
            <ClinicalEventsTables clinicalEvents={[event('IMAGING', 'scan')]} />
        );

        expect(screen.getByText('scan').tagName).toBe('SPAN');
    });
});
