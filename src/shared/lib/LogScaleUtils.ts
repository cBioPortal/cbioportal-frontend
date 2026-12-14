import _ from 'lodash';
import {
    MolecularDataMultipleStudyFilter,
    MolecularProfile,
    NumericGeneMolecularData,
    SampleMolecularIdentifier,
} from 'cbioportal-ts-api-client';
import { getClient } from 'shared/api/cbioportalClientInstance';
import { AlterationTypeConstants } from 'shared/constants';

// Whether a profile's values are already log-transformed, so that charts don't
// offer to log-transform them again. The datatype is the only metadata that
// says so reliably, and most log-transformed mRNA profiles have datatype
// CONTINUOUS, like the linear ones. For mRNA profiles the values of
// housekeeping genes settle it; otherwise the name, the description and the
// plotted values are used.

export type LogScaleProfile = Pick<
    MolecularProfile,
    'molecularProfileId' | 'molecularAlterationType' | 'datatype'
> &
    Partial<Pick<MolecularProfile, 'name' | 'description'>>;

export type MolecularValue = Pick<
    NumericGeneMolecularData,
    'molecularProfileId' | 'sampleId' | 'value'
>;

// Data types whose values are on a log (or standardized) scale by definition.
const LOG_SCALED_DATATYPES = ['LOG2-VALUE', 'Z-SCORE'];

// Matches "log", "log2", "log10", "log1p", "log-transformed", "log TPM", "log2cpm",
// "logTPM", "log(TPM+1)", "(log)", ... but not words that only start with log, such
// as "logistic", "Logan" or "Logemann".
const LOG_SCALED_TEXT = /\blog(?:2|10|1p|e\b|arithm\w*|[\s_(),.;:-]|tpm|cpm|fpkm|rpkm|$)/i;

// "not log-transformed", "non-log", "without log2" say the opposite, so they are
// removed before looking for a mention of log.
const NOT_LOG_SCALED_TEXT = /\b(?:not|non|no|without)[\s-]*log\w*/gi;

function mentionsLog(text: string): boolean {
    return LOG_SCALED_TEXT.test(text.replace(NOT_LOG_SCALED_TEXT, ''));
}

// Linear expression values are never meaningfully negative. Batch-corrected
// RSEM (TCGA PanCanAtlas) contains small negatives, down to about -0.2, so only
// values below this threshold are taken as evidence of a log scale.
export const LOG_SCALED_MIN_VALUE = -1;

// GAPDH and ACTB are highly expressed in every tissue. On a linear scale (RSEM,
// TPM, FPKM, counts, microarray intensities) they reach hundreds to hundreds of
// thousands; log2-transformed they stay below about 20. Of the 348 continuous
// mRNA profiles with values for them on www.cbioportal.org in December 2026,
// every log-transformed one had GAPDH and ACTB below 20 in all samples, and
// every linear one had them above 530 in at least one sample.
export const HOUSEKEEPING_GENE_ENTREZ_IDS = [
    2597, // GAPDH
    60, // ACTB
];

// A housekeeping gene value this high is only possible on a linear scale.
export const LINEAR_HOUSEKEEPING_VALUE = 100;

// Some samples of linear profiles have low GAPDH and ACTB as well (up to 41% of
// the samples, in one profile), so low values only show a log scale when there
// are enough samples.
export const MIN_SAMPLES_FOR_LOG_SCALED_VERDICT = 10;

// The number of samples per profile whose housekeeping genes are fetched.
export const HOUSEKEEPING_SAMPLES_PER_PROFILE = 50;

export function hasLogScaledDatatype(
    profile: Pick<MolecularProfile, 'datatype'>
): boolean {
    return LOG_SCALED_DATATYPES.includes(
        (profile.datatype || '').toUpperCase()
    );
}

export function isLabelledLogScaled(
    profile: Partial<Pick<MolecularProfile, 'name' | 'description'>>
): boolean {
    return (
        mentionsLog(profile.name || '') ||
        mentionsLog(profile.description || '')
    );
}

