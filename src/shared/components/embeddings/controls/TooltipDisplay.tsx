import * as React from 'react';
import { EmbeddingPoint } from '../EmbeddingTypes';
import { getPatientViewUrl, getSampleViewUrl } from 'shared/api/urls';
import { TooltipDropdown } from './TooltipDropdown';

export interface TooltipFieldValueMaps {
    // Keyed by clinical attribute id (e.g. 'CANCER_TYPE', 'OS_MONTHS').
    clinicalAttributeValueMaps?: Map<string, Map<string, string>>;
    // Keyed by embedding data field name, values keyed by patientId or
    // sampleId depending on the embedding type.
    mapAttributeValueMaps?: Map<string, Map<string, string>>;
    // Keyed by entrez gene id, values keyed by patientId.
    geneValueMaps?: Map<number, Map<string, string>>;
}

export interface TooltipDisplayProps {
    hoveredPoint: EmbeddingPoint | null;
    embeddingType?: 'patients' | 'samples';
    isPinned?: boolean;
    onUnpin?: () => void;
    selectedTooltipFields?: Set<string>;
    colorByLabel?: string;
    // Labels for the fields the user picked from the tooltip fields dropdown
    // (value formats: `clinical_<id>`, `mapattr_<fieldName>`, `gene_<entrezGeneId>`).
    tooltipFieldOptions?: { value: string; label: string }[];
    // Offered in a pinned tooltip to add or remove fields.
    tooltipFieldGroups?: {
        label: string;
        options: { value: string; label: string }[];
    }[];
    onTooltipFieldsChange?: (fields: Set<string>) => void;
    clinicalAttributeValueMaps?: Map<string, Map<string, string>>;
    mapAttributeValueMaps?: Map<string, Map<string, string>>;
    geneValueMaps?: Map<number, Map<string, string>>;
}

// Sized to sit under the fields; the menu opens upward because the tooltip
// is anchored to the bottom of the map.
const FIELD_PICKER_STYLES = {
    container: (base: any) => ({ ...base, width: '260px', marginTop: '6px' }),
    control: (base: any) => ({
        ...base,
        fontSize: '12px',
        minHeight: '28px',
        boxShadow: 'none',
    }),
    menu: (base: any) => ({
        ...base,
        fontSize: '12px',
        color: '#333',
        zIndex: 9999,
    }),
};

const REMOVE_FIELD_BUTTON_STYLE: React.CSSProperties = {
    background: 'none',
    border: 'none',
    color: 'rgba(255,255,255,0.6)',
    cursor: 'pointer',
    padding: '0 0 0 6px',
    fontSize: '12px',
    lineHeight: 1,
};

interface TooltipFieldRow {
    label: string;
    value: string;
    href?: string;
    // The added field this row shows, which its remove button takes away.
    addedField?: string;
}

const CLINICAL_ATTRIBUTE_FIELD_PREFIX = 'clinical_';
const MAP_ATTRIBUTE_FIELD_PREFIX = 'mapattr_';
const GENE_FIELD_PREFIX = 'gene_';

const clinicalAttributeValue = (
    clinicalAttributeId: string,
    point: EmbeddingPoint,
    valueMaps: TooltipFieldValueMaps
): string => {
    // Sample-level points are keyed by uniqueSampleKey; patient-level points carry no uniqueSampleKey, only patientId.
    const key = point.uniqueSampleKey || point.patientId || '';
    return (
        valueMaps.clinicalAttributeValueMaps
            ?.get(clinicalAttributeId)
            ?.get(key) || ''
    );
};

// Resolves the value for a dynamically selected (non-fixed) tooltip field,
// dispatching on its value prefix. Returns '' when there's no data.
const dynamicFieldValue = (
    field: string,
    point: EmbeddingPoint,
    embeddingType: 'patients' | 'samples' | undefined,
    valueMaps: TooltipFieldValueMaps
): string => {
    if (field.startsWith(CLINICAL_ATTRIBUTE_FIELD_PREFIX)) {
        return clinicalAttributeValue(
            field.slice(CLINICAL_ATTRIBUTE_FIELD_PREFIX.length),
            point,
            valueMaps
        );
    }
    if (field.startsWith(MAP_ATTRIBUTE_FIELD_PREFIX)) {
        const key = field.slice(MAP_ATTRIBUTE_FIELD_PREFIX.length);
        const id =
            embeddingType === 'samples' ? point.sampleId : point.patientId;
        return valueMaps.mapAttributeValueMaps?.get(key)?.get(id || '') || '';
    }
    if (field.startsWith(GENE_FIELD_PREFIX)) {
        const entrezGeneId = parseInt(
            field.slice(GENE_FIELD_PREFIX.length),
            10
        );
        return (
            valueMaps.geneValueMaps
                ?.get(entrezGeneId)
                ?.get(point.patientId || '') || ''
        );
    }
    return '';
};

