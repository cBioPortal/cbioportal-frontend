/**
 * Data utilities for the allele-specific copy number (ASCN) genome-wide
 * visualizations: lays segments along a concatenated genome-wide x-axis and
 * derives a per-sample CN call heatmap and a cohort-wide gain/loss (or LOH)
 * frequency track binned across the genome.
 */
import { CopyNumberSeg } from 'cbioportal-ts-api-client';
import { isGrch38 } from 'shared/lib/referenceGenomeUtils';

export interface AscnSample {
    sampleKey: string;
    sampleId: string;
    // Null when the fit did not report a value (e.g. purity NA).
    purity: number | null;
    ploidy: number | null;
    wgd: boolean | null;
    male: boolean | null;
    method: string | null;
}

export interface AscnSampleAttributes {
    [sampleKey: string]: {
        wgd?: boolean;
        qcFail?: boolean;
        male?: boolean;
        method?: string;
    };
}

/** Maps a patient SEX/GENDER value to male (true), female (false) or unknown. */
export function parseSex(value: string): boolean | undefined {
    const v = (value || '').trim().toUpperCase();
    if (v === 'MALE' || v === 'M') {
        return true;
    }
    if (v === 'FEMALE' || v === 'F') {
        return false;
    }
    return undefined;
}

/** Reads the reserved ASCN_WGD (TRUE/FALSE), ASCN_QC (Pass/Fail) and
 * ASCN_METHOD attributes. */
export function parseAscnSampleAttributes(
    data: {
        uniqueSampleKey: string;
        clinicalAttributeId: string;
        value: string;
    }[]
): AscnSampleAttributes {
    const result: AscnSampleAttributes = {};
    for (const d of data) {
        const value = (d.value || '').trim().toUpperCase();
        const entry = (result[d.uniqueSampleKey] =
            result[d.uniqueSampleKey] || {});
        if (d.clinicalAttributeId === 'ASCN_WGD') {
            if (value === 'TRUE' || value === 'FALSE') {
                entry.wgd = value === 'TRUE';
            }
        } else if (d.clinicalAttributeId === 'ASCN_QC') {
            entry.qcFail = value === 'FAIL';
        } else if (d.clinicalAttributeId === 'ASCN_METHOD') {
            if (value && value !== 'NA') {
                entry.method = d.value.trim();
            }
        }
    }
    return result;
}

export interface AscnSegment {
    sampleKey: string;
    chromosome: string;
    start: number;
    end: number;
    tcn: number | null;
    mcn: number | null;
    lcn: number | null;
    cellularFraction: number | null;
    cfRatio: number | null;
    call?: string;
}

export interface AscnGenomeLayout {
    chrLengths: { [chr: string]: number };
    chrOffsets: { [chr: string]: number };
    chrMids: { [chr: string]: number };
    totalGenome: number;
    chromosomes: string[];
}

export interface AscnDataset {
    samples: AscnSample[];
    segments: AscnSegment[];
    layout: AscnGenomeLayout;
}

const CHROMOSOMES = [
    ...Array.from({ length: 22 }, (_, i) => String(i + 1)),
    'X',
];

// GRCh38 autosome and X lengths (bp).
export const CHR_LENGTHS_GRCH38: { [chr: string]: number } = {
    '1': 248956422,
    '2': 242193529,
    '3': 198295559,
    '4': 190214555,
    '5': 181538259,
    '6': 170805979,
    '7': 159345973,
    '8': 145138636,
    '9': 138394717,
    '10': 133797422,
    '11': 135086622,
    '12': 133275309,
    '13': 114364328,
    '14': 107043718,
    '15': 101991189,
    '16': 90338345,
    '17': 83257441,
    '18': 80373285,
    '19': 58617616,
    '20': 64444167,
    '21': 46709983,
    '22': 50818468,
    X: 156040895,
};

// GRCh37/hg19 autosome and X lengths (bp).
export const CHR_LENGTHS_GRCH37: { [chr: string]: number } = {
    '1': 249250621,
    '2': 243199373,
    '3': 198022430,
    '4': 191154276,
    '5': 180915260,
    '6': 171115067,
    '7': 159138663,
    '8': 146364022,
    '9': 141213431,
    '10': 135534747,
    '11': 135006516,
    '12': 133851895,
    '13': 115169878,
    '14': 107349540,
    '15': 102531392,
    '16': 90354753,
    '17': 81195210,
    '18': 78077248,
    '19': 59128983,
    '20': 63025520,
    '21': 48129895,
    '22': 51304566,
    X: 155270560,
};

