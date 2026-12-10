// Curated gene lists keyed by cancer type, offered in the mRNA tab's gene
// list picker for each CANCER_TYPE present in the patient's samples.
//
// Portals configure these with the frontend config property
// `skin_patient_view_mrna_cancer_type_gene_lists_json`: a JSON array of
// ICancerTypeGeneListConfig objects, e.g.
//
//   [
//     {
//       "cancerTypes": ["Breast Cancer"],
//       "label": "Breast cancer genes",
//       "description": "Genes commonly reviewed in breast cancer",
//       "genes": ["ESR1", "PGR", "ERBB2", "GATA3", "FOXA1"]
//     }
//   ]
//
// `cancerTypes` is matched case-insensitively against the samples'
// CANCER_TYPE values; one entry may cover several cancer types, and a cancer
// type may have several entries. When the property is unset or empty, the
// built-in DEFAULT_CANCER_TYPE_GENE_LISTS are used; set it to "[]" to offer no
// cancer-type lists at all.

import _ from 'lodash';
import { getServerConfig } from 'config/config';

export interface ICancerTypeGeneListConfig {
    cancerTypes: string[];
    genes: string[];
    // Defaults to "<cancer type> genes".
    label?: string;
    description?: string;
}

export interface ICancerTypeGeneList {
    id: string;
    cancerType: string;
    label: string;
    genes: string[];
    description?: string;
}

// Placeholder lists until portals configure their own.
export const DEFAULT_CANCER_TYPE_GENE_LISTS: ICancerTypeGeneListConfig[] = [
    {
        cancerTypes: ['Breast Cancer'],
        genes: [
            'ESR1',
            'PGR',
            'ERBB2',
            'GATA3',
            'FOXA1',
            'MKI67',
            'CCND1',
            'KRT5',
            'KRT14',
            'AR',
            'TFF1',
            'XBP1',
        ],
    },
    {
        cancerTypes: ['Non-Small Cell Lung Cancer'],
        genes: [
            'EGFR',
            'ALK',
            'ROS1',
            'MET',
            'ERBB2',
            'NKX2-1',
            'NAPSA',
            'SFTPC',
            'CD274',
            'TP63',
            'KRT5',
        ],
    },
    {
        cancerTypes: ['Colorectal Cancer'],
        genes: [
            'CDX2',
            'VIL1',
            'SATB2',
            'LGR5',
            'MYC',
            'EGFR',
            'ERBB2',
            'CEACAM5',
            'MLH1',
            'MSH2',
            'MSH6',
            'PMS2',
        ],
    },
    {
        cancerTypes: ['Prostate Cancer'],
        genes: [
            'AR',
            'KLK3',
            'FOLH1',
            'NKX3-1',
            'TMPRSS2',
            'ERG',
            'SYP',
            'CHGA',
        ],
    },
    {
        cancerTypes: ['Melanoma', 'Cutaneous Melanoma'],
        genes: [
            'MITF',
            'PMEL',
            'MLANA',
            'TYR',
            'SOX10',
            'CD274',
            'PDCD1LG2',
            'KIT',
        ],
    },
    {
        cancerTypes: ['Glioma'],
        genes: [
            'EGFR',
            'PDGFRA',
            'OLIG2',
            'SOX2',
            'GFAP',
            'MGMT',
            'IDH1',
            'CDK4',
            'MDM2',
        ],
    },
    {
        cancerTypes: ['Ovarian Cancer'],
        genes: [
            'PAX8',
            'WT1',
            'MUC16',
            'FOLR1',
            'MSLN',
            'CCNE1',
            'BRCA1',
            'ESR1',
        ],
    },
    {
        cancerTypes: ['Pancreatic Cancer'],
        genes: [
            'KRT19',
            'MSLN',
            'CLDN18',
            'MUC1',
            'GATA6',
            'S100P',
            'CEACAM5',
            'TACSTD2',
        ],
    },
    {
        cancerTypes: ['Bladder Cancer'],
        genes: [
            'GATA3',
            'KRT5',
            'KRT20',
            'UPK1B',
            'FGFR3',
            'ERBB2',
            'NECTIN4',
            'TACSTD2',
            'CD274',
        ],
    },
];

function isValidEntry(entry: any): entry is ICancerTypeGeneListConfig {
    return (
        !!entry &&
        Array.isArray(entry.cancerTypes) &&
        entry.cancerTypes.every((t: any) => typeof t === 'string') &&
        Array.isArray(entry.genes) &&
        entry.genes.every((g: any) => typeof g === 'string') &&
        (entry.label === undefined || typeof entry.label === 'string') &&
        (entry.description === undefined ||
            typeof entry.description === 'string')
    );
}

// Parses the config property. Returns undefined when it's unset or blank, so
// the caller can fall back to the defaults; invalid entries are skipped.
export function parseCancerTypeGeneListsConfig(
    json: string | null | undefined
): ICancerTypeGeneListConfig[] | undefined {
    if (!json || !json.trim()) {
        return undefined;
    }
    let parsed: any;
    try {
        parsed = JSON.parse(json);
    } catch (e) {
        console.error(
            'skin_patient_view_mrna_cancer_type_gene_lists_json is not valid JSON',
            e
        );
        return [];
    }
    if (!Array.isArray(parsed)) {
        console.error(
            'skin_patient_view_mrna_cancer_type_gene_lists_json must be a JSON array'
        );
        return [];
    }
    return parsed.filter(isValidEntry);
}

export function getCancerTypeGeneListsConfig(): ICancerTypeGeneListConfig[] {
    return (
        parseCancerTypeGeneListsConfig(
            getServerConfig().skin_patient_view_mrna_cancer_type_gene_lists_json
        ) || DEFAULT_CANCER_TYPE_GENE_LISTS
    );
}

// The configured lists that apply to the given cancer types, one per
// (cancer type, config entry) pair, in the order the cancer types are given.
export function cancerTypeGeneListsFor(
    cancerTypes: string[],
    config: ICancerTypeGeneListConfig[]
): ICancerTypeGeneList[] {
    const out: ICancerTypeGeneList[] = [];
    _.uniqBy(cancerTypes, t => t.toLowerCase()).forEach(cancerType => {
        const key = cancerType.toLowerCase();
        config
            .filter(entry =>
                entry.cancerTypes.some(t => t.toLowerCase() === key)
            )
            .forEach((entry, i) => {
                const genes = _.uniqBy(
                    entry.genes.map(g => g.trim()).filter(g => g.length > 0),
                    g => g.toUpperCase()
                );
                if (genes.length === 0) return;
                out.push({
                    id: `cancer-type:${key}:${i}`,
                    cancerType,
                    label: entry.label || `${cancerType} genes`,
                    genes,
                    description: entry.description,
                });
            });
    });
    return out;
}
