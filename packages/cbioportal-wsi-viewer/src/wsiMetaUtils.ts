import { MetaRow } from './wsiMetaSidebar';
import {
    Sample,
    Slide,
    TileMetadata,
    UNMATCHED_SAMPLE_ID,
    WsiStainKind,
} from './wsiViewerTypes';
import {
    cleanStain,
    DAY_ZERO_TOOLTIP,
    fmtFileSize,
    formatDaysSinceDiagnosis,
    formatDaysSinceDiagnosisShort,
    normalizeBlockLabel,
} from './wsiNavUtils';
import { blockName, realPartDescription } from './wsiSpecimenUtils';
import { formatSlideId } from './wsiSlideId';
import { matchLevelHelpText, stainHelpText } from './wsiFilterHelp';
import { WSI_STAIN_COLORS } from './wsiTheme';
import { nativeObjectivePower } from './wsiScaleUtils';
import { getWsiViewerRuntime } from './wsiViewerConfig';
import { WsiSampleTimeline } from './wsiSampleTimeline';

function freezeMetaRows(rows: MetaRow[]): MetaRow[] {
    rows.forEach(row => Object.freeze(row));
    return Object.freeze(rows) as MetaRow[];
}

export function buildSampleUrl(
    studyId: string,
    sampleId: string,
    patientId: string
): string {
    return getWsiViewerRuntime().buildPageUrl('patient', {
        studyId,
        caseId: patientId,
        sampleId,
    });
}

const STAIN_BADGES: Record<WsiStainKind, string> = {
    hne: 'H&E',
    ihc: 'IHC',
    other: 'Other',
    unknown: 'Unknown',
};

export function getStainBadge(slide: Pick<Slide, 'stain_kind'>): string {
    return STAIN_BADGES[slide.stain_kind];
}

