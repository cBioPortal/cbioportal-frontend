import { MSKTab, MSKTabs } from 'shared/components/MSKTabs/MSKTabs';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import TimelineWrapper from 'pages/patientView/timeline/TimelineWrapper';
import WindowStore from 'shared/components/window/WindowStore';
import GenomicOverview from 'pages/patientView/genomicOverview/GenomicOverview';
import { defaultAlleleFrequencyHeaderTooltip } from 'pages/patientView/mutation/PatientViewMutationTable';
import { getServerConfig, ServerConfigHelpers } from 'config/config';
import StructuralVariantTableWrapper from 'pages/patientView/structuralVariant/StructuralVariantTableWrapper';
import CopyNumberTableWrapper from 'pages/patientView/copyNumberAlterations/CopyNumberTableWrapper';
import PatientViewMutationsTab from 'pages/patientView/mutation/PatientViewMutationsTab';
import PatientViewPathwayMapper from 'pages/patientView/pathwayMapper/PatientViewPathwayMapper';
import ClinicalInformationPatientTable from 'pages/patientView/clinicalInformation/ClinicalInformationPatientTable';
import ClinicalInformationSamples from 'pages/patientView/clinicalInformation/ClinicalInformationSamplesTable';
import ClinicalEventsTables from 'pages/patientView/timeline/ClinicalEventsTables';
import ResourcesTab, {
    RESOURCES_TAB_NAME,
} from 'pages/patientView/resources/ResourcesTab';
import PathologyReport from 'pages/patientView/pathologyReport/PathologyReport';
import IFrameLoader from 'shared/components/iframeLoader/IFrameLoader';
import { getDigitalSlideArchiveIFrameUrl } from 'shared/api/urls';
import TrialMatchTable from 'pages/patientView/trialMatch/TrialMatchTable';
import _ from 'lodash';
import MutationalSignaturesContainer from 'pages/patientView/mutationalSignatures/MutationalSignaturesContainer';
import MrnaTabContent from 'pages/patientView/mrna/MrnaTabContent';
import { FeatureFlagEnum } from 'shared/featureFlags';
import { buildCustomTabs } from 'shared/lib/customTabs/customTabHelpers';
import * as React from 'react';
import SampleManager from 'pages/patientView/SampleManager';
import PatientViewPage from 'pages/patientView/PatientViewPage';
import PatientViewUrlWrapper from 'pages/patientView/PatientViewUrlWrapper';
import { CompactVAFPlot } from 'pages/patientView/genomicOverview/CompactVAFPlot';
import {
    computeMutationFrequencyBySample,
    doesFrequencyExist,
} from 'pages/patientView/genomicOverview/GenomicOverviewUtils';
import genomicOverviewStyles from 'pages/patientView/genomicOverview/styles.module.scss';
import FeatureInstruction from 'shared/FeatureInstruction/FeatureInstruction';
import { HelpWidget } from 'shared/components/HelpWidget/HelpWidget';
import MutationTableWrapper from './mutation/MutationTableWrapper';
import { PatientViewPageInner } from 'pages/patientView/PatientViewPage';
import { Else, If } from 'react-if';
import { PatientViewPlotsTabWrapper } from './PatientViewPlotsTabWrapper';
import { buildFusionViewerTab } from './fusionViewer/fusionViewerPatientTab';
import PatientSimilarityMap from './similarityMap/PatientSimilarityMap';
import { getEmbeddingOptionsForSamples } from './similarityMap/PatientSimilarityMapUtils';
import { getLoadedEmbeddingOptions } from 'shared/components/embeddings/embeddingSources';
import PatientWsiSlidesTab from 'pages/patientView/PatientWsiSlidesTab';
import { capWsiViewerHeight } from 'cbioportal-wsi-viewer';
import { PatientViewPageTabs } from './PatientViewPageTabIds';
import { WsiPatientClinicalData } from 'shared/components/wsiViewer/wsiClinicalRows';
import { pathologySlidesEventTypeExtension } from 'shared/components/wsiViewer/pathologySlidesTimeline';
import { PatientViewPageStore } from './clinicalInformation/PatientViewPageStore';
import ImmuneSignatureTab from './immuneSignature/ImmuneSignatureTab';

export {
    PatientViewPageTabs,
    PatientViewResourceTabPrefix,
    PatientViewResourceTableTabPrefix,
    getPatientViewResourceTabId,
    getPatientViewResourceTableTabId,
    extractResourceIdFromTabId,
    extractResourceIdFromTableTabId,
} from './PatientViewPageTabIds';

