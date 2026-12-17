import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
    mode: AscnFrequencyMode;
    onSortAtPosition?: (chromosome: string, position: number) => void;
    width?: number;
    rowHeight?: number;
    maxHeight: number;
    sampleLabels?: { [sampleKey: string]: string };
}

const MARGIN = { top: 26, bottom: 30, ...ASCN_CHART_HORIZONTAL_MARGIN };
const LEGEND_TITLE_HEIGHT = 18;
const LEGEND_ROW_HEIGHT = 18;
// Rows rendered beyond the viewport, and the scroll step that triggers a redraw.
const ROW_BUFFER = 40;
const SCROLL_STEP_ROWS = 20;

/**
 * Per-sample, per-segment CN call track laid out across a concatenated,
 * genome-wide x-axis: one row per sample, one rect per ASCN segment,
 * colored by each segment's discrete CN call (segments must already be
 * reclassified for the plotting mode and cf threshold).
 */
interface IContextMenu {
    x: number;
    y: number;
    chromosome: string;
    position: number;
}

interface ISegmentInfo {
    x: number;
    y: number;
    lines: [string, string][];
}

export default class AscnCallHeatmap extends React.PureComponent<
    IAscnCallHeatmapProps,
    { menu?: IContextMenu; info?: ISegmentInfo; scrollTop: number }
