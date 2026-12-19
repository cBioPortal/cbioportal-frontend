import { PatientSurvival } from 'shared/model/PatientSurvival';
import _ from 'lodash';
import jStat from 'jStat';

import linearAlgebra from 'linear-algebra';
const { Vector, Matrix } = linearAlgebra();

type SurvivalCurveItem = Pick<PatientSurvival, 'months' | 'status'> &
    Partial<Pick<PatientSurvival, 'entryMonths'>>;

// The number of patients at risk at a given time: those who entered before it
// and have not left yet. Patients without entry time are at risk from the start.
function makeAtRiskCounter(survivals: SurvivalCurveItem[]) {
    const entries = _.sortBy(survivals.map(s => s.entryMonths || -Infinity));
    const exits = _.sortBy(survivals.map(s => s.months));
    return (months: number) =>
        _.sortedIndex(entries, months) - _.sortedIndex(exits, months);
}

// With left truncation, patients who entered when they left were never at risk.
function removeNeverAtRisk(
    survivalCurves: SurvivalCurveItem[][]
): SurvivalCurveItem[][] {
    return survivalCurves.map(survivals =>
        survivals.filter(s => !s.entryMonths || s.entryMonths < s.months)
    );
}

class SurvivalCurve {
    private deathsByMonth: { [month: number]: SurvivalCurveItem[] };
    public getTotalAtRiskAtStartOf: (months: number) => number;

    constructor(events: SurvivalCurveItem[]) {
        this.deathsByMonth = _.groupBy(
            events.filter(s => s.status),
            s => s.months
        );
        this.getTotalAtRiskAtStartOf = makeAtRiskCounter(events);
    }

    public getDeathsExactlyAt(months: number) {
        return (this.deathsByMonth[months] || []).length;
    }
}

const { reduce, filter } = _;

type UCSCSurvivalItem = {
    t: number;
    d: number;
    n: number;
    rate: number;
};

// source: https://github.com/ucscXena/ucsc-xena-client/blob/master/js/km.js
function expectedObservedEventNumber(
    si: UCSCSurvivalItem[],
    getNumberAtRisk: (months: number) => number,
    eventTypes: (0 | 1)[]
) {
    var expectedNumber,
        observedNumber,
        dataByTimeTable: { n: number }[] = [];

    si = si.filter(function(item) {
        //only keep the curve where there is an event
        if (item.d) {
            return true;
        } else {
            return false;
        }
    });

    expectedNumber = reduce(
        si,
        function(memo, item) {
            const n = getNumberAtRisk(item.t);
            dataByTimeTable.push({ n });
            return memo + n * item.rate;
        },
        0
    );

    observedNumber = filter(eventTypes, function(x) {
        return x === 1;
    }).length; //1 is the internal xena converted code for EVENT

    return {
        expected: expectedNumber,
        observed: observedNumber,
        dataByTimeTable: dataByTimeTable,
        timeNumber: dataByTimeTable.length,
    };
}

function _logRankTest(
    allGroupsRes: UCSCSurvivalItem[],
    groupsAtRisk: ((months: number) => number)[],
    groupsEv: (0 | 1)[][]
) {
    var KM_stats,
        pValue = null,
        dof, // degree of freedom
        i,
        j, //groups
        t, //timeIndex
        O_E_table: {
            groupIndex: number;
            expected: number;
            observed: number;
            dataByTimeTable: any;
            timeNumber: number;
        }[] = [],
        O_minus_E_vector: number[] = [],
        O_minus_E_vector_minus1: number[], // O-E and O-E drop the last element
        vv: number[][] = [],
        vv_minus1: number[][], //covariant matrix and covraiance matrix drops the last row and column
        N, //total number of samples
        Ki,
        Kj, // at risk number from each group
        n; //total observed

    _.each(groupsAtRisk, function(getNumberAtRisk, i) {
        var r = expectedObservedEventNumber(
            allGroupsRes,
            getNumberAtRisk,
            groupsEv[i]
        );
        //	(r.observed-r.expected)*(r.observed-r.expected)/r.expected, r.timeNumber);
        if (r.expected) {
            O_E_table.push({ ...r, groupIndex: i });
            O_minus_E_vector.push(r.observed - r.expected);
        }
    });

    dof = O_E_table.length - 1;

    // logrank stats covariance matrix vv
    for (i = 0; i < O_E_table.length; i++) {
        vv.push([]);
        for (j = 0; j < O_E_table.length; j++) {
            vv[i].push(0);
        }
    }

    for (i = 0; i < O_E_table.length; i++) {
        for (j = i; j < O_E_table.length; j++) {
            for (t = 0; t < allGroupsRes.length; t++) {
                N = allGroupsRes[t].n;
                n = allGroupsRes[t].d;
                if (
                    t < O_E_table[i].timeNumber &&
                    t < O_E_table[j].timeNumber
                ) {
                    Ki = O_E_table[i].dataByTimeTable[t].n;
                    Kj = O_E_table[j].dataByTimeTable[t].n;
                    // https://books.google.com/books?id=nPkjIEVY-CsC&pg=PA451&lpg=PA451&dq=multivariate+hypergeometric+distribution+covariance&source=bl&ots=yoieGfA4bu&sig=dhRcSYKcYiqLXBPZWOaqzciViMs&hl=en&sa=X&ved=0CEQQ6AEwBmoVChMIkqbU09SuyAIVgimICh0J3w1x#v=onepage&q=multivariate%20hypergeometric%20distribution%20covariance&f=false
                    // when N==1: only 1 subject, no variance
                    if (i !== j && N !== 1) {
                        vv[i][j] -= (n * Ki * Kj * (N - n)) / (N * N * (N - 1));
                        vv[j][i] = vv[i][j];
                    } else {
                        //i==j
                        if (N !== 1) {
                            vv[i][i] +=
                                (n * Ki * (N - Ki) * (N - n)) /
                                (N * N * (N - 1));
                        }
                    }
                }
            }
        }
    }

    O_minus_E_vector_minus1 = O_minus_E_vector.slice(
        0,
        O_minus_E_vector.length - 1
    );
    vv_minus1 = vv.slice(0, vv.length - 1);
    for (i = 0; i < vv_minus1.length; i++) {
        vv_minus1[i] = vv_minus1[i].slice(0, vv_minus1[i].length - 1);
    }
    var vv_minus1_copy = vv_minus1.slice(0, vv_minus1.length);
    for (i = 0; i < vv_minus1.length; i++) {
        vv_minus1_copy[i] = vv_minus1[i].slice(0, vv_minus1[i].length);
    }

    if (dof > 0) {
        var m = new Matrix([O_minus_E_vector_minus1]),
            m_T = new Matrix([O_minus_E_vector_minus1]).trans(),
            vv_minus1_inv = new Matrix(jStat.inv(vv_minus1_copy)),
            mfinal = m.dot(vv_minus1_inv).dot(m_T);

        KM_stats = mfinal.data[0][0];

        pValue = 1 - jStat.chisquare.cdf(KM_stats, dof);
    }

    return {
        dof,
        KM_stats,
        pValue,
        O_E_table,
    };
}

