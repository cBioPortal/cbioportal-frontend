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
    AscnDataset,
    AscnSegment,
} from './AscnDataUtils';
import AscnGenomeFrequencyChart from './AscnGenomeFrequencyChart';
import AscnCfSlider from './AscnCfSlider';
import AscnCallHeatmap from './AscnCallHeatmap';
import {
    DownloadControls,
    DownloadControlOption,
} from 'cbioportal-frontend-commons';
import { getServerConfig } from 'config/config';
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
    private get controls() {
        return this.props.store.ascnCohortControls;
    }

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

    // Kept across tab switches (the view unmounts, dropping computed caches).
    private static callCache?: {
        dataset: AscnDataset;
        flipWgd: boolean;
        segments: AscnSegment[];
        badHomdel: Set<string>;
    };

    @computed get callCacheEntry() {
        const cache = AscnCohortView.callCache;
        if (
            cache &&
            cache.dataset === this.ascnData &&
            cache.flipWgd === this.controls.flipWgd
        ) {
            return cache;
        }
        return (AscnCohortView.callCache = {
            dataset: this.ascnData,
            flipWgd: this.controls.flipWgd,
            segments: assignCnCall(
                this.ascnData.segments,
                this.ascnData.samples,
                this.controls.flipWgd
            ),
            badHomdel: getBadHomdelSamples(this.ascnData.segments),
        });
    }

    @computed get segmentsWithCall() {
        return this.callCacheEntry.segments;
    }

    @computed get badHomdelSamples() {
        return this.callCacheEntry.badHomdel;
    }

    // Calls reclassified for the plotting mode and CF/purity threshold,
    // shared by the heatmap and the frequency plot.
    @computed get displayedSegments() {
        return reclassifySegments(
            this.segmentsWithCall,
            this.controls.mode,
            this.controls.cfThreshold
        );
    }

    @computed get sortedSampleKeys() {
        const bySegment = this.controls.sortKey.type === 'position';
        return sortSampleIds(
            this.ascnData.samples,
            bySegment ? this.segmentsWithCall : [],
            this.controls.mode,
            bySegment ? this.controls.cfThreshold : 0,
            this.controls.sortKey,
            getWgdResolver(
                this.ascnData.segments,
                this.ascnData.samples,
                this.controls.flipWgd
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
        return this.controls.sortKey.type === 'position'
            ? `chr${this.controls.sortKey.chromosome}:${Math.round(
                  this.controls.sortKey.position
              ).toLocaleString()} (${
                  this.controls.sortKey.descending
                      ? 'high to low'
                      : 'low to high'
              })`
            : '';
    }

    @computed get frequencyData() {
        return computeFrequencyData(
            this.displayedSegments,
            this.ascnData.layout,
            this.controls.mode,
            this.badHomdelSamples
        );
    }

    @computed get cfFilterLabel() {
        return this.controls.cfThreshold === 0
            ? 'none'
            : `≥ ${this.controls.cfThreshold.toFixed(2)}`;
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
        this.controls.mode = mode;
    }

    private heatmap: AscnCallHeatmap | null = null;
    private heatmapRef = (heatmap: AscnCallHeatmap | null) => {
        this.heatmap = heatmap;
    };

    private frequencyContainer: HTMLDivElement | null = null;

    private getFrequencySvg = () =>
        this.frequencyContainer
            ? this.frequencyContainer.querySelector('svg')
            : null;

    private getHeatmapSvg = () =>
        this.heatmap ? this.heatmap.getSvgForDownload() : null;

    @action.bound
    private onSortSelect(e: React.ChangeEvent<HTMLSelectElement>) {
        this.controls.sortKey = {
            type: e.target.value as 'sampleId' | 'wgd' | 'purity',
        };
    }

    @action.bound
    private sortAtPosition(chromosome: string, position: number) {
        // Like IGV, repeating the sort reverses its direction.
        const previous = this.controls.sortKey;
        const descending =
            previous.type === 'position' ? !previous.descending : true;
        this.controls.sortKey = {
            type: 'position',
            chromosome,
            position,
            descending,
        };
    }

    @action.bound
    private toggleFlipWgd() {
        this.controls.flipWgd = !this.controls.flipWgd;
    }

    @computed get hasEstimatedPurity() {
        return this.ascnData.samples.some(s => s.purity !== null);
    }

    @action.bound
    private onCfThresholdChange(value: number) {
        this.controls.cfThreshold = value;
    }

    private modeButtonClass(mode: AscnFrequencyMode) {
        return `btn btn-sm ${
            this.controls.mode === mode ? 'btn-primary' : 'btn-default'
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
                            value={this.controls.sortKey.type}
                            onChange={this.onSortSelect}
                        >
                            <option value="sampleId">Sample ID</option>
                            <option value="wgd">ASCN_WGD</option>
                            <option value="purity">ASCN_PURITY</option>
                            {this.controls.sortKey.type === 'position' && (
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
                            checked={this.controls.flipWgd}
                            onChange={this.toggleFlipWgd}
                        />{' '}
                        Flip WGD
                    </label>

                    <AscnCfSlider
                        label="CF/purity:"
                        value={this.controls.cfThreshold}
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
                    <div
                        style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                        }}
                    >
                        <strong>ASCN Cohort — CN Calls &amp; Frequency</strong>
                        <DownloadControls
                            filename={`${this.props.store.downloadFilenamePrefix}ascn_cohort_heatmap`}
                            buttons={['SVG', 'PNG', 'PDF']}
                            getSvg={this.getHeatmapSvg}
                            showDownload={
                                getServerConfig()
                                    .skin_hide_download_controls ===
                                DownloadControlOption.SHOW_ALL
                            }
                            type="button"
                            dontFade={true}
                        />
                    </div>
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
                        {this.cfFilterLabel} | chromosomes 1-22, X | right-click
                        the heatmap to sort samples by value at a position
                    </div>

                    <AscnCallHeatmap
                        ref={this.heatmapRef}
                        segments={this.displayedSegments}
                        layout={this.ascnData.layout}
                        sampleKeys={this.sortedSampleKeys}
                        mode={this.controls.mode}
                        onSortAtPosition={this.sortAtPosition}
                        sampleLabels={this.sampleLabels}
                        width={this.chartWidth}
                        maxHeight={WindowStore.size.height * 0.7}
                    />

                    <div
                        style={{ overflowX: 'auto', position: 'relative' }}
                        ref={el => (this.frequencyContainer = el)}
                    >
                        <DownloadControls
                            filename={`${this.props.store.downloadFilenamePrefix}ascn_cohort_frequency`}
                            buttons={['SVG', 'PNG', 'PDF']}
                            getSvg={this.getFrequencySvg}
                            showDownload={
                                getServerConfig()
                                    .skin_hide_download_controls ===
                                DownloadControlOption.SHOW_ALL
                            }
                            type="button"
                            dontFade={true}
                            style={{ position: 'absolute', top: 4, right: 4 }}
                        />
                        <AscnGenomeFrequencyChart
                            data={this.frequencyData}
                            layout={this.ascnData.layout}
                            mode={this.controls.mode}
                            width={this.chartWidth}
                        />
                    </div>
                </div>
            </div>
        );
    }
}
