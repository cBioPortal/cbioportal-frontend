import * as React from 'react';
import {
    ClinicalAttribute,
    ClinicalData,
    ClinicalDataMultiStudyFilter,
} from 'cbioportal-ts-api-client';
import { createPromiseCache, WsiClinicalRow } from 'cbioportal-wsi-viewer';
import { getServerConfig } from 'config/config';
import { getClient } from 'shared/api/cbioportalClientInstance';
import { clean } from 'pages/patientView/clinicalInformation/lib/clinicalAttributesUtil.js';
import {
    clinicalAttributeComparator,
    getPriorityByClinicalAttribute,
} from 'pages/studyView/StudyViewUtils';

/** A patient's clinical data, as the patient view has already loaded it. */
export interface WsiPatientClinicalData {
    /** The study's clinical attributes. */
    attributes: ReadonlyArray<ClinicalAttribute>;
    patientData: ReadonlyArray<ClinicalData>;
    /** Data of every sample of the patient. */
    sampleData: ReadonlyArray<ClinicalData>;
}

/**
 * Attributes left out of the Clinical section: sequencing QC and
 * administrative fields that say nothing about the patient or the tissue on
 * the slide, PATH_SLIDE_EXISTS, which the viewer itself already answers,
 * and the molecular summary the Molecular section already shows.
 */
const WSI_CLINICAL_EXCLUDED_ATTRIBUTE_IDS: ReadonlySet<string> = new Set([
    'GENE_PANEL',
    'INSTITUTE',
    'OTHER_PATIENT_ID',
    'PATH_SLIDE_EXISTS',
    'SAMPLE_COVERAGE',
    'SOMATIC_STATUS',
    // Shown in the sidebar's Molecular section.
    'METASTATIC_SITE',
    'MSI_SCORE',
    'MSI_TYPE',
    'TMB_NONSYNONYMOUS',
    'TUMOR_PURITY',
]);

/** Consent flags, e.g. PARTA_CONSENTED_12_245. */
const CONSENT_ATTRIBUTE = /CONSENTED/i;

/**
 * Whole-slide image counts, e.g. WSI_PATIENT_SLIDE_COUNT: the viewer already
 * lists the patient's slides.
 */
const WSI_SLIDE_COUNT_ATTRIBUTE = /^WSI_\w*SLIDE_COUNT$/;

function isExcludedClinicalAttribute(attributeId: string): boolean {
    return (
        WSI_CLINICAL_EXCLUDED_ATTRIBUTE_IDS.has(attributeId) ||
        CONSENT_ATTRIBUTE.test(attributeId) ||
        WSI_SLIDE_COUNT_ATTRIBUTE.test(attributeId)
    );
}

function cleanedValuesByEntity(
    clinicalData: ReadonlyArray<ClinicalData>,
    entityId: (datum: ClinicalData) => string
): Map<string, Record<string, string>> {
    const raw = new Map<string, Record<string, string>>();
    for (const datum of clinicalData) {
        if (datum.value == null) continue;
        const id = entityId(datum);
        const values = raw.get(id) || {};
        values[datum.clinicalAttributeId] = String(datum.value).trim();
        raw.set(id, values);
    }
    const cleaned = new Map<string, Record<string, string>>();
    raw.forEach((values, id) =>
        cleaned.set(id, clean(values) as Record<string, string>)
    );
    return cleaned;
}

/** A patient's clinical values with null-like values removed. */
interface CleanedClinicalValues {
    patient: Record<string, string>;
    bySample: Map<string, Record<string, string>>;
}

function cleanClinicalValues(
    patientData: ReadonlyArray<ClinicalData>,
    sampleData: ReadonlyArray<ClinicalData>
): CleanedClinicalValues {
    return {
        patient: cleanedValuesByEntity(patientData, () => '').get('') || {},
        bySample: cleanedValuesByEntity(sampleData, datum => datum.sampleId),
    };
}

/**
 * The study's clinical attributes that have a value for this patient, with
 * the frontend priority overrides applied, highest priority first. Leaves out
 * hidden attributes (priority below 0), the WSI_CLINICAL_EXCLUDED_ATTRIBUTE_IDS
 * and consent flags. Null-like values ("Not Available", "unknown", ...) count
 * as missing.
 */
