import * as React from 'react';
import { mount } from 'enzyme';
import { assert } from 'chai';
import sinon from 'sinon';
import { VictoryAxis, VictoryChart, VictoryScatter } from 'victory';
import BatchedScatterPoints, { getPointPath } from './BatchedScatterPoints';

type Point = { x: number; y: number };

const bucket = (fill: string, data: Point[]) => ({
    data,
    fill,
    stroke: '#000000',
    strokeWidth: 1,
    strokeOpacity: 1,
    fillOpacity: 1,
    symbol: 'circle',
});

function render(
    data: Point[],
    onPointOver = sinon.spy(),
    onPointOut = sinon.spy()
) {
    return mount(
        <svg>
            <BatchedScatterPoints<Point>
                buckets={[bucket('#ff0000', data)]}
                x={d => d.x}
                y={d => d.y}
                size={(d, active) => (active ? 6 : 3)}
                scale={{ x: v => v * 10, y: v => v * 100 }}
                onPointOver={onPointOver}
                onPointOut={onPointOut}
            />
        </svg>
    );
}

const paths = (wrapper: ReturnType<typeof render>) =>
    Array.from(wrapper.getDOMNode().querySelectorAll('path'));

describe('BatchedScatterPoints', () => {
    it('draws one path per point at its scaled position', () => {
        const wrapper = render([
            { x: 1, y: 1 },
            { x: 2, y: 3 },
        ]);
        assert.deepEqual(
            paths(wrapper).map(p => p.getAttribute('d')),
            [
                getPointPath('circle', 10, 100, 3),
                getPointPath('circle', 20, 300, 3),
            ]
        );
        wrapper.unmount();
    });

    it('reports the extent of its points so the chart can fit them', () => {
        const props: any = {
            buckets: [
                bucket('#ff0000', [
                    { x: -0.2, y: 5 },
                    { x: NaN, y: 9 },
                ]),
                bucket('#00ff00', [{ x: 1.3, y: 2 }]),
            ],
            x: (d: Point) => d.x,
            y: (d: Point) => d.y,
        };

        assert.deepEqual(BatchedScatterPoints.getDomain(props, 'x'), [
            -0.2,
            1.3,
        ]);
        assert.deepEqual(BatchedScatterPoints.getDomain(props, 'y'), [2, 9]);
    });

    it('skips points without a finite position', () => {
        const wrapper = render([
            { x: NaN, y: 1 },
            { x: 2, y: 3 },
        ]);
        assert.deepEqual(
            paths(wrapper).map(p => p.getAttribute('data-i')),
            ['1']
        );
        wrapper.unmount();
    });

    it('enlarges and reports the hovered point, then restores it', () => {
        const onPointOver = sinon.spy();
        const onPointOut = sinon.spy();
        const data = [
            { x: 1, y: 1 },
            { x: 2, y: 3 },
        ];
        const wrapper = render(data, onPointOver, onPointOut);
        const path = paths(wrapper)[1];
        const group = wrapper.find('g g');

        group.simulate('mouseover', { target: path });
        assert.equal(
            path.getAttribute('d'),
            getPointPath('circle', 20, 300, 6)
        );
        assert.deepEqual(onPointOver.firstCall.args[0], {
            x: 20,
            y: 300,
            datum: data[1],
        });

        group.simulate('mouseout', { target: path });
        assert.equal(
            path.getAttribute('d'),
            getPointPath('circle', 20, 300, 3)
        );
        assert.equal(onPointOut.callCount, 1);
        wrapper.unmount();
    });

    it('draws the same paths as VictoryScatter inside a chart', () => {
        // jittered beyond the axis range, so the points widen the chart
        const data = [
            { x: -0.3, y: 1 },
            { x: 0.4, y: 5 },
            { x: 1.3, y: 9 },
        ];
        const draw = (points: React.ReactElement) => {
            const wrapper = mount(
                <svg>
                    <VictoryChart standalone={false} domainPadding={20}>
                        <VictoryAxis domain={[0, 1]} />
                        {points}
                    </VictoryChart>
                </svg>
            );
            const drawn = Array.from(
                wrapper.getDOMNode().querySelectorAll('path[d]')
            )
                .map(path => path.getAttribute('d')!.trim())
                .filter(d => d !== '');
            wrapper.unmount();
            return drawn;
        };

        const victory = draw(
            <VictoryScatter data={data} size={3} symbol="circle" />
        );
        const batched = draw(
            <BatchedScatterPoints<Point>
                buckets={[bucket('#ff0000', data)]}
                x={d => d.x}
                y={d => d.y}
                size={3}
                onPointOver={() => {}}
                onPointOut={() => {}}
            />
        );

        assert.equal(batched.length, data.length);
        assert.deepEqual(batched, victory);
    });
});
