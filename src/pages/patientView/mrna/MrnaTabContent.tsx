import * as React from 'react';
import _ from 'lodash';
import { observer, Observer } from 'mobx-react';
import { action, computed, makeObservable, observable } from 'mobx';
import {
    VictoryArea,
    VictoryAxis,
    VictoryChart,
    VictoryContainer,
    VictoryLabel,
    VictoryLine,
    VictoryScatter,
} from 'victory';
import {
    axisTickLabelStyles,
    CBIOPORTAL_VICTORY_THEME,
    CheckedSelect,
    computeLogFloor,
    DefaultTooltip,
    formatValueTick,
    getTextWidth,
    logValueTicks,
} from 'cbioportal-frontend-commons';
import {
    DiscreteCopyNumberData,
    Gene,
    Mutation,
    NumericGeneMolecularData,
    StructuralVariant,
} from 'cbioportal-ts-api-client';
import {
    tooltipMutationsSection,
    tooltipCnaSection,
    tooltipSvSection,
} from 'shared/components/plots/PlotsTabUtils';
import { Modal, Button } from 'react-bootstrap';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import ChartContainer from 'shared/components/ChartContainer/ChartContainer';
import { SampleLabelHTML } from 'shared/components/sampleLabel/SampleLabel';
import SampleInline from 'pages/patientView/patientHeader/SampleInline';
import SampleManager from 'pages/patientView/SampleManager';
import { PatientViewPageStore } from 'pages/patientView/clinicalInformation/PatientViewPageStore';
import {
    ReferenceCohort,
    ReferenceCohortMode,
} from 'pages/patientView/clinicalInformation/PatientViewPlotsStore';
import ReferenceCohortModal from 'pages/patientView/mrna/ReferenceCohortModal';
import MolecularProfileSelector from 'shared/components/MolecularProfileSelector';
import InfoIcon from 'shared/components/InfoIcon';
import MrnaGeneListSelect, {
    IGeneListOption,
    sameGeneSet,
} from 'pages/patientView/mrna/MrnaGeneListSelect';
import MrnaCustomGeneListEditor from 'pages/patientView/mrna/MrnaCustomGeneListEditor';
import {
    MRNA_TAB_PICKER_GENE_GROUPS,
    MRNA_TAB_PATIENT_GENE_GROUPS,
} from 'pages/patientView/mrna/mrnaTabGeneGroups';

// Wraps a react-select1-based dropdown (the mRNA profile picker and the
// reference-cohort picker) so its open menu always paints above the
// expression table's sticky header. react-select1 has no portalling support
// (unlike the modern react-select library — see the menuPortalTarget fix
// once used for this tab's old gene picker), and its menu is just
// position:absolute relative to the Select control itself, so it otherwise
// inherits whatever stacking context its nearest ancestor happens to
// establish. LazyMobXTable's sticky column header sits at z-index 10 (see
// lazyMobXTable/styles.scss), which was winning over the menu's own
// z-index:1 and visually clipping its last row(s).
//
// This needs to stay comfortably BELOW 1070 too — that's rc-tooltip's own
// default z-index (see DefaultTooltip's bootstrap_white.css), and its
// popups are portalled straight to <body>, so any value at or above it
// would let our dropdown's menu paint over every tooltip on the page (the
// sample-label tooltip included) instead of the other way around. 20 is
// comfortably inside that (10, 1070) window.
const DROPDOWN_WRAPPER_STYLE: React.CSSProperties = {
    width: 400,
    position: 'relative',
    zIndex: 20,
};

// The mRNA profile picker sits above the reference-cohort picker in the
// header, so when its menu opens downward it can visually overlap the
// cohort picker below — but not the other way around, since the cohort
// picker's own menu only ever opens further down the page. A strictly
// higher static z-index for the profile picker's wrapper is therefore
// enough to always keep it on top, without needing to track which of the
// two dropdowns is currently open.
const MRNA_PROFILE_DROPDOWN_WRAPPER_STYLE: React.CSSProperties = {
    ...DROPDOWN_WRAPPER_STYLE,
    zIndex: (DROPDOWN_WRAPPER_STYLE.zIndex as number) + 1,
};

// The gene-list picker sits below the reference-cohort picker, so it stays
// one step under it for the same reason.
const GENE_LIST_DROPDOWN_WRAPPER_STYLE: React.CSSProperties = {
    ...DROPDOWN_WRAPPER_STYLE,
    zIndex: (DROPDOWN_WRAPPER_STYLE.zIndex as number) - 1,
};

// Largest custom gene list the picker will plot. The largest predefined list
// has ~180 genes, so this stays comfortably above that.
const GENES_SELECTION_MAX_GENES = 200;

// Hard cap on how many genes the chart will draw at once. Selecting more than
// this still works — only the first MAX_PLOT_GENES are plotted, and a message
// tells the user the rest are omitted. Keeps the chart legible and responsive.
const MAX_PLOT_GENES = 50;

interface IOutlierGene {
    symbol: string;
    entrezGeneId: number;
    // Most extreme cohort percentile across the patient's highlighted samples,
    // and which sample produced it.
    percentile: number;
    direction: 'high' | 'low';
    sampleId: string;
}

interface IMrnaTabContentProps {
    store: PatientViewPageStore;
    sampleManager: SampleManager | null;
}

interface ICohortStats {
    median: number;
    mad: number;
    sortedTransformed: number[];
    sortedRaw: number[];
}

interface IPatientSampleScore {
    value: number;
    z: number;
    percentile: number;
}

interface IBoxDatum {
    x: number;
    stroke: string;
    min: number;
    q1: number;
    median: number;
    q3: number;
    max: number;
}

interface IPoint {
    x: number;
    y: number;
    sampleId?: string;
    // Carried for the highlighted-sample tooltip so it can show the raw
    // expression value, the gene, and the patient z-score vs cohort, plus
    // look up co-expression suggestions keyed by entrez id.
    rawValue?: number;
    geneSymbol?: string;
    entrezGeneId?: number;
    // The reference cohort this point is plotted in.
    cohortMode?: ReferenceCohortMode;
    cohortLabel?: string;
    zScore?: number;
    percentile?: number;
    // The sample's other alterations in this row's gene, for the bubble
    // tooltip (only attached to highlighted points). Shaped by the plots store
    // for the plots-tab tooltip section helpers.
    mutations?: Mutation[];
    copyNumberAlterations?: DiscreteCopyNumberData[];
    structuralVariants?: StructuralVariant[];
}

const RED = '#e8493a';
// Half-height of the jitter band around a gene row. Kept below the box
// half-height (h in boxLines) so the jittered cohort dots stay inside the box.
const BOX_BAND = 0.18;

// Colors of a reference cohort's box, cohort dots and violin. With a single
// cohort everything is drawn in the neutral grays; with several, each cohort
// gets its own hue ("all" stays gray).
interface ICohortColors {
    box: string;
    dots: string;
    violinFill: string;
    violinStroke: string;
}
const NEUTRAL_COHORT_COLORS: ICohortColors = {
    box: '#333333',
    dots: '#7e7e7e',
    violinFill: '#bdbdbd',
    violinStroke: '#8a8a8a',
};
const COHORT_COLORS: { [mode in ReferenceCohortMode]: ICohortColors } = {
    'cancer-type-detailed': {
        box: '#2b5ca8',
        dots: '#3366cc',
        violinFill: '#9fb7e5',
        violinStroke: '#3366cc',
    },
    'cancer-type': {
        box: '#b35f00',
        dots: '#e08a1e',
        violinFill: '#f3c58a',
        violinStroke: '#e08a1e',
    },
    all: NEUTRAL_COHORT_COLORS,
};
// Gap between the cohort groups of neighboring genes, in category units
// (one unit per cohort box).
const COHORT_GROUP_GAP = 1;
// Matches the axis line color of CBIOPORTAL_VICTORY_THEME.
const GENE_AXIS_COLOR = 'black';
const OUTLIER_HI_PERCENTILE = 0.95; // patient ≥ 95th percentile = over-expressed
const OUTLIER_LO_PERCENTILE = 0.05; // patient ≤ 5th percentile = under-expressed

