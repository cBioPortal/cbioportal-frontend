import { ICivicEntry } from 'cbioportal-utils';

export interface Slide {
    /** Opaque 12-hex de-identified slide key (never the source image id). */
    slide_key: string;
    stain_name: string;
    stain_group: string;
    stain_kind: WsiStainKind;
    magnification: string;
    file_size_bytes: string;
    can_serve_tiles: boolean;
    block_label: string;
    block_number: string;
    /** Anatomical site / part description propagated from the parent Part (e.g. "Lung, left") */
    part_description?: string;
    /** Number of the parent Part. */
    part_number?: string;
    /** Association fields carried by the nested v2 slide placement. A slide
     *  belongs to exactly one sample. */
    sample_id?: string | null;
    match_level?: MatchLevel;
    specimen_key?: string;
    /** Resource the slide's row belongs to: `WSI_SAMPLE` or `WSI_PATIENT`. */
    resource_id?: string;
    /** The slide's key on the tile server (`metadata.serving.key`); present
     *  only for a slide that can serve tiles. */
    serving_key?: string;
    /** Opaque source the tile server opens (`metadata.serving.sealed_source`).
     *  Sent with tile and thumbnail requests only; never displayed. */
    sealed_source?: string;
    /** Tile metadata of a slide that can serve tiles, from its resource row. */
    tile_metadata?: TileMetadata;
}

export type MatchLevel = 'PART' | 'BLOCK' | 'UNMATCHED';

/** The sample that holds slides not matched to any sample. */
export const UNMATCHED_SAMPLE_ID = 'UNMATCHED';
/** A slide's stain, classified once when the hierarchy is normalized. */
export type WsiStainKind = 'hne' | 'ihc' | 'other' | 'unknown';

export type WsiStainFilter = 'all' | WsiStainKind;
export type PathologySlideMatchFilter = 'all' | 'part' | 'block' | 'unmatched';
/**
 * Mutation data of the patient's samples: `unprofiled` when the study has no
 * mutation profile.
 */
export type WsiMutationDataStatus =
    | 'idle'
    | 'loading'
    | 'ready'
    | 'unprofiled'
    | 'error';

/** A sample clinical attribute value, as the portal API returns it. */
export interface WsiSampleClinicalDatum {
    sampleId: string;
    clinicalAttributeId: string;
    value: string;
}

export interface Block {
    block_number: string;
    block_label: string;
    slides: Slide[];
}

export interface Part {
    part_number: string;
    part_type: string;
    part_description: string;
    subspecialty: string;
    blocks: Block[];
}

/** A mutation's position, as the portal's mutation API reports it. */
export interface WsiGenomicLocation {
    /** Without a `chr` prefix. */
    chromosome: string;
    start: number;
    end: number;
    referenceAllele: string;
    variantAllele: string;
}

/** An annotation request's state, as the patient view tracks it. */
export type WsiAnnotationStatus = 'pending' | 'complete' | 'error';

/** A mutation to look up in Cancer Hotspots. */
export interface WsiHotspotQuery {
    gene: string;
    /** The portal's mutation type, e.g. `Splice_Site`. */
    mutationType?: string;
    genomicLocation: WsiGenomicLocation;
}

/** A mutation's Cancer Hotspots flags. */
export interface WsiHotspotFlags {
    recurrent: boolean;
    threeD: boolean;
    /** A recurrent hotspot new in Cancer Hotspots v3. */
    v3: boolean;
}

export interface MutationDetail {
    /** Gene and protein change, e.g. "KRAS G12D". */
    token: string;
    /**
     * The genomic variant and germline status, unique within a sample; two
     * mutations can share a token (e.g. two TERT promoter mutations).
     */
    variantKey?: string;
    gene: string;
    /** Protein change without the `p.` prefix; empty when there is none. */
    proteinChange: string;
    type?: string; // human-readable mutation type, e.g. "Missense"
    vaf?: number; // 0–100 percent
    annotation?: string; // driverFilterAnnotation, e.g. "KRAS G13D is a hotspot"
    entrezGeneId?: number;
    consequence?: string; // e.g. "Missense_Mutation"
    /** The portal's mutation keyword, e.g. "KRAS G12 missense". */
    keyword?: string;
    proteinStart?: number;
    proteinEnd?: number;
    /** The mutation status is germline. */
    germline?: boolean;
    /** Samples of the study's mutation profile with the same variant. */
    cohortAlteredCount?: number;
    /** Samples of the study's mutation profile. */
    cohortProfiledCount?: number;
    /** OncoKB oncogenicity, e.g. "Oncogenic" or "Likely Neutral". */
    oncogenic?: string;
    /** Whether the OncoKB request for it is pending (unset), done or failed. */
    oncoKbStatus?: WsiAnnotationStatus;
    /** OncoKB mutation effect, e.g. "Gain-of-function". */
    mutationEffect?: string;
    /** OncoKB's hotspot flag. */
    hotspot?: boolean;
    /** Position in the genome, for the Cancer Hotspots lookup. */
    genomicLocation?: WsiGenomicLocation;
    /** Cancer Hotspots: a recurrent (single residue, indel or splice) hotspot. */
    recurrentHotspot?: boolean;
    /** Cancer Hotspots: a 3D clustered hotspot. */
    hotspot3d?: boolean;
    /** Cancer Hotspots: a recurrent hotspot new in v3. */
    hotspotV3?: boolean;
    geneSummary?: string;
    variantSummary?: string;
    /** The CIViC gene and variant entry; null when CIViC has none. */
    civicEntry?: ICivicEntry | null;
}

