import { assert } from 'chai';
import { formatClinicalValue } from './ClinicalInformationPatientTable';

describe('ClinicalInformationPatientTable', () => {
    describe('formatClinicalValue', () => {
        it('keeps text and integer values as they are', () => {
            assert.equal(formatClinicalValue('Stage II'), 'Stage II');
            assert.equal(formatClinicalValue('64'), '64');
        });

        it('rounds decimal values to one decimal place', () => {
            assert.equal(formatClinicalValue('12.345'), '12.3');
            assert.equal(formatClinicalValue('-3.06'), '-3.1');
        });

        it('shows small decimal values instead of hiding them', () => {
            assert.equal(formatClinicalValue('0.03'), '0.03');
            assert.equal(formatClinicalValue('-0.004'), '-0.004');
        });

        it('does not show NaN for empty values', () => {
            assert.equal(formatClinicalValue(''), '');
            assert.equal(formatClinicalValue('  '), '  ');
        });
    });
});
