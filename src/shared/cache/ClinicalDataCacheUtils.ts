import { makeUniqueColorGetter } from '../components/plots/PlotUtils';
import _ from 'lodash';
import { RESERVED_CLINICAL_VALUE_COLORS } from '../lib/Colors';
import { ClinicalData, MutationSpectrum } from 'cbioportal-ts-api-client';
import { interpolateReds } from 'd3-scale-chromatic';

export type OncoprintClinicalData = ClinicalData[] | MutationSpectrum[];

export function getClinicalAttributeColoring(
    data: OncoprintClinicalData,
    datatype: string
) {
    let categoryToColor;
    let numericalValueToColor;
    let logScaleNumericalValueToColor;
    let numericalValueRange;
    switch (datatype) {
        case 'STRING':
            const colorGetter = makeUniqueColorGetter(
                _.values(RESERVED_CLINICAL_VALUE_COLORS)
            );
            categoryToColor = _.cloneDeep(RESERVED_CLINICAL_VALUE_COLORS);
            for (const d of data) {
                if (!((d as ClinicalData).value in categoryToColor)) {
                    categoryToColor[(d as ClinicalData).value] = colorGetter();
                }
            }
            break;
        case 'NUMBER':
            // TODO: calculate gradient with data
            const numbers = (data as ClinicalData[]).reduce((nums, d) => {
                const raw = d.value as unknown;
                if (
                    (typeof raw === 'string' && raw.trim() !== '') ||
                    typeof raw === 'number'
                ) {
                    const parsed = Number(raw);
                    if (Number.isFinite(parsed)) {
                        nums.push(parsed);
                    }
                }
                return nums;
            }, [] as number[]);
            const min = _.min(numbers)!;
            const max = _.max(numbers)!;
            if (min !== undefined && max !== undefined) {
                const span = max - min;
                numericalValueToColor =
                    span === 0
                        ? () => interpolateReds(0.5)
                        : (x: number) => interpolateReds((x - min) / span);

                if (min >= 0) {
                    const safeLog = (x: number) => {
                        return Math.log(Math.max(0.01, x));
                    };
                    const logMin = safeLog(min);
                    const logMax = safeLog(max);
                    const logSpan = logMax - logMin;
                    logScaleNumericalValueToColor =
                        logSpan === 0
                            ? () => interpolateReds(0.5)
                            : (x: number) =>
                                  interpolateReds(
                                      (safeLog(x) - logMin) / logSpan
                                  );
                }
                numericalValueRange = [min, max] as [number, number];
            } else {
                numericalValueToColor = (x: number) => '#000000';
            }
            break;
    }
    return {
        categoryToColor,
        numericalValueToColor,
        numericalValueRange,
        logScaleNumericalValueToColor,
    };
}
