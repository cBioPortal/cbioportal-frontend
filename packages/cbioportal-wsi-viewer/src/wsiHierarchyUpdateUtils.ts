import {
    extendObservable,
    has,
    isObservableObject,
    observable,
    remove,
    runInAction,
} from 'mobx';
import { mergeClinicalDataIntoSamples } from './wsiDataMergeUtils';
import {
    CNADetail,
    MutationDetail,
    Sample,
    StructuralVariantDetail,
    WsiSampleClinicalDatum,
} from './wsiViewerTypes';

type MolecularListKey = 'mutations' | 'cna_alterations' | 'structural_variants';

/**
 * Sets one of a sample's molecular lists. On the viewer's observable
 * hierarchy the list is stored by reference, not converted to observables
 * row by row: a hypermutated sample has thousands of rows, and the viewer
 * re-renders on hierarchyDataVersion after each enrichment step anyway.
 */
function setMolecularList<K extends MolecularListKey>(
    sample: Sample,
    key: K,
    list: NonNullable<Sample[K]>
): void {
    if (!isObservableObject(sample)) {
        sample[key] = list;
        return;
    }
    runInAction(() => {
        if (has(sample, key)) remove(sample, key);
        extendObservable(sample, { [key]: list }, { [key]: observable.ref });
    });
}

export function applyClinicalDataRecords(
    samples: Sample[],
    data: ReadonlyArray<WsiSampleClinicalDatum>
): void {
    mergeClinicalDataIntoSamples(samples, data);
}

/**
 * Sets the mutations of the requested samples; a requested sample without
 * mutations gets an empty list.
 */
export function applyMutationData(
    samples: Sample[],
    requestedSampleIds: ReadonlySet<string>,
    bySample: Map<string, MutationDetail[]>
): void {
    for (const sample of samples) {
        if (requestedSampleIds.has(sample.sample_id)) {
            setMolecularList(
                sample,
                'mutations',
                bySample.get(sample.sample_id) ?? []
            );
        }
    }
}

export function applyCnaData(
    samples: Sample[],
    bySample: Map<string, CNADetail[]>
): void {
    for (const sample of samples) {
        const cnList = bySample.get(sample.sample_id);
        if (cnList?.length) setMolecularList(sample, 'cna_alterations', cnList);
    }
}

export function applyStructuralVariantData(
    samples: Sample[],
    bySample: Map<string, StructuralVariantDetail[]>
): void {
    for (const sample of samples) {
        const svList = bySample.get(sample.sample_id);
        if (svList?.length) {
            setMolecularList(sample, 'structural_variants', svList);
        }
    }
}