/**
 * The page's clinical data for the slide viewer sidebar: `null` while it
 * loads, unset when the page does not hold every sample of the patient
 * (sample view), its attributes span other studies or a request failed, so
 * the viewer fetches it.
 */
export function wsiPatientClinicalData(
    store: PatientViewPageStore
): WsiPatientClinicalData | null | undefined {
    const {
        cohortStudyIds,
        clinicalAttributes,
        clinicalDataPatient,
        clinicalDataForSamples,
    } = store;
    if (!cohortStudyIds.isComplete) {
        return cohortStudyIds.isError ? undefined : null;
    }
    // The page's attributes are merged across the cohort's studies, keeping
    // the first study's definition of each; only a cohort of the patient's
    // own study is guaranteed to hold that study's priorities and names.
    const ownStudyOnly = cohortStudyIds.result.every(
        studyId => studyId === store.studyId
    );
    if (
        store.pageMode !== 'patient' ||
        !ownStudyOnly ||
        clinicalAttributes.isError ||
        clinicalDataPatient.isError ||
        clinicalDataForSamples.isError
    ) {
        return undefined;
    }
    if (
        !clinicalAttributes.isComplete ||
        !clinicalDataPatient.isComplete ||
        !clinicalDataForSamples.isComplete
    ) {
        return null;
    }
    return {
        attributes: clinicalAttributes.result,
        patientData: clinicalDataPatient.result,
        sampleData: clinicalDataForSamples.result,
    };
}

/** The tabs that show Patient Page Help. */
const TABS_WITH_HELP: string[] = [
    PatientViewPageTabs.Summary,
    PatientViewPageTabs.PathwayMapper,
    PatientViewPageTabs.ClinicalData,
];

export function patientViewTabs(
    pageInstance: PatientViewPageInner,
    urlWrapper: PatientViewUrlWrapper,
    sampleManager: SampleManager | null
) {
    return (
        <MSKTabs
            id="patientViewPageTabs"
            key={urlWrapper.hash}
            activeTabId={urlWrapper.activeTabId}
            onTabClick={(id: string) => urlWrapper.setActiveTab(id)}
            className="mainTabs"
            getPaginationWidth={WindowStore.getWindowWidth}
            contentWindowExtra={
                TABS_WITH_HELP.includes(urlWrapper.activeTabId) ? (
                    <HelpWidget path={urlWrapper.routing.location.pathname} />
                ) : (
                    undefined
                )
            }
        >
            {tabs(pageInstance, sampleManager, urlWrapper)}
        </MSKTabs>
    );
}

/**
 * The slide list's sample badges, one renderer per sample manager so the
 * list's memoized rows don't re-render with every tab render.
 */
const wsiSampleLabelRenderers = new WeakMap<
    SampleManager,
    (sampleId: string) => React.ReactNode
>();
function wsiSampleLabelRenderer(sampleManager: SampleManager) {
    let render = wsiSampleLabelRenderers.get(sampleManager);
    if (!render) {
        render = (sampleId: string) =>
            sampleManager.getComponentForSample(sampleId);
        wsiSampleLabelRenderers.set(sampleManager, render);
    }
    return render;
}

