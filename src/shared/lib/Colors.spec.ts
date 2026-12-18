import { assert } from 'chai';
import { getClinicalValueColor, getReservedGroupColor } from './Colors';

describe('Colors', () => {
    describe('getReservedGroupColor', () => {
        it('uses the reserved color of a single reserved value', () => {
            assert.equal(
                getReservedGroupColor('Female'),
                getClinicalValueColor('Female')
            );
            assert.equal(
                getReservedGroupColor('Female, TCGA'),
                getClinicalValueColor('Female')
            );
        });

        it('has no reserved color when no value is reserved', () => {
            assert.isUndefined(getReservedGroupColor('My group'));
        });

        it('has no reserved color when several values are reserved', () => {
            assert.isUndefined(getReservedGroupColor('Living, Female'));
            assert.isUndefined(getReservedGroupColor('Female, Male, Unknown'));
            assert.isUndefined(
                getReservedGroupColor('Yes, No, Female, Male, Unknown')
            );
        });
    });
});
