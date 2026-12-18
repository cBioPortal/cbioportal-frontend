import * as React from 'react';
import Select from 'react-select';
import { observer } from 'mobx-react';
import { observable, action, computed, makeObservable } from 'mobx';
import { DefaultTooltip } from 'cbioportal-frontend-commons';
import { StudyViewPageStore } from 'pages/studyView/StudyViewPageStore';
import { EmbeddingsPanelStore } from 'shared/components/embeddings/EmbeddingsPanelStore';
import {
    EmbeddingData,
    EmbeddingDataOption,
} from 'shared/components/embeddings/EmbeddingTypes';
import { ViewState } from 'shared/components/embeddings/EmbeddingTypes';
import { EmbeddingsPanel } from './EmbeddingsPanel';
import { Sample } from 'cbioportal-ts-api-client';

// Compact variant of EmbeddingControlStack's SELECT_STYLES, for the
// status bar's inline Map dropdown.
const MAP_SELECT_STYLES = {
    control: (base: any) => ({
        ...base,
        fontSize: '11px',
        minHeight: '28px',
        height: '28px',
        boxShadow: 'none',
        border: '1px solid #ccc',
    }),
    valueContainer: (base: any) => ({
        ...base,
        height: '28px',
        padding: '0 6px',
    }),
    indicatorsContainer: (base: any) => ({ ...base, height: '28px' }),
    menu: (base: any) => ({ ...base, fontSize: '11px', zIndex: 9999 }),
    container: (base: any) => ({ ...base, width: '160px' }),
};

export interface IEmbeddingsTabProps {
    /**
     * The page the maps are drawn on. The study view's store satisfies this;
     * the patient view supplies the same members over the studies its map
     * covers, so both pages run this one tab.
     *
     * Panel and map choices are kept in the URL through the store's
     * urlWrapper where there is one, and simply not persisted where there
     * is not.
     */
    store: EmbeddingsPanelStore;
    /**
     * Drawn over every panel's plot. The patient view marks this patient's
     * samples with it, in whichever map each panel happens to show.
     */
    renderOverlay?: (
        project: (x: number, y: number) => { x: number; y: number },
        embedding?: EmbeddingData
    ) => React.ReactNode;
    /**
     * Rendered in the status bar beside Clear and Make Global, with whatever
     * the first panel's selection currently covers. A page that can't apply a
     * selection to a cohort offers its own action here - the patient view
     * opens the selection in the study view.
     */
    renderSelectionActions?: (
        selectedSamples: Sample[],
        embedding: EmbeddingDataOption | null
    ) => React.ReactNode;
    /**
     * How much room the page keeps below the panel grid for content of its
     * own. The plots fill the viewport, so without it anything the page
     * renders under the tab falls below the fold.
     */
    bottomReserve?: number;
}

type PanelIndex = 1 | 2 | 3 | 4;

const MAX_PANELS = 4;

function coloringParamName(panelIndex: number): string {
    return panelIndex === 1
        ? 'embeddings_coloring_selection'
        : `embeddings_panel${panelIndex}_coloring_selection`;
}

function mapParamName(panelIndex: number): string {
    return panelIndex === 1
        ? 'embeddings_map'
        : `embeddings_panel${panelIndex}_map`;
}

function legendCollapsedParamName(panelIndex: number): string {
    return panelIndex === 1
        ? 'embeddings_legend_collapsed'
        : `embeddings_panel${panelIndex}_legend_collapsed`;
}

// Shared across all panels - a single URL param, not a per-panel slot.
const TOOLTIP_FIELDS_PARAM = 'embeddings_tooltip_fields';

const TOOLBAR_ICON_STYLE: React.CSSProperties = {
    marginRight: '4px',
    fontSize: '11px',
    display: 'block',
};

// Trims the label's box to its capital letters, so centring it against the
// icon lines the icon up with the letters in any font, not with a line box
// whose extra space above and below differs between fonts.
const TOOLBAR_LABEL_STYLE = {
    textBox: 'trim-both cap alphabetic',
} as React.CSSProperties;

