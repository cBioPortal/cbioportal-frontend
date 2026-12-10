import {
    PlotsColoringParam,
    PlotsColoringParamProps,
} from 'shared/components/plots/PlotsTabUrlParameters';

/** The similarity maps' panels, maps and colouring, kept in a page's URL. */
export type EmbeddingsUrlQuery = {
    embeddings_coloring_selection?: PlotsColoringParam;
    embeddings_map?: string;
    embeddings_tooltip_fields?: string;
    embeddings_legend_collapsed?: string;
    embeddings_panel2_coloring_selection?: PlotsColoringParam;
    embeddings_panel2_map?: string;
    embeddings_panel2_legend_collapsed?: string;
    embeddings_panel3_coloring_selection?: PlotsColoringParam;
    embeddings_panel3_map?: string;
    embeddings_panel3_legend_collapsed?: string;
    embeddings_panel4_coloring_selection?: PlotsColoringParam;
    embeddings_panel4_map?: string;
    embeddings_panel4_legend_collapsed?: string;
};

const coloringParam = {
    isSessionProp: false,
    nestedObjectProps: PlotsColoringParamProps,
};

export const EMBEDDINGS_URL_PARAMS = {
    embeddings_coloring_selection: coloringParam,
    embeddings_map: { isSessionProp: false },
    embeddings_tooltip_fields: { isSessionProp: false },
    embeddings_legend_collapsed: { isSessionProp: false },
    embeddings_panel2_coloring_selection: coloringParam,
    embeddings_panel2_map: { isSessionProp: false },
    embeddings_panel2_legend_collapsed: { isSessionProp: false },
    embeddings_panel3_coloring_selection: coloringParam,
    embeddings_panel3_map: { isSessionProp: false },
    embeddings_panel3_legend_collapsed: { isSessionProp: false },
    embeddings_panel4_coloring_selection: coloringParam,
    embeddings_panel4_map: { isSessionProp: false },
    embeddings_panel4_legend_collapsed: { isSessionProp: false },
};
