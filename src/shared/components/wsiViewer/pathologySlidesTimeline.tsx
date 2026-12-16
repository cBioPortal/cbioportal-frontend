import React from 'react';
import { Link } from 'react-router-dom';
import _ from 'lodash';
import {
    formatDate,
    getAttributeValue,
    ITrackEventConfig,
    renderStack,
    renderSuperscript,
    TimelineEvent,
    TimelineTrackSpecification,
} from 'cbioportal-clinical-timeline';
import { ClinicalEvent } from 'cbioportal-ts-api-client';
import {
    buildWsiSampleTimelineMap,
    DAY_ZERO_TOOLTIP,
    formatDaysSinceDiagnosis,
    WsiSampleTimelineMap,
} from 'cbioportal-wsi-viewer';
import { getTextWidth } from 'cbioportal-frontend-commons';
import SampleMarker, {
    MultipleSampleMarker,
} from 'pages/patientView/timeline/SampleMarker';
import {
    getNumberRangeLabel,
    getSortedSampleInfo,
} from 'pages/patientView/timeline/TimelineWrapperUtils';
import { ISampleMetaDeta } from 'pages/patientView/timeline/TimelineWrapper';
import { ClinicalEventTypeExtension } from 'pages/patientView/timeline/clinicalEventTypeExtension';
import { PatientViewPageTabs } from 'pages/patientView/PatientViewPageTabIds';

/*
 * PATHOLOGY SLIDES clinical events: the slides of one procedure day, drawn on
 * the patient timeline as one row per stain. The track reads these event
 * attributes; every one is optional:
 *
 * - SUBTYPE: the stain; it names the stain row ("H&E", "IHC", ...).
 * - SAMPLE_ID: the sequenced sample the slides are linked to, or "Unmatched".
 * - MATCH_LEVEL: how the slides are linked to SAMPLE_ID: BLOCK (cut from the
 *   sequenced block), PART (same part, block not confirmed) or UNMATCHED.
 *   Without it, slides whose SAMPLE_ID is one of the patient's samples are
 *   linked to that sample with no level, and other slides are unmatched.
 * - SPECIMEN: the part the slides come from.
 * - IMAGE_COUNT: the event's slides, all of which the viewer can open; the
 *   portal shows no other slides. At 0 the tooltip has no Open slides link;
 *   without it, no Slides line. TOTAL_IMAGE_COUNT and NON_SERVABLE_IMAGE_COUNT,
 *   from older timeline files, are not shown.
 * - TIMEPOINT_SOURCE: how the procedure day was derived.
 * - LINKOUT: an in-app link to the patient's Pathology Slides tab,
 *   `/patient/wsiHESlides?studyId=...&caseId=...&...`, scoped to the event's
 *   slides. Other links, including ones to another study or patient, are not
 *   followed.
 *
 * Any other attribute is listed after these in the tooltip.
 */

export const PATHOLOGY_SLIDES_EVENT_TYPE = 'PATHOLOGY SLIDES';

/**
 * A PATHOLOGY SLIDES event; only the fields the track reads, satisfied by
 * both a clinical event and a timeline item's event.
 */
export interface PathologySlideEvent {
    attributes: Array<{ key: string; value: string }>;
    startNumberOfDaysSinceDiagnosis?: number;
}

/** Whether a sample ID names one of the patient's samples. */
export type IsPatientSample = (sampleId: string) => boolean;

function findAttribute(event: PathologySlideEvent, key: string) {
    return (event.attributes || []).find(
        attr => attr.key.toUpperCase() === key
    );
}

function attribute(event: PathologySlideEvent, key: string): string {
    return (findAttribute(event, key)?.value || '').trim();
}

/** A non-negative count attribute; undefined when absent or not a count. */
function countAttribute(
    event: PathologySlideEvent,
    key: string
): number | undefined {
    const value = attribute(event, key);
    if (!/^\d+$/.test(value)) {
        return undefined;
    }
    return parseInt(value, 10);
}

const UNMATCHED_LABEL = 'Unmatched';

