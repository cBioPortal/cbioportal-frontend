import { assert } from 'chai';
import {
    CoxFailure,
    CoxFailureReason,
    CoxModel,
    CoxObservation,
    coxRegression,
} from 'pages/resultsView/survival/coxRegression';

// Synthetic patients: entry month, exit month, event, age, mutated, late stage
const COHORT = [
    [0, 14, 1, 79, 1, 0],
    [0, 36, 1, 64, 1, 0],
    [0, 18, 1, 67, 0, 0],
    [0, 10, 1, 77, 1, 1],
    [0, 12, 1, 62, 1, 1],
    [0, 8, 1, 71, 0, 1],
    [6, 12, 0, 74, 0, 1],
    [20, 32, 0, 45, 0, 1],
    [18, 22, 1, 37, 0, 0],
    [16, 22, 1, 49, 0, 1],
    [6, 22, 0, 48, 0, 0],
    [0, 8, 1, 76, 1, 1],
    [0, 2, 1, 77, 1, 0],
    [0, 46, 0, 35, 1, 0],
    [0, 2, 1, 58, 0, 1],
    [0, 16, 1, 73, 1, 0],
    [16, 26, 0, 41, 1, 0],
    [0, 4, 1, 72, 1, 0],
    [0, 20, 0, 40, 0, 0],
    [0, 6, 1, 56, 1, 1],
    [0, 2, 1, 73, 1, 1],
    [0, 34, 1, 49, 0, 0],
    [0, 48, 1, 51, 0, 0],
    [8, 14, 0, 48, 0, 1],
    [0, 40, 0, 68, 0, 0],
    [2, 8, 1, 46, 0, 0],
    [0, 2, 1, 81, 1, 0],
    [0, 14, 1, 55, 0, 1],
    [0, 6, 1, 57, 0, 1],
    [4, 12, 1, 58, 0, 1],
    [10, 28, 1, 62, 1, 1],
    [20, 40, 1, 61, 0, 0],
    [0, 8, 1, 58, 1, 1],
    [0, 6, 1, 81, 1, 0],
    [0, 12, 0, 72, 1, 1],
    [2, 6, 1, 72, 1, 0],
    [0, 20, 1, 67, 0, 1],
    [0, 18, 1, 64, 1, 1],
    [18, 34, 1, 51, 0, 1],
    [0, 14, 1, 81, 0, 1],
];

const COVARIATES = ['Age', 'Mutated', 'Late stage'];

function getCohort(lateEntry = false): CoxObservation[] {
    return COHORT.map(([entryMonths, months, event, ...covariates]) => ({
        entryMonths: lateEntry ? entryMonths : 0,
        months,
        status: event === 1,
        covariates,
    }));
}

function fitModel(names: string[], observations: CoxObservation[]): CoxModel {
    const result = coxRegression(names, observations);
    if (result.type === 'failure') {
        throw new Error(`No model: ${result.reason}`);
    }
    return result;
}

// Coefficient, standard error, hazard ratio, lower CI, upper CI, p-value
function assertCovariates(model: CoxModel, expected: number[][]) {
    assert.equal(model.covariates.length, expected.length);
    model.covariates.forEach((c, i) => {
        [
            c.coefficient,
            c.standardError,
            c.hazardRatio,
            c.lowerCI,
            c.upperCI,
            c.pValue,
        ].forEach((value, j) =>
            assert.closeTo(value, expected[i][j], 2e-6, `${c.name} ${j}`)
        );
    });
}