function populatedWsiClinicalAttributes(
    attributes: ReadonlyArray<ClinicalAttribute>,
    values: CleanedClinicalValues
): ClinicalAttribute[] {
    const sampleValues = Array.from(values.bySample.values());
    const hasValue = (attribute: ClinicalAttribute) => {
        const id = attribute.clinicalAttributeId;
        return attribute.patientAttribute
            ? values.patient[id] !== undefined
            : sampleValues.some(sample => sample[id] !== undefined);
    };
    return attributes
        .map(attribute => ({
            ...attribute,
            priority: getPriorityByClinicalAttribute(attribute).toString(),
        }))
        .filter(attribute => (parseInt(attribute.priority) || 0) >= 0)
        .filter(
            attribute =>
                !isExcludedClinicalAttribute(attribute.clinicalAttributeId)
        )
        .filter(hasValue)
        .sort(clinicalAttributeComparator);
}

/**
 * Splits the populated attributes into the default ones, as the study view
 * picks its default charts and Clinical Data columns (priority above 0, at
 * most `limit`), and the rest, for "Show more".
 */
function splitWsiClinicalAttributes(
    attributes: ReadonlyArray<ClinicalAttribute>,
    values: CleanedClinicalValues,
    limit: number
): { shown: ClinicalAttribute[]; more: ClinicalAttribute[] } {
    const populated = populatedWsiClinicalAttributes(attributes, values);
    const shown = populated
        .filter(attribute => (parseInt(attribute.priority) || 0) > 0)
        .slice(0, limit);
    return {
        shown,
        more: populated.filter(attribute => !shown.includes(attribute)),
    };
}

/**
 * The study's default clinical attributes that have a value for this
 * patient, as the study view picks its default charts and Clinical Data
 * columns: priority above 0 (with the frontend priority overrides), highest
 * priority first, at most `studyview_clinical_attribute_chart_count`,
 * without the WSI_CLINICAL_EXCLUDED_ATTRIBUTE_IDS and consent flags.
 * Null-like values ("Not Available", "unknown", ...) count as missing.
 */
export function selectWsiClinicalAttributes(
    attributes: ReadonlyArray<ClinicalAttribute>,
    patientData: ReadonlyArray<ClinicalData>,
    sampleData: ReadonlyArray<ClinicalData>,
    limit: number = getServerConfig().studyview_clinical_attribute_chart_count
): ClinicalAttribute[] {
    return splitWsiClinicalAttributes(
        attributes,
        cleanClinicalValues(patientData, sampleData),
        limit
    ).shown;
}

/**
 * The patient's other populated attributes, for "Show more": those past the
 * chart count and those the study does not show by default (priority 0),
 * highest priority first, then by name.
 */
export function selectWsiMoreClinicalAttributes(
    attributes: ReadonlyArray<ClinicalAttribute>,
    patientData: ReadonlyArray<ClinicalData>,
    sampleData: ReadonlyArray<ClinicalData>,
    limit: number = getServerConfig().studyview_clinical_attribute_chart_count
): ClinicalAttribute[] {
    return splitWsiClinicalAttributes(
        attributes,
        cleanClinicalValues(patientData, sampleData),
        limit
    ).more;
}

function clinicalRowsFor(
    attributes: ReadonlyArray<ClinicalAttribute>,
    values: CleanedClinicalValues
): WsiClinicalRow[] {
    const rows: WsiClinicalRow[] = [];
    for (const attribute of attributes) {
        const id = attribute.clinicalAttributeId;
        const labelTip =
            attribute.description &&
            attribute.description !== attribute.displayName
                ? attribute.description
                : undefined;
        const row = (value: string, sampleId?: string): WsiClinicalRow => ({
            label: attribute.displayName,
            value,
            ...(labelTip ? { labelTip } : {}),
            ...(sampleId ? { sampleId } : {}),
        });
        if (attribute.patientAttribute) {
            if (values.patient[id] !== undefined) {
                rows.push(row(values.patient[id]));
            }
        } else {
            values.bySample.forEach((sample, sampleId) => {
                if (sample[id] !== undefined) {
                    rows.push(row(sample[id], sampleId));
                }
            });
        }
    }
    return rows;
}

/**
 * Sidebar rows for the selected attributes, in their order. Patient
 * attributes give one row; sample attributes one row per sample with a
 * value, tagged with its sample ID. Null-like values ("Not Available",
 * "unknown", ...) are dropped as in the patient header.
 */
export function buildWsiClinicalRows(
    attributes: ReadonlyArray<ClinicalAttribute>,
    patientData: ReadonlyArray<ClinicalData>,
    sampleData: ReadonlyArray<ClinicalData>
): WsiClinicalRow[] {
    return clinicalRowsFor(
        attributes,
        cleanClinicalValues(patientData, sampleData)
    );
}

