import { assert } from 'chai';
import { SampleMolecularIdentifier } from 'cbioportal-ts-api-client';
import {
    clearHousekeepingChecks,
    fetchAlreadyLogScaled,
    fetchHousekeepingVerdicts,
    hasLogScaledDatatype,
    HOUSEKEEPING_GENE_ENTREZ_IDS,
    HOUSEKEEPING_SAMPLES_PER_PROFILE,
    housekeepingValuesLogScaled,
    isAlreadyLogScaled,
    isLabelledLogScaled,
    LogScaleProfile,
    MIN_SAMPLES_FOR_LOG_SCALED_VERDICT,
    MolecularValue,
    valuesLookLogScaled,
} from './LogScaleUtils';

// Metadata of real profiles on www.cbioportal.org, with their GAPDH and ACTB
// ranges in the comments.
function profile(
    molecularProfileId: string,
    name: string,
    description: string,
    datatype = 'CONTINUOUS',
    molecularAlterationType = 'MRNA_EXPRESSION'
): LogScaleProfile {
    return {
        molecularProfileId,
        molecularAlterationType,
        datatype,
        name,
        description,
    } as LogScaleProfile;
}
// linear, with small batch-correction negatives (min -0.13). GAPDH and ACTB
// 23,000-566,000
const PANCAN_RSEM = profile(
    'coadread_tcga_pan_can_atlas_2018_rna_seq_v2_mrna',
    'mRNA Expression, RSEM (Batch normalized from Illumina HiSeq_RNASeqV2)',
    'mRNA Expression, RSEM (Batch normalized from Illumina HiSeq_RNASeqV2)'
);
// log2: the name says so
const CPTAC_FPKM_LOG2 = profile(
    'brca_cptac_2020_rna_seq_v2_mrna',
    'mRNA expression (FPKM, log2 transformed)',
    'Gene expression by mRNA abundance in FPKM values (values of 0 were considered as missing and replaced by NA before applying log2 transformation)'
);
// log2: only the description says so
const METABRIC_MICROARRAY = profile(
    'brca_metabric_mrna',
    'mRNA expression (Illumina HT-12 v3 microarray)',
    'Expression log2 intensity levels (Illumina HT-12 v3 microarray)'
);
// log2, with negatives down to -8.1; nothing in the metadata says log
const OHSU_RPKM = profile(
    'aml_ohsu_2018_rna_seq_mrna',
    'mRNA expression (RNA Seq RPKM)',
    'Expression levels for genes in 451 AML cases (RNA Seq RPKM).'
);
// log2, no negatives (min 0), nothing in the metadata says log. GAPDH and ACTB
// 13.3-19.5
const IMVIGOR_TPM = profile(
    'blca_iatlas_imvigor210_2017_rna_seq_mrna',
    'mRNA expression (TPM)',
    'Expression levels'
);
// linear, although the name and the description say log. GAPDH up to 5,526
const GLASS_RPKM = profile(
    'difg_glass_2019_rna_seq_mrna',
    'mRNA expression (log RNA Seq RPKM)',
    'Expression levels from 222 diffuse glioma cases (RNA-Seq RPKM) converted to log2 scale.'
);
// linear, with a few negatives down to -1.01. GAPDH up to 534
const NEPC_RNA_SEQ = profile(
    'nepc_wcm_2016_rna_seq_mrna',
    'mRNA expression',
    'RNA-seq data'
);
// log2 TPM; has no housekeeping genes
const CPTAC_MIRNA = profile(
    'luad_cptac_2020_mirna',
    'miRNA expression (log2 TPM)',
    'Micro RNA expression by miRNA abundance in log2 TPM values.'
);
const RPPA = profile(
    'brca_tcga_pan_can_atlas_2018_rppa',
    'Protein expression (RPPA)',
    'Protein expression measured by reverse-phase protein array',
    'LOG2-VALUE',
    'PROTEIN_LEVEL'
);
const MRNA_ZSCORES = profile(
    'brca_tcga_pan_can_atlas_2018_rna_seq_v2_mrna_median_all_sample_Zscores',
    'mRNA expression z-scores relative to all samples (log RNA Seq V2 RSEM)',
    'mRNA expression z-scores relative to all samples (log RNA Seq V2 RSEM)',
    'Z-SCORE'
);
const METHYLATION = profile(
    'brca_tcga_pan_can_atlas_2018_methylation_hm27_hm450_merge',
    'Methylation (HM27 and HM450 merge)',
    'Methylation beta-values',
    'CONTINUOUS',
    'METHYLATION'
);

