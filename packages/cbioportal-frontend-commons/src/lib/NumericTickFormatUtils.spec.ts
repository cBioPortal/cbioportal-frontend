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

        it('caps the decimals of values below 1', () => {
            const ticks = [0, 0.41421356237, 1, 1.82842712475, 3];
            assert.deepEqual(
                ticks.map((t, i) => formatValueTick(t, i, ticks)),
                ['0', '0.414', '1', '1.828', '3']
            );
            assert.equal(formatValueTick(0.123456), '0.123');
        });

        it('rounds to the fewest distinct decimals when asked', () => {
            const label = (ticks: number[]) =>
                ticks.map((t, i) =>
                    formatValueTick(t, i, ticks, { roundToDistinct: true })
                );
            assert.deepEqual(label([26.01, 95.77, 165.53]), [
                '26',
                '96',
                '166',
            ]);
            assert.deepEqual(label([28.6, 28.85, 29.1]), [
                '28.6',
                '28.9',
                '29.1',
            ]);
            assert.deepEqual(label([0.1, 0.175, 0.25]), ['0.1', '0.2', '0.3']);
            assert.deepEqual(label([1e6, 1.5e6, 2e6]), ['1M', '1.5M', '2M']);
        });

        it('never rounds a nonzero tick to 0', () => {
            const ticks = [0.001, 0.0055, 0.01];
            assert.deepEqual(
                ticks.map((t, i) =>
                    formatValueTick(t, i, ticks, { roundToDistinct: true })
                ),
                ['10⁻³', '5.5×10⁻³', '0.01']
            );
            assert.equal(
                formatValueTick(0.3, 0, undefined, { roundToDistinct: true }),
                '0.3'
            );
            assert.deepEqual(
                [0, 0.3, 0.6].map((t, i, all) =>
                    formatValueTick(t, i, all, { roundToDistinct: true })
                ),
                ['0', '0.3', '0.6']
            );
        });

        it('uses exponent notation for tiny values', () => {
            assert.equal(formatValueTick(1e-6), '10⁻⁶');
            assert.equal(formatValueTick(1e-12), '10⁻¹²');
            assert.equal(formatValueTick(2e-4), '2×10⁻⁴');
        });
    });
});
