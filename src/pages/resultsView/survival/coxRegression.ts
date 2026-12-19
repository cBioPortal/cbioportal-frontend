import _ from 'lodash';
import jStat from 'jStat';
import { PatientSurvival } from 'shared/model/PatientSurvival';

export type CoxObservation = Pick<PatientSurvival, 'months' | 'status'> &
    Partial<Pick<PatientSurvival, 'entryMonths'>> & {
        // One finite number per covariate, in the order of `covariateNames`
        covariates: number[];
    };

export type CoxCovariateResult = {
    name: string;
    coefficient: number;
    standardError: number;
    hazardRatio: number;
    lowerCI: number;
    upperCI: number;
    zScore: number;
    pValue: number;
};

export type CoxModel = {
    type: 'model';
    covariates: CoxCovariateResult[];
    observationCount: number;
    eventCount: number;
    nullLogLikelihood: number;
    logLikelihood: number;
    likelihoodRatioStatistic: number;
    likelihoodRatioPValue: number;
};

export enum CoxFailureReason {
    NO_EVENTS = 'NO_EVENTS',
    // A covariate is constant, or is a combination of the other covariates
    COLLINEAR = 'COLLINEAR',
    // The best fit has an infinite hazard ratio, e.g. a group without events
    INFINITE_COEFFICIENT = 'INFINITE_COEFFICIENT',
    NOT_CONVERGED = 'NOT_CONVERGED',
}

export type CoxFailure = {
    type: 'failure';
    reason: CoxFailureReason;
    // The covariates that cause the failure, if they are known
    covariateNames: string[];
};

const MAX_ITERATIONS = 50;
const MAX_STEP_HALVINGS = 20;
const STEP_TOLERANCE = 1e-8;
const LOG_LIKELIHOOD_TOLERANCE = 1e-9;
const PIVOT_TOLERANCE = 1e-9;
const Z_95 = 1.959963984540054;

type PreparedData = {
    // Ordered by descending exit time
    exit: number[];
    status: boolean[];
    // Standardized covariates
    x: number[][];
    // Indexes of observations ordered by descending entry time
    entryOrder: number[];
    entry: number[];
    scales: number[];
};

type Derivatives = {
    logLikelihood: number;
    gradient: number[];
    information: number[][];
};

class RiskSums {
    public s0 = 0;
    public s1: number[];
    public s2: number[][];

    constructor(private size: number) {
        this.s1 = _.times(size, () => 0);
        this.s2 = zeroMatrix(size);
    }

    public add(x: number[], weight: number) {
        this.s0 += weight;
        for (let j = 0; j < this.size; j++) {
            const weighted = weight * x[j];
            this.s1[j] += weighted;
            for (let k = 0; k <= j; k++) {
                this.s2[j][k] += weighted * x[k];
            }
        }
    }
}

function zeroMatrix(size: number): number[][] {
    return _.times(size, () => _.times(size, () => 0));
}

// The portal uses an entry time of 0 for patients without late entry
function getEntry(observation: CoxObservation): number {
    return observation.entryMonths ? observation.entryMonths : -Infinity;
}

function prepareData(
    observations: CoxObservation[],
    covariateCount: number
): PreparedData {
    const sorted = _.orderBy(observations, o => o.months, 'desc');
    const means = _.times(covariateCount, j =>
        _.meanBy(sorted, o => o.covariates[j])
    );
    const scales = means.map((mean, j) => {
        const variance = _.meanBy(sorted, o => (o.covariates[j] - mean) ** 2);
        // A constant covariate is left as it is and reported as collinear
        return Math.sqrt(variance) || 1;
    });
    const entry = sorted.map(getEntry);

    return {
        exit: sorted.map(o => o.months),
        status: sorted.map(o => o.status),
        x: sorted.map(o =>
            means.map((mean, j) => (o.covariates[j] - mean) / scales[j])
        ),
        entryOrder: _.orderBy(
            _.range(sorted.length).filter(i => entry[i] !== -Infinity),
            i => entry[i],
            'desc'
        ),
        entry,
        scales,
    };
}

