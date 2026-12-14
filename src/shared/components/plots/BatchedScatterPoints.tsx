import * as React from 'react';
import { observer } from 'mobx-react';
import pathHelpers from 'victory-core/lib/victory-primitives/path-helpers';

// Above this many points, one React component per point is too slow
export const BATCHED_SCATTER_THRESHOLD = 5000;

export type ScatterPointBucket<D> = {
    data: D[];
    fill: string;
    stroke: string;
    strokeWidth: number;
    strokeOpacity: number;
    fillOpacity: number;
    symbol: string;
};

export type ScatterPointModel<D> = { x: number; y: number; datum: D };

export interface IBatchedScatterPointsProps<D> {
    buckets: ScatterPointBucket<D>[];
    x: (d: D) => number;
    y: (d: D) => number;
    size: number | ((d: D, active: boolean) => number);
    onPointOver: (point: ScatterPointModel<D>) => void;
    onPointOut: () => void;
    // provided by the enclosing VictoryChart
    scale?: { x: (value: number) => number; y: (value: number) => number };
}

export function getPointPath(
    symbol: string,
    x: number,
    y: number,
    size: number
): string {
    const draw = (pathHelpers as any)[symbol] || pathHelpers.circle;
    return draw(x, y, size);
}

function escapeAttribute(value: string) {
    return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/**
 * Draws the same SVG paths as VictoryScatter, as a markup string per bucket
 * with one delegated event handler, instead of a component per point.
 */
@observer
export default class BatchedScatterPoints<D> extends React.Component<
    IBatchedScatterPointsProps<D>
> {
    // VictoryChart sizes its axes to fit children declaring these, as VictoryScatter does
    static role = 'scatter';

    // there are no string values for VictoryChart to collect
    static getData() {
        return [];
    }

    static getDomain<D>(
        props: IBatchedScatterPointsProps<D>,
        axis: 'x' | 'y'
    ): [number, number] | [] {
        let min = Number.POSITIVE_INFINITY;
        let max = Number.NEGATIVE_INFINITY;
        for (const bucket of props.buckets) {
            for (const datum of bucket.data) {
                const value = props[axis](datum);
                if (isFinite(value)) {
                    min = Math.min(min, value);
                    max = Math.max(max, value);
                }
            }
        }
        return min <= max ? [min, max] : [];
    }

    private getSize(d: D, active: boolean) {
        const { size } = this.props;
        return typeof size === 'function' ? size(d, active) : size;
    }

    private getPosition(d: D) {
        const scale = this.props.scale!;
        return {
            x: scale.x(this.props.x(d)),
            y: scale.y(this.props.y(d)),
        };
    }

    private getMarkup(bucket: ScatterPointBucket<D>) {
        const style = escapeAttribute(
            `fill: ${bucket.fill}; opacity: 1; stroke: ${bucket.stroke}; ` +
                `stroke-width: ${bucket.strokeWidth}; ` +
                `stroke-opacity: ${bucket.strokeOpacity}; ` +
                `fill-opacity: ${bucket.fillOpacity};`
        );
        const paths: string[] = [];
        for (let i = 0; i < bucket.data.length; i++) {
            const datum = bucket.data[i];
            const { x, y } = this.getPosition(datum);
            if (!isFinite(x) || !isFinite(y)) {
                continue;
            }
            const d = getPointPath(
                bucket.symbol,
                x,
                y,
                this.getSize(datum, false)
            );
            paths.push(
                `<path d="${d}" data-i="${i}" role="presentation" shape-rendering="auto" style="${style}"></path>`
            );
        }
        return paths.join('');
    }

    // Redraws one point at its hovered or resting size and reports it
    private setActive(
        bucket: ScatterPointBucket<D>,
        event: React.MouseEvent<SVGGElement>,
        active: boolean
    ) {
        const path = event.target as SVGPathElement;
        const index = path.getAttribute('data-i');
        if (index === null) {
            return;
        }
        const datum = bucket.data[Number(index)];
        const { x, y } = this.getPosition(datum);
        path.setAttribute(
            'd',
            getPointPath(bucket.symbol, x, y, this.getSize(datum, active))
        );
        if (active) {
            this.props.onPointOver({ x, y, datum });
        } else {
            this.props.onPointOut();
        }
    }

    render() {
        if (!this.props.scale) {
            return null;
        }
        return (
            <g>
                {this.props.buckets.map((bucket, i) => (
                    <g
                        key={i}
                        onMouseOver={e => this.setActive(bucket, e, true)}
                        onMouseOut={e => this.setActive(bucket, e, false)}
                        dangerouslySetInnerHTML={{
                            __html: this.getMarkup(bucket),
                        }}
                    />
                ))}
            </g>
        );
    }
}
