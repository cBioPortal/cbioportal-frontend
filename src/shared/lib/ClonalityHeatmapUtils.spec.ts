import { assert } from 'chai';
import { MolecularProfile, Mutation } from 'cbioportal-ts-api-client';
import {
    getCancerCellFraction,
    getClonalityHeatmapProfileId,
    getSourceMutationProfileId,
    insertClonalityHeatmapProfiles,
    isClonalityHeatmapProfile,
    isClonalityHeatmapProfileId,
    makeClonalityHeatmapProfile,
} from './ClonalityHeatmapUtils';

describe('ClonalityHeatmapUtils', () => {
    const mutationProfile = {
        molecularProfileId: 'msk_impact_2017_mutations',
        molecularAlterationType: 'MUTATION_EXTENDED',
        datatype: 'MAF',
        name: 'Mutations',
        studyId: 'msk_impact_2017',
    } as MolecularProfile;

    it('round trips profile ids', () => {
        const id = getClonalityHeatmapProfileId('study_mutations');
        assert.isTrue(isClonalityHeatmapProfileId(id));
        assert.isFalse(isClonalityHeatmapProfileId('study_mutations'));
        assert.equal(getSourceMutationProfileId(id), 'study_mutations');
        assert.equal(
            getSourceMutationProfileId('study_mutations'),
            'study_mutations'
        );
    });

    it('makes a clonality heatmap profile from a mutation profile', () => {
        const profile = makeClonalityHeatmapProfile(mutationProfile);
        assert.equal(
            profile.molecularProfileId,
            'msk_impact_2017_mutations_ccf_heatmap'
        );
        assert.equal(profile.molecularAlterationType, 'MUTATION_EXTENDED');
        assert.equal(profile.studyId, 'msk_impact_2017');
        assert.isTrue(isClonalityHeatmapProfile(profile));
        assert.isFalse(isClonalityHeatmapProfile(mutationProfile));
        assert.isFalse(isClonalityHeatmapProfile(undefined));
    });

    it('extracts cancer cell fraction', () => {
        const withCCF = (ccfExpectedCopies: any) =>
            ({
                alleleSpecificCopyNumber: { ccfExpectedCopies },
            } as Mutation);
        assert.equal(getCancerCellFraction(withCCF(0.42)), 0.42);
        assert.equal(getCancerCellFraction(withCCF(0)), 0);
        assert.isUndefined(getCancerCellFraction(withCCF(-1)));
        assert.isUndefined(getCancerCellFraction(withCCF(undefined)));
        assert.isUndefined(getCancerCellFraction(withCCF(NaN)));
        assert.isUndefined(getCancerCellFraction({} as Mutation));
    });

    describe('insertClonalityHeatmapProfiles', () => {
        const mrna = {
            molecularProfileId: 'study_mrna',
            molecularAlterationType: 'MRNA_EXPRESSION',
        } as MolecularProfile;
        const ccf = makeClonalityHeatmapProfile(mutationProfile);
        const ids = (profiles: MolecularProfile[]) =>
            profiles.map(p => p.molecularProfileId);

        it('places a clonality profile right after its VAF profile', () => {
            assert.deepEqual(
                ids(
                    insertClonalityHeatmapProfiles(
                        [mutationProfile, mrna],
                        [ccf]
                    )
                ),
                [
                    'msk_impact_2017_mutations',
                    'msk_impact_2017_mutations_ccf_heatmap',
                    'study_mrna',
                ]
            );
        });

        it('keeps clonality profiles when no VAF profile is listed', () => {
            assert.deepEqual(
                ids(insertClonalityHeatmapProfiles([mrna], [ccf])),
                ['study_mrna', 'msk_impact_2017_mutations_ccf_heatmap']
            );
            assert.deepEqual(ids(insertClonalityHeatmapProfiles([], [ccf])), [
                'msk_impact_2017_mutations_ccf_heatmap',
            ]);
        });

        it('returns the heatmap profiles unchanged without clonality data', () => {
            assert.deepEqual(
                ids(
                    insertClonalityHeatmapProfiles([mutationProfile, mrna], [])
                ),
                ['msk_impact_2017_mutations', 'study_mrna']
            );
        });
    });
});
