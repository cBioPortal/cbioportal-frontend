import { assert } from 'chai';
import { PatientSurvival } from 'shared/model/PatientSurvival';
import {
    CoxFactor,
    CoxRowType,
    getCoxInput,
    getUnit,
    UnusedFactorReason,
} from './coxFactors';
import { coxRegression } from './coxRegression';

function getPatients(statuses: boolean[]): PatientSurvival[] {
    return statuses.map((status, i) => ({
        patientId: `p${i}`,
        studyId: 'study',
        uniquePatientKey: `p${i}`,
        entryMonths: 0,
        months: ((i * 7) % 11) + 1,
        status,
    }));
}

function getValues<T>(values: (T | undefined)[]): { [key: string]: T } {
    const ret: { [key: string]: T } = {};
    values.forEach((value, i) => {
        if (value !== undefined) {
            ret[`p${i}`] = value;
        }
    });
    return ret;
}

function categorical(
    id: string,
    values: (string | undefined)[],
    categories?: string[]
): CoxFactor {
    return {
        id,
        label: id,
        type: 'categorical',
        categories,
        valueByPatient: getValues(values),
    };
}

describe('getUnit', () => {
    it('picks a unit that fits the spread of the values', () => {
        assert.equal(getUnit([45, 52, 60, 68, 75]), 10);
        assert.equal(getUnit([120, 800, 400, 250]), 100);
        assert.closeTo(getUnit([0.1, 0.4, 0.25, 0.6]), 0.1, 1e-12);
    });

    it('does not split whole numbers', () => {
        assert.equal(getUnit([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), 1);
    });
});

describe('getCoxInput', () => {
    const allEvents = getPatients([true, true, true, true, true, true]);

    it('compares categories to the one with the most patients', () => {
        const input = getCoxInput(allEvents, [
            categorical('stage', ['I', 'II', 'II', 'II', 'III', 'I']),
        ]);
        assert.deepEqual(
            input.rows.map(r => [r.type, r.category, r.patientCount]),
            [
                [CoxRowType.REFERENCE, 'II', 3],
                [CoxRowType.CATEGORY, 'I', 2],
                [CoxRowType.CATEGORY, 'III', 1],
            ]
        );
        assert.deepEqual(input.covariateNames, ['stage: I', 'stage: III']);
        assert.deepEqual(
            input.observations.map(o => o.covariates),
            [
                [1, 0],
                [0, 0],
                [0, 0],
                [0, 0],
                [0, 1],
                [1, 0],
            ]
        );
    });

    it('compares categories to the first one if they have an order', () => {
        const input = getCoxInput(allEvents, [
            categorical('group', ['B', 'B', 'B', 'A', 'A', 'B'], ['A', 'B']),
        ]);
        assert.deepEqual(
            input.rows.map(r => [r.type, r.category]),
            [
                [CoxRowType.REFERENCE, 'A'],
                [CoxRowType.CATEGORY, 'B'],
            ]
        );
    });

    it('leaves out patients with a missing value for any factor', () => {
        const input = getCoxInput(allEvents, [
            {
                id: 'age',
                label: 'Age',
                type: 'numerical',
                valueByPatient: getValues([0, undefined, 50, 60, 70, 80]),
            },
            categorical('sex', ['F', 'F', 'M', 'M', 'F', undefined]),
        ]);
        assert.equal(input.missingPatientCount, 2);
        assert.deepEqual(
            input.observations.map(o => o.covariates[0]),
            [0, 5, 6, 7]
        );
    });

    it('reports the factors that it does not use', () => {
        const many = getPatients(Array(16).fill(true));
        const input = getCoxInput(many, [
            categorical('empty', []),
            categorical('same', Array(16).fill('x')),
            categorical(
                'id',
                many.map(p => p.patientId)
            ),
        ]);
        assert.deepEqual(input.unusedFactors, [
            { label: 'empty', reason: UnusedFactorReason.NO_DATA },
            { label: 'same', reason: UnusedFactorReason.SINGLE_VALUE },
            { label: 'id', reason: UnusedFactorReason.TOO_MANY_CATEGORIES },
        ]);
        assert.deepEqual(input.covariateNames, []);
        assert.equal(input.missingPatientCount, 0);
    });

    it('does not use a factor with one value among the complete patients', () => {
        const input = getCoxInput(allEvents, [
            categorical('a', ['x', 'x', 'x', 'y', 'y', 'y']),
            categorical('b', ['s', 't', 's', undefined, undefined, undefined]),
        ]);
        assert.deepEqual(input.unusedFactors, [
            { label: 'a', reason: UnusedFactorReason.SINGLE_VALUE },
        ]);
        assert.deepEqual(input.covariateNames, ['b: t']);
    });

    it('leaves out a category without events and keeps its row', () => {
        const patients = getPatients(
            Array.from({ length: 24 }, (_, i) => i % 3 !== 0 && i % 4 !== 0)
        );
        const stage = categorical(
            'stage',
            patients.map((_, i) =>
                i % 3 === 0 ? 'I' : i % 3 === 1 ? 'II' : 'III'
            )
        );
        const input = getCoxInput(patients, [stage]);
        assert.deepEqual(
            input.rows.map(r => [r.type, r.category, r.eventCount]),
            [
                [CoxRowType.REFERENCE, 'II', 6],
                [CoxRowType.NO_EVENTS, 'I', 0],
                [CoxRowType.CATEGORY, 'III', 6],
            ]
        );
        assert.equal(input.observations.length, 16);
        assert.equal(
            coxRegression(input.covariateNames, input.observations).type,
            'model'
        );
    });
});
