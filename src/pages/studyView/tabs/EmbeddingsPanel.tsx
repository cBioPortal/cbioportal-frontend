import * as React from 'react';
import { observer } from 'mobx-react';
import {
    computed,
    observable,
    action,
    makeObservable,
    reaction,
    runInAction,
    comparer,
} from 'mobx';
import { remoteData } from 'cbioportal-frontend-commons';
import { StudyViewPageStore } from 'pages/studyView/StudyViewPageStore';
import {
    EmbeddingsPanelStore,
    GeneColoringSuggestions,
} from 'shared/components/embeddings/EmbeddingsPanelStore';
import { StudyViewPageTabKeyEnum } from 'pages/studyView/StudyViewPageTabs';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import {
    ColoringMenuOmnibarOption,
    ColoringMenuOmnibarGroup,
} from 'shared/components/plots/PlotsTabTypes';
import {
    makeEmbeddingScatterPlotData,
    EmbeddingPlotPoint,
    getEmbeddingDataFields,
    EMBEDDING_DATA_PREFIX,
    preComputeEmbeddingDataColors,
    getGeneAlterationLabel,
    ExpressionColoring,
} from 'shared/components/plots/EmbeddingPlotUtils';
import { interpolateReds } from 'd3-scale-chromatic';
import {
    EmbeddingDeckGLVisualization,
    EmbeddingDataOption,
} from 'shared/components/embeddings';
import { EmbeddingControlStack } from 'shared/components/embeddings/controls/EmbeddingControlStack';
import {
    GradientOverride,
    makeGradientColorFn,
    getGradientStops,
    seedLowHighColors,
    pickPercentileRange,
} from 'shared/components/embeddings/controls/GradientRangeEditor';
import {
    Gene,
    ClinicalData,
    Sample,
    SampleIdentifier,
} from 'cbioportal-ts-api-client';
import comparisonClient from 'shared/api/comparisonGroupClientInstance';
import { getGroupParameters } from 'pages/groupComparison/comparisonGroupManager/ComparisonGroupManagerUtils';
import { getComparisonUrl } from 'shared/api/urls';
import {
    MapSelection,
    MapSelectionSummary,
} from 'shared/components/embeddings/state/MapSelection';
import { MapSelectionList } from 'shared/components/embeddings/state/MapSelectionList';
import { addCancerStudyAttribute } from 'shared/lib/ClinicalAttributeUtils';
import {
    getLoadedEmbeddingOptions,
    isAnyEmbeddingPending,
    EmbeddingScope,
    msktargetMpathTsneData,
    MSKTARGET_STUDY_ID,
} from 'shared/components/embeddings/embeddingSources';

import {
    EmbeddingData,
    ViewState,
    EmbeddingPoint,
} from 'shared/components/embeddings/EmbeddingTypes';
import {
    calculateContextPointBoost,
    calculateDataBounds,
    calculatePointScale,
    calculateSparseMapPointFactor,
} from 'shared/components/embeddings/utils/dataUtils';
import { EmbeddingViewportState } from 'shared/components/embeddings/state/EmbeddingViewportState';
import { EmbeddingCategoryVisibility } from 'shared/components/embeddings/state/EmbeddingCategoryVisibility';
import {
    preComputeClinicalDataMaps,
    getMolecularDataForGeneSync,
    aggregateMolecularDataByPatient,
} from 'shared/lib/PatientMolecularDataUtils';
import { FeatureFlagEnum } from 'shared/featureFlags';

// Out-of-cohort points, whose visibility belongs to the cohort control
// rather than to the legend's "hide all".
const EMBEDDING_CONFIG_CATEGORIES = [
    'Sample not in this cohort',
    'Case not in this cohort',
];

export interface IEmbeddingsPanelProps {
    store: EmbeddingsPanelStore;
    /** Drawn over this panel's plot; see EmbeddingVisualizationProps. */
    renderOverlay?: (
        project: (x: number, y: number) => { x: number; y: number },
        embedding?: EmbeddingData
    ) => React.ReactNode;
    panelIndex: 1 | 2 | 3 | 4;
    panelCount: number;
    selectionMode: 'none' | 'lasso';
    onSelectionModeChange: (mode: 'none' | 'lasso') => void;
    // Shared across panels.
    selectionEffect: 'filter' | 'highlight';
    tooltipFields: Set<string>;
    onTooltipFieldsChange: (fields: Set<string>) => void;
    hiddenQcCategories: Set<string>;
    onToggleQcCategoryVisibility: (category: string) => void;
    // Cross-panel sample-identity filter; this panel contributes to it via onSetPanelHiddenSampleKeys.
    hiddenSampleKeys: Set<string>;
    onSetPanelHiddenSampleKeys: (keys: Set<string>) => void;
    // Cross-panel selection exclusions; dimmed in highlight mode and removed in filter mode.
    excludedSampleKeys: Set<string>;
    onSetPanelExcludedSampleKeys: (keys: Set<string>) => void;
    onReportSampleCounts?: (info: {
        total: number;
        visible: number;
        highlighted: number;
        hasLocalSelection: boolean;
        // A page-wide Study View selection - also shows the Filter/Highlight toggle.
        hasGlobalSelection: boolean;
        embeddingSampleSize: number;
        embeddingDescription: string;
        embeddingType: 'patients' | 'samples';
        cohortCount: number;
    }) => void;
    clearFilterRequestId: number;
    fitRequestId: number;
    // Plain mutable holder, not a reactive prop - see EmbeddingsTab's
    // primaryViewStateHolder.
    primaryViewStateHolder: { current: ViewState | null };
    onPrimaryViewStateChange: (viewState: ViewState) => void;
    isLockedToPrimary: boolean;
    onToggleLockedToPrimary: () => void;
    // When true, every panel shows the same map (driven from the status
    // bar's dropdown) instead of its own.
    isMapLocked: boolean;
    onToggleLockMap: () => void;
    sharedMapValue?: string;
    onSharedMapChange: (value: string) => void;
    onSetPanelCount: (target: number) => void;
    // Page offset of the top of the panel grid, once measured.
    panelGridTop?: number;
    // Space below the grid the page needs for its own content, so the plot
    // leaves it on screen rather than pushing it under the fold.
    bottomReserve?: number;
}

// Clinical attribute every embedding is coloured by on first load. CANCER_TYPE rather
// than CANCER_TYPE_DETAILED: the detailed form runs to ~90 categories on a cohort this
// size, which recycles the palette and leaves the legend unreadable.
const DEFAULT_COLORING_ATTRIBUTE_ID = 'CANCER_TYPE';

@observer
export class EmbeddingsPanel extends React.Component<
    IEmbeddingsPanelProps,
    {}
