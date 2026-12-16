import * as React from 'react';
/**
 * Common types and interfaces for embedding visualizations
 */

import { GradientOverride } from './controls/GradientRangeEditor';

interface BaseEmbeddingData {
    studyIds: string[];
    title: string;
    description: string;
    totalPatients: number;
    sampleSize: number;
    embedding_type: 'patients' | 'samples';
}

export interface PatientEmbeddingData extends BaseEmbeddingData {
    embedding_type: 'patients';
    data: {
        patientId: string;
        x: number;
        y: number;
        data?: Record<string, any>;
    }[];
}

export interface SampleEmbeddingData extends BaseEmbeddingData {
    embedding_type: 'samples';
    data: {
        sampleId: string;
        x: number;
        y: number;
        data?: Record<string, any>;
        // Clinical values keyed by cBioPortal attribute id, used only when the
        // portal has no such sample (e.g. a reference map's own cohort).
        referenceData?: Record<string, string | number>;
    }[];
}

export type EmbeddingData = PatientEmbeddingData | SampleEmbeddingData;

export interface EmbeddingDataOption {
    value: string;
    label: string;
    data: EmbeddingData;
}

export interface EmbeddingPoint {
    x: number;
    y: number;
    patientId?: string;
    sampleId?: string;
    uniqueSampleKey?: string;
    // The study the point's sample belongs to; absent for out-of-cohort points.
    studyId?: string;
    color?: string;
    strokeColor?: string;
    displayLabel?: string;
    isInCohort?: boolean;
    // Rendered smaller/more transparent, without changing color or label.
    isDeemphasized?: boolean;
    // Outlined in this colour when the point is in a map selection.
    selectionColor?: string;
    [key: string]: any; // Allow additional properties for extensibility
    // Out-of-cohort points only: the value the embedding itself records for the
    // coloring attribute (its `referenceData`), and that value's legend color.
    referenceLabel?: string;
    referenceColor?: string;
}

export interface ViewState {
    target: [number, number, number];
    zoom: number;
    minZoom: number;
    maxZoom: number;
}

export interface EmbeddingVisualizationProps {
    data: EmbeddingPoint[];
    /**
     * Drawn over the plot and moving with it, for marks a page wants on the
     * map that are not points of the embedding - the patient view puts this
     * patient's samples here. Takes data coordinates to screen ones, and says
     * which embedding is being drawn, since panels need not show the same one
     * and a sample sits somewhere different in each.
     */
    /**
     * Called the first time a point is hovered, so a page can hold back what
     * only a tooltip needs until there is one to fill.
     */
    onPointHovered?: () => void;
    renderOverlay?: (
        project: (x: number, y: number) => { x: number; y: number },
        embedding?: EmbeddingData
    ) => React.ReactNode;
    /** The embedding renderOverlay is told about; see above. */
    overlayEmbedding?: EmbeddingData;
    // Derived from the whole embedding, not `data`, so hiding or filtering points never resizes the rest.
    pointScale?: number;
    contextPointBoost?: number;
    title?: string;
    xAxisLabel?: string;
    yAxisLabel?: string;
    width?: number;
    height?: number;
    onPointSelection?: (
        selectedPoints: EmbeddingPoint[],
        /** The lasso it was drawn with, in data coordinates. */
        path?: Array<{ x: number; y: number }>
    ) => void;
    /**
     * Lassos of selections already made, in data coordinates, drawn over the
     * plot in each selection's own colour.
     */
    selectionOutlines?: Array<{
        id: number;
        color: string;
        path: Array<{ x: number; y: number }>;
    }>;
    /**
     * How many selections the owner is holding. The points picked by a lasso
     * are the owner's from the moment it is handed them, so this falling to
     * zero is what tells the plot to let go of its own copy.
     */
    selectionCount?: number;
    selectedPatientIds?: string[];
    showLegend?: boolean;
    filename?: string;
    viewState?: ViewState;
    onViewStateChange?: (viewState: ViewState) => void;
    /** The canvas's measured size, on first layout and whenever it changes. */
    onCanvasResize?: (canvas: { width: number; height: number }) => void;
    embeddingType?: 'patients' | 'samples';
    categoryCounts?: Map<string, number>;
    // Shown alongside categoryCounts as "visible / total".
    visibleCategoryCounts?: Map<string, number>;
    categoryColors?: Map<
        string,
        { fillColor: string; strokeColor: string; hasStroke: boolean }
    >;
    hiddenCategories?: Set<string>;
    onToggleCategoryVisibility?: (category: string) => void;
    selectedCategories?: Set<string>;
    onToggleCategorySelected?: (category: string) => void;
    onToggleAllCategories?: () => void;
    // Shared across every split-view panel, unlike hiddenCategories.
    hiddenQcCategories?: Set<string>;
    onToggleQcCategoryVisibility?: (category: string) => void;
    // Only the primary panel shows the Configuration section, to save
    // space.
    showLegendHeaderAndConfiguration?: boolean;
    // Synced to the URL by the panel, so it survives reload/sharing.
    legendCollapsed?: boolean;
    onLegendCollapsedChange?: (collapsed: boolean) => void;
    visibleSampleCount?: number;
    totalSampleCount?: number;
    visibleCategoryCount?: number;
    totalCategoryCount?: number;
    // Colored border cue when a cross-panel sample filter is active.
    isFilterActive?: boolean;
    isNumericAttribute?: boolean;
    // Effective range/color (reflects the user's gradient override, if set).
    numericalValueRange?: [number, number];
    numericalValueToColor?: (x: number) => string;
    // Auto-computed range, used as the gradient editor's reset target and
    // its defaults the first time it's opened for an attribute.
    autoNumericalValueRange?: [number, number];
    // Bin counts across autoNumericalValueRange, for the histogram drawn
    // under the gradient bar.
    numericalHistogramBins?: number[];
    gradientOverride?: GradientOverride;
    onGradientOverrideChange?: (override: GradientOverride) => void;
    onGradientOverrideReset?: () => void;
    onClipToPercentile?: (
        lowPercentile: number,
        highPercentile: number
    ) => void;
    pinnedPoint?: EmbeddingPoint | null;
    onPinPoint?: (point: EmbeddingPoint) => void;
    onUnpinPoint?: () => void;
    selectedTooltipFields?: Set<string>;
    colorByLabel?: string;
    tooltipFieldOptions?: { value: string; label: string }[];
    // The fields a pinned tooltip offers to add; omit to offer none.
    tooltipFieldGroups?: {
        label: string;
        options: { value: string; label: string }[];
    }[];
    onTooltipFieldsChange?: (fields: Set<string>) => void;
    clinicalAttributeValueMaps?: Map<string, Map<string, string>>;
    mapAttributeValueMaps?: Map<string, Map<string, string>>;
    geneValueMaps?: Map<number, Map<string, string>>;
    // Controlled pan/lasso-select mode, shared across mounted panels when
    // supplied. Omit to keep the mode purely local to this instance.
    selectionMode?: 'none' | 'lasso';
    onSelectionModeChange?: (mode: 'none' | 'lasso') => void;
    // Lets the parent supply the control cluster's markup; falls back to the default ToolbarControls/SelectionControls.
    renderControls?: (childControls: {
        onExport: () => void;
        selectionMode: 'none' | 'lasso';
        onSelectionModeChange: (mode: 'none' | 'lasso') => void;
    }) => React.ReactNode;
}

export interface EmbeddingControlsProps {
    embeddingOptions: EmbeddingDataOption[];
    selectedEmbedding: string;
    onEmbeddingChange: (value: string) => void;
    coloringComponent?: React.ReactNode;
}
