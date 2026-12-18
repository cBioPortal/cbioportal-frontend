import * as React from 'react';
import { computed, makeObservable, observable } from 'mobx';
import { observer } from 'mobx-react';
import { PatientViewPageStore } from '../clinicalInformation/PatientViewPageStore';
import LazyMobXTable, {
    Column,
} from 'shared/components/lazyMobXTable/LazyMobXTable';
import TumorColumnFormatter from '../mutation/column/TumorColumnFormatter';
import HeaderIconMenu from '../mutation/HeaderIconMenu';
import GeneFilterMenu from '../mutation/GeneFilterMenu';
import PanelColumnFormatter from 'shared/components/mutationTable/column/PanelColumnFormatter';
import _ from 'lodash';
import { MakeMobxView } from 'shared/components/MobxView';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import ErrorMessage from 'shared/components/ErrorMessage';
import AnnotationColumnFormatter from './column/AnnotationColumnFormatter';
import { getServerConfig } from 'config/config';
import { ServerConfigHelpers } from 'config/config';
import ChromosomeColumnFormatter from 'shared/components/mutationTable/column/ChromosomeColumnFormatter';
import { DownloadControlOption, remoteData } from 'cbioportal-frontend-commons';
import {
    calculateOncoKbContentPadding,
    calculateOncoKbContentWidthWithInterval,
    DEFAULT_ONCOKB_CONTENT_WIDTH,
} from 'shared/lib/AnnotationColumnUtils';
import { StructuralVariant } from 'cbioportal-ts-api-client';
import { MutationStatus } from 'react-mutation-mapper';
import { getSamplesProfiledStatus } from 'pages/patientView/PatientViewPageUtils';
import SampleNotProfiledAlert from 'shared/components/SampleNotProfiledAlert';
import { NamespaceColumnConfig } from 'shared/components/namespaceColumns/NamespaceColumnConfig';
import { classifyFrameStatus } from 'pages/patientView/fusionViewer/data/frameStatus';
import { createNamespaceColumns } from 'shared/components/namespaceColumns/namespaceColumnsUtils';
import CustomDriverTierColumnFormatter from './column/CustomDriverTierColumnFormatter';
import CustomDriverColumnFormatter from './column/CustomDriverColumnFormatter';

export interface IStructuralVariantTableWrapperProps {
    store: PatientViewPageStore;
    onSelectGenePanel?: (name: string) => void;
    mergeOncoKbIcons?: boolean;
    sampleIds: string[];
    enableOncoKb: boolean;
    onOncoKbIconToggle: (mergeIcons: boolean) => void;
    namespaceColumns?: NamespaceColumnConfig;
    customDriverName?: string;
    customDriverDescription?: string;
    customDriverTiersName?: string;
    customDriverTiersDescription?: string;
}

type SVTableColumn = Column<StructuralVariant[]> & { order: number };

type StructuralVariantField = keyof StructuralVariant;

interface IStructuralVariantFieldColumnConfig {
    field: StructuralVariantField;
    name: string;
    order: number;
    visible?: boolean;
}

class StructuralVariantTableComponent extends LazyMobXTable<
    StructuralVariant[]
> {}

const ANNOTATION_ELEMENT_ID = 'sv-annotation';