export function valuesLookLogScaled(values: number[]): boolean {
    return values.some(v => v < LOG_SCALED_MIN_VALUE);
}

/**
 * What the housekeeping gene values of one profile say: false if any sample is
 * on a linear scale, true if enough samples were checked and none is,
 * undefined if that can't be told.
 */
export function housekeepingValuesLogScaled(
    housekeepingData: Pick<MolecularValue, 'sampleId' | 'value'>[]
): boolean | undefined {
    const sampleMaxima = _.map(
        _.groupBy(
            housekeepingData.filter(d => Number.isFinite(d.value)),
            d => d.sampleId
        ),
        sampleData => _.max(sampleData.map(d => d.value))!
    );
    if (sampleMaxima.some(max => max >= LINEAR_HOUSEKEEPING_VALUE)) {
        return false;
    }
    if (sampleMaxima.length >= MIN_SAMPLES_FOR_LOG_SCALED_VERDICT) {
        return true;
    }
    return undefined;
}

export function canCheckHousekeepingGenes(profile: LogScaleProfile): boolean {
    return (
        profile.molecularAlterationType ===
            AlterationTypeConstants.MRNA_EXPRESSION &&
        !hasLogScaledDatatype(profile)
    );
}

/**
 * Whether a profile's values are already log-transformed.
 *
 * @param values the plotted values of the profile
 * @param housekeepingLogScaled what its housekeeping gene values say, see
 *  housekeepingValuesLogScaled
 */
export function isAlreadyLogScaled(
    profile: LogScaleProfile,
    values: number[] = [],
    housekeepingLogScaled?: boolean
): boolean {
    if (hasLogScaledDatatype(profile)) {
        return true;
    }
    if (housekeepingLogScaled !== undefined) {
        // the values outweigh the name and description, which are sometimes
        //  wrong (difg_glass_2019 says log2, but its values are linear)
        return housekeepingLogScaled;
    }
    return isLabelledLogScaled(profile) || valuesLookLogScaled(values);
}

export type FetchMolecularData = (
    sampleMolecularIdentifiers: SampleMolecularIdentifier[],
    entrezGeneIds: number[]
) => Promise<MolecularValue[]>;

function fetchMolecularDataFromApi(
    sampleMolecularIdentifiers: SampleMolecularIdentifier[],
    entrezGeneIds: number[]
): Promise<MolecularValue[]> {
    return getClient().fetchMolecularDataInMultipleMolecularProfilesUsingPOST({
        projection: 'SUMMARY',
        molecularDataMultipleStudyFilter: {
            entrezGeneIds,
            sampleMolecularIdentifiers,
        } as MolecularDataMultipleStudyFilter,
    });
}

type HousekeepingCheck = {
    samplesChecked: number;
    verdict: Promise<boolean | undefined>;
    // whether the verdict turned out undefined; undefined while the request is
    //  pending
    inconclusive?: boolean;
};

// The housekeeping gene check of each profile. A verdict doesn't depend on
// which of the profile's samples were checked, so it is kept for the session;
// an inconclusive one is checked again when more samples are plotted.
let housekeepingChecks: {
    [molecularProfileId: string]: HousekeepingCheck;
} = {};

export function clearHousekeepingChecks() {
    housekeepingChecks = {};
}

function needsHousekeepingCheck(
    molecularProfileId: string,
    sampleCount: number
): boolean {
    const check = housekeepingChecks[molecularProfileId];
    if (!check) {
        return true;
    }
    // A pending check of too few samples for a log verdict may turn out
    // inconclusive as well, so a caller with more samples doesn't wait for it.
    const mayBeInconclusive =
        check.inconclusive === undefined
            ? check.samplesChecked < MIN_SAMPLES_FOR_LOG_SCALED_VERDICT
            : check.inconclusive;
    return mayBeInconclusive && sampleCount > check.samplesChecked;
}