function values(
    molecularProfileId: string,
    vals: number[],
    firstSample = 0
): MolecularValue[] {
    return vals.map((value, i) => ({
        molecularProfileId,
        sampleId: `S${firstSample + i}`,
        value,
    }));
}

function range<T>(n: number, f: (i: number) => T): T[] {
    return Array.from({ length: n }, (_, i) => f(i));
}

// Stands in for the API: answers with the given housekeeping gene values of
// each profile, and records the requests.
function fakeApi(housekeepingValuesByProfile: { [id: string]: number[] }) {
    const requests: {
        identifiers: SampleMolecularIdentifier[];
        entrezGeneIds: number[];
    }[] = [];
    const fetch = (
        identifiers: SampleMolecularIdentifier[],
        entrezGeneIds: number[]
    ) => {
        requests.push({ identifiers, entrezGeneIds });
        const data: MolecularValue[] = [];
        identifiers.forEach(({ molecularProfileId, sampleId }) => {
            const vals = housekeepingValuesByProfile[molecularProfileId];
            if (vals) {
                const sampleIndex = Number(sampleId.slice(1));
                data.push({
                    molecularProfileId,
                    sampleId,
                    value: vals[sampleIndex % vals.length],
                });
            }
        });
        return Promise.resolve(data);
    };
    return { fetch, requests };
}