const ADDITIONAL_STRUCTURAL_VARIANT_FIELD_COLUMNS: IStructuralVariantFieldColumnConfig[] = [
    { field: 'comments', name: 'Comments', order: 81 },
    { field: 'dnaSupport', name: 'DNA Support', order: 82 },
    { field: 'driverFilter', name: 'Driver Filter', order: 83 },
    { field: 'driverFilterAnn', name: 'Driver Filter Annotation', order: 84 },
    { field: 'driverTiersFilter', name: 'Driver Tiers Filter', order: 85 },
    {
        field: 'driverTiersFilterAnn',
        name: 'Driver Tiers Filter Annotation',
        order: 86,
    },
    { field: 'length', name: 'Length', order: 87 },
    {
        field: 'molecularProfileId',
        name: 'Molecular Profile Id',
        order: 88,
    },
    { field: 'ncbiBuild', name: 'NCBI Build', order: 89 },
    {
        field: 'normalPairedEndReadCount',
        name: 'Normal Paired End Read Count',
        order: 90,
    },
    { field: 'normalReadCount', name: 'Normal Read Count', order: 91 },
    {
        field: 'normalSplitReadCount',
        name: 'Normal Split Read Count',
        order: 92,
    },
    {
        field: 'normalVariantCount',
        name: 'Normal Variant Count',
        order: 93,
    },
    { field: 'patientId', name: 'Patient Id', order: 94 },
    { field: 'rnaSupport', name: 'RNA Support', order: 95 },
    { field: 'sampleId', name: 'Sample Id', order: 96 },
    { field: 'site1Contig', name: 'Site1 Contig', order: 97 },
    { field: 'site1Description', name: 'Site1 Description', order: 98 },
    {
        field: 'site1EnsemblTranscriptId',
        name: 'Site1 Ensembl Transcript Id',
        order: 99,
    },
    { field: 'site1EntrezGeneId', name: 'Site1 Entrez Gene Id', order: 100 },
    { field: 'site1Region', name: 'Site1 Region', order: 101 },
    { field: 'site1RegionNumber', name: 'Site1 Region Number', order: 102 },
    { field: 'site2Contig', name: 'Site2 Contig', order: 103 },
    { field: 'site2Description', name: 'Site2 Description', order: 104 },
    {
        field: 'site2EffectOnFrame',
        name: 'Site2 Effect On Frame',
        order: 105,
    },
    {
        field: 'site2EnsemblTranscriptId',
        name: 'Site2 Ensembl Transcript Id',
        order: 106,
    },
    { field: 'site2EntrezGeneId', name: 'Site2 Entrez Gene Id', order: 107 },
    { field: 'site2Region', name: 'Site2 Region', order: 108 },
    { field: 'site2RegionNumber', name: 'Site2 Region Number', order: 109 },
    { field: 'studyId', name: 'Study Id', order: 110 },
    {
        field: 'tumorPairedEndReadCount',
        name: 'Tumor Paired End Read Count',
        order: 111,
    },
    { field: 'tumorReadCount', name: 'Tumor Read Count', order: 112 },
    {
        field: 'tumorSplitReadCount',
        name: 'Tumor Split Read Count',
        order: 113,
    },
    { field: 'tumorVariantCount', name: 'Tumor Variant Count', order: 114 },
    {
        field: 'namespaceColumns',
        name: 'Namespace Columns (Raw)',
        order: 117,
    },
];

@observer
export default class StructuralVariantTableWrapper extends React.Component<
    IStructuralVariantTableWrapperProps,
    {}