/**
 * Fetches what the housekeeping genes of each mRNA profile say, in up to
 * HOUSEKEEPING_SAMPLES_PER_PROFILE of the profile's samples in `data`, with one
 * request. Never rejects: profiles that aren't checked, or whose genes can't be
 * fetched, get undefined.
 */
export async function fetchHousekeepingVerdicts(
    profiles: LogScaleProfile[],
    data: Pick<MolecularValue, 'molecularProfileId' | 'sampleId'>[],
    fetchMolecularData: FetchMolecularData = fetchMolecularDataFromApi
): Promise<{ [molecularProfileId: string]: boolean | undefined }> {
    const sampleIdsByProfile = _.mapValues(
        _.groupBy(data, d => d.molecularProfileId),
        profileData =>
            _.uniq(profileData.map(d => d.sampleId)).slice(
                0,
                HOUSEKEEPING_SAMPLES_PER_PROFILE
            )
    );
    const profileIdsToFetch = _.uniq(
        profiles
            .filter(
                p =>
                    canCheckHousekeepingGenes(p) &&
                    p.molecularProfileId in sampleIdsByProfile &&
                    needsHousekeepingCheck(
                        p.molecularProfileId,
                        sampleIdsByProfile[p.molecularProfileId].length
                    )
            )
            .map(p => p.molecularProfileId)
    );
    if (profileIdsToFetch.length > 0) {
        // a fetch that throws is handled like one that rejects
        const request = Promise.resolve().then(() =>
            fetchMolecularData(
                _.flatMap(profileIdsToFetch, molecularProfileId =>
                    sampleIdsByProfile[molecularProfileId].map(sampleId => ({
                        molecularProfileId,
                        sampleId,
                    }))
                ),
                HOUSEKEEPING_GENE_ENTREZ_IDS
            )
        );
        for (const molecularProfileId of profileIdsToFetch) {
            const check: HousekeepingCheck = {
                samplesChecked: sampleIdsByProfile[molecularProfileId].length,
                verdict: request
                    .then(housekeepingData => {
                        const verdict = housekeepingValuesLogScaled(
                            housekeepingData.filter(
                                d => d.molecularProfileId === molecularProfileId
                            )
                        );
                        check.inconclusive = verdict === undefined;
                        return verdict;
                    })
                    .catch(() => {
                        // try again next time
                        if (housekeepingChecks[molecularProfileId] === check) {
                            delete housekeepingChecks[molecularProfileId];
                        }
                        return undefined;
                    }),
            };
            housekeepingChecks[molecularProfileId] = check;
        }
    }
    const verdicts = await Promise.all(
        profiles.map(p => {
            const check = housekeepingChecks[p.molecularProfileId];
            return check && canCheckHousekeepingGenes(p)
                ? check.verdict
                : undefined;
        })
    );
    return _.zipObject(
        profiles.map(p => p.molecularProfileId),
        verdicts
    );
}

/**
 * Whether the plotted values of any of the profiles are already
 * log-transformed. Profiles without values in `data` don't count. Never
 * rejects.
 *
 * @param data the plotted values. The housekeeping genes of mRNA profiles are
 *  checked in (some of) these samples.
 */
export async function fetchAlreadyLogScaled(
    profiles: LogScaleProfile[],
    data: MolecularValue[],
    fetchMolecularData?: FetchMolecularData
): Promise<boolean> {
    const valuesByProfile = _.mapValues(
        _.groupBy(data, d => d.molecularProfileId),
        profileData => profileData.map(d => d.value)
    );
    const plottedProfiles = profiles.filter(
        p => p.molecularProfileId in valuesByProfile
    );
    const housekeeping = await fetchHousekeepingVerdicts(
        plottedProfiles,
        data,
        fetchMolecularData
    );
    return plottedProfiles.some(p =>
        isAlreadyLogScaled(
            p,
            valuesByProfile[p.molecularProfileId],
            housekeeping[p.molecularProfileId]
        )
    );
}