describe('LogScaleUtils', () => {
    beforeEach(() => {
        clearHousekeepingChecks();
    });

    describe('hasLogScaledDatatype', () => {
        it('is true for LOG2-VALUE and Z-SCORE', () => {
            assert.isTrue(hasLogScaledDatatype(RPPA));
            assert.isTrue(hasLogScaledDatatype(MRNA_ZSCORES));
            assert.isTrue(hasLogScaledDatatype({ datatype: 'log2-value' }));
        });
        it('is false for CONTINUOUS', () => {
            assert.isFalse(hasLogScaledDatatype(CPTAC_FPKM_LOG2));
            assert.isFalse(hasLogScaledDatatype({} as any));
        });
    });

    describe('isLabelledLogScaled', () => {
        it('recognizes log in the name or the description', () => {
            assert.isTrue(isLabelledLogScaled(CPTAC_FPKM_LOG2));
            assert.isTrue(isLabelledLogScaled(METABRIC_MICROARRAY));
            assert.isTrue(isLabelledLogScaled(CPTAC_MIRNA));
        });
        it('is false when neither mentions log', () => {
            assert.isFalse(isLabelledLogScaled(PANCAN_RSEM));
            assert.isFalse(isLabelledLogScaled(OHSU_RPKM));
            assert.isFalse(isLabelledLogScaled(IMVIGOR_TPM));
        });
        it('only matches log at the start of a word', () => {
            assert.isFalse(
                isLabelledLogScaled({
                    name: 'Methylation (HM450)',
                    description: 'From the pathology catalogue',
                })
            );
        });
        it('does not count words that only start with log', () => {
            assert.isFalse(
                isLabelledLogScaled({
                    description: 'Scores from logistic regression',
                })
            );
            assert.isFalse(
                isLabelledLogScaled({ description: 'Data from the Logan lab' })
            );
            assert.isFalse(
                isLabelledLogScaled({
                    description: 'Data from the Logemann lab',
                })
            );
        });
        it('recognizes log written together with the unit', () => {
            assert.isTrue(
                isLabelledLogScaled({ name: 'mRNA expression (logTPM)' })
            );
            assert.isTrue(
                isLabelledLogScaled({ name: 'mRNA expression, log(TPM+1)' })
            );
            assert.isTrue(
                isLabelledLogScaled({ description: 'RSEM values (log)' })
            );
            assert.isTrue(
                isLabelledLogScaled({ name: 'mRNA expression, log1p(TPM)' })
            );
        });
        it('ignores mentions of log that are negated', () => {
            assert.isFalse(
                isLabelledLogScaled({
                    name: 'mRNA expression (TPM, not log-transformed)',
                })
            );
            assert.isFalse(
                isLabelledLogScaled({ description: 'Non-log RSEM values' })
            );
            assert.isFalse(
                isLabelledLogScaled({
                    description: 'FPKM without log2 transformation',
                })
            );
            assert.isTrue(
                isLabelledLogScaled({
                    name: 'mRNA expression (not batch corrected, log2)',
                }),
                'only the negated mention is ignored'
            );
        });
        it('handles missing fields', () => {
            assert.isFalse(isLabelledLogScaled({}));
        });
    });

    describe('valuesLookLogScaled', () => {
        it('accepts the small batch-correction negatives of PanCan RSEM', () => {
            assert.isFalse(valuesLookLogScaled([-0.17, 0, 12.5, 565767]));
        });
        it('is true for values below -1', () => {
            assert.isTrue(valuesLookLogScaled([-3.73, 1.47, 8.61]));
        });
        it('is false for low positive values of a linear profile', () => {
            // e.g. a lowly expressed gene such as OR2W1 in RSEM
            assert.isFalse(valuesLookLogScaled([0, 0.4, 2.1, 17]));
        });
        it('is false for no values', () => {
            assert.isFalse(valuesLookLogScaled([]));
        });
    });

    describe('housekeepingValuesLogScaled', () => {
        const samples = (vals: number[]) =>
            vals.map((value, i) => ({ sampleId: `S${i}`, value }));

        it('is false when any sample has a linear value', () => {
            assert.isFalse(housekeepingValuesLogScaled(samples([12, 534])));
            assert.isFalse(
                housekeepingValuesLogScaled(
                    samples([...range(30, () => 13.2), 100])
                )
            );
        });
        it('is true when enough samples were checked and none is linear', () => {
            assert.isTrue(
                housekeepingValuesLogScaled(
                    samples(
                        range(MIN_SAMPLES_FOR_LOG_SCALED_VERDICT, () => 19.5)
                    )
                )
            );
        });
        it('is undefined for too few samples', () => {
            assert.isUndefined(
                housekeepingValuesLogScaled(
                    samples(
                        range(
                            MIN_SAMPLES_FOR_LOG_SCALED_VERDICT - 1,
                            () => 19.5
                        )
                    )
                )
            );
            assert.isUndefined(housekeepingValuesLogScaled([]));
        });
        it('counts samples, not values', () => {
            // GAPDH and ACTB of 5 samples
            const data = range(10, i => ({
                sampleId: `S${i % 5}`,
                value: 12,
            }));
            assert.isUndefined(housekeepingValuesLogScaled(data));
        });
        it('uses the higher of the two genes in a sample', () => {
            // e.g. a sample of a linear profile with no GAPDH reads but ACTB 300
            const data = [
                { sampleId: 'S0', value: 0 },
                { sampleId: 'S0', value: 300 },
            ];
            assert.isFalse(housekeepingValuesLogScaled(data));
        });
        it('ignores missing values', () => {
            const data = samples([
                ...range(MIN_SAMPLES_FOR_LOG_SCALED_VERDICT, () => NaN),
                15,
            ]);
            assert.isUndefined(housekeepingValuesLogScaled(data));
        });
    });

    describe('isAlreadyLogScaled', () => {
        it('trusts a log datatype over everything else', () => {
            assert.isTrue(isAlreadyLogScaled(RPPA, [0, 5000], false));
            assert.isTrue(isAlreadyLogScaled(MRNA_ZSCORES));
        });
        it('trusts the housekeeping genes over the name and the values', () => {
            assert.isFalse(isAlreadyLogScaled(GLASS_RPKM, [0, 3], false));
            assert.isFalse(isAlreadyLogScaled(NEPC_RNA_SEQ, [-1.01, 5], false));
            assert.isTrue(isAlreadyLogScaled(IMVIGOR_TPM, [0, 12], true));
        });
        it('uses the name, the description and the values without them', () => {
            assert.isTrue(isAlreadyLogScaled(CPTAC_FPKM_LOG2, [5.7, 12.8]));
            assert.isTrue(isAlreadyLogScaled(OHSU_RPKM, [-8.15, 2.5, 12.9]));
            assert.isFalse(isAlreadyLogScaled(OHSU_RPKM, [2.5, 12.9]));
            assert.isFalse(
                isAlreadyLogScaled(PANCAN_RSEM, [-0.13, 0, 9.4, 565767])
            );
            assert.isFalse(isAlreadyLogScaled(PANCAN_RSEM));
        });
    });

    describe('fetchHousekeepingVerdicts', () => {
        it('fetches GAPDH and ACTB of all profiles in one request', async () => {
            const api = fakeApi({
                [PANCAN_RSEM.molecularProfileId]: [23328, 565767],
                [IMVIGOR_TPM.molecularProfileId]: [13.3, 19.5],
            });
            const verdicts = await fetchHousekeepingVerdicts(
                [PANCAN_RSEM, IMVIGOR_TPM],
                [
                    ...values(
                        PANCAN_RSEM.molecularProfileId,
                        range(20, i => i)
                    ),
                    ...values(
                        IMVIGOR_TPM.molecularProfileId,
                        range(20, i => i)
                    ),
                ],
                api.fetch
            );
            assert.deepEqual(verdicts, {
                [PANCAN_RSEM.molecularProfileId]: false,
                [IMVIGOR_TPM.molecularProfileId]: true,
            });
            assert.equal(api.requests.length, 1);
            assert.deepEqual(
                api.requests[0].entrezGeneIds,
                HOUSEKEEPING_GENE_ENTREZ_IDS
            );
            assert.equal(api.requests[0].identifiers.length, 40);
        });

        it('checks the plotted samples, at most a fixed number per profile', async () => {
            const api = fakeApi({
                [PANCAN_RSEM.molecularProfileId]: [23328],
            });
            // two genes per sample
            const data = [
                ...values(
                    PANCAN_RSEM.molecularProfileId,
                    range(80, () => 1)
                ),
                ...values(
                    PANCAN_RSEM.molecularProfileId,
                    range(80, () => 2)
                ),
            ];
            await fetchHousekeepingVerdicts([PANCAN_RSEM], data, api.fetch);
            const identifiers = api.requests[0].identifiers;
            assert.equal(identifiers.length, HOUSEKEEPING_SAMPLES_PER_PROFILE);
            assert.deepEqual(
                identifiers[0],
                {
                    molecularProfileId: PANCAN_RSEM.molecularProfileId,
                    sampleId: 'S0',
                },
                'samples of the plotted data, without duplicates'
            );
            assert.equal(
                new Set(identifiers.map(id => id.sampleId)).size,
                identifiers.length
            );
        });

        it('fetches each profile once', async () => {
            const api = fakeApi({
                [IMVIGOR_TPM.molecularProfileId]: [13.3, 19.5],
            });
            const data = values(
                IMVIGOR_TPM.molecularProfileId,
                range(20, i => i)
            );
            await fetchHousekeepingVerdicts([IMVIGOR_TPM], data, api.fetch);
            const again = await fetchHousekeepingVerdicts(
                [IMVIGOR_TPM],
                data,
                api.fetch
            );
            assert.isTrue(again[IMVIGOR_TPM.molecularProfileId]);
            assert.equal(api.requests.length, 1);
        });

        it('shares a check that is still in flight', async () => {
            const api = fakeApi({
                [IMVIGOR_TPM.molecularProfileId]: [13.3, 19.5],
            });
            // not awaited one after the other: the second call starts while
            //  the request of the first is pending
            const [first, second] = await Promise.all([
                fetchHousekeepingVerdicts(
                    [IMVIGOR_TPM],
                    values(
                        IMVIGOR_TPM.molecularProfileId,
                        range(20, i => i)
                    ),
                    api.fetch
                ),
                fetchHousekeepingVerdicts(
                    [IMVIGOR_TPM],
                    values(
                        IMVIGOR_TPM.molecularProfileId,
                        range(40, i => i)
                    ),
                    api.fetch
                ),
            ]);
            assert.isTrue(first[IMVIGOR_TPM.molecularProfileId]);
            assert.isTrue(second[IMVIGOR_TPM.molecularProfileId]);
            assert.equal(
                api.requests.length,
                1,
                'the pending check has enough samples for a verdict'
            );
        });

        it('checks again with more samples while a check of too few is in flight', async () => {
            const api = fakeApi({
                [IMVIGOR_TPM.molecularProfileId]: [13.3, 19.5],
            });
            const [few, more] = await Promise.all([
                fetchHousekeepingVerdicts(
                    [IMVIGOR_TPM],
                    values(IMVIGOR_TPM.molecularProfileId, [1, 2, 3]),
                    api.fetch
                ),
                fetchHousekeepingVerdicts(
                    [IMVIGOR_TPM],
                    values(
                        IMVIGOR_TPM.molecularProfileId,
                        range(20, i => i)
                    ),
                    api.fetch
                ),
            ]);
            assert.isUndefined(few[IMVIGOR_TPM.molecularProfileId]);
            assert.isTrue(more[IMVIGOR_TPM.molecularProfileId]);
            assert.equal(api.requests.length, 2);
        });

        it('checks again when more samples are plotted after too few', async () => {
            const api = fakeApi({
                [IMVIGOR_TPM.molecularProfileId]: [13.3, 19.5],
            });
            const few = await fetchHousekeepingVerdicts(
                [IMVIGOR_TPM],
                values(IMVIGOR_TPM.molecularProfileId, [1, 2, 3]),
                api.fetch
            );
            assert.isUndefined(few[IMVIGOR_TPM.molecularProfileId]);
            const same = await fetchHousekeepingVerdicts(
                [IMVIGOR_TPM],
                values(IMVIGOR_TPM.molecularProfileId, [1, 2, 3]),
                api.fetch
            );
            assert.isUndefined(same[IMVIGOR_TPM.molecularProfileId]);
            assert.equal(api.requests.length, 1, 'not for the same samples');
            const more = await fetchHousekeepingVerdicts(
                [IMVIGOR_TPM],
                values(
                    IMVIGOR_TPM.molecularProfileId,
                    range(20, i => i)
                ),
                api.fetch
            );
            assert.isTrue(more[IMVIGOR_TPM.molecularProfileId]);
            assert.equal(api.requests.length, 2);
        });

        it('only checks mRNA profiles without a log datatype', async () => {
            const api = fakeApi({});
            const profiles = [RPPA, MRNA_ZSCORES, METHYLATION];
            const verdicts = await fetchHousekeepingVerdicts(
                profiles,
                profiles.flatMap(p => values(p.molecularProfileId, [1, 2])),
                api.fetch
            );
            assert.equal(api.requests.length, 0);
            assert.deepEqual(Object.values(verdicts), [
                undefined,
                undefined,
                undefined,
            ]);
        });

        it('does not fetch for profiles without plotted samples', async () => {
            const api = fakeApi({});
            const verdicts = await fetchHousekeepingVerdicts(
                [PANCAN_RSEM],
                [],
                api.fetch
            );
            assert.equal(api.requests.length, 0);
            assert.isUndefined(verdicts[PANCAN_RSEM.molecularProfileId]);
        });

        it('gives undefined for profiles without housekeeping genes', async () => {
            // e.g. miRNA profiles
            const api = fakeApi({});
            const verdicts = await fetchHousekeepingVerdicts(
                [CPTAC_MIRNA],
                values(
                    CPTAC_MIRNA.molecularProfileId,
                    range(20, i => i)
                ),
                api.fetch
            );
            assert.isUndefined(verdicts[CPTAC_MIRNA.molecularProfileId]);
        });

        it('gives undefined when the request fails, and tries again next time', async () => {
            let fail = true;
            let calls = 0;
            const fetch = () => {
                calls++;
                return fail
                    ? Promise.reject(new Error('503'))
                    : Promise.resolve(
                          values(
                              PANCAN_RSEM.molecularProfileId,
                              range(20, () => 23328)
                          )
                      );
            };
            const data = values(
                PANCAN_RSEM.molecularProfileId,
                range(20, i => i)
            );
            const failed = await fetchHousekeepingVerdicts(
                [PANCAN_RSEM],
                data,
                fetch
            );
            assert.isUndefined(failed[PANCAN_RSEM.molecularProfileId]);
            fail = false;
            const retried = await fetchHousekeepingVerdicts(
                [PANCAN_RSEM],
                data,
                fetch
            );
            assert.isFalse(retried[PANCAN_RSEM.molecularProfileId]);
            assert.equal(calls, 2);
        });
    });

    describe('fetchAlreadyLogScaled', () => {
        // Housekeeping gene values in the style of each profile
        const api = () =>
            fakeApi({
                [PANCAN_RSEM.molecularProfileId]: [23328, 565767],
                [CPTAC_FPKM_LOG2.molecularProfileId]: [10.1, 12.8],
                [OHSU_RPKM.molecularProfileId]: [9.9, 13.0],
                [IMVIGOR_TPM.molecularProfileId]: [13.3, 19.5],
                [GLASS_RPKM.molecularProfileId]: [27.6, 5525.6, 3931.8],
                // 20 of 49 samples low
                [NEPC_RNA_SEQ.molecularProfileId]: [
                    ...range(20, () => 13.2),
                    ...range(29, () => 533.8),
                ],
            });
        const plotted = (p: LogScaleProfile, vals: number[]) =>
            values(p.molecularProfileId, [
                ...vals,
                ...range(20, i => vals[i % vals.length]),
            ]);

        it('is false for linear profiles', async () => {
            assert.isFalse(
                await fetchAlreadyLogScaled(
                    [PANCAN_RSEM],
                    plotted(PANCAN_RSEM, [-0.13, 0, 9.4, 1500]),
                    api().fetch
                )
            );
        });

        it('is true for log profiles that nothing else gives away', async () => {
            assert.isTrue(
                await fetchAlreadyLogScaled(
                    [IMVIGOR_TPM],
                    plotted(IMVIGOR_TPM, [0, 4.2, 11.8]),
                    api().fetch
                )
            );
        });

        it('is false for linear profiles that look log-scaled', async () => {
            assert.isFalse(
                await fetchAlreadyLogScaled(
                    [GLASS_RPKM],
                    plotted(GLASS_RPKM, [0, 3.5, 240]),
                    api().fetch
                ),
                'labelled log2'
            );
            assert.isFalse(
                await fetchAlreadyLogScaled(
                    [NEPC_RNA_SEQ],
                    plotted(NEPC_RNA_SEQ, [-1.01, 0, 37]),
                    api().fetch
                ),
                'has values below -1'
            );
        });

        it('falls back on the name and the values without housekeeping genes', async () => {
            assert.isTrue(
                await fetchAlreadyLogScaled(
                    [CPTAC_MIRNA],
                    plotted(CPTAC_MIRNA, [2, 9]),
                    api().fetch
                )
            );
            const failing = () => Promise.reject(new Error('offline'));
            assert.isTrue(
                await fetchAlreadyLogScaled(
                    [OHSU_RPKM],
                    plotted(OHSU_RPKM, [-8.1, 2.5, 12.9]),
                    failing
                )
            );
            assert.isFalse(
                await fetchAlreadyLogScaled(
                    [PANCAN_RSEM],
                    plotted(PANCAN_RSEM, [0, 1500]),
                    failing
                )
            );
        });

        it('falls back on the name and the values when the fetch throws', async () => {
            const throwing = (): Promise<MolecularValue[]> => {
                throw new Error('no client');
            };
            assert.isTrue(
                await fetchAlreadyLogScaled(
                    [CPTAC_FPKM_LOG2],
                    plotted(CPTAC_FPKM_LOG2, [3, 9]),
                    throwing
                )
            );
            assert.isFalse(
                await fetchAlreadyLogScaled(
                    [PANCAN_RSEM],
                    plotted(PANCAN_RSEM, [0, 1500]),
                    throwing
                )
            );
        });

        it('is true when any of several plotted profiles is log-scaled', async () => {
            const fake = api();
            assert.isTrue(
                await fetchAlreadyLogScaled(
                    [PANCAN_RSEM, CPTAC_FPKM_LOG2],
                    [
                        ...plotted(PANCAN_RSEM, [0, 1500]),
                        ...plotted(CPTAC_FPKM_LOG2, [5.7, 12.8]),
                    ],
                    fake.fetch
                )
            );
            assert.equal(fake.requests.length, 1);
        });

        it('ignores profiles without plotted values', async () => {
            assert.isFalse(
                await fetchAlreadyLogScaled(
                    [PANCAN_RSEM, RPPA, CPTAC_FPKM_LOG2],
                    plotted(PANCAN_RSEM, [0, 1500]),
                    api().fetch
                )
            );
            assert.isFalse(
                await fetchAlreadyLogScaled([PANCAN_RSEM], [], api().fetch)
            );
        });

        it('is true for profiles with a log datatype, without fetching', async () => {
            const fake = api();
            assert.isTrue(
                await fetchAlreadyLogScaled(
                    [RPPA],
                    plotted(RPPA, [-1.2, 0.4]),
                    fake.fetch
                )
            );
            assert.equal(fake.requests.length, 0);
        });
    });
});