> {
    @observable mergeOncoKbIcons;
    @observable oncokbWidth = DEFAULT_ONCOKB_CONTENT_WIDTH;
    private oncokbInterval: any;

    constructor(props: IStructuralVariantTableWrapperProps) {
        super(props);
        makeObservable(this);

        // here we wait for the oncokb icons to fully finish rendering
        // then update the oncokb width in order to align annotation column header icons with the cell content
        this.oncokbInterval = calculateOncoKbContentWidthWithInterval(
            ANNOTATION_ELEMENT_ID,
            oncoKbContentWidth => {
                if (this.oncokbWidth !== oncoKbContentWidth)
                    this.oncokbWidth = oncoKbContentWidth;
            }
        );

        this.mergeOncoKbIcons = !!props.mergeOncoKbIcons;
    }

    public destroy() {
        clearInterval(this.oncokbInterval);
    }

    readonly columns = remoteData({
        await: () => [
            this.props.store.sampleManager,
            this.props.store.sampleToStructuralVariantGenePanelId,
            this.props.store.genePanelIdToEntrezGeneIds,
            this.props.store.structuralVariantTableShowGeneFilterMenu,
            this.props.store.oncoKbAnnotatedGenes,
            this.props.store.studyIdToStudy,
            this.props.store.oncoKbCancerGenes,
        ],
        invoke: async () => {
            const columns: SVTableColumn[] = [];
            const numSamples = this.props.store.sampleIds.length;

            if (numSamples >= 2) {
                columns.push({
                    name: 'Samples',
                    render: (d: StructuralVariant[]) => {
                        return TumorColumnFormatter.renderFunction(
                            d.map(datum => {
                                // if both are available, return both genes in an array
                                // otherwise, return whichever is available
                                const genes =
                                    datum.site1EntrezGeneId &&
                                    datum.site2EntrezGeneId
                                        ? [
                                              datum.site1EntrezGeneId,
                                              datum.site2EntrezGeneId,
                                          ]
                                        : datum.site1EntrezGeneId ||
                                          datum.site2EntrezGeneId;
                                return {
                                    sampleId: datum.sampleId,
                                    entrezGeneId: genes,
                                    sv: true,
                                };
                            }),
                            this.props.store.sampleManager.result!,
                            this.props.store
                                .sampleToStructuralVariantGenePanelId.result!,
                            this.props.store.genePanelIdToEntrezGeneIds.result!,
                            this.props.onSelectGenePanel
                        );
                    },
                    sortBy: (d: StructuralVariant[]) =>
                        TumorColumnFormatter.getSortValue(
                            d,
                            this.props.store.sampleManager.result!
                        ),
                    download: (d: StructuralVariant[]) =>
                        TumorColumnFormatter.getSample(d),
                    order: 20,
                    resizable: true,
                });
            }

            columns.push({
                name: 'Gene 1',
                render: (d: StructuralVariant[]) => (
                    <span data-test="sv-table-gene1-column">
                        {d[0].site1HugoSymbol}
                    </span>
                ),
                filter: (
                    d: StructuralVariant[],
                    filterString: string,
                    filterStringUpper: string
                ) => {
                    return (
                        d[0].site1HugoSymbol?.indexOf(filterStringUpper) > -1
                    );
                },
                download: (d: StructuralVariant[]) => d[0].site1HugoSymbol,
                sortBy: (d: StructuralVariant[]) => d[0].site1HugoSymbol,
                headerRender: (name: string) => {
                    return (
                        <HeaderIconMenu
                            name={name}
                            showIcon={
                                this.props.store
                                    .structuralVariantTableShowGeneFilterMenu
                                    .result
                            }
                        >
                            <GeneFilterMenu
                                onOptionChanged={
                                    this.props.store
                                        .onFilterGenesStructuralVariantTable
                                }
                                currentSelection={
                                    this.props.store
                                        .structuralVariantTableGeneFilterOption
                                }
                            />
                        </HeaderIconMenu>
                    );
                },
                visible: true,
                order: 30,
            });

            columns.push({
                name: 'Gene 2',
                render: (d: StructuralVariant[]) => (
                    <span data-test="sv-table-gene2-column">
                        {d[0].site2HugoSymbol}
                    </span>
                ),
                filter: (
                    d: StructuralVariant[],
                    filterString: string,
                    filterStringUpper: string
                ) => {
                    return (
                        (d[0].site2HugoSymbol || '').indexOf(
                            filterStringUpper
                        ) > -1
                    );
                },
                download: (d: StructuralVariant[]) => d[0].site2HugoSymbol,
                sortBy: (d: StructuralVariant[]) => d[0].site2HugoSymbol,
                headerRender: (name: string) => {
                    return (
                        <HeaderIconMenu
                            name={name}
                            showIcon={
                                this.props.store
                                    .structuralVariantTableShowGeneFilterMenu
                                    .result
                            }
                        >
                            <GeneFilterMenu
                                onOptionChanged={
                                    this.props.store
                                        .onFilterGenesStructuralVariantTable
                                }
                                currentSelection={
                                    this.props.store
                                        .structuralVariantTableGeneFilterOption
                                }
                            />
                        </HeaderIconMenu>
                    );
                },
                visible: true,
                order: 35,
            });

            const genePanelProps = (d: StructuralVariant[]) => ({
                data: d.map(datum => ({
                    sampleId: datum.sampleId,
                    entrezGeneId: datum.site1EntrezGeneId,
                })),
                sampleToGenePanelId: this.props.store
                    .sampleToStructuralVariantGenePanelId.result!,
                sampleManager: this.props.store.sampleManager.result!,
                genePanelIdToGene: this.props.store.genePanelIdToEntrezGeneIds
                    .result!,
                onSelectGenePanel: this.props.onSelectGenePanel,
            });

            columns.push({
                name: 'Gene panel',
                render: (d: StructuralVariant[]) =>
                    PanelColumnFormatter.renderFunction(genePanelProps(d)),
                download: (d: StructuralVariant[]) =>
                    PanelColumnFormatter.download(genePanelProps(d)),
                sortBy: (d: StructuralVariant[]) =>
                    PanelColumnFormatter.getGenePanelIds(genePanelProps(d)),
                visible: false,
                order: 40,
            });

            columns.push({
                name: 'Status',
                //Cell: (column: any) => <MutationStatus mutation={column.original} />,
                render: (d: StructuralVariant[]) => {
                    return (
                        <MutationStatus
                            value={d[0].svStatus}
                            displayValueMap={{
                                somatic: 's',
                                germline: 'g',
                            }}
                        />
                    );
                },
                download: (d: StructuralVariant[]) => (d[0] as any).svStatus,
                sortBy: (d: StructuralVariant[]) => 'no',
                visible: true,
                order: 40,
            });

            columns.push({
                name: 'Annotation',
                headerRender: (name: string) =>
                    AnnotationColumnFormatter.headerRender(
                        name,
                        this.oncokbWidth,
                        this.props.mergeOncoKbIcons,
                        this.props.onOncoKbIconToggle
                    ),
                render: (d: StructuralVariant[]) => (
                    <span id="sv-annotation">
                        {AnnotationColumnFormatter.renderFunction(d, {
                            uniqueSampleKeyToTumorType: this.props.store
                                .uniqueSampleKeyToTumorType,
                            oncoKbData: this.props.store
                                .structuralVariantOncoKbData,
                            oncoKbCancerGenes: this.props.store
                                .oncoKbCancerGenes,
                            usingPublicOncoKbInstance: this.props.store
                                .usingPublicOncoKbInstance,
                            mergeOncoKbIcons: this.props.mergeOncoKbIcons,
                            oncoKbContentPadding: calculateOncoKbContentPadding(
                                this.oncokbWidth
                            ),
                            enableOncoKb: this.props.enableOncoKb,
                            pubMedCache: this.props.store.pubMedCache,
                            enableCivic: false,
                            enableHotspot: false,
                            enableRevue: false,
                            userDisplayName: ServerConfigHelpers.getUserDisplayName(),
                            studyIdToStudy: this.props.store.studyIdToStudy
                                .result,
                        })}
                    </span>
                ),
                sortBy: (d: StructuralVariant[]) => {
                    return AnnotationColumnFormatter.sortValue(
                        d,
                        this.props.store.oncoKbCancerGenes,
                        this.props.store.usingPublicOncoKbInstance,
                        this.props.store.structuralVariantOncoKbData,
                        this.props.store.uniqueSampleKeyToTumorType
                    );
                },
                order: 45,
            });

            columns.push({
                name: this.props.customDriverName!,
                render: d => CustomDriverColumnFormatter.renderFunction(d),
                download: CustomDriverColumnFormatter.getTextValue,
                sortBy: (d: StructuralVariant[]) =>
                    CustomDriverColumnFormatter.sortValue(d),
                filter: (
                    d: StructuralVariant[],
                    filterString: string,
                    filterStringUpper: string
                ) =>
                    CustomDriverColumnFormatter.getTextValue(d)
                        .toUpperCase()
                        .includes(filterStringUpper),
                visible:
                    this.props.store.groupedStructuralVariantData.result
                        .length > 0 &&
                    this.props.store.groupedStructuralVariantData.result.some(
                        d =>
                            d[0].driverFilter !== undefined ||
                            d[0].driverFilterAnn !== undefined
                    ),
                tooltip: <span>{this.props.customDriverDescription!}</span>,
                defaultSortDirection: 'desc',
                order: 46,
            });

            columns.push({
                name: this.props.customDriverTiersName!,
                render: d => CustomDriverTierColumnFormatter.renderFunction(d),
                download: CustomDriverTierColumnFormatter.getTextValue,
                sortBy: (d: StructuralVariant[]) =>
                    CustomDriverTierColumnFormatter.getTextValue(d),
                filter: (
                    d: StructuralVariant[],
                    filterString: string,
                    filterStringUpper: string
                ) =>
                    CustomDriverTierColumnFormatter.getTextValue(d)
                        .toUpperCase()
                        .includes(filterStringUpper),
                visible:
                    this.props.store.groupedStructuralVariantData.result
                        .length > 0 &&
                    this.props.store.groupedStructuralVariantData.result.every(
                        d =>
                            d[0].driverFilter !== undefined ||
                            d[0].driverFilterAnn !== undefined
                    ),
                tooltip: <span>{this.props.customDriverTiersDescription}</span>,
                order: 47,
            });

            columns.push({
                name: 'Variant Class',
                render: (d: StructuralVariant[]) => (
                    <span>{d[0].variantClass}</span>
                ),
                filter: (
                    d: StructuralVariant[],
                    filterString: string,
                    filterStringUpper: string
                ) => {
                    return (
                        d[0].variantClass
                            .toUpperCase()
                            .indexOf(filterStringUpper) > -1
                    );
                },
                download: (d: StructuralVariant[]) => d[0].variantClass,
                sortBy: (d: StructuralVariant[]) => d[0].variantClass,
                visible: true,
                order: 50,
            });

            columns.push({
                name: 'Site1 Chromosome',
                render: (d: StructuralVariant[]) => (
                    <span>
                        {ChromosomeColumnFormatter.getData(
                            d.map(datum => ({ chr: datum.site1Chromosome }))
                        )}
                    </span>
                ),
                download: (d: StructuralVariant[]) =>
                    ChromosomeColumnFormatter.getData(
                        d.map(datum => ({ chr: datum.site1Chromosome }))
                    ) || '',
                sortBy: (d: StructuralVariant[]) =>
                    ChromosomeColumnFormatter.getSortValue(
                        d.map(datum => ({ chr: datum.site1Chromosome }))
                    ),
                filter: (
                    d: StructuralVariant[],
                    filterString: string,
                    filterStringUpper: string
                ) =>
                    (
                        ChromosomeColumnFormatter.getData(
                            d.map(datum => ({ chr: datum.site1Chromosome }))
                        ) + ''
                    )
                        .toUpperCase()
                        .includes(filterStringUpper),
                visible: false,
                order: 51,
            });

            columns.push({
                name: 'Site2 Chromosome',
                render: (d: StructuralVariant[]) => (
                    <span>
                        {ChromosomeColumnFormatter.getData(
                            d.map(datum => ({ chr: datum.site2Chromosome }))
                        )}
                    </span>
                ),
                download: (d: StructuralVariant[]) =>
                    ChromosomeColumnFormatter.getData(
                        d.map(datum => ({ chr: datum.site2Chromosome }))
                    ) || '',
                sortBy: (d: StructuralVariant[]) =>
                    ChromosomeColumnFormatter.getSortValue(
                        d.map(datum => ({ chr: datum.site2Chromosome }))
                    ),
                filter: (
                    d: StructuralVariant[],
                    filterString: string,
                    filterStringUpper: string
                ) =>
                    (
                        ChromosomeColumnFormatter.getData(
                            d.map(datum => ({ chr: datum.site2Chromosome }))
                        ) + ''
                    )
                        .toUpperCase()
                        .includes(filterStringUpper),
                visible: false,
                order: 52,
            });

            columns.push({
                name: 'Site1 Position',
                render: (d: StructuralVariant[]) => (
                    <span>{d[0].site1Position}</span>
                ),
                download: (d: StructuralVariant[]) => `${d[0].site1Position}`,
                sortBy: (d: StructuralVariant[]) => `${d[0].site1Position}`,
                visible: false,
                order: 55,
            });

            columns.push({
                name: 'Site2 Position',
                render: (d: StructuralVariant[]) => (
                    <span>{d[0].site2Position}</span>
                ),
                download: (d: StructuralVariant[]) => `${d[0].site2Position}`,
                sortBy: (d: StructuralVariant[]) => `${d[0].site2Position}`,
                visible: false,
                order: 65,
            });

            columns.push({
                name: 'Event Info',
                render: (d: StructuralVariant[]) => (
                    <span>{d[0].eventInfo}</span>
                ),
                download: (d: StructuralVariant[]) => d[0].eventInfo,
                sortBy: (d: StructuralVariant[]) => d[0].eventInfo,
                visible: true,
                order: 66,
            });

            columns.push({
                name: 'Effect on Frame',
                render: (d: StructuralVariant[]) => {
                    const f = classifyFrameStatus(d[0].site2EffectOnFrame);
                    return (
                        <span style={{ color: f.color }} title={f.label}>
                            {f.icon} {d[0].site2EffectOnFrame || 'NA'}
                        </span>
                    );
                },
                download: (d: StructuralVariant[]) =>
                    d[0].site2EffectOnFrame || '',
                sortBy: (d: StructuralVariant[]) =>
                    d[0].site2EffectOnFrame || '',
                filter: (d: StructuralVariant[], _f: string, up: string) =>
                    (d[0].site2EffectOnFrame || '').toUpperCase().indexOf(up) >
                    -1,
                visible: true,
                order: 67,
            });

            columns.push({
                name: 'Connection Type',
                render: (d: StructuralVariant[]) => (
                    <span>{d[0].connectionType}</span>
                ),
                download: (d: StructuralVariant[]) => d[0].connectionType,
                sortBy: (d: StructuralVariant[]) => d[0].connectionType,
                visible: true,
                order: 70,
            });

            columns.push({
                name: 'Breakpoint Type',
                render: (d: StructuralVariant[]) => (
                    <span>{d[0].breakpointType}</span>
                ),
                download: (d: StructuralVariant[]) => d[0].breakpointType,
                sortBy: (d: StructuralVariant[]) => d[0].breakpointType,
                visible: false,
                order: 75,
            });

            columns.push({
                name: 'Additional Annotation',
                render: (d: StructuralVariant[]) => (
                    <span>{d[0].annotation}</span>
                ),
                download: (d: StructuralVariant[]) => d[0].annotation,
                sortBy: (d: StructuralVariant[]) => d[0].annotation,
                visible: false,
                order: 80,
            });

            columns.push(...createAdditionalStructVarFieldColumns());

            columns.push(
                ...createStructVarNamespaceColumns(this.props.namespaceColumns)
            );

            //Adjust visibility
            const visibleColumnsProperty = getServerConfig()
                .skin_patient_view_structural_variant_table_columns_show_on_init;
            if (visibleColumnsProperty) {
                const visibleColumns = visibleColumnsProperty.split(',');
                columns.forEach(column => {
                    column.visible = visibleColumns.includes(column.name);
                });
            }

            return _.sortBy(columns, (c: SVTableColumn) => c.order);
        },
        default: [],
    });

    readonly tableUI = MakeMobxView({
        await: () => [
            this.props.store.structuralVariantProfile,
            this.props.store.groupedStructuralVariantData,
            this.props.store.genePanelDataByMolecularProfileIdAndSampleId,
            this.columns,
        ],
        render: () => {
            if (!this.props.store.structuralVariantProfile.result) {
                return (
                    <div className="alert alert-info" role="alert">
                        Study is not profiled for structural variants.
                    </div>
                );
            }

            const { someProfiled } = getSamplesProfiledStatus(
                this.props.sampleIds,
                this.props.store.genePanelDataByMolecularProfileIdAndSampleId
                    .result,
                this.props.store.structuralVariantProfile.result
                    ?.molecularProfileId
            );

            return (
                <>
                    <SampleNotProfiledAlert
                        sampleManager={this.props.store.sampleManager.result!}
                        genePanelDataByMolecularProfileIdAndSampleId={
                            this.props.store
                                .genePanelDataByMolecularProfileIdAndSampleId
                                .result
                        }
                        molecularProfiles={[
                            this.props.store.structuralVariantProfile.result!,
                        ]}
                    />
                    {someProfiled && (
                        <StructuralVariantTableComponent
                            columns={this.columns.result}
                            data={
                                this.props.store.groupedStructuralVariantData
                                    .result!
                            }
                            initialSortColumn={
                                getServerConfig()
                                    .skin_patient_view_tables_default_sort_column
                            }
                            initialSortDirection="desc"
                            initialItemsPerPage={10}
                            itemsLabel="Structural Variants"
                            itemsLabelPlural="Structural Variants"
                            showCountHeader={true}
                            showCopyDownload={
                                getServerConfig()
                                    .skin_hide_download_controls ===
                                DownloadControlOption.SHOW_ALL
                            }
                        />
                    )}
                </>
            );
        },
        renderPending: () => <LoadingIndicator isLoading={true} />,
        renderError: () => <ErrorMessage />,
    });

    public render() {
        return (
            <div data-test="patientview-structural-variant-table">
                {this.tableUI.component}
            </div>
        );
    }
}

