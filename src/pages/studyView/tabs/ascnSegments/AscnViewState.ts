import { observable, makeObservable } from 'mobx';
import { AscnFrequencyMode, AscnSortKey } from './AscnDataUtils';

/** Cohort view controls; owned by the store so they survive tab switches. */
export class AscnCohortControls {
    @observable mode: AscnFrequencyMode = 'gain';
    @observable cfThreshold: number = 0;
    @observable.ref sortKey: AscnSortKey = { type: 'sampleId' };
    @observable flipWgd: boolean = false;

    constructor() {
        makeObservable(this);
    }
}

/** Samples view controls; owned by the store so they survive tab switches. */
export class AscnSamplesControls {
    @observable cfThreshold: number = 0;

    constructor() {
        makeObservable(this);
    }
}
