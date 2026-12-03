import { AscnSegment } from './AscnDataUtils';

export const CN_COLORS = {
    zero: '#2f3fd0',
    one: '#ffffff',
    two: '#e8634d',
    threePlus: '#8b1a1a',
};

const CF_LIGHT = [222, 230, 242];
const CF_DARK = [47, 98, 160];

export function getCopyNumberColor(cn: number): string {
    if (cn <= 0) {
        return CN_COLORS.zero;
    }
    if (cn < 2) {
        return CN_COLORS.one;
    }
    if (cn < 3) {
        return CN_COLORS.two;
    }
    return CN_COLORS.threePlus;
}

// Cellular fraction is shaded on its reported 0-1 scale (not purity-scaled).
export function getCellularFractionColor(cf: number): string {
    const t = Math.min(1, Math.max(0, cf));
    const [r, g, b] = CF_LIGHT.map((l, i) =>
        Math.round(l + (CF_DARK[i] - l) * t)
    );
    return `rgb(${r},${g},${b})`;
}

/**
 * A segment is hidden when its cellular fraction is below the threshold.
 * Segments with no reported cellular fraction are kept, as in the cohort view.
 */
export function passesCellularFractionFilter(
    seg: AscnSegment,
    threshold: number
): boolean {
    if (threshold <= 0) {
        return true;
    }
    return seg.cellularFraction === null || seg.cellularFraction >= threshold;
}