/** Single discrete copy-number alteration event from the study's CNA profile. */
export interface CNADetail {
    gene: string;
    entrezGeneId?: number;
    /** GISTIC value: -2=DeepDel, -1=ShallowDel, 1=Gain, 2=Amp */
    cnaValue: number;
    /** Samples of the study's CNA profile with the same alteration of the gene. */
    cohortAlteredCount?: number;
    /** Samples of the study's CNA profile. */
    cohortProfiledCount?: number;
    /** OncoKB annotation, as on MutationDetail. */
    oncogenic?: string;
    oncoKbStatus?: WsiAnnotationStatus;
    mutationEffect?: string;
    geneSummary?: string;
    variantSummary?: string;
    /** The CIViC gene entry with its variants for this alteration. */
    civicEntry?: ICivicEntry | null;
    /** CIViC has a variant for this alteration, not only the gene. */
    hasCivicVariants?: boolean;
}

export interface StructuralVariantDetail {
    gene1: string;
    gene2: string;
    site1EntrezGeneId?: number;
    site2EntrezGeneId?: number;
    variantClass: string;
    annotation?: string;
    breakpointType?: string;
    connectionType?: string;
    eventInfo?: string;
    length?: number;
    comments?: string;
    svStatus?: string;
    dnaSupport?: string;
    rnaSupport?: string;
    tumorVariantCount?: number;
    normalVariantCount?: number;
    tumorReadCount?: number;
    normalReadCount?: number;
    tumorPairedEndReadCount?: number;
    tumorSplitReadCount?: number;
    site1Description?: string;
    site2Description?: string;
    site1Chromosome?: string;
    site1Position?: number;
    site2Chromosome?: string;
    site2Position?: number;
    ncbiBuild?: string;
    /** OncoKB annotation, as on MutationDetail. */
    oncogenic?: string;
    oncoKbStatus?: WsiAnnotationStatus;
    mutationEffect?: string;
    geneSummary?: string;
    variantSummary?: string;
}

export interface Sample {
    sample_id: string;
    cancer_type?: string;
    cancer_type_detailed?: string;
    oncotree_code?: string;
    primary_site?: string;
    sample_type?: string;
    metastatic_site?: string;
    /** TUMOR_PURITY: a fraction (0–1) or a percentage. */
    tumor_purity?: string;
    /** TMB_NONSYNONYMOUS, in mutations per megabase. */
    tmb_score?: string;
    msi_type?: string;
    msi_score?: string;
    /**
     * The sample's mutations; unset until loaded or when the study has no
     * mutation profile.
     */
    mutations?: MutationDetail[];
    /** Significant CNA events (value ≠ 0) from the study's GISTIC/CNA profile. */
    cna_alterations?: CNADetail[];
    /** Structural variants with tumor evidence from the study's SV profile. */
    structural_variants?: StructuralVariantDetail[];
    parts: Part[];
}

export interface PatientHierarchy {
    patient_id: string;
    samples: Sample[];
    reference_sample_id?: string | null;
}

/**
 * One slide row of the WSI_SAMPLE or WSI_PATIENT resource, as the portal's
 * resource table API returns it. `metadata` holds the slide fields the data
 * provider wrote, with tile serving data under `serving` for a slide that can
 * serve tiles.
 */
export interface WsiResourceRow {
    resourceId: string;
    patientId: string;
    sampleId: string | null;
    metadata: Record<string, unknown> | null;
}

export type PathologySlideFilter = {
    sampleId?: string;
    matchLevel?: string;
    specimenKey?: string;
};

export interface TileMetadata {
    dimensions: { width: number; height: number };
    levels: number;
    level_dimensions: Array<{ width: number; height: number }>;
    level_downsamples?: number[];
    max_zoom: number;
    /** Version of the offline tile metadata contract; the viewer requires 2. */
    tile_metadata_schema_version?: number | null;
    /** Versioned bounded-read policy. */
    decode_policy_version?: string | null;
    max_decode_pixels?: number | null;
    thumbnail_max_decode_pixels?: number | null;
    /** Lowest safe ZXY level under the audited decode policy. */
    safe_min_level?: number | null;
    tile_size: number;
    mpp?: { x: number; y: number };
    objective_power?: number;
    vendor?: string;
}

/**
 * What tile and thumbnail requests name a slide by: its key and sealed source
 * from its resource row, never the source image id.
 */
export interface WsiSlideSource {
    slideKey: string;
    servingKey: string;
    sealedSource: string;
    tileMetadata: TileMetadata;
}

/** A label/value row for the sidebar's Clinical section, built by the host. */
export interface WsiClinicalRow {
    label: string;
    value: string;
    labelTip?: string;
    /** Set for a sample attribute: shown only while that sample is selected. */
    sampleId?: string;
    /** Set for a non-default attribute: shown after "Show more". */
    more?: boolean;
}
