import _ from 'lodash';
import { PatientSurvival } from 'shared/model/PatientSurvival';
import { CoxObservation } from './coxRegression';

export const MAX_CATEGORIES_PER_FACTOR = 15;

export type CoxFactor = {
    id: string;
    label: string;
    // Patients without a value are left out of the model
    valueByPatient: { [uniquePatientKey: string]: string | number };
} & (
    | { type: 'numerical' }
    // Categories in display order. Without it they are sorted by name
    | { type: 'categorical'; categories?: string[] }
);

export enum CoxRowType {
    NUMERICAL = 'NUMERICAL',
    REFERENCE = 'REFERENCE',
    CATEGORY = 'CATEGORY',
    NO_EVENTS = 'NO_EVENTS',
}

export type CoxRow = {
    type: CoxRowType;
    factorLabel: string;
    category?: string;
    patientCount: number;
    eventCount: number;
    // The increase of a numerical factor that the hazard ratio belongs to
    unit?: number;
    // The covariate of the model that this row shows
    covariateName?: string;
};

export enum UnusedFactorReason {
    SINGLE_VALUE = 'SINGLE_VALUE',
    TOO_MANY_CATEGORIES = 'TOO_MANY_CATEGORIES',
    NO_DATA = 'NO_DATA',
}

export type CoxInput = {
    rows: CoxRow[];
    covariateNames: string[];
    observations: CoxObservation[];
    unusedFactors: { label: string; reason: UnusedFactorReason }[];
    missingPatientCount: number;
};

function hasValue(factor: CoxFactor, patient: PatientSurvival) {
    return factor.valueByPatient[patient.uniquePatientKey] !== undefined;
}

function getUnusedReason(
    factor: CoxFactor,
    patients: PatientSurvival[]
): UnusedFactorReason | undefined {
    const valueCount = _.uniq(
        patients
            .filter(p => hasValue(factor, p))
            .map(p => factor.valueByPatient[p.uniquePatientKey])
    ).length;
    if (valueCount === 0) {
        return UnusedFactorReason.NO_DATA;
    }
    if (valueCount === 1) {
        return UnusedFactorReason.SINGLE_VALUE;
    }
    if (
        factor.type === 'categorical' &&
        valueCount > MAX_CATEGORIES_PER_FACTOR
    ) {
        return UnusedFactorReason.TOO_MANY_CATEGORIES;
    }
    return undefined;
}

/**
 * The power of ten closest to the standard deviation, e.g. 10 for an age in years.
 * The hazard ratio of a much smaller increase is too close to 1 to read.
 */
export function getUnit(values: number[]): number {
    const mean = _.mean(values);
    const deviation = Math.sqrt(_.meanBy(values, v => (v - mean) ** 2));
    const exponent = Math.round(Math.log10(deviation));
    return (
        10 **
        (values.every(Number.isInteger) ? Math.max(exponent, 0) : exponent)
    );
}

/**
 * Turns the factors that a user picks into the covariates of a Cox model. Each
 * category is compared to a reference category: the first one if the factor has
 * its own order, otherwise the one with the most patients.
 *
 * The hazard ratio of a category without events is zero, so its patients have no
 * influence on the rest of the model. They are left out, because the model can't
 * be fitted with them.
 */
export function getCoxInput(
    patientSurvivals: PatientSurvival[],
    factors: CoxFactor[]
): CoxInput {
    const atRisk = patientSurvivals.filter(
        p => !p.entryMonths || p.entryMonths < p.months
    );
    const unusedFactors: CoxInput['unusedFactors'] = [];
    let usedFactors = factors.filter(factor => {
        const reason = getUnusedReason(factor, atRisk);
        if (reason) {
            unusedFactors.push({ label: factor.label, reason });
        }
        return !reason;
    });

    let complete: PatientSurvival[];
    let factorCount: number;
    do {
        // Leaving out patients with missing values can leave a factor with one value
        factorCount = usedFactors.length;
        complete = atRisk.filter(p => usedFactors.every(f => hasValue(f, p)));
        usedFactors = usedFactors.filter(factor => {
            const reason = getUnusedReason(factor, complete);
            if (reason) {
                unusedFactors.push({ label: factor.label, reason });
            }
            return !reason;
        });
    } while (usedFactors.length < factorCount);

    const rows: CoxRow[] = [];
    const getters: ((patientKey: string) => number)[] = [];
    const covariateNames: string[] = [];
    const patientsWithoutInfluence = new Set<string>();

    for (const factor of usedFactors) {
        const { label: factorLabel, valueByPatient } = factor;
        if (factor.type === 'numerical') {
            const unit = getUnit(
                complete.map(p => valueByPatient[p.uniquePatientKey] as number)
            );
            rows.push({
                type: CoxRowType.NUMERICAL,
                factorLabel,
                patientCount: complete.length,
                eventCount: complete.filter(p => p.status).length,
                unit,
                covariateName: factor.id,
            });
            covariateNames.push(factor.id);
            getters.push(key => (valueByPatient[key] as number) / unit);
            continue;
        }

        const patientsByCategory = _.groupBy(
            complete,
            p => valueByPatient[p.uniquePatientKey]
        );
        const categories = (
            factor.categories || _.keys(patientsByCategory).sort()
        ).filter(category => category in patientsByCategory);
        const withEvents = categories.filter(category =>
            patientsByCategory[category].some(p => p.status)
        );
        const reference = factor.categories
            ? withEvents[0]
            : _.maxBy(withEvents, c => patientsByCategory[c].length);

        _.sortBy(categories, c => c !== reference).forEach(category => {
            const patients = patientsByCategory[category];
            const row = {
                factorLabel,
                category,
                patientCount: patients.length,
                eventCount: patients.filter(p => p.status).length,
            };
            if (category === reference) {
                rows.push({ ...row, type: CoxRowType.REFERENCE });
            } else if (row.eventCount === 0) {
                rows.push({ ...row, type: CoxRowType.NO_EVENTS });
                patients.forEach(p =>
                    patientsWithoutInfluence.add(p.uniquePatientKey)
                );
            } else {
                const covariateName = `${factor.id}: ${category}`;
                rows.push({ ...row, type: CoxRowType.CATEGORY, covariateName });
                covariateNames.push(covariateName);
                getters.push(key => (valueByPatient[key] === category ? 1 : 0));
            }
        });
    }

    return {
        rows,
        covariateNames,
        observations: complete
            .filter(p => !patientsWithoutInfluence.has(p.uniquePatientKey))
            .map(p => ({
                months: p.months,
                status: p.status,
                entryMonths: p.entryMonths,
                covariates: getters.map(get => get(p.uniquePatientKey)),
            })),
        unusedFactors,
        missingPatientCount: atRisk.length - complete.length,
    };
}