// Partial log likelihood with Efron's correction for tied event times. A patient
// is at risk at time t if entry < t <= exit. Going back in time, patients are
// added at their exit, and taken out again at their entry.
function getDerivatives(data: PreparedData, beta: number[]): Derivatives {
    const size = beta.length;
    const { exit, entry, status, x, entryOrder } = data;
    const weights = x.map(row =>
        Math.exp(_.sum(row.map((v, j) => v * beta[j])))
    );

    let logLikelihood = 0;
    const gradient = _.times(size, () => 0);
    const information = zeroMatrix(size);

    const exited = new RiskSums(size);
    const notEntered = new RiskSums(size);
    let entryIndex = 0;

    for (let start = 0; start < exit.length; ) {
        const time = exit[start];
        const deaths = new RiskSums(size);
        let deathCount = 0;
        let next = start;

        for (; next < exit.length && exit[next] === time; next++) {
            exited.add(x[next], weights[next]);
            if (status[next]) {
                deaths.add(x[next], weights[next]);
                deathCount++;
                logLikelihood += Math.log(weights[next]);
                for (let j = 0; j < size; j++) {
                    gradient[j] += x[next][j];
                }
            }
        }
        start = next;

        while (
            entryIndex < entryOrder.length &&
            entry[entryOrder[entryIndex]] >= time
        ) {
            const i = entryOrder[entryIndex++];
            notEntered.add(x[i], weights[i]);
        }

        for (let death = 0; death < deathCount; death++) {
            const fraction = death / deathCount;
            const s0 = exited.s0 - notEntered.s0 - fraction * deaths.s0;
            const means = _.times(
                size,
                j =>
                    (exited.s1[j] -
                        notEntered.s1[j] -
                        fraction * deaths.s1[j]) /
                    s0
            );
            logLikelihood -= Math.log(s0);
            for (let j = 0; j < size; j++) {
                gradient[j] -= means[j];
                for (let k = 0; k <= j; k++) {
                    const s2 =
                        exited.s2[j][k] -
                        notEntered.s2[j][k] -
                        fraction * deaths.s2[j][k];
                    information[j][k] += s2 / s0 - means[j] * means[k];
                }
            }
        }
    }

    return { logLikelihood, gradient, information };
}

// Lower triangular L with L * L^T = matrix, or the index of the first column that
// depends on the columns before it
function cholesky(
    matrix: number[][],
    minimumPivots: number[]
): { factor: number[][] } | { dependentColumn: number } {
    const factor = zeroMatrix(matrix.length);
    for (let j = 0; j < matrix.length; j++) {
        for (let i = j; i < matrix.length; i++) {
            let value = matrix[i][j];
            for (let k = 0; k < j; k++) {
                value -= factor[i][k] * factor[j][k];
            }
            if (i === j) {
                if (!(value > minimumPivots[j])) {
                    return { dependentColumn: j };
                }
                factor[j][j] = Math.sqrt(value);
            } else {
                factor[i][j] = value / factor[j][j];
            }
        }
    }
    return { factor };
}

function solve(factor: number[][], vector: number[]): number[] {
    const size = vector.length;
    const result = vector.slice();
    for (let i = 0; i < size; i++) {
        for (let k = 0; k < i; k++) {
            result[i] -= factor[i][k] * result[k];
        }
        result[i] /= factor[i][i];
    }
    for (let i = size - 1; i >= 0; i--) {
        for (let k = i + 1; k < size; k++) {
            result[i] -= factor[k][i] * result[k];
        }
        result[i] /= factor[i][i];
    }
    return result;
}

function failure(
    reason: CoxFailureReason,
    covariateNames: string[] = []
): CoxFailure {
    return { type: 'failure', reason, covariateNames };
}

/**
 * Fits a Cox proportional hazards model, which estimates the hazard ratio of each
 * covariate adjusted for all the others. Tied event times use Efron's method, the
 * default of `coxph` in R.
 *
 * Observations that enter at or after their exit time are never at risk and are
 * left out. Observations with missing values have to be removed by the caller.
 */