> {
    state: {
        menu?: IContextMenu;
        info?: ISegmentInfo;
        scrollTop: number;
    } = { scrollTop: 0 };

    private plotRect: SVGRectElement | null = null;

    private groupedSegments?: {
        source: AscnSegment[];
        bySample: Map<string, AscnSegment[]>;
    };

    private getSegmentsBySample() {
        const { segments } = this.props;
        if (this.groupedSegments?.source !== segments) {
            const bySample = new Map<string, AscnSegment[]>();
            for (const seg of segments) {
                if (
                    seg.call === 'DIPLOID' ||
                    !CHROMOSOME_KEYS.has(seg.chromosome)
                ) {
                    continue;
                }
                const list = bySample.get(seg.sampleKey);
                if (list) {
                    list.push(seg);
                } else {
                    bySample.set(seg.sampleKey, [seg]);
                }
            }
            this.groupedSegments = { source: segments, bySample };
        }
        return this.groupedSegments.bySample;
    }

    private onScroll = (e: React.UIEvent<HTMLDivElement>) => {
        const step = this.props.rowHeight! * SCROLL_STEP_ROWS;
        const scrollTop = Math.floor(e.currentTarget.scrollTop / step) * step;
        if (scrollTop !== this.state.scrollTop) {
            this.setState({ scrollTop });
        }
    };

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
            this.setState({
                menu: {
                    x: e.clientX,
                    y: e.clientY,
                    chromosome: hit.chromosome,
                    position: hit.position,
                },
            });
        }
    };

    private closeMenu = () => this.setState({ menu: undefined });
    private closeInfo = () => this.setState({ info: undefined });

    // Shows the sample, call and location of the segment under the click.
    private onClick = (e: React.MouseEvent<SVGSVGElement>) => {
        const {
            layout,
            width,
            sampleKeys,
            rowHeight,
            sampleLabels,
        } = this.props;
        if (!this.plotRect) {
            return;
        }
        const box = this.plotRect.getBoundingClientRect();
        const x = e.clientX - box.left;
        const y = e.clientY - box.top;
        if (x < 0 || y < 0 || x > box.width || y > box.height) {
            return;
        }
        const hit = genomePositionToChromosome(
            layout,
            (x / (width! - MARGIN.left - MARGIN.right)) * layout.totalGenome
        );
        const sampleKey = sampleKeys[Math.floor(y / rowHeight!)];
        if (!hit || sampleKey === undefined) {
            return;
        }
        const seg = this.props.segments.find(
            s =>
                s.sampleKey === sampleKey &&
                s.chromosome === hit.chromosome &&
                s.start <= hit.position &&
                hit.position <= s.end
        );
        const lines: [string, string][] = [
            ['Sample: ', sampleLabels?.[sampleKey] ?? sampleKey],
            [
                'Position: ',
                `chr${hit.chromosome}:${Math.round(
                    hit.position
                ).toLocaleString()}`,
            ],
        ];
        if (seg) {
            lines.push(
                [
                    'Location: ',
                    `chr${
                        seg.chromosome
                    }:${seg.start.toLocaleString()}-${seg.end.toLocaleString()}`,
                ],
                ['Call: ', seg.call || 'NA'],
                ['TCN: ', String(seg.tcn ?? 'NA')],
                ['LCN: ', String(seg.lcn ?? 'NA')]
            );
            if (seg.cellularFraction !== null) {
                lines.push([
                    'Cellular fraction: ',
                    String(seg.cellularFraction),
                ]);
            }
        } else {
            lines.push(['', 'No segment at this position']);
        }
        this.setState({ info: { x: e.clientX, y: e.clientY, lines } });
    };

    private renderInfo() {
        const { info } = this.state;
        if (!info) {
            return null;
        }
        return (
            <>
                <div
                    style={{ position: 'fixed', inset: 0, zIndex: 1999 }}
                    onClick={this.closeInfo}
                />
                <div
                    style={{
                        position: 'fixed',
                        left: info.x + 8,
                        top: info.y + 8,
                        zIndex: 2000,
                        border: '1px solid #7F7F7F',
                        borderRadius: 4,
                        background: '#fff',
                        fontFamily: '"Open Sans", sans-serif',
                        fontSize: 'small',
                        cursor: 'default',
                    }}
                >
                    <div
                        style={{
                            height: 24,
                            background: '#eee',
                            borderBottom: '1px solid #7F7F7F',
                            borderRadius: '4px 4px 0 0',
                            textAlign: 'right',
                            padding: '0 4px',
                            color: '#7F7F7F',
                            fontSize: 14,
                            lineHeight: '24px',
                            cursor: 'pointer',
                        }}
                        onClick={this.closeInfo}
                    >
                        ✖
                    </div>
                    <div style={{ padding: '2px 4px', minWidth: 220 }}>
                        {info.lines.map(([label, value]) => (
                            <div key={label} style={{ whiteSpace: 'nowrap' }}>
                                <span style={{ fontWeight: 'bolder' }}>
                                    {label}
                                </span>
                                {value}
                            </div>
                        ))}
                    </div>
                </div>
            </>
        );
    }

    private sortFromMenu() {
        const { menu } = this.state;
        if (menu) {
            this.props.onSortAtPosition!(menu.chromosome, menu.position);
        }
        this.closeMenu();
    }

    private renderMenu() {
        const { menu } = this.state;
        if (!menu) {
            return null;
        }
        const where = `chr${menu.chromosome}:${Math.round(
            menu.position
        ).toLocaleString()}`;
        return (
            <>
                <div
                    style={{ position: 'fixed', inset: 0, zIndex: 1999 }}
                    onClick={this.closeMenu}
                    onContextMenu={e => {
                        e.preventDefault();
                        this.closeMenu();
                    }}
                />
                <div
                    style={{
                        position: 'fixed',
                        left: menu.x,
                        top: menu.y,
                        zIndex: 2000,
                        minWidth: 110,
                        background: '#fff',
                        border: '1px solid #666',
                        borderRadius: 4,
                        boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
                        fontFamily: 'Helvetica, Arial, sans-serif',
                        fontSize: 13,
                    }}
                >
                    <div
                        style={{
                            height: 24,
                            background: '#eee',
                            borderBottom: '1px solid #ddd',
                            borderRadius: '4px 4px 0 0',
                            textAlign: 'right',
                            padding: '0 4px',
                            color: '#888',
                            fontSize: 18,
                            lineHeight: '24px',
                            cursor: 'pointer',
                        }}
                        title={where}
                        onClick={this.closeMenu}
                    >
                        ✖
                    </div>
                    <div
                        style={{ padding: '2px 8px', cursor: 'pointer' }}
                        onMouseEnter={e =>
                            (e.currentTarget.style.background = '#efefef')
                        }
                        onMouseLeave={e =>
                            (e.currentTarget.style.background = '')
                        }
                        onClick={() => this.sortFromMenu()}
                    >
                        Sort by value
                    </div>
                </div>
            </>
        );
    }

    private renderSvg(allRows: boolean) {
        const {
            layout,
            sampleKeys,
            mode,
            width,
            rowHeight,
            maxHeight,
        } = this.props;
        const plotWidth = width! - MARGIN.left - MARGIN.right;
        const plotHeight = sampleKeys.length * rowHeight!;

        const xScale = (genomePos: number) =>
            (genomePos / layout.totalGenome) * plotWidth;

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

        const legendItems = CALL_LEGEND_ORDER[mode];
        const legendHeight =
            LEGEND_TITLE_HEIGHT + legendItems.length * LEGEND_ROW_HEIGHT;
        const plotBlockHeight = plotHeight + MARGIN.bottom;
        // Center the plot (with its axis labels) against a taller legend, and
        // keep the svg tall enough to show the whole legend.
        const blockHeight = Math.max(plotBlockHeight, legendHeight + 6);
        const plotOffset = (blockHeight - plotBlockHeight) / 2;
        const svgHeight = MARGIN.top + blockHeight;

        // Only rows near the viewport are drawn. Diploid segments are not
        // drawn; the plot background has their color.
        const bySample = this.getSegmentsBySample();
        const firstRow = allRows
            ? 0
            : Math.max(
                  0,
                  Math.floor(
                      (this.state.scrollTop - MARGIN.top - plotOffset) /
                          rowHeight!
                  ) - ROW_BUFFER
              );
        const lastRow = allRows
            ? sampleKeys.length
            : Math.min(
                  sampleKeys.length,
                  firstRow +
                      Math.ceil(maxHeight / rowHeight!) +
                      2 * ROW_BUFFER +
                      SCROLL_STEP_ROWS
              );
        const rects: JSX.Element[] = [];
        for (let row = firstRow; row < lastRow; row++) {
            for (const seg of bySample.get(sampleKeys[row]) || []) {
                const offset = layout.chrOffsets[seg.chromosome];
                const x = xScale(offset + seg.start);
                const xEnd = xScale(offset + seg.end);
                rects.push(
                    <rect
                        key={`${row}-${seg.start}-${seg.chromosome}`}
                        x={x}
                        y={row * rowHeight!}
                        width={Math.max(0.5, xEnd - x)}
                        height={rowHeight}
                        fill={CALL_COLORS[seg.call || 'NA']}
                    />
                );
            }
        }

        return (
            <svg
                xmlns="http://www.w3.org/2000/svg"
                width={width}
                height={svgHeight}
                onContextMenu={allRows ? undefined : this.onContextMenu}
                onClick={allRows ? undefined : this.onClick}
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
                        ref={el => (this.plotRect = el)}
                        x={0}
                        y={0}
                        width={plotWidth}
                        height={plotHeight}
                        fill={CALL_COLORS.DIPLOID}
                    />
                    {rects}
                    {chrLines}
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

    /** Full-height svg (all samples) for image downloads. */
    public getSvgForDownload(): SVGElement {
        const markup = renderToStaticMarkup(this.renderSvg(true));
        return (new DOMParser().parseFromString(markup, 'image/svg+xml')
            .documentElement as unknown) as SVGElement;
    }

    render() {
        return (
            <div
                style={{
                    marginBottom: 15,
                    marginLeft: -15,
                    marginRight: -15,
                    paddingLeft: 15,
                    overflow: 'auto',
                    maxHeight: this.props.maxHeight,
                }}
                onScroll={this.onScroll}
            >
                {this.renderMenu()}
                {this.renderInfo()}
                {this.renderSvg(false)}
            </div>
        );
    }
}
