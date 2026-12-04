import * as React from 'react';
import _ from 'lodash';
import { inject, Observer, observer } from 'mobx-react';
import { MSKTab, MSKTabs } from '../../shared/components/MSKTabs/MSKTabs';
import 'react-toastify/dist/ReactToastify.css';
import {
    action,
    autorun,
    computed,
    IReactionDisposer,
    makeObservable,
    observable,
} from 'mobx';
import {
    StudyViewPageStore,
    StudyViewPageTabDescriptions,
    StudyViewURLQuery,
} from 'pages/studyView/StudyViewPageStore';
import {
    extractResourceIdFromTabId,
    getStudyViewResourceTabId,
    getStudyViewResourceTableTabId,
    StudyViewPageTabKeyEnum,
} from 'pages/studyView/StudyViewPageTabs';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import { ClinicalDataTab } from './tabs/ClinicalDataTab';
import { EmbeddingsTab } from './tabs/EmbeddingsTab';
import { EmbeddingData } from 'shared/components/embeddings/EmbeddingTypes';
import {
    DefaultTooltip,
    getBrowserWindow,
    onMobxPromise,
    remoteData,
} from 'cbioportal-frontend-commons';
import { FeatureFlagEnum } from 'shared/featureFlags';
import { PageLayout } from '../../shared/components/PageLayout/PageLayout';
import IFrameLoader from '../../shared/components/iframeLoader/IFrameLoader';
import IFramePostMessageLoader from '../../shared/components/iframeLoader/IFramePostMessageLoader';
import { StudySummaryTab } from 'pages/studyView/tabs/SummaryTab';
import StudyPageHeader from './studyPageHeader/StudyPageHeader';
import CNSegments from './tabs/CNSegments';
import { getInternalClient } from 'shared/api/cbioportalInternalClientInstance';
import AddChartButton from './addChartButton/AddChartButton';
import { sleep } from '../../shared/lib/TimeUtils';
import { Else, If, Then } from 'react-if';
import CustomCaseSelection from './addChartButton/customCaseSelection/CustomCaseSelection';
import { AppStore } from '../../AppStore';
import ActionButtons from './studyPageHeader/ActionButtons';
import {
    GACustomFieldsEnum,
    serializeEvent,
    trackEvent,
} from '../../shared/lib/tracking';
import ComparisonGroupManager from '../groupComparison/comparisonGroupManager/ComparisonGroupManager';
import classNames from 'classnames';
import { getServerConfig, ServerConfigHelpers } from '../../config/config';
import {
    AlterationMenuHeader,
    ChartMetaDataTypeEnum,
    getButtonNameWithDownPointer,
} from './StudyViewUtils';
import { Modal } from 'react-bootstrap';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import styles from './styles.module.scss';
import './styles.scss';
import autobind from 'autobind-decorator';
import { BookmarkModal } from 'pages/resultsView/bookmark/BookmarkModal';
import { ShareUrls } from 'pages/resultsView/querySummary/ShareUI';
import { getBitlyShortenedUrl } from '../../shared/lib/bitly';
import { MakeMobxView } from '../../shared/components/MobxView';
import StudyViewURLWrapper from './StudyViewURLWrapper';
import ResourcesTab, { RESOURCES_TAB_NAME } from './resources/ResourcesTab';
import { ClinicalDataFilter, ResourceData } from 'cbioportal-ts-api-client';
import { getResourceConfig } from 'shared/lib/ResourceConfig';
import $ from 'jquery';
import { StudyViewComparisonGroup } from 'pages/groupComparison/GroupComparisonUtils';
import { parse } from 'query-string';
import SettingsMenu from 'shared/components/driverAnnotations/SettingsMenu';
import ErrorScreen from 'shared/components/errorScreen/ErrorScreen';
import { CustomChartData } from 'shared/api/session-service/sessionServiceModels';
import { HelpWidget } from 'shared/components/HelpWidget/HelpWidget';
import { buildCBioPortalPageUrl } from 'shared/api/urls';
import StudyViewPageSettingsMenu from 'pages/studyView/menu/StudyViewPageSettingsMenu';
import { Tour } from 'tours';
import QueryString from 'qs';
import setWindowVariable from 'shared/lib/setWindowVariable';
import {
    buildCustomTabs,
    prepareCustomTabConfigurations,
} from 'shared/lib/customTabs/customTabHelpers';
import { isHiddenFromResourceViews } from 'shared/lib/ResourcePolicy';
import { VirtualStudyModal } from 'pages/studyView/virtualStudy/VirtualStudyModal';
import { PlotsTabWrapper } from 'pages/studyView/StudyViewPlotsTabWrapper';
import { ResourceTableStore } from 'shared/components/resourceTable/ResourceTableStore';
import ResourceDataTable from 'shared/components/resourceTable/ResourceDataTable';
import { ResourceViewerStore } from 'shared/components/resourceViewer/ResourceViewerStore';
import ResourceViewerTab from 'shared/components/resourceViewer/ResourceViewerTab';
import resourceViewerStyles from 'shared/components/resourceViewer/styles.module.scss';
import { ResourceTableTab } from 'shared/api/resourceTableClient';
import {
    isStudyWideResource,
    resourceIdsInEveryStudy,
} from 'shared/lib/ResourceTableUtils';
import { hasEmbeddingForStudies } from 'shared/components/embeddings/embeddingSources';

export interface IStudyViewPageProps {
    routing: any;
    appStore: AppStore;
}

export const MAX_URL_LENGTH = 300000;

@observer
export class StudyResultsSummary extends React.Component<
    { store: StudyViewPageStore; appStore: AppStore; loadingComplete: boolean },
    {}
> {
    render() {
        return (
            <div className={styles.selectedInfo} data-test="selected-info">
                {this.props.store.chartsAreFiltered && (
                    <strong>Selected:&nbsp;</strong>
                )}
                <strong data-test="selected-patients">
                    {this.props.store.selectedPatients.length.toLocaleString()}
                </strong>
                &nbsp;<strong>patients</strong>&nbsp;|&nbsp;
                <strong data-test="selected-samples">
                    {this.props.store.selectedSamples.result.length.toLocaleString()}
                </strong>
                &nbsp;<strong>samples</strong>
            </div>
        );
    }
}

