import * as React from 'react';
import { observer } from 'mobx-react';
import { action, computed, observable, makeObservable } from 'mobx';

import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import AscnCfSlider from './AscnCfSlider';
import WindowStore from 'shared/components/window/WindowStore';
import { StudyViewPageStore } from '../../StudyViewPageStore';
import {
    AscnSample,
    AscnSegment,
    CHROMOSOME_KEYS,
    EMPTY_ASCN_DATASET,
} from './AscnDataUtils';
import {
    CN_COLORS,
    getCellularFractionColor,
    getCopyNumberColor,
    passesCellularFractionFilter,
} from './AscnSampleTracksUtils';

const LABEL_WIDTH = 140;
const PLOT_WIDTH = 900;
const INFO_WIDTH = 120;
const TRACK_HEIGHT = 12;
const TRACK_GAP = 2;
const SAMPLE_GAP = 10;
const HEADER_HEIGHT = 18;
const SAMPLE_HEIGHT = 3 * TRACK_HEIGHT + 2 * TRACK_GAP;
const CF_GRADIENT_STEPS = 10;

type TrackKey = 'A' | 'B' | 'CF';

interface ITooltip {
    x: number;
    y: number;
    lines: string[];
}

@observer
export default class AscnMultiSampleAllelesView extends React.Component<
    { store: StudyViewPageStore },
    {}