// Splits the tab into 1-4 independent panels, each with its own map/color-by/tooltip state synced to its own URL params.
@observer
export class EmbeddingsTab extends React.Component<IEmbeddingsTabProps, {}> {
    @observable private panelCount: number = 1;
    @observable private sharedSelectionMode: 'none' | 'lasso' = 'none';
    // Shared across panels, like sharedSelectionMode.
    @observable private sharedSelectionEffect: 'filter' | 'highlight' =
        'highlight';
    @observable.ref private sharedTooltipFields = new Set<string>();
    @observable private sharedHiddenQcCategories = new Set<string>();
    // Union of every panel's own hidden keys; .shallow since a contribution can hold tens of thousands of them.
    @observable.shallow private hiddenSampleKeysByPanel = new Map<
        number,
        Set<string>
    >();

    @computed private get sharedHiddenSampleKeys(): Set<string> {
        const result = new Set<string>();
        this.hiddenSampleKeysByPanel.forEach(keys => {
            keys.forEach(key => result.add(key));
        });
        return result;
    }
    // Union of every panel's own selection exclusions (shared in both highlight and filter modes).
    @observable.shallow private excludedSampleKeysByPanel = new Map<
        number,
        Set<string>
    >();

    @computed private get sharedExcludedSampleKeys(): Set<string> {
        const result = new Set<string>();
        this.excludedSampleKeysByPanel.forEach(keys => {
            keys.forEach(key => result.add(key));
        });
        return result;
    }
    // Plain mutable holder, not observable: locked panels poll it via rAF instead of pushed updates, so panning never re-renders.
    private readonly primaryViewStateHolder: { current: ViewState | null } = {
        current: null,
    };
    @observable private sharedLockToPrimary = false;
    // When on (default), every panel shows the same map, driven from the
    // status bar's dropdown instead of each panel's own.
    @observable private sharedLockMap = true;
    @observable private sharedMapValue: string | undefined;

    // Reported by whichever panel last fired its reaction; drives the status bar and its explainer tooltip.
    @observable private reportedTotalSampleCount = 0;
    @observable private reportedVisibleSampleCount = 0;
    @observable private reportedHighlightedSampleCount = 0;
    // Per panel: one panel reporting no selection must not clear the
    // status bar while another still has one.
    @observable.shallow private selectionFlagsByPanel = new Map<
        number,
        { local: boolean; global: boolean }
    >();

    @computed private get reportedHasLocalSelection(): boolean {
        return Array.from(this.selectionFlagsByPanel.values()).some(
            flags => flags.local
        );
    }

    @computed private get reportedHasGlobalSelection(): boolean {
        return Array.from(this.selectionFlagsByPanel.values()).some(
            flags => flags.global
        );
    }
    @observable private reportedEmbeddingSampleSize = 0;
    @observable private reportedEmbeddingDescription = '';
    @observable private reportedEmbeddingType: 'patients' | 'samples' =
        'samples';
    @observable private reportedCohortCount = 0;

    // So the status bar's "Make Global" button can call panel 1's
    // applyFilterGlobally() directly.
    private readonly panel1Ref = React.createRef<EmbeddingsPanel>();

    // Page offset of the panel grid's top edge; panels size their maps to the
    // viewport below it. It moves when e.g. the filter bar appears.
    private readonly panelGridRef = React.createRef<HTMLDivElement>();
    @observable private panelGridTop: number | undefined;
    private pageResizeObserver: ResizeObserver | undefined;
    private urlCleanupTimeoutId?: ReturnType<typeof setTimeout>;

    // Increments on "Clear" - every panel resets its own filters in
    // response (see EmbeddingsPanel.componentDidUpdate).
    @observable private sharedClearFilterRequestId = 0;
    // Increments on "Fit"; every panel reframes its map in response.
    @observable private sharedFitRequestId = 0;

    constructor(props: IEmbeddingsTabProps) {
        super(props);
        makeObservable(this);

        const urlWrapper = (this.props.store as any).urlWrapper;
        let count = 1;
        for (let i = 2; i <= MAX_PANELS; i++) {
            const hasParams =
                !!urlWrapper?.query?.[coloringParamName(i)]?.selectedOption ||
                !!urlWrapper?.query?.[mapParamName(i)];
            if (hasParams) {
                count = i;
            } else {
                break;
            }
        }
        this.panelCount = count;
        // Locking defaults to on whenever multiple panels are in play,
        // including a URL loaded directly into split view.
        this.sharedLockToPrimary = count > 1;

        const tooltipFieldsFromUrl = urlWrapper?.query?.[TOOLTIP_FIELDS_PARAM];
        if (tooltipFieldsFromUrl) {
            try {
                const parsed = JSON.parse(tooltipFieldsFromUrl);
                if (Array.isArray(parsed)) {
                    this.sharedTooltipFields = new Set(parsed);
                }
            } catch (e) {
                // Malformed URL param - ignore and keep the empty default.
            }
        }
    }