/**
 * Chromosome lengths for a study's reference genome (the meta file's
 * reference_genome_id). Studies default to hg19 in cBioPortal, so anything
 * other than GRCh38/hg38 (including unknown or mixed builds) uses GRCh37.
 */
export function getChrLengths(
    referenceGenomes?: (string | undefined)[]
): { [chr: string]: number } {
    const allGrch38 =
        !!referenceGenomes?.length &&
        referenceGenomes.every(g => !!g && isGrch38(g));
    return allGrch38 ? CHR_LENGTHS_GRCH38 : CHR_LENGTHS_GRCH37;
}

// Autosome chromosome names ("1".."22").
const AUTOSOME_KEYS = new Set(
    Object.keys(CHR_LENGTHS_GRCH37).filter(chr => chr !== 'X')
);

// Chromosomes shown in the views: autosomes plus X (Y is not shown).
export const CHROMOSOME_KEYS = new Set(CHROMOSOMES);

// Shared left/right chart margins so both charts' genome-wide x-axes
// (and per-chromosome gridlines) stay pixel-aligned when stacked.
export const ASCN_CHART_HORIZONTAL_MARGIN = { left: 50, right: 150 };

export const EMPTY_ASCN_DATASET: AscnDataset = {
    samples: [],
    segments: [],
    layout: buildGenomeLayout(),
};

export function buildGenomeLayout(
    chrLengths: { [chr: string]: number } = CHR_LENGTHS_GRCH37
): AscnGenomeLayout {
    const chrOffsets: { [chr: string]: number } = {};
    const chrMids: { [chr: string]: number } = {};
    let cumulative = 0;
    for (const chr of CHROMOSOMES) {
        const length = chrLengths[chr];
        chrOffsets[chr] = cumulative;
        chrMids[chr] = cumulative + length / 2;
        cumulative += length;
    }
    return {
        chrLengths,
        chrOffsets,
        chrMids,
        totalGenome: cumulative,
        chromosomes: CHROMOSOMES,
    };
}

/**
 * A sample is treated as whole-genome doubled when more than half of its
 * autosomal genome (among segments with a known major copy number) has a
 * major copy number of at least 2, as in FACETS.
 */
export function getWgdSamples(segments: AscnSegment[]): Set<string> {
    const total: { [sampleKey: string]: number } = {};
    const elevated: { [sampleKey: string]: number } = {};
    for (const seg of segments) {
        if (seg.mcn === null || !AUTOSOME_KEYS.has(seg.chromosome)) {
            continue;
        }
        const len = seg.end - seg.start;
        total[seg.sampleKey] = (total[seg.sampleKey] || 0) + len;
        if (seg.mcn >= 2) {
            elevated[seg.sampleKey] = (elevated[seg.sampleKey] || 0) + len;
        }
    }
    return new Set(
        Object.keys(total).filter(id => (elevated[id] || 0) / total[id] > 0.5)
    );
}

/**
 * Base CN call for one segment. Copy state is relative to the sample's
 * baseline (2 copies, or 4 for whole-genome doubled samples); a segment
 * with no minor-allele copies is LOH (except on male chrX). LOH gains/amps are kept as GAIN_LOH /
 * AMP_LOH and resolved per plotting mode by `reclassifyCall`. Without LCN
 * only amplifications (tcn > 5) can be called.
 */
export function getCnCall(
    tcn: number | null,
    mcn: number | null,
    wgd: boolean,
    maleChrX: boolean = false
): string {
    if (tcn === null) {
        return 'NA';
    }
    if (mcn === null) {
        return tcn > 5 ? 'AMP' : 'INDETERMINATE';
    }
    const lcn = tcn - mcn;
    // Male chrX is normally 1:0 (2:0 with WGD), so LOH is not called there.
    const normalTcn = maleChrX ? (wgd ? 2 : 1) : wgd ? 4 : 2;
    const ampAt = wgd ? 6 : 5;
    const loh = !maleChrX && lcn === 0 && tcn > 0;

    if (tcn === 0) {
        return 'HOMDEL';
    }
    if (tcn >= ampAt) {
        return loh ? 'AMP_LOH' : 'AMP';
    }
    if (tcn > normalTcn) {
        return loh ? 'GAIN_LOH' : 'GAIN';
    }
    if (tcn < normalTcn) {
        return loh ? 'HETLOSS' : 'LOSS';
    }
    return loh ? 'CNLOH' : 'DIPLOID';
}