type StatedMatchLevel = 'BLOCK' | 'PART' | 'UNMATCHED';

/** The event's MATCH_LEVEL; undefined when absent or not a known level. */
function statedMatchLevel(
    event: PathologySlideEvent
): StatedMatchLevel | undefined {
    const level = attribute(event, 'MATCH_LEVEL').toUpperCase();
    return level === 'BLOCK' || level === 'PART' || level === 'UNMATCHED'
        ? level
        : undefined;
}

/**
 * The sequenced sample a PATHOLOGY SLIDES event is linked to: its SAMPLE_ID
 * when MATCH_LEVEL is BLOCK or PART, or, without a MATCH_LEVEL, when
 * SAMPLE_ID is one of the patient's samples. Unset when unmatched.
 */
export function pathologySlideSampleId(
    event: PathologySlideEvent,
    isPatientSample: IsPatientSample
): string | undefined {
    const sampleId = attribute(event, 'SAMPLE_ID');
    if (!sampleId || sampleId.toUpperCase() === 'UNMATCHED') {
        return undefined;
    }
    const level = statedMatchLevel(event);
    if (level === undefined) {
        return isPatientSample(sampleId) ? sampleId : undefined;
    }
    return level === 'UNMATCHED' ? undefined : sampleId;
}

/** The patient's samples, from the timeline's sample metadata. */
export function patientSamplesOf(
    caseMetaData: ISampleMetaDeta
): IsPatientSample {
    return sampleId =>
        Object.prototype.hasOwnProperty.call(caseMetaData.label, sampleId);
}

const SLIDES_TAB_PATH = `/patient/${PatientViewPageTabs.WSIHESlides}`;

/** The patient view whose Pathology Slides tab slide links open. */
export interface PathologySlidesPatient {
    studyId: string;
    patientId: string;
}

/**
 * The event's LINKOUT when it opens this patient's Pathology Slides tab:
 * its studyId and caseId must name the patient. Anything else is not linked.
 */
export function pathologySlideOpenPath(
    event: PathologySlideEvent,
    patient: PathologySlidesPatient
): string | undefined {
    const linkout = attribute(event, 'LINKOUT');
    const prefix = `${SLIDES_TAB_PATH}?`;
    if (!linkout.startsWith(prefix)) {
        return undefined;
    }
    const query = new URLSearchParams(linkout.slice(prefix.length));
    return query.get('studyId') === patient.studyId &&
        query.get('caseId') === patient.patientId
        ? linkout
        : undefined;
}

/** A link to the Pathology Slides tab for one PATHOLOGY SLIDES event. */
export interface PathologySlideOpenLink {
    /** In-app path to the Pathology Slides tab. */
    path: string;
    /**
     * Accessible name of the link, e.g. "Open slides (H&E, P-1-T01)"; it
     * starts with the visible text, "Open slides".
     */
    label: string;
}

/**
 * The event's link to this patient's Pathology Slides tab, or undefined when
 * its LINKOUT does not open that tab or a known zero viewable count leaves
 * nothing to open. Used by the timeline tooltip and the Clinical Data table.
 */
export function pathologySlideOpenLink(
    event: PathologySlideEvent,
    patient: PathologySlidesPatient,
    isPatientSample: IsPatientSample
): PathologySlideOpenLink | undefined {
    if (countAttribute(event, 'IMAGE_COUNT') === 0) {
        return undefined;
    }
    const path = pathologySlideOpenPath(event, patient);
    if (!path) {
        return undefined;
    }
    const stain = attribute(event, 'SUBTYPE');
    const sampleId = pathologySlideSampleId(event, isPatientSample);
    return {
        path,
        label: `Open slides (${[stain, sampleId || UNMATCHED_LABEL]
            .filter(Boolean)
            .join(', ')})`,
    };
}

const MATCH_LABELS: Record<string, { text: string; note: string }> = {
    BLOCK: {
        text: 'Block',
        note:
            'The slide was cut from the same tissue block that was sequenced for this sample.',
    },
    PART: {
        text: 'Part',
        note:
            'The slide comes from the same part as the sequenced sample; the sequenced block is not confirmed.',
    },
};

