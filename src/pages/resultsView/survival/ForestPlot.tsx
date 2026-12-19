import * as React from 'react';
import _ from 'lodash';
import { clamp } from 'shared/lib/NumberUtils';
import { formatPValue } from 'pages/resultsView/mutualExclusivity/MutualExclusivityUtil';
import { CoxCovariateResult } from './coxRegression';
import { CoxRow, CoxRowType } from './coxFactors';

export interface IForestPlotProps {
    rows: CoxRow[];
    covariates: CoxCovariateResult[];
    svgRef?: (svg: SVGSVGElement | null) => void;
}

const ROW_HEIGHT = 24;
const HEADER_HEIGHT = 34;
const AXIS_HEIGHT = 56;
const PLOT_LEFT = 420;
const PLOT_WIDTH = 280;
const PLOT_RIGHT = PLOT_LEFT + PLOT_WIDTH;
const WIDTH = 970;
const PATIENTS_X = 335;
const EVENTS_X = 400;
const HAZARD_RATIO_X = PLOT_RIGHT + 20;
const P_VALUE_X = WIDTH - 10;
const MAX_LABEL_LENGTH = 38;
const TICKS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
const COLOR = '#2d5f8b';
const FONT = { fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 13 };

// The ticks around all confidence intervals. Intervals that don't fit in the
// outermost ticks are drawn with an arrow.
export function getForestPlotTicks(
    covariates: Pick<CoxCovariateResult, 'lowerCI' | 'upperCI'>[]
): number[] {
    const lowest = Math.min(0.5, ...covariates.map(c => c.lowerCI));
    const highest = Math.max(2, ...covariates.map(c => c.upperCI));
    const start = _.findLastIndex(TICKS, tick => tick <= lowest);
    const end = _.findIndex(TICKS, tick => tick >= highest);
    return TICKS.slice(Math.max(start, 0), end === -1 ? TICKS.length : end + 1);
}

export function formatHazardRatio(value: number): string {
    if (value >= 1000) {
        return '>1000';
    }
    // A factor in small units, such as days, has a hazard ratio close to 1
    return value !== 1 && Math.abs(value - 1) < 0.01
        ? value.toFixed(4)
        : value.toFixed(2);
}

export function formatHazardRatioWithCI(covariate: CoxCovariateResult): string {
    const { hazardRatio, lowerCI, upperCI } = covariate;
    return `${formatHazardRatio(hazardRatio)} (${formatHazardRatio(
        lowerCI
    )}–${formatHazardRatio(upperCI)})`;
}

const Label: React.FunctionComponent<{
    x: number;
    y: number;
    text: string;
    bold?: boolean;
}> = ({ x, y, text, bold }) => (
    <text x={x} y={y} fontWeight={bold ? 'bold' : undefined}>
        <title>{text}</title>
        {_.truncate(text, { length: MAX_LABEL_LENGTH, omission: '…' })}
    </text>
);