> {
    // .ref, not deep: custom attributes' 'data' can reference back to their own parent, which a deep enhancer would loop on.
    @observable.ref private selectedColoringOption?: ColoringMenuOmnibarOption;
    // undefined means "use the auto-computed range and colors".
    @observable.ref private gradientOverride: GradientOverride | undefined;
    // The ruler the gradient bar/handles/histogram are drawn against; undefined means the full data range.
    @observable.ref private viewRange: [number, number] | undefined;
    @observable private mutationTypeEnabled = true;
    @observable private copyNumberEnabled = true;
    @observable private structuralVariantEnabled = true;
    @observable private mrnaEnabled = false;
    @observable private selectedEmbeddingValue: string = 'msk_mosaic_2026_he';
    private readonly viewport = new EmbeddingViewportState(viewState => {
        // While locked, every panel both drives and follows the shared view via the holder they all poll (see startLockPolling).
        if (this.props.isLockedToPrimary) {
            this.props.onPrimaryViewStateChange(viewState);
        }
    });
    @observable private windowHeight = window.innerHeight;
    @observable private legendCollapsed = false;
    @observable.ref private pinnedPoint: EmbeddingPoint | null = null;
    // Two axes: hidden removes a category from the plot in either mode;
    // selected dims or filters everything else, like a lasso's remainder.
    private readonly categoryVisibility = new EmbeddingCategoryVisibility({
        // QC categories are tracked separately via hiddenQcCategories.
        alwaysVisible: EMBEDDING_CONFIG_CATEGORIES,
        onHide: category => {
            // Can't be part of the selection while it isn't in the plot.
            if (this.selectedCategories.has(category)) {
                const next = new Set(this.selectedCategories);
                next.delete(category);
                this.selectedCategories = next;
            }
        },
    });
    @observable.ref private selectedCategories = new Set<string>();
    // Each lasso makes its own named selection, shown as a chip beside the
    // map. Everything downstream works off their union.
    private readonly selections = new MapSelectionList();

    @computed private get lassoSelectedKeys(): Set<string> | null {
        return this.selections.keys;
    }

    private urlParameterReactionDisposer?: () => void;
    private urlSyncReactionDisposer?: () => void;
    private viewStateReactionDisposer?: () => void;
    private driverAnnotationReactionDisposer?: () => void;
    private coloringGeneReactionDisposer?: () => void;
    private filterChangeReactionDisposer?: () => void;
    private hiddenSampleKeysReactionDisposer?: () => void;
    private excludedSampleKeysReactionDisposer?: () => void;
    private sampleCountsReportReactionDisposer?: () => void;
    private tabActivityReactionDisposer?: () => void;
    private viewStateInitialized = false;
    private centerViewTimeoutId?: ReturnType<typeof setTimeout>;
    private hiddenSampleKeysTimeoutId?: ReturnType<typeof setTimeout>;
    private excludedSampleKeysTimeoutId?: ReturnType<typeof setTimeout>;
    // @observer makes `this.props` reactive as one unit, so any prop change was invalidating every computed; cache the never-changing store.
    private readonly store = this.props.store;
    // These DO need to stay reactive, so mirror them into their own observables, updated in componentDidUpdate.
    @observable.ref private hiddenSampleKeysMirror = this.props
        .hiddenSampleKeys;
    @observable.ref private excludedSampleKeysMirror = this.props
        .excludedSampleKeys;
    @observable.ref private hiddenQcCategoriesMirror = this.props
        .hiddenQcCategories;
    @observable.ref private tooltipFieldsMirror = this.props.tooltipFields;

    // Clinical attributes that always have a fixed tooltip row and so are
    // excluded from the user-toggleable tooltip fields dropdown.
    private static readonly FIXED_TOOLTIP_CLINICAL_ATTRIBUTE_IDS = [
        'CANCER_TYPE',
        'CANCER_TYPE_DETAILED',
        'SAMPLE_TYPE',
    ];

    // Panel 1 keeps the unsuffixed name for backward compatibility with
    // already-shared links; panels 2-4 use suffixed names.
    @computed private get coloringParamName(): string {
        return this.props.panelIndex === 1
            ? 'embeddings_coloring_selection'
            : `embeddings_panel${this.props.panelIndex}_coloring_selection`;
    }

    @computed private get mapParamName(): string {
        return this.props.panelIndex === 1
            ? 'embeddings_map'
            : `embeddings_panel${this.props.panelIndex}_map`;
    }

    @computed private get legendCollapsedParamName(): string {
        return this.props.panelIndex === 1
            ? 'embeddings_legend_collapsed'
            : `embeddings_panel${this.props.panelIndex}_legend_collapsed`;
    }

    constructor(props: IEmbeddingsPanelProps) {
        super(props);
        makeObservable(this);

        this.initializeDefaultColoring();
        this.restoreAlterationTogglesFromURL();

        const urlWrapper = (this.store as any).urlWrapper;
        const mapFromUrl = urlWrapper?.query?.[this.mapParamName];
        if (mapFromUrl) {
            this.selectedEmbeddingValue = mapFromUrl;
        }
        this.legendCollapsed =
            urlWrapper?.query?.[this.legendCollapsedParamName] === 'true';

        this.handleResize = this.handleResize.bind(this);

        // Debounced: plotData can change reference several times right after mount, each queueing its own centerView().
        this.viewStateReactionDisposer = reaction(
            () => this.plotData,
            plotData => {
                if (
                    plotData &&
                    plotData.length > 0 &&
                    !this.viewStateInitialized
                ) {
                    if (this.centerViewTimeoutId !== undefined) {
                        clearTimeout(this.centerViewTimeoutId);
                    }
                    this.centerViewTimeoutId = setTimeout(() => {
                        this.centerViewTimeoutId = undefined;
                        // plotData can empty again within the debounce; wait
                        // for the points to come back rather than frame none.
                        if (
                            !this.viewStateInitialized &&
                            this.plotData.length > 0
                        ) {
                            this.centerView();
                            this.viewStateInitialized = true;
                        }
                    }, 100);
                }
            },
            { fireImmediately: true }
        );

        this.urlParameterReactionDisposer = reaction(
            () => {
                const urlOption = this.coloringFromURLParameter;
                // The list is never empty - a synthetic "Cancer Study"
                // attribute is always prepended - so ask the fetch, not it.
                const clinicalAttributesReady = this.store.clinicalAttributes
                    .isComplete;
                const urlWrapperReady = !!(this.store as any).urlWrapper;
                const canResolveUrl =
                    !this.store.customAttributes.isPending &&
                    !this.store.queriedPhysicalStudyIds.isPending &&
                    !this.isEmbeddingDataLoading &&
                    (!this.urlNamesAGene || !this.store.allGenes.isPending);

                return {
                    urlOption,
                    clinicalAttributesReady,
                    urlWrapperReady,
                    hasUrlParams: this.hasExistingURLParameters,
                    canResolveUrl,
                };
            },
            ({
                urlOption,
                clinicalAttributesReady,
                urlWrapperReady,
                hasUrlParams,
                canResolveUrl,
            }) => {
                if (!clinicalAttributesReady) {
                    return;
                }

                if (urlWrapperReady && urlOption) {
                    // Compare logical value, not reference - avoids a
                    // loop when URL sync creates new object references.
                    const currentAttrId = this.selectedColoringOption?.info
                        ?.clinicalAttribute?.clinicalAttributeId;
                    const currentGeneId = this.selectedColoringOption?.info
                        ?.entrezGeneId;
                    const urlAttrId =
                        urlOption.info?.clinicalAttribute?.clinicalAttributeId;
                    const urlGeneId = urlOption.info?.entrezGeneId;

                    if (
                        currentAttrId === urlAttrId &&
                        currentGeneId === urlGeneId
                    ) {
                        return;
                    }
                    // Reset per-coloring state when URL navigation switches away from a previous coloring.
                    if (this.selectedColoringOption) {
                        this.gradientOverride = undefined;
                        this.viewRange = undefined;
                        this.categoryVisibility.reset();
                        this.selectedCategories = new Set();
                    }
                    this.selectedColoringOption = urlOption;
                } else if (
                    !this.selectedColoringOption &&
                    (!urlWrapperReady || !hasUrlParams || canResolveUrl)
                ) {
                    // Only while nothing is chosen: this also fires when the
                    // attribute list grows, which must not undo a choice.
                    const defaultOption = this.getDefaultColoringOption();
                    if (defaultOption) {
                        this.selectedColoringOption = defaultOption;
                        this.syncColoringSelectionToURL(defaultOption);
                    }
                }
            },
            { fireImmediately: true }
        );

        // Tracks resolved genes for both coloring and tooltip fields, keyed by panel so panels do not overwrite each other.
        this.coloringGeneReactionDisposer = reaction(
            () => {
                const ids = new Set<number>();
                if (this.selectedEntrezGeneId !== undefined) {
                    ids.add(this.selectedEntrezGeneId);
                }
                this.tooltipFieldsMirror.forEach(field => {
                    if (field.startsWith('gene_')) {
                        const id = parseInt(field.slice('gene_'.length), 10);
                        if (!isNaN(id)) {
                            ids.add(id);
                        }
                    }
                });
                if (ids.size === 0) {
                    return [];
                }
                return this.genes.filter(g => ids.has(g.entrezGeneId));
            },
            genes => {
                if (!this.store.setColoringGenes) {
                    return;
                }
                this.store.setColoringGenes(
                    genes,
                    `panel-${this.props.panelIndex}`
                );
            },
            { fireImmediately: true, equals: comparer.shallow }
        );

        this.driverAnnotationReactionDisposer = reaction(
            () => ({
                entrezGeneId: this.selectedColoringOption?.info?.entrezGeneId,
                driversAnnotated: this.store.driverAnnotationSettings
                    ?.driversAnnotated,
            }),
            ({ entrezGeneId, driversAnnotated }) => {
                // -3 is "Cancer Type", -10000 is "None" - neither is a
                // real gene selection.
                if (
                    entrezGeneId &&
                    entrezGeneId !== -3 &&
                    entrezGeneId !== -10000 &&
                    !driversAnnotated
                ) {
                    this.enableDriverAnnotations();
                }
            },
            { fireImmediately: true }
        );

        this.filterChangeReactionDisposer = reaction(
            () => this.store.numberOfSelectedSamplesInCustomSelection,
            count => {
                if (count === 0) {
                    this.pinnedPoint = null;
                }
            }
        );

        // Deferred via setTimeout: a synchronous push during this same reaction flush cascades into "Maximum update depth exceeded".
        this.hiddenSampleKeysReactionDisposer = reaction(
            () => this.ownHiddenSampleKeys,
            keys => {
                if (this.hiddenSampleKeysTimeoutId !== undefined) {
                    clearTimeout(this.hiddenSampleKeysTimeoutId);
                }
                this.hiddenSampleKeysTimeoutId = setTimeout(() => {
                    this.hiddenSampleKeysTimeoutId = undefined;
                    this.props.onSetPanelHiddenSampleKeys(keys);
                }, 0);
            },
            { fireImmediately: true }
        );

        this.excludedSampleKeysReactionDisposer = reaction(
            () => this.localSelectionExcludedKeys,
            keys => {
                if (this.excludedSampleKeysTimeoutId !== undefined) {
                    clearTimeout(this.excludedSampleKeysTimeoutId);
                }
                this.excludedSampleKeysTimeoutId = setTimeout(() => {
                    this.excludedSampleKeysTimeoutId = undefined;
                    this.props.onSetPanelExcludedSampleKeys(keys);
                }, 0);
            },
            { fireImmediately: true }
        );

        this.tabActivityReactionDisposer = reaction(
            () => this.isTabActive,
            isActive => {
                if (isActive) {
                    if (this.props.isLockedToPrimary) {
                        this.startLockPolling();
                    }
                } else {
                    this.stopLockPolling();
                }
            }
        );

        this.sampleCountsReportReactionDisposer = reaction(
            () => {
                const embeddingType =
                    this.selectedEmbedding?.data.embedding_type || 'samples';
                return {
                    total: this.totalSampleCount,
                    visible: this.visibleSampleCount,
                    highlighted: this.highlightedSampleCount,
                    hasLocalSelection: this.hasLocalSelection,
                    // selectedPatients is the whole cohort when unfiltered,
                    // so only a non-empty remainder counts as a selection.
                    hasGlobalSelection: this.storeExcludedKeys.size > 0,
                    embeddingSampleSize:
                        this.selectedEmbedding?.data.sampleSize || 0,
                    embeddingDescription:
                        this.selectedEmbedding?.data.description || '',
                    embeddingType: embeddingType as 'patients' | 'samples',
                    cohortCount: this.cohortCount,
                };
            },
            info => {
                if (this.props.onReportSampleCounts) {
                    this.props.onReportSampleCounts(info);
                }
            },
            // Structural equality: the tracking function returns a fresh object each time, risking a self-sustaining loop.
            { fireImmediately: true, equals: comparer.structural }
        );
    }

    componentDidMount() {
        window.addEventListener('resize', this.handleResize);
        if (this.props.isLockedToPrimary) {
            this.adoptPrimaryViewState();
            this.startLockPolling();
        }
    }

    componentDidUpdate(prevProps: IEmbeddingsPanelProps) {
        if (prevProps.isLockedToPrimary !== this.props.isLockedToPrimary) {
            if (this.props.isLockedToPrimary) {
                if (this.props.panelIndex === 1) {
                    // Panel 1 publishes its current view so locking syncs other panels to it.
                    if (this.viewStateInitialized) {
                        this.props.onPrimaryViewStateChange(
                            this.viewport.current
                        );
                    }
                } else {
                    this.adoptPrimaryViewState();
                }
                this.startLockPolling();
            } else {
                this.stopLockPolling();
            }
        }
        if (
            prevProps.clearFilterRequestId !== this.props.clearFilterRequestId
        ) {
            this.clearOwnFilters();
        }
        if (prevProps.fitRequestId !== this.props.fitRequestId) {
            this.centerView();
        }
        if (
            this.props.isMapLocked &&
            this.props.sharedMapValue !== undefined &&
            (prevProps.sharedMapValue !== this.props.sharedMapValue ||
                !prevProps.isMapLocked) &&
            this.selectedEmbeddingValue !== this.props.sharedMapValue
        ) {
            this.onEmbeddingChange({
                value: this.props.sharedMapValue,
                label: '',
            });
        }
        this.syncReactivePropMirrors(prevProps);
    }

    @action.bound
    private syncReactivePropMirrors(prevProps: IEmbeddingsPanelProps) {
        if (prevProps.hiddenSampleKeys !== this.props.hiddenSampleKeys) {
            this.hiddenSampleKeysMirror = this.props.hiddenSampleKeys;
        }
        if (prevProps.excludedSampleKeys !== this.props.excludedSampleKeys) {
            this.excludedSampleKeysMirror = this.props.excludedSampleKeys;
        }
        if (prevProps.hiddenQcCategories !== this.props.hiddenQcCategories) {
            this.hiddenQcCategoriesMirror = this.props.hiddenQcCategories;
        }
        if (prevProps.tooltipFields !== this.props.tooltipFields) {
            this.tooltipFieldsMirror = this.props.tooltipFields;
        }
    }

    @action.bound
    private clearOwnFilters() {
        this.categoryVisibility.reset();
        this.selectedCategories = new Set();
        this.selections.clear();
    }

    // Polls the shared viewState holder (a plain mutable object any panel writes to) rather than a reactive prop.
    private lockPollRafId?: number;

    private startLockPolling() {
        if (this.lockPollRafId !== undefined || !this.isTabActive) {
            return;
        }
        const poll = () => {
            // The tab stays mounted once shown, so without isTabActive this
            // would keep running at 60fps behind whatever tab is open.
            if (!this.props.isLockedToPrimary || !this.isTabActive) {
                this.lockPollRafId = undefined;
                return;
            }
            const primary = this.props.primaryViewStateHolder.current;
            if (primary && primary !== this.viewport.current) {
                this.adoptPrimaryViewState();
            }
            this.lockPollRafId = requestAnimationFrame(poll);
        };
        this.lockPollRafId = requestAnimationFrame(poll);
    }

    private stopLockPolling() {
        if (this.lockPollRafId !== undefined) {
            cancelAnimationFrame(this.lockPollRafId);
            this.lockPollRafId = undefined;
        }
    }

    @action.bound
    private adoptPrimaryViewState() {
        const primary = this.props.primaryViewStateHolder.current;
        if (primary) {
            this.viewport.adopt(primary);
            this.viewStateInitialized = true;
        }
    }

    componentWillUnmount() {
        window.removeEventListener('resize', this.handleResize);
        if (this.viewStateReactionDisposer) {
            this.viewStateReactionDisposer();
        }
        if (this.urlParameterReactionDisposer) {
            this.urlParameterReactionDisposer();
        }
        if (this.urlSyncReactionDisposer) {
            this.urlSyncReactionDisposer();
        }
        if (this.coloringGeneReactionDisposer) {
            this.coloringGeneReactionDisposer();
        }
        if (this.driverAnnotationReactionDisposer) {
            this.driverAnnotationReactionDisposer();
        }
        if (this.filterChangeReactionDisposer) {
            this.filterChangeReactionDisposer();
        }
        if (this.tabActivityReactionDisposer) {
            this.tabActivityReactionDisposer();
        }
        if (this.hiddenSampleKeysReactionDisposer) {
            this.hiddenSampleKeysReactionDisposer();
        }
        if (this.excludedSampleKeysReactionDisposer) {
            this.excludedSampleKeysReactionDisposer();
        }
        if (this.sampleCountsReportReactionDisposer) {
            this.sampleCountsReportReactionDisposer();
        }
        if (this.centerViewTimeoutId !== undefined) {
            clearTimeout(this.centerViewTimeoutId);
        }
        if (this.hiddenSampleKeysTimeoutId !== undefined) {
            clearTimeout(this.hiddenSampleKeysTimeoutId);
        }
        if (this.excludedSampleKeysTimeoutId !== undefined) {
            clearTimeout(this.excludedSampleKeysTimeoutId);
        }
        this.store.setColoringGenes?.([], `panel-${this.props.panelIndex}`);
        this.stopLockPolling();
    }

    @action.bound
    private handleResize() {
        this.windowHeight = window.innerHeight;
    }

    private initializeDefaultColoring() {
        if (this.hasExistingURLParameters) {
            return;
        }
        const defaultOption = this.getDefaultColoringOption();
        if (defaultOption) {
            this.selectedColoringOption = defaultOption;
        }
    }

    private getDefaultColoringOption(): ColoringMenuOmnibarOption | undefined {
        // Nothing to choose from yet; the reaction above picks one once the
        // attributes arrive. Falling through here would settle on "None".
        if (!this.store.clinicalAttributes.isComplete) {
            return undefined;
        }
        const cancerTypeAttr = this.clinicalAttributes.find(
            attr => attr.clinicalAttributeId === DEFAULT_COLORING_ATTRIBUTE_ID
        );
        if (cancerTypeAttr) {
            return {
                info: { clinicalAttribute: cancerTypeAttr },
                label: cancerTypeAttr.displayName,
                value: `clinical_${cancerTypeAttr.clinicalAttributeId}`,
            } as ColoringMenuOmnibarOption;
        } else {
            return {
                label: 'None',
                value: 'none',
                info: {
                    entrezGeneId: -10000,
                },
            };
        }
    }

    private parseColoringSelectionFromURL(
        selectedOption: string
    ): ColoringMenuOmnibarOption | undefined {
        try {
            // Gene selection: "entrezGeneId_undefined"
            const geneMatch = selectedOption.match(/^(\d+)_/);
            if (geneMatch) {
                const entrezGeneId = parseInt(geneMatch[1]);
                const gene = this.genes.find(
                    g => g.entrezGeneId === entrezGeneId
                );
                if (gene) {
                    return {
                        info: { entrezGeneId: gene.entrezGeneId },
                        label: gene.hugoGeneSymbol,
                        value: `${gene.entrezGeneId}_${gene.hugoGeneSymbol}`,
                    } as ColoringMenuOmnibarOption;
                }
            }

            // Clinical attribute: "undefined_{...json...}", matching
            // PlotsTab's encoding.
            if (selectedOption.startsWith('undefined_')) {
                const jsonPart = selectedOption.substring('undefined_'.length);
                const unescapedJson = jsonPart.replace(/\\"/g, '"');
                const clinicalInfo = JSON.parse(unescapedJson);

                const embeddingFields = this.selectedEmbedding?.data
                    ? getEmbeddingDataFields(this.selectedEmbedding.data)
                    : [];
                const clinicalAttr = [
                    ...this.clinicalAttributes,
                    ...embeddingFields,
                ].find(
                    attr =>
                        attr.clinicalAttributeId ===
                        clinicalInfo.clinicalAttributeId
                );

                if (clinicalAttr) {
                    return {
                        info: { clinicalAttribute: clinicalAttr },
                        label: clinicalAttr.displayName,
                        value: `clinical_${clinicalAttr.clinicalAttributeId}`,
                    } as ColoringMenuOmnibarOption;
                }
            }

            return undefined;
        } catch (e) {
            return undefined;
        }
    }

    @computed get clinicalAttributes() {
        const baseAttributes = this.store.clinicalAttributes.result || [];
        const customAttributes = this.store.customAttributes.result || [];
        return addCancerStudyAttribute([
            ...baseAttributes,
            ...customAttributes,
        ]);
    }

    private getClinicalAttributeValueMap(
        clinicalAttributeId: string
    ): Map<string, string> {
        const attr = this.clinicalAttributes.find(
            a => a.clinicalAttributeId === clinicalAttributeId
        );
        if (!attr) {
            return new Map();
        }

        const cacheEntry = this.store.clinicalDataCache.unfilteredClinicalDataCache.get(
            attr
        );
        if (!cacheEntry?.isComplete || !cacheEntry.result) {
            return new Map();
        }

        // Keyed by uniqueSampleKey like every other sample-embedding lookup, not patientId (which would be wrong for sample-only attributes).
        if (this.selectedEmbedding?.data.embedding_type === 'samples') {
            const sampleValueMap = new Map<string, string>();
            if (attr.patientAttribute) {
                // Patient rows carry no sample key; each sample takes its
                // patient's value.
                const patientValues = new Map<string, string>();
                cacheEntry.result.data.forEach(d => {
                    if ('value' in d) {
                        patientValues.set(
                            d.uniquePatientKey,
                            d.value || 'Unknown'
                        );
                    }
                });
                (this.store.samples.result || []).forEach(sample => {
                    const value = patientValues.get(sample.uniquePatientKey);
                    if (value !== undefined) {
                        sampleValueMap.set(sample.uniqueSampleKey, value);
                    }
                });
                return sampleValueMap;
            }
            cacheEntry.result.data.forEach(d => {
                if ('value' in d) {
                    sampleValueMap.set(d.uniqueSampleKey, d.value || 'Unknown');
                }
            });
            return sampleValueMap;
        }

        const maps = preComputeClinicalDataMaps(
            cacheEntry.result.data,
            null,
            cacheEntry.result.numericalValueToColor,
            attr.patientAttribute || false
        );
        return maps.patientValueMap;
    }

    // Every study clinical attribute the user can add to the tooltip via the
    // "Tooltip fields" dropdown, same universe as the coloring dropdown.
    @computed get tooltipClinicalAttributeOptions(): {
        value: string;
        label: string;
    }[] {
        return this.clinicalAttributes
            .filter(
                attr =>
                    !EmbeddingsPanel.FIXED_TOOLTIP_CLINICAL_ATTRIBUTE_IDS.includes(
                        attr.clinicalAttributeId
                    )
            )
            .map(attr => ({
                value: `clinical_${attr.clinicalAttributeId}`,
                label: attr.displayName,
            }))
            .sort((a, b) => a.label.localeCompare(b.label));
    }

    // Fields embedded directly in the current embedding's data (e.g. "Data Partition (Split)") - the "Map Attributes" group.
    @computed get tooltipMapAttributeOptions(): {
        value: string;
        label: string;
    }[] {
        const fields = this.selectedEmbedding?.data
            ? getEmbeddingDataFields(this.selectedEmbedding.data)
            : [];
        return fields
            .map(attr => ({
                value: `mapattr_${attr.displayName}`,
                label: attr.displayName,
            }))
            .sort((a, b) => a.label.localeCompare(b.label));
    }

    // Genes the user can add to the tooltip as an alteration status field,
    // same universe as the coloring dropdown's "Genes" group.
    @computed get tooltipGeneOptions(): { value: string; label: string }[] {
        return this.genes
            .map(gene => ({
                value: `gene_${gene.entrezGeneId}`,
                label: gene.hugoGeneSymbol,
            }))
            .sort((a, b) => a.label.localeCompare(b.label));
    }

    // Grouped options for the "Tooltip fields" dropdown, matching the
    // coloring dropdown's Genes / Map Attributes / Clinical Attributes groups.
    @computed get tooltipFieldGroups(): {
        label: string;
        options: { value: string; label: string }[];
    }[] {
        const groups: {
            label: string;
            options: { value: string; label: string }[];
        }[] = [];
        if (this.tooltipGeneOptions.length > 0) {
            groups.push({ label: 'Genes', options: this.tooltipGeneOptions });
        }
        if (this.tooltipMapAttributeOptions.length > 0) {
            groups.push({
                label: 'Map Attributes',
                options: this.tooltipMapAttributeOptions,
            });
        }
        if (this.tooltipClinicalAttributeOptions.length > 0) {
            groups.push({
                label: 'Clinical Attributes',
                options: this.tooltipClinicalAttributeOptions,
            });
        }
        return groups;
    }

    // Flat lookup of every selectable tooltip field, used to resolve labels.
    @computed get tooltipFieldOptions(): { value: string; label: string }[] {
        return this.tooltipFieldGroups.reduce<
            { value: string; label: string }[]
        >((acc, group) => acc.concat(group.options), []);
    }

    // Value maps for the fixed clinical attribute fields plus whichever
    // optional ones are currently selected in the tooltip fields dropdown.
    @computed get tooltipClinicalAttributeValueMaps(): Map<
        string,
        Map<string, string>
    > {
        // Each attribute here is a fetch across every sample of the map, and
        // the fixed rows are the same three on every page. Until a tooltip is
        // actually wanted, offer only what colouring has already paid for.
        const coloringAttributeId = this.selectedColoringOption?.info
            ?.clinicalAttribute?.clinicalAttributeId;
        const wanted =
            this.tooltipDataRequested || this.tooltipFieldsMirror.size > 0;
        const ids = new Set<string>();
        if (wanted) {
            EmbeddingsPanel.FIXED_TOOLTIP_CLINICAL_ATTRIBUTE_IDS.forEach(id =>
                ids.add(id)
            );
            this.tooltipFieldsMirror.forEach(field => {
                if (field.startsWith('clinical_')) {
                    ids.add(field.slice('clinical_'.length));
                }
            });
        } else if (coloringAttributeId) {
            ids.add(coloringAttributeId);
        }

        const result = new Map<string, Map<string, string>>();
        ids.forEach(id => {
            result.set(id, this.getClinicalAttributeValueMap(id));
        });
        return result;
    }

    // Value maps (keyed by patientId or sampleId, matching the current
    // embedding type) for whichever "Map Attributes" fields are selected.
    @computed get tooltipMapAttributeValueMaps(): Map<
        string,
        Map<string, string>
    > {
        const result = new Map<string, Map<string, string>>();
        const embeddingData = this.selectedEmbedding?.data;
        if (!embeddingData) {
            return result;
        }

        const fieldsByKey = new Map(
            getEmbeddingDataFields(embeddingData).map(attr => [
                attr.displayName,
                attr,
            ])
        );

        this.tooltipFieldsMirror.forEach(field => {
            if (!field.startsWith('mapattr_')) {
                return;
            }
            const key = field.slice('mapattr_'.length);
            const attr = fieldsByKey.get(key);
            if (!attr) {
                return;
            }
            const { valueMap } = preComputeEmbeddingDataColors(
                embeddingData,
                key,
                attr.datatype === 'NUMBER'
            );
            result.set(key, valueMap);
        });
        return result;
    }

    // Alteration-status value maps (keyed by patientId) for whichever genes
    // are selected in the tooltip fields dropdown.
    @computed get tooltipGeneValueMaps(): Map<number, Map<string, string>> {
        const result = new Map<number, Map<string, string>>();
        const geneIds: number[] = [];
        this.tooltipFieldsMirror.forEach(field => {
            if (!field.startsWith('gene_')) {
                return;
            }
            const entrezGeneId = parseInt(field.slice('gene_'.length), 10);
            if (!isNaN(entrezGeneId)) {
                geneIds.push(entrezGeneId);
            }
        });
        // Skip driver-annotation reads when no gene tooltip field is active.
        if (geneIds.length === 0) {
            return result;
        }

        const driverSettings = this.store.driverAnnotationSettings;
        const driversAnnotated = driverSettings?.driversAnnotated || false;
        const plotsTabStore = this.store.plotsTabStore;

        // Gate on annotation readiness like molecularDataForColoring - reading the cache too early caches putativeDriver as false forever.
        if (driversAnnotated && driverSettings) {
            if (
                driverSettings.oncoKb &&
                !plotsTabStore.oncoKbMutationAnnotationForOncoprint.isComplete
            ) {
                return result;
            }
            if (
                driverSettings.hotspots &&
                !plotsTabStore.isHotspotForOncoprint.isComplete
            ) {
                return result;
            }
            if (!plotsTabStore.getMutationPutativeDriverInfo.isComplete) {
                return result;
            }
        }

        const allSamples = this.store.samples.result || [];

        geneIds.forEach(entrezGeneId => {
            const molecularData = getMolecularDataForGeneSync(
                entrezGeneId,
                this.store.plotsTabStore,
                {
                    mutationTypeEnabled: this.mutationTypeEnabled,
                    copyNumberEnabled: this.copyNumberEnabled,
                    structuralVariantEnabled: this.structuralVariantEnabled,
                }
            );
            const byPatient = aggregateMolecularDataByPatient(
                allSamples,
                molecularData.mutations,
                molecularData.cnas,
                molecularData.svs
            );

            const valueMap = new Map<string, string>();
            byPatient.forEach((data, patientId) => {
                valueMap.set(
                    patientId,
                    getGeneAlterationLabel(data, driversAnnotated)
                );
            });
            result.set(entrezGeneId, valueMap);
        });
        return result;
    }

    @computed get embeddingDataGroups(): ColoringMenuOmnibarGroup[] {
        const embeddingDataFields = this.selectedEmbedding?.data
            ? getEmbeddingDataFields(this.selectedEmbedding.data)
            : [];
        if (embeddingDataFields.length === 0) {
            return [];
        }
        return [
            {
                label: 'Map Attributes',
                options: embeddingDataFields.map(attr => ({
                    label: attr.displayName,
                    value: `clinical_${attr.clinicalAttributeId}`,
                    info: {
                        clinicalAttribute: attr,
                    },
                })),
            },
        ];
    }

    @computed get hasExistingURLParameters(): boolean {
        const embeddingsColoringSelection = (this.store as any).urlWrapper
            ?.query?.[this.coloringParamName];
        return !!embeddingsColoringSelection?.selectedOption;
    }

    /** Whether the URL names a gene, which only the list can resolve. */
    @computed private get urlNamesAGene(): boolean {
        const selectedOption = (this.store as any).urlWrapper?.query?.[
            this.coloringParamName
        ]?.selectedOption;
        return (
            typeof selectedOption === 'string' && /^\d+_/.test(selectedOption)
        );
    }

    /** Whether the tooltip fields include a gene whose symbol needs the gene list. */
    @computed private get tooltipNamesAGene(): boolean {
        for (const field of this.tooltipFieldsMirror) {
            if (field.startsWith('gene_')) {
                return true;
            }
        }
        return false;
    }

    // Every gene in the portal - 3 MB of them - and nothing needs the list
    // until the colour-by menu or pinned tooltip is reached for, or a link names one.
    @computed get genes(): Gene[] {
        if (
            !this.genesRequested &&
            !this.urlNamesAGene &&
            !this.tooltipNamesAGene
        ) {
            return [];
        }
        const genesResult = this.store.allGenes;
        return genesResult.isComplete ? genesResult.result || [] : [];
    }

    /**
     * Genes the page suggests at the top of the colour-by menu, so colouring
     * by gene is visible without knowing to search. Waits, like the gene
     * list, until the menu is reached for.
     */
    @computed get geneColoringSuggestions():
        | GeneColoringSuggestions
        | undefined {
        if (!this.genesRequested) {
            return undefined;
        }
        const suggestions = this.store.geneColoringSuggestions;
        return suggestions?.isComplete && suggestions.result!.genes.length > 0
            ? suggestions.result
            : undefined;
    }

    /**
     * The default colouring, listed first in the colour-by menu: it is what
     * the map opens with and what people come back to, so it shouldn't sit
     * among dozens of clinical attributes.
     */
    @computed get pinnedColoringOptions(): ColoringMenuOmnibarOption[] {
        const defaultOption = this.getDefaultColoringOption();
        return defaultOption?.info?.clinicalAttribute ? [defaultOption] : [];
    }

    @computed get coloringFromURLParameter():
        | ColoringMenuOmnibarOption
        | undefined {
        const embeddingsColoringSelection = (this.store as any).urlWrapper
            ?.query?.[this.coloringParamName];
        if (embeddingsColoringSelection?.selectedOption) {
            const selectedOption = embeddingsColoringSelection.selectedOption;

            // Gene selection ("1956_undefined") - wait for genes to load.
            if (selectedOption.match(/^\d+_/)) {
                if (this.genes.length === 0) {
                    return undefined;
                }
            }

            const parsedOption = this.parseColoringSelectionFromURL(
                selectedOption
            );
            if (parsedOption) {
                return parsedOption;
            }
        }

        return undefined;
    }

    @computed get effectiveColoringOption():
        | ColoringMenuOmnibarOption
        | undefined {
        return this.selectedColoringOption;
    }

    private isDefaultColoring(option: ColoringMenuOmnibarOption): boolean {
        return (
            option.info?.clinicalAttribute?.clinicalAttributeId ===
                DEFAULT_COLORING_ATTRIBUTE_ID ||
            option.info?.entrezGeneId === -10000
        );
    }

    @action.bound
    private applyColoringOption(option: ColoringMenuOmnibarOption) {
        this.selectedColoringOption = option;
    }

    // Fills the viewport below the panel grid, leaving the tab's bottom padding
    // and whatever the page reserves under it, so nothing starts off screen.
    @computed get plotHeight(): number {
        const viewportHeight = this.windowHeight;
        const bottomPadding = 24 + (this.props.bottomReserve ?? 0);
        const contentTop = this.props.panelGridTop ?? 300;
        // 4 panels lay out as a 2x2 grid (see EmbeddingsTab.tsx).
        const rowCount = this.props.panelCount === 4 ? 2 : 1;
        const rowGap = 12;

        const availableHeight =
            viewportHeight -
            contentTop -
            bottomPadding -
            (rowCount - 1) * rowGap;
        const calculatedHeight = availableHeight / rowCount;
        const minHeight = rowCount > 1 ? 300 : 500;
        return Math.max(minHeight, calculatedHeight);
    }

    @computed get mutationDataExists(): boolean {
        return !!this.store.plotsTabStore.annotatedMutationCache;
    }

    @computed get cnaDataExists(): boolean {
        return !!this.store.plotsTabStore.annotatedCnaCache;
    }

    @computed get svDataExists(): boolean {
        return !!this.store.plotsTabStore.structuralVariantCache;
    }

    @computed get embeddingScope(): EmbeddingScope {
        return {
            studyIds: this.currentStudyIds,
            hasFeatureFlag: this.store.appStore.featureFlagStore.has(
                FeatureFlagEnum.EMBEDDINGS
            ),
        };
    }

    @computed get allEmbeddingOptions(): EmbeddingDataOption[] {
        return getLoadedEmbeddingOptions(this.embeddingScope);
    }

    @computed get currentStudyIds(): string[] {
        return this.store.queriedPhysicalStudyIds.result || [];
    }

    @computed get embeddingOptions(): EmbeddingDataOption[] {
        if (this.currentStudyIds.length === 0) {
            return [];
        }

        return this.allEmbeddingOptions.filter(option =>
            this.currentStudyIds.some(studyId =>
                option.data.studyIds.includes(studyId)
            )
        );
    }

    @computed get isEmbeddingDataLoading(): boolean {
        return isAnyEmbeddingPending(this.embeddingScope);
    }

    /**
     * Scoped to the study the map belongs to, so other studies get no hint.
     * The study is checked first: observing the loader's status is what
     * starts its fetch, and an unrelated study view should not request a map
     * that only the MSK portal serves.
     */
    @computed get isTargetRnaEmbeddingUnreachable(): boolean {
        return (
            this.currentStudyIds.includes(MSKTARGET_STUDY_ID) &&
            msktargetMpathTsneData.isError
        );
    }

    @computed get hasEmbeddingSupport(): boolean {
        return this.embeddingOptions.length > 0;
    }

    @computed get selectedEmbedding(): EmbeddingDataOption | null {
        const availableOption = this.embeddingOptions.find(
            option => option.value === this.selectedEmbeddingValue
        );

        if (!availableOption && this.embeddingOptions.length > 0) {
            return this.embeddingOptions[0];
        }

        return availableOption || null;
    }

    @computed get reactSelectEmbeddingOptions() {
        return this.embeddingOptions.map(option => ({
            value: option.value,
            label: option.label,
        }));
    }

    @computed get selectedReactSelectOption() {
        const selected = this.selectedEmbedding;
        return selected
            ? { value: selected.value, label: selected.label }
            : null;
    }

    readonly molecularDataForColoring = remoteData({
        await: () => {
            const toAwait: any[] = [];

            const entrezGeneId = this.selectedEntrezGeneId;
            if (entrezGeneId) {
                const queries = [{ entrezGeneId }];
                const driverAnnotationsReady = this.driverAnnotationsEnabled;

                // Wait for OncoKB/Hotspots first, or annotatedMutationCache uses stale driver annotations.
                if (
                    driverAnnotationsReady &&
                    this.store.driverAnnotationSettings
                ) {
                    if (this.store.driverAnnotationSettings.oncoKb) {
                        toAwait.push(
                            this.store.plotsTabStore
                                .oncoKbMutationAnnotationForOncoprint
                        );
                    }
                    if (this.store.driverAnnotationSettings.hotspots) {
                        toAwait.push(
                            this.store.plotsTabStore.isHotspotForOncoprint
                        );
                    }
                    toAwait.push(
                        this.store.plotsTabStore.getMutationPutativeDriverInfo
                    );
                }

                if (
                    this.mutationTypeEnabled &&
                    this.store.plotsTabStore.annotatedMutationCache
                ) {
                    toAwait.push(
                        ...this.store.plotsTabStore.annotatedMutationCache.getAll(
                            queries
                        )
                    );
                }
                if (
                    this.copyNumberEnabled &&
                    this.store.plotsTabStore.annotatedCnaCache
                ) {
                    toAwait.push(
                        ...this.store.plotsTabStore.annotatedCnaCache.getAll(
                            queries
                        )
                    );
                }
                if (
                    this.structuralVariantEnabled &&
                    this.store.plotsTabStore.structuralVariantCache
                ) {
                    toAwait.push(
                        ...this.store.plotsTabStore.structuralVariantCache.getAll(
                            queries
                        )
                    );
                }
                if (this.mrnaEnabled && this.mrnaMolecularProfileId) {
                    toAwait.push(
                        this.store.plotsTabStore.numericGeneMolecularDataCache.get(
                            {
                                entrezGeneId,
                                molecularProfileId: this.mrnaMolecularProfileId,
                            }
                        )
                    );
                }
            }

            return toAwait;
        },
        invoke: () => Promise.resolve(true),
    });

    // Cached so the sample-counts reaction doesn't rebuild a 50k array and
    // Set every time its tracking function re-runs.
    @computed private get cohortCount(): number {
        const allSamples = this.store.samples.result || [];
        // Same unit as the embedding, so comparable to totalSampleCount.
        return this.selectedEmbedding?.data.embedding_type === 'patients'
            ? new Set(allSamples.map(s => s.patientId)).size
            : allSamples.length;
    }

    // The study view keeps hidden tabs mounted (unmountOnHide={false}), so
    // without this gate every study-view selection would rebuild the whole
    // ~50k-point pipeline for a tab nobody is looking at.
    @computed private get isTabActive(): boolean {
        // Cast: StudyViewPageTabKey has no EMBEDDINGS, same as StudyViewPage.
        return (
            (this.store.currentTab as string) ===
            StudyViewPageTabKeyEnum.EMBEDDINGS
        );
    }

    // undefined for clinical attributes, "Cancer Type" (-3) and "None" (-10000).
    @computed get selectedEntrezGeneId(): number | undefined {
        const id = this.selectedColoringOption?.info?.entrezGeneId;
        if (!id || id === -3 || id === -10000) {
            return undefined;
        }
        return id;
    }

    // Restricted to studies on screen, so another study's profile is never queried.
    @computed get mrnaMolecularProfileId(): string | undefined {
        if (!this.store.molecularProfiles.isComplete) {
            return undefined;
        }
        const studyIds = new Set(this.currentStudyIds);
        const profile = this.store.molecularProfiles.result!.find(
            p =>
                p.molecularAlterationType === 'MRNA_EXPRESSION' &&
                studyIds.has(p.studyId)
        );
        return profile?.molecularProfileId;
    }

    @computed get mrnaDataExists(): boolean {
        return !!this.mrnaMolecularProfileId;
    }

    @computed get isColoringByExpression(): boolean {
        return (
            this.mrnaEnabled &&
            !!this.selectedEntrezGeneId &&
            !!this.mrnaMolecularProfileId
        );
    }

    // Expression per `studyId:sampleId`, log2(x+1) when the profile has no negative
    // values: TPM spans orders of magnitude, so a few high samples would otherwise
    // flatten the scale. Profiles with negatives (z-scores) stay linear.
    @computed get expressionValues():
        | { valueBySampleKey: Map<string, number>; isLog: boolean }
        | undefined {
        if (!this.isColoringByExpression) {
            return undefined;
        }
        const entry = this.store.plotsTabStore.numericGeneMolecularDataCache.get(
            {
                entrezGeneId: this.selectedEntrezGeneId!,
                molecularProfileId: this.mrnaMolecularProfileId!,
            }
        );
        if (!entry.isComplete || !entry.result) {
            return undefined;
        }
        const data = entry.result.filter(
            d => d.value !== null && d.value !== undefined && !isNaN(d.value)
        );
        if (data.length === 0) {
            return undefined;
        }
        const isLog = data.every(d => d.value >= 0);
        const valueBySampleKey = new Map<string, number>();
        data.forEach(d =>
            valueBySampleKey.set(
                `${d.studyId}:${d.sampleId}`,
                isLog ? Math.log2(d.value + 1) : d.value
            )
        );
        return { valueBySampleKey, isLog };
    }

    @computed get expressionColoring(): ExpressionColoring | undefined {
        const expression = this.expressionValues;
        const colorFn = this.effectiveNumericalValueToColor;
        if (!expression || !colorFn) {
            return undefined;
        }
        const geneSymbol =
            this.genes.find(g => g.entrezGeneId === this.selectedEntrezGeneId)
                ?.hugoGeneSymbol || 'Expression';
        return {
            valueBySampleKey: expression.valueBySampleKey,
            colorFn,
            label: `${geneSymbol} expression${
                expression.isLog ? ' (log2)' : ''
            }`,
        };
    }

    @computed get rawPlotData(): EmbeddingPlotPoint[] {
        if (!this.isTabActive) {
            return [];
        }
        if (!this.store.samples.isComplete || !this.selectedEmbedding?.data) {
            return [];
        }

        const isColoringByGene = this.selectedEntrezGeneId !== undefined;

        // Only depend on driverAnnotationSettings when coloring by gene, or every panel recomputes on any other panel's gene toggle.
        if (isColoringByGene) {
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const _ = this.driverAnnotationsEnabled;
        }

        if (
            isColoringByGene &&
            (this.mutationTypeEnabled ||
                this.copyNumberEnabled ||
                this.structuralVariantEnabled ||
                this.mrnaEnabled)
        ) {
            if (!this.molecularDataForColoring.isComplete) {
                return [];
            }
        }

        // Embedding data fields don't use the clinical data cache.
        if (
            this.selectedColoringOption?.info?.clinicalAttribute &&
            !this.selectedColoringOption.info.clinicalAttribute.clinicalAttributeId.startsWith(
                EMBEDDING_DATA_PREFIX
            )
        ) {
            const clinicalDataCacheEntry = this.store.clinicalDataCache.unfilteredClinicalDataCache.get(
                this.selectedColoringOption.info.clinicalAttribute
            );
            if (!clinicalDataCacheEntry?.isComplete) {
                return [];
            }
        }

        return makeEmbeddingScatterPlotData(
            this.selectedEmbedding.data,
            this.store,
            this.selectedColoringOption,
            this.mutationTypeEnabled,
            this.copyNumberEnabled,
            this.structuralVariantEnabled,
            this.gradientOverride
                ? this.effectiveNumericalValueToColor
                : undefined,
            this.expressionColoring
        );
    }

    @computed get hasLocalSelection(): boolean {
        return (
            this.categoryVisibility.hidden.size > 0 ||
            this.selectedCategories.size > 0 ||
            this.lassoSelectedKeys !== null
        );
    }

    // By identity, not category name: a differently-colored panel still
    // matches the same samples.
    private collectKeysByLabel(
        matches: (label: string) => boolean
    ): Set<string> {
        const keys = new Set<string>();
        this.rawPlotData.forEach(point => {
            const key = point.sampleId || point.patientId;
            if (key && matches(point.displayLabel || '')) {
                keys.add(key);
            }
        });
        return keys;
    }

    @computed private get hiddenCategoryKeys(): Set<string> {
        if (this.categoryVisibility.hidden.size === 0) {
            return new Set<string>();
        }
        return this.collectKeysByLabel(label =>
            this.categoryVisibility.hidden.has(label)
        );
    }

    // Everything outside the selected categories - the same kind of remainder a lasso leaves.
    @computed private get categoryExcludedKeys(): Set<string> {
        if (this.selectedCategories.size === 0) {
            return new Set<string>();
        }
        return this.collectKeysByLabel(
            label => !this.selectedCategories.has(label)
        );
    }

    @computed private get lassoExcludedKeys(): Set<string> {
        const lassoKeys = this.lassoSelectedKeys;
        if (lassoKeys === null) {
            return new Set<string>();
        }

        const keys = new Set<string>();
        this.rawPlotData.forEach(point => {
            const key = point.sampleId || point.patientId;
            if (key && !lassoKeys.has(key)) {
                keys.add(key);
            }
        });
        return keys;
    }

    // Filter mode doesn't need to tell category and lasso exclusions apart - both are just removed.
    @computed private get localSelectionExcludedKeys(): Set<string> {
        if (
            this.categoryExcludedKeys.size === 0 &&
            this.lassoExcludedKeys.size === 0
        ) {
            return new Set<string>();
        }
        const keys = new Set<string>(this.categoryExcludedKeys);
        this.lassoExcludedKeys.forEach(key => keys.add(key));
        return keys;
    }

    // Treated like a local selection's remainder, so the shared
    // highlight/filter toggle governs the page-wide selection too.
    @computed private get storeExcludedKeys(): Set<string> {
        const isInPageSelection = this.pageSelectionMatcher;
        if (!isInPageSelection) {
            return new Set<string>();
        }
        const keys = new Set<string>();
        this.rawPlotData.forEach(point => {
            if (point.isInCohort === false || isInPageSelection(point)) {
                return;
            }
            const key = point.sampleId || point.patientId;
            if (key) {
                keys.add(key);
            }
        });
        return keys;
    }

    /**
     * Whether a point is in the cohort the page's own filters leave, or
     * undefined while there is no such cohort to test against. A sample map
     * matches by sample: another sample of a selected patient, such as one
     * of a cancer type the page filtered out, is not in the selection.
     */
    @computed private get pageSelectionMatcher():
        | ((point: EmbeddingPlotPoint) => boolean)
        | undefined {
        if (!this.isTabActive) {
            return undefined;
        }
        if (this.selectedEmbedding?.data.embedding_type === 'samples') {
            const selectedSamples = this.store.selectedSamples?.result;
            if (!selectedSamples || selectedSamples.length === 0) {
                return undefined;
            }
            const keys = new Set(selectedSamples.map(s => s.uniqueSampleKey));
            return point =>
                !!point.uniqueSampleKey && keys.has(point.uniqueSampleKey);
        }
        const selectedPatients = this.store.selectedPatients;
        if (!selectedPatients || selectedPatients.length === 0) {
            return undefined;
        }
        const keys = new Set(
            selectedPatients.map(p => `${p.studyId}:${p.patientId}`)
        );
        return point =>
            !!point.patientId &&
            keys.has(`${point.studyId}:${point.patientId}`);
    }

    // Everything left out by any active selection, local or page-wide.
    @computed private get excludedKeys(): Set<string> {
        if (this.storeExcludedKeys.size === 0) {
            return this.localSelectionExcludedKeys;
        }
        const keys = new Set<string>(this.localSelectionExcludedKeys);
        this.storeExcludedKeys.forEach(key => keys.add(key));
        return keys;
    }

    // MobX tracks props as one value, so a computed reading them directly is
    // rebuilt on every parent render. The tab renders from these computeds, so
    // that would loop; these two pass on only a change of their own value.
    @computed private get selectionEffect(): 'filter' | 'highlight' {
        return this.props.selectionEffect;
    }

    @computed private get hasOtherPanels(): boolean {
        return this.props.panelCount > 1;
    }

    // Removed in every panel, whichever mode selections are in.
    @computed get ownHiddenSampleKeys(): Set<string> {
        return new Set<string>(this.hiddenCategoryKeys);
    }

    @computed private get deemphasizedKeys(): Set<string> {
        if (this.selectionEffect !== 'highlight') {
            return new Set<string>();
        }
        if (!this.hasOtherPanels || this.excludedSampleKeysMirror.size === 0) {
            return this.excludedKeys;
        }
        const keys = new Set<string>(this.excludedKeys);
        this.excludedSampleKeysMirror.forEach(key => keys.add(key));
        return keys;
    }

    // Shared by plotData/categoryCounts/categoryColors so all three agree
    // on what is dimmed.
    // Which selection each point belongs to, so the map can tell them apart.
    // A point in two selections takes the colour of the later one, matching
    // the order the chips are read in.
    @computed private get selectionColorByKey(): Map<string, string> {
        return this.selections.colorByKey;
    }

    @computed private get dimmedPlotData(): EmbeddingPlotPoint[] {
        const deemphasizedKeys = this.deemphasizedKeys;
        const selectionColors = this.selectionColorByKey;
        if (deemphasizedKeys.size === 0 && selectionColors.size === 0) {
            return this.rawPlotData;
        }

        // Keeps its own color and category, and just recedes or gains an
        // outline in its selection's colour.
        return this.rawPlotData.map(point => {
            if (point.isInCohort === false) {
                return point;
            }
            const key = point.sampleId || point.patientId;
            if (!key) {
                return point;
            }
            const selectionColor = selectionColors.get(key);
            if (deemphasizedKeys.has(key)) {
                return { ...point, isDeemphasized: true };
            }
            return selectionColor ? { ...point, selectionColor } : point;
        });
    }

    // From the whole embedding rather than plotData, so hiding categories or
    // out-of-cohort samples leaves the remaining points' size unchanged.
    @computed get pointScale(): number {
        const points = this.selectedEmbedding?.data.data ?? [];
        return (
            calculatePointScale(points) *
            calculateSparseMapPointFactor(points.length)
        );
    }

    // Divides out the sparse-map factor so out-of-cohort backdrop points keep
    // their size while sample points shrink.
    @computed get contextPointBoost(): number {
        const pointCount = this.selectedEmbedding?.data.data.length ?? 0;
        return (
            calculateContextPointBoost(pointCount) /
            calculateSparseMapPointFactor(pointCount)
        );
    }

    @computed get plotData(): EmbeddingPlotPoint[] {
        const processedData = this.dimmedPlotData;
        if (processedData.length === 0) {
            return [];
        }
        const isFilterMode = this.selectionEffect === 'filter';
        const pageFilteredKeys = isFilterMode
            ? this.storeExcludedKeys
            : new Set<string>();
        const selectionFilteredKeys =
            isFilterMode && this.hasOtherPanels
                ? this.excludedSampleKeysMirror
                : new Set<string>();
        const ownSelectionFilteredKeys = isFilterMode
            ? this.localSelectionExcludedKeys
            : new Set<string>();

        // hiddenSampleKeys hides categories in both modes; selection exclusions remove points in filter mode.
        return processedData.filter(point => {
            const label = point.displayLabel || '';
            const key = point.sampleId || point.patientId || '';
            return (
                !this.hiddenSampleKeysMirror.has(key) &&
                !selectionFilteredKeys.has(key) &&
                !ownSelectionFilteredKeys.has(key) &&
                !pageFilteredKeys.has(key) &&
                !this.hiddenQcCategoriesMirror.has(label)
            );
        });
    }

    // The "in selection" half of the legend's "in selection / total".
    // Highlight mode leaves the remainder in plotData, so dimmed points
    // have to be skipped for the count to track the selection.
    @computed get visibleCategoryCounts(): Map<string, number> {
        const counts = new Map<string, number>();
        this.plotData.forEach(point => {
            if (point.isDeemphasized) {
                return;
            }
            const label = point.displayLabel || '';
            counts.set(label, (counts.get(label) || 0) + 1);
        });
        return counts;
    }

    // Same transform as plotData, but unfiltered - used for the legend's
    // raw/unfiltered totals.
    @computed get categoryCounts(): Map<string, number> {
        const counts = new Map<string, number>();
        this.dimmedPlotData.forEach(point => {
            const category = point.displayLabel || '';
            counts.set(category, (counts.get(category) || 0) + 1);
        });

        return counts;
    }

    @computed get categoryColors(): Map<
        string,
        { fillColor: string; strokeColor: string; hasStroke: boolean }
    > {
        const colors = new Map<
            string,
            { fillColor: string; strokeColor: string; hasStroke: boolean }
        >();
        this.dimmedPlotData.forEach(point => {
            if (
                point.displayLabel &&
                point.color &&
                !colors.has(point.displayLabel)
            ) {
                const isSpecialCategory =
                    point.displayLabel === 'Amplification' ||
                    point.displayLabel === 'Deep Deletion' ||
                    point.displayLabel === 'Structural Variant';

                colors.set(point.displayLabel, {
                    fillColor: point.color,
                    strokeColor: point.strokeColor || point.color,
                    hasStroke:
                        isSpecialCategory ||
                        !!(
                            point.strokeColor &&
                            point.strokeColor !== point.color
                        ),
                });
            }
        });

        return colors;
    }

    @computed get isNumericClinicalAttribute(): boolean {
        if (this.selectedColoringOption?.info?.clinicalAttribute) {
            return (
                this.selectedColoringOption.info.clinicalAttribute.datatype ===
                'NUMBER'
            );
        }
        return false;
    }

    // Continuous coloring of either kind; drives the gradient legend and editor.
    @computed get isNumericColoring(): boolean {
        return this.isNumericClinicalAttribute || this.isColoringByExpression;
    }

    @computed get numericalValueRange(): [number, number] | undefined {
        if (this.isColoringByExpression) {
            const values = this.numericalRawValues;
            if (!values || values.length === 0) {
                return undefined;
            }
            let min = Infinity;
            let max = -Infinity;
            for (const value of values) {
                min = Math.min(min, value);
                max = Math.max(max, value);
            }
            return [min, max];
        }
        if (
            this.selectedColoringOption?.info?.clinicalAttribute &&
            this.isNumericClinicalAttribute
        ) {
            const attrId = this.selectedColoringOption.info.clinicalAttribute
                .clinicalAttributeId;
            if (
                attrId.startsWith(EMBEDDING_DATA_PREFIX) &&
                this.selectedEmbedding?.data
            ) {
                const fieldName = attrId.substring(
                    EMBEDDING_DATA_PREFIX.length
                );
                const result = preComputeEmbeddingDataColors(
                    this.selectedEmbedding.data,
                    fieldName,
                    true
                );
                return result.numericalRange;
            }

            const clinicalDataCacheEntry = this.store.clinicalDataCache.unfilteredClinicalDataCache.get(
                this.selectedColoringOption.info.clinicalAttribute
            );

            if (
                clinicalDataCacheEntry.isComplete &&
                clinicalDataCacheEntry.result
            ) {
                return clinicalDataCacheEntry.result.numericalValueRange;
            }
        }
        return undefined;
    }

    @computed get numericalValueToColor(): ((x: number) => string) | undefined {
        if (this.isColoringByExpression) {
            const range = this.numericalValueRange;
            if (!range) {
                return undefined;
            }
            const [min, max] = range;
            const span = max - min || 1;
            return (x: number) => interpolateReds((x - min) / span);
        }
        if (
            this.selectedColoringOption?.info?.clinicalAttribute &&
            this.isNumericClinicalAttribute
        ) {
            const attrId = this.selectedColoringOption.info.clinicalAttribute
                .clinicalAttributeId;
            if (
                attrId.startsWith(EMBEDDING_DATA_PREFIX) &&
                this.selectedEmbedding?.data
            ) {
                const fieldName = attrId.substring(
                    EMBEDDING_DATA_PREFIX.length
                );
                const result = preComputeEmbeddingDataColors(
                    this.selectedEmbedding.data,
                    fieldName,
                    true
                );
                return result.numericalColorFn;
            }

            const clinicalDataCacheEntry = this.store.clinicalDataCache.unfilteredClinicalDataCache.get(
                this.selectedColoringOption.info.clinicalAttribute
            );

            if (
                clinicalDataCacheEntry.isComplete &&
                clinicalDataCacheEntry.result
            ) {
                return clinicalDataCacheEntry.result.numericalValueToColor;
            }
        }
        return undefined;
    }

    private static readonly HISTOGRAM_BIN_COUNT = 24;

    // Raw values for the current numeric coloring attribute - basis for the histogram and percentile clipping.
    @computed get numericalRawValues(): number[] | undefined {
        if (this.isColoringByExpression) {
            const expression = this.expressionValues;
            return expression
                ? Array.from(expression.valueBySampleKey.values())
                : undefined;
        }
        if (
            !this.selectedColoringOption?.info?.clinicalAttribute ||
            !this.isNumericClinicalAttribute
        ) {
            return undefined;
        }
        const attrId = this.selectedColoringOption.info.clinicalAttribute
            .clinicalAttributeId;
        const values: number[] = [];

        if (
            attrId.startsWith(EMBEDDING_DATA_PREFIX) &&
            this.selectedEmbedding?.data
        ) {
            const fieldName = attrId.substring(EMBEDDING_DATA_PREFIX.length);
            for (const point of this.selectedEmbedding.data.data) {
                const value = (point as any).data?.[fieldName];
                if (typeof value === 'number' && !isNaN(value)) {
                    values.push(value);
                }
            }
            return values;
        }

        const clinicalDataCacheEntry = this.store.clinicalDataCache.unfilteredClinicalDataCache.get(
            this.selectedColoringOption.info.clinicalAttribute
        );
        if (
            clinicalDataCacheEntry.isComplete &&
            clinicalDataCacheEntry.result
        ) {
            for (const d of clinicalDataCacheEntry.result
                .data as ClinicalData[]) {
                const value = parseFloat(d.value);
                if (!isNaN(value)) {
                    values.push(value);
                }
            }
            return values;
        }

        return undefined;
    }

    // Bins over viewRange (not the override's own min/max), so the histogram only rescales on a clip, not while dragging.
    @computed get numericalHistogramBins(): number[] | undefined {
        const values = this.numericalRawValues;
        const range = this.viewRange ?? this.numericalValueRange;
        if (!values || !range) {
            return undefined;
        }
        const [min, max] = range;
        const span = max - min || 1;
        const binCount = EmbeddingsPanel.HISTOGRAM_BIN_COUNT;
        const bins = new Array(binCount).fill(0);
        for (const value of values) {
            const idx = Math.max(
                0,
                Math.min(
                    binCount - 1,
                    Math.floor(((value - min) / span) * binCount)
                )
            );
            bins[idx]++;
        }
        return bins;
    }

    @computed get effectiveNumericalValueRange(): [number, number] | undefined {
        if (this.gradientOverride) {
            return [this.gradientOverride.min, this.gradientOverride.max];
        }
        return this.numericalValueRange;
    }

    @computed get effectiveNumericalValueToColor():
        | ((x: number) => string)
        | undefined {
        const override = this.gradientOverride;
        if (override) {
            return makeGradientColorFn(
                override.min,
                override.mid,
                override.max,
                getGradientStops(override)
            );
        }
        return this.numericalValueToColor;
    }

    @computed get visibleSampleCount(): number {
        let visibleCount = 0;
        this.plotData.forEach(point => {
            const category = point.displayLabel || '';
            if (
                category !== 'Sample not in this cohort' &&
                category !== 'Case not in this cohort'
            ) {
                visibleCount++;
            }
        });
        return visibleCount;
    }

    // The highlight-mode analogue of visibleSampleCount: highlighted points
    // are never removed from plotData.
    @computed get highlightedSampleCount(): number {
        let count = 0;
        this.plotData.forEach(point => {
            const category = point.displayLabel || '';
            if (
                point.isDeemphasized ||
                category === 'Sample not in this cohort' ||
                category === 'Case not in this cohort'
            ) {
                return;
            }
            count++;
        });
        return count;
    }

    @computed get totalSampleCount(): number {
        if (!this.categoryCounts) return 0;
        let total = 0;
        this.categoryCounts.forEach((count, category) => {
            // Used to construct the embedding but not part of this study.
            if (
                category !== 'Sample not in this cohort' &&
                category !== 'Case not in this cohort'
            ) {
                total += count;
            }
        });
        return total;
    }

    // This panel's own legend toggle state, not the cross-panel filter.
    @computed get visibleCategoryCount(): number {
        if (!this.categoryCounts) return 0;
        let visibleCount = 0;
        this.categoryCounts.forEach((count, category) => {
            if (
                !this.categoryVisibility.hidden.has(category) &&
                !this.hiddenQcCategoriesMirror.has(category)
            ) {
                visibleCount++;
            }
        });
        return visibleCount;
    }

    @computed get totalCategoryCount(): number {
        return this.categoryCounts?.size || 0;
    }

    @computed get shouldShowControls(): boolean {
        const hasUrlParams = (this.store as any).urlWrapper?.query?.[
            this.coloringParamName
        ]?.selectedOption;

        if (hasUrlParams && hasUrlParams.match(/^\d+_/)) {
            return this.genes.length > 0;
        }
        return true;
    }

    @computed get selectedPatientIds(): string[] {
        // Wasted work while the tab is hidden - see isTabActive.
        if (!this.isTabActive) {
            return [];
        }
        return this.store.selectedPatients?.map((p: any) => p.patientId) || [];
    }

    // Side effects live in the constructor's reaction, not here.
    @computed get driverAnnotationsEnabled(): boolean {
        if (this.store.driverAnnotationSettings) {
            return this.store.driverAnnotationSettings.driversAnnotated;
        }
        return false;
    }

    @action.bound
    private enableDriverAnnotations() {
        if (this.store.driverAnnotationSettings) {
            this.store.driverAnnotationSettings.oncoKb = true;
            this.store.driverAnnotationSettings.hotspots = true;
            this.store.driverAnnotationSettings.customBinary = true;
            this.store.driverAnnotationSettings.includeDriver = true;
            this.store.driverAnnotationSettings.includeVUS = true;
        }
    }

    @computed get isLoading(): boolean {
        if (isAnyEmbeddingPending(this.embeddingScope)) {
            return true;
        }

        if (
            !this.store.samples.isComplete ||
            // Absent on a page whose map is not filtered by a cohort, where
            // there is nothing to wait for.
            this.store.selectedSamples?.isComplete === false
        ) {
            return true;
        }

        if (
            this.selectedColoringOption?.info?.clinicalAttribute &&
            !this.selectedColoringOption.info.clinicalAttribute.clinicalAttributeId.startsWith(
                EMBEDDING_DATA_PREFIX
            )
        ) {
            const cacheEntry = this.store.clinicalDataCache.unfilteredClinicalDataCache.get(
                this.selectedColoringOption.info.clinicalAttribute
            );
            // Pending rather than not-complete: a fetch the API refused is
            // never going to complete, and the map it would have coloured is
            // worth more than a spinner that never stops.
            if (cacheEntry.isPending) {
                return true;
            }
        }

        if (
            this.selectedEntrezGeneId !== undefined &&
            (this.mutationTypeEnabled ||
                this.copyNumberEnabled ||
                this.structuralVariantEnabled ||
                this.mrnaEnabled) &&
            this.molecularDataForColoring.isPending
        ) {
            return true;
        }

        return false;
    }

    @action.bound
    private onColoringSelectionChange(option?: ColoringMenuOmnibarOption) {
        this.selectedColoringOption = option;
        this.gradientOverride = undefined;
        this.viewRange = undefined;
        // Labels from the old coloring's category space - a lasso selection stays identity-based and valid, so it's untouched.
        this.categoryVisibility.reset();
        this.selectedCategories = new Set();
        this.syncColoringSelectionToURL(option);
    }

    @action.bound
    private onGradientOverrideChange(override: GradientOverride) {
        this.gradientOverride = override;
    }

    @action.bound
    private onGradientOverrideReset() {
        this.gradientOverride = undefined;
        this.viewRange = undefined;
    }

    private get alterationTogglesForURL() {
        const flag = (enabled: boolean) => (enabled ? 'true' : 'false');
        return {
            colorByMutationType: flag(this.mutationTypeEnabled),
            colorByCopyNumber: flag(this.copyNumberEnabled),
            colorBySv: flag(this.structuralVariantEnabled),
            colorByMrna: flag(this.mrnaEnabled),
        };
    }

    /** Restores the alteration toggles a URL's colouring was saved with. */
    private restoreAlterationTogglesFromURL() {
        const selection = (this.store as any).urlWrapper?.query?.[
            this.coloringParamName
        ];
        const read = (value: string | undefined, current: boolean) =>
            value === 'true' ? true : value === 'false' ? false : current;
        this.mutationTypeEnabled = read(
            selection?.colorByMutationType,
            this.mutationTypeEnabled
        );
        this.copyNumberEnabled = read(
            selection?.colorByCopyNumber,
            this.copyNumberEnabled
        );
        this.structuralVariantEnabled = read(
            selection?.colorBySv,
            this.structuralVariantEnabled
        );
        this.mrnaEnabled = read(selection?.colorByMrna, this.mrnaEnabled);
    }

    private syncColoringSelectionToURL(option?: ColoringMenuOmnibarOption) {
        const urlWrapper = (this.store as any).urlWrapper;
        if (!urlWrapper) {
            return;
        }

        try {
            if (
                option?.info?.entrezGeneId &&
                option.info.entrezGeneId !== -10000 &&
                option.info.entrezGeneId !== -3
            ) {
                const selectedOption = `${option.info.entrezGeneId}_undefined`;

                urlWrapper.updateURL({
                    [this.coloringParamName]: {
                        selectedOption: selectedOption,
                        ...this.alterationTogglesForURL,
                    },
                });
            } else if (option?.info?.clinicalAttribute) {
                // Matches PlotsTab's encoding.
                const clinicalInfo = {
                    clinicalAttributeId:
                        option.info.clinicalAttribute.clinicalAttributeId,
                    patientAttribute:
                        option.info.clinicalAttribute.patientAttribute || false,
                    studyId: this.currentStudyIds[0] || '',
                };
                const selectedOption = `undefined_${JSON.stringify(
                    clinicalInfo
                )}`;

                urlWrapper.updateURL({
                    [this.coloringParamName]: {
                        selectedOption: selectedOption,
                        ...this.alterationTogglesForURL,
                    },
                });
            } else {
                urlWrapper.updateURL({
                    [this.coloringParamName]: undefined,
                });
            }
        } catch (e) {
            // Ignore.
        }
    }

    @action.bound
    private onClipToPercentile(lowPercentile: number, highPercentile: number) {
        const values = this.numericalRawValues;
        const autoRange = this.numericalValueRange;
        if (!values || values.length === 0 || !autoRange) {
            return;
        }
        const range = pickPercentileRange(
            values,
            lowPercentile,
            highPercentile
        );
        if (!range) {
            return;
        }
        const [min, max] = range;
        const { lowColor, highColor } = seedLowHighColors(
            this.gradientOverride,
            this.numericalValueToColor,
            autoRange[0],
            autoRange[1]
        );
        this.gradientOverride = {
            min,
            max,
            mid: (min + max) / 2,
            lowColor,
            highColor,
            scaleName: this.gradientOverride?.scaleName,
        };
        // Rebase the ruler to the clipped window so the handles get full drag precision within it.
        this.viewRange = [min, max];
    }

    // Expression is continuous and the alteration colorings categorical, so they
    // can't be blended: turning one kind on turns the other off.
    @action.bound
    private onMutationTypeToggle(enabled: boolean) {
        this.mutationTypeEnabled = enabled;
        if (enabled) {
            this.setMrnaEnabled(false);
        }
        this.syncColoringSelectionToURL(this.selectedColoringOption);
    }

    @action.bound
    private onCopyNumberToggle(enabled: boolean) {
        this.copyNumberEnabled = enabled;
        if (enabled) {
            this.setMrnaEnabled(false);
        }
        this.syncColoringSelectionToURL(this.selectedColoringOption);
    }

    @action.bound
    private onStructuralVariantToggle(enabled: boolean) {
        this.structuralVariantEnabled = enabled;
        if (enabled) {
            this.setMrnaEnabled(false);
        }
        this.syncColoringSelectionToURL(this.selectedColoringOption);
    }

    @action.bound
    private onMrnaToggle(enabled: boolean) {
        this.setMrnaEnabled(enabled);
        if (enabled) {
            this.mutationTypeEnabled = false;
            this.copyNumberEnabled = false;
            this.structuralVariantEnabled = false;
        }
        this.syncColoringSelectionToURL(this.selectedColoringOption);
    }

    // The gradient override is in the old scale's units, so it can't carry over.
    private setMrnaEnabled(enabled: boolean) {
        if (this.mrnaEnabled !== enabled) {
            this.mrnaEnabled = enabled;
            this.gradientOverride = undefined;
            this.viewRange = undefined;
        }
    }

    // Public - called via ref from EmbeddingsTab's status bar dropdown.
    @action.bound
    onEmbeddingChange(selectedOption: { value: string; label: string } | null) {
        if (selectedOption) {
            const embeddingOption = this.embeddingOptions.find(
                option => option.value === selectedOption.value
            );
            if (embeddingOption) {
                this.selectedEmbeddingValue = selectedOption.value;
                this.centerView();
                this.viewStateInitialized = this.plotData.length > 0;

                const urlWrapper = (this.store as any).urlWrapper;
                if (urlWrapper) {
                    urlWrapper.updateURL({
                        [this.mapParamName]: selectedOption.value,
                    });
                }
                if (this.props.isMapLocked) {
                    this.props.onSharedMapChange(selectedOption.value);
                }
            }
        }
    }

    @action.bound
    private centerView() {
        this.viewport.centerOn(
            this.plotData as EmbeddingPoint[],
            this.canvasSize
        );
    }

    private canvasSize?: { width: number; height: number };

    // Refits on resize until the user pans or zooms; the first view may also
    // have been framed before the canvas was measured.
    @action.bound
    private onCanvasResize(canvas: { width: number; height: number }) {
        this.canvasSize = canvas;
        if (this.viewStateInitialized && this.viewport.isFitted) {
            this.centerView();
        }
    }

    @action.bound
    private pinPoint(point: EmbeddingPoint) {
        this.tooltipDataRequested = true;
        this.genesRequested = true;
        this.pinnedPoint = point;
    }

    @action.bound
    private unpinPoint() {
        this.pinnedPoint = null;
    }

    @action.bound
    private onLegendCollapsedChange(collapsed: boolean) {
        this.legendCollapsed = collapsed;

        const urlWrapper = (this.store as any).urlWrapper;
        if (urlWrapper) {
            urlWrapper.updateURL({
                [this.legendCollapsedParamName]: collapsed ? 'true' : undefined,
            });
        }
    }

    @action.bound
    private toggleCategorySelected(category: string) {
        const next = new Set(this.selectedCategories);
        if (next.has(category)) {
            next.delete(category);
        } else {
            next.add(category);
        }
        this.selectedCategories = next;
    }

    @action.bound
    private toggleAllCategories() {
        this.categoryVisibility.toggleAll(this.categoryCounts?.keys() ?? []);
    }

    // The in-cohort points left by every panel's local selection.
    @computed get locallySelectedPoints(): EmbeddingPlotPoint[] {
        if (this.plotData.length === 0 || !this.selectedEmbedding) {
            return [];
        }
        const ownExcluded = this.localSelectionExcludedKeys;
        const sharedExcluded = this.hasOtherPanels
            ? this.excludedSampleKeysMirror
            : undefined;
        return this.plotData.filter(p => {
            if (p.isInCohort === false) {
                return false;
            }
            const key = p.sampleId || p.patientId;
            if (!key) {
                return true;
            }
            return !ownExcluded.has(key) && !sharedExcluded?.has(key);
        });
    }

    /** The page's own sample records for a set of plotted points. */
    private samplesForPoints(points: EmbeddingPlotPoint[]): Sample[] {
        if (points.length === 0 || !this.selectedEmbedding) {
            return [];
        }
        // Only the samples the page's filters leave: a patient map's point
        // stands for all of a patient's samples, filtered out ones included.
        const allSamples =
            this.store.selectedSamples?.result ||
            this.store.samples.result ||
            [];
        if (this.selectedEmbedding.data.embedding_type === 'samples') {
            // By uniqueSampleKey, not sampleId: an id is only unique within
            // a study, so matching on it alone pulls in same-named samples
            // from the other studies in the cohort.
            const selectedSampleKeys = new Set(
                points.map(p => p.uniqueSampleKey).filter(Boolean)
            );
            return allSamples.filter(sample =>
                selectedSampleKeys.has(sample.uniqueSampleKey)
            );
        }
        const selectedPatientSet = new Set(
            points.map(p => p.patientId).filter(Boolean)
        );
        return allSamples.filter(sample =>
            selectedPatientSet.has(sample.patientId)
        );
    }

    /** The selection as the page's own sample records, for whoever acts on it. */
    @computed get locallySelectedSamples(): Sample[] {
        return this.samplesForPoints(this.locallySelectedPoints);
    }

    private pointsInSelection(selection: MapSelection): EmbeddingPlotPoint[] {
        return this.rawPlotData.filter(p => {
            const key = p.sampleId || p.patientId;
            return !!key && selection.keys.has(key);
        });
    }

    @observable private isComparingSelections = false;

    // Fetching what a tooltip or the gene menu needs costs a pass over the
    // whole map, so it waits until something asks for it. See
    // tooltipClinicalAttributeValueMaps and genes.
    @observable private tooltipDataRequested = false;
    @observable private genesRequested = false;

    @action.bound
    requestTooltipData() {
        this.tooltipDataRequested = true;
    }

    @action.bound
    requestGenes() {
        this.genesRequested = true;
    }

    /**
     * Opens the selections side by side in group comparison.
     *
     * Each becomes a group of its own, named and coloured as its chip is, so
     * the neighbourhoods picked on the map are what the comparison contrasts.
     */
    @action.bound
    compareSelections() {
        if (this.selections.length < 2 || this.isComparingSelections) {
            return;
        }
        const origin = this.store.queriedPhysicalStudyIds.result || [];
        const groups = this.selections.all.map(selection =>
            getGroupParameters(
                selection.name,
                this.samplesForPoints(this.pointsInSelection(selection)).map(
                    sample =>
                        ({
                            studyId: sample.studyId,
                            sampleId: sample.sampleId,
                        } as SampleIdentifier)
                ),
                origin,
                selection.color
            )
        );
        if (groups.some(group => group.studies.length === 0)) {
            return;
        }
        this.isComparingSelections = true;
        // Opened up front: a window opened after the await is a popup the
        // browser blocks, since the click is no longer what opened it.
        const comparisonWindow = window.open('', '_blank');
        comparisonClient
            .addComparisonSession({
                groups,
                origin,
                clinicalAttributeName: this.selectedEmbedding?.label,
            })
            .then(({ id }) => {
                const url = getComparisonUrl({ comparisonId: id });
                if (comparisonWindow) {
                    comparisonWindow.location.href = url;
                } else {
                    window.location.href = url;
                }
            })
            .catch(() => comparisonWindow?.close())
            .then(() =>
                runInAction(() => {
                    this.isComparingSelections = false;
                })
            );
    }

    // Called via ref from "Make Global". Returns whether a selection was actually applied, so a no-op doesn't discard local filters.
    @action.bound
    applyFilterGlobally(): boolean {
        if (!this.store.updateCustomSelect) {
            return false;
        }
        if (
            this.locallySelectedPoints.length === 0 ||
            !this.selectedEmbedding
        ) {
            return false;
        }

        const samplesForSelection = this.locallySelectedSamples;
        if (samplesForSelection.length === 0) {
            return false;
        }
        const embeddingType = this.selectedEmbedding.data.embedding_type;

        if (embeddingType === 'samples') {
            const customChartData = {
                origin: [this.selectedEmbedding.label],
                displayName: `${this.selectedEmbedding.label} Sample Selection`,
                description: `Samples selected from ${this.selectedEmbedding.label} embedding`,
                datatype: 'STRING',
                patientAttribute: false,
                priority: 1,
                data: samplesForSelection.map(sample => ({
                    studyId: sample.studyId,
                    patientId: sample.patientId,
                    sampleId: sample.sampleId,
                    value: 'Selected',
                })),
            };

            this.store.updateCustomSelect!(customChartData);
        } else {
            const customChartData = {
                origin: [this.selectedEmbedding.label],
                displayName: `${this.selectedEmbedding.label} Patient Selection`,
                description: `Patients selected from ${this.selectedEmbedding.label} embedding`,
                datatype: 'STRING',
                patientAttribute: true,
                priority: 1,
                data: samplesForSelection.map(sample => ({
                    studyId: sample.studyId,
                    patientId: sample.patientId,
                    sampleId: sample.sampleId,
                    value: 'Selected',
                })),
            };

            this.store.updateCustomSelect!(customChartData);
        }
        return true;
    }

    // Each draw adds a selection of its own, so several can be held at once
    // and compared. Their union is the local filter.
    @action.bound
    private handlePointSelection(
        selectedPoints: any[],
        path?: Array<{ x: number; y: number }>
    ) {
        if (!selectedPoints || selectedPoints.length === 0) {
            return;
        }
        const keys = new Set<string>();
        selectedPoints.forEach(p => {
            // Backdrop points from outside the cohort are pickable but have
            // no sample behind them here, so they would inflate the count
            // against what a comparison or a filter could ever contain.
            if (p.isInCohort === false) {
                return;
            }
            const key = p.sampleId || p.patientId;
            // Points the page's filters leave out stay pickable in highlight
            // mode, but a comparison or filter must not pick them up.
            if (key && !this.storeExcludedKeys.has(key)) {
                keys.add(key);
            }
        });
        if (keys.size === 0) {
            return;
        }
        this.selections.add(keys, path);
    }

    @action.bound
    clearSelections() {
        this.selections.clear();
    }

    @action.bound
    removeSelection(id: number) {
        this.selections.remove(id);
    }

    @action.bound
    renameSelection(id: number, name: string) {
        this.selections.rename(id, name);
    }

    /** What the chips beside the map show. */
    @computed get selectionSummaries(): MapSelectionSummary[] {
        return this.selections.summaries;
    }

    // Plain method, not @computed: renderControls' callback reads props
    // and store values a cached computed wouldn't reliably see change.
    private renderPlotComponent(): JSX.Element {
        if (this.isLoading) {
            return (
                <div
                    style={{
                        width: '100%',
                        height: `${this.plotHeight}px`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <LoadingIndicator
                        isLoading={true}
                        center={true}
                        size={'big'}
                    />
                </div>
            );
        }

        if (!this.selectedEmbedding) {
            return (
                <div
                    style={{
                        width: '100%',
                        height: `${this.plotHeight}px`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <p>No embedding selected</p>
                </div>
            );
        }

        const patientData = this.plotData;
        // Read here, in the panel's tracked render, rather than inside
        // renderControls: that callback runs in the visualization's render,
        // which MobX doesn't track, so values arriving after mount would never
        // trigger a re-render.
        const suggestedGenes = this.geneColoringSuggestions;
        const pinnedColoringOptions = this.pinnedColoringOptions;
        const mrnaDataExists = this.mrnaDataExists;
        const isComparingSelections = this.isComparingSelections;

        const visualizationProps = {
            data: patientData,
            pointScale: this.pointScale,
            contextPointBoost: this.contextPointBoost,
            title: `${this.selectedEmbedding.label} Embedding - ${this.selectedEmbedding.data.title}`,
            // No Y-axis label - it overlapped the panel controls.
            xAxisLabel: this.selectedEmbedding.label,
            height: this.plotHeight,
            showLegend: true,
            filename: `${this.selectedEmbedding.value}_embedding`,
            renderOverlay: this.props.renderOverlay,
            overlayEmbedding: this.selectedEmbedding?.data,
            viewState: this.viewport.current,
            onViewStateChange: this.viewport.set,
            onCanvasResize: this.onCanvasResize,
            onPointSelection: this.handlePointSelection,
            selectionOutlines: this.selections.outlines,
            selectionCount: this.selections.length,
            selectedPatientIds: this.selectedPatientIds,
            embeddingType: this.selectedEmbedding.data.embedding_type,
            categoryCounts: this.categoryCounts,
            visibleCategoryCounts: this.visibleCategoryCounts,
            categoryColors: this.categoryColors,
            hiddenCategories: this.categoryVisibility.hidden,
            onToggleCategoryVisibility: this.categoryVisibility.toggle,
            selectedCategories: this.selectedCategories,
            onToggleCategorySelected: this.toggleCategorySelected,
            onToggleAllCategories: this.toggleAllCategories,
            hiddenQcCategories: this.props.hiddenQcCategories,
            onToggleQcCategoryVisibility: this.props
                .onToggleQcCategoryVisibility,
            showLegendHeaderAndConfiguration: this.props.panelIndex === 1,
            isFilterActive:
                this.props.hiddenSampleKeys.size > 0 ||
                this.props.excludedSampleKeys.size > 0 ||
                this.hasLocalSelection,
            selectionEffect: this.props.selectionEffect,
            legendCollapsed: this.legendCollapsed,
            onLegendCollapsedChange: this.onLegendCollapsedChange,
            visibleSampleCount: this.visibleSampleCount,
            totalSampleCount: this.totalSampleCount,
            visibleCategoryCount: this.visibleCategoryCount,
            totalCategoryCount: this.totalCategoryCount,
            isNumericAttribute: this.isNumericColoring,
            numericalValueRange: this.effectiveNumericalValueRange,
            numericalValueToColor: this.effectiveNumericalValueToColor,
            autoNumericalValueRange: this.viewRange ?? this.numericalValueRange,
            numericalHistogramBins: this.numericalHistogramBins,
            gradientOverride: this.gradientOverride,
            onGradientOverrideChange: this.onGradientOverrideChange,
            onGradientOverrideReset: this.onGradientOverrideReset,
            onClipToPercentile: this.onClipToPercentile,
            pinnedPoint: this.pinnedPoint,
            onPinPoint: this.pinPoint,
            onPointHovered: this.requestTooltipData,
            onUnpinPoint: this.unpinPoint,
            selectedTooltipFields: new Set(this.props.tooltipFields), //Clone to ensure prop identity changes and the tooltip re-renders reliably
            colorByLabel: this.effectiveColoringOption?.label,
            // Shared with every other panel, so Pan/Select applies to all.
            selectionMode: this.props.selectionMode,
            onSelectionModeChange: this.props.onSelectionModeChange,
            tooltipFieldOptions: this.tooltipFieldOptions,
            tooltipFieldGroups: this.tooltipFieldGroups,
            onTooltipFieldsChange: this.props.onTooltipFieldsChange,
            clinicalAttributeValueMaps: this.tooltipClinicalAttributeValueMaps,
            mapAttributeValueMaps: this.tooltipMapAttributeValueMaps,
            geneValueMaps: this.tooltipGeneValueMaps,
            renderControls: (childControls: {
                selectionMode: 'none' | 'lasso';
                onSelectionModeChange: (mode: 'none' | 'lasso') => void;
            }) => (
                <EmbeddingControlStack
                    mapOptions={this.reactSelectEmbeddingOptions}
                    selectedMapOption={this.selectedReactSelectOption}
                    onMapChange={this.onEmbeddingChange}
                    showMapColorControls={this.shouldShowControls}
                    showMapInControlStack={
                        this.props.panelCount > 1 && !this.props.isMapLocked
                    }
                    genes={this.genes}
                    onColorByReached={this.requestGenes}
                    clinicalAttributes={this.clinicalAttributes}
                    additionalGroups={this.embeddingDataGroups}
                    suggestedGenes={suggestedGenes}
                    pinnedColoringOptions={pinnedColoringOptions}
                    selectedColoringOption={this.effectiveColoringOption}
                    isLoading={
                        this.isLoading ||
                        (this.genesRequested && !this.store.allGenes.isComplete)
                    }
                    mutationDataExists={this.mutationDataExists}
                    cnaDataExists={this.cnaDataExists}
                    svDataExists={this.svDataExists}
                    mutationTypeEnabled={this.mutationTypeEnabled}
                    copyNumberEnabled={this.copyNumberEnabled}
                    structuralVariantEnabled={this.structuralVariantEnabled}
                    mrnaDataExists={mrnaDataExists}
                    mrnaEnabled={this.mrnaEnabled}
                    onMrnaToggle={this.onMrnaToggle}
                    onColoringSelectionChange={this.onColoringSelectionChange}
                    onMutationTypeToggle={this.onMutationTypeToggle}
                    onCopyNumberToggle={this.onCopyNumberToggle}
                    onStructuralVariantToggle={this.onStructuralVariantToggle}
                    selections={this.selectionSummaries}
                    onRemoveSelection={this.removeSelection}
                    onRenameSelection={this.renameSelection}
                    onClearSelections={this.clearSelections}
                    onCompareSelections={this.compareSelections}
                    isComparingSelections={isComparingSelections}
                    selectionsEmptyHint={
                        this.props.selectionMode === 'lasso'
                            ? 'Draw on the map to make one.'
                            : undefined
                    }
                    isLockedToPrimary={this.props.isLockedToPrimary}
                    onToggleLockedToPrimary={this.props.onToggleLockedToPrimary}
                    isMapLocked={this.props.isMapLocked}
                    onToggleLockMap={this.props.onToggleLockMap}
                    panelIndex={this.props.panelIndex}
                    panelCount={this.props.panelCount}
                    onSetPanelCount={this.props.onSetPanelCount}
                />
            ),
        };

        return (
            <div style={{ width: '100%' }} data-test="embeddings-visualization">
                <EmbeddingDeckGLVisualization {...visualizationProps} />
            </div>
        );
    }

    render() {
        // Mounted while hidden, so skip the subtree (deck.gl layers
        // included) rather than re-rendering it empty on every selection.
        if (!this.isTabActive) {
            return null;
        }

        if (this.currentStudyIds.length === 0) {
            return (
                <div style={{ padding: '20px', textAlign: 'center' }}>
                    <h4>Embeddings Visualization</h4>
                    <p>Loading study information...</p>
                </div>
            );
        }

        if (this.isEmbeddingDataLoading) {
            return <LoadingIndicator isLoading={true} />;
        }

        if (!this.hasEmbeddingSupport) {
            if (this.isTargetRnaEmbeddingUnreachable) {
                return (
                    <div style={{ padding: '20px', textAlign: 'center' }}>
                        <h4>Embeddings Visualization</h4>
                        <p>
                            The MSK-TARGET RNA similarity map could not be
                            loaded.
                        </p>
                        <p>
                            Reload the page. If you have been signed out, sign
                            in again first.
                        </p>
                    </div>
                );
            }

            const studyText =
                this.currentStudyIds.length === 1
                    ? `Current study: ${this.currentStudyIds[0]}`
                    : `Current studies: ${this.currentStudyIds.join(', ')}`;

            return (
                <div style={{ padding: '20px', textAlign: 'center' }}>
                    <h4>Embeddings Visualization</h4>
                    <p>
                        Embeddings are not available for any of{' '}
                        {this.currentStudyIds.length === 1
                            ? 'this study'
                            : 'these studies'}
                        .
                    </p>
                    <p>
                        <strong>{studyText}</strong>
                    </p>
                </div>
            );
        }

        return (
            <div className="embeddings-tab">{this.renderPlotComponent()}</div>
        );
    }
}