/**
 * Resolves each sample's WGD state: its ASCN_WGD attribute when provided,
 * otherwise inferred from the segments. `flipWgd` inverts every sample.
 */
export function getWgdResolver(
    segments: AscnSegment[],
    samples: AscnSample[],
    flipWgd: boolean
): (sampleKey: string) => boolean {
    const inferred = getWgdSamples(segments);
    const provided = new Map<string, boolean>();
    for (const s of samples) {
        if (s.wgd !== null) {
            provided.set(s.sampleKey, s.wgd);
        }
    }
    return key =>
        (provided.has(key) ? provided.get(key)! : inferred.has(key)) !==
        flipWgd;
}

/** Assigns a base CN call to every segment (see `getCnCall`). */
export function assignCnCall(
    segments: AscnSegment[],
    samples: AscnSample[] = [],
    flipWgd: boolean = false
): AscnSegment[] {
    const isWgd = getWgdResolver(segments, samples, flipWgd);
    const male = new Set(samples.filter(s => s.male).map(s => s.sampleKey));
    return segments.map(seg => ({
        ...seg,
        call: getCnCall(
            seg.tcn,
            seg.mcn,
            isWgd(seg.sampleKey),
            seg.chromosome === 'X' && male.has(seg.sampleKey)
        ),
    }));
}

/**
 * Samples whose total homozygous-deletion footprint exceeds 400 Mb are
 * treated as failed ASCN fits and excluded from the frequency plot.
 */
export function getBadHomdelSamples(segments: AscnSegment[]): Set<string> {
    const homdelMbBySample: { [sampleKey: string]: number } = {};
    for (const seg of segments) {
        if (seg.tcn === 0) {
            const segLenMb = (seg.end - seg.start) / 1e6;
            homdelMbBySample[seg.sampleKey] =
                (homdelMbBySample[seg.sampleKey] || 0) + segLenMb;
        }
    }
    const bad = new Set<string>();
    for (const sampleKey of Object.keys(homdelMbBySample)) {
        if (homdelMbBySample[sampleKey] > 400) {
            bad.add(sampleKey);
        }
    }
    return bad;
}

export type AscnFrequencyMode = 'gain' | 'loh';

export const FREQ_LEVELS: { [mode in AscnFrequencyMode]: string[] } = {
    gain: ['HOMDEL', 'HETLOSS', 'GAIN', 'AMP'],
    loh: ['HOMDEL', 'HETLOSS', 'CNLOH', 'RLOH'],
};

// Stacking order from the zero baseline outward (most severe call farthest
// from zero), split by direction.
export const FREQ_STACK_ORDER: {
    [mode in AscnFrequencyMode]: { loss: string[]; gain: string[] };
} = {
    gain: { loss: ['HETLOSS', 'HOMDEL'], gain: ['GAIN', 'AMP'] },
    loh: { loss: ['HETLOSS', 'HOMDEL'], gain: ['CNLOH', 'RLOH'] },
};

export const FREQ_COLORS: { [call: string]: string } = {
    HOMDEL: '#08306B',
    HETLOSS: '#6BAED6',
    GAIN: '#FC4E2A',
    AMP: '#99000D',
    CNLOH: '#C9A0DC',
    RLOH: '#7B2D8B',
};

// Full call palette used by the per-sample CN call heatmap, extending
// FREQ_COLORS with the two calls that never appear in the frequency plot.
export const CALL_COLORS: { [call: string]: string } = {
    ...FREQ_COLORS,
    DIPLOID: '#F7F7F7',
    NA: '#BDBDBD',
};

export const CALL_LEGEND_ORDER: { [mode in AscnFrequencyMode]: string[] } = {
    gain: ['HOMDEL', 'HETLOSS', 'CNLOH', 'DIPLOID', 'GAIN', 'AMP', 'NA'],
    loh: ['HOMDEL', 'HETLOSS', 'CNLOH', 'DIPLOID', 'RLOH', 'GAIN', 'AMP', 'NA'],
};

// Per-mode call heatmap title: the mode decides how LOH gains/amps are shown.
export const CALL_HEATMAP_TITLES: { [mode in AscnFrequencyMode]: string } = {
    gain:
        'CN Call (gain-focused: gains and amps with LOH are shown as GAIN / AMP)',
    loh: 'CN Call (loh-focused: gains and amps with LOH are shown as RLOH)',
};

