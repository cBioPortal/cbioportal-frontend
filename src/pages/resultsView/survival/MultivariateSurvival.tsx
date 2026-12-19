import * as React from 'react';
import _ from 'lodash';
import { observer } from 'mobx-react';
import { action, computed, makeObservable, observable } from 'mobx';
import Select from 'react-select';
import {
    DownloadControlOption,
    DownloadControls,
    remoteData,
} from 'cbioportal-frontend-commons';
import {
    ClinicalAttribute,
    ClinicalData,
    ClinicalDataCountItem,
    Sample,
    StudyViewFilter,
} from 'cbioportal-ts-api-client';
import client from 'shared/api/cbioportalClientInstance';
import internalClient from 'shared/api/cbioportalInternalClientInstance';
import { getServerConfig } from 'config/config';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import ErrorMessage from 'shared/components/ErrorMessage';
import { PatientSurvival } from 'shared/model/PatientSurvival';
import {
    CoxFailure,
    CoxFailureReason,
    CoxModel,
    coxRegression,
} from './coxRegression';
import {
    CoxFactor,
    CoxInput,
    CoxRowType,
    getCoxInput,
    MAX_CATEGORIES_PER_FACTOR,
    UnusedFactorReason,
} from './coxFactors';
import ForestPlot from './ForestPlot';
import { isNullSurvivalClinicalDataValue } from './SurvivalUtil';

export interface IMultivariateSurvivalProps {
    patientSurvivals: PatientSurvival[];
    analysisGroups: { name: string; value: string }[];
    patientToAnalysisGroups: { [patientKey: string]: string[] };
    // The samples of the patients in the analysis groups
    samples: Pick<Sample, 'sampleId' | 'studyId'>[];
    clinicalAttributes: ClinicalAttribute[];
    title: string;
}

const GROUP_FACTOR_ID = 'comparison_group';
// With fewer events per covariate the estimates are often unreliable
const MIN_EVENTS_PER_COVARIATE = 10;

const UNUSED_FACTOR_MESSAGES: { [reason in UnusedFactorReason]: string } = {
    [UnusedFactorReason.NO_DATA]: 'has no data for these patients',
    [UnusedFactorReason.SINGLE_VALUE]:
        'has the same value for all patients with complete data',
    [UnusedFactorReason.TOO_MANY_CATEGORIES]: `has more than ${MAX_CATEGORIES_PER_FACTOR} categories`,
};

export function getAvailableAttributes(
    attributes: ClinicalAttribute[]
): ClinicalAttribute[] {
    return _.sortBy(
        _.uniqBy(
            attributes.filter(
                a =>
                    a.patientAttribute &&
                    !/_(STATUS|MONTHS)$/i.test(a.clinicalAttributeId)
            ),
            a => a.clinicalAttributeId
        ),
        a => a.displayName.toLowerCase()
    );
}

// Leaves out attributes that can't be a factor, such as identifiers and attributes
// with the same value for everyone
export function getUsableAttributes(
    attributes: ClinicalAttribute[],
    counts: ClinicalDataCountItem[]
): ClinicalAttribute[] {
    const valueCounts = _.mapValues(
        _.keyBy(counts, c => c.attributeId),
        item =>
            item.counts.filter(c => !isNullSurvivalClinicalDataValue(c.value))
                .length
    );
    return attributes.filter(({ clinicalAttributeId, datatype }) => {
        const valueCount = valueCounts[clinicalAttributeId] || 0;
        return (
            valueCount > 1 &&
            (datatype === 'NUMBER' || valueCount <= MAX_CATEGORIES_PER_FACTOR)
        );
    });
}

export function getClinicalFactor(
    attribute: ClinicalAttribute,
    data: Pick<ClinicalData, 'uniquePatientKey' | 'value'>[]
): CoxFactor {
    const { clinicalAttributeId: id, displayName: label, datatype } = attribute;
    const available = data.filter(
        d => !isNullSurvivalClinicalDataValue(d.value)
    );
    if (datatype === 'NUMBER') {
        return {
            id,
            label,
            type: 'numerical',
            valueByPatient: _.chain(available)
                .filter(d => Number.isFinite(Number(d.value)))
                .keyBy(d => d.uniquePatientKey)
                .mapValues(d => Number(d.value))
                .value(),
        };
    }
    return {
        id,
        label,
        type: 'categorical',
        valueByPatient: _.chain(available)
            .keyBy(d => d.uniquePatientKey)
            .mapValues(d => d.value.trim())
            .value(),
    };
}

