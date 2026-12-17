import { assert } from 'chai';
import { mount } from 'enzyme';
import * as React from 'react';
import { GradientBarHandles } from './GradientRangeEditor';

describe('GradientBarHandles', () => {
    it('uses updated autoMin/autoMax bounds when dragging after a clip', () => {
        const commits: { min: number; mid: number; max: number }[] = [];
        const wrapper = mount(
            <GradientBarHandles
                autoMin={0}
                autoMax={100}
                min={0}
                mid={50}
                max={100}
                onChange={next => commits.push(next)}
            />
        );

        const layerNode = wrapper.getDOMNode() as HTMLDivElement;
        layerNode.getBoundingClientRect = () =>
            ({
                left: 0,
                width: 100,
                top: 0,
                height: 10,
                right: 100,
                bottom: 10,
                x: 0,
                y: 0,
                toJSON: () => {},
            } as DOMRect);

        // Clipping rebases the ruler from [0, 100] to [20, 80].
        wrapper.setProps({
            autoMin: 20,
            autoMax: 80,
            min: 20,
            mid: 50,
            max: 80,
        });
        wrapper.update();

        // Drag the min handle to 25% of [20, 80] (= 35, not 25 from the stale [0, 100] range).
        wrapper.find('div[title^="Min:"]').simulate('pointerdown', {
            preventDefault: () => {},
            stopPropagation: () => {},
        });
        window.dispatchEvent(
            Object.assign(new Event('pointermove'), { clientX: 25 })
        );
        window.dispatchEvent(new Event('pointerup'));

        assert.equal(commits.length, 1);
        assert.closeTo(commits[0].min, 35, 1e-9);
        wrapper.unmount();
    });

    it('stops dragging on pointercancel and detaches window listeners', () => {
        const commits: { min: number; mid: number; max: number }[] = [];
        const wrapper = mount(
            <GradientBarHandles
                autoMin={0}
                autoMax={100}
                min={0}
                mid={50}
                max={100}
                onChange={next => commits.push(next)}
            />
        );

        const layerNode = wrapper.getDOMNode() as HTMLDivElement;
        layerNode.getBoundingClientRect = () =>
            ({
                left: 0,
                width: 100,
                top: 0,
                height: 10,
                right: 100,
                bottom: 10,
                x: 0,
                y: 0,
                toJSON: () => {},
            } as DOMRect);

        wrapper.find('div[title^="Min:"]').simulate('pointerdown', {
            preventDefault: () => {},
            stopPropagation: () => {},
        });
        window.dispatchEvent(new Event('pointercancel'));
        window.dispatchEvent(
            Object.assign(new Event('pointermove'), { clientX: 40 })
        );
        window.dispatchEvent(new Event('pointerup'));

        assert.equal(commits.length, 0);
        wrapper.unmount();
    });
});
