import * as React from 'react';
import { observer } from 'mobx-react';
import { action, computed, observable, makeObservable } from 'mobx';

import {
    assignCnCall,
    AscnSortKey,
    sortSampleIds,
    computeFrequencyData,
    AscnFrequencyMode,
    getBadHomdelSamples,
    getWgdResolver,
    reclassifySegments,
    EMPTY_ASCN_DATASET,
} from './AscnDataUtils';
import AscnGenomeFrequencyChart from './AscnGenomeFrequencyChart';
import AscnCfSlider from './AscnCfSlider';
import AscnCallHeatmap from './AscnCallHeatmap';
import WindowStore from 'shared/components/window/WindowStore';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import { StudyViewPageStore } from '../../StudyViewPageStore';

const MIN_CHART_WIDTH = 900;
const MAX_CHART_WIDTH = 1500;

/**
 * Cohort-level allele-specific copy number view: a per-sample CN call track
 * and a cohort-wide gain/loss (or LOH) frequency track, both laid out on a
 * concatenated genome-wide x-axis, for the selected samples.
 */
@observer
export default class AscnCohortView extends React.Component<
    { store: StudyViewPageStore },
    {}
> {
    @observable private mode: AscnFrequencyMode = 'gain';
    @observable private cfThreshold: number = 0;
    @observable.ref private sortKey: AscnSortKey = { type: 'sampleId' };
    @observable private flipWgd: boolean = false;

    constructor(props: { store: StudyViewPageStore }) {
        super(props);
        makeObservable(this);
    }

    // Fits the charts (and their right-hand legends) in the visible page width.
    @computed get chartWidth() {
        return Math.max(
            MIN_CHART_WIDTH,
            Math.min(MAX_CHART_WIDTH, WindowStore.size.width - 80)
        );
    }

    @computed get ascnData() {
        return this.props.store.ascnDataset.result || EMPTY_ASCN_DATASET;
    }

    @computed get segmentsWithCall() {
        return assignCnCall(
            this.ascnData.segments,
            this.ascnData.samples,
            this.flipWgd
        );
    }

    @computed get badHomdelSamples() {
        return getBadHomdelSamples(this.ascnData.segments);
    }

    // Calls reclassified for the plotting mode and CF/purity threshold,
    // shared by the heatmap and the frequency plot.
    @computed get displayedSegments() {
        return reclassifySegments(
            this.segmentsWithCall,
            this.mode,
            this.cfThreshold
        );
    }

    @computed get sortedSampleKeys() {
        return sortSampleIds(
            this.ascnData.samples,
            this.segmentsWithCall,
            this.mode,
            this.cfThreshold,
            this.sortKey,
            getWgdResolver(
                this.ascnData.segments,
                this.ascnData.samples,
                this.flipWgd
            )
        );
    }

    @computed get sampleLabels() {
        const labels: { [sampleKey: string]: string } = {};
        for (const s of this.ascnData.samples) {
            labels[s.sampleKey] = s.sampleId;
        }
        return labels;
    }

    @computed get sortLabel() {
        return this.sortKey.type === 'position'
            ? `call at chr${this.sortKey.chromosome}:${Math.round(
                  this.sortKey.position
              ).toLocaleString()}`
            : '';
    }

    @computed get frequencyData() {
        return computeFrequencyData(
            this.displayedSegments,
            this.ascnData.layout,
            this.mode,
            this.badHomdelSamples
        );
    }

    @computed get cfFilterLabel() {
        return this.cfThreshold === 0
            ? 'none'
            : `≥ ${this.cfThreshold.toFixed(2)}`;
    }

    @computed get nFreqSamples() {
        return this.frequencyData.nSamples;
    }

    @computed get ascnWarnings() {
        const warnings: string[] = [];
        const methods = new Set(
            this.ascnData.samples.map(s => s.method).filter(m => !!m)
        );
        if (methods.size > 1) {
            warnings.push(
                `The selected samples use different ASCN methods (${Array.from(
                    methods
                ).join(', ')}); their calls may not be directly comparable.`
            );
        }
        const nSelected = this.props.store.selectedSamples.result?.length || 0;
        const nShown = this.ascnData.samples.length;
        if (nShown < nSelected) {
            warnings.push(
                `Only ${nShown} of ${nSelected} selected samples are shown; the rest have no allele-specific data or failed ASCN QC.`
            );
        }
        return warnings;
    }

    @computed get nExcludedSamples() {
        return this.badHomdelSamples.size;
    }

    @computed get selectedSamplesText() {
        const result = this.props.store.selectedSamples.result;
        const count = result ? result.length : 0;
        const unit = count === 1 ? 'sample' : 'samples';
        return `Segmented copy-number data for the selected ${count} ${unit}.`;
    }

    @action.bound
    private setMode(mode: AscnFrequencyMode) {
        this.mode = mode;
    }

    @action.bound
    private onSortSelect(e: React.ChangeEvent<HTMLSelectElement>) {
        this.sortKey = {
            type: e.target.value as 'sampleId' | 'wgd' | 'purity',
        };
    }

    @action.bound
    private sortAtPosition(chromosome: string, position: number) {
        this.sortKey = { type: 'position', chromosome, position };
    }

    @action.bound
    private toggleFlipWgd() {
        this.flipWgd = !this.flipWgd;
    }

    @computed get hasEstimatedPurity() {
        return this.ascnData.samples.some(s => s.purity !== null);
    }

    @action.bound
    private onCfThresholdChange(value: number) {
        this.cfThreshold = value;
    }

    private modeButtonClass(mode: AscnFrequencyMode) {
        return `btn btn-sm ${
            this.mode === mode ? 'btn-primary' : 'btn-default'
        }`;
    }

    public render() {
        const nSamples = this.ascnData.samples.length;

        if (this.props.store.ascnDataset.isPending) {
            return <LoadingIndicator isLoading={true} center={true} />;
        }

        if (nSamples === 0) {
            return (
                <div
                    style={{
                        marginLeft: 15,
                        marginBottom: 30,
                        maxWidth: 1550,
                    }}
                >
                    <strong>ASCN Cohort — CN Calls &amp; Frequency</strong>
                    <div
                        className="alert alert-info"
                        style={{ marginTop: 10, maxWidth: 700 }}
                    >
                        No allele-specific copy number data for the selected
                        samples.
                    </div>
                </div>
            );
        }

        const excludedSuffix =
            this.nExcludedSamples > 0
                ? `, ${this.nExcludedSamples} exclu.`
                : '';

        return (
            <div style={{ marginBottom: 30, maxWidth: 1550 }}>
                {this.ascnWarnings.map(w => (
                    <div
                        key={w}
                        className="alert alert-warning"
                        style={{ marginBottom: 8 }}
                    >
                        {w}
                    </div>
                ))}
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        marginBottom: 12,
                        flexWrap: 'wrap',
                    }}
                >
                    <span>{this.selectedSamplesText}</span>

                    <div className="btn-group" role="group">
                        <button
                            type="button"
                            className={this.modeButtonClass('gain')}
                            onClick={() => this.setMode('gain')}
                        >
                            Gain-focused
                        </button>
                        <button
                            type="button"
                            className={this.modeButtonClass('loh')}
                            onClick={() => this.setMode('loh')}
                        >
                            LOH-focused
                        </button>
                    </div>

                    <label
                        style={{
                            margin: 0,
                            fontWeight: 'normal',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                        }}
                    >
                        Sort rows by
                        <select
                            className="form-control input-sm"
                            style={{ width: 'auto' }}
                            value={this.sortKey.type}
                            onChange={this.onSortSelect}
                        >
                            <option value="sampleId">Sample ID</option>
                            <option value="wgd">ASCN_WGD</option>
                            <option value="purity">ASCN_PURITY</option>
                            {this.sortKey.type === 'position' && (
                                <option value="position" disabled>
                                    {this.sortLabel}
                                </option>
                            )}
                        </select>
                    </label>

                    <label
                        className="checkbox-inline"
                        style={{ margin: 0 }}
                        title="Recompute calls with every sample's WGD state flipped from its ASCN_WGD value"
                    >
                        <input
                            type="checkbox"
                            checked={this.flipWgd}
                            onChange={this.toggleFlipWgd}
                        />{' '}
                        Flip WGD
                    </label>

                    <AscnCfSlider
                        label="CF/purity:"
                        value={this.cfThreshold}
                        onChange={this.onCfThresholdChange}
                        disabled={!this.hasEstimatedPurity}
                    />
                </div>

                <div
                    style={{
                        border: '1px solid #ddd',
                        borderRadius: 4,
                        padding: 15,
                        background: '#fff',
                    }}
                >
                    <strong>ASCN Cohort — CN Calls &amp; Frequency</strong>
                    <div
                        style={{
                            color: '#666',
                            fontSize: 12,
                            marginTop: 4,
                            marginBottom: 10,
                        }}
                    >
                        {nSamples} samples (heatmap) | {this.nFreqSamples}{' '}
                        samples (frequency{excludedSuffix}) | CF/purity filter:{' '}
                        {this.cfFilterLabel} | chromosomes 1-22, X
                    </div>

                    <div
                        style={{
                            marginBottom: 15,
                            marginLeft: -15,
                            marginRight: -15,
                            paddingLeft: 15,
                            overflow: 'auto',
                            maxHeight: WindowStore.size.height * 0.7,
                        }}
                    >
                        <AscnCallHeatmap
                            segments={this.displayedSegments}
                            layout={this.ascnData.layout}
                            sampleKeys={this.sortedSampleKeys}
                            sampleLabels={this.sampleLabels}
                            mode={this.mode}
                            onSortAtPosition={this.sortAtPosition}
                            width={this.chartWidth}
                        />
                    </div>

                    <div style={{ overflowX: 'auto' }}>
                        <AscnGenomeFrequencyChart
                            data={this.frequencyData}
                            layout={this.ascnData.layout}
                            mode={this.mode}
                            width={this.chartWidth}
                        />
                    </div>
                </div>
            </div>
        );
    }
}