@inject('routing', 'appStore')
@observer
export default class StudyViewPage extends React.Component<
    IStudyViewPageProps,
    {}
> {
    private urlWrapper: StudyViewURLWrapper;
    private store: StudyViewPageStore;
    private enableCustomSelectionInTabs = [
        StudyViewPageTabKeyEnum.SUMMARY,
        StudyViewPageTabKeyEnum.CLINICAL_DATA,
        StudyViewPageTabKeyEnum.CN_SEGMENTS,
        StudyViewPageTabKeyEnum.FILES_AND_LINKS,
        StudyViewPageTabKeyEnum.PLOTS,
        StudyViewPageTabKeyEnum.EMBEDDINGS,
    ];
    private enableAddChartInTabs = [
        StudyViewPageTabKeyEnum.SUMMARY,
        StudyViewPageTabKeyEnum.CLINICAL_DATA,
    ];

    private toolbar: any;
    private toolbarLeftUpdater: any;
    @observable private toolbarLeft: number = 0;

    private readonly resourceTableStore = new ResourceTableStore({
        hideResource: resourceId =>
            isHiddenFromResourceViews(resourceId) ||
            !this.isResourceInEveryStudy(resourceId),
    });
    private readonly resourceTableStores = new Map<
        string,
        ResourceTableStore
    >();
    private readonly resourceViewerStores = new Map<
        string,
        ResourceViewerStore
    >();
    private resourceTableStoreDisposer: IReactionDisposer | null = null;
    private legacyTabRedirectDisposer: IReactionDisposer | null = null;

    @observable showCustomSelectTooltip = false;
    @observable showAlterationFilterTooltip = false;
    @observable private showReturnToDefaultChartListModal: boolean = false;

    constructor(props: IStudyViewPageProps) {
        super(props);

        makeObservable(this);

        this.urlWrapper = new StudyViewURLWrapper(this.props.routing);

        this.store = new StudyViewPageStore(
            this.props.appStore,
            ServerConfigHelpers.sessionServiceIsEnabled(),
            this.urlWrapper,
            getInternalClient()
        );

        // Expose store to window for use in custom tabs.
        setWindowVariable('studyViewPageStore', this.store);

        const openResourceId =
            this.urlWrapper.tabId &&
            extractResourceIdFromTabId(this.urlWrapper.tabId);
        if (openResourceId) {
            this.store.setResourceTabOpen(openResourceId, true);
        }

        getBrowserWindow().studyPage = this;

        if (
            !getBrowserWindow().globalStores.routing.location.pathname.includes(
                '/study'
            )
        ) {
            return;
        }

        const newStudyViewFilter = this.computeStudyViewFilterFromRouting(
            props.routing.query,
            props.routing.location.hash
        );

        let updateStoreFromURLPromise = remoteData(() => Promise.resolve([]));
        if (!_.isEqual(newStudyViewFilter, this.store.studyViewQueryFilter)) {
            this.store.studyViewQueryFilter = newStudyViewFilter;
            updateStoreFromURLPromise = remoteData(async () => {
                await this.store.updateStoreFromURL(newStudyViewFilter);
                return [];
            });
        }

        onMobxPromise(
            [this.store.queriedPhysicalStudyIds, updateStoreFromURLPromise],
            (strArr: string[]) => {
                this.store.initializeReaction();
                trackEvent({
                    eventName: 'studyPageLoad',
                    parameters: {
                        studies:
                            this.store.queriedPhysicalStudies.result
                                .map(s => s.studyId)
                                .join(',') + ',',
                    },
                });
            }
        );
    }

    // Builds the store's filter object from the current URL. Shared by the
    // constructor (initial mount) and componentDidUpdate (switching to a
    // different study while already on this page) so both stay in sync —
    // previously only the constructor read this, so navigating from one
    // study straight to another via client-side routing (no full page
    // reload/remount) left the page showing the old study's data.
    private computeStudyViewFilterFromRouting(
        query: any,
        hash: string
    ): StudyViewURLQuery {
        const newStudyViewFilter: StudyViewURLQuery = _.pick(query, [
            'id',
            'studyId',
            'cancer_study_id',
            'filterAttributeId',
            'filterValues',
        ]);

        newStudyViewFilter.filterJson = query['filters'];

        // studyPageFilter is a one-time bootstrap value injected for the
        // initial server-rendered page load, hence the delete — irrelevant
        // (and already gone) on subsequent client-side navigations.
        let hashString: string = hash || getBrowserWindow().studyPageFilter;
        delete (window as any).studyPageFilter;

        if (hashString) {
            const params = parse(hashString) as Partial<StudyViewURLQuery>;

            if (params.filterJson) {
                newStudyViewFilter.filterJson = params.filterJson;
            }
            if (params.sharedGroups) {
                newStudyViewFilter.sharedGroups = params.sharedGroups;
            }
            if (params.sharedCustomData) {
                newStudyViewFilter.sharedCustomData = params.sharedCustomData;
            }
        }

        // Overrite filterJson from URL with what is defined in postData
        const postDataFilterJson = this.getFilterJsonFromPostData();
        if (postDataFilterJson) {
            newStudyViewFilter.filterJson = postDataFilterJson;
        }

        return newStudyViewFilter;
    }

    componentDidUpdate() {
        if (
            !getBrowserWindow().globalStores.routing.location.pathname.includes(
                '/study'
            )
        ) {
            return;
        }

        const newStudyViewFilter = this.computeStudyViewFilterFromRouting(
            this.props.routing.query,
            this.props.routing.location.hash
        );

        if (!_.isEqual(newStudyViewFilter, this.store.studyViewQueryFilter)) {
            this.store.studyViewQueryFilter = newStudyViewFilter;
            this.store
                .updateStoreFromURL(newStudyViewFilter)
                .catch((error: any) =>
                    console.error(
                        'Failed to update StudyViewPageStore from URL change:',
                        error
                    )
                );
        }
    }

    componentDidMount() {
        // make the route as the default tab value
        this.props.routing.updateRoute(
            {},
            `study/${this.store.currentTab}`,
            false,
            true
        );

        this.toolbarLeftUpdater = setInterval(() => {
            if (this.toolbar) {
                this.toolbarLeft = $(this.toolbar).position().left;
            }
        }, 500);

        this.resourceTableStoreDisposer = autorun(() => {
            const samples = this.store.selectedSamples.result;
            if (!samples) return;
            const allSamples = this.store.samples.result;
            // store.samples is itself filtered to the queried identifiers for a virtual study or
            // case list, so "every sample is selected" does not mean "the whole study" there.
            const coversWholeStudy = _.isEmpty(
                this.store.queriedSampleIdentifiers.result
            );
            this.resourceTableStore.setContextFromSelection(
                samples,
                allSamples,
                coversWholeStudy
            );
            this.resourceTableStores.forEach(store =>
                store.setContextFromSelection(
                    samples,
                    allSamples,
                    coversWholeStudy
                )
            );
            this.resourceViewerStores.forEach(store =>
                this.setViewerStoreContext(store)
            );
        });

        // Redirect from legacy filesAndLinks tab to first new resource table tab
        // when the new API-backed resource tabs are available.
        this.legacyTabRedirectDisposer = autorun(() => {
            if (
                this.hasNewResourceTabs &&
                this.urlWrapper.tabId ===
                    StudyViewPageTabKeyEnum.FILES_AND_LINKS
            ) {
                const firstTab = this.resourceTableStore.visibleTabs[0];
                if (firstTab) {
                    this.urlWrapper.setTab(
                        getStudyViewResourceTableTabId(firstTab.resourceId)
                    );
                }
            }
        });
    }

    private getOrCreateResourceStore(resourceId: string): ResourceTableStore {
        let store = this.resourceTableStores.get(resourceId);
        if (!store) {
            store = new ResourceTableStore();
            store.setSelectedResourceId(resourceId);
            this.resourceTableStores.set(resourceId, store);

            const samples = this.store.selectedSamples.result;
            if (samples) {
                store.setContextFromSelection(
                    samples,
                    this.store.samples.result,
                    _.isEmpty(this.store.queriedSampleIdentifiers.result)
                );
            }
        }
        return store;
    }

    private setViewerStoreContext(store: ResourceViewerStore) {
        store.setContext(
            this.resourceTableStore.studyIds,
            this.resourceTableStore.patientIdentifiers,
            this.resourceTableStore.sampleIdentifiers
        );
    }

    private getOrCreateViewerStore(
        resourceId: string,
        totalCount: number
    ): ResourceViewerStore {
        let store = this.resourceViewerStores.get(resourceId);
        if (!store) {
            store = new ResourceViewerStore();
            this.resourceViewerStores.set(resourceId, store);
            this.setViewerStoreContext(store);
        }
        store.setResource(resourceId, totalCount);
        return store;
    }

    private getFilterJsonFromPostData(): string | undefined {
        let filterJson: string | undefined;

        const parsedFilterJson = _.unescape(
            getBrowserWindow()?.postData?.filterJson
        );

        if (parsedFilterJson) {
            try {
                JSON.parse(parsedFilterJson);
                filterJson = parsedFilterJson;
            } catch (error) {
                console.error(
                    `PostData.filterJson does not have valid JSON, error: ${error}`
                );
            }
        }
        return filterJson;
    }

    @computed get customTabsConfigs() {
        return prepareCustomTabConfigurations(
            getServerConfig().custom_tabs,
            'STUDY_PAGE'
        );
    }

    @autobind
    private toolbarRef(ref: any) {
        this.toolbar = ref;
    }

    private handleTabChange(id: string) {
        this.urlWrapper.setTab(id);
    }

    @observable showBookmarkModal = false;

    @action.bound
    toggleBookmarkModal() {
        this.showBookmarkModal = !this.showBookmarkModal;
    }

    @observable shareLinkModal = false;

    @action.bound
    toggleShareLinkModal() {
        this.shareLinkModal = !this.shareLinkModal;
        this.sharedGroups = [];
    }

    @observable showVirtualStudyModal = false;

    @action.bound
    toggleVirtualStudyModal() {
        this.showVirtualStudyModal = !this.showVirtualStudyModal;
    }

    @action.bound
    toggleShareCustomDataLinkModal() {
        this.shareCustomDataLinkModal = !this.shareCustomDataLinkModal;
    }

    private getShareBookmarkUrl: Promise<any> = Promise.resolve(null);
    private sharedGroups: StudyViewComparisonGroup[] = [];

    @observable shareCustomDataLinkModal = false;
    private getShareCustomChartBookmarkUrl: Promise<any> = Promise.resolve(
        null
    );

    @action.bound
    openShareUrlModal(groups: StudyViewComparisonGroup[]) {
        this.shareLinkModal = true;
        this.sharedGroups = groups;
        const groupIds = groups.map(group => group.uid);
        this.getShareBookmarkUrl = Promise.resolve({
            bitlyUrl: undefined,
            fullUrl: `${window.location.protocol}//${window.location.host}${
                window.location.pathname
            }${window.location.search}#sharedGroups=${groupIds.join(',')}`,
            sessionUrl: undefined,
        });
    }

    @action.bound
    openShareCustomDataUrlModal(customDataIds: string[]) {
        this.shareCustomDataLinkModal = true;
        this.getShareCustomChartBookmarkUrl = Promise.resolve({
            bitlyUrl: undefined,
            fullUrl: `${window.location.protocol}//${window.location.host}${
                window.location.pathname
            }${window.location.search}#sharedCustomData=${customDataIds.join(
                ','
            )}`,
            sessionUrl: undefined,
        });
    }

    @autobind
    onBookmarkClick() {
        this.toggleBookmarkModal();
    }

    @action.bound
    private openResource(resource: ResourceData) {
        // open tab
        this.store.setResourceTabOpen(resource.resourceId, true);
        // go to tab
        this.urlWrapper.setTab(getStudyViewResourceTabId(resource.resourceId));
        // deep link
        this.urlWrapper.setResourceUrl(resource.url);
    }

    @action.bound
    private closeResourceTab(tabId: string) {
        // close tab
        const resourceId = extractResourceIdFromTabId(tabId);
        if (resourceId) {
            this.store.setResourceTabOpen(resourceId, false);
            // go to resources tab if we're currently on that tab
            if (
                this.urlWrapper.tabId === getStudyViewResourceTabId(resourceId)
            ) {
                this.urlWrapper.setTab(StudyViewPageTabKeyEnum.FILES_AND_LINKS);
            }
        }
    }

    // With several studies queried, a resource gets a tab only when every one
    // of them has it, so one study's imaging is not offered as the cohort's.
    @computed get resourceIdsSharedByAllStudies(): Set<string> | undefined {
        const studies = this.store.queriedPhysicalStudyIds;
        const definitions = this.store.resourceDefinitions;
        if (!studies.isComplete || !definitions.isComplete) {
            return undefined;
        }
        return resourceIdsInEveryStudy(definitions.result, studies.result);
    }

    private isResourceInEveryStudy(resourceId: string): boolean {
        if ((this.store.queriedPhysicalStudyIds.result || []).length <= 1) {
            return true;
        }
        return !!this.resourceIdsSharedByAllStudies?.has(resourceId);
    }

    @computed get visibleResourceDefinitions() {
        return (this.store.resourceDefinitions.result || []).filter(
            d => !isHiddenFromResourceViews(d.resourceId)
        );
    }

    @computed get shouldShowResources() {
        if (this.store.resourceDefinitions.isComplete) {
            return this.visibleResourceDefinitions.length > 0;
        } else {
            return false;
        }
    }

    @computed get hasEmbeddingSupport() {
        // queriedPhysicalStudyIds, not studyIds: the latter holds the virtual
        // study's own id when one is queried, which matches no map. Keep the tab
        // while it resolves so a deep link does not land on a blank page.
        if (!this.store.queriedPhysicalStudyIds.isComplete) {
            return true;
        }
        return hasEmbeddingForStudies({
            studyIds: this.store.queriedPhysicalStudyIds.result,
            hasFeatureFlag: this.props.appStore.featureFlagStore.has(
                FeatureFlagEnum.EMBEDDINGS
            ),
        });
    }

    @computed get isLoading() {
        return (
            this.store.queriedSampleIdentifiers.isPending ||
            this.store.invalidSampleIds.isPending ||
            this.body.isPending
        );
    }

    @computed get isAnySampleSelected() {
        return this.store.selectedSamples.result.length !==
            this.store.samples.result.length
            ? 1
            : 0;
    }

    @computed get studyViewFullUrlWithFilter() {
        return `${window.location.protocol}//${window.location.host}${
            window.location.pathname
        }${window.location.search}#filterJson=${JSON.stringify(
            this.store.filters
        )}`;
    }

    async getBookmarkUrl(): Promise<ShareUrls> {
        const bitlyUrl = await getBitlyShortenedUrl(
            this.studyViewFullUrlWithFilter,
            getServerConfig().bitly_access_token
        );

        return {
            bitlyUrl,
            fullUrl: this.studyViewFullUrlWithFilter,
            sessionUrl: undefined,
        };
    }

    private chartDataPromises = remoteData({
        await: () => {
            return [
                ..._.values(this.store.clinicalDataBinPromises),
                ..._.values(this.store.clinicalDataCountPromises),
                ..._.values(this.store.genericAssayDataCountPromises),
                ..._.values(this.store.namespaceDataChartCountPromises),
                this.store.mutationProfiles,
                this.store.cnaProfiles,
                this.store.selectedSamples,
                this.store.molecularProfileSampleCounts,
                this.store.sampleTreatments,
                this.store.patientTreatments,
                this.store.patientTreatmentGroups,
                this.store.sampleTreatmentGroups,
                this.store.clinicalEventTypeCounts,
            ];
        },
        invoke: async () => {
            // this gives time for charts to render
            // product requirement that the summary data show after charts have rendered
            // to call attention to the summary results
            return await sleep(10);
        },
    });

    @computed
    get addChartButtonText() {
        if (this.store.currentTab === StudyViewPageTabKeyEnum.SUMMARY) {
            return getButtonNameWithDownPointer('Charts');
        } else if (
            this.store.currentTab === StudyViewPageTabKeyEnum.CLINICAL_DATA
        ) {
            return getButtonNameWithDownPointer('Columns');
        } else {
            return '';
        }
    }

    @computed
    get groupsButton() {
        return (
            <>
                {/* MODEL FOF USER OF INFO BEACON.  YOU NEED TO CUSTOMIZE <WrappedTour> COMPONENT FOR USE CASE */}
                {/*<If condition={!isWebdriver()}>*/}
                {/*    <InfoBeacon*/}
                {/*        top={-15}*/}
                {/*        right={45}*/}
                {/*        interaction={'mouseover'}*/}
                {/*        color={'green'}*/}
                {/*        id={'groupComparison1'}*/}
                {/*    >*/}
                {/*        <WrappedTour/>*/}
                {/*    </InfoBeacon>*/}
                {/*</If>*/}
                <DefaultTooltip
                    trigger={['click']}
                    placement="bottomLeft"
                    destroyTooltipOnHide={true}
                    onPopupAlign={(tooltipEl: any) => {
                        const arrowEl = tooltipEl.querySelector(
                            '.rc-tooltip-arrow'
                        );
                        arrowEl.style.right = '10px';
                    }}
                    getTooltipContainer={() =>
                        document.getElementById(
                            'comparisonGroupManagerContainer'
                        )!
                    }
                    overlay={
                        <div style={{ width: 350 }}>
                            <ComparisonGroupManager
                                store={this.store}
                                shareGroups={this.openShareUrlModal}
                                onGroupColorChange={
                                    this.store.onGroupColorChange
                                }
                            />
                        </div>
                    }
                >
                    <button
                        className={classNames('btn btn-primary btn-xs', {
                            active: this.store.showComparisonGroupUI,
                        })}
                        id={'groupManagementButton'}
                        data-test="groups-button"
                        aria-pressed={this.store.showComparisonGroupUI}
                        style={{ marginLeft: '10px' }}
                        data-event={serializeEvent({
                            action: 'openGroupManagement',
                            label: '',
                            category: 'groupComparison',
                        })}
                    >
                        {getButtonNameWithDownPointer('Groups')}
                    </button>
                </DefaultTooltip>
            </>
        );
    }

    readonly resourceTabs = MakeMobxView({
        await: () => [this.resourceTableStore.tabs],
        render: () => {
            const apiTabs = this.resourceTableStore.visibleTabs;
            if (apiTabs.length === 0) {
                return [] as JSX.Element[];
            }
            return apiTabs.map(tab =>
                isStudyWideResource(tab) ? (
                    this.renderViewerTab(tab)
                ) : (
                    <MSKTab
                        key={getStudyViewResourceTableTabId(tab.resourceId)}
                        id={getStudyViewResourceTableTabId(tab.resourceId)}
                        linkText={tab.label}
                    >
                        <ResourceDataTable
                            store={this.getOrCreateResourceStore(
                                tab.resourceId
                            )}
                            scopedResourceId={tab.resourceId}
                            hideTabs={true}
                        />
                    </MSKTab>
                )
            );
        },
    });

    /** A table of study-wide links has nothing to compare, so the resource itself is the tab. */
    private renderViewerTab(tab: ResourceTableTab) {
        const tabId = getStudyViewResourceTableTabId(tab.resourceId);
        const definition = _.find(
            this.store.resourceDefinitions.result,
            d => d.resourceId === tab.resourceId
        );
        return (
            <MSKTab
                key={tabId}
                id={tabId}
                linkText={tab.label}
                className={resourceViewerStyles.fullWidthTab}
                // Keeps the frame alive while the user looks at another tab.
                unmountOnHide={false}
            >
                <ResourceViewerTab
                    store={this.getOrCreateViewerStore(
                        tab.resourceId,
                        tab.totalCount
                    )}
                    resourceDisplayName={tab.label}
                    hideHeader={true}
                    fillWindowHeight={true}
                    iframeErrorMessage={
                        definition
                            ? getResourceConfig(definition).iframeErrorMessage
                            : undefined
                    }
                    isActive={this.urlWrapper.tabId === tabId}
                    urlItem={this.urlWrapper.query.resourceUrl}
                    onSelect={(url, replace) =>
                        this.urlWrapper.setResourceUrl(url, replace)
                    }
                />
            </MSKTab>
        );
    }

    readonly selectedPatientDisplayNames = remoteData<string[]>({
        await: () => [
            this.store.queriedPhysicalStudyIds,
            this.store.selectedSamples,
        ],
        invoke: async () => {
            const studyIds = this.store.queriedPhysicalStudyIds.result!;
            if (!studyIds.includes('msk_spectrum_tme_2022')) {
                return [];
            }
            const result = await this.store.internalClient.fetchClinicalDataCountsUsingPOST(
                {
                    clinicalDataCountFilter: {
                        attributes: [
                            {
                                attributeId: 'PATIENT_DISPLAY_NAME',
                            } as ClinicalDataFilter,
                        ],
                        studyViewFilter: this.store.filters,
                    },
                }
            );
            const item = _.find(result, {
                attributeId: 'PATIENT_DISPLAY_NAME',
            });
            const names = item
                ? item.counts.map((c: { value: string }) => c.value)
                : [];
            console.log(
                '[cBioPortal] selected PATIENT_DISPLAY_NAME values:',
                names
            );
            return names;
        },
        default: [],
    });

    @computed get ccePostMessageData() {
        const selectedNames = this.selectedPatientDisplayNames.result || [];

        return {
            type: 'applyConfig',
            payload: {
                url:
                    'https://cbioportal-public-imaging.assets.cbioportal.org/msk_spectrum_tme_2022/zarr/spectrum_all_cells-f16-zstd-c1s30-v3.zarr/',
                embedding: 'X_umap50',
                colorBy: 'category',
                category: 'cell_type',
                filter: {
                    ids: selectedNames,
                    obsColumn: 'donor_id',
                },
                summaryObsColumns: ['cell_type', 'phase'],
                summaryGenes: ['dapl1', 'cetn2'],
                showDatasetDropdown: false,
            },
        };
    }

    @computed get cceTab(): JSX.Element | null {
        if (
            !this.store.queriedPhysicalStudyIds.isComplete ||
            !this.store.queriedPhysicalStudyIds.result!.includes(
                'msk_spectrum_tme_2022'
            )
        ) {
            return null;
        }

        return (
            <MSKTab
                key={StudyViewPageTabKeyEnum.CELL_EXPLORER}
                id={StudyViewPageTabKeyEnum.CELL_EXPLORER}
                linkText="Cell Explorer"
                unmountOnHide={false}
            >
                <Observer>
                    {() => (
                        <IFramePostMessageLoader
                            url="https://cbioportal.github.io/cbioportal-cell-explorer/view"
                            height={window.innerHeight}
                            width="100%"
                            postMessageData={this.ccePostMessageData}
                        />
                    )}
                </Observer>
            </MSKTab>
        );
    }

    @computed get isStudyWideViewerTabActive(): boolean {
        return (this.resourceTableStore.tabs.result || []).some(
            tab =>
                isStudyWideResource(tab) &&
                (this.store.currentTab as string) ===
                    getStudyViewResourceTableTabId(tab.resourceId)
        );
    }

    @computed get hasNewResourceTabs(): boolean {
        return this.resourceTableStore.visibleTabs.length > 0;
    }

    @computed get customTabs() {
        return buildCustomTabs(this.customTabsConfigs);
    }

    @computed get bookmarkModal() {
        // urls have a length limit after which browser will fail to read them
        // when the url WITH FILTERS exceed this length, the only option is to make a virtual
        // study with filtered cohort
        // this will NOT show any fitlers, but it's the best we can do right now
        if (this.studyViewFullUrlWithFilter.length > MAX_URL_LENGTH) {
            return (
                <VirtualStudyModal
                    appStore={this.props.appStore}
                    pageStore={this.store}
                    message={
                        <div className={'alert alert-warning'}>
                            The url is too long to share. Please consider making
                            a virtual study containing the selected samples.
                        </div>
                    }
                    onHide={this.toggleBookmarkModal}
                />
            );
        } else {
            return (
                <BookmarkModal
                    onHide={this.toggleBookmarkModal}
                    title={'Bookmark this filter'}
                    urlPromise={this.getBookmarkUrl()}
                />
            );
        }
    }

    content() {
        const hideClinicalTab =
            getServerConfig().skin_hide_clinical_data_tab_study_view === true;
        return (
            <div className="studyView">
                {this.showBookmarkModal && this.bookmarkModal}

                {this.shareLinkModal && (
                    <BookmarkModal
                        onHide={this.toggleShareLinkModal}
                        //onRequestVirtualStudy={this.togg}
                        title={
                            this.sharedGroups.length > 1
                                ? `Share ${this.sharedGroups.length} Groups`
                                : 'Share Group'
                        }
                        urlPromise={this.getShareBookmarkUrl}
                        description={
                            'Please send the following link to users with whom you want to share the selected group(s).'
                        }
                    />
                )}
                {this.shareCustomDataLinkModal && (
                    <BookmarkModal
                        onHide={this.toggleShareCustomDataLinkModal}
                        title={'Share custom data'}
                        urlPromise={this.getShareCustomChartBookmarkUrl}
                        description={
                            'Please send the following link to users with whom you want to share the selected custom data'
                        }
                    />
                )}

                {this.store.comparisonConfirmationModal}
                {this.store.queriedSampleIdentifiers.isComplete &&
                    this.store.invalidSampleIds.isComplete &&
                    this.store.unknownQueriedIds.isComplete &&
                    this.store.displayedStudies.isComplete &&
                    this.store.queriedPhysicalStudies.isComplete &&
                    this.store.shouldDisplaySampleTreatments.isComplete &&
                    this.store.queriedPhysicalStudies.result.length > 0 && (
                        <div>
                            <StudyPageHeader
                                store={this.store}
                                onBookmarkClick={this.onBookmarkClick}
                            />

                            {
                                // this is hidden, it's just to eagerly load
                            }
                            <div className={'hide'}>
                                {this.store.dataWithCount.isComplete}
                            </div>

                            <div className={styles.mainTabs}>
                                <MSKTabs
                                    id="studyViewTabs"
                                    activeTabId={this.store.currentTab}
                                    onTabClick={(id: string) =>
                                        this.handleTabChange(id)
                                    }
                                    className="mainTabs"
                                    unmountOnHide={false}
                                    getPaginationWidth={() => {
                                        return this.toolbarLeft;
                                    }} // dont run into other study view UI
                                    contentWindowExtra={
                                        // Study Page Help covers neither Similarity Maps (cast: StudyViewPageTabKey has no EMBEDDINGS) nor an embedded resource, which would sit under it.
                                        (this.store.currentTab as string) !==
                                            StudyViewPageTabKeyEnum.EMBEDDINGS &&
                                        !this.isStudyWideViewerTabActive ? (
                                            <HelpWidget
                                                path={
                                                    this.props.routing.location
                                                        .pathname
                                                }
                                            />
                                        ) : (
                                            undefined
                                        )
                                    }
                                    hrefRoot={buildCBioPortalPageUrl('study')}
                                >
                                    <MSKTab
                                        key={0}
                                        id={StudyViewPageTabKeyEnum.SUMMARY}
                                        linkText={
                                            StudyViewPageTabDescriptions.SUMMARY
                                        }
                                    >
                                        <StudySummaryTab store={this.store} />
                                    </MSKTab>
                                    <MSKTab
                                        key={1}
                                        id={
                                            StudyViewPageTabKeyEnum.CLINICAL_DATA
                                        }
                                        linkText={
                                            StudyViewPageTabDescriptions.CLINICAL_DATA
                                        }
                                        hide={
                                            hideClinicalTab ||
                                            this.store.selectedSamples.result
                                                .length === 0
                                        }
                                    >
                                        <ClinicalDataTab store={this.store} />
                                    </MSKTab>
                                    <MSKTab
                                        key={2}
                                        id={StudyViewPageTabKeyEnum.HEATMAPS}
                                        linkText={
                                            StudyViewPageTabDescriptions.HEATMAPS
                                        }
                                        hide={
                                            this.store.MDACCHeatmapStudyMeta
                                                .result.length === 0
                                        }
                                    >
                                        <IFrameLoader
                                            className="mdacc-heatmap-iframe"
                                            url={`https://bioinformatics.mdanderson.org/TCGA/NGCHMPortal/?${this
                                                .store.MDACCHeatmapStudyMeta
                                                .result?.[0] || ''}`}
                                        />
                                    </MSKTab>
                                    <MSKTab
                                        key={3}
                                        id={StudyViewPageTabKeyEnum.CN_SEGMENTS}
                                        linkText={
                                            StudyViewPageTabDescriptions.CN_SEGMENTS
                                        }
                                        hide={
                                            this.store.hasCNSegmentData
                                                .isPending ||
                                            !this.store.hasCNSegmentData.result
                                        }
                                    >
                                        <CNSegments store={this.store} />
                                    </MSKTab>
                                    <MSKTab
                                        key={4}
                                        id={
                                            StudyViewPageTabKeyEnum.FILES_AND_LINKS
                                        }
                                        linkText={
                                            this.visibleResourceDefinitions
                                                .length === 1
                                                ? this
                                                      .visibleResourceDefinitions[0]
                                                      .displayName
                                                : RESOURCES_TAB_NAME
                                        }
                                        hide={
                                            !this.shouldShowResources ||
                                            this.hasNewResourceTabs
                                        }
                                    >
                                        <div>
                                            <ResourcesTab
                                                store={this.store}
                                                openResource={this.openResource}
                                            />
                                        </div>
                                    </MSKTab>
                                    <MSKTab
                                        key={5}
                                        id={StudyViewPageTabKeyEnum.PLOTS}
                                        linkText={
                                            StudyViewPageTabDescriptions.PLOTS
                                        }
                                    >
                                        <PlotsTabWrapper
                                            store={this.store}
                                            urlWrapper={this.urlWrapper}
                                        />
                                    </MSKTab>
                                    <MSKTab
                                        key={6}
                                        id={StudyViewPageTabKeyEnum.EMBEDDINGS}
                                        linkText={
                                            <span>
                                                {
                                                    StudyViewPageTabDescriptions.EMBEDDINGS
                                                }{' '}
                                                <strong className={'beta-text'}>
                                                    Beta!
                                                </strong>
                                            </span>
                                        }
                                        hide={!this.hasEmbeddingSupport}
                                    >
                                        <EmbeddingsTab store={this.store} />
                                    </MSKTab>

                                    {this.resourceTabs.component}
                                    {this.cceTab}
                                    {this.customTabs}
                                </MSKTabs>

                                <div
                                    ref={this.toolbarRef}
                                    className={styles.absolutePanel}
                                >
                                    <Observer>
                                        {() => {
                                            // create element here to get correct mobx subscriber list
                                            const summary = (
                                                <StudyResultsSummary
                                                    store={this.store}
                                                    appStore={
                                                        this.props.appStore
                                                    }
                                                    loadingComplete={
                                                        this.chartDataPromises
                                                            .isComplete
                                                    }
                                                />
                                            );
                                            const buttons = (
                                                <ActionButtons
                                                    store={this.store}
                                                    appStore={
                                                        this.props.appStore
                                                    }
                                                    loadingComplete={
                                                        this.chartDataPromises
                                                            .isComplete
                                                    }
                                                />
                                            );
                                            return (
                                                <div
                                                    className={
                                                        styles.studyFilterResult
                                                    }
                                                >
                                                    <If
                                                        condition={
                                                            this.store
                                                                .selectedSamples
                                                                .isComplete
                                                        }
                                                    >
                                                        <Then>
                                                            {summary}
                                                            {buttons}
                                                            {
                                                                // this is hidden, it's just to eagerly load
                                                            }
                                                            <div
                                                                className={
                                                                    'hide'
                                                                }
                                                            >
                                                                {
                                                                    this.store
                                                                        .dataWithCount
                                                                        .isComplete
                                                                }
                                                            </div>
                                                        </Then>
                                                        <Else>
                                                            <LoadingIndicator
                                                                isLoading={true}
                                                                size={'small'}
                                                                className={
                                                                    styles.selectedInfoLoadingIndicator
                                                                }
                                                            />
                                                            {buttons}
                                                        </Else>
                                                    </If>
                                                </div>
                                            );
                                        }}
                                    </Observer>
                                    <div
                                        id="comparisonGroupManagerContainer"
                                        style={{
                                            display: 'flex',
                                            position: 'relative',
                                        }}
                                    >
                                        {this.enableCustomSelectionInTabs.includes(
                                            this.store.currentTab
                                        ) && (
                                            <>
                                                <DefaultTooltip
                                                    visible={
                                                        this
                                                            .showCustomSelectTooltip
                                                    }
                                                    trigger={['click']}
                                                    placement={'bottomLeft'}
                                                    onVisibleChange={visible =>
                                                        (this.showCustomSelectTooltip = !!visible)
                                                    }
                                                    destroyTooltipOnHide={true}
                                                    overlay={() => (
                                                        <div
                                                            style={{
                                                                width: '350px',
                                                            }}
                                                        >
                                                            <CustomCaseSelection
                                                                allSamples={
                                                                    this.store
                                                                        .samples
                                                                        .result
                                                                }
                                                                contentNormalizer={content => {
                                                                    return content
                                                                        .split(
                                                                            /[, ]+/
                                                                        ) // Split the content by either commas or spaces
                                                                        .map(
                                                                            line =>
                                                                                line.trim()
                                                                        ) // Remove extra spaces around each line
                                                                        .filter(
                                                                            line =>
                                                                                line.length >
                                                                                0
                                                                        ) // Remove empty lines
                                                                        .join(
                                                                            '\n'
                                                                        ); // Use newline as the final delimiter
                                                                }}
                                                                selectedSamples={
                                                                    this.store
                                                                        .selectedSamples
                                                                        .result
                                                                }
                                                                disableGrouping={
                                                                    true
                                                                }
                                                                caseIdAliases={
                                                                    this.store
                                                                        .caseIdAliases
                                                                }
                                                                queriedStudies={
                                                                    this.store
                                                                        .queriedPhysicalStudyIds
                                                                        .result
                                                                }
                                                                onSubmit={(
                                                                    chart: CustomChartData
                                                                ) => {
                                                                    this.showCustomSelectTooltip = false;
                                                                    this.store.updateCustomSelect(
                                                                        chart
                                                                    );
                                                                }}
                                                            />
                                                        </div>
                                                    )}
                                                >
                                                    <button
                                                        className={classNames(
                                                            'btn btn-primary btn-sm',
                                                            {
                                                                active: this
                                                                    .showCustomSelectTooltip,
                                                            }
                                                        )}
                                                        aria-pressed={
                                                            this
                                                                .showCustomSelectTooltip
                                                        }
                                                        data-test="custom-selection-button"
                                                        style={{
                                                            marginLeft: '10px',
                                                        }}
                                                    >
                                                        {getButtonNameWithDownPointer(
                                                            'Custom Selection'
                                                        )}
                                                    </button>
                                                </DefaultTooltip>
                                            </>
                                        )}
                                        {getServerConfig()
                                            .skin_show_settings_menu && (
                                            <DefaultTooltip
                                                trigger={['click']}
                                                placement={'bottomLeft'}
                                                overlay={
                                                    <SettingsMenu
                                                        store={this.store}
                                                        infoElement={
                                                            <AlterationMenuHeader
                                                                includeCnaTable={
                                                                    this.store
                                                                        .hasCnaProfileData
                                                                }
                                                            />
                                                        }
                                                        customDriverSourceName={
                                                            getServerConfig()
                                                                .oncoprint_custom_driver_annotation_binary_menu_label!
                                                        }
                                                        showDriverAnnotationSection={
                                                            this.store
                                                                .doShowDriverAnnotationSectionInGlobalMenu
                                                        }
                                                        showTierAnnotationSection={
                                                            this.store
                                                                .doShowTierAnnotationSectionInGlobalMenu
                                                        }
                                                    />
                                                }
                                                visible={
                                                    this
                                                        .showAlterationFilterTooltip
                                                }
                                                onVisibleChange={visible => {
                                                    this.showAlterationFilterTooltip = !!visible;
                                                }}
                                            >
                                                <button
                                                    data-test="AlterationFilterButton"
                                                    style={{
                                                        marginLeft: '10px',
                                                    }}
                                                    className="btn btn-primary btn-sm"
                                                >
                                                    {getButtonNameWithDownPointer(
                                                        'Alteration Filter'
                                                    )}
                                                </button>
                                            </DefaultTooltip>
                                        )}
                                        {this.enableAddChartInTabs.includes(
                                            this.store.currentTab
                                        ) && (
                                            <AddChartButton
                                                buttonText={
                                                    this.addChartButtonText
                                                }
                                                store={this.store}
                                                currentTab={
                                                    this.store.currentTab
                                                }
                                                defaultActiveTab={
                                                    this.store
                                                        .showCustomDataSelectionUI
                                                        ? ChartMetaDataTypeEnum.CUSTOM_DATA
                                                        : ChartMetaDataTypeEnum.CLINICAL
                                                }
                                                addChartOverlayClassName="studyViewAddChartOverlay"
                                                disableCustomTab={
                                                    this.store.currentTab ===
                                                    StudyViewPageTabKeyEnum.CLINICAL_DATA
                                                }
                                                disableGeneSpecificTab={
                                                    this.store.currentTab ===
                                                    StudyViewPageTabKeyEnum.CLINICAL_DATA
                                                }
                                                disableGenericAssayTabs={
                                                    this.store.currentTab ===
                                                    StudyViewPageTabKeyEnum.CLINICAL_DATA
                                                }
                                                disableVariantAnnotationsTab={
                                                    this.store.currentTab ===
                                                    StudyViewPageTabKeyEnum.CLINICAL_DATA
                                                }
                                                showResetPopup={() => {
                                                    this.showReturnToDefaultChartListModal = true;
                                                }}
                                                openShareCustomDataUrlModal={
                                                    this
                                                        .openShareCustomDataUrlModal
                                                }
                                                isShareLinkModalVisible={
                                                    this
                                                        .shareCustomDataLinkModal
                                                }
                                            />
                                        )}

                                        <Modal
                                            bsSize={'small'}
                                            className="studyViewResetChartsModal"
                                            backdropClassName="studyViewResetChartsBackdrop"
                                            show={
                                                this
                                                    .showReturnToDefaultChartListModal
                                            }
                                            onHide={() => {
                                                this.showReturnToDefaultChartListModal = false;
                                            }}
                                            keyboard
                                        >
                                            <Modal.Header closeButton>
                                                <Modal.Title>
                                                    Reset charts
                                                </Modal.Title>
                                            </Modal.Header>
                                            <Modal.Body>
                                                <div>
                                                    Please confirm that you
                                                    would like to replace the
                                                    current charts with the
                                                    default list.
                                                </div>
                                            </Modal.Body>
                                            <Modal.Footer>
                                                <button
                                                    className="btn btn-primary btn-sm"
                                                    style={{
                                                        marginTop: '10px',
                                                        marginBottom: '0',
                                                    }}
                                                    onClick={() => {
                                                        this.store.resetToDefaultChartSettings();
                                                        this.showReturnToDefaultChartListModal = false;
                                                    }}
                                                >
                                                    Confirm
                                                </button>
                                                <button
                                                    className="btn btn-primary btn-sm"
                                                    style={{
                                                        marginTop: '10px',
                                                        marginBottom: '0',
                                                    }}
                                                    onClick={() => {
                                                        this.showReturnToDefaultChartListModal = false;
                                                    }}
                                                >
                                                    Cancel
                                                </button>
                                            </Modal.Footer>
                                        </Modal>

                                        {ServerConfigHelpers.sessionServiceIsEnabled() &&
                                            this.groupsButton}
                                    </div>
                                    <StudyViewPageSettingsMenu
                                        store={this.store}
                                    />
                                </div>
                            </div>
                        </div>
                    )}
            </div>
        );
    }

    private readonly body = MakeMobxView({
        await: () => [
            this.store.unknownQueriedIds,
            this.store.queriedPhysicalStudyIds,
        ],
        render: () => {
            // we can tell if there are any valid studies
            // by looking to see if there is anything in queriedPhysicalStudyIds
            // we have to do this because studyIds property has the virtualStudy id (in that setting)
            if (
                this.store.unknownQueriedIds.result.length &&
                this.store.queriedPhysicalStudyIds.result.length === 0
            ) {
                const pluralForm =
                    this.store.unknownQueriedIds.result.length > 1
                        ? 'Studies'
                        : 'Study';
                return (
                    <ErrorScreen
                        title={`Unknown/Unauthorized ${pluralForm}`}
                        body={`The following studies are unknown or you lack privileges to view them:
                            ${this.store.unknownQueriedIds.result.join(', ')}
                            `}
                    />
                );
            } else {
                return this.content();
            }
        },
    });

    componentWillUnmount(): void {
        this.store.destroy();
        clearInterval(this.toolbarLeftUpdater);
        if (this.resourceTableStoreDisposer) {
            this.resourceTableStoreDisposer();
        }
        if (this.legacyTabRedirectDisposer) {
            this.legacyTabRedirectDisposer();
        }
    }

    render() {
        return (
            <PageLayout
                noMargin={true}
                hideFooter={true}
                className={'subhead-dark'}
            >
                <LoadingIndicator
                    size={'big'}
                    isLoading={this.isLoading}
                    center={true}
                />
                {this.body.component}
                {!this.isLoading && (
                    <Tour
                        studies={this.isAnySampleSelected}
                        isLoggedIn={this.props.appStore.isLoggedIn}
                    />
                )}
            </PageLayout>
        );
    }
}