// Linear-interpolation quantile over an already-sorted ascending array.
function quantileSorted(sorted: number[], q: number): number {
    if (sorted.length === 0) {
        return 0;
    }
    const pos = (sorted.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    const next = sorted[base + 1];
    return next !== undefined
        ? sorted[base] + rest * (next - sorted[base])
        : sorted[base];
}

// Median absolute deviation — robust spread measure used by the patient
// z-score score.
function madOf(values: number[], median: number): number {
    if (values.length === 0) return 0;
    const dev = values.map(v => Math.abs(v - median));
    dev.sort((a, b) => a - b);
    return quantileSorted(dev, 0.5);
}

// Sample standard deviation of an array.
function stdDev(values: number[]): number {
    const n = values.length;
    if (n < 2) return 0;
    const mean = values.reduce((a, b) => a + b, 0) / n;
    const variance =
        values.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (n - 1);
    return Math.sqrt(variance);
}

// Gaussian kernel density estimate of `values` evaluated at each point of
// `grid`. Used to draw the violin shapes.
function gaussianKde(
    values: number[],
    grid: number[],
    bandwidth: number
): number[] {
    const n = values.length;
    if (n === 0 || bandwidth <= 0) {
        return grid.map(() => 0);
    }
    const norm = 1 / (n * bandwidth * Math.sqrt(2 * Math.PI));
    return grid.map(g => {
        let sum = 0;
        for (let i = 0; i < n; i++) {
            const u = (g - values[i]) / bandwidth;
            sum += Math.exp(-0.5 * u * u);
        }
        return norm * sum;
    });
}

// Renders a violin outline as a single filled SVG <path>, drawing the points
// in the given order (unlike VictoryLine, which reorders by the independent
// axis and scrambles the mirrored outline). Used for the swapped layout, where
// VictoryArea — which only fills along the x-axis — can't make a vertical
// violin. Victory injects `scale` into chart children, mapping data → pixels.
const ViolinShape: React.FunctionComponent<any> = props => {
    const { points, scale, style } = props;
    if (!scale || !points || points.length === 0) {
        return null;
    }
    // Victory injects a `parent` style key into children; drop it so it isn't
    // applied as an (invalid) SVG style on the path.
    const { parent, ...pathStyle } = style || {};
    const d =
        points
            .map(
                (p: IPoint, i: number) =>
                    `${i === 0 ? 'M' : 'L'} ${scale.x(p.x)} ${scale.y(p.y)}`
            )
            .join(' ') + ' Z';
    return <path d={d} style={pathStyle} />;
};

// Tooltip overlay with a gene's OncoKB summary and background. `curated` is an
// OncoKB CuratedGene with summary/background strings.
function geneBackgroundOverlay(symbol: string, curated: any): JSX.Element {
    return (
        <div style={{ maxWidth: 360, fontWeight: 'normal' }}>
            <div style={{ fontWeight: 'bold', marginBottom: 4 }}>{symbol}</div>
            {curated.summary && (
                <div style={{ marginBottom: 6 }}>{curated.summary}</div>
            )}
            {curated.background && (
                <div style={{ fontSize: 12, color: '#555' }}>
                    {curated.background}
                </div>
            )}
            <div style={{ fontSize: 11, color: '#888', marginTop: 6 }}>
                Source: OncoKB
            </div>
        </div>
    );
}

// Custom axis tick label for gene rows: a VictoryLabel that, when OncoKB
// curates the gene, also shows the gene's summary/background on hover (no
// icon — hovering the gene name itself triggers it). Victory supplies the
// positioning props (x/y/text/style); the OncoKB lookup comes in as a prop.
// Gene tick label style. The font family is set explicitly so the rendered
// labels match the font the left padding is measured with.
// One tick of the hand-drawn bottom value axis (VictoryChart allows only one
// independent VictoryAxis, which is drawn along the top): a tick mark below
// the axis line and the formatted value under it.
const BottomValueTick: React.FunctionComponent<any> = ({
    x,
    y,
    datum,
    ticks,
}) => (
    <g>
        <line x1={x} y1={y} x2={x} y2={y + 4} stroke="black" />
        <text
            x={x}
            y={y + 16}
            textAnchor="middle"
            style={{
                fontFamily: axisTickLabelStyles.fontFamily,
                fontSize: axisTickLabelStyles.fontSize,
                fill: axisTickLabelStyles.fill,
            }}
        >
            {formatValueTick(datum.x, undefined, ticks)}
        </text>
    </g>
);

const GENE_LABEL_STYLE = {
    fontFamily: axisTickLabelStyles.fontFamily,
    fontSize: 12,
    fill: '#333',
};

const GENE_REMOVE_GAP = 16;
// x position (in chart coordinates) of the remove control beside each gene.
const GENE_REMOVE_X = 10;

const GeneTickLabel: React.FunctionComponent<any> = props => {
    const { oncokbGeneBySymbol, onRemove, removeX, ...labelProps } = props;
    const raw = labelProps.text;
    const symbol = String(Array.isArray(raw) ? raw[0] : raw || '');
    const curated =
        oncokbGeneBySymbol && oncokbGeneBySymbol[symbol.toUpperCase()];
    const label = <VictoryLabel {...labelProps} />;
    const labelWithInfo =
        !curated || (!curated.summary && !curated.background) ? (
            label
        ) : (
            <DefaultTooltip
                placement="top"
                mouseEnterDelay={0.2}
                overlay={geneBackgroundOverlay(symbol, curated)}
            >
                <g style={{ cursor: 'pointer' }}>{label}</g>
            </DefaultTooltip>
        );
    if (!onRemove || typeof removeX !== 'number') {
        return labelWithInfo;
    }
    return (
        <g>
            {labelWithInfo}
            <g
                className="mrna-gene-remove"
                data-test="mrna-gene-remove"
                style={{ cursor: 'pointer' }}
                onClick={() => onRemove(symbol)}
            >
                <title>{`Remove ${symbol}`}</title>
                <rect
                    x={removeX - 7}
                    y={labelProps.y - 7}
                    width={14}
                    height={14}
                    fill="transparent"
                />
                <text
                    x={removeX}
                    y={labelProps.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={13}
                    fill="#aaa"
                >
                    ×
                </text>
            </g>
        </g>
    );
};

// Fraction of cohort values <= the patient value, using a binary search on
// an already-sorted ascending array.
function percentileOf(value: number, sorted: number[]): number {
    if (sorted.length === 0) return 0;
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (sorted[mid] <= value) lo = mid + 1;
        else hi = mid;
    }
    return lo / sorted.length;
}

// Modified z-score: 0.6745·(x − median)/MAD. The 0.6745 calibrates MAD so the
// score is on the same scale as the classical z for normally-distributed data
// while staying robust to long tails common in expression data.
function robustZ(value: number, median: number, mad: number): number {
    const denom = mad > 0 ? mad : 1e-9;
    return (0.6745 * (value - median)) / denom;
}

// Short, readable rendering of an mRNA expression value for the bubble
// tooltip — fixed notation for typical microarray/log-ratio ranges, exponential
// for tiny non-zero values that would otherwise round to 0.00.
function formatExpressionValue(v: number): string {
    if (!Number.isFinite(v)) return String(v);
    const abs = Math.abs(v);
    if (abs >= 100) return v.toFixed(0);
    if (abs >= 10) return v.toFixed(1);
    if (abs > 0 && abs < 0.005) return v.toExponential(2);
    return v.toFixed(2);
}

// Compact text for a numeric range from a DataFilterValue ({start,end}).
function formatRange(start?: number, end?: number): string {
    const lo =
        start !== undefined && !isNaN(start as number) ? String(start) : '−∞';
    const hi = end !== undefined && !isNaN(end as number) ? String(end) : '+∞';
    return `${lo}–${hi}`;
}

// Deterministic [0,1) hash so jitter is stable across renders.
function hash01(s: string): number {
    let h = 0;
    for (let i = 0; i < s.length; i++) {
        h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
    }
    return ((h >>> 0) % 10000) / 10000;
}

// Victory data component: render the numbered sample bubble at the point.
// Reuses the same SampleInline + SampleLabelHTML the patient header uses, so
// the bubble color and size match the header strip. The hover tooltip drops
// SampleInline's clinical-data table in favor of this gene's expression value,
// the patient z-score, and the sample's other alterations in the gene
// (mutations / CNA / SVs), rendered with the Plots-tab tooltip section helpers.
const BUBBLE_SIZE = 12;
const HighlightSampleMarker: React.FunctionComponent<any> = props => {
    const { x, y, datum, sampleManager } = props;
    if (x == null || y == null || !datum) {
        return null;
    }
    const sampleId: string = datum.sampleId;
    const label = (sampleManager && sampleManager.sampleLabels[sampleId]) || '';
    const color =
        (sampleManager && sampleManager.sampleColors[sampleId]) || RED;
    const sample =
        sampleManager &&
        sampleManager.samples.find((s: any) => s.id === sampleId);
    const bubble = (
        <SampleLabelHTML label={label} color={color} fillOpacity={1} />
    );
    const lines: React.ReactNode[] = [];
    if (datum.geneSymbol && datum.rawValue !== undefined) {
        lines.push(
            <div key="value">
                {datum.geneSymbol} expression:{' '}
                {formatExpressionValue(datum.rawValue)}
            </div>
        );
    }
    if (datum.zScore !== undefined && datum.percentile !== undefined) {
        const sign = datum.zScore >= 0 ? '+' : '−';
        const pct = Math.round(datum.percentile * 100);
        lines.push(
            <div key="z">
                z = {sign}
                {Math.abs(datum.zScore).toFixed(2)} ({pct}th percentile in{' '}
                {datum.cohortLabel || 'cohort'})
            </div>
        );
    }
    // This sample's other alterations in the row's gene, rendered with the same
    // section helpers the results-view Plots tab uses. The minimal datum is
    // marked profiled so the helpers list only alterations that exist (rather
    // than emitting "Not profiled" lines). Cast to any: the patient's raw
    // mutation/CNA data is structurally compatible with what the helpers read,
    // but not the fully-annotated plot types.
    const altDatum: any = {
        mutations: datum.mutations || [],
        copyNumberAlterations: datum.copyNumberAlterations || [],
        structuralVariants: datum.structuralVariants || [],
        isProfiledMutations: true,
        isProfiledCna: true,
        isProfiledStructuralVariants: true,
    };
    const mutationsSection = tooltipMutationsSection(altDatum);
    const cnaSection = tooltipCnaSection(altDatum);
    const svSection = tooltipSvSection(altDatum);
    if (mutationsSection || cnaSection || svSection) {
        lines.push(
            <div
                key="alts"
                style={{
                    marginTop: 5,
                    paddingTop: 4,
                    borderTop: '1px solid #eee',
                }}
            >
                <div style={{ color: '#888', marginBottom: 2 }}>
                    Alterations in {datum.geneSymbol}:
                </div>
                {mutationsSection}
                {!!mutationsSection && (!!cnaSection || !!svSection) && <br />}
                {cnaSection}
                {!!cnaSection && !!svSection && <br />}
                {svSection}
            </div>
        );
    }
    const extraBody = lines.length > 0 ? <>{lines}</> : undefined;
    return (
        <foreignObject
            x={x - BUBBLE_SIZE / 2}
            y={y - BUBBLE_SIZE / 2}
            width={BUBBLE_SIZE}
            height={BUBBLE_SIZE}
            style={{ overflow: 'visible' }}
        >
            {/* Flex-center the bubble in the box (and zero the line-height) so
                the inline <svg> isn't pushed down by the line-box baseline/
                descender gap, which otherwise makes the icon sit too low. */}
            <div
                style={{
                    width: BUBBLE_SIZE,
                    height: BUBBLE_SIZE,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 0,
                }}
            >
                {sample ? (
                    <SampleInline
                        sample={sample}
                        extraTooltipBody={extraBody}
                        hideClinicalTable={true}
                    >
                        {bubble}
                    </SampleInline>
                ) : (
                    bubble
                )}
            </div>
        </foreignObject>
    );
};

// Two-pane dialog for finding genes co-expressed with anything currently on
// the chart. Left pane lists the chart's genes; clicking one triggers a lazy
// per-gene fetch and reveals top-correlated genes on the right. The user
// checks any subset and confirms to add them as new chart rows.
const CoExpressionDialog: React.FunctionComponent<{
    isOpen: boolean;
    onClose: () => void;
    chartGenes: { symbol: string; entrezGeneId: number }[];
    plotsStore: any;
    allGenesByEntrezId: { [k: number]: Gene };
    onAddGenes: (symbols: string[]) => void;
}> = observer(props => {
    const {
        isOpen,
        onClose,
        chartGenes,
        plotsStore,
        allGenesByEntrezId,
        onAddGenes,
    } = props;
    const [selectedEnt, setSelectedEnt] = React.useState<number | undefined>(
        undefined
    );
    const [picked, setPicked] = React.useState<Set<string>>(new Set());
    React.useEffect(() => {
        if (!isOpen) {
            setSelectedEnt(undefined);
            setPicked(new Set());
        }
    }, [isOpen]);
    const promise =
        selectedEnt !== undefined
            ? plotsStore.peekCoExpressionsForGene(selectedEnt)
            : undefined;
    const chips: any[] = (promise && promise.result) || [];
    const pending = !!(promise && promise.isPending);
    const selectedGene =
        selectedEnt !== undefined ? allGenesByEntrezId[selectedEnt] : undefined;
    const chipSymbols: string[] = chips
        .map(
            c =>
                allGenesByEntrezId[Number(c.geneticEntityId)] &&
                allGenesByEntrezId[Number(c.geneticEntityId)].hugoGeneSymbol
        )
        .filter(Boolean) as string[];
    const allPicked =
        chipSymbols.length > 0 && chipSymbols.every(s => picked.has(s));
    const togglePick = (sym: string) => {
        const next = new Set(picked);
        if (next.has(sym)) next.delete(sym);
        else next.add(sym);
        setPicked(next);
    };
    const togglePickAll = () => {
        const next = new Set(picked);
        if (allPicked) chipSymbols.forEach(s => next.delete(s));
        else chipSymbols.forEach(s => next.add(s));
        setPicked(next);
    };
    return (
        <Modal show={isOpen} onHide={onClose} bsSize="large">
            <Modal.Header closeButton>
                <Modal.Title>Find co-expressed genes</Modal.Title>
            </Modal.Header>
            <Modal.Body style={{ minHeight: 420 }}>
                <div style={{ display: 'flex', gap: 16 }}>
                    <div
                        style={{
                            flex: '0 0 200px',
                            borderRight: '1px solid #eee',
                            paddingRight: 12,
                            maxHeight: 480,
                            overflowY: 'auto',
                        }}
                    >
                        <div style={{ fontWeight: 'bold', marginBottom: 8 }}>
                            Chart genes
                        </div>
                        <ul
                            style={{
                                listStyle: 'none',
                                padding: 0,
                                margin: 0,
                            }}
                        >
                            {chartGenes.map(g => (
                                <li
                                    key={g.entrezGeneId}
                                    onClick={() => {
                                        setSelectedEnt(g.entrezGeneId);
                                        plotsStore.requestCoExpressionsForGene(
                                            g.entrezGeneId
                                        );
                                    }}
                                    style={{
                                        padding: '6px 8px',
                                        cursor: 'pointer',
                                        borderRadius: 3,
                                        background:
                                            selectedEnt === g.entrezGeneId
                                                ? '#e8f0ff'
                                                : 'transparent',
                                        fontWeight:
                                            selectedEnt === g.entrezGeneId
                                                ? 'bold'
                                                : 'normal',
                                    }}
                                >
                                    {g.symbol}
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                        {selectedEnt === undefined && (
                            <div style={{ color: '#888', padding: 12 }}>
                                Select a gene to see its top-correlated genes in
                                the cohort.
                            </div>
                        )}
                        {selectedEnt !== undefined && pending && (
                            <LoadingIndicator
                                isLoading={true}
                                size="big"
                                center
                            />
                        )}
                        {selectedEnt !== undefined && !pending && (
                            <>
                                <div
                                    style={{
                                        fontWeight: 'bold',
                                        marginBottom: 8,
                                    }}
                                >
                                    Top correlated with{' '}
                                    {(selectedGene &&
                                        selectedGene.hugoGeneSymbol) ||
                                        selectedEnt}
                                    <span
                                        style={{
                                            fontWeight: 'normal',
                                            color: '#888',
                                            marginLeft: 6,
                                        }}
                                    >
                                        ({chipSymbols.length} genes)
                                    </span>
                                </div>
                                {chipSymbols.length === 0 ? (
                                    <div style={{ color: '#888' }}>
                                        No strong correlations in this cohort.
                                    </div>
                                ) : (
                                    <>
                                        <label
                                            style={{
                                                display: 'block',
                                                marginBottom: 8,
                                                fontWeight: 'normal',
                                            }}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={allPicked}
                                                onChange={togglePickAll}
                                                style={{ marginRight: 6 }}
                                            />
                                            Select all
                                        </label>
                                        <ul
                                            style={{
                                                listStyle: 'none',
                                                padding: 0,
                                                margin: 0,
                                            }}
                                        >
                                            {chips.map((c: any) => {
                                                const ent = Number(
                                                    c.geneticEntityId
                                                );
                                                const sym =
                                                    (allGenesByEntrezId[ent] &&
                                                        allGenesByEntrezId[ent]
                                                            .hugoGeneSymbol) ||
                                                    `${ent}`;
                                                const rho =
                                                    c.spearmansCorrelation;
                                                const sign =
                                                    rho >= 0 ? '+' : '−';
                                                const onChart = chartGenes.some(
                                                    g => g.entrezGeneId === ent
                                                );
                                                return (
                                                    <li
                                                        key={ent}
                                                        style={{
                                                            padding: '4px 0',
                                                        }}
                                                    >
                                                        <label
                                                            style={{
                                                                display: 'flex',
                                                                alignItems:
                                                                    'center',
                                                                gap: 8,
                                                                fontWeight:
                                                                    'normal',
                                                                cursor: onChart
                                                                    ? 'default'
                                                                    : 'pointer',
                                                                opacity: onChart
                                                                    ? 0.55
                                                                    : 1,
                                                            }}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                disabled={
                                                                    onChart
                                                                }
                                                                checked={picked.has(
                                                                    sym
                                                                )}
                                                                onChange={() =>
                                                                    togglePick(
                                                                        sym
                                                                    )
                                                                }
                                                            />
                                                            <span
                                                                style={{
                                                                    fontWeight:
                                                                        'bold',
                                                                    minWidth: 110,
                                                                }}
                                                            >
                                                                {sym}
                                                            </span>
                                                            <span
                                                                style={{
                                                                    color:
                                                                        '#888',
                                                                    fontVariantNumeric:
                                                                        'tabular-nums',
                                                                }}
                                                            >
                                                                ρ = {sign}
                                                                {Math.abs(
                                                                    rho
                                                                ).toFixed(2)}
                                                            </span>
                                                            {onChart && (
                                                                <span
                                                                    style={{
                                                                        color:
                                                                            '#888',
                                                                        fontSize: 11,
                                                                    }}
                                                                >
                                                                    already on
                                                                    chart
                                                                </span>
                                                            )}
                                                        </label>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </>
                                )}
                            </>
                        )}
                    </div>
                </div>
            </Modal.Body>
            <Modal.Footer>
                <Button onClick={onClose}>Cancel</Button>
                <Button
                    bsStyle="primary"
                    disabled={picked.size === 0}
                    onClick={() => {
                        onAddGenes([...picked]);
                        onClose();
                    }}
                >
                    Add {picked.size} gene{picked.size === 1 ? '' : 's'} to
                    chart
                </Button>
            </Modal.Footer>
        </Modal>
    );
});

// Dialog that surfaces genes where the patient's highlighted sample(s) sit in
// the tail of the cohort expression distribution (top or bottom 5% by
// percentile). The user checks any subset and confirms to add them as new
// chart rows. Mirrors CoExpressionDialog's checklist/add affordances.
const OutlierGeneDialog: React.FunctionComponent<{
    isOpen: boolean;
    onClose: () => void;
    isLoading: boolean;
    outlierGenes: IOutlierGene[];
    chartGeneEntrezIds: Set<number>;
    sampleManager: SampleManager | null;
    multipleSamples: boolean;
    onAddGenes: (symbols: string[]) => void;
}> = observer(props => {
    const {
        isOpen,
        onClose,
        isLoading,
        outlierGenes,
        chartGeneEntrezIds,
        sampleManager,
        multipleSamples,
        onAddGenes,
    } = props;
    const [picked, setPicked] = React.useState<Set<string>>(new Set());
    React.useEffect(() => {
        if (!isOpen) {
            setPicked(new Set());
        }
    }, [isOpen]);

    const high = outlierGenes.filter(g => g.direction === 'high');
    const low = outlierGenes.filter(g => g.direction === 'low');
    // Genes not already on the chart are the only ones "Select all" touches.
    const addable = outlierGenes.filter(
        g => !chartGeneEntrezIds.has(g.entrezGeneId)
    );
    const allPicked =
        addable.length > 0 && addable.every(g => picked.has(g.symbol));
    const togglePick = (sym: string) => {
        const next = new Set(picked);
        if (next.has(sym)) next.delete(sym);
        else next.add(sym);
        setPicked(next);
    };
    const togglePickAll = () => {
        const next = new Set(picked);
        if (allPicked) addable.forEach(g => next.delete(g.symbol));
        else addable.forEach(g => next.add(g.symbol));
        setPicked(next);
    };

    const subject = multipleSamples ? 'patient' : 'sample';

    const renderRow = (g: IOutlierGene) => {
        const onChart = chartGeneEntrezIds.has(g.entrezGeneId);
        const pct = Math.round(g.percentile * 100);
        const sampleLabel =
            multipleSamples && sampleManager
                ? sampleManager.sampleLabels[g.sampleId]
                : undefined;
        return (
            <li key={g.entrezGeneId} style={{ padding: '4px 0' }}>
                <label
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontWeight: 'normal',
                        cursor: onChart ? 'default' : 'pointer',
                        opacity: onChart ? 0.55 : 1,
                    }}
                >
                    <input
                        type="checkbox"
                        disabled={onChart}
                        checked={picked.has(g.symbol)}
                        onChange={() => togglePick(g.symbol)}
                    />
                    <span style={{ fontWeight: 'bold', minWidth: 110 }}>
                        {g.symbol}
                    </span>
                    <span
                        style={{
                            color: '#888',
                            fontVariantNumeric: 'tabular-nums',
                        }}
                    >
                        {pct}th percentile
                    </span>
                    {sampleLabel && (
                        <span style={{ color: '#888', fontSize: 11 }}>
                            sample {sampleLabel}
                        </span>
                    )}
                    {onChart && (
                        <span style={{ color: '#888', fontSize: 11 }}>
                            already on chart
                        </span>
                    )}
                </label>
            </li>
        );
    };

    const section = (title: string, genes: IOutlierGene[]) => (
        <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 'bold', marginBottom: 8 }}>
                {title}
                <span
                    style={{
                        fontWeight: 'normal',
                        color: '#888',
                        marginLeft: 6,
                    }}
                >
                    ({genes.length} gene{genes.length === 1 ? '' : 's'})
                </span>
            </div>
            {genes.length === 0 ? (
                <div style={{ color: '#888' }}>None</div>
            ) : (
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                    {genes.map(renderRow)}
                </ul>
            )}
        </div>
    );

    return (
        <Modal show={isOpen} onHide={onClose} bsSize="large">
            <Modal.Header closeButton>
                <Modal.Title>Find outlier genes</Modal.Title>
            </Modal.Header>
            <Modal.Body style={{ minHeight: 420 }}>
                {isLoading ? (
                    <LoadingIndicator isLoading={true} size="big" center />
                ) : outlierGenes.length === 0 ? (
                    <div style={{ color: '#888', padding: 12 }}>
                        No genes where this {subject} falls in the top or bottom
                        5% of expression across the study.
                    </div>
                ) : (
                    <>
                        <div style={{ marginBottom: 12, color: '#666' }}>
                            Genes where this {subject} sits in the tail of the
                            study's expression distribution (top or bottom 5%).
                            Percentiles are computed across all profiled samples
                            in the study, not the selected reference cohort.
                        </div>
                        <label
                            style={{
                                display: 'block',
                                marginBottom: 8,
                                fontWeight: 'normal',
                            }}
                        >
                            <input
                                type="checkbox"
                                checked={allPicked}
                                onChange={togglePickAll}
                                style={{ marginRight: 6 }}
                            />
                            Select all
                        </label>
                        <div style={{ display: 'flex', gap: 24 }}>
                            {section('Over-expressed (top 5%)', high)}
                            {section('Under-expressed (bottom 5%)', low)}
                        </div>
                    </>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button onClick={onClose}>Cancel</Button>
                <Button
                    bsStyle="primary"
                    disabled={picked.size === 0}
                    onClick={() => {
                        onAddGenes([...picked]);
                        onClose();
                    }}
                >
                    Add {picked.size} gene{picked.size === 1 ? '' : 's'} to
                    chart
                </Button>
            </Modal.Footer>
        </Modal>
    );
});

@observer
export default class MrnaTabContent extends React.Component<
    IMrnaTabContentProps,
    {}
> {
    private svgContainer: SVGElement | null = null;
    private getSvg = () => this.svgContainer;
    // VictoryContainer's containerRef hands back the wrapper <div>; the <svg>
    // we export for download lives inside it.
    private setSvgContainer = (container: HTMLDivElement | null) => {
        this.svgContainer = container ? container.querySelector('svg') : null;
    };

    constructor(props: IMrnaTabContentProps) {
        super(props);
        makeObservable(this);
    }

    private get plotsStore() {
        return this.props.store.plotsStore;
    }

    // Effective gene rows for the chart, in resolved selection order, deduped,
    // and restricted to genes that actually have expression data.
    // Every selected gene that has expression data, in selection order. This is
    // the full set the user has chosen; the chart draws at most MAX_PLOT_GENES
    // of them (see `genes`).
    @computed get selectedChartGenes(): {
        symbol: string;
        entrezGeneId: number;
    }[] {
        const present = new Set(
            this.plotsStore.mrnaExpressionDataForGenes.result.map(
                d => d.entrezGeneId
            )
        );
        return this.plotsStore.effectiveGeneSymbols
            .map(symbol => {
                const gene = this.plotsStore.mrnaTabGenes.result.find(
                    g => g.hugoGeneSymbol.toUpperCase() === symbol.toUpperCase()
                );
                return gene && present.has(gene.entrezGeneId)
                    ? { symbol, entrezGeneId: gene.entrezGeneId }
                    : null;
            })
            .filter((g): g is { symbol: string; entrezGeneId: number } => !!g);
    }

    // Genes actually drawn on the chart — the selection capped at
    // MAX_PLOT_GENES.
    @computed get genes(): { symbol: string; entrezGeneId: number }[] {
        return this.selectedChartGenes.slice(0, MAX_PLOT_GENES);
    }

    // this.genes in the order the category axis should actually draw them in.
    // In the default (non-swapped) layout the category axis is vertical, and
    // Victory renders index 1 at the bottom with indices increasing upward —
    // so plotting in selection order would read bottom-to-top: backwards from
    // both the natural top-to-bottom reading direction and the table's order.
    // Reversing here makes the chart read top-to-bottom in the same order
    // genes were added (by set/list or individually). Swapped layout doesn't
    // need this: its category axis is horizontal, and left-to-right already
    // reads in selection order.
    @computed get plotGenes(): { symbol: string; entrezGeneId: number }[] {
        return this.plotsStore.swapAxes
            ? this.genes
            : [...this.genes].reverse();
    }

    // True when more genes are selected than the chart can draw.
    @computed get exceedsPlotGeneCap(): boolean {
        return this.selectedChartGenes.length > MAX_PLOT_GENES;
    }

    @observable isCohortModalOpen: boolean = false;

    @action.bound
    openCohortModal() {
        this.isCohortModalOpen = true;
    }

    @action.bound
    closeCohortModal() {
        this.isCohortModalOpen = false;
    }

    // Samples to highlight: in patient mode, all of the patient's samples;
    // in sample mode, only the focused sample.
    @computed get highlightedSampleIds(): Set<string> {
        const { store } = this.props;
        return store.pageMode === 'sample'
            ? new Set([store.sampleId])
            : new Set(store.sampleIds);
    }

    @computed get allValues(): number[] {
        return this.plotsStore.mrnaExpressionDataForGenes.result
            .map(d => d.value)
            .filter(v => !isNaN(v));
    }

    // User-controlled log-scale toggle; defaults to log. When data has
    // negatives (e.g. z-scores), the toggle is force-disabled and the chart
    // falls back to linear regardless of the user's preference.
    // The log / swap-axes / violin toggles and the reference-cohort choice now
    // live on the plots store (PatientViewPlotsStore), which persists them to
    // localStorage as one settings blob. Accessed below via this.plotsStore.

    // Adds one or more hugo symbols to the picker's selection list, skipping
    // any that are already on the chart. Used by the co-expression dialog
    // when the user confirms a multi-select.
    @action.bound
    addGeneSymbolsToChart(symbols: string[]) {
        const onChart = new Set(this.plotsStore.effectiveGeneSymbols);
        const current = this.plotsStore.mrnaTabSelections;
        const currentSet = new Set(current);
        const toAdd = symbols.filter(
            s => !onChart.has(s) && !currentSet.has(s)
        );
        if (toAdd.length === 0) return;
        this.plotsStore.setMrnaTabSelections([...current, ...toAdd]);
    }

    // --- Gene-group "labels" ------------------------------------------------
    // Replaces the old Gene Sets dropdown: each gene group is surfaced as a
    // small chip in the table's Labels column, and a header filter narrows the
    // table to chosen labels. Clicking a chip toggles that group's genes on the
    // chart; clicking a gene row toggles that single gene.

    // Clicking a gene row toggles that single gene's symbol token on the chart.
    @action.bound
    toggleGeneOnChart(symbol: string) {
        const current = this.plotsStore.mrnaTabSelections;
        // Case-insensitive: the row symbol is the canonical Hugo symbol, but
        // the selection may hold the user's own casing (e.g. "tp53").
        const upper = symbol.toUpperCase();
        if (current.some(x => x.toUpperCase() === upper)) {
            this.plotsStore.setMrnaTabSelections(
                current.filter(x => x.toUpperCase() !== upper)
            );
        } else {
            this.plotsStore.setMrnaTabSelections([...current, symbol]);
        }
    }

    @observable coExpressionDialogOpen: boolean = false;

    @action.bound
    openCoExpressionDialog() {
        this.coExpressionDialogOpen = true;
    }

    @action.bound
    closeCoExpressionDialog() {
        this.coExpressionDialogOpen = false;
    }

    @observable outlierDialogOpen: boolean = false;

    @action.bound
    openOutlierDialog() {
        this.outlierDialogOpen = true;
    }

    @action.bound
    closeOutlierDialog() {
        this.outlierDialogOpen = false;
    }

    // The reference cohorts plotted for each gene, in display order.
    @computed get referenceCohorts(): ReferenceCohort[] {
        return this.plotsStore.referenceCohorts;
    }

    private cohortColors(mode: ReferenceCohortMode): ICohortColors {
        return this.referenceCohorts.length > 1
            ? COHORT_COLORS[mode]
            : NEUTRAL_COHORT_COLORS;
    }

    // Category-axis span of one gene: one unit per cohort box, plus the gap
    // separating it from the next gene when several cohorts are shown.
    @computed get cohortGroupStride(): number {
        const k = Math.max(this.referenceCohorts.length, 1);
        return k > 1 ? k + COHORT_GROUP_GAP : k;
    }

    // Category coordinate of a gene's box for one cohort. Cohorts read in
    // display order: top to bottom in the default layout (where Victory's
    // vertical category axis increases upward), left to right when swapped.
    private categoryCoord(geneIndex: number, cohortIndex: number): number {
        const k = Math.max(this.referenceCohorts.length, 1);
        const within = this.plotsStore.swapAxes
            ? cohortIndex + 1
            : k - cohortIndex;
        return geneIndex * this.cohortGroupStride + within;
    }

    // Category coordinate of the middle of a gene's cohort group, where its
    // label goes.
    private geneCategoryCenter(geneIndex: number): number {
        const k = Math.max(this.referenceCohorts.length, 1);
        return geneIndex * this.cohortGroupStride + (k + 1) / 2;
    }

    // Category coordinate of the outermost box of the plotted genes.
    @computed get categoryExtent(): number {
        const k = Math.max(this.referenceCohorts.length, 1);
        return (this.plotGenes.length - 1) * this.cohortGroupStride + k;
    }

    // Expression values per gene and reference cohort. The data is fetched
    // once for all cohorts' samples; a sample in several (nested) cohorts
    // appears in each of them.
    @computed get expressionByGeneAndCohort(): {
        [entrezGeneId: number]: {
            [mode: string]: NumericGeneMolecularData[];
        };
    } {
        const byEntrez = _.groupBy(
            this.plotsStore.mrnaExpressionDataForGenes.result,
            d => d.entrezGeneId
        );
        const out: {
            [entrezGeneId: number]: {
                [mode: string]: NumericGeneMolecularData[];
            };
        } = {};
        Object.keys(byEntrez).forEach(k => {
            const entrezId = Number(k);
            out[entrezId] = {};
            this.referenceCohorts.forEach(cohort => {
                out[entrezId][cohort.mode] = byEntrez[entrezId].filter(d =>
                    cohort.sampleIds.has(d.sampleId)
                );
            });
        });
        return out;
    }

    private cohortData(
        entrezGeneId: number,
        mode: ReferenceCohortMode
    ): NumericGeneMolecularData[] {
        const byCohort = this.expressionByGeneAndCohort[entrezGeneId];
        return (byCohort && byCohort[mode]) || [];
    }

    // Per-gene, per-cohort stats (median + MAD) computed on log-transformed
    // values when the log toggle is on, so the z-score lives on the same axis
    // the user is looking at. Keyed by entrezGeneId, then cohort mode.
    @computed get geneCohortStats(): {
        [entrezGeneId: number]: { [mode: string]: ICohortStats };
    } {
        const result: {
            [entrezGeneId: number]: { [mode: string]: ICohortStats };
        } = {};
        const transform = (v: number) =>
            this.useLog ? Math.log10(Math.max(v, this.logFloor)) : v;
        Object.keys(this.expressionByGeneAndCohort).forEach(k => {
            const entrezId = Number(k);
            result[entrezId] = {};
            this.referenceCohorts.forEach(cohort => {
                const data = this.cohortData(entrezId, cohort.mode);
                const transformed = data
                    .map(d => transform(d.value))
                    .filter(Number.isFinite)
                    .sort((a, b) => a - b);
                const raw = data
                    .map(d => d.value)
                    .filter(Number.isFinite)
                    .sort((a, b) => a - b);
                if (transformed.length === 0) {
                    result[entrezId][cohort.mode] = {
                        median: 0,
                        mad: 0,
                        sortedTransformed: [],
                        sortedRaw: [],
                    };
                    return;
                }
                const median = quantileSorted(transformed, 0.5);
                result[entrezId][cohort.mode] = {
                    median,
                    mad: madOf(transformed, median),
                    sortedTransformed: transformed,
                    sortedRaw: raw,
                };
            });
        });
        return result;
    }

    // For each (entrezGeneId, cohort mode, patient sampleId), the patient's
    // expression value, its robust z, and its percentile (fraction ≤) within
    // that cohort. Empty if the sample wasn't profiled for that gene.
    @computed get patientSampleScores(): {
        [entrezGeneId: number]: {
            [mode: string]: { [sampleId: string]: IPatientSampleScore };
        };
    } {
        const out: {
            [entrezGeneId: number]: {
                [mode: string]: { [sampleId: string]: IPatientSampleScore };
            };
        } = {};
        const transform = (v: number) =>
            this.useLog ? Math.log10(Math.max(v, this.logFloor)) : v;
        Object.keys(this.expressionByGeneAndCohort).forEach(k => {
            const entrezId = Number(k);
            this.referenceCohorts.forEach(cohort => {
                const stats =
                    this.geneCohortStats[entrezId] &&
                    this.geneCohortStats[entrezId][cohort.mode];
                if (!stats || stats.sortedTransformed.length < 5) return;
                this.cohortData(entrezId, cohort.mode).forEach(d => {
                    if (!this.highlightedSampleIds.has(d.sampleId)) return;
                    if (!Number.isFinite(d.value)) return;
                    const z = robustZ(
                        transform(d.value),
                        stats.median,
                        stats.mad
                    );
                    // Rank on raw values: the log transform preserves order,
                    // but the log floor clamps low values together and would
                    // create ties.
                    const percentile = percentileOf(d.value, stats.sortedRaw);
                    const byCohort = (out[entrezId] = out[entrezId] || {});
                    (byCohort[cohort.mode] = byCohort[cohort.mode] || {})[
                        d.sampleId
                    ] = { value: d.value, z, percentile };
                });
            });
        });
        return out;
    }

    // Entrez ids of the genes currently on the chart, used so the bubble
    // tooltip can quickly tell whether a co-expressed gene is also on chart.
    @computed get chartGeneEntrezIdSet(): Set<number> {
        // Based on the full selection (not the drawn slice), so a gene that is
        // selected but beyond the plot cap still shows as "Remove" in the table.
        return new Set(this.selectedChartGenes.map(g => g.entrezGeneId));
    }

    // The patient's own sample ids, in sample-manager display order, used as
    // the per-sample columns of the expression table.
    @computed get expressionTableSampleIds(): string[] {
        const sm = this.props.sampleManager;
        const patientSampleIds = new Set(this.props.store.sampleIds);
        if (sm) {
            return sm
                .getSampleIdsInOrder()
                .filter(id => patientSampleIds.has(id));
        }
        return this.props.store.sampleIds;
    }

    // Genes where the patient's highlighted sample(s) fall in the top or bottom
    // 5% of expression. Percentiles come from the server-side /mrna-percentile
    // endpoint (0–100 scale, relative to the full ranking-profile population),
    // so no matrix is transferred. For a multi-sample patient, each gene is
    // judged by its most extreme sample. Sorted by how far into the tail the
    // patient sits. Only evaluated (and thus only triggers the fetch) when the
    // dialog observes it.
    @computed get outlierGenes(): IOutlierGene[] {
        const rows = this.plotsStore.mrnaSamplePercentiles.result;
        if (!rows || rows.length === 0) return [];
        const symbolByEntrez = this.plotsStore.allGenesByEntrezId;
        const byEntrez = _.groupBy(rows, r => r.entrezGeneId);
        const out: IOutlierGene[] = [];
        Object.keys(byEntrez).forEach(k => {
            const entrezId = Number(k);
            let best: { percentile: number; sampleId: string } | undefined;
            byEntrez[entrezId].forEach(r => {
                if (!Number.isFinite(r.percentile)) return;
                const percentile = r.percentile / 100; // 0–100 → 0–1
                if (
                    !best ||
                    Math.abs(percentile - 0.5) > Math.abs(best.percentile - 0.5)
                ) {
                    best = { percentile, sampleId: r.sampleId };
                }
            });
            if (!best) return;
            if (
                best.percentile >= OUTLIER_HI_PERCENTILE ||
                best.percentile <= OUTLIER_LO_PERCENTILE
            ) {
                const gene = symbolByEntrez[entrezId];
                out.push({
                    symbol: (gene && gene.hugoGeneSymbol) || `${entrezId}`,
                    entrezGeneId: entrezId,
                    percentile: best.percentile,
                    direction:
                        best.percentile >= OUTLIER_HI_PERCENTILE
                            ? 'high'
                            : 'low',
                    sampleId: best.sampleId,
                });
            }
        });
        return _.orderBy(out, o => Math.abs(o.percentile - 0.5), 'desc');
    }

    @computed get canRenderLog(): boolean {
        const vals = this.allValues;
        const positives = vals.filter(v => v > 0);
        return (
            vals.length > 0 && vals.every(v => v >= 0) && positives.length >= 2
        );
    }

    @computed get useLog(): boolean {
        return this.plotsStore.logScale && this.canRenderLog;
    }

    // Lower bound for the log scale; zeros and values below it render at the
    // bound. Ignores a small fraction of near-zero outliers so they don't
    // stretch the axis (see computeLogFloor).
    @computed get logFloor(): number {
        return computeLogFloor(this.allValues);
    }

    // Clamp a value into the plottable range (log can't render <= 0).
    private clamp(v: number): number {
        return this.useLog ? Math.max(v, this.logFloor) : v;
    }

    @computed get boxData(): IBoxDatum[] {
        const boxes: IBoxDatum[] = [];
        this.plotGenes.forEach((gene, geneIndex) => {
            this.referenceCohorts.forEach((cohort, cohortIndex) => {
                const sorted = _.sortBy(
                    this.cohortData(gene.entrezGeneId, cohort.mode)
                        .map(d => d.value)
                        .filter(v => !isNaN(v))
                );
                if (sorted.length === 0) {
                    return;
                }
                const q1 = quantileSorted(sorted, 0.25);
                const median = quantileSorted(sorted, 0.5);
                const q3 = quantileSorted(sorted, 0.75);
                // Tukey whiskers: extend to the most extreme value within
                // 1.5*IQR; anything beyond stays as an outlier scatter point.
                const iqr = q3 - q1;
                const lowFence = q1 - 1.5 * iqr;
                const highFence = q3 + 1.5 * iqr;
                // Whiskers extend to the most extreme in-fence value on each
                // side; the fallback is the corresponding extreme of the data.
                const whiskerLow = sorted.find(v => v >= lowFence) ?? sorted[0];
                const whiskerHigh =
                    [...sorted].reverse().find(v => v <= highFence) ??
                    sorted[sorted.length - 1];
                boxes.push({
                    x: this.categoryCoord(geneIndex, cohortIndex),
                    stroke: this.cohortColors(cohort.mode).box,
                    min: this.clamp(whiskerLow),
                    q1: this.clamp(q1),
                    median: this.clamp(median),
                    q3: this.clamp(q3),
                    max: this.clamp(whiskerHigh),
                });
            });
        });
        return boxes;
    }

    @computed get cohortPoints(): IPoint[] {
        return this.pointsFor(false);
    }

    @computed get patientPoints(): IPoint[] {
        return this.pointsFor(true);
    }

    private pointsFor(highlighted: boolean): IPoint[] {
        const points: IPoint[] = [];
        const swap = this.plotsStore.swapAxes;
        this.plotGenes.forEach((gene, geneIndex) => {
            this.referenceCohorts.forEach((cohort, cohortIndex) => {
                const row = this.categoryCoord(geneIndex, cohortIndex);
                const scores =
                    this.patientSampleScores[gene.entrezGeneId] &&
                    this.patientSampleScores[gene.entrezGeneId][cohort.mode];
                this.cohortData(gene.entrezGeneId, cohort.mode).forEach(d => {
                    const isHighlighted = this.highlightedSampleIds.has(
                        d.sampleId
                    );
                    if (isHighlighted !== highlighted) {
                        return;
                    }
                    const offset = highlighted
                        ? 0
                        : (hash01(d.sampleId + ':' + d.entrezGeneId) - 0.5) *
                          2 *
                          BOX_BAND;
                    const valueCoord = this.clamp(d.value);
                    const categoryCoord = row + offset;
                    const sampleScore =
                        highlighted && scores && scores[d.sampleId];
                    // Only highlighted points get a tooltip, so only they need
                    // the sample's alterations in this gene.
                    const alterations = highlighted
                        ? this.plotsStore.geneAlterationsForSample(
                              d.sampleId,
                              gene.entrezGeneId
                          )
                        : undefined;
                    // In the default orientation, value is on x and the gene
                    // category on y; swapped flips them.
                    points.push({
                        sampleId: d.sampleId,
                        x: swap ? categoryCoord : valueCoord,
                        y: swap ? valueCoord : categoryCoord,
                        rawValue: d.value,
                        geneSymbol: gene.symbol,
                        entrezGeneId: gene.entrezGeneId,
                        cohortMode: cohort.mode,
                        cohortLabel: cohort.label,
                        zScore: sampleScore ? sampleScore.z : undefined,
                        percentile: sampleScore
                            ? sampleScore.percentile
                            : undefined,
                        mutations: alterations && alterations.mutations,
                        copyNumberAlterations:
                            alterations && alterations.copyNumberAlterations,
                        structuralVariants:
                            alterations && alterations.structuralVariants,
                    });
                });
            });
        });
        return points;
    }

    // The gene axis line as one segment per gene, spanning that gene's
    // cohort boxes, so the axis breaks between genes. Drawn in data
    // coordinates at the low end of the value domain, which is where the
    // gene axis sits (left edge, or bottom when swapped).
    @computed get geneAxisSegments(): JSX.Element[] {
        const swap = this.plotsStore.swapAxes;
        const k = Math.max(this.referenceCohorts.length, 1);
        const valueCoord = this.valueDomain[0];
        const xy = (categoryCoord: number) =>
            swap
                ? { x: categoryCoord, y: valueCoord }
                : { x: valueCoord, y: categoryCoord };
        return this.plotGenes.map((gene, geneIndex) => {
            const start = geneIndex * this.cohortGroupStride + 0.5;
            const end = start + k;
            return (
                <VictoryLine
                    key={`geneAxis${gene.entrezGeneId}`}
                    data={[xy(start), xy(end)]}
                    style={{
                        data: {
                            stroke: GENE_AXIS_COLOR,
                            strokeWidth: 1,
                        },
                    }}
                />
            );
        });
    }

    // Box drawn manually as line segments in (x=value, y=category) space so it
    // stays consistent with the scatter; VictoryBoxPlot's horizontal mode
    // mis-scales its category against the log value axis.
    @computed get boxLines(): JSX.Element[] {
        const h = 0.2268;
        const els: JSX.Element[] = [];
        const swap = this.plotsStore.swapAxes;
        // Each box has a (value, category) coordinate. In the default layout
        // value goes on x and category on y; swap transposes the segment.
        const xy = (valueCoord: number, categoryCoord: number) =>
            swap
                ? { x: categoryCoord, y: valueCoord }
                : { x: valueCoord, y: categoryCoord };
        this.boxData.forEach(box => {
            const row = box.x;
            const stroke = box.stroke;
            const seg = (key: string, a: IPoint, b: IPoint, width: number) =>
                els.push(
                    <VictoryLine
                        key={key}
                        data={[a, b]}
                        style={{ data: { stroke, strokeWidth: width } }}
                    />
                );
            // whisker min -> max along the value axis
            seg(`w${row}`, xy(box.min, row), xy(box.max, row), 1);
            // IQR box outline (two horizontal sides + two vertical sides)
            seg(`t${row}`, xy(box.q1, row + h), xy(box.q3, row + h), 1);
            seg(`bt${row}`, xy(box.q1, row - h), xy(box.q3, row - h), 1);
            seg(`l${row}`, xy(box.q1, row - h), xy(box.q1, row + h), 1);
            seg(`r${row}`, xy(box.q3, row - h), xy(box.q3, row + h), 1);
            // median tick
            seg(
                `m${row}`,
                xy(box.median, row - h),
                xy(box.median, row + h),
                1.8
            );
        });
        return els;
    }

    // Per-gene, per-cohort violin shapes: a kernel-density estimate of the
    // cohort's (log/linear-transformed) expression, drawn as a mirrored,
    // filled outline centered on the box's row. Each violin is normalized to
    // the same max half-width so genes and cohorts are visually comparable.
    // Computed in the same (value, category) space as boxLines so it honors
    // the log scale and the swap-axes toggle.
    @computed get violinShapes(): JSX.Element[] {
        const swap = this.plotsStore.swapAxes;
        const VIOLIN_HALF = 0.42; // max half-width of a violin, in category units
        const GRID = 48; // density samples across the value range
        const xy = (valueCoord: number, categoryCoord: number) =>
            swap
                ? { x: categoryCoord, y: valueCoord }
                : { x: valueCoord, y: categoryCoord };
        const transform = (v: number) =>
            this.useLog ? Math.log10(Math.max(v, this.logFloor)) : v;
        const invTransform = (t: number) => (this.useLog ? Math.pow(10, t) : t);
        const [tLo, tHi] = [
            transform(this.valueDomain[0]),
            transform(this.valueDomain[1]),
        ];
        const els: JSX.Element[] = [];
        this.plotGenes.forEach((gene, geneIndex) => {
            this.referenceCohorts.forEach((cohort, cohortIndex) => {
                const row = this.categoryCoord(geneIndex, cohortIndex);
                const stats =
                    this.geneCohortStats[gene.entrezGeneId] &&
                    this.geneCohortStats[gene.entrezGeneId][cohort.mode];
                const all = stats && stats.sortedTransformed;
                if (!all || all.length < 5) {
                    return;
                }
                // Subsample very large cohorts — the density estimate is
                // stable on a sample and this keeps the per-render cost
                // bounded.
                const vals =
                    all.length > 1500
                        ? all.filter(
                              (_v, idx) =>
                                  idx % Math.ceil(all.length / 1500) === 0
                          )
                        : all;
                const n = vals.length;
                // Silverman's rule-of-thumb bandwidth (robust to outliers via
                // IQR).
                const spread = Math.min(
                    stdDev(vals) || Infinity,
                    (quantileSorted(vals, 0.75) - quantileSorted(vals, 0.25)) /
                        1.34 || Infinity
                );
                const h =
                    !isFinite(spread) || spread === 0
                        ? (vals[n - 1] - vals[0]) / 10 || 1
                        : 0.9 * spread * Math.pow(n, -1 / 5);
                if (!(h > 0)) {
                    return;
                }
                const lo = Math.max(vals[0] - 3 * h, tLo);
                const hi = Math.min(vals[n - 1] + 3 * h, tHi);
                if (!(hi > lo)) {
                    return;
                }
                const grid: number[] = [];
                for (let k = 0; k < GRID; k++) {
                    grid.push(lo + ((hi - lo) * k) / (GRID - 1));
                }
                const dens = gaussianKde(vals, grid, h);
                const maxD = Math.max(...dens) || 1;
                const half = dens.map(d => (d / maxD) * VIOLIN_HALF);
                const colors = this.cohortColors(cohort.mode);
                const style = {
                    data: {
                        fill: colors.violinFill,
                        fillOpacity: 0.5,
                        stroke: colors.violinStroke,
                        strokeWidth: 0.75,
                    },
                };
                const key = `violin${row}`;
                if (!swap) {
                    // Default orientation: value on x. VictoryArea fills
                    // between the upper (y) and lower (y0) density curves
                    // around the box's row — a smooth, properly filled
                    // horizontal violin.
                    const data = grid.map((t, k) => ({
                        x: invTransform(t),
                        y: row + half[k],
                        y0: row - half[k],
                    }));
                    els.push(
                        <VictoryArea
                            key={key}
                            data={data}
                            interpolation="natural"
                            style={style}
                        />
                    );
                } else {
                    // Swapped: value on y. VictoryArea can't fill along y, so
                    // trace the mirrored outline as a single filled SVG path
                    // (ViolinShape keeps the point order; VictoryLine would
                    // reorder by x).
                    const pts: IPoint[] = [];
                    grid.forEach((t, k) => {
                        pts.push(xy(invTransform(t), row + half[k]));
                    });
                    for (let k = grid.length - 1; k >= 0; k--) {
                        pts.push(xy(invTransform(grid[k]), row - half[k]));
                    }
                    els.push(
                        <ViolinShape
                            key={key}
                            points={pts}
                            style={style.data}
                        />
                    );
                }
            });
        });
        return els;
    }

    @computed get valueDomain(): [number, number] {
        const vals = this.allValues;
        const min = _.min(vals) ?? 0;
        const max = _.max(vals) ?? 1;
        if (this.useLog) {
            // pad in log space so the data fills the axis; values clamped to
            // the floor sit just inside the left edge
            const logMin = Math.log10(this.logFloor);
            const logMax = Math.log10(max);
            const pad = Math.max((logMax - logMin) * 0.05, 0.02);
            return [Math.pow(10, logMin - pad), Math.pow(10, logMax + pad)];
        }
        const pad = (max - min) * 0.05 || 1;
        return [min - pad, max + pad];
    }

    // Value-axis ticks, kept deliberately sparse so the bottom axis labels
    // don't crowd (Victory's auto-ticks, and a naive 1-2-5-per-decade rule,
    // are too dense for this chart's width).
    // The value axis along the bottom edge of the plot (non-swapped layout),
    // with the same ticks as the top one. Drawn as chart data because
    // VictoryChart takes a single independent VictoryAxis. Category 0 is the
    // plot's bottom edge (the category domain is only padded at the top).
    @computed get bottomValueAxis(): JSX.Element[] {
        const [lo, hi] = this.valueDomain;
        const ticks = this.valueTicks || [];
        return [
            <VictoryLine
                key="bottomValueAxisLine"
                data={[
                    { x: lo, y: 0 },
                    { x: hi, y: 0 },
                ]}
                style={{ data: { stroke: 'black', strokeWidth: 1 } }}
            />,
            <VictoryScatter
                key="bottomValueAxisTicks"
                data={ticks.map(t => ({ x: t, y: 0 }))}
                dataComponent={<BottomValueTick ticks={ticks} />}
            />,
        ];
    }

    @computed get valueTicks(): number[] | undefined {
        const [lo, hi] = this.valueDomain;
        if (this.useLog) {
            return logValueTicks(lo, hi);
        }
        const span = hi - lo;
        if (!(span > 0)) {
            return undefined;
        }
        // Round the raw step (span / targetTicks) UP to the next 1-2-5 value so
        // the tick count never exceeds the target (rounding down would double
        // it). ~5 ticks across the domain.
        const targetTicks = 5;
        const rawStep = span / targetTicks;
        const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
        const norm = rawStep / mag;
        const niceMul = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
        const step = niceMul * mag;
        const ticks: number[] = [];
        const start = Math.ceil(lo / step) * step;
        for (let v = start; v <= hi + step * 1e-9; v += step) {
            // Snap away float fuzz (and -0) so ticks land on clean values.
            ticks.push(Number(v.toFixed(10)));
        }
        return ticks.length ? ticks : undefined;
    }

    @computed get studyName(): string {
        const { store } = this.props;
        const study = store.studies.result && store.studies.result[0];
        return study ? study.name : store.studyId;
    }

    // Human-readable name of the active reference cohort, used in the title
    // and export filename. When the user has filters selected, we list the
    // chosen values/ranges/genes; otherwise we show the study name.
    @computed get cohortName(): string {
        if (this.referenceCohorts.length > 1) {
            return this.referenceCohorts.map(c => c.label).join(', ');
        }
        const filters = this.plotsStore.selectedClinicalFilters;
        const labels: string[] = [];
        Object.keys(filters).forEach(k => {
            filters[k].forEach(v => {
                if (v.value !== undefined && v.value !== '') {
                    labels.push(v.value);
                } else {
                    labels.push(`${formatRange(v.start, v.end)}`);
                }
            });
        });
        this.plotsStore.selectedMutatedGenes.forEach(g =>
            labels.push(`mutated ${g.hugoGeneSymbol}`)
        );
        this.plotsStore.selectedCNAGenes.forEach(g =>
            labels.push(`CNA ${g.hugoGeneSymbol}`)
        );
        this.plotsStore.selectedSVGenes.forEach(g =>
            labels.push(`SV ${g.hugoGeneSymbol}`)
        );
        if (labels.length === 0) {
            return this.studyName;
        }
        return _.uniq(labels).join(' or ');
    }

    // SVG/PDF download filename. The cohort name is a display string (study
    // name or filter labels) that often contains spaces, slashes, and
    // parentheses, so slugify it to keep the filename clean and valid; fall
    // back to the study id if nothing usable remains.
    @computed get exportFileName(): string {
        const slug = this.cohortName
            .replace(/[^a-z0-9]+/gi, '_')
            .replace(/^_+|_+$/g, '');
        return `mrna_expression_${slug || this.props.store.studyId}`;
    }

    render() {
        const { store } = this.props;
        return (
            <div
                className="mrnaTabContent"
                style={{
                    padding: 20,
                    // No outer maxWidth: the chart has a fixed width and the
                    // expression table sits to its left, so the tab needs room
                    // for both side by side (the chart grows horizontally in
                    // swapped mode as well).
                }}
            >
                {this.renderChartHeader()}
                {this.isTableDataPending ? (
                    <div style={{ marginTop: 16 }}>
                        <LoadingIndicator isLoading={true} size="big" center />
                    </div>
                ) : (
                    <>
                        {this.renderCohortSummaryBar()}
                        <Observer>{this.renderGeneListRow}</Observer>
                        <div
                            style={{
                                display: 'flex',
                                gap: 24,
                                alignItems: 'flex-start',
                                marginTop: 16,
                                // Don't set overflowX here: per CSS, a
                                // non-visible overflow on one axis forces the
                                // other to compute to 'auto', which would turn
                                // this row into a vertical clipping box and cut
                                // off the chart's bottom axis. The chart
                                // (ChartContainer) and the table each scroll
                                // horizontally on their own.
                            }}
                        >
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'flex-start',
                                }}
                            >
                                {this.plotsStore.effectiveGeneSymbols.length >
                                    0 && (
                                    <>
                                        {this.renderPlotGeneCapMessage()}
                                        {this.renderChart()}
                                    </>
                                )}
                            </div>
                        </div>
                    </>
                )}
                <CoExpressionDialog
                    isOpen={this.coExpressionDialogOpen}
                    onClose={this.closeCoExpressionDialog}
                    chartGenes={this.genes}
                    plotsStore={this.plotsStore}
                    // Only touch plotsStore.allGenesByEntrezId (which reads
                    // mrnaTabAllGenes.result, kicking off the full-gene-
                    // universe fetch) once the dialog is actually open —
                    // otherwise this prop expression alone would trigger that
                    // fetch on every render, defeating the selection-driven
                    // table's whole point.
                    allGenesByEntrezId={
                        this.coExpressionDialogOpen
                            ? this.plotsStore.allGenesByEntrezId
                            : {}
                    }
                    onAddGenes={this.addGeneSymbolsToChart}
                />
                <OutlierGeneDialog
                    isOpen={this.outlierDialogOpen}
                    onClose={this.closeOutlierDialog}
                    isLoading={
                        this.outlierDialogOpen &&
                        this.plotsStore.mrnaSamplePercentiles.isPending
                    }
                    outlierGenes={
                        this.outlierDialogOpen ? this.outlierGenes : []
                    }
                    chartGeneEntrezIds={this.chartGeneEntrezIdSet}
                    sampleManager={this.props.sampleManager}
                    multipleSamples={this.highlightedSampleIds.size > 1}
                    onAddGenes={this.addGeneSymbolsToChart}
                />
                <ReferenceCohortModal
                    plotsStore={this.plotsStore}
                    studyId={store.studyId}
                    isOpen={this.isCohortModalOpen}
                    onClose={this.closeCohortModal}
                />
                {this.renderSaveGeneSetModal()}
            </div>
        );
    }

    // Candidate mRNA profile ids (see plotsStore.mrnaExpressionProfileOptions)
    // the current patient has no data in — flagged inline in the profile
    // picker's dropdown (see renderProfileOption) so switching to one of
    // these doesn't silently empty out the table. Membership in the
    // profile's own sample list (not an actual data fetch, which we only
    // ever do for the one currently-selected profile) is the same
    // lightweight signal defaultMrnaExpressionProfile already uses to pick a
    // sensible default; a profile with no matching sample list at all (e.g.
    // a custom study) is left unflagged rather than guessed at.
    @computed get profileIdsWithoutPatientData(): Set<string> {
        const patientSampleIds = this.props.store.sampleIds;
        const sampleIdSets = this.plotsStore.sampleListSampleIds;
        const out = new Set<string>();
        this.plotsStore.mrnaExpressionProfileOptions.forEach(p => {
            const ids = sampleIdSets[p.molecularProfileId];
            if (ids && !patientSampleIds.some(id => ids.has(id))) {
                out.add(p.molecularProfileId);
            }
        });
        return out;
    }

    // Renders one option in the mRNA profile picker's dropdown (see
    // MolecularProfileSelector's generic optionRenderer passthrough),
    // annotating it when the current patient has no data in that profile
    // (see profileIdsWithoutPatientData) so picking it doesn't silently
    // empty out the table.
    private renderProfileOption = (option: {
        label: string;
        value: string;
    }): JSX.Element => {
        const noData = this.profileIdsWithoutPatientData.has(option.value);
        return (
            <span>
                {option.label}
                {noData && (
                    <span
                        // Matches Bootstrap's .text-warning/.alert-warning
                        // color already used elsewhere in the app for this
                        // kind of "heads up, not an error" message.
                        style={{ color: '#8a6d3b', marginLeft: 6 }}
                        title="This patient's sample(s) are not profiled in this assay"
                    >
                        <i
                            className="fa fa-exclamation-triangle"
                            style={{ marginRight: 4 }}
                        />
                        no data for this patient
                    </span>
                )}
            </span>
        );
    };

    // Doubles as the tab's title and the mRNA profile picker: a profile name
    // shown as plain text (in a title-sized <h3>) would just duplicate what
    // this same dropdown already displays, so the dropdown *is* the title —
    // always shown, even with only one candidate profile, so its position
    // and styling don't shift depending on how many profiles a study has.
    // The cohort/study name (previously appended to the title text) moves
    // into the info icon's tooltip alongside the profile's own description,
    // rather than crowding the header line itself — it's a different thing
    // from the Reference cohort bar below (that bar is the box-plot's
    // sample-selection cohort; this is the study/filter-derived display name
    // used e.g. in the SVG export filename, see cohortName/exportFileName).
    // It only stays inline here when there's no profile (and thus no info
    // icon) to hold it instead.
    private renderChartHeader(): JSX.Element {
        const profilePromise = this.plotsStore.mrnaExpressionMolecularProfile;
        const options = this.plotsStore.mrnaExpressionProfileOptions;
        const current = profilePromise.result;
        const sampleCount =
            current &&
            this.plotsStore.sampleListSampleCounts[current.molecularProfileId];
        const defaultProfile = this.plotsStore.defaultMrnaExpressionProfile;
        // Only offer to reset once the current selection actually differs
        // from the default — an explicit pick that happens to already be
        // the default (or no explicit pick at all) has nothing to reset.
        const isOverridingDefault =
            !!current &&
            !!defaultProfile &&
            current.molecularProfileId !== defaultProfile.molecularProfileId;
        return (
            <div
                style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 16,
                    flexWrap: 'nowrap',
                }}
            >
                {!profilePromise.isComplete ? (
                    // Avoid flashing the "no profile" fallback title only to
                    // immediately swap it for the picker once the profile
                    // (and sample-list coverage data) resolves — show a
                    // placeholder instead and go straight to the final state.
                    <LoadingIndicator isLoading={true} size="small" />
                ) : options.length > 0 && current ? (
                    <>
                        <strong style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                            mRNA profile:
                        </strong>
                        <div style={MRNA_PROFILE_DROPDOWN_WRAPPER_STYLE}>
                            <MolecularProfileSelector
                                value={current.molecularProfileId}
                                molecularProfiles={options}
                                onChange={(option: { value: string }) =>
                                    this.plotsStore.setSelectedMrnaExpressionProfileId(
                                        option.value
                                    )
                                }
                                optionRenderer={this.renderProfileOption}
                            />
                        </div>
                        <InfoIcon
                            tooltip={
                                <span>
                                    {current.description && (
                                        <div>{current.description}</div>
                                    )}
                                    {sampleCount !== undefined && (
                                        <div>
                                            {sampleCount.toLocaleString(
                                                'en-US'
                                            )}{' '}
                                            sample
                                            {sampleCount === 1 ? '' : 's'}{' '}
                                            profiled in this study.
                                        </div>
                                    )}
                                    <div>Cohort: {this.cohortName}</div>
                                </span>
                            }
                            tooltipPlacement="right"
                        />
                        {isOverridingDefault && (
                            <DefaultTooltip
                                overlay={
                                    <span>
                                        Reset the mRNA profile selection to the
                                        default: the profile this patient has
                                        data in that covers the most samples in
                                        this study
                                    </span>
                                }
                                placement="right"
                                // Capped width so the text wraps instead of
                                // the tooltip staying single-line and very
                                // wide — on a narrow screen, an unwrapped
                                // tooltip often doesn't fit to the right at
                                // all, so rc-tooltip auto-flips it somewhere
                                // else (e.g. underneath, where the dropdown's
                                // own stacking context then hides it). A
                                // narrower, wrapped tooltip fits to the right
                                // in the common case; auto-flip is still the
                                // fallback for genuinely tight space.
                                overlayStyle={{ maxWidth: 260 }}
                            >
                                <button
                                    className="btn btn-default btn-xs"
                                    onClick={() =>
                                        this.plotsStore.setSelectedMrnaExpressionProfileId(
                                            undefined
                                        )
                                    }
                                >
                                    <i className="fa fa-undo" />
                                </button>
                            </DefaultTooltip>
                        )}
                    </>
                ) : (
                    <>
                        <h3 style={{ margin: 0 }}>mRNA expression</h3>
                        <span
                            style={{
                                fontSize: '1.17em',
                                fontWeight: 'bold',
                                whiteSpace: 'nowrap',
                            }}
                        >
                            - {this.cohortName}
                        </span>
                    </>
                )}
            </div>
        );
    }

    // Reference-cohort summary bar, styled to match the mRNA profile picker
    // above it: a label, a multi-select of cohorts ("All samples" / "Same
    // cancer type" / "Same cancer type detailed" — the latter two only
    // offered when the current patient/sample actually carries that value),
    // an info icon explaining what the cohorts are for, and each plotted
    // cohort's sample count.
    private renderCohortSummaryBar() {
        const plotsStore = this.plotsStore;
        const cohortsLoaded = plotsStore.referenceCohortSamples.isComplete;
        const sampleCounts = cohortsLoaded
            ? this.referenceCohorts.map(c => c.sampleIds.size)
            : [];
        const sampleCountText = cohortsLoaded
            ? sampleCounts.map(n => n.toLocaleString('en-US')).join(' / ')
            : '…';
        const optionLabel = (mode: ReferenceCohortMode) => {
            const label = plotsStore.cohortModeLabel(mode);
            switch (mode) {
                case 'cancer-type':
                    return `Same cancer type (${label})`;
                case 'cancer-type-detailed':
                    return `Same cancer type detailed (${label})`;
                default:
                    return label;
            }
        };
        const options = plotsStore.availableReferenceCohortModes.map(mode => ({
            value: mode,
            label: optionLabel(mode),
        }));
        const active = plotsStore.activeReferenceCohortModes;
        const selectionSummary = active
            .map(m => plotsStore.cohortModeLabel(m))
            .join(' + ');
        return (
            <div
                style={{
                    display: 'flex',
                    flexWrap: 'nowrap',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 16,
                }}
            >
                <strong style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                    Reference cohort:
                </strong>
                <div
                    style={DROPDOWN_WRAPPER_STYLE}
                    data-test="mrna-reference-cohort"
                >
                    <CheckedSelect
                        name="reference-cohort-mode"
                        placeholder={
                            <span
                                title={selectionSummary}
                                style={{
                                    display: 'block',
                                    maxWidth: 330,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {selectionSummary}
                            </span>
                        }
                        value={active.map(m => ({ value: m }))}
                        options={options}
                        onChange={(values: { value: string }[]) =>
                            plotsStore.setReferenceCohortModes(
                                values.map(v => v.value as ReferenceCohortMode)
                            )
                        }
                        showControls={false}
                    />
                </div>
                <InfoIcon
                    tooltip={
                        <span>
                            Sets of samples plotted alongside the current
                            patient's own sample(s) for context. Select more
                            than one to compare the patient against each, side
                            by side.
                        </span>
                    }
                    tooltipPlacement="right"
                />
                <span
                    style={{
                        fontSize: 13,
                        color: '#666',
                        whiteSpace: 'nowrap',
                    }}
                >
                    &bull; {sampleCountText} sample
                    {sampleCounts.length === 1 && sampleCounts[0] === 1
                        ? ''
                        : 's'}
                </span>
            </div>
        );
    }

    // Data the *table* needs before it can render rows at all. Expression values
    // are allowed to hydrate in the background after initial render.
    @computed get isTableDataPending(): boolean {
        return this.plotsStore.mrnaTabGenes.isPending;
    }

    // Lists offered by the gene picker: patient-derived groups that have
    // member genes for this patient, the curated presets, and the user's
    // saved lists.
    @computed get geneListOptions(): IGeneListOption[] {
        const dynamic = this.plotsStore.dynamicGroupSymbols;
        const patient: IGeneListOption[] = MRNA_TAB_PATIENT_GENE_GROUPS.filter(
            g => (dynamic[g.id] || []).length > 0
        ).map(g => ({
            id: g.id,
            label: g.label,
            genes: dynamic[g.id],
            abbrev: g.abbrev,
            color: g.color,
            section: 'patient',
        }));
        const cancerType: IGeneListOption[] = this.plotsStore.cancerTypeGeneLists.map(
            list => ({
                id: list.id,
                label: list.label,
                genes: list.genes,
                abbrev: '',
                color: '',
                section: 'cancerType',
                description: list.description,
            })
        );
        const curated: IGeneListOption[] = MRNA_TAB_PICKER_GENE_GROUPS.map(
            g => ({
                id: g.id,
                label: g.label,
                genes: g.genes,
                abbrev: g.abbrev,
                color: g.color,
                section: 'curated',
            })
        );
        const saved: IGeneListOption[] = this.plotsStore.customGeneSets.map(
            set => ({
                id: set.id,
                label: set.name,
                genes: set.genes,
                abbrev: 'SAVED',
                color: '#888',
                section: 'saved',
                description: set.description || undefined,
            })
        );
        return [...cancerType, ...patient, ...curated, ...saved];
    }

    // undefined until the user opens or closes the editor; until then it is
    // shown whenever the plotted genes are not one of the lists.
    @observable private customEditorOpen: boolean | undefined = undefined;
    @observable private draftEdited: string | undefined = undefined;

    @computed private get genePickerDraft(): string {
        return this.draftEdited === undefined
            ? this.plotsStore.effectiveGeneSymbols.join(' ')
            : this.draftEdited;
    }

    @action.bound
    private setGenePickerDraft(draft: string) {
        this.draftEdited = draft;
    }

    @action.bound
    private onSelectGeneList(list: IGeneListOption) {
        this.plotsStore.setMrnaTabSelections(list.genes);
        this.customEditorOpen = false;
    }

    @computed private get plottedGenesAreCustom(): boolean {
        const genes = this.plotsStore.effectiveGeneSymbols;
        return (
            genes.length > 0 &&
            !this.geneListOptions.some(l => sameGeneSet(l.genes, genes))
        );
    }

    @computed private get showCustomEditor(): boolean {
        return this.customEditorOpen === undefined
            ? this.plottedGenesAreCustom
            : this.customEditorOpen;
    }

    @action.bound
    private openCustomEditor() {
        this.customEditorOpen = true;
    }

    @action.bound
    private closeCustomEditor() {
        this.customEditorOpen = false;
    }

    @action.bound
    private onGenePickerPlot(genes: string[]) {
        if (genes.length === 0) {
            return;
        }
        this.plotsStore.setMrnaTabSelections(genes);
    }

    // --- "Save gene list" dialog --------------------------------------------
    // Lets the user name (and optionally describe) a custom list from the
    // gene picker, so it's persisted (to localStorage, via
    // plotsStore.addCustomGeneSet) under the picker's saved lists.
    @observable private saveDialogOpen: boolean = false;
    @observable private saveDialogName: string = '';
    @observable private saveDialogDescription: string = '';
    @observable.ref private saveDialogGenes: string[] = [];

    @action.bound
    private onGenePickerSave(genes: string[]) {
        if (genes.length === 0) {
            return;
        }
        this.saveDialogGenes = genes;
        this.saveDialogName = '';
        this.saveDialogDescription = '';
        this.saveDialogOpen = true;
    }

    @action.bound
    private onGenePickerDeleteSaved(id: string) {
        this.plotsStore.removeCustomGeneSet(id);
    }

    @action.bound
    private closeSaveDialog() {
        this.saveDialogOpen = false;
    }

    @action.bound
    private onSaveDialogNameChange(e: React.ChangeEvent<HTMLInputElement>) {
        this.saveDialogName = e.target.value;
    }

    @action.bound
    private onSaveDialogDescriptionChange(
        e: React.ChangeEvent<HTMLTextAreaElement>
    ) {
        this.saveDialogDescription = e.target.value;
    }

    @action.bound
    private confirmSaveCustomGeneSet() {
        if (!this.saveDialogName.trim()) {
            return;
        }
        this.plotsStore.addCustomGeneSet(
            this.saveDialogName,
            this.saveDialogDescription,
            this.saveDialogGenes
        );
        this.closeSaveDialog();
    }

    private renderSaveGeneSetModal(): JSX.Element {
        const genes = this.saveDialogGenes;
        return (
            <Modal show={this.saveDialogOpen} onHide={this.closeSaveDialog}>
                <Modal.Header closeButton>
                    <Modal.Title>Save gene list</Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <div style={{ marginBottom: 10, fontSize: 12 }}>
                        Saving {genes.length} gene
                        {genes.length === 1 ? '' : 's'}: {genes.join(', ')}
                    </div>
                    <div className="form-group">
                        <label>Name</label>
                        <input
                            type="text"
                            className="form-control"
                            value={this.saveDialogName}
                            onChange={this.onSaveDialogNameChange}
                            autoFocus={true}
                        />
                    </div>
                    <div className="form-group">
                        <label>Description (optional)</label>
                        <textarea
                            className="form-control"
                            rows={3}
                            value={this.saveDialogDescription}
                            onChange={this.onSaveDialogDescriptionChange}
                        />
                    </div>
                </Modal.Body>
                <Modal.Footer>
                    <Button onClick={this.closeSaveDialog}>Cancel</Button>
                    <Button
                        bsStyle="primary"
                        disabled={!this.saveDialogName.trim()}
                        onClick={this.confirmSaveCustomGeneSet}
                    >
                        Save
                    </Button>
                </Modal.Footer>
            </Modal>
        );
    }

    // The "Genes" row: a dropdown of gene lists (plus a custom-list option)
    // and, when composing a custom list, the editor beneath it. Rendered in its
    // own Observer so interacting with it doesn't re-render the chart.
    private renderGeneListRow = (): JSX.Element => {
        const noPatientData =
            this.expressionTableSampleIds.length === 0 &&
            this.plotsStore.patientSamplesExpression.isComplete;
        if (noPatientData) {
            return (
                <div className="alert alert-info">
                    No mRNA expression data to show for this patient's
                    sample(s).
                </div>
            );
        }
        return (
            <>
                <div
                    style={{
                        display: 'flex',
                        flexWrap: 'nowrap',
                        alignItems: 'center',
                        gap: 8,
                        marginBottom: 16,
                    }}
                >
                    <strong style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                        Genes:
                    </strong>
                    <div
                        style={GENE_LIST_DROPDOWN_WRAPPER_STYLE}
                        data-test="mrna-gene-list-select"
                    >
                        <MrnaGeneListSelect
                            lists={this.geneListOptions}
                            currentGenes={this.plotsStore.effectiveGeneSymbols}
                            customActive={this.showCustomEditor}
                            onSelectList={this.onSelectGeneList}
                            onSelectCustom={this.openCustomEditor}
                            onDeleteSaved={this.onGenePickerDeleteSaved}
                        />
                    </div>
                </div>
                {this.showCustomEditor && (
                    <MrnaCustomGeneListEditor
                        lists={this.geneListOptions}
                        currentGenes={this.plotsStore.effectiveGeneSymbols}
                        draft={this.genePickerDraft}
                        maxGenes={GENES_SELECTION_MAX_GENES}
                        onDraftChange={this.setGenePickerDraft}
                        onPlot={this.onGenePickerPlot}
                        onSave={this.onGenePickerSave}
                        onClose={this.closeCustomEditor}
                    />
                )}
            </>
        );
    };

    // Banner shown when the user has selected more genes than the chart can
    // draw. The chart plots the first MAX_PLOT_GENES; this explains the rest
    // are omitted and offers a one-click way to trim the selection to the cap.
    private renderPlotGeneCapMessage(): JSX.Element | null {
        if (!this.exceedsPlotGeneCap) {
            return null;
        }
        const total = this.selectedChartGenes.length;
        return (
            <div className="alert alert-warning">
                <i
                    className="fa fa-exclamation-triangle"
                    style={{ marginRight: 6 }}
                />
                {total} genes selected — only the first {MAX_PLOT_GENES} can be
                plotted. Remove some genes or narrow your selection to see the
                rest.
            </div>
        );
    }

    // Color key for the reference cohorts, shown at the top of the chart box
    // (on the line below the chart toolbar) when more than one cohort is
    // plotted.
    private renderCohortLegend(): JSX.Element | null {
        if (this.referenceCohorts.length < 2) {
            return null;
        }
        return (
            <div
                data-test="mrna-cohort-legend"
                style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    columnGap: 16,
                    rowGap: 4,
                    // Clears the toolbar, which floats over the box's top
                    // right corner.
                    margin: '28px 10px 0 10px',
                    fontSize: 12,
                    color: '#333',
                }}
            >
                {this.referenceCohorts.map(cohort => {
                    const colors = this.cohortColors(cohort.mode);
                    return (
                        <span
                            key={cohort.mode}
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 6,
                            }}
                        >
                            <span
                                style={{
                                    display: 'inline-block',
                                    width: 12,
                                    height: 12,
                                    background: colors.dots,
                                    border: `1.5px solid ${colors.box}`,
                                }}
                            />
                            {cohort.label} (
                            {cohort.sampleIds.size.toLocaleString('en-US')})
                        </span>
                    );
                })}
            </div>
        );
    }

    private renderChart() {
        const { store } = this.props;

        if (
            this.plotsStore.mrnaExpressionDataForGenes.isPending ||
            this.plotsStore.mrnaTabGenes.isPending
        ) {
            return <LoadingIndicator isLoading={true} size="big" center />;
        }

        const profile = this.plotsStore.mrnaExpressionMolecularProfile.result;
        if (!profile) {
            return (
                <div style={{ padding: '10px 0' }}>
                    No mRNA expression data is available.
                </div>
            );
        }
        // No genes on the chart yet — either nothing has been selected at all
        // (table's empty too), or every selected gene lacks expression data
        // (table has rows, just none plottable) — tell the user which.
        if (this.genes.length === 0) {
            const hasSelection =
                this.plotsStore.effectiveGeneSymbols.length > 0;
            return (
                <div
                    style={{
                        flexShrink: 0,
                        width: 720,
                        height: 360,
                        border: '1px dashed #ccc',
                        borderRadius: 4,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#888',
                        textAlign: 'center',
                        padding: 24,
                    }}
                >
                    {hasSelection
                        ? 'None of the selected genes have expression data in the reference cohort for this mRNA profile.'
                        : 'Use "Select genes" to plot a predefined gene set or a custom gene list.'}
                </div>
            );
        }

        const extent = this.categoryExtent;
        const swap = this.plotsStore.swapAxes;
        // Size of one category unit (one cohort box), the same in both
        // orientations so the row/column spacing — and, since the box/jitter
        // extents are in category units, each box's extent — stay compact and
        // identical whether the axes are flipped or not. VALUE_AXIS_SIZE fixes
        // the value axis length in the swapped layout.
        const VALUE_AXIS_SIZE = 520;
        // Non-swapped: the value axis runs along the top, with its tick
        // labels and title above the plot.
        const VALUE_AXIS_TOP_PAD = 70;
        const VALUE_AXIS_BOTTOM_PAD = 40;
        const PER_GENE = 30;
        // The plot's intrinsic drawing width (this drives box-plot scaling).
        const plotWidth = swap ? 170 + extent * PER_GENE : 720;
        // The toolbar (log/swap/violin + download) needs a minimum canvas width.
        // When the plot is narrower than that — e.g. a single gene in swapped
        // mode — widen the SVG canvas and put the extra into right padding, so
        // the plotting area (and therefore the box-plot scaling) is unchanged.
        const MIN_CANVAS_WIDTH = 360;
        const extraRightPad = Math.max(0, MIN_CANVAS_WIDTH - plotWidth);
        const chartWidth = plotWidth + extraRightPad;
        const chartHeight = swap ? VALUE_AXIS_SIZE : 140 + extent * PER_GENE;
        // .borderedChart (ChartContainer) adds 10px padding + 1px dashed border
        // on each side. The wrapper below must include this chrome, otherwise
        // the fixed-width SVG overflows ChartContainer's inner scroll div,
        // which adds a horizontal scrollbar that — combined with that div's
        // overflowY:hidden — overlays and clips the bottom x-axis.
        const BORDERED_CHART_CHROME = 22;
        // Non-swapped: the gene names are the left-axis tick labels, so the
        // left padding only needs to fit the widest one (measured at the
        // label font, with ~10% slack for font substitution, plus room for the
        // tick mark). Swapped layout needs more left padding (so the rotated
        // value-axis label clears the tick numbers) and more bottom padding (so
        // the angled gene tick labels fit beneath the axis without overlapping).
        const maxGeneLabelWidth = this.plotGenes.reduce(
            (m, g) =>
                Math.max(
                    m,
                    getTextWidth(
                        g.symbol,
                        GENE_LABEL_STYLE.fontFamily,
                        `${GENE_LABEL_STYLE.fontSize}px`
                    )
                ),
            0
        );
        const geneAxisPad = Math.min(
            160,
            Math.max(
                50,
                Math.ceil(maxGeneLabelWidth * 1.1) + 16 + GENE_REMOVE_GAP
            )
        );
        const padding = swap
            ? {
                  top: 30,
                  bottom: 110,
                  left: 90,
                  right: 25 + extraRightPad,
              }
            : {
                  top: VALUE_AXIS_TOP_PAD,
                  bottom: VALUE_AXIS_BOTTOM_PAD,
                  left: geneAxisPad,
                  right: 25 + extraRightPad,
              };
        const valueLabel = profile.name;
        const valueScale = this.useLog ? 'log' : 'linear';
        const categoryDomain: [number, number] = [0, extent + 0.5];
        const categoryTickValues = this.plotGenes.map((g, i) =>
            this.geneCategoryCenter(i)
        );
        const categoryTickFormat = this.plotGenes.map(g => g.symbol);
        // GeneTickLabel renders the gene symbol and, when OncoKB curates the
        // gene, shows its summary/background on hover.
        const oncokbGeneBySymbol = this.plotsStore.oncokbGeneBySymbol;
        const categoryTickLabel = (
            <GeneTickLabel
                style={GENE_LABEL_STYLE as any}
                oncokbGeneBySymbol={oncokbGeneBySymbol}
                onRemove={this.toggleGeneOnChart}
                removeX={GENE_REMOVE_X}
            />
        );
        // Swapped layout: the gene labels are the angled -45° x-axis labels.
        // Nudge them left (dx) so the end of each label lines up with its tick
        // — the rotated-baseline padding otherwise drifts the label's end to
        // the right of the tick.
        const categoryTickLabelSwap = (
            <GeneTickLabel
                style={GENE_LABEL_STYLE as any}
                dx={-8}
                oncokbGeneBySymbol={oncokbGeneBySymbol}
            />
        );
        // The value-axis label rotates with the axis. When it's on the left
        // (swapped layout), it needs more outward padding so it sits clear of
        // the tick numbers. Non-swapped, the value axis is drawn twice: along
        // the top (title, tick marks and labels, no axis line) and along the
        // bottom (axis line, tick marks and labels).
        const valueAxisProps: any = swap
            ? {
                  label: valueLabel,
                  tickValues: this.valueTicks,
                  tickFormat: formatValueTick,
                  style: { axisLabel: { padding: 55 } },
              }
            : {
                  label: valueLabel,
                  tickValues: this.valueTicks,
                  tickFormat: formatValueTick,
                  orientation: 'top',
                  crossAxis: false,
                  offsetY: VALUE_AXIS_TOP_PAD,
                  style: {
                      axis: { stroke: 'none' },
                      ticks: { stroke: 'black', size: 4 },
                      axisLabel: { padding: 30 },
                  },
              };
        // When the gene axis is on the bottom (swapped), rotate the gene
        // labels -45° so they don't run into each other across narrow columns.
        // crossAxis={false} + offsetX/offsetY pin the gene-axis line (and its
        // labels) to the chart's edge regardless of the value domain — by
        // default Victory draws an axis at the *zero* of the opposite domain,
        // which floats the gene names into the middle of the plot (and over
        // the boxes) once values go negative (e.g. z-scores).
        // With several cohorts, the gene axis line is broken between genes:
        // Victory's continuous axis line is hidden and one segment per gene
        // group is drawn along it instead (see geneAxisSegments).
        const breakCategoryAxis = this.referenceCohorts.length > 1;
        const categoryAxisLineStyle = breakCategoryAxis
            ? { axis: { stroke: 'none' } }
            : {};
        const categoryAxisProps: any = swap
            ? {
                  tickValues: categoryTickValues,
                  tickFormat: categoryTickFormat,
                  tickLabelComponent: categoryTickLabelSwap,
                  crossAxis: false,
                  // The broken axis is drawn at the plot's bottom edge (see
                  // geneAxisSegments), so its ticks sit there too.
                  offsetY: breakCategoryAxis ? padding.bottom : 100,
                  style: {
                      ...categoryAxisLineStyle,
                      tickLabels: {
                          angle: -45,
                          textAnchor: 'end',
                          padding: 14,
                      },
                  },
              }
            : {
                  tickValues: categoryTickValues,
                  tickFormat: categoryTickFormat,
                  tickLabelComponent: categoryTickLabel,
                  crossAxis: false,
                  // Pin the gene axis to the plot area's left edge.
                  offsetX: geneAxisPad,
                  style: categoryAxisLineStyle,
              };

        return (
            // Pin the wrapper to the chart's intrinsic width (plus the bordered
            // chart's padding/border chrome) so the `.borderedChart
            // { max-width: 100% }` rule resolves to the real chart width (not
            // the shrunken flex width next to the table). Including the chrome
            // keeps the SVG from overflowing into a horizontal scrollbar that
            // would clip the bottom x-axis.
            <div
                style={{
                    width: chartWidth + BORDERED_CHART_CHROME,
                    flexShrink: 0,
                }}
            >
                <ChartContainer
                    getSVGElement={this.getSvg}
                    exportFileName={this.exportFileName}
                >
                    <div
                        style={{
                            position: 'absolute',
                            top: 12,
                            right: 50,
                            zIndex: 10,
                            display: 'flex',
                            gap: 12,
                            alignItems: 'center',
                            background: 'white',
                            padding: '0 4px',
                        }}
                    >
                        <label
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                fontSize: 12,
                                fontWeight: 'normal',
                                margin: 0,
                                cursor: this.canRenderLog
                                    ? 'pointer'
                                    : 'not-allowed',
                                color: this.canRenderLog ? '#333' : '#999',
                            }}
                            title={
                                this.canRenderLog
                                    ? 'Toggle between log and linear value axis'
                                    : 'Linear only — data contains non-positive values'
                            }
                        >
                            <input
                                type="checkbox"
                                checked={this.useLog}
                                disabled={!this.canRenderLog}
                                onChange={e =>
                                    this.plotsStore.setLogScale(
                                        e.target.checked
                                    )
                                }
                                style={{ marginRight: 6 }}
                            />
                            Log scale
                        </label>
                        <label
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                fontSize: 12,
                                fontWeight: 'normal',
                                margin: 0,
                                cursor: 'pointer',
                                color: '#333',
                            }}
                            title="Rotate the chart so genes run along the x-axis"
                        >
                            <input
                                type="checkbox"
                                checked={this.plotsStore.swapAxes}
                                onChange={e =>
                                    this.plotsStore.setSwapAxes(
                                        e.target.checked
                                    )
                                }
                                style={{ marginRight: 6 }}
                            />
                            Swap axes
                        </label>
                        <label
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                fontSize: 12,
                                fontWeight: 'normal',
                                margin: 0,
                                cursor: 'pointer',
                                color: '#333',
                            }}
                            title="Show the cohort distribution as a violin (kernel density) instead of a scatter cloud"
                        >
                            <input
                                type="checkbox"
                                checked={this.plotsStore.violin}
                                onChange={e =>
                                    this.plotsStore.setViolin(e.target.checked)
                                }
                                style={{ marginRight: 6 }}
                            />
                            Violin
                        </label>
                    </div>
                    {this.renderCohortLegend()}
                    <VictoryChart
                        theme={CBIOPORTAL_VICTORY_THEME}
                        height={chartHeight}
                        width={chartWidth}
                        domain={
                            swap
                                ? { x: categoryDomain, y: this.valueDomain }
                                : { x: this.valueDomain, y: categoryDomain }
                        }
                        domainPadding={swap ? { x: [0, 18] } : { y: [0, 18] }}
                        padding={padding}
                        scale={{
                            x: swap ? 'linear' : valueScale,
                            y: swap ? valueScale : 'linear',
                        }}
                        containerComponent={
                            <VictoryContainer
                                containerRef={this.setSvgContainer}
                                responsive={false}
                            />
                        }
                    >
                        {/* independent axis: genes along the bottom when swapped,
                        otherwise values along the top and bottom */}
                        {swap ? (
                            <VictoryAxis {...categoryAxisProps} />
                        ) : (
                            <VictoryAxis {...valueAxisProps} />
                        )}
                        {swap ? null : this.bottomValueAxis}
                        {/* dependent (left) axis */}
                        {swap ? (
                            <VictoryAxis dependentAxis {...valueAxisProps} />
                        ) : (
                            <VictoryAxis dependentAxis {...categoryAxisProps} />
                        )}
                        {/* violin (KDE) sits at the bottom in violin mode */}
                        {this.plotsStore.violin ? this.violinShapes : null}
                        {/* box drawn here so it sits under the scatter cloud (and
                        over the violin fill) */}
                        {breakCategoryAxis ? this.geneAxisSegments : null}
                        {this.boxLines}
                        {/* scatter cloud on top of the box in scatter mode */}
                        {this.plotsStore.violin ? null : (
                            <VictoryScatter
                                data={this.cohortPoints}
                                size={2}
                                style={{
                                    data: {
                                        fill: (datum: IPoint) =>
                                            this.cohortColors(
                                                datum.cohortMode || 'all'
                                            ).dots,
                                        fillOpacity: 0.25,
                                    },
                                }}
                            />
                        )}
                        {/* highlighted samples (numbered sample icons) */}
                        <VictoryScatter
                            data={this.patientPoints}
                            dataComponent={
                                <HighlightSampleMarker
                                    sampleManager={this.props.sampleManager}
                                />
                            }
                        />
                    </VictoryChart>
                </ChartContainer>
            </div>
        );
    }
}