export function tabs(
    pageComponent: PatientViewPageInner,
    sampleManager: SampleManager | null,
    urlWrapper: PatientViewUrlWrapper
) {
    const tabs: JSX.Element[] = [];
    const tileServerUrl = getServerConfig().wsi_tile_server_url;
    const showPathologySlides = !!(
        tileServerUrl && pageComponent.shouldShowPathologySlides
    );
    // With the Pathology Slides tab, its slide events link to it from the
    // timeline and the Clinical Data tab.
    const eventTypeExtensions = showPathologySlides
        ? [
              pathologySlidesEventTypeExtension(
                  {
                      studyId: pageComponent.patientViewPageStore.studyId,
                      patientId: pageComponent.patientViewPageStore.patientId,
                  },
                  pageComponent.patientViewPageStore.sampleIds
              ),
          ]
        : undefined;
    tabs.push(
        <MSKTab key={0} id={PatientViewPageTabs.Summary} linkText="Summary">
            <LoadingIndicator
                isLoading={
                    pageComponent.patientViewPageStore.clinicalEvents.isPending
                }
            />

            {!!sampleManager &&
                pageComponent.patientViewPageStore.clinicalEvents.isComplete &&
                pageComponent.patientViewPageStore.clinicalEvents.result
                    .length > 0 && (
                    <div>
                        <div
                            style={{
                                marginTop: 20,
                                marginBottom: 20,
                            }}
                        >
                            <TimelineWrapper
                                // The timeline reads its extensions when it
                                // mounts; the slides tab can be decided later.
                                key={showPathologySlides ? 'slides' : 'events'}
                                eventTypeExtensions={eventTypeExtensions}
                                dataStore={
                                    pageComponent.patientViewMutationDataStore
                                }
                                caseMetaData={{
                                    color: sampleManager.sampleColors,
                                    label: sampleManager.sampleLabels,
                                    index: sampleManager.sampleIndex,
                                }}
                                data={
                                    pageComponent.patientViewPageStore
                                        .clinicalEvents.result
                                }
                                sampleManager={sampleManager}
                                width={WindowStore.size.width}
                                samples={
                                    pageComponent.patientViewPageStore.samples
                                        .result
                                }
                                mutationProfileId={
                                    pageComponent.patientViewPageStore
                                        .mutationMolecularProfileId.result!
                                }
                            />
                        </div>
                        <hr />
                    </div>
                )}

            <LoadingIndicator
                isLoading={
                    pageComponent.patientViewPageStore.mutationData.isPending ||
                    pageComponent.patientViewPageStore.cnaSegments.isPending ||
                    pageComponent.patientViewPageStore.sequencedSampleIdsInStudy
                        .isPending ||
                    pageComponent.patientViewPageStore
                        .sampleToMutationGenePanelId.isPending ||
                    pageComponent.patientViewPageStore
                        .sampleToDiscreteGenePanelId.isPending ||
                    pageComponent.patientViewPageStore.studies.isPending
                }
            />

            {pageComponent.patientViewPageStore.mutationData.isComplete &&
                pageComponent.patientViewPageStore.cnaSegments.isComplete &&
                pageComponent.patientViewPageStore.sequencedSampleIdsInStudy
                    .isComplete &&
                pageComponent.patientViewPageStore.sampleToMutationGenePanelId
                    .isComplete &&
                pageComponent.patientViewPageStore.sampleToDiscreteGenePanelId
                    .isComplete &&
                pageComponent.patientViewPageStore.studies.isComplete &&
                (pageComponent.patientViewPageStore
                    .mergedMutationDataFilteredByGene.length > 0 ||
                    pageComponent.patientViewPageStore.cnaSegments.result
                        .length > 0) &&
                sampleManager && (
                    <FeatureInstruction
                        content={
                            'Click alteration for detail. Double-click to zoom.'
                        }
                        style={{ top: -10 }}
                    >
                        <GenomicOverview
                            store={pageComponent.patientViewPageStore}
                            onResetView={pageComponent.onResetViewClick}
                            mergedMutations={
                                pageComponent.patientViewPageStore
                                    .mergedMutationDataFilteredByGene
                            }
                            samples={
                                pageComponent.patientViewPageStore.samples
                                    .result
                            }
                            cnaSegments={
                                pageComponent.patientViewPageStore.cnaSegments
                                    .result
                            }
                            sampleOrder={sampleManager.sampleIndex}
                            sampleLabels={sampleManager.sampleLabels}
                            sampleColors={sampleManager.sampleColors}
                            sampleManager={sampleManager}
                            containerWidth={WindowStore.size.width - 20}
                            sampleIdToMutationGenePanelId={
                                pageComponent.patientViewPageStore
                                    .sampleToMutationGenePanelId.result
                            }
                            sampleIdToCopyNumberGenePanelId={
                                pageComponent.patientViewPageStore
                                    .sampleToDiscreteGenePanelId.result
                            }
                            onSelectGenePanel={
                                pageComponent.toggleGenePanelModal
                            }
                            disableTooltip={pageComponent.genePanelModal.isOpen}
                            // assuming that all studies have the same reference genome
                            genome={
                                pageComponent.patientViewPageStore.studies
                                    .result[0]?.referenceGenome
                            }
                        />
                        <hr />
                    </FeatureInstruction>
                )}

            <LoadingIndicator
                isLoading={
                    pageComponent.patientViewPageStore.mutationData.isPending ||
                    pageComponent.patientViewPageStore.uncalledMutationData
                        .isPending ||
                    pageComponent.patientViewPageStore.oncoKbAnnotatedGenes
                        .isPending ||
                    pageComponent.patientViewPageStore.studyIdToStudy.isPending
                }
            />

            <div data-test="patientview-mutation-table">
                <MutationTableWrapper
                    patientViewPageStore={pageComponent.patientViewPageStore}
                    dataStore={pageComponent.patientViewMutationDataStore}
                    sampleManager={sampleManager}
                    sampleIds={
                        sampleManager
                            ? sampleManager.getActiveSampleIdsInOrder()
                            : []
                    }
                    mergeOncoKbIcons={
                        pageComponent.mergeMutationTableOncoKbIcons
                    }
                    onOncoKbIconToggle={pageComponent.handleOncoKbIconToggle}
                    columnVisibility={
                        pageComponent.mutationTableColumnVisibility
                    }
                    onFilterGenes={pageComponent.onFilterGenesMutationTable}
                    columnVisibilityProps={{
                        onColumnToggled:
                            pageComponent.onMutationTableColumnVisibilityToggled,
                    }}
                    onSelectGenePanel={pageComponent.toggleGenePanelModal}
                    disableTooltip={pageComponent.genePanelModal.isOpen}
                    onRowClick={pageComponent.onMutationTableRowClick}
                    onRowMouseEnter={pageComponent.onMutationTableRowMouseEnter}
                    onRowMouseLeave={pageComponent.onMutationTableRowMouseLeave}
                    namespaceColumns={
                        pageComponent.patientViewMutationDataStore
                            .namespaceColumnConfig
                    }
                    columns={pageComponent.columns}
                    pageMode={pageComponent.patientViewPageStore.pageMode}
                    alleleFreqHeaderRender={
                        pageComponent.patientViewPageStore
                            .mergedMutationDataFilteredByGene.length > 0 &&
                        doesFrequencyExist(
                            computeMutationFrequencyBySample(
                                pageComponent.patientViewPageStore
                                    .mergedMutationDataFilteredByGene,
                                sampleManager?.sampleIndex || {}
                            )
                        )
                            ? (name: string) => (
                                  <CompactVAFPlot
                                      mergedMutations={
                                          pageComponent.patientViewPageStore
                                              .mergedMutationDataFilteredByGene
                                      }
                                      sampleManager={
                                          pageComponent.patientViewPageStore
                                              .sampleManager.result
                                      }
                                      sampleIdToMutationGenePanelId={
                                          pageComponent.patientViewPageStore
                                              .sampleToMutationGenePanelId
                                              .result
                                      }
                                      sampleIdToCopyNumberGenePanelId={
                                          pageComponent.patientViewPageStore
                                              .sampleToDiscreteGenePanelId
                                              .result
                                      }
                                      tooltip={
                                          <div>
                                              {
                                                  defaultAlleleFrequencyHeaderTooltip
                                              }
                                          </div>
                                      }
                                      thumbnailComponent={
                                          <span
                                              style={{
                                                  display: 'inline-flex',
                                              }}
                                          >
                                              <span>{name}</span>
                                              <span
                                                  className={
                                                      genomicOverviewStyles.compactVafPlot
                                                  }
                                              >
                                                  {
                                                      CompactVAFPlot
                                                          .defaultProps
                                                          .thumbnailComponent
                                                  }
                                              </span>
                                          </span>
                                      }
                                  />
                              )
                            : undefined
                    }
                />
            </div>

            <hr />

            <StructuralVariantTableWrapper
                store={pageComponent.patientViewPageStore}
                onSelectGenePanel={pageComponent.toggleGenePanelModal}
                mergeOncoKbIcons={pageComponent.mergeMutationTableOncoKbIcons}
                onOncoKbIconToggle={pageComponent.handleOncoKbIconToggle}
                enableOncoKb={getServerConfig().show_oncokb}
                sampleIds={
                    sampleManager
                        ? sampleManager.getActiveSampleIdsInOrder()
                        : []
                }
                namespaceColumns={
                    pageComponent.patientViewPageStore.namespaceColumnConfig
                        .structVar
                }
                customDriverName={
                    getServerConfig()
                        .oncoprint_custom_driver_annotation_binary_menu_label!
                }
                customDriverDescription={
                    getServerConfig()
                        .oncoprint_custom_driver_annotation_binary_menu_description!
                }
                customDriverTiersName={
                    getServerConfig()
                        .oncoprint_custom_driver_annotation_tiers_menu_label!
                }
                customDriverTiersDescription={
                    getServerConfig()
                        .oncoprint_custom_driver_annotation_tiers_menu_description!
                }
            />

            <hr />

            {pageComponent.patientViewPageStore.studyIdToStudy.isComplete &&
                pageComponent.patientViewPageStore.genePanelIdToEntrezGeneIds
                    .isComplete &&
                pageComponent.patientViewPageStore.referenceGenes.isComplete &&
                pageComponent.patientViewPageStore.discreteMolecularProfile
                    .isComplete &&
                pageComponent.patientViewPageStore
                    .genePanelDataByMolecularProfileIdAndSampleId
                    .isComplete && (
                    <div data-test="patientview-copynumber-table">
                        <If
                            condition={
                                pageComponent.patientViewPageStore
                                    .discreteMolecularProfile.result
                            }
                        >
                            <Else>
                                <div className="alert alert-info" role="alert">
                                    Study is not profiled for copy number
                                    alterations.
                                </div>
                            </Else>
                            <CopyNumberTableWrapper
                                pageStore={pageComponent.patientViewPageStore}
                                dataStore={
                                    pageComponent.patientViewCnaDataStore
                                }
                                sampleIds={
                                    sampleManager
                                        ? sampleManager.getActiveSampleIdsInOrder()
                                        : []
                                }
                                sampleManager={sampleManager}
                                enableOncoKb={getServerConfig().show_oncokb}
                                columnVisibility={
                                    pageComponent.cnaTableColumnVisibility
                                }
                                onFilterGenes={
                                    pageComponent.onFilterGenesCopyNumberTable
                                }
                                columnVisibilityProps={{
                                    onColumnToggled:
                                        pageComponent.onCnaTableColumnVisibilityToggled,
                                }}
                                onSelectGenePanel={
                                    pageComponent.toggleGenePanelModal
                                }
                                disableTooltip={
                                    pageComponent.genePanelModal.isOpen
                                }
                                mergeOncoKbIcons={
                                    pageComponent.mergeMutationTableOncoKbIcons
                                }
                                onOncoKbIconToggle={
                                    pageComponent.handleOncoKbIconToggle
                                }
                                onRowClick={pageComponent.onCnaTableRowClick}
                                namespaceColumns={
                                    pageComponent.patientViewPageStore
                                        .namespaceColumnConfig.cna
                                }
                                customDriverName={
                                    getServerConfig()
                                        .oncoprint_custom_driver_annotation_binary_menu_label!
                                }
                                customDriverDescription={
                                    getServerConfig()
                                        .oncoprint_custom_driver_annotation_binary_menu_description!
                                }
                                customDriverTiersName={
                                    getServerConfig()
                                        .oncoprint_custom_driver_annotation_tiers_menu_label!
                                }
                                customDriverTiersDescription={
                                    getServerConfig()
                                        .oncoprint_custom_driver_annotation_tiers_menu_description!
                                }
                            />
                        </If>
                    </div>
                )}
        </MSKTab>
    );

    !!sampleManager &&
        pageComponent.patientViewPageStore.sampleIds.length > 1 &&
        pageComponent.patientViewPageStore.existsSomeMutationWithVAFData &&
        tabs.push(
            <MSKTab key={1} id="genomicEvolution" linkText="Genomic Evolution">
                <PatientViewMutationsTab
                    patientViewPageStore={pageComponent.patientViewPageStore}
                    mutationTableColumnVisibility={
                        pageComponent.mutationTableColumnVisibility
                    }
                    sampleIds={pageComponent.patientViewPageStore.sampleIds}
                    onMutationTableColumnVisibilityToggled={
                        pageComponent.onMutationTableColumnVisibilityToggled
                    }
                    sampleManager={sampleManager}
                    urlWrapper={pageComponent.urlWrapper}
                    mergeOncoKbIcons={
                        pageComponent.mergeMutationTableOncoKbIcons
                    }
                    onOncoKbIconToggle={pageComponent.handleOncoKbIconToggle}
                    customDriverName={
                        getServerConfig()
                            .oncoprint_custom_driver_annotation_binary_menu_label!
                    }
                    customDriverDescription={
                        getServerConfig()
                            .oncoprint_custom_driver_annotation_binary_menu_description!
                    }
                    customDriverTiersName={
                        getServerConfig()
                            .oncoprint_custom_driver_annotation_tiers_menu_label!
                    }
                    customDriverTiersDescription={
                        getServerConfig()
                            .oncoprint_custom_driver_annotation_tiers_menu_description!
                    }
                />
            </MSKTab>
        );

    // The mRNA and Plots tabs are gated by the MSKCC portal, or the
    // "patientMRNATab" feature flag (?featureFlags=patientMRNATab). When enabled
    // they normally appear only once the study is confirmed to have an mRNA
    // expression profile, so studies without one don't get empty tabs.
    //
    // Exception: when one of these tabs is the active (deep-linked) tab, show it
    // immediately — before the profile resolves — so the deep link doesn't
    // briefly fall back to (and flash) the Summary tab while the async profile
    // lookup is pending. The tab's own content renders a loader until the
    // profile/data loads, then either the plot or a "no mRNA data" message.
    const expressionTabsEnabled =
        getServerConfig().app_name === 'mskcc-portal' ||
        pageComponent.props.appStore.featureFlagStore.has(
            FeatureFlagEnum.PATIENT_MRNA_TAB
        );
    const activeTabIsExpressionTab =
        urlWrapper.activeTabId === PatientViewPageTabs.MRNA ||
        urlWrapper.activeTabId === PatientViewPageTabs.Plots;
    const mrnaProfilePromise =
        pageComponent.patientViewPageStore.plotsStore
            .mrnaExpressionMolecularProfile;
    const showExpressionTabs =
        expressionTabsEnabled &&
        (activeTabIsExpressionTab ||
            (mrnaProfilePromise.isComplete && !!mrnaProfilePromise.result));

    tabs.push(
        <MSKTab
            key={8}
            id={PatientViewPageTabs.PathwayMapper}
            linkText={'Pathways'}
        >
            {pageComponent.patientViewPageStore.geneticTrackData.isComplete &&
            pageComponent.patientViewPageStore
                .mergedMutationDataIncludingUncalledFilteredByGene ? (
                <PatientViewPathwayMapper
                    store={pageComponent.patientViewPageStore}
                    sampleManager={sampleManager}
                />
            ) : (
                <LoadingIndicator isLoading={true} size={'big'} center={true} />
            )}
        </MSKTab>
    );

    tabs.push(
        <MSKTab
            key={2}
            id={PatientViewPageTabs.ClinicalData}
            linkText="Clinical Data"
            className={'patient-clinical-data-tab'}
        >
            <div className="clearfix">
                <h3 className={'pull-left'}>Patient</h3>
                {pageComponent.patientViewPageStore.clinicalDataPatient
                    .isComplete && (
                    <ClinicalInformationPatientTable
                        showTitleBar={true}
                        data={
                            pageComponent.patientViewPageStore
                                .clinicalDataPatient.result
                        }
                    />
                )}
            </div>

            <div className="clearfix">
                <h3 className={'pull-left'}>Samples</h3>
                {pageComponent.patientViewPageStore.clinicalDataGroupedBySample
                    .isComplete && (
                    <ClinicalInformationSamples
                        samples={
                            pageComponent.patientViewPageStore
                                .clinicalDataGroupedBySample.result!
                        }
                    />
                )}
            </div>

            <h2 className={'divider'}>Timeline Data</h2>

            {pageComponent.patientViewPageStore.clinicalEvents.isComplete && (
                <ClinicalEventsTables
                    clinicalEvents={
                        pageComponent.patientViewPageStore.clinicalEvents.result
                    }
                    eventTypeExtensions={eventTypeExtensions}
                />
            )}
        </MSKTab>
    );

    if (tileServerUrl && showPathologySlides) {
        tabs.push(
            <MSKTab
                key={6}
                id={PatientViewPageTabs.WSIHESlides}
                linkText="Pathology Slides"
                unmountOnHide={false}
            >
                <PatientWsiSlidesTab
                    query={{
                        sampleId: urlWrapper.query.sampleId,
                        ...urlWrapper.pathologySlideScope,
                    }}
                    patientId={pageComponent.patientViewPageStore.patientId}
                    studyId={pageComponent.patientViewPageStore.studyId}
                    tileServerUrl={tileServerUrl}
                    userName={pageComponent.props.appStore.userName}
                    height={capWsiViewerHeight(
                        WindowStore.size.height - 220,
                        WindowStore.size.width
                    )}
                    hidden={
                        urlWrapper.activeTabId !==
                        PatientViewPageTabs.WSIHESlides
                    }
                    clinicalEvents={
                        pageComponent.patientViewPageStore.clinicalEvents.result
                    }
                    clinicalData={wsiPatientClinicalData(
                        pageComponent.patientViewPageStore
                    )}
                    renderSampleLabel={
                        sampleManager
                            ? wsiSampleLabelRenderer(sampleManager)
                            : undefined
                    }
                />
            </MSKTab>
        );
    }

    if (pageComponent.shouldShowResources && !pageComponent.hasNewResourceTabs)
        tabs.push(
            <MSKTab
                key={4}
                id={PatientViewPageTabs.FilesAndLinks}
                linkText={RESOURCES_TAB_NAME}
            >
                <div>
                    <ResourcesTab
                        store={pageComponent.patientViewPageStore}
                        sampleManager={
                            pageComponent.patientViewPageStore.sampleManager
                                .result!
                        }
                    />
                </div>
            </MSKTab>
        );

    tabs.push(
        <MSKTab
            key={3}
            id={PatientViewPageTabs.PathologyReport}
            linkText="Pathology Report"
            hide={!pageComponent.shouldShowPathologyReport}
        >
            <div>
                {pageComponent.patientViewPageStore.pathologyReport
                    .isComplete && (
                    <PathologyReport
                        iframeHeight={WindowStore.size.height - 220}
                        pdfs={
                            pageComponent.patientViewPageStore.pathologyReport
                                .result
                        }
                    />
                )}
            </div>
        </MSKTab>
    );

    tabs.push(
        <MSKTab
            key={5}
            id={PatientViewPageTabs.TissueImage}
            linkText="Tissue Image"
            hide={pageComponent.hideTissueImageTab}
        >
            <div>
                <IFrameLoader
                    height={WindowStore.size.height - 220}
                    url={getDigitalSlideArchiveIFrameUrl(
                        pageComponent.patientViewPageStore.patientId
                    )}
                />
            </div>
        </MSKTab>
    );

    pageComponent.shouldShowTrialMatch &&
        tabs.push(
            <MSKTab
                key={7}
                id={PatientViewPageTabs.TrialMatchTab}
                linkText="Matched Trials"
            >
                <TrialMatchTable
                    sampleManager={sampleManager}
                    detailedTrialMatches={
                        pageComponent.patientViewPageStore.detailedTrialMatches
                            .result
                    }
                    containerWidth={WindowStore.size.width - 20}
                />
            </MSKTab>
        );

    pageComponent.patientViewPageStore.hasMutationalSignatureData.result &&
        pageComponent.patientViewPageStore.initialMutationalSignatureVersion
            .isComplete &&
        tabs.push(
            <MSKTab
                key={8}
                id="mutationalSignatures"
                linkText="Mutational Signatures"
                hide={
                    pageComponent.patientViewPageStore
                        .mutationalSignatureMolecularProfiles.isPending ||
                    pageComponent.patientViewPageStore
                        .initialMutationalSignatureVersion.isPending ||
                    _.isEmpty(
                        pageComponent.patientViewPageStore
                            .mutationalSignatureDataGroupByVersion.result
                    )
                }
            >
                <MutationalSignaturesContainer
                    data={
                        pageComponent.patientViewPageStore
                            .mutationalSignatureDataGroupByVersion.result
                    }
                    profiles={
                        pageComponent.patientViewPageStore
                            .mutationalSignatureMolecularProfiles.result
                    }
                    onVersionChange={
                        pageComponent.onMutationalSignatureVersionChange
                    }
                    version={
                        pageComponent.patientViewPageStore
                            .selectedMutationalSignatureVersion
                    }
                    dataCount={
                        pageComponent.patientViewPageStore
                            .mutationalSignatureCountDataGroupedByVersion.result
                    }
                    sample={
                        pageComponent.patientViewPageStore
                            .selectedSampleMutationalSignatureData
                    }
                    samples={
                        pageComponent.patientViewPageStore
                            .samplesWithDataAvailable
                    }
                    samplesNotProfiled={
                        pageComponent.patientViewPageStore
                            .samplesNotProfiledForMutationalSignatures
                    }
                    onSampleChange={pageComponent.onSampleIdChange}
                />
            </MSKTab>
        );

    // The mRNA and Plots tabs share the same gating (see showExpressionTabs
    // above) and are kept adjacent in the tab bar.
    if (showExpressionTabs) {
        tabs.push(
            <MSKTab
                key={9}
                id={PatientViewPageTabs.MRNA}
                linkText={
                    <span>
                        mRNA <strong className={'beta-text'}>Beta!</strong>
                    </span>
                }
            >
                <MrnaTabContent
                    store={pageComponent.patientViewPageStore}
                    sampleManager={sampleManager}
                />
            </MSKTab>
        );
        tabs.push(
            <MSKTab
                key={10}
                id={PatientViewPageTabs.Plots}
                linkText={
                    <span>
                        Plots <strong className={'beta-text'}>Beta!</strong>
                    </span>
                }
            >
                {pageComponent.patientViewPageStore.samplesInCohort
                    .isComplete &&
                pageComponent.patientViewPageStore.highlightedCancerTypes
                    .isComplete &&
                pageComponent.patientViewPageStore
                    .highlightedDetailedCancerTypes.isComplete ? (
                    <PatientViewPlotsTabWrapper
                        store={pageComponent.patientViewPageStore}
                        urlWrapper={urlWrapper}
                    />
                ) : (
                    <LoadingIndicator
                        isLoading={true}
                        size={'big'}
                        center={true}
                    />
                )}
            </MSKTab>
        );
    }

    // Shown only when some sample has immune signature data. A deep-linked
    // tab stays visible while the data loads so the page doesn't fall back to
    // Summary in the meantime.
    const immuneSignatureBySample =
        pageComponent.patientViewPageStore.immuneSignatureStore
            .immuneSignatureBySample;
    const showImmuneSignatureTab = immuneSignatureBySample.isComplete
        ? Object.keys(immuneSignatureBySample.result).length > 0
        : urlWrapper.activeTabId === PatientViewPageTabs.ImmuneSignature;
    showImmuneSignatureTab &&
        tabs.push(
            <MSKTab
                key={11}
                id={PatientViewPageTabs.ImmuneSignature}
                linkText="Immune Signature"
            >
                {immuneSignatureBySample.isComplete ? (
                    <ImmuneSignatureTab
                        immuneSignatureBySample={immuneSignatureBySample.result}
                        sampleManager={sampleManager}
                    />
                ) : (
                    <LoadingIndicator
                        isLoading={true}
                        size={'big'}
                        center={true}
                    />
                )}
            </MSKTab>
        );

    // Shown once a loaded map holds one of this patient's samples, or at once
    // when deep-linked so the link doesn't fall back to Summary meanwhile. The
    // EMBEDDINGS flag now gates only the maps that ask for it, not the tab.
    const hasEmbeddingsFlag = pageComponent.props.appStore.featureFlagStore.has(
        FeatureFlagEnum.EMBEDDINGS
    );
    if (
        sampleManager &&
        (urlWrapper.activeTabId === PatientViewPageTabs.SimilarityMap ||
            getEmbeddingOptionsForSamples(
                getLoadedEmbeddingOptions({
                    studyIds: [pageComponent.patientViewPageStore.studyId],
                    hasFeatureFlag: hasEmbeddingsFlag,
                }),
                pageComponent.patientViewPageStore.studyId,
                sampleManager.getSampleIdsInOrder()
            ).length > 0)
    ) {
        tabs.push(
            <MSKTab
                key={12}
                id={PatientViewPageTabs.SimilarityMap}
                linkText={
                    <span>
                        Similarity Map{' '}
                        <strong className={'beta-text'}>Beta!</strong>
                    </span>
                }
            >
                <PatientSimilarityMap
                    studyId={pageComponent.patientViewPageStore.studyId}
                    patientViewPageStore={pageComponent.patientViewPageStore}
                    sampleManager={sampleManager}
                    hasEmbeddingsFeatureFlag={hasEmbeddingsFlag}
                    urlWrapper={pageComponent.urlWrapper}
                />
            </MSKTab>
        );
    }

    pageComponent.resourceTabs.component &&
        /* @ts-ignore */
        tabs.push(...pageComponent.resourceTabs.component);

    // Shown whenever the patient has a drawable SV (see buildFusionViewerTab).
    if ((pageComponent.patientViewPageStore.studies.result || []).length > 0) {
        tabs.push(
            buildFusionViewerTab(
                PatientViewPageTabs.FusionViewer,
                pageComponent.patientViewPageStore.structuralVariantData,
                urlWrapper.activeTabId,
                pageComponent.patientViewPageStore.studies.result[0]
                    ?.referenceGenome,
                urlWrapper.query.fusionId,
                fusionId =>
                    // replace: clicking through fusions shouldn't flood history
                    urlWrapper.updateURL({ fusionId }, undefined, false, true)
            )
        );
    }

    tabs.push(...buildCustomTabs(pageComponent.customTabs));

    // {getServerConfig().custom_tabs &&
    //     getServerConfig()
    //         .custom_tabs.filter(
    //             (tab: any) =>
    //                 tab.location === 'PATIENT_PAGE'
    //         )
    //         .map((tab: any, i: number) => {
    //             return (
    //                 <MSKTab
    //                     key={getPatientViewResourceTabId(
    //                         'customTab' + i
    //                     )}
    //                     id={getPatientViewResourceTabId(
    //                         'customTab' + i
    //                     )}
    //                     unmountOnHide={
    //                         tab.unmountOnHide ===
    //                         true
    //                     }
    //                     onTabDidMount={div => {
    //                         this.customTabMountCallback(
    //                             div,
    //                             tab
    //                         );
    //                     }}
    //                     linkText={tab.title}
    //                 ></MSKTab>
    //             );
    //         })}

    return tabs;
}