export function getFailureMessage(failure: CoxFailure): string {
    const names = failure.covariateNames.join(', ');
    switch (failure.reason) {
        case CoxFailureReason.NO_EVENTS:
            return 'There are no events among the patients with complete data.';
        case CoxFailureReason.COLLINEAR:
            return `The effect of ${names} can't be told apart from the other factors. Remove one of them.`;
        case CoxFailureReason.INFINITE_COEFFICIENT:
            return `The hazard ratio of ${names} can't be estimated, because it separates the patients with events from the others.`;
        case CoxFailureReason.NOT_CONVERGED:
            return "The model can't be fitted to these factors.";
    }
}

export function getDownloadData(input: CoxInput, model: CoxModel): string {
    const covariates = _.keyBy(model.covariates, c => c.name);
    const header = [
        'Factor',
        'Category',
        'Patients',
        'Events',
        'Hazard Ratio',
        '95% CI Lower',
        '95% CI Upper',
        'p-Value',
        'Note',
    ];
    const notes: { [type in CoxRowType]: string } = {
        [CoxRowType.NUMERICAL]: '',
        [CoxRowType.REFERENCE]: 'Reference',
        [CoxRowType.CATEGORY]: '',
        [CoxRowType.NO_EVENTS]: 'Not estimated: no events',
    };
    const rows = input.rows.map(row => {
        const result =
            row.covariateName !== undefined
                ? covariates[row.covariateName]
                : undefined;
        return [
            row.factorLabel,
            row.category ?? '',
            row.patientCount,
            row.eventCount,
            result?.hazardRatio ?? '',
            result?.lowerCI ?? '',
            result?.upperCI ?? '',
            result?.pValue ?? '',
            row.unit === undefined ? notes[row.type] : `Per ${row.unit}`,
        ];
    });
    return [header, ...rows].map(row => row.join('\t')).join('\n');
}

@observer
export default class MultivariateSurvival extends React.Component<
    IMultivariateSurvivalProps
