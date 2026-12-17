import * as React from 'react';
import { observer } from 'mobx-react';
import { computed, makeObservable } from 'mobx';
import ReactSelect from 'react-select';
import styles from './MrnaGeneLists.module.scss';

export type GeneListSection = 'patient' | 'cancerType' | 'curated' | 'saved';

export interface IGeneListOption {
    id: string;
    label: string;
    abbrev: string;
    color: string;
    genes: string[];
    section: GeneListSection;
    description?: string;
}

export const GENE_LIST_SECTION_TITLES: { [s in GeneListSection]: string } = {
    patient: 'From this patient',
    cancerType: 'For this cancer type',
    curated: 'Curated lists',
    saved: 'My saved lists',
};

export const GENE_LIST_SECTION_ORDER: GeneListSection[] = [
    'cancerType',
    'patient',
    'curated',
    'saved',
];

export const CUSTOM_GENE_LIST_ID = '__custom__';

interface ISelectOption {
    value: string;
    label: string;
    list?: IGeneListOption;
}

export interface IMrnaGeneListSelectProps {
    lists: IGeneListOption[];
    currentGenes: string[];
    customActive: boolean;
    onSelectList: (list: IGeneListOption) => void;
    onSelectCustom: () => void;
    onDeleteSaved: (id: string) => void;
}

export function sameGeneSet(a: string[], b: string[]) {
    if (a.length !== b.length) return false;
    const upper = new Set(a.map(g => g.toUpperCase()));
    return b.every(g => upper.has(g.toUpperCase()));
}

@observer
export default class MrnaGeneListSelect extends React.Component<
    IMrnaGeneListSelectProps,
    {}
> {
    constructor(props: IMrnaGeneListSelectProps) {
        super(props);
        makeObservable(this);
    }

    @computed private get groupedOptions() {
        const groups: { label: string; options: ISelectOption[] }[] = [];
        GENE_LIST_SECTION_ORDER.forEach(section => {
            const lists = this.props.lists.filter(l => l.section === section);
            if (lists.length > 0) {
                groups.push({
                    label: GENE_LIST_SECTION_TITLES[section],
                    options: lists.map(list => ({
                        value: list.id,
                        label: list.label,
                        list,
                    })),
                });
            }
        });
        groups.push({
            label: 'Your own',
            options: [this.customOption],
        });
        return groups;
    }

    @computed private get customOption(): ISelectOption {
        const n = this.props.currentGenes.length;
        const matchesList = this.props.lists.some(l =>
            sameGeneSet(l.genes, this.props.currentGenes)
        );
        return {
            value: CUSTOM_GENE_LIST_ID,
            label:
                n > 0 && !matchesList
                    ? `Custom gene list (${n} ${n === 1 ? 'gene' : 'genes'})`
                    : 'Custom gene list…',
        };
    }

    @computed private get selectedOption(): ISelectOption | null {
        if (this.props.customActive) return this.customOption;
        const match = this.props.lists.find(l =>
            sameGeneSet(l.genes, this.props.currentGenes)
        );
        if (match) {
            return { value: match.id, label: match.label, list: match };
        }
        return this.props.currentGenes.length > 0 ? this.customOption : null;
    }

    private onChange = (option: ISelectOption | null) => {
        if (!option) return;
        if (option.value === CUSTOM_GENE_LIST_ID || !option.list) {
            this.props.onSelectCustom();
        } else {
            this.props.onSelectList(option.list);
        }
    };

    private formatOptionLabel = (
        option: ISelectOption,
        meta: { context: 'menu' | 'value' }
    ) => {
        const list = option.list;
        if (!list) {
            return (
                <span className={styles.optionRow}>
                    <i className={`fa fa-pencil ${styles.customIcon}`} />
                    <span className={styles.optionLabel}>{option.label}</span>
                </span>
            );
        }
        const inMenu = meta.context === 'menu';
        return (
            <span className={styles.optionRow} title={list.description}>
                <span className={styles.optionLabel}>{list.label}</span>
                <span className={styles.optionCount}>{list.genes.length}</span>
                {inMenu && list.section === 'saved' && (
                    <span
                        className={styles.optionDelete}
                        title="Delete this saved list"
                        data-test="mrna-gene-list-delete"
                        onMouseDown={e => {
                            e.preventDefault();
                            e.stopPropagation();
                        }}
                        onClick={e => {
                            e.preventDefault();
                            e.stopPropagation();
                            this.props.onDeleteSaved(list.id);
                        }}
                    >
                        <i className="fa fa-trash" />
                    </span>
                )}
            </span>
        );
    };

    render() {
        return (
            <ReactSelect
                classNamePrefix="mrna-gene-list"
                value={this.selectedOption}
                options={this.groupedOptions}
                onChange={this.onChange}
                formatOptionLabel={this.formatOptionLabel}
                placeholder="Choose a gene list…"
                isClearable={false}
                isSearchable={true}
                maxMenuHeight={420}
                styles={{
                    groupHeading: (base: any) => ({
                        ...base,
                        fontSize: 10,
                        fontWeight: 'bold',
                        color: '#888',
                    }),
                    option: (base: any) => ({
                        ...base,
                        padding: '6px 10px',
                    }),
                }}
            />
        );
    }
}