/**
 * Sidebar rows for the patient's default, populated attributes, followed by
 * the rows of their other populated attributes, marked `more`.
 */
export function buildWsiPatientClinicalRows({
    attributes,
    patientData,
    sampleData,
}: WsiPatientClinicalData): WsiClinicalRow[] {
    const values = cleanClinicalValues(patientData, sampleData);
    const { shown, more } = splitWsiClinicalAttributes(
        attributes,
        values,
        getServerConfig().studyview_clinical_attribute_chart_count
    );
    return [
        ...clinicalRowsFor(shown, values),
        ...clinicalRowsFor(more, values).map(row => ({ ...row, more: true })),
    ];
}

/** The patient's sidebar rows and the sample data they were built from. */
export interface WsiClinicalState {
    rows: WsiClinicalRow[];
    sampleData: ReadonlyArray<ClinicalData>;
}

function buildWsiClinicalState(
    clinicalData: WsiPatientClinicalData
): WsiClinicalState {
    return {
        rows: buildWsiPatientClinicalRows(clinicalData),
        sampleData: clinicalData.sampleData,
    };
}

// A failed request is retried the next time it is needed.
const clinicalRowsRequests = createPromiseCache<WsiClinicalState>();

function fetchWsiClinicalState(
    studyId: string,
    patientId: string
): Promise<WsiClinicalState> {
    return clinicalRowsRequests.get(
        `${studyId}\u0000${patientId}`,
        async () => {
            const [attributes, patientData, samples] = await Promise.all([
                getClient().getAllClinicalAttributesInStudyUsingGET({
                    studyId,
                }),
                getClient().getAllClinicalDataOfPatientInStudyUsingGET({
                    studyId,
                    patientId,
                }),
                getClient().getAllSamplesOfPatientInStudyUsingGET({
                    studyId,
                    patientId,
                }),
            ]);
            const sampleData =
                samples.length > 0
                    ? await getClient().fetchClinicalDataUsingPOST({
                          clinicalDataType: 'SAMPLE',
                          clinicalDataMultiStudyFilter: {
                              identifiers: samples.map(sample => ({
                                  studyId,
                                  entityId: sample.sampleId,
                              })),
                          } as ClinicalDataMultiStudyFilter,
                      })
                    : [];
            return buildWsiClinicalState({
                attributes,
                patientData,
                sampleData,
            });
        }
    );
}

export function clearWsiClinicalRowsCache(): void {
    clinicalRowsRequests.clear();
}

/**
 * The patient's Clinical rows and sample data: undefined while loading, null
 * after the request here failed. They come from `clinicalData` when the host
 * has loaded it (`null` while it is still loading); when it is unset the
 * patient's data is fetched here.
 */
export function useWsiClinicalData(
    studyId: string,
    patientId: string,
    clinicalData?: WsiPatientClinicalData | null
): WsiClinicalState | null | undefined {
    const [state, setState] = React.useState<{
        key: string;
        clinical: WsiClinicalState | null;
    }>();
    const key = `${studyId}\u0000${patientId}`;
    const hostLoads = clinicalData !== undefined;
    const hostState = React.useMemo(
        () => (clinicalData ? buildWsiClinicalState(clinicalData) : undefined),
        [
            clinicalData?.attributes,
            clinicalData?.patientData,
            clinicalData?.sampleData,
        ]
    );

    React.useEffect(() => {
        if (hostLoads || !studyId || !patientId) return;
        let cancelled = false;
        fetchWsiClinicalState(studyId, patientId).then(
            clinical => {
                if (!cancelled) setState({ key, clinical });
            },
            error => {
                console.error(
                    '[WSI] patient clinical data fetch failed',
                    error
                );
                if (!cancelled) setState({ key, clinical: null });
            }
        );
        return () => {
            cancelled = true;
        };
    }, [key, hostLoads]);

    if (hostLoads) return hostState;
    return state?.key === key ? state.clinical : undefined;
}

/**
 * The patient's Clinical rows; undefined while loading or after a failed
 * request, which hides the section. See `useWsiClinicalData`.
 */
export function useWsiClinicalRows(
    studyId: string,
    patientId: string,
    clinicalData?: WsiPatientClinicalData | null
): WsiClinicalRow[] | undefined {
    return useWsiClinicalData(studyId, patientId, clinicalData)?.rows;
}