export function coxRegression(
    covariateNames: string[],
    observations: CoxObservation[]
): CoxModel | CoxFailure {
    const size = covariateNames.length;
    const invalid = observations.some(
        o =>
            !Number.isFinite(o.months) ||
            o.covariates.length !== size ||
            !o.covariates.every(Number.isFinite)
    );
    if (size === 0 || invalid) {
        throw new Error(
            'Cox regression needs a finite time and one finite value per covariate for each observation'
        );
    }

    const included = observations.filter(o => getEntry(o) < o.months);
    const eventCount = included.filter(o => o.status).length;
    if (eventCount === 0) {
        return failure(CoxFailureReason.NO_EVENTS);
    }

    const data = prepareData(included, size);
    let beta = _.times(size, () => 0);
    let current = getDerivatives(data, beta);
    const nullLogLikelihood = current.logLikelihood;
    const minimumPivots = current.information.map(
        (row, j) => PIVOT_TOLERANCE * Math.max(row[j], 1e-6)
    );

    const initial = cholesky(current.information, minimumPivots);
    if ('dependentColumn' in initial) {
        return failure(CoxFailureReason.COLLINEAR, [
            covariateNames[initial.dependentColumn],
        ]);
    }

    let factor = initial.factor;
    let step = solve(factor, current.gradient);
    let logLikelihoodIsFlat = false;
    const getDivergingCovariates = () =>
        covariateNames.filter((name, j) => Math.abs(step[j]) > 1e-3);

    for (
        let iteration = 0;
        _.max(step.map(Math.abs))! > STEP_TOLERANCE;
        iteration++
    ) {
        if (iteration === MAX_ITERATIONS) {
            return logLikelihoodIsFlat
                ? failure(
                      CoxFailureReason.INFINITE_COEFFICIENT,
                      getDivergingCovariates()
                  )
                : failure(CoxFailureReason.NOT_CONVERGED);
        }

        const tolerance =
            LOG_LIKELIHOOD_TOLERANCE * (Math.abs(current.logLikelihood) + 1);
        let candidate = beta.map((b, j) => b + step[j]);
        let derivatives = getDerivatives(data, candidate);
        for (
            let halving = 0;
            !(derivatives.logLikelihood >= current.logLikelihood - tolerance);
            halving++
        ) {
            if (halving === MAX_STEP_HALVINGS) {
                return failure(CoxFailureReason.NOT_CONVERGED);
            }
            candidate = candidate.map((b, j) => (b + beta[j]) / 2);
            derivatives = getDerivatives(data, candidate);
        }

        logLikelihoodIsFlat =
            Math.abs(derivatives.logLikelihood - current.logLikelihood) <=
            tolerance;
        beta = candidate;
        current = derivatives;

        const decomposition = cholesky(current.information, minimumPivots);
        if ('dependentColumn' in decomposition) {
            // The covariates were independent at the start, so the likelihood has
            // become flat because a coefficient keeps growing
            return failure(
                CoxFailureReason.INFINITE_COEFFICIENT,
                getDivergingCovariates()
            );
        }
        factor = decomposition.factor;
        step = solve(factor, current.gradient);
    }

    const likelihoodRatioStatistic = Math.max(
        0,
        2 * (current.logLikelihood - nullLogLikelihood)
    );

    return {
        type: 'model',
        covariates: covariateNames.map((name, j) => {
            const unit = _.times(size, k => (k === j ? 1 : 0));
            const variance = solve(factor, unit)[j];
            const coefficient = beta[j] / data.scales[j];
            const standardError = Math.sqrt(variance) / data.scales[j];
            const zScore = coefficient / standardError;
            return {
                name,
                coefficient,
                standardError,
                hazardRatio: Math.exp(coefficient),
                lowerCI: Math.exp(coefficient - Z_95 * standardError),
                upperCI: Math.exp(coefficient + Z_95 * standardError),
                zScore,
                pValue: 2 * jStat.normal.cdf(-Math.abs(zScore), 0, 1),
            };
        }),
        observationCount: included.length,
        eventCount,
        nullLogLikelihood,
        logLikelihood: current.logLikelihood,
        likelihoodRatioStatistic,
        likelihoodRatioPValue:
            1 - jStat.chisquare.cdf(likelihoodRatioStatistic, size),
    };
}
