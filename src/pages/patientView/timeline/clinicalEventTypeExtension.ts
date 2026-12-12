import { ITrackEventConfig } from 'cbioportal-clinical-timeline';
import { ClinicalEvent } from 'cbioportal-ts-api-client';
import { ISampleMetaDeta } from './TimelineWrapper';

/**
 * How the patient view draws one clinical event type beyond its generic
 * rendering, supplied by the feature that owns the type. The timeline and the
 * Clinical Data tab apply what they are given; types without an extension
 * keep the generic track and table.
 */
export interface ClinicalEventTypeExtension {
    /** The event type, matched without regard to case. */
    eventType: string;
    /** Timeline track label, placed in the track order after `after`. */
    sortOrder?: { label: string; after: string };
    /** Attributes that split the timeline track into child rows. */
    trackStructure?: string[];
    /** Renderers for the timeline track, given all the patient's events. */
    trackEventConfig?: (
        caseMetaData: ISampleMetaDeta,
        events: ClinicalEvent[]
    ) => ITrackEventConfig;
    /**
     * A cell of the type's Clinical Data table, from the row read with its
     * header; undefined keeps the generic text.
     */
    renderTableCell?: (
        column: string,
        row: string[],
        header: string[]
    ) => JSX.Element | undefined;
}

/** The extension for an event type, if any. */
export function extensionFor(
    extensions: ClinicalEventTypeExtension[] | undefined,
    eventType: string
): ClinicalEventTypeExtension | undefined {
    return (extensions || []).find(
        e => e.eventType.toUpperCase() === eventType.toUpperCase()
    );
}
