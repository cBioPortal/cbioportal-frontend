import { assert } from 'chai';
import { mount } from 'enzyme';
import * as React from 'react';
import { EmbeddingDeckGLVisualization } from './EmbeddingDeckGLVisualization';
import { EmbeddingPoint } from './EmbeddingTypes';

describe('EmbeddingDeckGLVisualization', () => {
    const data: EmbeddingPoint[] = [
        { x: 0, y: 0, sampleId: 's1', displayLabel: 'A', color: '#ff0000' },
        { x: 1, y: 1, sampleId: 's2', displayLabel: 'B', color: '#00ff00' },
    ];

    it('cancels an active lasso when parent switches selectionMode to none', () => {
        const wrapper = mount(
            <EmbeddingDeckGLVisualization
                data={data}
                height={500}
                selectionMode="lasso"
                selectionCount={0}
            />
        );

        const plotDiv = wrapper.find('div').at(1);
        plotDiv.simulate('pointerdown', {
            button: 0,
            isPrimary: true,
            pointerId: 1,
            clientX: 10,
            clientY: 10,
            currentTarget: {
                getBoundingClientRect: () => ({ left: 0, top: 0 }),
            },
        });
        assert.isTrue((wrapper.state() as any).isSelecting);

        wrapper.setProps({ selectionMode: 'none' });
        wrapper.update();
        assert.isFalse((wrapper.state() as any).isSelecting);
        assert.deepEqual((wrapper.state() as any).selectionPath, []);
        wrapper.unmount();
    });

    it('does not start a lasso when pointerdown originates inside controls or legend', () => {
        const wrapper = mount(
            <EmbeddingDeckGLVisualization
                data={data}
                height={500}
                selectionMode="lasso"
                selectionCount={0}
                renderControls={() => (
                    <button data-test="custom-control">Control</button>
                )}
            />
        );

        wrapper
            .find('button[data-test="custom-control"]')
            .simulate('pointerdown', {
                button: 0,
                isPrimary: true,
                pointerId: 1,
                clientX: 20,
                clientY: 20,
            });
        assert.isFalse((wrapper.state() as any).isSelecting);
        wrapper.unmount();
    });

    it('keeps controlled height instead of feeding back subpixel rect height', () => {
        const wrapper = mount(
            <EmbeddingDeckGLVisualization data={data} height={500} />
        );
        const containerNode = wrapper.getDOMNode() as HTMLDivElement;
        containerNode.getBoundingClientRect = () =>
            ({
                width: 800,
                height: 499.984375,
                top: 0,
                left: 0,
                right: 800,
                bottom: 499.984375,
                x: 0,
                y: 0,
                toJSON: () => {},
            } as DOMRect);

        (wrapper.instance() as any).measureContainer();
        wrapper.update();
        assert.equal((wrapper.state() as any).actualWidth, 800);
        assert.equal((wrapper.state() as any).actualHeight, 500);
        wrapper.unmount();
    });
});