const ForestPlot: React.FunctionComponent<IForestPlotProps> = ({
    rows,
    covariates,
    svgRef,
}) => {
    const covariatesByName = _.keyBy(covariates, c => c.name);
    const ticks = getForestPlotTicks(covariates);
    const min = Math.log(ticks[0]);
    const max = Math.log(_.last(ticks)!);
    const getX = (hazardRatio: number) =>
        PLOT_LEFT + ((Math.log(hazardRatio) - min) / (max - min)) * PLOT_WIDTH;
    const getClampedX = (hazardRatio: number) =>
        clamp(getX(hazardRatio), PLOT_LEFT, PLOT_RIGHT);

    const lines = _.flatMap(rows, (row, i) => {
        const isNewFactor =
            row.category !== undefined &&
            row.factorLabel !== rows[i - 1]?.factorLabel;
        return isNewFactor
            ? [{ heading: row.factorLabel }, { row }]
            : [{ row }];
    }) as { heading?: string; row?: CoxRow }[];

    const plotBottom = HEADER_HEIGHT + lines.length * ROW_HEIGHT;
    const headerY = HEADER_HEIGHT - 13;

    return (
        <svg
            ref={svgRef}
            width={WIDTH}
            height={plotBottom + AXIS_HEIGHT}
            xmlns="http://www.w3.org/2000/svg"
            style={FONT}
            role="img"
            aria-label="Forest plot of hazard ratios"
            data-test="forestPlot"
        >
            <g fontWeight="bold">
                <text x={10} y={headerY}>
                    Factor
                </text>
                <text x={PATIENTS_X} y={headerY} textAnchor="end">
                    Patients
                </text>
                <text x={EVENTS_X} y={headerY} textAnchor="end">
                    Events
                </text>
                <text x={HAZARD_RATIO_X} y={headerY}>
                    Hazard ratio (95% CI)
                </text>
                <text x={P_VALUE_X} y={headerY} textAnchor="end">
                    p-value
                </text>
            </g>
            <line
                x1={0}
                x2={WIDTH}
                y1={HEADER_HEIGHT}
                y2={HEADER_HEIGHT}
                stroke="#333"
            />
            <line
                x1={getX(1)}
                x2={getX(1)}
                y1={HEADER_HEIGHT}
                y2={plotBottom}
                stroke="#888"
                strokeDasharray="4,3"
            />
            {lines.map(({ heading, row }, i) => {
                const centerY = HEADER_HEIGHT + (i + 0.5) * ROW_HEIGHT;
                const textY = centerY + 4.5;
                if (!row) {
                    return (
                        <Label key={i} x={10} y={textY} text={heading!} bold />
                    );
                }
                const covariate =
                    row.covariateName !== undefined
                        ? covariatesByName[row.covariateName]
                        : undefined;
                return (
                    <g key={i} data-test="forestPlotRow">
                        {row.category === undefined ? (
                            <Label
                                x={10}
                                y={textY}
                                text={`${row.factorLabel} (per ${row.unit})`}
                                bold
                            />
                        ) : (
                            <Label x={26} y={textY} text={row.category} />
                        )}
                        <text x={PATIENTS_X} y={textY} textAnchor="end">
                            {row.patientCount}
                        </text>
                        <text x={EVENTS_X} y={textY} textAnchor="end">
                            {row.eventCount}
                        </text>
                        {row.type === CoxRowType.REFERENCE && (
                            <>
                                <rect
                                    x={getX(1) - 4}
                                    y={centerY - 4}
                                    width={8}
                                    height={8}
                                    fill="#fff"
                                    stroke={COLOR}
                                />
                                <text x={HAZARD_RATIO_X} y={textY}>
                                    Reference
                                </text>
                            </>
                        )}
                        {row.type === CoxRowType.NO_EVENTS && (
                            <text x={HAZARD_RATIO_X} y={textY} fill="#666">
                                Not estimated: no events
                            </text>
                        )}
                        {covariate && (
                            <>
                                <line
                                    x1={getClampedX(covariate.lowerCI)}
                                    x2={getClampedX(covariate.upperCI)}
                                    y1={centerY}
                                    y2={centerY}
                                    stroke={COLOR}
                                    strokeWidth={2}
                                />
                                {getX(covariate.lowerCI) < PLOT_LEFT && (
                                    <path
                                        d={`M${PLOT_LEFT -
                                            2},${centerY}l8,-5v10z`}
                                        fill={COLOR}
                                    />
                                )}
                                {getX(covariate.upperCI) > PLOT_RIGHT && (
                                    <path
                                        d={`M${PLOT_RIGHT +
                                            2},${centerY}l-8,-5v10z`}
                                        fill={COLOR}
                                    />
                                )}
                                <rect
                                    x={getClampedX(covariate.hazardRatio) - 4}
                                    y={centerY - 4}
                                    width={8}
                                    height={8}
                                    fill={COLOR}
                                />
                                <text x={HAZARD_RATIO_X} y={textY}>
                                    {formatHazardRatioWithCI(covariate)}
                                </text>
                                <text x={P_VALUE_X} y={textY} textAnchor="end">
                                    {formatPValue(covariate.pValue)}
                                </text>
                            </>
                        )}
                    </g>
                );
            })}
            <line
                x1={PLOT_LEFT}
                x2={PLOT_RIGHT}
                y1={plotBottom}
                y2={plotBottom}
                stroke="#333"
            />
            {ticks.map(tick => (
                <g key={tick}>
                    <line
                        x1={getX(tick)}
                        x2={getX(tick)}
                        y1={plotBottom}
                        y2={plotBottom + 5}
                        stroke="#333"
                    />
                    <text
                        x={getX(tick)}
                        y={plotBottom + 18}
                        textAnchor="middle"
                        fontSize={11}
                    >
                        {tick}
                    </text>
                </g>
            ))}
            <text
                x={getX(1) - 12}
                y={plotBottom + 40}
                textAnchor="end"
                fontSize={12}
            >
                ← Lower risk
            </text>
            <text x={getX(1) + 12} y={plotBottom + 40} fontSize={12}>
                Higher risk →
            </text>
        </svg>
    );
};

export default ForestPlot;