const fieldLabelMap: {
    [key: string]: {
        label: string;
        getValue: (
            point: EmbeddingPoint,
            valueMaps: TooltipFieldValueMaps
        ) => string;
    };
} = {
    patientId: {
        label: 'Patient ID',
        getValue: (point: EmbeddingPoint) => point.patientId || '',
    },
    sampleId: {
        label: 'Sample ID',
        getValue: (point: EmbeddingPoint) => point.sampleId || '',
    },
    position: {
        label: 'Position',
        getValue: (point: EmbeddingPoint) =>
            `(${point.x.toFixed(2)}, ${point.y.toFixed(2)})`,
    },
    category: {
        label: 'Category',
        getValue: (point: EmbeddingPoint) => point.displayLabel || '',
    },
    cancerType: {
        label: 'Cancer Type',
        getValue: (point: EmbeddingPoint, valueMaps: TooltipFieldValueMaps) =>
            clinicalAttributeValue('CANCER_TYPE', point, valueMaps),
    },
    cancerTypeDetailed: {
        label: 'Cancer Type Detailed',
        getValue: (point: EmbeddingPoint, valueMaps: TooltipFieldValueMaps) =>
            clinicalAttributeValue('CANCER_TYPE_DETAILED', point, valueMaps),
    },
    sampleType: {
        label: 'Sample Type',
        getValue: (point: EmbeddingPoint, valueMaps: TooltipFieldValueMaps) =>
            clinicalAttributeValue('SAMPLE_TYPE', point, valueMaps),
    },
};

// Always shown based on embedding type, not user-toggleable.
const FIXED_FIELD_KEYS = [
    'patientId',
    'sampleId',
    'position',
    'category',
    'cancerType',
    'cancerTypeDetailed',
    'sampleType',
];

