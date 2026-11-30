import { assert } from 'chai';
import { formatValueTick } from './NumericTickFormatUtils';

describe('NumericTickFormatUtils', () => {
    describe('formatValueTick', () => {
        it('formats large values compactly', () => {
            assert.equal(formatValueTick(1500), '1.5k');
            assert.equal(formatValueTick(10000), '10k');
            assert.equal(formatValueTick(2e6), '2M');
        });

        it('formats ordinary values as-is', () => {
            assert.equal(formatValueTick(0), '0');
            assert.equal(formatValueTick(1), '1');
            assert.equal(formatValueTick(-2.5), '-2.5');
            assert.equal(formatValueTick(0.05), '0.05');
        });

        it('adds decimals to keep million-scale ticks distinct', () => {
            const ticks = [1e6, 1.005e6, 1.01e6, 1.015e6, 1.02e6];
            assert.deepEqual(
                ticks.map((t, i) => formatValueTick(t, i, ticks)),
                ['1M', '1.005M', '1.01M', '1.015M', '1.02M']
            );
        });

        it('adds decimals to keep thousand-scale ticks distinct', () => {
            const ticks = [1000, 1005, 1010];
            assert.deepEqual(
                ticks.map((t, i) => formatValueTick(t, i, ticks)),
                ['1k', '1.005k', '1.01k']
            );
        });

        it('keeps short labels when ticks are already distinct', () => {
            const ticks = [0, 500000, 1e6, 1.5e6];
            assert.deepEqual(
                ticks.map((t, i) => formatValueTick(t, i, ticks)),
                ['0', '500k', '1M', '1.5M']
            );
        });

        it('keeps every decimal needed to label ticks exactly', () => {
            const ticks = [1, 1.25, 1.5, 1.75, 2];
            assert.deepEqual(
                ticks.map((t, i) => formatValueTick(t, i, ticks)),
                ['1', '1.25', '1.5', '1.75', '2']
            );
        });

        it('labels small log ticks without rounding them to 0', () => {
            const ticks = [1e-8, 1e-4, 0.01, 1, 100, 1e4];
            assert.deepEqual(
                ticks.map((t, i) => formatValueTick(t, i, ticks)),
                ['10⁻⁸', '10⁻⁴', '0.01', '1', '100', '10k']
            );
        });

        it('uses exponent notation for tiny values', () => {
            assert.equal(formatValueTick(1e-6), '10⁻⁶');
            assert.equal(formatValueTick(1e-12), '10⁻¹²');
            assert.equal(formatValueTick(2e-4), '2×10⁻⁴');
        });
    });
});
