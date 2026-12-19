import { assert } from 'chai';
import { interpolateReds } from 'd3-scale-chromatic';
import { ClinicalData } from 'cbioportal-ts-api-client';
import { getClinicalAttributeColoring } from './ClinicalDataCacheUtils';

const makeClinicalData = (values: unknown[]): ClinicalData[] =>
    values.map(value => ({ value } as ClinicalData));

describe('ClinicalDataCacheUtils', () => {
    describe('getClinicalAttributeColoring', () => {
        it('returns a valid Reds color instead of black when min equals max', () => {
            const result = getClinicalAttributeColoring(
                makeClinicalData(['5', '5']),
                'NUMBER'
            );

            assert.deepEqual(result.numericalValueRange, [5, 5]);
            assert.strictEqual(
                result.numericalValueToColor!(5),
                interpolateReds(0.5)
            );
            assert.notStrictEqual(
                result.numericalValueToColor!(5),
                'rgb(0, 0, 0)'
            );
            assert.strictEqual(
                result.logScaleNumericalValueToColor!(5),
                interpolateReds(0.5)
            );
            assert.notStrictEqual(
                result.logScaleNumericalValueToColor!(5),
                'rgb(0, 0, 0)'
            );
        });

        it('guards log-scale coloring when distinct values are all clamped to 0.01', () => {
            const result = getClinicalAttributeColoring(
                makeClinicalData(['0', '0.005']),
                'NUMBER'
            );

            assert.deepEqual(result.numericalValueRange, [0, 0.005]);
            assert.strictEqual(
                result.numericalValueToColor!(0),
                interpolateReds(0)
            );
            assert.strictEqual(
                result.numericalValueToColor!(0.005),
                interpolateReds(1)
            );
            assert.strictEqual(
                result.logScaleNumericalValueToColor!(0),
                interpolateReds(0.5)
            );
            assert.strictEqual(
                result.logScaleNumericalValueToColor!(0.005),
                interpolateReds(0.5)
            );
        });

        it('interpolates linear and log scales across normal positive ranges', () => {
            const result = getClinicalAttributeColoring(
                makeClinicalData(['0', '10']),
                'NUMBER'
            );

            assert.deepEqual(result.numericalValueRange, [0, 10]);
            assert.strictEqual(
                result.numericalValueToColor!(0),
                interpolateReds(0)
            );
            assert.strictEqual(
                result.numericalValueToColor!(10),
                interpolateReds(1)
            );
            assert.strictEqual(
                result.logScaleNumericalValueToColor!(0),
                interpolateReds(0)
            );
            assert.strictEqual(
                result.logScaleNumericalValueToColor!(10),
                interpolateReds(1)
            );
        });

        it('omits log-scale coloring when values include negative numbers', () => {
            const result = getClinicalAttributeColoring(
                makeClinicalData(['-5', '5']),
                'NUMBER'
            );

            assert.deepEqual(result.numericalValueRange, [-5, 5]);
            assert.isUndefined(result.logScaleNumericalValueToColor);
            assert.strictEqual(
                result.numericalValueToColor!(-5),
                interpolateReds(0)
            );
            assert.strictEqual(
                result.numericalValueToColor!(5),
                interpolateReds(1)
            );
        });

        it('ignores whitespace and non-finite values while preserving numeric zero', () => {
            const whitespaceOnly = getClinicalAttributeColoring(
                makeClinicalData(['   ', '', 'NaN', 'Infinity', 'abc']),
                'NUMBER'
            );
            assert.isUndefined(whitespaceOnly.numericalValueRange);
            assert.strictEqual(
                whitespaceOnly.numericalValueToColor!(0),
                '#000000'
            );

            const withNumericZero = getClinicalAttributeColoring(
                makeClinicalData(['   ', 0, '10']),
                'NUMBER'
            );
            assert.deepEqual(withNumericZero.numericalValueRange, [0, 10]);
            assert.strictEqual(
                withNumericZero.numericalValueToColor!(0),
                interpolateReds(0)
            );
        });

        it('maps string clinical values to categories', () => {
            const result = getClinicalAttributeColoring(
                makeClinicalData(['Primary', 'Metastatic']),
                'STRING'
            );

            assert.isDefined(result.categoryToColor);
            assert.isString(result.categoryToColor!['Primary']);
            assert.isString(result.categoryToColor!['Metastatic']);
            assert.isUndefined(result.numericalValueToColor);
        });
    });
});
