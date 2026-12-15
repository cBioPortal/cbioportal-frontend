import { assert } from 'chai';
import { defaultFilter, getTextForDataField } from './MutationTable';
import { initMutation } from 'test/MutationMockUtils';

describe('MutationTable helpers', () => {
    describe('getTextForDataField', () => {
        it('returns an empty string for empty data', () => {
            assert.equal(getTextForDataField([], 'sampleId'), '');
        });

        it('returns the requested field value', () => {
            const mutation = initMutation({ sampleId: 'SAMPLE_1' });

            assert.equal(
                getTextForDataField([mutation], 'sampleId'),
                'SAMPLE_1'
            );
        });

        it('returns an empty string when the field is missing', () => {
            const mutation = initMutation({});

            assert.equal(getTextForDataField([mutation], 'unknownField'), '');
        });
    });

    describe('defaultFilter', () => {
        it('returns false for empty data', () => {
            assert.isFalse(defaultFilter([], 'sampleId', 'SAMPLE'));
        });

        it('matches text without case sensitivity', () => {
            const mutation = initMutation({ sampleId: 'Sample_One' });

            assert.isTrue(defaultFilter([mutation], 'sampleId', 'SAMPLE'));
        });

        it('matches partial text', () => {
            const mutation = initMutation({ sampleId: 'SAMPLE_123' });

            assert.isTrue(defaultFilter([mutation], 'sampleId', '123'));
        });

        it('returns true when any mutation matches', () => {
            const mutations = [
                initMutation({ sampleId: 'SAMPLE_1' }),
                initMutation({ sampleId: 'SAMPLE_2' }),
            ];

            assert.isTrue(defaultFilter(mutations, 'sampleId', 'SAMPLE_2'));
        });

        it('returns false when no mutation matches', () => {
            const mutation = initMutation({ sampleId: 'SAMPLE_1' });

            assert.isFalse(defaultFilter([mutation], 'sampleId', 'PATIENT'));
        });
        it('returns false when the field is missing', () => {
            const mutation = initMutation({});

            assert.isFalse(defaultFilter([mutation], 'unknownField', 'SAMPLE'));
        });

        it('matches numeric field values', () => {
            const mutation = initMutation({ startPosition: 12345 });

            assert.isTrue(defaultFilter([mutation], 'startPosition', '234'));
        });
    });
});
