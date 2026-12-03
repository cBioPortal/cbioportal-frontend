import { CopyNumberSeg } from 'cbioportal-ts-api-client';
import { CopyNumberSegWithAscn, filterAscnSegments } from './AscnDataUtils';

export interface ISampleCorrectionParams {
    purity?: number;
    dipLogR?: number;
}

export interface ILogRatioCorrections {
    purity: boolean;
    ploidy: boolean;
}

// Purity correction can push the cancer-cell ratio to or below zero for deep
// losses; the ratio is floored so the log stays finite.
const MIN_CANCER_RATIO = 0.01;

/**
 * Collects each sample's purity and diploid log ratio from its ASCN segments (the
 * values are repeated on every row of a sample), keyed by uniqueSampleKey.
 */
export function getSampleCorrectionParams(
    segments: CopyNumberSegWithAscn[]
): { [uniqueSampleKey: string]: ISampleCorrectionParams } {
    const params: { [uniqueSampleKey: string]: ISampleCorrectionParams } = {};
    for (const seg of filterAscnSegments(segments)) {
        const p = (params[seg.uniqueSampleKey] =
            params[seg.uniqueSampleKey] || {});
        if (p.purity === undefined && seg.purity != null) {
            p.purity = seg.purity;
        }
        if (p.dipLogR === undefined && seg.dipLogR != null) {
            p.dipLogR = seg.dipLogR;
        }
    }
    return params;
}

/**
 * Ploidy correction recenters on the diploid log ratio so that 0 means two
 * copies. Purity correction then removes the normal-cell contribution:
 * with ratio R = 2^logR relative to diploid and purity p,
 * R = p * R_cancer + (1 - p), so R_cancer = (R - (1 - p)) / p.
 * A correction is skipped for samples that lack its estimate.
 */
function correctLogRatio(
    logRatio: number,
    params: ISampleCorrectionParams | undefined,
    corrections: ILogRatioCorrections
): number {
    let value = logRatio;
    if (corrections.ploidy && params?.dipLogR !== undefined) {
        value -= params.dipLogR;
    }
    const purity = params?.purity;
    if (corrections.purity && purity !== undefined && purity > 0) {
        const cancerRatio = (Math.pow(2, value) - (1 - purity)) / purity;
        value = Math.log2(Math.max(cancerRatio, MIN_CANCER_RATIO));
    }
    return value;
}

export function hasPurityEstimates(params: {
    [key: string]: ISampleCorrectionParams;
}) {
    return Object.values(params).some(p => p.purity !== undefined);
}

export function hasPloidyEstimates(params: {
    [key: string]: ISampleCorrectionParams;
}) {
    return Object.values(params).some(p => p.dipLogR !== undefined);
}

/** Returns copies with corrected segment means; the input is not modified. */
export function applyLogRatioCorrections(
    segments: CopyNumberSeg[],
    paramsBySample: { [uniqueSampleKey: string]: ISampleCorrectionParams },
    corrections: ILogRatioCorrections
): CopyNumberSeg[] {
    if (!corrections.purity && !corrections.ploidy) {
        return segments;
    }
    return segments.map(seg => ({
        ...seg,
        segmentMean: correctLogRatio(
            seg.segmentMean,
            paramsBySample[seg.uniqueSampleKey],
            corrections
        ),
    }));
}
