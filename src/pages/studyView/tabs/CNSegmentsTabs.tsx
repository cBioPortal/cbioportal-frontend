import * as React from 'react';
import { observer } from 'mobx-react';
import { computed, makeObservable } from 'mobx';

import { MSKTab, MSKTabs } from 'shared/components/MSKTabs/MSKTabs';
import { StudyViewPageStore } from '../StudyViewPageStore';
import StudyViewURLWrapper from '../StudyViewURLWrapper';
import CNSegments from './CNSegments';
import AscnCohortView from './ascnSegments/AscnCohortView';
import AscnMultiSampleAllelesView from './ascnSegments/AscnMultiSampleAllelesView';

export enum CNSegmentsSubTab {
    CN_SEGMENTS = 'cnSegments',
    COHORT_LEVEL_ASCN = 'cohortLevelAscn',
    MULTI_SAMPLE_ASCN = 'multiSampleAscn',
}

type CNSegmentsTabsProps = {
    store: StudyViewPageStore;
    urlWrapper: StudyViewURLWrapper;
};

@observer
export default class CNSegmentsTabs extends React.Component<
    CNSegmentsTabsProps,
    {}
> {
    constructor(props: CNSegmentsTabsProps) {
        super(props);
        makeObservable(this);
    }

    @computed get cnSegmentDataPending() {
        return this.props.store.hasCNSegmentData.isPending;
    }

    @computed get hasCNSegmentData() {
        const data = this.props.store.hasCNSegmentData;
        return !data.isPending && !!data.result;
    }

    @computed get ascnPending() {
        return this.props.store.ascnDataset.isPending;
    }

    @computed get hasAscnData() {
        const data = this.props.store.ascnDataset;
        return data.isComplete && !!data.result?.segments.length;
    }

    // While availability is still loading, the routed sub-tab stays active so
    // the selection doesn't jump around.
    @computed get activeSubTab(): CNSegmentsSubTab {
        const urlSubTab = this.props.urlWrapper.subTabId;
        if (
            urlSubTab === CNSegmentsSubTab.CN_SEGMENTS &&
            (this.cnSegmentDataPending || this.hasCNSegmentData)
        ) {
            return CNSegmentsSubTab.CN_SEGMENTS;
        }
        if (
            (urlSubTab === CNSegmentsSubTab.COHORT_LEVEL_ASCN ||
                urlSubTab === CNSegmentsSubTab.MULTI_SAMPLE_ASCN) &&
            (this.ascnPending || this.hasAscnData)
        ) {
            return urlSubTab;
        }
        return this.cnSegmentDataPending || this.hasCNSegmentData
            ? CNSegmentsSubTab.CN_SEGMENTS
            : CNSegmentsSubTab.COHORT_LEVEL_ASCN;
    }

    render() {
        return (
            <div style={{ padding: '10px 0' }}>
                <MSKTabs
                    id="cnSegmentsSubTabs"
                    activeTabId={this.activeSubTab}
                    onTabClick={this.props.urlWrapper.setSubTab}
                    className="secondaryNavigation"
                >
                    <MSKTab
                        key={0}
                        id={CNSegmentsSubTab.CN_SEGMENTS}
                        linkText="Log Ratio"
                        pending={this.cnSegmentDataPending}
                        hide={!this.hasCNSegmentData}
                    >
                        <CNSegments store={this.props.store} />
                    </MSKTab>
                    <MSKTab
                        key={1}
                        id={CNSegmentsSubTab.COHORT_LEVEL_ASCN}
                        linkText="Allele-Specific: Cohort"
                        pending={this.ascnPending}
                        hide={!this.hasAscnData}
                    >
                        <AscnCohortView store={this.props.store} />
                    </MSKTab>
                    <MSKTab
                        key={2}
                        id={CNSegmentsSubTab.MULTI_SAMPLE_ASCN}
                        linkText="Allele-Specific: Samples"
                        pending={this.ascnPending}
                        hide={!this.hasAscnData}
                    >
                        <AscnMultiSampleAllelesView store={this.props.store} />
                    </MSKTab>
                </MSKTabs>
            </div>
        );
    }
}