// Per-mode frequency track title: gain mode excludes CNLOH/RLOH, loh mode
// excludes GAIN/AMP.
export const FREQUENCY_CHART_TITLES: { [mode in AscnFrequencyMode]: string } = {
    gain:
        'CN Alteration Frequency (gain-focused: LOH=neutral; GAIN/AMP up, losses down)',
    loh:
        'LOH Frequency (loh-focused: CNLOH + RLOH up, losses down; GAIN/AMP ignored)',
};

const LOSS_CALLS = new Set(['HOMDEL', 'HETLOSS']);

/**
 * Reclassifies a segment's base CN call by plotting mode and cf threshold.
 * Shared by the call heatmap and frequency track so the two views stay in sync.
 */
export function reclassifyCall(
    seg: AscnSegment,
    mode: AscnFrequencyMode,
    cfThreshold: number
): string {
    let call = seg.call || 'NA';
    if (call === 'GAIN_LOH' || call === 'AMP_LOH') {
        call = mode === 'gain' ? (call === 'AMP_LOH' ? 'AMP' : 'GAIN') : 'RLOH';
    } else if (call === 'LOSS') {
        call = 'HETLOSS';
    } else if (call === 'INDETERMINATE') {
        call = 'NA';
    }
    if (cfThreshold > 0 && seg.cfRatio !== null && seg.cfRatio < cfThreshold) {
        call = 'DIPLOID';
    }
    return call;
}

/**
 * Applies `reclassifyCall` across a list of segments, returning new segment
 * objects with an updated `call` field.
 */
export function reclassifySegments(
    segments: AscnSegment[],
    mode: AscnFrequencyMode,
    cfThreshold: number
): AscnSegment[] {
    return segments.map(seg => ({
        ...seg,
        call: reclassifyCall(seg, mode, cfThreshold),
    }));
}

export interface FrequencyBinCallValue {
    call: string;
    freq: number; // fraction of samples with this call in this bin (unsigned)
    freqSigned: number; // negative for loss-direction calls
}

export interface FrequencyBin {
    bin: number;
    xmid: number;
    // Samples with a countable segment in this bin (the frequency denominator).
    nSamples: number;
    values: FrequencyBinCallValue[];
}

export interface FrequencyResult {
    bins: FrequencyBin[];
    freqLevels: string[];
    freqColors: { [call: string]: string };
    nSamples: number;
}

/**
 * Bins segments (already reclassified by `reclassifySegments`) across the
 * genome and computes, per bin and call, the fraction of samples with a
 * segment in that bin that carry that call.
 */
export function computeFrequencyData(
    reclassifiedSegments: AscnSegment[],
    layout: AscnGenomeLayout,
    mode: AscnFrequencyMode,
    badHomdelSamples: Set<string>,
    nBins: number = 500
): FrequencyResult {
    const binSize = layout.totalGenome / nBins;

    const countable = reclassifiedSegments.filter(
        seg =>
            CHROMOSOME_KEYS.has(seg.chromosome) &&
            !badHomdelSamples.has(seg.sampleKey)
    );

    const nSamples = new Set(countable.map(seg => seg.sampleKey)).size;

    const freqLevels = FREQ_LEVELS[mode];
    const levelIndex = new Map(freqLevels.map((call, i) => [call, i]));

    // Per-bin counts of samples with any countable segment (the denominator)
    // and with each call. A sample's segments are processed together, with
    // stamps marking the bins it already counted. In LOH mode, indeterminate
    // segments and amps without LCN are left out of both.
    const segmentsBySample = new Map<string, AscnSegment[]>();
    for (const seg of countable) {
        const list = segmentsBySample.get(seg.sampleKey);
        if (list) {
            list.push(seg);
        } else {
            segmentsBySample.set(seg.sampleKey, [seg]);
        }
    }
    const binTotals = new Int32Array(nBins);
    const totalStamp = new Int32Array(nBins).fill(-1);
    const callCounts = freqLevels.map(() => new Int32Array(nBins));
    const callStamp = freqLevels.map(() => new Int32Array(nBins).fill(-1));

    let sampleIndex = 0;
    segmentsBySample.forEach(sampleSegments => {
        for (const seg of sampleSegments) {
            if (
                mode === 'loh' &&
                (seg.call === 'NA' || (seg.call === 'AMP' && seg.lcn === null))
            ) {
                continue;
            }
            const level = levelIndex.get(seg.call!);
            const offset = layout.chrOffsets[seg.chromosome];
            const binStart = Math.max(
                0,
                Math.floor((offset + seg.start) / binSize)
            );
            const binEnd = Math.min(
                nBins - 1,
                Math.floor((offset + seg.end) / binSize)
            );
            for (let bin = binStart; bin <= binEnd; bin++) {
                if (totalStamp[bin] !== sampleIndex) {
                    totalStamp[bin] = sampleIndex;
                    binTotals[bin]++;
                }
                if (
                    level !== undefined &&
                    callStamp[level][bin] !== sampleIndex
                ) {
                    callStamp[level][bin] = sampleIndex;
                    callCounts[level][bin]++;
                }
            }
        }
        sampleIndex++;
    });

    const bins: FrequencyBin[] = [];
    for (let bin = 0; bin < nBins; bin++) {
        const xmid = bin * binSize + binSize / 2;
        const binN = binTotals[bin];
        const values: FrequencyBinCallValue[] = freqLevels.map((call, i) => {
            const freq = binN > 0 ? callCounts[i][bin] / binN : 0;
            const signed = LOSS_CALLS.has(call) ? -freq : freq;
            return { call, freq, freqSigned: signed };
        });
        bins.push({ bin, xmid, nSamples: binN, values });
    }

    return { bins, freqLevels, freqColors: FREQ_COLORS, nSamples };
}

