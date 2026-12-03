import URLWrapper from '../../shared/lib/URLWrapper';
import { StudyViewPageTabKey, StudyViewURLQuery } from './StudyViewPageStore';
import { PagePath } from '../../shared/enums/PagePaths';
import autobind from 'autobind-decorator';
import { computed, makeObservable } from 'mobx';
import { StudyViewPageTabKeyEnum } from './StudyViewPageTabs';
import ExtendedRouterStore from '../../shared/lib/ExtendedRouterStore';
import {
    PLOTS_TAB_URL_PARAMS,
    PlotsColoringParamProps,
} from 'shared/components/plots/PlotsTabUrlParameters';

export default class StudyViewURLWrapper extends URLWrapper<
    Pick<
        StudyViewURLQuery,
        | 'tab'
        | 'resourceUrl'
        | 'cnSegmentsSubTab'
        | 'plots_horz_selection'
        | 'plots_vert_selection'
        | 'plots_coloring_selection'
        | 'embeddings_coloring_selection'
        | 'embeddings_map'
        | 'embeddings_tooltip_fields'
        | 'embeddings_legend_collapsed'
        | 'embeddings_panel2_coloring_selection'
        | 'embeddings_panel2_map'
        | 'embeddings_panel2_legend_collapsed'
        | 'embeddings_panel3_coloring_selection'
        | 'embeddings_panel3_map'
        | 'embeddings_panel3_legend_collapsed'
        | 'embeddings_panel4_coloring_selection'
        | 'embeddings_panel4_map'
        | 'embeddings_panel4_legend_collapsed'
        | 'geneset_list'
        | 'generic_assay_groups'
    >
> {
    constructor(routing: ExtendedRouterStore) {
        super(routing, {
            tab: { isSessionProp: false },
            resourceUrl: { isSessionProp: false },
            cnSegmentsSubTab: { isSessionProp: false },
            ...PLOTS_TAB_URL_PARAMS,
            embeddings_coloring_selection: {
                isSessionProp: false,
                nestedObjectProps: PlotsColoringParamProps,
            },
            embeddings_map: { isSessionProp: false },
            embeddings_tooltip_fields: { isSessionProp: false },
            embeddings_legend_collapsed: { isSessionProp: false },
            embeddings_panel2_coloring_selection: {
                isSessionProp: false,
                nestedObjectProps: PlotsColoringParamProps,
            },
            embeddings_panel2_map: { isSessionProp: false },
            embeddings_panel2_legend_collapsed: { isSessionProp: false },
            embeddings_panel3_coloring_selection: {
                isSessionProp: false,
                nestedObjectProps: PlotsColoringParamProps,
            },
            embeddings_panel3_map: { isSessionProp: false },
            embeddings_panel3_legend_collapsed: { isSessionProp: false },
            embeddings_panel4_coloring_selection: {
                isSessionProp: false,
                nestedObjectProps: PlotsColoringParamProps,
            },
            embeddings_panel4_map: { isSessionProp: false },
            embeddings_panel4_legend_collapsed: { isSessionProp: false },
            geneset_list: { isSessionProp: true },
            generic_assay_groups: { isSessionProp: false },
        });
        makeObservable(this);
    }

    public setTab(tab: string): void {
        this.updateURL({}, `${PagePath.Study}/${tab}`);
    }

    @computed public get tabId(): StudyViewPageTabKey {
        const regex = new RegExp(`${PagePath.Study}\/(.+)`);
        const regexMatch = regex.exec(this.pathName);
        const tabInPath = regexMatch && regexMatch[1];
        return (
            (tabInPath as StudyViewPageTabKey | undefined) ||
            StudyViewPageTabKeyEnum.SUMMARY
        );
    }

    // The sub-tab is a query param because the server only serves /study/<tab>.
    @computed public get subTabId(): string | undefined {
        return this.query.cnSegmentsSubTab || undefined;
    }

    @autobind
    public setSubTab(subTab: string): void {
        this.updateURL({ cnSegmentsSubTab: subTab });
    }

    public setResourceUrl(resourceUrl: string) {
        this.updateURL({ resourceUrl });
    }
}