    @action.bound
    private onSharedSelectionModeChange(mode: 'none' | 'lasso') {
        this.sharedSelectionMode = mode;
    }

    @action.bound
    private onFitAll() {
        this.sharedFitRequestId += 1;
    }

    @action.bound
    private onToggleFilterToSelection() {
        this.sharedSelectionEffect =
            this.sharedSelectionEffect === 'filter' ? 'highlight' : 'filter';
    }

    @action.bound
    private onSharedTooltipFieldsChange(fields: Set<string>) {
        this.sharedTooltipFields = fields;

        const urlWrapper = (this.props.store as any).urlWrapper;
        if (urlWrapper) {
            urlWrapper.updateURL({
                [TOOLTIP_FIELDS_PARAM]: JSON.stringify(Array.from(fields)),
            });
        }
    }

    @action.bound
    private onToggleLockToPrimary() {
        this.sharedLockToPrimary = !this.sharedLockToPrimary;
    }

    @action.bound
    private onToggleLockMap() {
        this.sharedLockMap = !this.sharedLockMap;
        if (this.sharedLockMap) {
            const current = this.panel1Ref.current?.selectedReactSelectOption;
            if (current) {
                this.sharedMapValue = current.value;
            }
        }
    }

    @action.bound
    private onSharedMapChange(value: string) {
        this.sharedMapValue = value;
    }

    @action.bound
    private onToggleQcCategoryVisibility(category: string) {
        if (this.sharedHiddenQcCategories.has(category)) {
            this.sharedHiddenQcCategories.delete(category);
        } else {
            this.sharedHiddenQcCategories.add(category);
        }
    }

    @computed private get isLocalSelectionActive(): boolean {
        return (
            this.sharedHiddenSampleKeys.size > 0 ||
            this.sharedExcludedSampleKeys.size > 0 ||
            this.reportedHasLocalSelection
        );
    }

    @computed private get isSelectionActive(): boolean {
        return this.isLocalSelectionActive || this.reportedHasGlobalSelection;
    }

    // Reset filter mode whenever no selection remains so the next selection defaults to highlight.
    private resetSelectionEffectIfInactive() {
        if (
            !this.isSelectionActive &&
            this.sharedSelectionEffect !== 'highlight'
        ) {
            this.sharedSelectionEffect = 'highlight';
        }
    }

    private setPanelKeyMapEntry(
        map: Map<number, Set<string>>,
        panelIndex: number,
        keys: Set<string>
    ) {
        // Ignore stale deferred reports from panels that have already unmounted.
        if (panelIndex > this.panelCount) {
            return;
        }
        // Content-equality check: the panel's computed can rebuild an identical-but-new Set, risking a self-sustaining loop.
        const existing = map.get(panelIndex);
        if (existing && existing.size === keys.size) {
            let identical = true;
            for (const key of keys) {
                if (!existing.has(key)) {
                    identical = false;
                    break;
                }
            }
            if (identical) {
                return;
            }
        }
        map.set(panelIndex, keys);
        this.resetSelectionEffectIfInactive();
    }

    @action.bound
    private onSetPanelHiddenSampleKeys(panelIndex: number, keys: Set<string>) {
        this.setPanelKeyMapEntry(
            this.hiddenSampleKeysByPanel,
            panelIndex,
            keys
        );
    }

    @action.bound
    private onSetPanelExcludedSampleKeys(
        panelIndex: number,
        keys: Set<string>
    ) {
        this.setPanelKeyMapEntry(
            this.excludedSampleKeysByPanel,
            panelIndex,
            keys
        );
    }