function createStructVarNamespaceColumns(
    config?: NamespaceColumnConfig
): SVTableColumn[] {
    const namespaceColumnRecords = createNamespaceColumns(config);
    const namespaceColumns = Object.values(
        namespaceColumnRecords
    ) as SVTableColumn[];
    namespaceColumns.forEach(c => (c.visible = false));
    return namespaceColumns;
}

function createAdditionalStructVarFieldColumns(): SVTableColumn[] {
    return ADDITIONAL_STRUCTURAL_VARIANT_FIELD_COLUMNS.map(config => ({
        name: config.name,
        render: (d: StructuralVariant[]) => (
            <span>
                {formatStructuralVariantFieldValue(d[0]?.[config.field])}
            </span>
        ),
        download: (d: StructuralVariant[]) =>
            formatStructuralVariantFieldValue(d[0]?.[config.field]),
        sortBy: (d: StructuralVariant[]) =>
            getStructuralVariantSortValue(d[0]?.[config.field]),
        filter: (
            d: StructuralVariant[],
            filterString: string,
            filterStringUpper: string
        ) =>
            formatStructuralVariantFieldValue(d[0]?.[config.field])
                .toUpperCase()
                .includes(filterStringUpper),
        visible: config.visible ?? false,
        order: config.order,
    }));
}

function formatStructuralVariantFieldValue(value: unknown): string {
    if (value === null || value === undefined) {
        return '';
    }
    if (typeof value === 'object') {
        return JSON.stringify(value);
    }
    return `${value}`;
}

function getStructuralVariantSortValue(value: unknown): number | string {
    if (typeof value === 'number') {
        return value;
    }
    return formatStructuralVariantFieldValue(value).toUpperCase();
}