/**
 * With projection=DETAILED the copy-number-segment endpoints also return the
 * allele-specific (ASCN) fields, which are null for studies without ASCN data.
 * A row carries both the log ratio (segmentMean) and its ASCN estimates. The
 * fields are declared here until the generated client's CopyNumberSeg type
 * includes them.
 */
export type CopyNumberSegWithAscn = CopyNumberSeg & {
    tcn?: number | null;
    lcn?: number | null;
    cellularFraction?: number | null;
    purity?: number | null;
    ploidy?: number | null;
    dipLogR?: number | null;
};

const ASCN_FIELDS: (keyof CopyNumberSegWithAscn)[] = [
    'tcn',
    'lcn',
    'cellularFraction',
    'purity',
    'ploidy',
    'dipLogR',
];

/** A row has ASCN data when any of the ASCN fields is populated. */
export function isAscnSegment(seg: CopyNumberSegWithAscn): boolean {
    return ASCN_FIELDS.some(f => seg[f] !== null && seg[f] !== undefined);
}

export function filterAscnSegments<T extends CopyNumberSegWithAscn>(
    segments: T[]
): T[] {
    return segments.filter(isAscnSegment);
}

/**
 * Converts copy-number-segment rows into the dataset shape used by the ASCN
 * views. Rows without ASCN data, and samples whose ASCN_QC is Fail, are
 * ignored. Major copy number is derived as tcn - lcn, since the API does not
 * return it. Purity and ploidy are
 * per-sample values repeated on each row; the first non-null one is used.
 */
export function buildAscnDataset(
    copyNumberSegs: CopyNumberSegWithAscn[],
    referenceGenomes?: (string | undefined)[],
    sampleAttributes: AscnSampleAttributes = {}
): AscnDataset {
    const samples = new Map<string, AscnSample>();
    const segments: AscnSegment[] = [];
    for (const r of filterAscnSegments(copyNumberSegs)) {
        const sampleKey = r.uniqueSampleKey;
        if (sampleAttributes[sampleKey]?.qcFail) {
            continue;
        }
        const purity = r.purity ?? null;
        const ploidy = r.ploidy ?? null;
        const existing = samples.get(sampleKey);
        if (!existing) {
            samples.set(sampleKey, {
                sampleKey,
                sampleId: r.sampleId,
                purity,
                ploidy,
                wgd: sampleAttributes[sampleKey]?.wgd ?? null,
                male: sampleAttributes[sampleKey]?.male ?? null,
                method: sampleAttributes[sampleKey]?.method ?? null,
            });
        } else {
            if (existing.purity === null && purity !== null) {
                existing.purity = purity;
            }
            if (existing.ploidy === null && ploidy !== null) {
                existing.ploidy = ploidy;
            }
        }
        const tcn = r.tcn ?? null;
        const lcn = r.lcn ?? null;
        const cellularFraction = r.cellularFraction ?? null;
        segments.push({
            sampleKey,
            chromosome: r.chromosome,
            start: r.start,
            end: r.end,
            tcn,
            lcn,
            mcn: tcn !== null && lcn !== null ? tcn - lcn : null,
            cellularFraction,
            cfRatio:
                cellularFraction !== null && purity && purity > 0
                    ? cellularFraction / purity
                    : null,
        });
    }
    return {
        samples: Array.from(samples.values()),
        segments,
        layout: buildGenomeLayout(getChrLengths(referenceGenomes)),
    };
}