> {
    @observable.ref private selectedAttributeIds: string[] = [];
    private svg: SVGSVGElement | null = null;

    constructor(props: IMultivariateSurvivalProps) {
        super(props);
        makeObservable(this);
    }

    @computed private get patients(): PatientSurvival[] {
        return this.props.patientSurvivals.filter(
            p => p.uniquePatientKey in this.props.patientToAnalysisGroups
        );
    }

    @computed private get availableAttributes() {
        return getAvailableAttributes(this.props.clinicalAttributes);
    }

    @computed private get selectedAttributes() {
        const attributes = _.keyBy(
            this.availableAttributes,
            a => a.clinicalAttributeId
        );
        return _.compact(this.selectedAttributeIds.map(id => attributes[id]));
    }

    @action.bound
    private onSelect(options: { value: string }[] | null) {
        this.selectedAttributeIds = (options || []).map(o => o.value);
    }

    private readonly usableAttributes = remoteData<ClinicalAttribute[]>({
        invoke: async () => {
            const attributes = this.availableAttributes;
            if (!attributes.length || !this.props.samples.length) {
                return [];
            }
            const counts = await internalClient.fetchClinicalDataCountsUsingPOST(
                {
                    clinicalDataCountFilter: {
                        attributes: attributes.map(a => ({
                            attributeId: a.clinicalAttributeId,
                            values: [],
                        })),
                        studyViewFilter: ({
                            sampleIdentifiers: this.props.samples.map(s => ({
                                sampleId: s.sampleId,
                                studyId: s.studyId,
                            })),
                        } as Partial<StudyViewFilter>) as StudyViewFilter,
                    },
                }
            );
            return getUsableAttributes(attributes, counts);
        },
        // The analysis also works with the unfiltered list
        onError: () => {},
    });

    private readonly clinicalData = remoteData<ClinicalData[]>({
        invoke: () => {
            const attributeIds = this.selectedAttributes.map(
                a => a.clinicalAttributeId
            );
            if (!attributeIds.length || !this.patients.length) {
                return Promise.resolve([]);
            }
            return client.fetchClinicalDataUsingPOST({
                clinicalDataType: 'PATIENT',
                clinicalDataMultiStudyFilter: {
                    attributeIds,
                    identifiers: this.patients.map(p => ({
                        entityId: p.patientId,
                        studyId: p.studyId,
                    })),
                },
            });
        },
    });

    @computed private get groupFactor(): CoxFactor {
        const { analysisGroups, patientToAnalysisGroups } = this.props;
        const names = _.mapValues(
            _.keyBy(analysisGroups, g => g.value),
            g => g.name
        );
        return {
            id: GROUP_FACTOR_ID,
            label: 'Group',
            type: 'categorical',
            categories: analysisGroups.map(g => g.name),
            valueByPatient: _.mapValues(
                patientToAnalysisGroups,
                ([group]) => names[group]
            ),
        };
    }

    @computed private get input(): CoxInput {
        const dataByAttribute = _.groupBy(
            this.clinicalData.result!,
            d => d.clinicalAttributeId
        );
        const clinicalFactors = this.selectedAttributes.map(attribute =>
            getClinicalFactor(
                attribute,
                dataByAttribute[attribute.clinicalAttributeId] || []
            )
        );
        return getCoxInput(
            this.patients,
            this.props.analysisGroups.length > 1
                ? [this.groupFactor, ...clinicalFactors]
                : clinicalFactors
        );
    }

    @computed private get model(): CoxModel | CoxFailure | undefined {
        const { covariateNames, observations } = this.input;
        return covariateNames.length
            ? coxRegression(covariateNames, observations)
            : undefined;
    }

    private renderNotes() {
        const { missingPatientCount, unusedFactors } = this.input;
        const notes = unusedFactors.map(
            f =>
                `${f.label} isn't used: it ${UNUSED_FACTOR_MESSAGES[f.reason]}.`
        );
        if (missingPatientCount > 0) {
            notes.push(
                `${missingPatientCount} of ${this.patients.length} patients are left out because they have no value for at least one factor.`
            );
        }
        if (
            this.model?.type === 'model' &&
            this.model.eventCount <
                MIN_EVENTS_PER_COVARIATE * this.model.covariates.length
        ) {
            notes.push(
                `There are fewer than ${MIN_EVENTS_PER_COVARIATE} events per estimated hazard ratio, so the results may be unreliable. Use fewer factors.`
            );
        }
        return (
            notes.length > 0 && (
                <ul data-test="multivariateNotes" style={{ marginTop: 10 }}>
                    {notes.map(note => (
                        <li key={note}>{note}</li>
                    ))}
                </ul>
            )
        );
    }

    private renderResult() {
        if (this.clinicalData.isError) {
            return <ErrorMessage />;
        }
        if (!this.clinicalData.isComplete) {
            return <LoadingIndicator isLoading={true} />;
        }
        const { input, model } = this;
        return (
            <>
                {this.renderNotes()}
                {model?.type === 'failure' && (
                    <div className="alert alert-warning" role="alert">
                        {getFailureMessage(model)}
                    </div>
                )}
                {model?.type === 'model' && (
                    <div
                        className="borderedChart"
                        style={{ width: 'fit-content', marginTop: 10 }}
                    >
                        <div
                            style={{
                                display: 'flex',
                                justifyContent: 'flex-end',
                            }}
                        >
                            <DownloadControls
                                dontFade={true}
                                type="button"
                                filename={`${this.props.title.trim()}_multivariate`.replace(
                                    /\s+/g,
                                    '_'
                                )}
                                buttons={['SVG', 'PNG', 'PDF', 'Data']}
                                getSvg={() => this.svg}
                                getData={() => getDownloadData(input, model)}
                                showDownload={
                                    getServerConfig()
                                        .skin_hide_download_controls ===
                                    DownloadControlOption.SHOW_ALL
                                }
                            />
                        </div>
                        <ForestPlot
                            rows={input.rows}
                            covariates={model.covariates}
                            svgRef={svg => (this.svg = svg)}
                        />
                    </div>
                )}
            </>
        );
    }

    render() {
        const { usableAttributes } = this;
        const attributes = usableAttributes.isError
            ? this.availableAttributes
            : usableAttributes.result || [];
        const options = attributes.map(a => ({
            value: a.clinicalAttributeId,
            label: a.displayName,
        }));
        const selected = new Set(this.selectedAttributeIds);
        return (
            <div data-test="multivariateSurvival" style={{ marginTop: 30 }}>
                <h4 className="forceHeaderStyle h4">
                    Multivariate analysis: {this.props.title}
                </h4>
                <p>
                    A Cox proportional hazards model estimates the hazard ratio
                    of each factor, adjusted for the other factors.
                </p>
                <div style={{ maxWidth: 600 }}>
                    <Select
                        isMulti={true}
                        isLoading={usableAttributes.isPending}
                        aria-label="Factors to adjust for"
                        placeholder="Add factors, such as age or stage"
                        options={options}
                        value={options.filter(o => selected.has(o.value))}
                        onChange={this.onSelect}
                    />
                </div>
                {this.renderResult()}
            </div>
        );
    }
}