    @action.bound
    private onReportSampleCounts(
        panelIndex: number,
        info: {
            total: number;
            visible: number;
            highlighted: number;
            hasLocalSelection: boolean;
            hasGlobalSelection: boolean;
            embeddingSampleSize: number;
            embeddingDescription: string;
            embeddingType: 'patients' | 'samples';
            cohortCount: number;
        }
    ) {
        if (panelIndex > this.panelCount) {
            return;
        }
        const existing = this.selectionFlagsByPanel.get(panelIndex);
        if (
            !existing ||
            existing.local !== info.hasLocalSelection ||
            existing.global !== info.hasGlobalSelection
        ) {
            this.selectionFlagsByPanel.set(panelIndex, {
                local: info.hasLocalSelection,
                global: info.hasGlobalSelection,
            });
        }

        // Status bar summary counts follow panel 1, whose selection Make Global and handoff links act on.
        if (panelIndex === 1) {
            this.reportedTotalSampleCount = info.total;
            this.reportedVisibleSampleCount = info.visible;
            this.reportedHighlightedSampleCount = info.highlighted;
            this.reportedEmbeddingSampleSize = info.embeddingSampleSize;
            this.reportedEmbeddingDescription = info.embeddingDescription;
            this.reportedEmbeddingType = info.embeddingType;
            this.reportedCohortCount = info.cohortCount;
        }
        this.resetSelectionEffectIfInactive();
    }

    @computed private get unitLabel(): string {
        return this.reportedEmbeddingType;
    }

    /** Whether this page has a cohort a selection could be applied to. */
    @computed private get canApplyFilterGlobally(): boolean {
        return !!this.props.store.updateCustomSelect;
    }

    // Read from the panel rather than reported: it is the whole selection, not
    // a count, and render tracks the panel's computed through it. Plain getter,
    // because the ref it goes through is not observable and a cached computed
    // would keep whatever the first render saw.
    //
    // Nothing selected means nothing selected, not every point: the panel's
    // view is unnarrowed then, and reading it would hand out the whole map.
    private selectedSamples(isSelectionActive: boolean): Sample[] {
        if (!isSelectionActive) {
            return [];
        }
        return this.panel1Ref.current?.locallySelectedSamples ?? [];
    }

    @computed private get hasReportedCounts(): boolean {
        return this.reportedTotalSampleCount > 0;
    }

    @computed private get hasMissingCohortSamples(): boolean {
        return this.reportedCohortCount > this.reportedTotalSampleCount;
    }

    /**
     * Whether leaving samples out of the map is worth warning about.
     *
     * It is on a page whose cohort the reader chose: the map then answers for
     * less than they asked for. Where the "cohort" is only the studies the map
     * happens to span, as on the patient view, there is nothing to warn about
     * and the same note is simply information.
     */
    @computed private get hasChosenCohort(): boolean {
        return !!this.props.store.updateCustomSelect;
    }

    @computed private get hasExtraNonCohortSamples(): boolean {
        return this.reportedEmbeddingSampleSize > this.reportedTotalSampleCount;
    }

    @computed private get hasEmbeddingWarning(): boolean {
        return (
            this.hasChosenCohort &&
            (this.hasMissingCohortSamples || this.hasExtraNonCohortSamples)
        );
    }

    @action.bound
    private onApplyGlobally() {
        // Only clear the local filter if one was actually applied - e.g.
        // Hide All leaving zero visible samples is a no-op.
        const applied = this.panel1Ref.current?.applyFilterGlobally();
        if (applied) {
            this.sharedClearFilterRequestId += 1;
            this.sharedSelectionEffect = 'highlight';
        }
    }

    @action.bound
    private onClearFilter() {
        this.sharedClearFilterRequestId += 1;
        this.sharedSelectionEffect = 'highlight';
    }

    // Plain field write, not a MobX @action - see primaryViewStateHolder.
    private readonly setPrimaryViewState = (viewState: ViewState) => {
        this.primaryViewStateHolder.current = viewState;
    };