const ASCN_SEG_HEADER = [
    'ID',
    'chrom',
    'loc.start',
    'loc.end',
    'num.mark',
    'seg.mean',
    'tcn',
    'lcn',
    'cellular_fraction',
    'purity',
    'ploidy',
    'dip_log_r',
];

/**
 * Tab-separated .seg content with the standard segment columns followed by
 * the ASCN columns. Missing values are written as NA.
 */
export function generateAscnSegmentFileContent(
    segments: CopyNumberSegWithAscn[]
): string {
    const value = (v: number | null | undefined) =>
        v === null || v === undefined ? 'NA' : v;
    const rows = segments.map(s => [
        s.sampleId,
        s.chromosome,
        s.start,
        s.end,
        value(s.numberOfProbes),
        value(s.segmentMean),
        value(s.tcn),
        value(s.lcn),
        value(s.cellularFraction),
        value(s.purity),
        value(s.ploidy),
        value(s.dipLogR),
    ]);
    return [ASCN_SEG_HEADER, ...rows].map(row => row.join('\t')).join('\n');
}

export type AscnSortKey =
    | { type: 'sampleId' }
    | { type: 'wgd' }
    | { type: 'purity' }
    | {
          type: 'position';
          chromosome: string;
          position: number;
          descending: boolean;
      };

// Most to least altered. Samples without a segment at the clicked position
// always sort last.
const CALL_SORT_ORDER = [
    'AMP',
    'GAIN',
    'RLOH',
    'CNLOH',
    'DIPLOID',
    'HETLOSS',
    'HOMDEL',
    'NA',
];

/** Maps a genome-wide x position to a chromosome and a position within it. */
export function genomePositionToChromosome(
    layout: AscnGenomeLayout,
    genomePos: number
): { chromosome: string; position: number } | undefined {
    if (genomePos < 0 || genomePos > layout.totalGenome) {
        return undefined;
    }
    for (const chr of layout.chromosomes) {
        const offset = layout.chrOffsets[chr];
        if (genomePos <= offset + layout.chrLengths[chr]) {
            return { chromosome: chr, position: genomePos - offset };
        }
    }
    return undefined;
}

/**
 * Orders heatmap rows (returning sample keys): by sample ID (default), by
 * WGD state or purity, or by each sample's call at a clicked genomic position.
 * Samples lacking the sort value come last; ties fall back to sample ID.
 */
export function sortSampleIds(
    samples: AscnSample[],
    segments: AscnSegment[],
    mode: AscnFrequencyMode,
    cfThreshold: number,
    sort: AscnSortKey,
    isWgd: (sampleKey: string) => boolean
): string[] {
    const label = new Map(samples.map(s => [s.sampleKey, s.sampleId]));
    const byId = (a: string, b: string) =>
        label.get(a)!.localeCompare(label.get(b)!);
    const ids = samples.map(s => s.sampleKey).sort(byId);
    if (sort.type === 'sampleId') {
        return ids;
    }
    const rank = new Map<string, number>();
    if (sort.type === 'position') {
        const missing = CALL_SORT_ORDER.length;
        ids.forEach(id => rank.set(id, missing));
        for (const seg of segments) {
            if (
                seg.chromosome === sort.chromosome &&
                seg.start <= sort.position &&
                sort.position <= seg.end
            ) {
                const idx = CALL_SORT_ORDER.indexOf(
                    reclassifyCall(seg, mode, cfThreshold)
                );
                const severity = idx < 0 ? missing - 1 : idx;
                rank.set(
                    seg.sampleKey,
                    sort.descending ? severity : missing - 1 - severity
                );
            }
        }
    } else {
        for (const s of samples) {
            const value =
                sort.type === 'wgd'
                    ? isWgd(s.sampleKey)
                        ? 0
                        : 1
                    : s.purity === null
                    ? null
                    : -s.purity;
            rank.set(s.sampleKey, value === null ? Infinity : value);
        }
    }
    return ids.sort((a, b) => rank.get(a)! - rank.get(b)! || byId(a, b));
}
