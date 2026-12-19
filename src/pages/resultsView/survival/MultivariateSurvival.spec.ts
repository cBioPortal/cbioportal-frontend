import { assert } from 'chai';
import { ClinicalAttribute } from 'cbioportal-ts-api-client';
import { getClinicalFactor, getUsableAttributes } from './MultivariateSurvival';

function getAttribute(id: string, datatype = 'STRING') {
    return {
        clinicalAttributeId: id,
        displayName: id,
        datatype,
        patientAttribute: true,
    } as ClinicalAttribute;
}

function getCounts(attributeId: string, values: string[]) {
    return { attributeId, counts: values.map(value => ({ value, count: 1 })) };
}

describe('MultivariateSurvival', () => {
    it('offers the attributes that can be a factor', () => {
        const manyValues = Array.from({ length: 16 }, (_, i) => `${i}`);
        const attributes = [
            getAttribute('SEX'),
            getAttribute('AGE', 'NUMBER'),
            getAttribute('PATIENT_CODE'),
            getAttribute('SAME_FOR_ALL'),
            getAttribute('NO_DATA'),
        ];
        const usable = getUsableAttributes(attributes, [
            getCounts('SEX', ['Female', 'Male', 'NA']),
            getCounts('AGE', manyValues),
            getCounts('PATIENT_CODE', manyValues),
            getCounts('SAME_FOR_ALL', ['Yes', 'NA']),
        ]);
        assert.deepEqual(
            usable.map(a => a.clinicalAttributeId),
            ['SEX', 'AGE']
        );
    });

    it('ignores missing and non-numerical values', () => {
        const data = ['61', 'NA', '>89', ''].map((value, i) => ({
            uniquePatientKey: `p${i}`,
            value,
        }));
        assert.deepEqual(
            getClinicalFactor(getAttribute('AGE', 'NUMBER'), data)
                .valueByPatient,
            { p0: 61 }
        );
        assert.deepEqual(
            getClinicalFactor(getAttribute('AGE'), data).valueByPatient,
            { p0: '61', p2: '>89' }
        );
    });
});
