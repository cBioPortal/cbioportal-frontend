import * as React from 'react';
import _ from 'lodash';
import { observer } from 'mobx-react';
import { action, computed, makeObservable, observable } from 'mobx';
import { Gene } from 'cbioportal-ts-api-client';
import OQLTextArea, {
    GeneBoxType,
} from 'shared/components/GeneSelectionBox/OQLTextArea';
import { SingleGeneQuery } from 'shared/lib/oql/oql-parser';
import { GeneReplacement } from 'shared/components/query/QueryStore';
import {
    GENE_LIST_SECTION_ORDER,
    GENE_LIST_SECTION_TITLES,
    IGeneListOption,
} from './MrnaGeneListSelect';
import styles from './MrnaGeneLists.module.scss';

export interface IMrnaCustomGeneListEditorProps {
    lists: IGeneListOption[];
    currentGenes: string[];
    draft: string;
    maxGenes: number;
    onDraftChange: (draft: string) => void;
    onPlot: (genes: string[]) => void;
    onSave: (genes: string[]) => void;
    onClose: () => void;
}

function parseDraftGenes(draft: string): string[] {
    return _.uniqBy(
        draft
            .split(/[\s,;]+/)
            .map(g => g.trim())
            .filter(g => g.length > 0),
        g => g.toUpperCase()
    );
}

@observer
export default class MrnaCustomGeneListEditor extends React.Component<
    IMrnaCustomGeneListEditorProps,
    {}
> {
    @observable private invalidSymbols: string[] = [];
    @observable private hasOqlError = false;

    constructor(props: IMrnaCustomGeneListEditorProps) {
        super(props);
        makeObservable(this);
    }

    @computed private get draftGenes(): string[] {
        return parseDraftGenes(this.props.draft);
    }

    @computed private get ready(): boolean {
        return (
            this.draftGenes.length > 0 &&
            !this.hasOqlError &&
            this.invalidSymbols.length === 0 &&
            this.draftGenes.length <= this.props.maxGenes
        );
    }

    @action.bound
    private onValidated(
        oql: {
            query: SingleGeneQuery[];
            error?: { start: number; end: number; message: string };
        },
        genes: { found: Gene[]; suggestions: GeneReplacement[] },
        queryStr: string
    ) {
        const found = new Set(
            genes.found.map(g => g.hugoGeneSymbol.toUpperCase())
        );
        this.hasOqlError = !!oql.error;
        this.invalidSymbols =
            genes.found.length > 0 || genes.suggestions.length > 0
                ? oql.query
                      .map(q => q.gene.toUpperCase())
                      .filter(g => !found.has(g))
                : [];
        if (queryStr !== this.props.draft) {
            this.props.onDraftChange(queryStr);
        }
    }

    @action.bound
    private appendList(e: React.ChangeEvent<HTMLSelectElement>) {
        const id = e.target.value;
        e.target.value = '';
        const list = this.props.lists.find(l => l.id === id);
        if (!list) return;
        const merged = _.uniqBy([...this.draftGenes, ...list.genes], g =>
            g.toUpperCase()
        );
        this.props.onDraftChange(merged.join(' '));
    }

    render() {
        const n = this.draftGenes.length;
        const tooMany = n > this.props.maxGenes;
        return (
            <div className={styles.editor} data-test="mrna-custom-gene-list">
                <div className={styles.editorHeader}>
                    <span className={styles.editorTitle}>Custom gene list</span>
                    <button
                        className={styles.closeButton}
                        title="Close"
                        onClick={this.props.onClose}
                    >
                        <i className="fa fa-times" />
                    </button>
                </div>
                <div className={styles.composeTools}>
                    <select
                        className="form-control input-sm"
                        defaultValue=""
                        onChange={this.appendList}
                        data-test="mrna-custom-add-list"
                    >
                        <option value="" disabled={true}>
                            + Add genes from a list…
                        </option>
                        {GENE_LIST_SECTION_ORDER.map(section => {
                            const lists = this.props.lists.filter(
                                l => l.section === section
                            );
                            return lists.length === 0 ? null : (
                                <optgroup
                                    key={section}
                                    label={GENE_LIST_SECTION_TITLES[section]}
                                >
                                    {lists.map(l => (
                                        <option key={l.id} value={l.id}>
                                            {l.label} ({l.genes.length})
                                        </option>
                                    ))}
                                </optgroup>
                            );
                        })}
                    </select>
                    {this.props.currentGenes.length > 0 && (
                        <button
                            className="btn btn-default btn-sm"
                            onClick={() =>
                                this.props.onDraftChange(
                                    this.props.currentGenes.join(' ')
                                )
                            }
                            title="Replace the box with the genes currently plotted"
                        >
                            Use plotted genes
                        </button>
                    )}
                </div>
                <OQLTextArea
                    inputGeneQuery={this.props.draft}
                    callback={this.onValidated}
                    location={GeneBoxType.ONCOPRINT_HEATMAP}
                    textBoxPrompt="Type or paste gene symbols, e.g. ERBB2 ESR1 GATA3"
                    textAreaHeight="110px"
                />
                <div
                    className={styles.editorStatus}
                    data-test="mrna-custom-status"
                >
                    {n === 0
                        ? 'No genes yet.'
                        : `${n} ${n === 1 ? 'gene' : 'genes'}`}
                    {tooMany && (
                        <span className={styles.warn}>
                            {' '}
                            · max {this.props.maxGenes}
                        </span>
                    )}
                    {this.invalidSymbols.length > 0 && (
                        <span className={styles.warn}>
                            {' '}
                            · fix invalid symbols to plot
                        </span>
                    )}
                </div>
                <div className={styles.editorActions}>
                    <button
                        className="btn btn-primary btn-sm"
                        disabled={!this.ready}
                        data-test="mrna-custom-plot"
                        onClick={() => this.props.onPlot(this.draftGenes)}
                    >
                        Plot genes
                    </button>
                    <button
                        className="btn btn-default btn-sm"
                        disabled={!this.ready}
                        onClick={() => this.props.onSave(this.draftGenes)}
                    >
                        Save as list…
                    </button>
                    <button
                        className={styles.linkButton}
                        disabled={n === 0}
                        onClick={() => this.props.onDraftChange('')}
                    >
                        Clear
                    </button>
                </div>
            </div>
        );
    }
}