const UNMATCHED_SAMPLE_TEXT = 'Unmatched (not linked to a sequenced sample)';

/**
 * Procedure offset from sequencing in the timeline's date format, e.g.
 * "1 month, 12 days before sequencing (d+962)". Empty when the sequencing
 * day is unknown.
 */
function sequencingRelation(
    procedureDays: number,
    sequencingDays: number | undefined
): string {
    if (sequencingDays == null) {
        return '';
    }
    const day = formatDaysSinceDiagnosis(sequencingDays);
    const delta = sequencingDays - procedureDays;
    if (delta === 0) {
        return `same day as sequencing (${day})`;
    }
    return `${formatDate(Math.abs(delta))} ${
        delta > 0 ? 'before' : 'after'
    } sequencing (${day})`;
}

/** One labelled line of the timeline tooltip for a PATHOLOGY SLIDES event. */
export interface PathologySlideTooltipLine {
    label: string;
    value: string;
    /** Explanation shown under the value. */
    note?: string;
}

export interface PathologySlideTooltipContent {
    title: string;
    /** The slide lines, then the event's other attributes. */
    lines: PathologySlideTooltipLine[];
    /** Explanation of the day notation, when a day is shown. */
    footnote?: string;
    /** Link to the Pathology Slides tab; unset when not linked. */
    open?: PathologySlideOpenLink;
}

/** Attributes the timeline styles events with, never listed. */
const STYLE_ATTRIBUTE_KEYS = ['STYLE_COLOR', 'STYLE_SHAPE'];

/** The event's slide count; undefined without IMAGE_COUNT. */
function slideCountLine(
    event: PathologySlideEvent
): { line?: PathologySlideTooltipLine; keys: string[] } {
    // Older timeline files also count slides the viewer can't open.
    const keys = [
        'IMAGE_COUNT',
        'TOTAL_IMAGE_COUNT',
        'NON_SERVABLE_IMAGE_COUNT',
    ];
    const viewable = countAttribute(event, 'IMAGE_COUNT');
    return viewable === undefined
        ? { line: undefined, keys }
        : { line: { label: 'Slides', value: String(viewable) }, keys };
}

/**
 * Timeline tooltip content for one PATHOLOGY SLIDES event, e.g.
 * "Pathology slides · H&E · Part-matched" followed by Sample, Procedure,
 * Part and Slides lines, then the event's other attributes.
 */
export function buildPathologySlideTooltipContent(
    event: PathologySlideEvent,
    sampleTimelines: WsiSampleTimelineMap,
    isPatientSample: IsPatientSample,
    patient: PathologySlidesPatient
): PathologySlideTooltipContent {
    const sampleId = pathologySlideSampleId(event, isPatientSample);
    const match = sampleId
        ? MATCH_LABELS[statedMatchLevel(event) || '']
        : undefined;
    const stain = attribute(event, 'SUBTYPE');
    const title = [
        'Pathology slides',
        stain,
        match ? `${match.text}-matched` : sampleId ? '' : UNMATCHED_LABEL,
    ]
        .filter(Boolean)
        .join(' · ');

    const shownKeys = [
        'SAMPLE_ID',
        'SUBTYPE',
        'MATCH_LEVEL',
        'LINKOUT',
        ...STYLE_ATTRIBUTE_KEYS,
    ];
    const lines: PathologySlideTooltipLine[] = [
        {
            label: 'Sample',
            value: sampleId || UNMATCHED_SAMPLE_TEXT,
            note: match?.note,
        },
    ];
    let footnote: string | undefined;
    const days = event.startNumberOfDaysSinceDiagnosis;
    if (typeof days === 'number' && Number.isFinite(days)) {
        const relation = sequencingRelation(
            days,
            sampleId ? sampleTimelines.get(sampleId)?.sequencingDays : undefined
        );
        // The timeline's date format, as on its other events, then the day.
        const procedure = `${formatDate(days)} (${formatDaysSinceDiagnosis(
            days
        )})`;
        lines.push({
            label: 'Procedure',
            value: relation ? `${procedure} — ${relation}` : procedure,
            note: attribute(event, 'TIMEPOINT_SOURCE') || undefined,
        });
        shownKeys.push('TIMEPOINT_SOURCE');
        footnote = DAY_ZERO_TOOLTIP;
    }
    const specimen = attribute(event, 'SPECIMEN');
    if (specimen) {
        lines.push({ label: 'Part', value: specimen });
        shownKeys.push('SPECIMEN');
    }
    const counts = slideCountLine(event);
    if (counts.line) {
        lines.push(counts.line);
    }
    shownKeys.push(...counts.keys);
    (event.attributes || []).forEach(attr => {
        const key = attr.key.toUpperCase();
        const value = (attr.value || '').trim();
        if (value && !shownKeys.includes(key)) {
            lines.push({ label: attr.key.replace(/_/g, ' '), value });
        }
    });

    return {
        title,
        lines,
        footnote,
        open: pathologySlideOpenLink(event, patient, isPatientSample),
    };
}

