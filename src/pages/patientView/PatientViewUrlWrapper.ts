import URLWrapper from 'shared/lib/URLWrapper';
import ExtendedRouterStore from 'shared/lib/ExtendedRouterStore';
import { PagePath } from 'shared/enums/PagePaths';
import { computed, makeObservable, toJS } from 'mobx';
import _ from 'lodash';
import { PatientViewPageTabs } from './PatientViewPageTabIds';
import {
    PlotsColoringParam,
    PlotsSelectionParam,
    PLOTS_TAB_URL_PARAMS,
} from 'shared/components/plots/PlotsTabUrlParameters';
import {
    EMBEDDINGS_URL_PARAMS,
    EmbeddingsUrlQuery,
} from 'shared/components/embeddings/EmbeddingsUrlParameters';

/** Pathology Slides tab scope, set by pathology slide links. */
export type PathologySlideSettings = {
    stainFilter?: string;
    matchLevel?: string;
    specimenKey?: string;
    partKey?: string;
};

const PATHOLOGY_SLIDE_SETTINGS_KEYS: (keyof PathologySlideSettings)[] = [
    'stainFilter',
    'matchLevel',
    'specimenKey',
    'partKey',
];

export type PatientViewUrlQuery = {
    studyId: string;
    caseId?: string;
    sampleId?: string;
    resourceUrl?: string;
    pathologySlideSettings: PathologySlideSettings;
    /** Resources whose viewer tab is open beside their table tab, comma separated. */
    openResources?: string;
    fusionId?: string;
    genomicEvolutionSettings: {
        showTimeline?: string;

        clusterHeatmap?: string;
        transposeHeatmap?: string;
        showMutationLabelsInHeatmap?: string;

        showOnlySelectedMutationsInChart?: string;
        logScaleChart?: string;
        yAxisDataRangeInChart?: string;

        showOnlySelectedMutationsInTable?: string;
    };
    plots_horz_selection: PlotsSelectionParam;
    plots_vert_selection: PlotsSelectionParam;
    plots_coloring_selection: PlotsColoringParam;
    geneset_list: any;
    generic_assay_groups: any;
} & EmbeddingsUrlQuery;

export default class PatientViewUrlWrapper extends URLWrapper<
    PatientViewUrlQuery
> {
    constructor(routing: ExtendedRouterStore) {
        super(routing, {
            studyId: { isSessionProp: false, isHashedProp: true },
            caseId: { isSessionProp: false, isHashedProp: true },
            sampleId: { isSessionProp: false, isHashedProp: true },
            resourceUrl: { isSessionProp: false },
            pathologySlideSettings: {
                isSessionProp: false,
                nestedObjectProps: {
                    stainFilter: '',
                    matchLevel: '',
                    specimenKey: '',
                    partKey: '',
                },
            },
            openResources: { isSessionProp: false },
            // Not hashed: the tabs remount on hash change, and selecting a
            // fusion in the viewer rewrites this param.
            fusionId: { isSessionProp: false },
            genomicEvolutionSettings: {
                isSessionProp: false,
                nestedObjectProps: {
                    showTimeline: '',

                    clusterHeatmap: '',
                    transposeHeatmap: '',
                    showMutationLabelsInHeatmap: '',

                    showOnlySelectedMutationsInChart: '',
                    logScaleChart: '',
                    yAxisDataRangeInChart: '',

                    showOnlySelectedMutationsInTable: '',
                },
            },
            ...PLOTS_TAB_URL_PARAMS,
            ...EMBEDDINGS_URL_PARAMS,
            geneset_list: { isSessionProp: true },
            generic_assay_groups: { isSessionProp: false },
        });
        makeObservable(this);
    }

    public setActiveTab(tab: string, replace = false): void {
        this.updateURL({}, `${PagePath.Patient}/${tab}`, false, replace);
    }

    /** Changes tab and query together, so one user action leaves one history entry. */
    public setActiveTabWith(
        tab: string,
        params: Partial<PatientViewUrlQuery>
    ): void {
        this.updateURL(params, `${PagePath.Patient}/${tab}`);
    }

    @computed public get activeTabId() {
        return this.pathName.split('/').pop() || PatientViewPageTabs.Summary;
    }

    /** Pathology Slides tab scope from the `pathologySlideSettings` node. */
    @computed public get pathologySlideScope(): PathologySlideSettings {
        return _.pick(
            this.query.pathologySlideSettings,
            PATHOLOGY_SLIDE_SETTINGS_KEYS
        );
    }

    /**
     * The similarity map's panels, maps and colouring, for a move to another
     * patient or sample to carry over while it clears the rest of the query.
     */
    public get embeddingsSettings(): EmbeddingsUrlQuery {
        // An unset nested param reads back as an object of undefined fields.
        const isSet = (value: unknown): boolean =>
            _.isPlainObject(value)
                ? _.some(_.values(value as object), isSet)
                : value !== undefined && value !== '';
        return _.pickBy(
            _.pick(toJS(this.query), Object.keys(EMBEDDINGS_URL_PARAMS)),
            isSet
        ) as EmbeddingsUrlQuery;
    }

    public setResourceUrl(resourceUrl: string, replace = false) {
        this.updateURL({ resourceUrl }, undefined, false, replace);
    }
}