    // Growing copies the calling panel's selection into every new slot;
    // shrinking trims from the top.
    @action.bound
    private onSetPanelCount(targetCount: number, callingPanelIndex: number) {
        const currentCount = this.panelCount;
        if (targetCount === currentCount) {
            return;
        }
        // The count is this tab's own state; the URL is only where a page
        // that has one keeps it, so pages without one still split the view.
        const urlWrapper = (this.props.store as any).urlWrapper;

        if (targetCount > currentCount) {
            if (this.urlCleanupTimeoutId !== undefined) {
                clearTimeout(this.urlCleanupTimeoutId);
                this.urlCleanupTimeoutId = undefined;
            }
            if (urlWrapper) {
                const updates: { [key: string]: any } = {};
                for (let i = currentCount + 1; i <= targetCount; i++) {
                    updates[coloringParamName(i)] =
                        urlWrapper.query?.[
                            coloringParamName(callingPanelIndex)
                        ];
                    updates[mapParamName(i)] =
                        urlWrapper.query?.[mapParamName(callingPanelIndex)];
                }
                urlWrapper.updateURL(updates);
            }
            this.panelCount = targetCount;
            if (currentCount === 1) {
                this.sharedLockToPrimary = true;
            }
        } else {
            // Unmount the panels above targetCount before clearing their
            // URL params, so they can't write a stale default back.
            this.panelCount = targetCount;
            if (targetCount === 1) {
                this.sharedLockToPrimary = false;
            }
            for (let i = targetCount + 1; i <= currentCount; i++) {
                this.hiddenSampleKeysByPanel.delete(i);
                this.excludedSampleKeysByPanel.delete(i);
                this.selectionFlagsByPanel.delete(i);
            }
            this.resetSelectionEffectIfInactive();
            if (urlWrapper) {
                if (this.urlCleanupTimeoutId !== undefined) {
                    clearTimeout(this.urlCleanupTimeoutId);
                }
                this.urlCleanupTimeoutId = setTimeout(() => {
                    this.urlCleanupTimeoutId = undefined;
                    const updates: { [key: string]: any } = {};
                    for (let i = this.panelCount + 1; i <= MAX_PANELS; i++) {
                        updates[coloringParamName(i)] = undefined;
                        updates[mapParamName(i)] = undefined;
                        updates[legendCollapsedParamName(i)] = undefined;
                    }
                    urlWrapper.updateURL(updates);
                }, 0);
            }
        }
    }

    componentDidMount() {
        this.measurePanelGridTop();
        window.addEventListener('resize', this.measurePanelGridTop);
        if (typeof ResizeObserver !== 'undefined') {
            this.pageResizeObserver = new ResizeObserver(
                this.measurePanelGridTop
            );
            this.pageResizeObserver.observe(document.body);
        }
    }

    componentDidUpdate() {
        this.measurePanelGridTop();
    }

    componentWillUnmount() {
        window.removeEventListener('resize', this.measurePanelGridTop);
        this.pageResizeObserver?.disconnect();
        if (this.urlCleanupTimeoutId !== undefined) {
            clearTimeout(this.urlCleanupTimeoutId);
            this.urlCleanupTimeoutId = undefined;
        }
    }

    @action.bound
    private measurePanelGridTop() {
        const grid = this.panelGridRef.current;
        if (!grid) {
            return;
        }
        const top = Math.round(
            grid.getBoundingClientRect().top + window.scrollY
        );
        if (top !== this.panelGridTop) {
            this.panelGridTop = top;
        }
    }