export interface PathologySlideMarkerSample {
    sampleId: string;
    color: string;
    label: string;
}

/**
 * The patient sample a PATHOLOGY SLIDES event is matched to, with its
 * SampleManager color and number, or null when the event is unmatched or
 * names a sample outside this patient view.
 */
export function pathologySlideMarkerSample(
    event: PathologySlideEvent,
    caseMetaData: ISampleMetaDeta
): PathologySlideMarkerSample | null {
    const sampleId = pathologySlideSampleId(
        event,
        patientSamplesOf(caseMetaData)
    );
    const label = sampleId ? caseMetaData.label[sampleId] : undefined;
    if (!sampleId || !label) {
        return null;
    }
    return {
        sampleId,
        color: caseMetaData.color[sampleId] || '#333333',
        label,
    };
}

/** Fill of the marker for slides not linked to a sequenced sample. */
export const UNMATCHED_MARKER_COLOR = '#999999';

const SAMPLE_MARKER_RADIUS = 7;

/**
 * How a group of simultaneous PATHOLOGY SLIDES events is drawn:
 * - "sample": every event belongs to one sample; its numbered marker.
 * - "samples": events from several samples (unmatched ones add no number);
 *   the multi-sample marker with each sample listed once.
 * - "unmatched": no event belongs to a patient sample; a grey marker.
 * `count` is the number of events, shown as a superscript when above one.
 */
export type PathologySlideGroupMarker = { count: number } & (
    | { kind: 'sample'; sample: PathologySlideMarkerSample }
    | { kind: 'samples'; samples: PathologySlideMarkerSample[] }
    | { kind: 'unmatched' }
);

export function pathologySlideGroupMarker(
    events: PathologySlideEvent[],
    caseMetaData: ISampleMetaDeta
): PathologySlideGroupMarker {
    const count = events.length;
    const markerSamples = events.map(e =>
        pathologySlideMarkerSample(e, caseMetaData)
    );
    const samples = _.uniqBy(
        markerSamples.filter(
            (s): s is PathologySlideMarkerSample => s !== null
        ),
        s => s.sampleId
    );
    if (samples.length === 0) {
        return { kind: 'unmatched', count };
    }
    if (samples.length === 1 && !markerSamples.includes(null)) {
        return { kind: 'sample', sample: samples[0], count };
    }
    return { kind: 'samples', samples, count };
}

/** Superscript event count placed just right of a marker's top edge. */
function countSuperscript(count: number, y: number, markerHalfWidth: number) {
    return (
        <g transform={`translate(${markerHalfWidth - 3} 0)`}>
            {renderSuperscript(count, y)}
        </g>
    );
}