function stainKey(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * The stain group, followed by the stain name when it adds to the group
 * (`IHC — Ki-67`); a name that only repeats the group (`H&E`) is left out.
 */
export function stainValue(stainBadge: string, stainName: string): string {
    return !stainName || stainKey(stainName) === stainKey(stainBadge)
        ? stainBadge
        : `${stainBadge} — ${stainName}`;
}

// Unknown shares Other's dot.
const STAIN_DOT_COLORS: Record<WsiStainKind, string> = {
    hne: WSI_STAIN_COLORS['H&E'],
    ihc: WSI_STAIN_COLORS.IHC,
    other: WSI_STAIN_COLORS.Other,
    unknown: WSI_STAIN_COLORS.Other,
};

export function getStainDotColor(slide: Pick<Slide, 'stain_kind'>): string {
    return STAIN_DOT_COLORS[slide.stain_kind];
}

export function buildWsiRows(
    slide: Slide | null,
    meta: TileMetadata
): MetaRow[] {
    const w = meta.dimensions.width;
    const h = meta.dimensions.height;
    const mppX = meta.mpp?.x || 0;
    const mppY = meta.mpp?.y || 0;
    const mpp = mppX && mppY ? (mppX + mppY) / 2 : 0;
    const nativePower = nativeObjectivePower(meta);
    const objNum = nativePower ? Math.round(nativePower) : 0;
    const magnification =
        slide?.magnification?.trim() || (objNum ? `${objNum}×` : '');

    const dimensionTips = [
        mpp
            ? `About ${((w * mpp) / 1000).toFixed(1)} × ${(
                  (h * mpp) /
                  1000
              ).toFixed(1)} mm of glass`
            : null,
        slide?.file_size_bytes
            ? `File size ${fmtFileSize(slide.file_size_bytes)}`
            : null,
    ].filter(Boolean);
    const rows: MetaRow[] = [
        {
            label: 'Dimensions',
            labelTip: 'Width × height at full resolution',
            value: `${w.toLocaleString()} × ${h.toLocaleString()} px`,
            valueTip: dimensionTips.length
                ? dimensionTips.join('\n')
                : undefined,
        },
    ];
    if (magnification || mpp) {
        rows.push({
            label: 'Magnification',
            labelTip:
                'Scanner magnification and microns per pixel at full resolution',
            value: [magnification, mpp ? `${mpp.toFixed(4)} µm/px` : null]
                .filter(Boolean)
                .join(' · '),
            valueTip: mpp
                ? `Each pixel spans ${mpp.toFixed(
                      4
                  )} µm; 1 mm is about ${Math.round(
                      1000 / mpp
                  ).toLocaleString()} pixels`
                : 'Optical magnification of the scan: 40× is about 0.25 µm per pixel, 20× about 0.5 µm per pixel',
        });
    }
    if (meta.vendor?.trim()) {
        rows.push({
            label: 'Scanner vendor',
            labelTip: 'Scanner manufacturer recorded in the slide file',
            value: meta.vendor.trim(),
        });
    }

    return freezeMetaRows(rows);
}

/**
 * Pathology rows for the selected slide. Patient and study context is left
 * to the host page and the Clinical section; these rows describe the slide
 * and the part and block it was cut from.
 */
export function buildPathRows(
    slide: Slide,
    sample: Sample,
    patientId: string,
    studyId: string,
    sampleTimeline?: WsiSampleTimeline
): MetaRow[] {
    const isUnmatchedSample = sample.sample_id === UNMATCHED_SAMPLE_ID;
    const stainBadge = getStainBadge(slide);
    const stainName = cleanStain(slide.stain_name);
    const sampleUrl =
        sample.sample_id && !isUnmatchedSample
            ? buildSampleUrl(studyId, sample.sample_id, patientId)
            : undefined;
    const block = normalizeBlockLabel(slide.block_label, slide.block_number);
    // The block has its own row; the Sample row's hover adds only the sample type.
    const sampleTip = sample.sample_type
        ? `Type: ${sample.sample_type}`
        : undefined;

    // A generated "Part <n>" description names no anatomical site and repeats the Part row.
    const partDesc = realPartDescription(slide.part_description);
    const part = slide.part_number || partDesc;
    const matchLevel = slide.match_level;

    const rows: MetaRow[] = [
        {
            label: 'Stain',
            labelTip: 'Staining protocol used for this slide',
            value: stainValue(stainBadge, stainName),
            valueTip: `Stain group: ${stainBadge}. Stain: ${stainName ||
                '—'}. ${stainHelpText(slide.stain_kind)}`,
        },
        {
            label: 'Sample',
            labelTip: sampleUrl
                ? sampleTip
                    ? 'Click for cBioPortal sample view — hover for sample type'
                    : 'Click for cBioPortal sample view'
                : 'Tumor sample identifier',
            value: isUnmatchedSample
                ? 'Unmatched pathology slides'
                : sample.sample_id || '—',
            valueTip: sampleTip,
            href: sampleUrl,
        },
    ];
    const timeline = isUnmatchedSample
        ? undefined
        : buildSampleTimelineRow(sampleTimeline);
    if (timeline) {
        rows.push(timeline);
    }
    if (part) {
        rows.push({
            label: 'Part',
            labelTip:
                'The part this slide comes from, often called the specimen. Tissue removed in a biopsy or surgery is divided into parts, separate pieces of tissue, often from different sites.',
            value: part,
        });
    }
    if (block) {
        rows.push({
            label: 'Block',
            labelTip:
                'The paraffin block this slide was cut from. Each part is embedded in one or more blocks, and slides are thin sections cut from a block.',
            value: blockName(block),
        });
    }
    if (matchLevel === 'BLOCK' || matchLevel === 'PART') {
        rows.push({
            label: 'Match',
            labelTip:
                'How closely this slide matches the tissue that was sequenced for this sample: Block-matched (cut from the sequenced block) is closer than Part-matched (same part, block not known).',
            value: matchLevel === 'BLOCK' ? 'Block-matched' : 'Part-matched',
            valueTip: matchLevelHelpText(matchLevel),
        });
    }
    if (partDesc) {
        rows.push({
            label: 'Anatomical site',
            labelTip:
                'Pathology part description — which anatomical site this slide was cut from',
            value: partDesc,
        });
    }
    if (slide.slide_key) {
        rows.push({
            label: 'Slide ID',
            labelTip:
                'De-identified slide ID, the same one shown in the study slide table and used in slide links',
            value: formatSlideId(slide.slide_key),
        });
    }

    return freezeMetaRows(rows);
}

/**
 * One row for when the slide's matched sample was collected and sequenced,
 * from the patient timeline, or undefined when it has neither.
 */
function buildSampleTimelineRow(
    sampleTimeline: WsiSampleTimeline | undefined
): MetaRow | undefined {
    const days: Array<[string, number]> = [];
    if (sampleTimeline?.acquisitionDays != null) {
        days.push(['tissue collected', sampleTimeline.acquisitionDays]);
    }
    if (sampleTimeline?.sequencingDays != null) {
        days.push(['sequenced', sampleTimeline.sequencingDays]);
    }
    if (days.length === 0) {
        return undefined;
    }
    // Years past a year, as in the slide list; the tooltip keeps the days.
    const exact = days
        .map(([what, day]) => `${what} ${formatDaysSinceDiagnosis(day)}`)
        .join(' · ');
    return {
        label: 'Sample dates',
        labelTip:
            'When the sequenced sample this slide is matched to was collected and sequenced',
        value: days
            .map(
                ([what, day]) => `${what} ${formatDaysSinceDiagnosisShort(day)}`
            )
            .join(' · '),
        valueTip: `Exact days: ${exact}. ${DAY_ZERO_TOOLTIP}`,
    };
}

/** `value` rounded to at most `digits` decimals, without trailing zeros. */
function roundTo(value: number, digits: number): string {
    return String(Number(value.toFixed(digits)));
}

function parseNumber(value: string): number | undefined {
    const parsed = value.trim() === '' ? NaN : Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/** Tumor purity as a percentage; a value of at most 1 is a fraction. */
export function formatTumorPurity(value: string): string {
    const purity = parseNumber(value);
    if (purity === undefined) return value;
    return `${roundTo(purity <= 1 ? purity * 100 : purity, 0)}%`;
}

/** TMB to one decimal, in mutations per megabase. */
export function formatTmb(value: string): string {
    const tmb = parseNumber(value);
    return `${tmb === undefined ? value : roundTo(tmb, 1)} mut/Mb`;
}

/** MSI score to two decimals. */
export function formatMsiScore(value: string): string {
    const score = parseNumber(value);
    return score === undefined ? value : roundTo(score, 2);
}

/** The Molecular section's summary rows of the sample. */
export function buildSeqRows(sample: Sample, sampleUrl?: string): MetaRow[] {
    const rows: MetaRow[] = [];
    if (sample.tumor_purity) {
        rows.push({
            label: 'Tumor purity',
            labelTip: 'Estimated fraction of tumor cells in this sample',
            value: formatTumorPurity(sample.tumor_purity),
        });
    }
    if (sample.tmb_score) {
        rows.push({
            label: 'TMB',
            labelTip: sampleUrl
                ? 'Tumor mutational burden (nonsynonymous): click to view the sample in cBioPortal'
                : 'Tumor mutational burden (nonsynonymous)',
            value: formatTmb(sample.tmb_score),
            href: sampleUrl,
        });
    }
    if (sample.msi_type) {
        rows.push({
            label: 'MSI',
            labelTip: 'Microsatellite instability status',
            value: sample.msi_type,
        });
    }
    if (sample.msi_score) {
        rows.push({
            label: 'MSI score',
            labelTip: 'Microsatellite instability score',
            value: formatMsiScore(sample.msi_score),
        });
    }
    if (
        sample.metastatic_site &&
        sample.metastatic_site.toLowerCase() !== 'not applicable'
    ) {
        rows.push({ label: 'Metastatic site', value: sample.metastatic_site });
    }
    return freezeMetaRows(rows);
}
