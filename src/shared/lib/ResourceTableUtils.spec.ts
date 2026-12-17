import { assert } from 'chai';
import {
    isStudyWideResource,
    resourceIdsInEveryStudy,
} from './ResourceTableUtils';

describe('isStudyWideResource', () => {
    it('is true when rows exist but none belong to a patient or sample', () => {
        assert.isTrue(
            isStudyWideResource({
                totalCount: 1,
                patientCount: 0,
                sampleCount: 0,
            })
        );
    });

    it('is false when any row belongs to a patient or sample', () => {
        assert.isFalse(
            isStudyWideResource({
                totalCount: 3,
                patientCount: 2,
                sampleCount: 0,
            })
        );
        assert.isFalse(
            isStudyWideResource({
                totalCount: 3,
                patientCount: 0,
                sampleCount: 2,
            })
        );
    });

    it('is false when the resource has no rows', () => {
        assert.isFalse(
            isStudyWideResource({
                totalCount: 0,
                patientCount: 0,
                sampleCount: 0,
            })
        );
    });
});

describe('resourceIdsInEveryStudy', () => {
    const definitions = [
        { studyId: 'brca', resourceId: 'IDC_SLIM' },
        { studyId: 'brca', resourceId: 'IDC_OHIF_MG' },
        { studyId: 'luad', resourceId: 'IDC_SLIM' },
        { studyId: 'luad', resourceId: 'IDC_OHIF_CT' },
    ];

    it('keeps only the resources every study defines', () => {
        assert.deepEqual(
            Array.from(resourceIdsInEveryStudy(definitions, ['brca', 'luad'])),
            ['IDC_SLIM']
        );
    });

    it('keeps every resource of a single study', () => {
        assert.sameMembers(
            Array.from(resourceIdsInEveryStudy(definitions, ['brca'])),
            ['IDC_SLIM', 'IDC_OHIF_MG']
        );
    });

    it('keeps nothing when a queried study defines no resources', () => {
        assert.deepEqual(
            Array.from(
                resourceIdsInEveryStudy(definitions, ['brca', 'luad', 'acc'])
            ),
            []
        );
    });
});