export function renderPathologySlideGroupMarker(
    marker: PathologySlideGroupMarker,
    y: number
): JSX.Element {
    let shape: JSX.Element;
    let halfWidth: number;
    switch (marker.kind) {
        case 'sample':
            shape = (
                <SampleMarker
                    color={marker.sample.color}
                    label={marker.sample.label}
                    y={y}
                />
            );
            halfWidth = SAMPLE_MARKER_RADIUS;
            break;
        case 'samples': {
            const colors = marker.samples.map(s => s.color);
            const labels = marker.samples.map(s => s.label);
            // Same width as MultipleSampleMarker's pill.
            const label = getNumberRangeLabel(
                getSortedSampleInfo(colors, labels).map(p => p.label)
            );
            halfWidth = Math.ceil(getTextWidth(label, 'Arial', '10px')) / 2 + 4;
            shape = (
                <MultipleSampleMarker colors={colors} labels={labels} y={y} />
            );
            break;
        }
        default:
            if (marker.count > 1) {
                shape = renderStack(
                    _.times(marker.count, () => UNMATCHED_MARKER_COLOR),
                    y
                );
                halfWidth = 4.5;
            } else {
                shape = (
                    <circle
                        cx="0"
                        cy={y}
                        r={SAMPLE_MARKER_RADIUS}
                        fill={UNMATCHED_MARKER_COLOR}
                    />
                );
                halfWidth = SAMPLE_MARKER_RADIUS;
            }
    }
    return (
        <g>
            {shape}
            {marker.count > 1 && countSuperscript(marker.count, y, halfWidth)}
        </g>
    );
}

const NOTE_STYLE: React.CSSProperties = { maxWidth: 320 };