    private renderPanels() {
        const panelIndexes: PanelIndex[] = Array.from(
            { length: this.panelCount },
            (_, i) => (i + 1) as PanelIndex
        );

        // 4 panels lay out as a 2x2 square rather than one cramped row.
        const isSquareLayout = this.panelCount === 4;

        return (
            <div
                ref={this.panelGridRef}
                style={
                    isSquareLayout
                        ? {
                              display: 'grid',
                              gridTemplateColumns: 'repeat(2, 1fr)',
                              gridTemplateRows: 'repeat(2, 1fr)',
                              gap: '12px',
                              width: '100%',
                          }
                        : {
                              display: 'flex',
                              gap: '12px',
                              width: '100%',
                          }
                }
            >
                {panelIndexes.map(panelIndex => (
                    <div
                        key={panelIndex}
                        style={{
                            minWidth: 0,
                            border: '1px solid #ddd',
                            borderRadius: '4px',
                            ...(isSquareLayout ? {} : { flex: 1 }),
                        }}
                    >
                        <EmbeddingsPanel
                            store={this.props.store}
                            renderOverlay={this.props.renderOverlay}
                            panelIndex={panelIndex}
                            panelCount={this.panelCount}
                            panelGridTop={this.panelGridTop}
                            bottomReserve={this.props.bottomReserve}
                            selectionMode={this.sharedSelectionMode}
                            onSelectionModeChange={
                                this.onSharedSelectionModeChange
                            }
                            selectionEffect={this.sharedSelectionEffect}
                            tooltipFields={this.sharedTooltipFields}
                            onTooltipFieldsChange={
                                this.onSharedTooltipFieldsChange
                            }
                            hiddenQcCategories={this.sharedHiddenQcCategories}
                            onToggleQcCategoryVisibility={
                                this.onToggleQcCategoryVisibility
                            }
                            hiddenSampleKeys={this.sharedHiddenSampleKeys}
                            onSetPanelHiddenSampleKeys={keys =>
                                this.onSetPanelHiddenSampleKeys(
                                    panelIndex,
                                    keys
                                )
                            }
                            excludedSampleKeys={this.sharedExcludedSampleKeys}
                            onSetPanelExcludedSampleKeys={keys =>
                                this.onSetPanelExcludedSampleKeys(
                                    panelIndex,
                                    keys
                                )
                            }
                            onReportSampleCounts={info =>
                                this.onReportSampleCounts(panelIndex, info)
                            }
                            clearFilterRequestId={
                                this.sharedClearFilterRequestId
                            }
                            fitRequestId={this.sharedFitRequestId}
                            primaryViewStateHolder={this.primaryViewStateHolder}
                            onPrimaryViewStateChange={this.setPrimaryViewState}
                            isLockedToPrimary={this.sharedLockToPrimary}
                            onToggleLockedToPrimary={this.onToggleLockToPrimary}
                            isMapLocked={this.sharedLockMap}
                            onToggleLockMap={this.onToggleLockMap}
                            sharedMapValue={this.sharedMapValue}
                            onSharedMapChange={this.onSharedMapChange}
                            onSetPanelCount={target =>
                                this.onSetPanelCount(target, panelIndex)
                            }
                            ref={panelIndex === 1 ? this.panel1Ref : undefined}
                        />
                    </div>
                ))}
            </div>
        );
    }

