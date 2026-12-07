import * as React from 'react';
import {
    ASCN_CHART_HORIZONTAL_MARGIN,
    CHROMOSOME_KEYS,
    CALL_COLORS,
    CALL_HEATMAP_TITLES,
    CALL_LEGEND_ORDER,
    AscnFrequencyMode,
    AscnGenomeLayout,
    AscnSegment,
    genomePositionToChromosome,
} from './AscnDataUtils';

interface IAscnCallHeatmapProps {
    segments: AscnSegment[];
    layout: AscnGenomeLayout;
    sampleKeys: string[];
    sampleLabels: { [sampleKey: string]: string };
    mode: AscnFrequencyMode;
    onSortAtPosition?: (chromosome: string, position: number) => void;
    width?: number;
    rowHeight?: number;
}

const MARGIN = { top: 26, bottom: 30, ...ASCN_CHART_HORIZONTAL_MARGIN };
const LEGEND_TITLE_HEIGHT = 18;
const LEGEND_ROW_HEIGHT = 18;

/**
 * Per-sample, per-segment CN call track laid out across a concatenated,
 * genome-wide x-axis: one row per sample, one rect per ASCN segment,
 * colored by each segment's discrete CN call (segments must already be
 * reclassified for the plotting mode and cf threshold).
 */
export default class AscnCallHeatmap extends React.PureComponent<
    IAscnCallHeatmapProps,
    {}
> {
    public static defaultProps = {
        width: 1400,
        rowHeight: 9,
    };

    private onContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
        const { layout, width, onSortAtPosition } = this.props;
        if (!onSortAtPosition) {
            return;
        }
        const plotWidth = width! - MARGIN.left - MARGIN.right;
        const box = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - box.left - MARGIN.left;
        const hit =
            x >= 0 && x <= plotWidth
                ? genomePositionToChromosome(
                      layout,
                      (x / plotWidth) * layout.totalGenome
                  )
                : undefined;
        if (hit) {
            e.preventDefault();
            onSortAtPosition(hit.chromosome, hit.position);
        }
    };

    render() {
        const {
            segments,
            layout,
            sampleKeys,
            sampleLabels,
            mode,
            width,
            rowHeight,
        } = this.props;
        const plotWidth = width! - MARGIN.left - MARGIN.right;
        const plotHeight = sampleKeys.length * rowHeight!;

        const xScale = (genomePos: number) =>
            (genomePos / layout.totalGenome) * plotWidth;

        const sampleIndex: { [sampleKey: string]: number } = {};
        sampleKeys.forEach((key, i) => (sampleIndex[key] = i));

        // Diploid segments are not drawn; the plot background has their color.
        const rects = segments
            .filter(
                seg =>
                    seg.call !== 'DIPLOID' &&
                    CHROMOSOME_KEYS.has(seg.chromosome) &&
                    sampleIndex[seg.sampleKey] !== undefined
            )
            .map((seg, i) => {
                const offset = layout.chrOffsets[seg.chromosome];
                const x = xScale(offset + seg.start);
                const xEnd = xScale(offset + seg.end);
                const y = sampleIndex[seg.sampleKey] * rowHeight!;
                return (
                    <rect
                        key={i}
                        x={x}
                        y={y}
                        width={Math.max(0.5, xEnd - x)}
                        height={rowHeight}
                        fill={CALL_COLORS[seg.call || 'NA']}
                    />
                );
            });

        const chrLines = layout.chromosomes.map(chr => {
            const x = xScale(layout.chrOffsets[chr]);
            return (
                <line
                    key={`chrline-${chr}`}
                    x1={x}
                    x2={x}
                    y1={0}
                    y2={plotHeight}
                    stroke="#999"
                    strokeWidth={0.5}
                />
            );
        });

        const chrLabels = layout.chromosomes.map(chr => {
            const x = xScale(layout.chrMids[chr]);
            return (
                <text
                    key={`chrlabel-${chr}`}
                    x={x}
                    y={plotHeight + 16}
                    fontSize={9}
                    textAnchor="middle"
                >
                    {chr}
                </text>
            );
        });

        const sampleRowLabels = sampleKeys.map((key, i) => (
            <text
                key={key}
                x={-6}
                y={i * rowHeight! + rowHeight! - 1.5}
                fontSize={5.5}
                textAnchor="end"
            >
                {sampleLabels[key]}
            </text>
        ));

        const legendItems = CALL_LEGEND_ORDER[mode];
        const legendHeight =
            LEGEND_TITLE_HEIGHT + legendItems.length * LEGEND_ROW_HEIGHT;
        const plotBlockHeight = plotHeight + MARGIN.bottom;
        // Center the plot (with its axis labels) against a taller legend, and
        // keep the svg tall enough to show the whole legend.
        const blockHeight = Math.max(plotBlockHeight, legendHeight + 6);
        const plotOffset = (blockHeight - plotBlockHeight) / 2;
        const svgHeight = MARGIN.top + blockHeight;

        return (
            <svg
                width={width}
                height={svgHeight}
                onContextMenu={this.onContextMenu}
            >
                <text
                    x={MARGIN.left}
                    y={MARGIN.top - 12}
                    fontSize={13}
                    fontWeight={600}
                >
                    {CALL_HEATMAP_TITLES[mode]}
                </text>
                <g
                    transform={`translate(${MARGIN.left}, ${MARGIN.top +
                        plotOffset})`}
                >
                    <rect
                        x={0}
                        y={0}
                        width={plotWidth}
                        height={plotHeight}
                        fill={CALL_COLORS.DIPLOID}
                    />
                    {rects}
                    {chrLines}
                    {sampleRowLabels}
                    <rect
                        x={0}
                        y={0}
                        width={plotWidth}
                        height={plotHeight}
                        fill="none"
                        stroke="#666"
                        strokeWidth={0.5}
                    />
                    {chrLabels}
                    <text
                        x={plotWidth / 2}
                        y={plotHeight + 28}
                        textAnchor="middle"
                        fontSize={11}
                    >
                        Chromosome
                    </text>
                </g>
                <g
                    transform={`translate(${MARGIN.left + plotWidth + 20}, ${
                        MARGIN.top
                    })`}
                >
                    <text x={0} y={0} fontSize={12} fontWeight={600}>
                        CN Call
                    </text>
                    {legendItems.map((call, i) => (
                        <g
                            key={call}
                            transform={`translate(0, ${LEGEND_TITLE_HEIGHT +
                                i * LEGEND_ROW_HEIGHT})`}
                        >
                            <rect
                                x={0}
                                y={-9}
                                width={12}
                                height={12}
                                fill={CALL_COLORS[call]}
                                stroke="#999"
                                strokeWidth={0.5}
                            />
                            <text x={17} y={1} fontSize={10}>
                                {call}
                            </text>
                        </g>
                    ))}
                </g>
            </svg>
        );
    }
}