describe('coxRegression', () => {
    // Expected values come from CoxPHFitter in the Python package lifelines 0.30.0
    describe('compared to lifelines', () => {
        it('fits one covariate', () => {
            const model = fitModel(
                ['Mutated'],
                getCohort().map(o => ({ ...o, covariates: [o.covariates[1]] }))
            );
            assertCovariates(model, [
                [0.705559, 0.36924, 2.024978, 0.982026, 4.175588, 0.056025],
            ]);
            assert.closeTo(model.logLikelihood, -88.034263, 1e-6);
        });

        it('adjusts covariates for each other', () => {
            const model = fitModel(COVARIATES, getCohort());
            assertCovariates(model, [
                [0.054032, 0.018553, 1.055519, 1.017826, 1.094608, 0.003588],
                [0.52963, 0.383926, 1.698304, 0.800235, 3.60424, 0.167737],
                [0.687257, 0.411342, 1.988254, 0.887845, 4.452529, 0.094768],
            ]);
            assert.equal(model.observationCount, 40);
            assert.equal(model.eventCount, 31);
            assert.closeTo(model.logLikelihood, -81.193954, 1e-6);
            assert.closeTo(model.likelihoodRatioStatistic, 17.315921, 1e-6);
            assert.closeTo(model.likelihoodRatioPValue, 0.000608, 1e-6);
        });

        it('adjusts for late entry', () => {
            const model = fitModel(COVARIATES, getCohort(true));
            assertCovariates(model, [
                [0.03808, 0.01888, 1.038815, 1.001076, 1.077976, 0.043703],
                [0.366765, 0.381633, 1.443059, 0.683026, 3.048814, 0.336531],
                [0.727023, 0.409334, 2.068912, 0.927505, 4.614961, 0.075715],
            ]);
            assert.closeTo(model.logLikelihood, -76.921947, 1e-6);
        });
    });

    it('does not depend on the order of the observations', () => {
        const expected = fitModel(COVARIATES, getCohort(true));
        const actual = fitModel(COVARIATES, getCohort(true).reverse());
        expected.covariates.forEach((c, i) =>
            assert.closeTo(
                actual.covariates[i].coefficient,
                c.coefficient,
                1e-9
            )
        );
    });

    it('gives the same p-value for a covariate in another unit', () => {
        const years = fitModel(COVARIATES, getCohort()).covariates[0];
        const days = fitModel(
            COVARIATES,
            getCohort().map(({ covariates: [age, ...others], ...o }) => ({
                ...o,
                covariates: [age * 365, ...others],
            }))
        ).covariates[0];
        assert.closeTo(days.coefficient * 365, years.coefficient, 1e-9);
        assert.closeTo(days.pValue, years.pValue, 1e-9);
    });

    it('leaves out observations that enter at or after their exit', () => {
        const neverAtRisk = {
            entryMonths: 10,
            months: 10,
            status: true,
            covariates: [50, 1, 1],
        };
        assert.deepEqual(
            coxRegression(COVARIATES, [...getCohort(true), neverAtRisk]),
            coxRegression(COVARIATES, getCohort(true))
        );
    });

    it('keeps observations that exit at 0 months', () => {
        const atStart = {
            entryMonths: 0,
            months: 0,
            status: true,
            covariates: [50, 1, 1],
        };
        const model = fitModel(COVARIATES, [...getCohort(), atStart]);
        assert.equal(model.observationCount, 41);
        assert.equal(model.eventCount, 32);
    });

    describe('without a valid model', () => {
        function assertFailure(
            names: string[],
            observations: CoxObservation[],
            reason: CoxFailureReason,
            covariateNames: string[]
        ) {
            const expected: CoxFailure = {
                type: 'failure',
                reason,
                covariateNames,
            };
            assert.deepEqual(coxRegression(names, observations), expected);
        }

        it('reports that there are no events', () => {
            assertFailure(
                COVARIATES,
                getCohort().map(o => ({ ...o, status: false })),
                CoxFailureReason.NO_EVENTS,
                []
            );
            assertFailure(COVARIATES, [], CoxFailureReason.NO_EVENTS, []);
        });

        it('reports a constant covariate', () => {
            assertFailure(
                ['Mutated', 'Constant'],
                getCohort().map(o => ({
                    ...o,
                    covariates: [o.covariates[1], 0.1],
                })),
                CoxFailureReason.COLLINEAR,
                ['Constant']
            );
        });

        it('reports a covariate that is a combination of others', () => {
            assertFailure(
                [...COVARIATES, 'Combination'],
                getCohort().map(o => ({
                    ...o,
                    covariates: [
                        ...o.covariates,
                        o.covariates[0] - 3 * o.covariates[1],
                    ],
                })),
                CoxFailureReason.COLLINEAR,
                ['Combination']
            );
        });

        it('reports a group without events instead of a huge hazard ratio', () => {
            assertFailure(
                ['Age', 'Event free'],
                getCohort().map((o, i) => ({
                    ...o,
                    status: i % 4 !== 0 && o.status,
                    covariates: [o.covariates[0], i % 4 === 0 ? 1 : 0],
                })),
                CoxFailureReason.INFINITE_COEFFICIENT,
                ['Event free']
            );
        });

        it('rejects missing values', () => {
            assert.throws(() =>
                coxRegression(
                    ['Age'],
                    [{ months: 1, status: true, covariates: [NaN] }]
                )
            );
        });
    });
});