    render() {
        // Clear/Make Global only apply to this local selection - a page-wide selection is handled elsewhere.
        const isLocalSelectionActive = this.isLocalSelectionActive;
        // The Filter/Highlight toggle should also cover a page-wide selection.
        const isSelectionActive = this.isSelectionActive;
        const hasReportedCounts = this.hasReportedCounts;
        return (
            <div>
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        marginBottom: '10px',
                        padding: '8px 12px',
                        backgroundColor: isSelectionActive
                            ? '#fff8e1'
                            : '#f8f9fa',
                        border: isSelectionActive
                            ? '1px solid #ffe082'
                            : '1px solid #dee2e6',
                        borderRadius: '4px',
                        fontSize: '12px',
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            gap: '2px',
                            flexShrink: 0,
                            height: '28px',
                            boxSizing: 'border-box',
                            backgroundColor: 'white',
                            border: '1px solid #ccc',
                            borderRadius: '4px',
                            padding: '2px',
                        }}
                    >
                        <button
                            data-test="embeddings-pan-button"
                            onClick={() =>
                                this.onSharedSelectionModeChange('none')
                            }
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '4px 8px',
                                fontSize: '11px',
                                border: 'none',
                                borderRadius: '3px',
                                cursor: 'pointer',
                                backgroundColor:
                                    this.sharedSelectionMode === 'none'
                                        ? '#007bff'
                                        : 'transparent',
                                color:
                                    this.sharedSelectionMode === 'none'
                                        ? 'white'
                                        : '#333',
                            }}
                            title="Pan and zoom the visualization"
                        >
                            <i
                                className="fa-regular fa-hand"
                                style={TOOLBAR_ICON_STYLE}
                            ></i>
                            <span style={TOOLBAR_LABEL_STYLE}>Pan</span>
                        </button>
                        <button
                            data-test="embeddings-select-button"
                            onClick={() =>
                                this.onSharedSelectionModeChange('lasso')
                            }
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '4px 8px',
                                fontSize: '11px',
                                border: 'none',
                                borderRadius: '3px',
                                cursor: 'pointer',
                                backgroundColor:
                                    this.sharedSelectionMode === 'lasso'
                                        ? '#007bff'
                                        : 'transparent',
                                color:
                                    this.sharedSelectionMode === 'lasso'
                                        ? 'white'
                                        : '#333',
                            }}
                            title="Draw a freeform lasso to select points"
                        >
                            <svg
                                width="12"
                                height="12"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeDasharray="4,4"
                                style={TOOLBAR_ICON_STYLE}
                            >
                                <path d="M3 8c0-3 2-5 6-5s8 2 10 6c2 4 1 8-2 10s-7 2-10 0S1 13 3 8Z" />
                            </svg>
                            <span style={TOOLBAR_LABEL_STYLE}>Select</span>
                        </button>
                        <button
                            data-test="embeddings-fit-button"
                            onClick={this.onFitAll}
                            style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                padding: '4px 8px',
                                fontSize: '11px',
                                border: 'none',
                                borderLeft: '1px solid #ddd',
                                borderRadius: '0 3px 3px 0',
                                cursor: 'pointer',
                                backgroundColor: 'transparent',
                                color: '#333',
                            }}
                            title="Fit the whole map in view"
                        >
                            <i
                                className="fa-solid fa-expand"
                                style={TOOLBAR_ICON_STYLE}
                            ></i>
                            <span style={TOOLBAR_LABEL_STYLE}>Fit</span>
                        </button>
                    </div>

                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '12px',
                        }}
                    >
                        <span
                            data-test="embeddings-status-bar"
                            style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '4px',
                            }}
                        >
                            {!hasReportedCounts ? null : isSelectionActive ? (
                                <>
                                    Selection active &mdash;{' '}
                                    {this.sharedSelectionEffect === 'highlight'
                                        ? this.reportedHighlightedSampleCount.toLocaleString()
                                        : this.reportedVisibleSampleCount.toLocaleString()}{' '}
                                    /{' '}
                                    {this.reportedTotalSampleCount.toLocaleString()}{' '}
                                    {this.unitLabel}{' '}
                                    {this.sharedSelectionEffect === 'highlight'
                                        ? 'selected'
                                        : 'visible'}
                                </>
                            ) : this.panelCount === 1 || this.sharedLockMap ? (
                                <>
                                    {this.reportedTotalSampleCount.toLocaleString()}{' '}
                                    {this.unitLabel} embedded in{' '}
                                    {this.panel1Ref.current
                                        ?.shouldShowControls ? (
                                        <Select
                                            name="embedding-select"
                                            value={
                                                this.panel1Ref.current
                                                    .selectedReactSelectOption
                                            }
                                            onChange={(option: any) =>
                                                this.panel1Ref.current?.onEmbeddingChange(
                                                    option
                                                )
                                            }
                                            options={
                                                this.panel1Ref.current
                                                    .reactSelectEmbeddingOptions
                                            }
                                            isSearchable={false}
                                            styles={MAP_SELECT_STYLES}
                                        />
                                    ) : null}{' '}
                                    {this.reportedEmbeddingSampleSize !==
                                        this.reportedTotalSampleCount && (
                                        <>
                                            (constructed using{' '}
                                            {this.reportedEmbeddingSampleSize.toLocaleString()}{' '}
                                            {this.unitLabel})
                                        </>
                                    )}
                                </>
                            ) : null}
                        </span>
                        {!isSelectionActive &&
                            (this.panelCount === 1 || this.sharedLockMap) &&
                            hasReportedCounts && (
                                <DefaultTooltip
                                    placement="bottom"
                                    overlay={
                                        <div
                                            style={{
                                                minWidth: '220px',
                                                maxWidth: '300px',
                                                fontSize: '12px',
                                            }}
                                        >
                                            {this
                                                .reportedEmbeddingDescription && (
                                                <div
                                                    style={{
                                                        marginBottom: '6px',
                                                    }}
                                                >
                                                    {
                                                        this
                                                            .reportedEmbeddingDescription
                                                    }
                                                </div>
                                            )}
                                            <div>
                                                This shows a 2D projection of an{' '}
                                                <strong>embedding</strong> - a
                                                representation that places{' '}
                                                {this.unitLabel} with similar
                                                patterns close together.
                                                {this
                                                    .hasMissingCohortSamples && (
                                                    <>
                                                        {' '}
                                                        It&apos;s precomputed,
                                                        so only the{' '}
                                                        {this.unitLabel} that
                                                        were part of building it
                                                        or projected into it
                                                        show up here (in this
                                                        case,{' '}
                                                        <strong>
                                                            {this.reportedTotalSampleCount.toLocaleString()}
                                                        </strong>
                                                        {this
                                                            .hasChosenCohort ? (
                                                            <>
                                                                {' '}
                                                                of this
                                                                cohort&apos;s{' '}
                                                                <strong>
                                                                    {this.reportedCohortCount.toLocaleString()}
                                                                </strong>{' '}
                                                                {this.unitLabel}
                                                            </>
                                                        ) : (
                                                            <>
                                                                {' '}
                                                                {this.unitLabel}
                                                            </>
                                                        )}
                                                        ).
                                                    </>
                                                )}
                                            </div>
                                            {this.hasExtraNonCohortSamples && (
                                                <div
                                                    style={{ marginTop: '6px' }}
                                                >
                                                    The map was built using an
                                                    additional{' '}
                                                    <strong>
                                                        {(
                                                            this
                                                                .reportedEmbeddingSampleSize -
                                                            this
                                                                .reportedTotalSampleCount
                                                        ).toLocaleString()}
                                                    </strong>{' '}
                                                    {this.unitLabel} from
                                                    outside this cohort - shown
                                                    here too, but can be hidden
                                                    via the legend&apos;s
                                                    Configuration section.
                                                </div>
                                            )}
                                        </div>
                                    }
                                >
                                    <i
                                        className={
                                            this.hasEmbeddingWarning
                                                ? 'fa fa-exclamation-triangle'
                                                : 'fa fa-info-circle'
                                        }
                                        style={{
                                            color: this.hasEmbeddingWarning
                                                ? '#e0a800'
                                                : '#888',
                                            cursor: 'help',
                                        }}
                                    />
                                </DefaultTooltip>
                            )}
                        {isSelectionActive && (
                            <div
                                style={{
                                    display: 'flex',
                                    gap: '6px',
                                    alignItems: 'center',
                                }}
                            >
                                <button
                                    data-test="embeddings-filter-toggle"
                                    onClick={this.onToggleFilterToSelection}
                                    title={
                                        this.sharedSelectionEffect === 'filter'
                                            ? 'Show the whole map again, with the selection standing out'
                                            : 'Hide everything outside the selection'
                                    }
                                    style={{
                                        padding: '4px 10px',
                                        fontSize: '11px',
                                        borderRadius: '3px',
                                        cursor: 'pointer',
                                        backgroundColor:
                                            this.sharedSelectionEffect ===
                                            'filter'
                                                ? '#007bff'
                                                : 'white',
                                        color:
                                            this.sharedSelectionEffect ===
                                            'filter'
                                                ? 'white'
                                                : '#333',
                                        border:
                                            this.sharedSelectionEffect ===
                                            'filter'
                                                ? '1px solid #007bff'
                                                : '1px solid #ccc',
                                    }}
                                >
                                    Filter
                                </button>
                                {isLocalSelectionActive && (
                                    <>
                                        <button
                                            data-test="embeddings-clear-button"
                                            onClick={this.onClearFilter}
                                            title="Clear this selection on every panel"
                                            style={{
                                                padding: '4px 10px',
                                                fontSize: '11px',
                                                border: '1px solid #ccc',
                                                borderRadius: '3px',
                                                backgroundColor: 'white',
                                                cursor: 'pointer',
                                            }}
                                        >
                                            Clear
                                        </button>
                                        {this.canApplyFilterGlobally && (
                                            <button
                                                data-test="embeddings-make-global-button"
                                                onClick={this.onApplyGlobally}
                                                title="Apply this selection as a Study View selection, affecting every tab on the page"
                                                style={{
                                                    padding: '4px 10px',
                                                    fontSize: '11px',
                                                    border: '1px solid #ccc',
                                                    borderRadius: '3px',
                                                    backgroundColor: 'white',
                                                    cursor: 'pointer',
                                                }}
                                            >
                                                Make Global
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                        {this.props.renderSelectionActions?.(
                            this.selectedSamples(isLocalSelectionActive),
                            this.panel1Ref.current?.selectedEmbedding ?? null
                        )}
                    </div>
                </div>
                {this.renderPanels()}
            </div>
        );
    }
}