export const TooltipDisplay: React.FC<TooltipDisplayProps> = ({
    hoveredPoint,
    embeddingType,
    isPinned,
    onUnpin,
    selectedTooltipFields,
    colorByLabel,
    tooltipFieldOptions,
    tooltipFieldGroups,
    onTooltipFieldsChange,
    clinicalAttributeValueMaps,
    mapAttributeValueMaps,
    geneValueMaps,
}) => {
    const [copied, setCopied] = React.useState(false);

    if (!hoveredPoint) return null;

    const valueMaps: TooltipFieldValueMaps = {
        clinicalAttributeValueMaps,
        mapAttributeValueMaps,
        geneValueMaps,
    };

    const isSampleEmbedding = embeddingType === 'samples';
    // Points outside the queried cohort only carry an id and position - no clinical fields exist for them to show.
    const isOutOfCohort = hoveredPoint.isInCohort === false;
    const fixedFieldKeys = isOutOfCohort
        ? [isSampleEmbedding ? 'sampleId' : 'patientId', 'position']
        : [
              'patientId',
              ...(isSampleEmbedding ? ['sampleId'] : []),
              'position',
              'category',
              ...(isSampleEmbedding ? ['sampleType'] : []),
              'cancerType',
              'cancerTypeDetailed',
          ];

    const allFields: TooltipFieldRow[] = [];

    // A pinned tooltip takes clicks, so its case ids become links to the
    // patient and sample pages. The study comes from the point's own sample,
    // which a map spanning several studies needs.
    const caseHref = (field: string, value: string): string | undefined => {
        if (!isPinned || !hoveredPoint.studyId) {
            return undefined;
        }
        if (field === 'patientId') {
            return getPatientViewUrl(hoveredPoint.studyId, value);
        }
        if (field === 'sampleId') {
            return getSampleViewUrl(hoveredPoint.studyId, value);
        }
        return undefined;
    };

    fixedFieldKeys.forEach(field => {
        const def = fieldLabelMap[field];
        if (!def) return;
        const value = def.getValue(hoveredPoint, valueMaps);
        if (value !== '') {
            const label =
                field === 'category' && colorByLabel ? colorByLabel : def.label;
            allFields.push({ label, value, href: caseHref(field, value) });
        }
    });

    if (isOutOfCohort && hoveredPoint.referenceLabel !== undefined) {
        allFields.push({
            label: `${colorByLabel || 'Category'} (reference map)`,
            value: hoveredPoint.referenceLabel,
        });
    }

    // Order dynamically selected fields by type, not by selection order.
    const DYNAMIC_FIELD_PREFIX_ORDER = [
        CLINICAL_ATTRIBUTE_FIELD_PREFIX,
        MAP_ATTRIBUTE_FIELD_PREFIX,
        GENE_FIELD_PREFIX,
    ];
    const orderedSelectedFields = Array.from(selectedTooltipFields || []).sort(
        (a, b) => {
            const priority = (field: string) =>
                DYNAMIC_FIELD_PREFIX_ORDER.findIndex(prefix =>
                    field.startsWith(prefix)
                );
            return priority(a) - priority(b);
        }
    );

    // A pinned tooltip lets the user take added fields away again, so it
    // keeps their rows even without a value, or there'd be nothing to remove.
    const canRemoveFields = !!isPinned && !!onTooltipFieldsChange;
    const removeField = (field: string) => {
        const next = new Set(selectedTooltipFields);
        next.delete(field);
        onTooltipFieldsChange?.(next);
    };

    orderedSelectedFields.forEach(field => {
        if (isOutOfCohort) return;
        if (FIXED_FIELD_KEYS.includes(field)) return;

        const value = dynamicFieldValue(
            field,
            hoveredPoint,
            embeddingType,
            valueMaps
        );
        if (value !== '' || canRemoveFields) {
            const label =
                tooltipFieldOptions?.find(opt => opt.value === field)?.label ||
                field;
            allFields.push({
                label,
                value: value || 'NA',
                addedField: canRemoveFields ? field : undefined,
            });
        }
    });

    // Drop rows that duplicate an earlier one, e.g. "Category" renamed to
    // "Cancer Type Detailed" when that field is also selected separately.
    // The row that stays takes over the dropped row's remove button.
    const seen = new Map<string, TooltipFieldRow>();
    const fields = allFields.filter(f => {
        const key = `${f.label}|${f.value}`;
        const kept = seen.get(key);
        if (kept) {
            kept.addedField = kept.addedField || f.addedField;
            return false;
        }
        seen.set(key, f);
        return true;
    });

    const handleCopy = () => {
        const text = fields.map(f => `${f.label}: ${f.value}`).join('\n');
        navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        });
    };

    return (
        <div
            data-test="embeddings-tooltip"
            style={{
                position: 'absolute',
                zIndex: 1,
                pointerEvents: isPinned ? 'auto' : 'none',
                left: '10px',
                bottom: '10px',
                backgroundColor: 'rgba(0, 0, 0, 0.85)',
                color: 'white',
                padding: '8px 10px',
                borderRadius: '4px',
                fontSize: '12px',
                maxWidth: '420px',
                border: isPinned ? '1px solid rgba(255,255,255,0.4)' : 'none',
            }}
        >
            {isPinned && (
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        marginBottom: '4px',
                        gap: '6px',
                    }}
                >
                    <button
                        onClick={handleCopy}
                        title="Copy to clipboard"
                        style={{
                            background: 'none',
                            border: 'none',
                            color: copied ? '#4caf50' : 'rgba(255,255,255,0.7)',
                            cursor: 'pointer',
                            padding: '0 2px',
                            fontSize: '12px',
                            lineHeight: 1,
                        }}
                    >
                        {copied ? '✓' : '📋'}
                    </button>
                    <button
                        onClick={onUnpin}
                        title="Close"
                        style={{
                            background: 'none',
                            border: 'none',
                            color: 'rgba(255,255,255,0.7)',
                            cursor: 'pointer',
                            padding: '0 2px',
                            fontSize: '12px',
                            lineHeight: 1,
                        }}
                    >
                        ×
                    </button>
                </div>
            )}
            {fields.map((field, i) => (
                <div key={i}>
                    <strong>{field.label}:</strong>{' '}
                    {field.href ? (
                        <a
                            data-test="embeddings-tooltip-case-link"
                            href={field.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{ color: '#80c7ff' }}
                        >
                            {field.value}
                        </a>
                    ) : (
                        field.value
                    )}
                    {field.addedField && (
                        <button
                            data-test="embeddings-tooltip-remove-field"
                            onClick={() => removeField(field.addedField!)}
                            title={`Remove ${field.label} from the tooltip`}
                            style={REMOVE_FIELD_BUTTON_STYLE}
                        >
                            ×
                        </button>
                    )}
                </div>
            ))}
            {onTooltipFieldsChange &&
                tooltipFieldGroups &&
                !isOutOfCohort &&
                (isPinned ? (
                    <div data-test="embeddings-tooltip-field-picker">
                        <TooltipDropdown
                            selectedFields={selectedTooltipFields || new Set()}
                            onSelectionChange={onTooltipFieldsChange}
                            options={tooltipFieldGroups}
                            hideLabel
                            menuPlacement="top"
                            placeholder="Add a field..."
                            selectStyles={FIELD_PICKER_STYLES}
                        />
                    </div>
                ) : (
                    <div
                        style={{
                            marginTop: '4px',
                            color: 'rgba(255,255,255,0.6)',
                            fontSize: '11px',
                            fontStyle: 'italic',
                        }}
                    >
                        Click the point to pin this tooltip
                    </div>
                ))}
        </div>
    );
};