> {
    @observable private cfThreshold: number = 0;
    @observable.ref private tooltip: ITooltip | undefined = undefined;

    constructor(props: { store: StudyViewPageStore }) {
        super(props);
        makeObservable(this);
    }

    @computed get data() {
        return this.props.store.ascnDataset.result || EMPTY_ASCN_DATASET;
    }

    @computed get sortedSamples() {
        return [...this.data.samples].sort((a, b) =>
            a.sampleId.localeCompare(b.sampleId)
        );
    }

    @computed get segmentsBySample() {
        const bySample: { [sampleKey: string]: AscnSegment[] } = {};
        for (const seg of this.data.segments) {
            if (CHROMOSOME_KEYS.has(seg.chromosome)) {
                (bySample[seg.sampleKey] = bySample[seg.sampleKey] || []).push(
                    seg
                );
            }
        }
        return bySample;
    }

    @action.bound
    private onThresholdChange(value: number) {
        this.cfThreshold = value;
    }

    @action.bound
    private setTooltip(tooltip: ITooltip | undefined) {
        this.tooltip = tooltip;
    }

    private xScale(pos: number) {
        return (pos / this.data.layout.totalGenome) * PLOT_WIDTH;
    }

    private segmentTooltipLines(
        sampleId: string,
        seg: AscnSegment,
        track: TrackKey
    ): string[] {
        const lines = [
            `Sample: ${sampleId}`,
            `Chr${
                seg.chromosome
            }: ${seg.start.toLocaleString()} - ${seg.end.toLocaleString()}`,
        ];
        if (track === 'A') {
            lines.push(`Allele A CN: ${seg.mcn}`);
        } else if (track === 'B') {
            lines.push(`Allele B CN: ${seg.lcn}`);
        } else {
            lines.push(
                `Cellular fraction: ${
                    seg.cellularFraction !== null
                        ? seg.cellularFraction.toFixed(2)
                        : 'NA'
                }`
            );
        }
        return lines;
    }

    private renderTrack(
        sampleId: string,
        segments: AscnSegment[],
        track: TrackKey,
        y: number
    ) {
        const offsets = this.data.layout.chrOffsets;
        const rects: JSX.Element[] = [];
        segments.forEach((seg, i) => {
            if (!passesCellularFractionFilter(seg, this.cfThreshold)) {
                return;
            }
            let fill: string;
            if (track === 'CF') {
                if (seg.cellularFraction === null) {
                    return;
                }
                fill = getCellularFractionColor(seg.cellularFraction);
            } else {
                const cn = track === 'A' ? seg.mcn : seg.lcn;
                if (cn === null) {
                    return;
                }
                fill = getCopyNumberColor(cn);
            }
            const x = this.xScale(offsets[seg.chromosome] + seg.start);
            const xEnd = this.xScale(offsets[seg.chromosome] + seg.end);
            rects.push(
                <rect
                    key={i}
                    x={x}
                    y={y}
                    width={Math.max(0.5, xEnd - x)}
                    height={TRACK_HEIGHT}
                    fill={fill}
                    stroke={track === 'CF' ? undefined : '#ccc'}
                    strokeWidth={0.3}
                    onMouseMove={e =>
                        this.setTooltip({
                            x: e.clientX,
                            y: e.clientY,
                            lines: this.segmentTooltipLines(
                                sampleId,
                                seg,
                                track
                            ),
                        })
                    }
                    onMouseLeave={() => this.setTooltip(undefined)}
                />
            );
        });
        return rects;
    }

    // Cached so that tooltip updates don't rebuild every track.
    @computed get sampleRows() {
        return this.sortedSamples.map((sample, i) =>
            this.renderSample(sample, i)
        );
    }

    private renderSample(sample: AscnSample, index: number) {
        const { sampleKey, sampleId } = sample;
        const segments = this.segmentsBySample[sampleKey] || [];
        const top = index * (SAMPLE_HEIGHT + SAMPLE_GAP);
        const trackYs: { [t in TrackKey]: number } = {
            A: 0,
            B: TRACK_HEIGHT + TRACK_GAP,
            CF: 2 * (TRACK_HEIGHT + TRACK_GAP),
        };
        const tracks: TrackKey[] = ['A', 'B', 'CF'];

        return (
            <g key={sampleKey} transform={`translate(0, ${top})`}>
                {tracks.map(track => (
                    <g key={track}>
                        <text
                            x={-6}
                            y={trackYs[track] + TRACK_HEIGHT - 3}
                            fontSize={9}
                            fontWeight={600}
                            textAnchor="end"
                        >
                            {`${sampleId}: ${track}`}
                        </text>
                        <rect
                            x={0}
                            y={trackYs[track]}
                            width={PLOT_WIDTH}
                            height={TRACK_HEIGHT}
                            fill="#fff"
                            stroke="#ddd"
                            strokeWidth={0.5}
                        />
                        {this.renderTrack(
                            sampleId,
                            segments,
                            track,
                            trackYs[track]
                        )}
                    </g>
                ))}
                <g transform={`translate(${PLOT_WIDTH + 8}, 0)`}>
                    <rect
                        width={INFO_WIDTH}
                        height={SAMPLE_HEIGHT}
                        fill="#f2ede0"
                        stroke="#999"
                        strokeWidth={0.5}
                    />
                    <text x={6} y={16} fontSize={10} fontWeight={600}>
                        {`Purity: ${
                            sample.purity !== null
                                ? sample.purity.toFixed(2)
                                : 'NA'
                        }`}
                    </text>
                    <text x={6} y={32} fontSize={10} fontWeight={600}>
                        {`Ploidy: ${
                            sample.ploidy !== null
                                ? sample.ploidy.toFixed(2)
                                : 'NA'
                        }`}
                    </text>
                </g>
            </g>
        );
    }

    private renderChromosomeGuides(height: number) {
        const { layout } = this.data;
        return layout.chromosomes.map(chr => {
            const x = this.xScale(layout.chrOffsets[chr]);
            return (
                <g key={chr}>
                    <line
                        x1={x}
                        x2={x}
                        y1={-4}
                        y2={height}
                        stroke="#bbb"
                        strokeWidth={0.5}
                    />
                    <text
                        x={this.xScale(layout.chrMids[chr])}
                        y={-6}
                        fontSize={9}
                        textAnchor="middle"
                    >
                        {chr}
                    </text>
                </g>
            );
        });
    }

    private renderLegend() {
        const swatch = (color: string, label: string) => (
            <span key={label} style={{ marginRight: 10, whiteSpace: 'nowrap' }}>
                <span
                    style={{
                        display: 'inline-block',
                        width: 12,
                        height: 12,
                        background: color,
                        border: '1px solid #999',
                        verticalAlign: 'middle',
                        marginRight: 3,
                    }}
                />
                {label}
            </span>
        );
        return (
            <div
                style={{
                    marginTop: 10,
                    padding: '6px 10px',
                    background: '#f2ede0',
                    border: '1px solid #999',
                    display: 'inline-block',
                    fontSize: 11,
                    maxWidth: 800,
                }}
            >
                <strong style={{ marginRight: 6 }}>Copy Number:</strong>
                {swatch(CN_COLORS.zero, '0')}
                {swatch(CN_COLORS.one, '1')}
                {swatch(CN_COLORS.two, '2')}
                {swatch(CN_COLORS.threePlus, '3+')}
                <strong style={{ margin: '0 6px 0 14px' }}>
                    Cellular Fraction:
                </strong>
                0
                <span style={{ margin: '0 4px' }}>
                    {Array.from({ length: CF_GRADIENT_STEPS }, (_, i) => (
                        <span
                            key={i}
                            style={{
                                display: 'inline-block',
                                width: 10,
                                height: 12,
                                verticalAlign: 'middle',
                                background: getCellularFractionColor(
                                    i / (CF_GRADIENT_STEPS - 1)
                                ),
                            }}
                        />
                    ))}
                </span>
                1
                <div style={{ marginTop: 4, color: '#555' }}>
                    Cellular fraction is the reported fraction of all cells in
                    the sample, not scaled by purity; the same shade can
                    represent different fractions of cancer cells in samples
                    with different purity.
                </div>
            </div>
        );
    }

    public render() {
        if (this.props.store.ascnDataset.isPending) {
            return <LoadingIndicator isLoading={true} center={true} />;
        }
        const ids = this.sortedSamples;
        if (ids.length === 0) {
            return (
                <div className="alert alert-info" style={{ maxWidth: 700 }}>
                    No allele-specific copy number data for the selected
                    samples.
                </div>
            );
        }

        const plotHeight =
            ids.length * (SAMPLE_HEIGHT + SAMPLE_GAP) - SAMPLE_GAP;
        const svgWidth = LABEL_WIDTH + PLOT_WIDTH + INFO_WIDTH + 20;

        return (
            <div style={{ marginBottom: 30 }}>
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                        marginBottom: 10,
                    }}
                >
                    <span>{`Allele-specific copy number data for ${ids.length} samples.`}</span>
                    <AscnCfSlider
                        label="Min. cellular fraction:"
                        value={this.cfThreshold}
                        onChange={this.onThresholdChange}
                    />
                </div>
                <div
                    style={{
                        border: '1px solid #ccc',
                        padding: 8,
                        overflow: 'auto',
                        maxHeight: WindowStore.size.height * 0.7,
                    }}
                >
                    <svg
                        width={svgWidth}
                        height={plotHeight + HEADER_HEIGHT + 4}
                    >
                        <g
                            transform={`translate(${LABEL_WIDTH}, ${HEADER_HEIGHT})`}
                        >
                            {this.renderChromosomeGuides(plotHeight)}
                            {this.sampleRows}
                        </g>
                    </svg>
                </div>
                {this.renderLegend()}
                {this.tooltip && (
                    <div
                        style={{
                            position: 'fixed',
                            left: this.tooltip.x + 12,
                            top: this.tooltip.y + 12,
                            background: '#222',
                            color: '#fff',
                            padding: '6px 10px',
                            borderRadius: 4,
                            fontSize: 11,
                            pointerEvents: 'none',
                            zIndex: 10000,
                        }}
                    >
                        {this.tooltip.lines.map((l, i) => (
                            <div key={i}>{l}</div>
                        ))}
                    </div>
                )}
            </div>
        );
    }
}