export function logRankTest(...survivalCurves: SurvivalCurveItem[][]) {
    const curves = removeNeverAtRisk(survivalCurves);
    const allEvents = _.sortBy(_.flatten(curves), s => s.months);
    const curve = new SurvivalCurve(allEvents);

    const groupsAtRisk = curves.map(makeAtRiskCounter);
    const groupsEv = curves.map(curveData => {
        return curveData.map(d => +d.status as 0 | 1);
    });

    const survivalItems = _.uniqBy(allEvents, e => e.months)
        .map(e => {
            return {
                t: e.months,
                d: curve.getDeathsExactlyAt(e.months),
                n: curve.getTotalAtRiskAtStartOf(e.months),
                rate:
                    curve.getDeathsExactlyAt(e.months) /
                    curve.getTotalAtRiskAtStartOf(e.months),
            };
        })
        .filter(x => x.d > 0);
    return _logRankTest(survivalItems, groupsAtRisk, groupsEv).pValue;
}

// Groups without expected events have no hazard ratio and are left out of the
// result. `groupIndex` is the position of a group in `survivalCurves`.
export function calculatePairWiseHazardRatio(
    controlGroup: string,
    ...survivalCurves: SurvivalCurveItem[][]
) {
    const curves = removeNeverAtRisk(survivalCurves);
    const allEvents = _.sortBy(_.flatten(curves), s => s.months);
    const curve = new SurvivalCurve(allEvents);

    const groupsAtRisk = curves.map(makeAtRiskCounter);
    const groupsEv = curves.map(curveData => {
        return curveData.map(d => +d.status as 0 | 1);
    });

    const survivalItems = _.uniqBy(allEvents, e => e.months)
        .map(e => {
            return {
                t: e.months,
                d: curve.getDeathsExactlyAt(e.months),
                n: curve.getTotalAtRiskAtStartOf(e.months),
                rate:
                    curve.getDeathsExactlyAt(e.months) /
                    curve.getTotalAtRiskAtStartOf(e.months),
            };
        })
        .filter(x => x.d > 0);
    const expectedObservedEvents = _logRankTest(
        survivalItems,
        groupsAtRisk,
        groupsEv
    ).O_E_table;
    const expectedObservedRatioGroups = expectedObservedEvents.map(entry => ({
        name: 'Group ' + entry.groupIndex,
        groupIndex: entry.groupIndex,
        ratio: entry.observed / (entry.expected + 0.0001),
        observed: entry.observed,
        expected: entry.expected,
    }));
    const qnorm: number = 1.959963984540054;
    const controleGroup = expectedObservedRatioGroups.map(group => group.ratio);
    const expectedEventsControl = expectedObservedRatioGroups.map(
        group => group.expected
    );
    const hazardratio = expectedObservedRatioGroups.map(group => ({
        name: group.name,
        groupIndex: group.groupIndex,
        ratio: controleGroup.map(
            (ratioControl: number, i: number) => group.ratio / ratioControl
        ),
        expected: group.expected,
        observed: group.observed,
    }));
    const confidenceInterval = hazardratio.map((subgrp, i) => {
        return {
            name: subgrp.name,
            groupIndex: subgrp.groupIndex,
            hazardInformation: subgrp.ratio.map((hr, j) => {
                return {
                    hazardRatio: hr,
                    upperCI: Math.exp(
                        Math.log(hr) +
                            qnorm *
                                Math.sqrt(
                                    1 / expectedEventsControl[j] +
                                        1 / expectedEventsControl[i]
                                )
                    ),
                    lowerCI: Math.exp(
                        Math.log(hr) -
                            qnorm *
                                Math.sqrt(
                                    1 / expectedEventsControl[j] +
                                        1 / expectedEventsControl[i]
                                )
                    ),
                };
            }),
        };
    });
    return confidenceInterval;
}