export const PathologySlideTooltip: React.FunctionComponent<{
    event: PathologySlideEvent;
    sampleTimelines: WsiSampleTimelineMap;
    isPatientSample: IsPatientSample;
    patient: PathologySlidesPatient;
}> = function({ event, sampleTimelines, isPatientSample, patient }) {
    const content = buildPathologySlideTooltipContent(
        event,
        sampleTimelines,
        isPatientSample,
        patient
    );
    return (
        <div data-test="pathology-slide-tooltip">
            <strong>{content.title}</strong>
            <table style={{ marginTop: 5 }}>
                <tbody>
                    {content.lines.map((line, i) => (
                        <tr key={i}>
                            <th
                                scope="row"
                                style={{
                                    paddingRight: 10,
                                    verticalAlign: 'top',
                                }}
                            >
                                {line.label}
                            </th>
                            <td>
                                {line.value}
                                {line.note && (
                                    <div
                                        className="text-muted small"
                                        style={NOTE_STYLE}
                                    >
                                        {line.note}
                                    </div>
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {content.footnote && (
                <div
                    className="text-muted small"
                    style={{ ...NOTE_STYLE, marginTop: 5 }}
                >
                    {content.footnote}
                </div>
            )}
            {content.open && (
                <div style={{ marginTop: 5 }}>
                    <Link
                        to={content.open.path}
                        className="btn btn-default btn-xs"
                        aria-label={content.open.label}
                    >
                        Open slides
                    </Link>
                </div>
            )}
        </div>
    );
};

/** Stain rows first, in this order; any other stain follows alphabetically. */
const STAIN_TRACK_ORDER = ['H&E', 'IHC'];

function stainTrackRank(type: string): [number, string] {
    const index = STAIN_TRACK_ORDER.indexOf(type);
    if (index >= 0) {
        return [index, ''];
    }
    // Unknown and the timeline's "Other" catch-all go last.
    const isCatchAll = /^(unknown|other)$/i.test(type);
    return [STAIN_TRACK_ORDER.length + (isCatchAll ? 1 : 0), type];
}

/** Orders the stain rows under the PATHOLOGY SLIDES track: H&E, IHC, others. */
export function sortPathologyStainTracks(
    tracks: TimelineTrackSpecification[]
): TimelineTrackSpecification[] {
    return _.sortBy(tracks, [
        t => stainTrackRank(t.type)[0],
        t => stainTrackRank(t.type)[1],
    ]);
}

/**
 * PATHOLOGY SLIDES track, split into one row per stain (SUBTYPE) by the
 * timeline's track structure. Events are drawn with the SampleManager's
 * numbered, colored sample markers (see pathologySlideGroupMarker), with a
 * count when several share a day. Tooltips link to `patient`'s Pathology
 * Slides tab.
 */
export function pathologySlidesTrackConfig(
    caseMetaData: ISampleMetaDeta,
    clinicalEvents: ClinicalEvent[] | undefined,
    patient: PathologySlidesPatient
): ITrackEventConfig {
    return {
        trackTypeMatch: new RegExp(`^${PATHOLOGY_SLIDES_EVENT_TYPE}$`, 'i'),
        configureTrack: (root: TimelineTrackSpecification) => {
            const sampleTimelines = buildWsiSampleTimelineMap(clinicalEvents);
            const isPatientSample = patientSamplesOf(caseMetaData);
            const markerSample = (e: TimelineEvent) =>
                pathologySlideMarkerSample(e.event, caseMetaData);

            // Stain rows are child tracks whose type is the stain, so the
            // renderers are set on every track of the subtree.
            const configure = (cat: TimelineTrackSpecification) => {
                cat.eventColorGetter = e =>
                    markerSample(e)?.color || UNMATCHED_MARKER_COLOR;

                cat.sortSimultaneousEvents = (events: TimelineEvent[]) =>
                    _.sortBy<TimelineEvent>(events, [
                        (e: TimelineEvent) => {
                            const label = parseInt(
                                markerSample(e)?.label || '',
                                10
                            );
                            return isNaN(label)
                                ? Number.POSITIVE_INFINITY
                                : label;
                        },
                        (e: TimelineEvent) =>
                            getAttributeValue('SUBTYPE', e) || '',
                    ]);

                cat.renderEvents = (events: TimelineEvent[], y: number) =>
                    renderPathologySlideGroupMarker(
                        pathologySlideGroupMarker(
                            events.map(e => e.event),
                            caseMetaData
                        ),
                        y
                    );

                cat.renderTooltip = (e: TimelineEvent) => (
                    <PathologySlideTooltip
                        event={e.event}
                        sampleTimelines={sampleTimelines}
                        isPatientSample={isPatientSample}
                        patient={patient}
                    />
                );

                if (cat.tracks && cat.tracks.length) {
                    cat.tracks = sortPathologyStainTracks(cat.tracks);
                    cat.tracks.forEach(configure);
                }
            };
            configure(root);
        },
    };
}

/** A PATHOLOGY SLIDES row's LINKOUT cell: "Open slides" when it links. */
function renderPathologySlidesTableCell(
    column: string,
    row: string[],
    header: string[],
    patient: PathologySlidesPatient,
    isPatientSample: IsPatientSample
): JSX.Element | undefined {
    if (column.toUpperCase() !== 'LINKOUT') {
        return undefined;
    }
    const link = pathologySlideOpenLink(
        { attributes: header.map((key, i) => ({ key, value: row[i] })) },
        patient,
        isPatientSample
    );
    return link ? (
        <Link to={link.path} aria-label={link.label}>
            Open slides
        </Link>
    ) : (
        undefined
    );
}

/**
 * How the patient view draws PATHOLOGY SLIDES events when it shows the
 * patient's Pathology Slides tab: the timeline track (after Sequencing, one
 * row per stain, see pathologySlidesTrackConfig) and the Clinical Data
 * table's LINKOUT as an "Open slides" link. Without the tab the events keep
 * the generic track and table.
 */
export function pathologySlidesEventTypeExtension(
    patient: PathologySlidesPatient,
    sampleIds: string[]
): ClinicalEventTypeExtension {
    const isPatientSample: IsPatientSample = sampleId =>
        sampleIds.includes(sampleId);
    return {
        eventType: PATHOLOGY_SLIDES_EVENT_TYPE,
        sortOrder: { label: 'Pathology Slides', after: 'Sequencing' },
        trackStructure: ['SUBTYPE'],
        trackEventConfig: (caseMetaData, events) =>
            pathologySlidesTrackConfig(caseMetaData, events, patient),
        renderTableCell: (column, row, header) =>
            renderPathologySlidesTableCell(
                column,
                row,
                header,
                patient,
                isPatientSample
            ),
    };
}
