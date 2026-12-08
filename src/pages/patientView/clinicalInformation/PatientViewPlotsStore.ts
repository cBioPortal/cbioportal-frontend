import {
    action,
    computed,
    makeObservable,
    observable,
    onBecomeObserved,
    reaction,
} from 'mobx';
import _ from 'lodash';
import {
    cancerTypeGeneListsFor,
    getCancerTypeGeneListsConfig,
    ICancerTypeGeneList,
} from 'pages/patientView/mrna/cancerTypeGeneLists';
import { MobxPromise, remoteData } from 'cbioportal-frontend-commons';
import {
    AlterationCountByGene,
    ClinicalAttribute,
    ClinicalDataFilter,
    CoExpression,
    DataFilterValue,
    DiscreteCopyNumberData,
    Gene,
    GeneFilter,
    GeneFilterQuery,
    MolecularDataFilter,
    MolecularProfile,
    MrnaPercentile,
    Mutation,
    NumericGeneMolecularData,
    Sample,
    SampleList,
    StructuralVariant,
    StructuralVariantFilterQuery,
    StudyViewFilter,
    StudyViewStructuralVariantFilter,
} from 'cbioportal-ts-api-client';
import { CuratedGene } from 'oncokb-ts-api-client';
import { getClient } from '../../../shared/api/cbioportalClientInstance';
import internalClient, {
    getInternalClient,
} from '../../../shared/api/cbioportalInternalClientInstance';
import oncokbClient from 'shared/api/oncokbClientInstance';
import { AlterationTypeConstants } from 'shared/constants';
import {
    GENE_FILTER_QUERY_DEFAULTS,
    STRUCTURAL_VARIANT_FILTER_QUERY_DEFAULTS,
} from 'pages/studyView/StudyViewUtils';
import {
    PATIENT_MUTATIONS_GROUP_ID,
    PATIENT_SV_GROUP_ID,
    PATIENT_CNA_GROUP_ID,
    MRNA_TAB_GENE_GROUPS,
} from 'pages/patientView/mrna/mrnaTabGeneGroups';
// Imported for its type only (used as a constructor-param annotation, which is
// erased at runtime) so this does not create a runtime import cycle.
import { PatientViewPageStore } from './PatientViewPageStore';

// Gene list plotted until the user picks genes when no cancer-type gene list
// matches the patient (see PatientViewPlotsStore.defaultGeneSelection).
export const MRNA_TAB_FALLBACK_GENE_GROUP_ID = 'fda-adc';

export interface MutatedGenePick {
    hugoGeneSymbol: string;
    entrezGeneId: number;
}

export type ReferenceCohortMode =
    | 'all'
    | 'cancer-type'
    | 'cancer-type-detailed';

// Display order of reference cohorts, most specific first: the chart draws
// the cohorts of each gene in this order (top to bottom, or left to right
// with swapped axes).
export const REFERENCE_COHORT_MODE_ORDER: ReferenceCohortMode[] = [
    'cancer-type-detailed',
    'cancer-type',
    'all',
];

// All samples plus the patient's cancer type; the cancer-type cohort drops
// out for patients without a CANCER_TYPE (see activeReferenceCohortModes).
export const DEFAULT_REFERENCE_COHORT_MODES: ReferenceCohortMode[] = [
    'cancer-type',
    'all',
];

// One reference cohort the chart plots the patient's sample(s) against.
export interface ReferenceCohort {
    mode: ReferenceCohortMode;
    // Short name for legends and tooltips, e.g. "Breast Cancer".
    label: string;
    sampleIds: Set<string>;
}

function togglePick(
    current: MutatedGenePick[],
    gene: MutatedGenePick
): MutatedGenePick[] {
    const exists = current.some(g => g.entrezGeneId === gene.entrezGeneId);
    return exists
        ? current.filter(g => g.entrezGeneId !== gene.entrezGeneId)
        : [...current, gene];
}

// Z-score profiles (e.g. *_Zscores) carry relative values, not the raw/
// continuous ones the mRNA tab's chart assumes (log-scale, TPM-like).
function isZscoreMolecularProfile(p: MolecularProfile): boolean {
    return (p.datatype || '')
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .includes('ZSCORE');
}

// Translate the patient-view filter selections into a StudyViewFilter the
// internal /filtered-samples and /<x>-genes endpoints understand. Exported so
// the modal's draft state can produce the same shape.
export function buildStudyViewFilter(
    studyId: string,
    clinicalFilters: { [attrId: string]: DataFilterValue[] },
    mutatedGenes: MutatedGenePick[],
    cnaGenes: MutatedGenePick[],
    svGenes: MutatedGenePick[],
    mutationProfile: MolecularProfile | undefined,
    cnaProfile: MolecularProfile | undefined,
    svProfile: MolecularProfile | undefined
): StudyViewFilter {
    const clinicalDataFilters: ClinicalDataFilter[] = Object.keys(
        clinicalFilters
    )
        .filter(attrId => clinicalFilters[attrId].length > 0)
        .map(attributeId => ({
            attributeId,
            values: clinicalFilters[attributeId],
        }));
    const geneFilters: GeneFilter[] = [];
    if (mutatedGenes.length > 0 && mutationProfile) {
        // Each selected gene is its own OR row; samples mutated in ANY of the
        // selected genes match.
        geneFilters.push({
            molecularProfileIds: [mutationProfile.molecularProfileId],
            geneQueries: mutatedGenes.map(g => [
                {
                    ...GENE_FILTER_QUERY_DEFAULTS,
                    hugoGeneSymbol: g.hugoGeneSymbol,
                    entrezGeneId: g.entrezGeneId,
                } as GeneFilterQuery,
            ]),
        });
    }
    if (cnaGenes.length > 0 && cnaProfile) {
        // Match deep CNAs (AMP / HOMDEL) — the standard "altered" CNA criterion.
        geneFilters.push({
            molecularProfileIds: [cnaProfile.molecularProfileId],
            geneQueries: cnaGenes.map(g => [
                {
                    ...GENE_FILTER_QUERY_DEFAULTS,
                    alterations: ['AMP', 'HOMDEL'],
                    hugoGeneSymbol: g.hugoGeneSymbol,
                    entrezGeneId: g.entrezGeneId,
                } as GeneFilterQuery,
            ]),
        });
    }
    const structuralVariantFilters: StudyViewStructuralVariantFilter[] = [];
    if (svGenes.length > 0 && svProfile) {
        structuralVariantFilters.push({
            molecularProfileIds: [svProfile.molecularProfileId],
            structVarQueries: svGenes.map(g => [
                {
                    ...STRUCTURAL_VARIANT_FILTER_QUERY_DEFAULTS,
                    gene1Query: {
                        hugoSymbol: g.hugoGeneSymbol,
                        entrezId: g.entrezGeneId,
                        specialValue: 'NO_GENE',
                    },
                    gene2Query: {
                        ...STRUCTURAL_VARIANT_FILTER_QUERY_DEFAULTS.gene2Query,
                        specialValue: 'ANY_GENE',
                    },
                } as StructuralVariantFilterQuery,
            ]),
        });
    }
    return {
        studyIds: [studyId],
        clinicalDataFilters,
        geneFilters,
        structuralVariantFilters,
    } as StudyViewFilter;
}

// Clinical attribute IDs we never want to expose as cohort filters — IDs and
// other identifier-shaped fields that don't make sense to filter on.
const FILTER_DENY_LIST = new Set([
    'SAMPLE_ID',
    'PATIENT_ID',
    'UNIQUE_SAMPLE_KEY',
    'UNIQUE_PATIENT_KEY',
    'OTHER_SAMPLE_ID',
    'OTHER_PATIENT_ID',
]);

// The mRNA tab's view settings, serialized to localStorage as one blob so the
// user's chart preferences, reference-cohort choice, and gene selection
// persist across sessions. The cohort is stored as a mode rather than
// concrete filters: it is patient-specific, so on load we re-derive it for
// the current patient.
export interface MrnaTabViewSettings {
    logScale: boolean;
    violin: boolean;
    swapAxes: boolean;
    referenceCohortModes: ReferenceCohortMode[];
    // Single-cohort setting written by earlier versions of this tab; read
    // only when referenceCohortModes is absent.
    referenceCohortMode?: ReferenceCohortMode;
    // The genes the user picked, in the order they were added — not
    // patient-specific (unlike referenceCohortModes), so it's restored as-is
    // on the next visit regardless of which patient that is. A gene that
    // doesn't apply to that patient just won't have data, same as any other
    // selected-but-dataless gene. Absent until the user picks genes; the
    // patient's default gene list is plotted until then.
    mrnaTabSelections?: string[];
    // The user's explicit mRNA profile choice (see
    // PatientViewPlotsStore.selectedMrnaExpressionProfileId), if any.
    // undefined means "use the computed default" (the profile covering the
    // most samples in the study). Restoring a stale id from a different
    // study is harmless: mrnaExpressionMolecularProfile only honors it when
    // it actually matches one of the current study's candidate profiles.
    selectedMrnaExpressionProfileId: string | undefined;
}

const MRNA_TAB_SETTINGS_LS_KEY = 'patientView.mrnaTab.settings';

function readStoredMrnaTabSettings(): Partial<MrnaTabViewSettings> {
    try {
        const raw = localStorage.getItem(MRNA_TAB_SETTINGS_LS_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch (e) {
        return {};
    }
}

function writeStoredMrnaTabSettings(settings: MrnaTabViewSettings): void {
    try {
        localStorage.setItem(
            MRNA_TAB_SETTINGS_LS_KEY,
            JSON.stringify(settings)
        );
    } catch (e) {
        // localStorage may be unavailable (private mode, etc.) — ignore.
    }
}

// A user-named gene list saved from the mRNA tab's custom gene box, so it can
// be added to the plot again later as its own row in the "Add genes to plot"
// popover (see MrnaTabContent.groupMemberSymbols). Browser-local only (like
// the rest of this tab's settings) — not tied to a cBioPortal account.
export interface SavedCustomGeneSet {
    id: string;
    name: string;
    description: string;
    genes: string[];
}

const MRNA_TAB_CUSTOM_GENE_SETS_LS_KEY = 'patientView.mrnaTab.customGeneSets';

// Keeps only the last entry for a given name — a save under a name that's
// already taken is meant to overwrite it (see addCustomGeneSet), so no two
// saved sets should ever share a name.
function dedupeCustomGeneSetsByName(
    sets: SavedCustomGeneSet[]
): SavedCustomGeneSet[] {
    const byName = new Map<string, SavedCustomGeneSet>();
    sets.forEach(s => byName.set(s.name, s));
    return Array.from(byName.values());
}

function readStoredCustomGeneSets(): SavedCustomGeneSet[] {
    try {
        const raw = localStorage.getItem(MRNA_TAB_CUSTOM_GENE_SETS_LS_KEY);
        const sets: SavedCustomGeneSet[] = raw ? JSON.parse(raw) : [];
        return dedupeCustomGeneSetsByName(sets);
    } catch (e) {
        return [];
    }
}

function writeStoredCustomGeneSets(sets: SavedCustomGeneSet[]): void {
    try {
        localStorage.setItem(
            MRNA_TAB_CUSTOM_GENE_SETS_LS_KEY,
            JSON.stringify(sets)
        );
    } catch (e) {
        // localStorage may be unavailable (private mode, etc.) — ignore.
    }
}

function generateCustomGeneSetId(): string {
    return `${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
}

// Holds state/data for the patient view plots (currently the mRNA tab).
// Kept out of PatientViewPageStore; references the parent store for shared
// context (studyId, molecular profiles).
export class PatientViewPlotsStore {
    constructor(private parentStore: PatientViewPageStore) {
        makeObservable(this);

        // Restore persisted view settings. Toggles apply immediately; the
        // reference-cohort mode is applied once the patient's clinical data
        // (cancer types) is available, since it is patient-specific.
        const stored = readStoredMrnaTabSettings();
        this.logScale = stored.logScale ?? true;
        this.violin = stored.violin ?? false;
        this.swapAxes = stored.swapAxes ?? false;
        this.userGeneSelection = stored.mrnaTabSelections;
        this.selectedMrnaExpressionProfileId =
            stored.selectedMrnaExpressionProfileId;
        const storedModes =
            stored.referenceCohortModes ??
            (stored.referenceCohortMode
                ? [stored.referenceCohortMode]
                : undefined);
        this._pendingCohortModes =
            storedModes && storedModes.length > 0
                ? storedModes
                : DEFAULT_REFERENCE_COHORT_MODES;
        this.selectedReferenceCohortModes = this._pendingCohortModes;

        // Wait until the reference cohorts are on screen, so that merely
        // constructing this store doesn't start the clinical-data fetch.
        const stopWaitingForObserver = onBecomeObserved(
            this,
            'activeReferenceCohortModes',
            action(() => {
                this.referenceCohortsObserved = true;
                stopWaitingForObserver();
            })
        );
        reaction(
            () =>
                this._pendingCohortModes && this.referenceCohortsObserved
                    ? this.parentStore.clinicalDataForSamples.isComplete
                    : false,
            isComplete => {
                if (isComplete && this._pendingCohortModes) {
                    this.setReferenceCohortModes(this._pendingCohortModes);
                    this._pendingCohortModes = undefined;
                }
            },
            { fireImmediately: true }
        );

        // Persist all settings whenever any of them change.
        reaction(
            () => JSON.stringify(this.viewSettings),
            json => writeStoredMrnaTabSettings(JSON.parse(json))
        );

        // Persist saved custom gene sets whenever the list changes.
        reaction(
            () => this.customGeneSets,
            sets => writeStoredCustomGeneSets(sets)
        );
    }

    // The persisted reference-cohort modes awaiting application (see ctor).
    private _pendingCohortModes?: ReferenceCohortMode[];
    @observable private referenceCohortsObserved = false;

    // Chart view toggles (persisted via viewSettings).
    @observable logScale: boolean = true;
    @observable violin: boolean = false;
    @observable swapAxes: boolean = false;

    @action.bound
    setLogScale(v: boolean) {
        this.logScale = v;
    }

    @action.bound
    setViolin(v: boolean) {
        this.violin = v;
    }

    @action.bound
    setSwapAxes(v: boolean) {
        this.swapAxes = v;
    }

    // The user's explicit mRNA profile choice, overriding the computed
    // default (see mrnaExpressionMolecularProfile) — undefined means "use
    // the default." Persisted (see viewSettings), but only ever honored when
    // it matches one of the current study's candidate profiles, so a stale
    // id from a previously visited study is silently ignored.
    @observable.ref selectedMrnaExpressionProfileId: string | undefined;

    @action.bound
    setSelectedMrnaExpressionProfileId(id: string | undefined) {
        this.selectedMrnaExpressionProfileId = id;
    }

    // Serializable snapshot of everything we persist to localStorage.
    @computed get viewSettings(): MrnaTabViewSettings {
        return {
            logScale: this.logScale,
            violin: this.violin,
            swapAxes: this.swapAxes,
            referenceCohortModes: this.selectedReferenceCohortModes,
            mrnaTabSelections: this.userGeneSelection,
            selectedMrnaExpressionProfileId: this
                .selectedMrnaExpressionProfileId,
        };
    }

    // OncoKB curated genes — the OncoKB-annotated cancer genes, each carrying a
    // summary and background blurb, shown via the per-gene background
    // tooltip. One cached fetch (~hundreds of KB), shared across the tab.
    readonly oncokbCuratedGenes = remoteData<CuratedGene[]>(
        {
            invoke: () =>
                oncokbClient.utilsAllCuratedGenesGetUsingGET_1({
                    includeEvidence: true,
                }),
        },
        []
    );

    // OncoKB curated gene info keyed by uppercase Hugo symbol, for the
    // background/summary tooltip.
    @computed get oncokbGeneBySymbol(): { [symbol: string]: CuratedGene } {
        return _.keyBy(this.oncokbCuratedGenes.result || [], g =>
            g.hugoSymbol.toUpperCase()
        );
    }

    // Hugo gene symbols currently added to the mRNA tab's plot/table, in the
    // order they were added. Adding a predefined gene set or a patient-
    // derived group (see MrnaTabContent.toggleGroupOnChart) just adds its
    // member symbols here individually — a set is a bulk way to populate
    // this list, not an ongoing grouping, so any one gene it contributed can
    // be removed on its own afterward without disturbing the rest. Restored
    // from localStorage on load (see ctor/viewSettings) so a user's gene
    // selection survives revisiting the tab later.
    @computed get mrnaTabSelections(): string[] {
        return this.userGeneSelection ?? this.defaultGeneSelection;
    }

    // The genes the user picked; undefined until they pick any.
    @observable.ref userGeneSelection: string[] | undefined = undefined;

    @action.bound
    setMrnaTabSelections(items: string[]) {
        this.userGeneSelection = items;
    }

    // Plotted until the user picks genes: the first cancer-type gene list
    // matching the patient's samples, otherwise the fallback gene group.
    // Empty while the patient's clinical data loads, so the fallback doesn't
    // flash up before the cancer-type list is known.
    @computed get defaultGeneSelection(): string[] {
        if (this.parentStore.clinicalDataForSamples.isPending) {
            return [];
        }
        if (this.cancerTypeGeneLists.length > 0) {
            return this.cancerTypeGeneLists[0].genes;
        }
        const fallback = MRNA_TAB_GENE_GROUPS.find(
            g => g.id === MRNA_TAB_FALLBACK_GENE_GROUP_ID
        );
        return fallback ? fallback.genes : [];
    }

    // Gene lists the user has saved from the custom gene box (see
    // MrnaTabContent's "Save" button), persisted to localStorage (see ctor).
    @observable.ref
    customGeneSets: SavedCustomGeneSet[] = readStoredCustomGeneSets();

    @action.bound
    addCustomGeneSet(name: string, description: string, genes: string[]) {
        const trimmedName = name.trim();
        if (!trimmedName || genes.length === 0) {
            return;
        }
        const newSet: SavedCustomGeneSet = {
            id: generateCustomGeneSetId(),
            name: trimmedName,
            description: description.trim(),
            genes,
        };
        // Saving under a name that's already taken overwrites that set
        // (dropped, then re-added) rather than creating a second entry with
        // the same name — otherwise the dropdown would show two identically
        // labeled options.
        this.customGeneSets = [
            ...this.customGeneSets.filter(s => s.name !== trimmedName),
            newSet,
        ];
    }

    @action.bound
    renameCustomGeneSet(id: string, name: string, description: string) {
        const trimmedName = name.trim();
        if (!trimmedName) {
            return;
        }
        this.customGeneSets = this.customGeneSets.map(s =>
            s.id === id
                ? { ...s, name: trimmedName, description: description.trim() }
                : s
        );
    }

    @action.bound
    removeCustomGeneSet(id: string) {
        this.customGeneSets = this.customGeneSets.filter(s => s.id !== id);
    }

    // Unique genes mutated in the current patient's (or sample's) samples,
    // derived from the parent store's mutation data. Returns gene symbol +
    // entrez id for downstream cohort-frequency lookup.
    @computed get patientMutatedGenes(): MutatedGenePick[] {
        return _(this.parentStore.mutationData.result || [])
            .map(m => m.gene)
            .filter(g => !!(g && g.hugoGeneSymbol && g.entrezGeneId))
            .uniqBy(g => g.entrezGeneId)
            .map(g => ({
                hugoGeneSymbol: g.hugoGeneSymbol,
                entrezGeneId: g.entrezGeneId,
            }))
            .value();
    }

    // Unique genes involved in any structural variant in the patient's
    // samples (both fusion partners), preserving first-seen order.
    @computed get patientStructuralVariantGenes(): string[] {
        const seen = new Set<string>();
        const out: string[] = [];
        (this.parentStore.structuralVariantData.result || []).forEach(sv => {
            [sv.site1HugoSymbol, sv.site2HugoSymbol].forEach(s => {
                if (s && !seen.has(s)) {
                    seen.add(s);
                    out.push(s);
                }
            });
        });
        return out;
    }

    // Unique genes with a discrete copy-number alteration in the patient's
    // samples, preserving first-seen order.
    @computed get patientCnaGenes(): string[] {
        const seen = new Set<string>();
        const out: string[] = [];
        (this.parentStore.discreteCNAData.result || []).forEach(d => {
            const s = d.gene && d.gene.hugoGeneSymbol;
            if (s && !seen.has(s)) {
                seen.add(s);
                out.push(s);
            }
        });
        return out;
    }

    // Per-(sample, gene) alterations the patient has, shaped for the plots-tab
    // tooltip section helpers (tooltipMutationsSection / tooltipCnaSection /
    // tooltipSvSection). Keyed by `${sampleId}|${entrezGeneId}`. The mutation
    // and CNA entries carry the top-level hugoGeneSymbol (and CNA `value`) those
    // helpers read; OncoKB/hotspot annotation fields are intentionally absent
    // here, so no annotation icons render. Drives the mRNA chart bubble tooltip,
    // which lists a sample's other alterations in the row's gene.
    private static alterationKey(sampleId: string, entrezGeneId: number) {
        return `${sampleId}|${entrezGeneId}`;
    }

    @computed get mutationsBySampleGene(): {
        [key: string]: (Mutation & { hugoGeneSymbol: string })[];
    } {
        const out: {
            [key: string]: (Mutation & { hugoGeneSymbol: string })[];
        } = {};
        (this.parentStore.mutationData.result || []).forEach(m => {
            const hugo = m.gene && m.gene.hugoGeneSymbol;
            if (!hugo || !m.proteinChange) {
                return;
            }
            const key = PatientViewPlotsStore.alterationKey(
                m.sampleId,
                m.entrezGeneId
            );
            (out[key] = out[key] || []).push({ ...m, hugoGeneSymbol: hugo });
        });
        return out;
    }

    @computed get cnaBySampleGene(): {
        [key: string]: (DiscreteCopyNumberData & {
            hugoGeneSymbol: string;
            value: number;
        })[];
    } {
        const out: {
            [key: string]: (DiscreteCopyNumberData & {
                hugoGeneSymbol: string;
                value: number;
            })[];
        } = {};
        (this.parentStore.discreteCNAData.result || []).forEach(d => {
            const hugo = d.gene && d.gene.hugoGeneSymbol;
            if (!hugo) {
                return;
            }
            const key = PatientViewPlotsStore.alterationKey(
                d.sampleId,
                d.entrezGeneId
            );
            (out[key] = out[key] || []).push({
                ...d,
                hugoGeneSymbol: hugo,
                value: d.alteration,
            });
        });
        return out;
    }

    @computed get svBySampleGene(): { [key: string]: StructuralVariant[] } {
        const out: { [key: string]: StructuralVariant[] } = {};
        (this.parentStore.structuralVariantData.result || []).forEach(sv => {
            // A fusion is indexed under both partner genes so it surfaces on
            // either gene's row.
            _.uniq(
                [sv.site1EntrezGeneId, sv.site2EntrezGeneId].filter(
                    id => !!id
                ) as number[]
            ).forEach(id => {
                const key = PatientViewPlotsStore.alterationKey(
                    sv.sampleId,
                    id
                );
                (out[key] = out[key] || []).push(sv);
            });
        });
        return out;
    }

    // The patient's alterations in a single gene for a single sample, ready to
    // hand to the plots-tab tooltip section helpers.
    geneAlterationsForSample(sampleId: string, entrezGeneId: number) {
        const key = PatientViewPlotsStore.alterationKey(sampleId, entrezGeneId);
        return {
            mutations: this.mutationsBySampleGene[key] || [],
            copyNumberAlterations: this.cnaBySampleGene[key] || [],
            structuralVariants: this.svBySampleGene[key] || [],
        };
    }

    // Member genes for each patient-derived dynamic gene set, keyed by group
    // id. Used by MrnaTabContent to resolve a dynamic group's genes when it's
    // added to (or removed from) mrnaTabSelections, and to size/label the
    // picker options.
    @computed get dynamicGroupSymbols(): { [id: string]: string[] } {
        return {
            [PATIENT_MUTATIONS_GROUP_ID]: this.patientMutatedGenes.map(
                g => g.hugoGeneSymbol
            ),
            [PATIENT_SV_GROUP_ID]: this.patientStructuralVariantGenes,
            [PATIENT_CNA_GROUP_ID]: this.patientCnaGenes,
        };
    }

    // mrnaTabSelections, deduplicated.
    @computed get effectiveGeneSymbols(): string[] {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const sym of this.mrnaTabSelections) {
            if (!seen.has(sym)) {
                seen.add(sym);
                out.push(sym);
            }
        }
        return out;
    }

    // User's reference-cohort filter: per clinical-attribute id, the set of
    // selected DataFilterValues. Each entry is either a categorical value
    // ({ value: 'X' }) or a numeric range ({ start: N, end: M }). Within an
    // attribute the values OR together; across attributes they AND together
    // (standard study-view semantics).
    @observable.ref selectedClinicalFilters: {
        [attributeId: string]: DataFilterValue[];
    } = {};

    @computed get hasClinicalFilters(): boolean {
        return Object.values(this.selectedClinicalFilters).some(
            v => v.length > 0
        );
    }

    // Atomic replace — used by the modal chooser to commit a draft of edits
    // in one shot (no intermediate refetches while the user is picking).
    @action.bound
    setClinicalFilters(filters: { [attributeId: string]: DataFilterValue[] }) {
        const next: { [attributeId: string]: DataFilterValue[] } = {};
        for (const k of Object.keys(filters)) {
            if (filters[k].length > 0) {
                next[k] = filters[k].slice();
            }
        }
        this.selectedClinicalFilters = next;
    }

    // Remove a single value (categorical) or single range (numeric) from a
    // single attribute. Used by the summary-bar chip's × button.
    @action.bound
    removeClinicalFilterValue(attributeId: string, dfv: DataFilterValue) {
        const current = this.selectedClinicalFilters[attributeId] || [];
        const next = current.filter(
            v =>
                !(
                    v.value === dfv.value &&
                    v.start === dfv.start &&
                    v.end === dfv.end
                )
        );
        const updated = { ...this.selectedClinicalFilters };
        if (next.length === 0) {
            delete updated[attributeId];
        } else {
            updated[attributeId] = next;
        }
        this.selectedClinicalFilters = updated;
    }

    @action.bound
    clearClinicalFilters() {
        this.selectedClinicalFilters = {};
    }

    // Distinct CANCER_TYPE / CANCER_TYPE_DETAILED values of the current
    // patient's (or sample's) samples, used by the simplified
    // three-radio reference-cohort selector.
    @computed get currentSampleCancerTypes(): string[] {
        return _(this.parentStore.clinicalDataForSamples.result || [])
            .filter(d => d.clinicalAttributeId === 'CANCER_TYPE')
            .map(d => d.value)
            .filter(v => !!v && v.trim().length > 0)
            .uniq()
            .value();
    }

    // Curated gene lists for each cancer type among the patient's samples
    // (see cancerTypeGeneLists.ts for how portals configure them).
    @computed get cancerTypeGeneLists(): ICancerTypeGeneList[] {
        return cancerTypeGeneListsFor(
            this.currentSampleCancerTypes,
            getCancerTypeGeneListsConfig()
        );
    }

    @computed get currentSampleCancerTypesDetailed(): string[] {
        return _(this.parentStore.clinicalDataForSamples.result || [])
            .filter(d => d.clinicalAttributeId === 'CANCER_TYPE_DETAILED')
            .map(d => d.value)
            .filter(v => !!v && v.trim().length > 0)
            .uniq()
            .value();
    }

    // The reference cohorts the user picked in the cohort selector. Cohorts
    // the current patient has no value for (see availableReferenceCohortModes)
    // are kept here, so the choice carries over to the next patient, but
    // aren't plotted.
    @observable.ref
    selectedReferenceCohortModes: ReferenceCohortMode[] = DEFAULT_REFERENCE_COHORT_MODES;

    // Cohorts that apply to the current patient/sample: "all" always, the
    // cancer-type cohorts only when the patient's samples carry that value.
    @computed get availableReferenceCohortModes(): ReferenceCohortMode[] {
        return REFERENCE_COHORT_MODE_ORDER.filter(
            mode =>
                mode === 'all' || this.cohortModeClinicalValues(mode).length > 0
        );
    }

    // The selected cohorts that apply to this patient, in display order.
    // Falls back to "all" so the chart always has a reference cohort.
    @computed get activeReferenceCohortModes(): ReferenceCohortMode[] {
        const active = this.availableReferenceCohortModes.filter(mode =>
            this.selectedReferenceCohortModes.includes(mode)
        );
        return active.length > 0 ? active : ['all'];
    }

    private cohortModeClinicalValues(mode: ReferenceCohortMode): string[] {
        switch (mode) {
            case 'cancer-type':
                return this.currentSampleCancerTypes;
            case 'cancer-type-detailed':
                return this.currentSampleCancerTypesDetailed;
            default:
                return [];
        }
    }

    // Clinical filter selecting the samples of a cancer-type cohort; empty
    // for "all".
    private cohortModeClinicalFilters(
        mode: ReferenceCohortMode
    ): { [attributeId: string]: DataFilterValue[] } {
        const values = this.cohortModeClinicalValues(mode);
        if (mode === 'all' || values.length === 0) {
            return {};
        }
        const attributeId =
            mode === 'cancer-type' ? 'CANCER_TYPE' : 'CANCER_TYPE_DETAILED';
        return {
            [attributeId]: values.map(v => ({ value: v } as DataFilterValue)),
        };
    }

    // Short cohort name, e.g. "Breast Cancer" or "All samples".
    cohortModeLabel(mode: ReferenceCohortMode): string {
        return mode === 'all'
            ? 'All samples'
            : this.cohortModeClinicalValues(mode).join(' or ');
    }

    // Replaces the reference-cohort selection. The clinical filters (which
    // also scope the cohort mutation frequencies in the gene picker) follow
    // the most specific active cohort, and any gene-based filters are
    // cleared.
    @action.bound
    setReferenceCohortModes(modes: ReferenceCohortMode[]) {
        const ordered =
            modes.length > 0
                ? REFERENCE_COHORT_MODE_ORDER.filter(m => modes.includes(m))
                : (['all'] as ReferenceCohortMode[]);
        if (!_.isEqual(ordered, this.selectedReferenceCohortModes)) {
            this.selectedReferenceCohortModes = ordered;
        }
        this.selectedMutatedGenes = [];
        this.selectedCNAGenes = [];
        this.selectedSVGenes = [];
        this.selectedClinicalFilters = this.cohortModeClinicalFilters(
            this.activeReferenceCohortModes[0]
        );
    }

    // Selected mutated / CNA / SV genes. Each list = samples with ≥1 alteration
    // of that kind in ANY of the selected genes (OR within the list).
    @observable.ref selectedMutatedGenes: MutatedGenePick[] = [];
    @observable.ref selectedCNAGenes: MutatedGenePick[] = [];
    @observable.ref selectedSVGenes: MutatedGenePick[] = [];

    @computed get hasMutatedGenes(): boolean {
        return this.selectedMutatedGenes.length > 0;
    }

    @computed get hasCNAGenes(): boolean {
        return this.selectedCNAGenes.length > 0;
    }

    @computed get hasSVGenes(): boolean {
        return this.selectedSVGenes.length > 0;
    }

    @computed get hasAnyFilter(): boolean {
        return (
            this.hasClinicalFilters ||
            this.hasMutatedGenes ||
            this.hasCNAGenes ||
            this.hasSVGenes
        );
    }

    @action.bound
    toggleMutatedGene(gene: MutatedGenePick) {
        this.selectedMutatedGenes = togglePick(this.selectedMutatedGenes, gene);
    }

    @action.bound
    toggleCNAGene(gene: MutatedGenePick) {
        this.selectedCNAGenes = togglePick(this.selectedCNAGenes, gene);
    }

    @action.bound
    toggleSVGene(gene: MutatedGenePick) {
        this.selectedSVGenes = togglePick(this.selectedSVGenes, gene);
    }

    @action.bound
    setMutatedGenes(genes: MutatedGenePick[]) {
        this.selectedMutatedGenes = genes.slice();
    }

    @action.bound
    setCNAGenes(genes: MutatedGenePick[]) {
        this.selectedCNAGenes = genes.slice();
    }

    @action.bound
    setSVGenes(genes: MutatedGenePick[]) {
        this.selectedSVGenes = genes.slice();
    }

    @action.bound
    clearMutatedGenes() {
        this.selectedMutatedGenes = [];
    }

    @action.bound
    clearAllFilters() {
        this.selectedClinicalFilters = {};
        this.selectedMutatedGenes = [];
        this.selectedCNAGenes = [];
        this.selectedSVGenes = [];
    }

    // All samples in the study the current patient belongs to.
    readonly allSamplesInStudy = remoteData<Sample[]>(
        {
            invoke: () =>
                getClient().getAllSamplesInStudyUsingGET({
                    studyId: this.parentStore.studyId,
                }),
        },
        []
    );

    // All clinical attributes defined for the current study.
    readonly studyClinicalAttributes = remoteData<ClinicalAttribute[]>(
        {
            invoke: () =>
                getClient().fetchClinicalAttributesUsingPOST({
                    studyIds: [this.parentStore.studyId],
                }),
        },
        []
    );

    // The clinical attributes we expose in the reference-cohort chooser:
    // STRING or NUMBER datatype, excluding identifier-shaped fields. Sorted
    // by displayName for stable left-pane order.
    readonly filterableClinicalAttributes = remoteData<ClinicalAttribute[]>(
        {
            await: () => [this.studyClinicalAttributes],
            invoke: () =>
                Promise.resolve(
                    _.sortBy(
                        this.studyClinicalAttributes.result!.filter(
                            a =>
                                (a.datatype === 'STRING' ||
                                    a.datatype === 'NUMBER') &&
                                !FILTER_DENY_LIST.has(a.clinicalAttributeId)
                        ),
                        a => a.displayName.toLowerCase()
                    )
                ),
        },
        []
    );

    // Full list of cohort-mutated genes in the currently effective reference
    // cohort, sorted by altered-case count desc. Re-runs when the cohort
    // narrows. Used to look up per-gene cohort mutation frequency in the
    // Genes picker.
    readonly cohortMutatedGenes = remoteData<AlterationCountByGene[]>(
        {
            await: () => [this.mutationMolecularProfile],
            invoke: async () => {
                if (!this.mutationMolecularProfile.result) {
                    return [];
                }
                const result = await internalClient.fetchMutatedGenesUsingPOST({
                    studyViewFilter: this.committedStudyViewFilter,
                });
                return _.orderBy(
                    result,
                    ['numberOfAlteredCases', 'hugoGeneSymbol'],
                    ['desc', 'asc']
                );
            },
        },
        []
    );

    // entrezGeneId -> cohort altered-case entry, for O(1) lookups when
    // annotating patient-mutated genes with their cohort frequency.
    @computed get cohortMutatedGenesByEntrez(): {
        [entrezId: number]: AlterationCountByGene;
    } {
        return _.keyBy(
            this.cohortMutatedGenes.result || [],
            g => g.entrezGeneId
        );
    }

    // Study's primary mutation / CNA / SV profiles, used when constructing
    // gene-based study-view filters.
    readonly mutationMolecularProfile = remoteData<
        MolecularProfile | undefined
    >({
        await: () => [this.parentStore.molecularProfilesInStudy],
        invoke: async () =>
            this.parentStore.molecularProfilesInStudy.result!.find(
                p =>
                    p.molecularAlterationType ===
                    AlterationTypeConstants.MUTATION_EXTENDED
            ),
    });

    readonly cnaMolecularProfile = remoteData<MolecularProfile | undefined>({
        await: () => [this.parentStore.molecularProfilesInStudy],
        invoke: async () =>
            this.parentStore.molecularProfilesInStudy.result!.find(
                p =>
                    p.molecularAlterationType ===
                        AlterationTypeConstants.COPY_NUMBER_ALTERATION &&
                    p.datatype === 'DISCRETE'
            ),
    });

    readonly svMolecularProfile = remoteData<MolecularProfile | undefined>({
        await: () => [this.parentStore.molecularProfilesInStudy],
        invoke: async () =>
            this.parentStore.molecularProfilesInStudy.result!.find(
                p =>
                    p.molecularAlterationType ===
                    AlterationTypeConstants.STRUCTURAL_VARIANT
            ),
    });

    // Build the study-view filter representing the currently committed cohort
    // (clinical filters + mutated/CNA/SV gene filters).
    @computed get committedStudyViewFilter(): StudyViewFilter {
        return buildStudyViewFilter(
            this.parentStore.studyId,
            this.selectedClinicalFilters,
            this.selectedMutatedGenes,
            this.selectedCNAGenes,
            this.selectedSVGenes,
            this.mutationMolecularProfile.result,
            this.cnaMolecularProfile.result,
            this.svMolecularProfile.result
        );
    }

    // Samples of each active reference cohort, in display order: the whole
    // study for "all", otherwise the study's samples sharing the patient's
    // cancer type (detailed), resolved server-side.
    readonly referenceCohortSamples = remoteData<
        { mode: ReferenceCohortMode; samples: Sample[] }[]
    >(
        {
            await: () => [
                this.allSamplesInStudy,
                this.parentStore.clinicalDataForSamples,
            ],
            invoke: () =>
                Promise.all(
                    this.activeReferenceCohortModes.map(async mode => ({
                        mode,
                        samples:
                            mode === 'all'
                                ? this.allSamplesInStudy.result!
                                : await internalClient.fetchFilteredSamplesUsingPOST(
                                      {
                                          studyViewFilter: buildStudyViewFilter(
                                              this.parentStore.studyId,
                                              this.cohortModeClinicalFilters(
                                                  mode
                                              ),
                                              [],
                                              [],
                                              [],
                                              undefined,
                                              undefined,
                                              undefined
                                          ),
                                      }
                                  ),
                    }))
                ),
        },
        []
    );

    @computed get referenceCohorts(): ReferenceCohort[] {
        return this.referenceCohortSamples.result.map(({ mode, samples }) => ({
            mode,
            label: this.cohortModeLabel(mode),
            sampleIds: new Set(samples.map(s => s.sampleId)),
        }));
    }

    // Every sample in any active reference cohort. Expression data is
    // fetched once for this set and split per cohort when plotting.
    readonly effectiveCohortSamples = remoteData<Sample[]>(
        {
            await: () => [this.referenceCohortSamples],
            invoke: () =>
                Promise.resolve(
                    _.uniqBy(
                        _.flatMap(
                            this.referenceCohortSamples.result!,
                            c => c.samples
                        ),
                        s => s.sampleId
                    )
                ),
        },
        []
    );

    // entrezGeneId -> Gene lookup so the co-expression results (which only
    // carry entrez ids) can be resolved to hugo symbols.
    @computed get allGenesByEntrezId(): { [entrezGeneId: number]: Gene } {
        return _.keyBy(this.mrnaTabAllGenes.result || [], g => g.entrezGeneId);
    }

    // Lazy per-gene cache of top-correlated genes within the effective cohort.
    // Populated only when something (tooltip hover, chip-row hover) calls
    // requestCoExpressionsForGene — we don't want to spend N parallel fetches
    // on chart load when the user might never hover any of those rows.
    // The cohort/profile identity is baked into the cache key so a cohort or
    // profile change invalidates the cache.
    @observable.shallow private _coExpressionCache = new Map<
        string,
        MobxPromise<CoExpression[]>
    >();

    @computed private get coExpressionCacheKeyPrefix(): string {
        const profileId =
            (this.mrnaExpressionMolecularProfile.result &&
                this.mrnaExpressionMolecularProfile.result
                    .molecularProfileId) ||
            '';
        const sampleIds = (this.effectiveCohortSamples.result || [])
            .map(s => s.sampleId)
            .sort()
            .join(',');
        return `${profileId}|${sampleIds}`;
    }

    @action.bound
    requestCoExpressionsForGene(
        entrezGeneId: number
    ): MobxPromise<CoExpression[]> {
        const key = `${this.coExpressionCacheKeyPrefix}|${entrezGeneId}`;
        let p = this._coExpressionCache.get(key);
        if (p) return p;
        const profilePromise = this.mrnaExpressionMolecularProfile;
        const samplesPromise = this.effectiveCohortSamples;
        p = remoteData<CoExpression[]>(
            {
                await: () => [profilePromise, samplesPromise],
                invoke: async () => {
                    const profile = profilePromise.result;
                    if (!profile) return [];
                    const sampleIds = (samplesPromise.result || []).map(
                        s => s.sampleId
                    );
                    if (sampleIds.length === 0) return [];
                    const client = getInternalClient();
                    const data = await client
                        .fetchCoExpressionsUsingPOST({
                            molecularProfileIdA: profile.molecularProfileId,
                            molecularProfileIdB: profile.molecularProfileId,
                            threshold: 0.3,
                            coExpressionFilter: {
                                entrezGeneId,
                                sampleIds,
                            } as any,
                        })
                        .catch(() => [] as CoExpression[]);
                    return _.orderBy(
                        data.filter(
                            r =>
                                Number(r.geneticEntityId) !== entrezGeneId &&
                                r.spearmansCorrelation !== null &&
                                Number.isFinite(r.spearmansCorrelation)
                        ),
                        r => Math.abs(r.spearmansCorrelation),
                        'desc'
                    ).slice(0, 5);
                },
            },
            []
        );
        this._coExpressionCache.set(key, p);
        return p;
    }

    // Read-only accessor for components that want to display whatever is
    // already in the cache without triggering a fetch. Returns undefined when
    // nothing has asked for this gene yet.
    peekCoExpressionsForGene(
        entrezGeneId: number
    ): MobxPromise<CoExpression[]> | undefined {
        const key = `${this.coExpressionCacheKeyPrefix}|${entrezGeneId}`;
        return this._coExpressionCache.get(key);
    }

    // All sample lists in the study, at DETAILED projection so sampleCount
    // is populated — used to gauge how broadly each candidate mRNA profile
    // actually covers the study (see sampleListSampleCounts).
    readonly studySampleLists = remoteData<SampleList[]>(
        {
            invoke: () =>
                getClient().getAllSampleListsInStudyUsingGET({
                    studyId: this.parentStore.studyId,
                    projection: 'DETAILED',
                }),
        },
        []
    );

    // Sample count per sample list id. For the auto-generated "all samples
    // profiled in <profile>" lists cBioPortal creates on import, the list id
    // is the same as the molecular profile id, so this doubles as a
    // profile-id -> sample-count lookup (see mrnaExpressionProfileOptions).
    @computed get sampleListSampleCounts(): { [sampleListId: string]: number } {
        const map: { [sampleListId: string]: number } = {};
        (this.studySampleLists.result || []).forEach(sl => {
            map[sl.sampleListId] = sl.sampleCount;
        });
        return map;
    }

    // Member sample ids per sample list id (same profile-id-keyed doubling
    // as sampleListSampleCounts above) — lets defaultMrnaExpressionProfile
    // check whether the *current patient's own* sample(s) are actually
    // profiled in a candidate, not just how many samples it covers overall.
    @computed get sampleListSampleIds(): {
        [sampleListId: string]: Set<string>;
    } {
        const map: { [sampleListId: string]: Set<string> } = {};
        (this.studySampleLists.result || []).forEach(sl => {
            map[sl.sampleListId] = new Set(sl.sampleIds);
        });
        return map;
    }

    // Every non-Z-score mRNA expression profile in the study — the
    // candidates for mrnaExpressionMolecularProfile and the options offered
    // by the mRNA profile picker (see MrnaTabContent). Z-score profiles are
    // excluded entirely, not just deprioritized: their relative values break
    // the chart's log-scale / TPM-like assumptions, so picking one (by
    // default or by hand) would just produce a misleading plot.
    @computed get mrnaExpressionProfileCandidates(): MolecularProfile[] {
        const profiles = (
            this.parentStore.molecularProfilesInStudy.result || []
        ).filter(
            p =>
                p.molecularAlterationType ===
                AlterationTypeConstants.MRNA_EXPRESSION
        );
        const nonZscore = profiles.filter(p => !isZscoreMolecularProfile(p));
        return nonZscore.length > 0 ? nonZscore : profiles;
    }

    // mrnaExpressionProfileCandidates ordered by how many samples they
    // cover (most first) — both the default pick (see
    // mrnaExpressionMolecularProfile) and the picker dropdown's display
    // order fall out of this same ordering.
    @computed get mrnaExpressionProfileOptions(): MolecularProfile[] {
        const counts = this.sampleListSampleCounts;
        return _.orderBy(
            this.mrnaExpressionProfileCandidates,
            p => counts[p.molecularProfileId] ?? -1,
            'desc'
        );
    }

    // The profile mrnaExpressionMolecularProfile falls back to absent an
    // explicit user choice (see selectedMrnaExpressionProfileId): among the
    // candidates the current patient is actually profiled in, the one
    // covering the most samples in the study overall — or, if the patient
    // isn't profiled in any candidate, just the most-covering candidate
    // overall. A study can carry both an older, narrower assay (e.g.
    // microarray) and a newer one with broader coverage (e.g. RNA-Seq), and
    // even the broader one can still leave out this particular patient
    // (e.g. profiled only via the older assay, or not re-sequenced) — either
    // way, picking a profile the patient has no data in makes the tab look
    // like the patient has no mRNA data at all. Exposed on its own (not
    // just inlined into mrnaExpressionMolecularProfile) so the picker's
    // "reset to default" control can tell whether the current selection
    // already is the default, without waiting on a round-trip through
    // setSelectedMrnaExpressionProfileId + the remoteData re-resolving.
    @computed get defaultMrnaExpressionProfile(): MolecularProfile | undefined {
        const candidates = this.mrnaExpressionProfileCandidates;
        if (candidates.length === 0) {
            return undefined;
        }
        const counts = this.sampleListSampleCounts;
        const withKnownCounts = candidates.filter(
            p => counts[p.molecularProfileId] !== undefined
        );
        if (withKnownCounts.length > 0) {
            const sampleIdSets = this.sampleListSampleIds;
            const patientSampleIds = this.parentStore.sampleIds;
            const withPatientData = withKnownCounts.filter(p => {
                const ids = sampleIdSets[p.molecularProfileId];
                return !!ids && patientSampleIds.some(id => ids.has(id));
            });
            const pickFrom =
                withPatientData.length > 0 ? withPatientData : withKnownCounts;
            return _.maxBy(pickFrom, p => counts[p.molecularProfileId]);
        }
        // No sample-list coverage data for any candidate (e.g. a custom
        // study without matching sample lists) — fall back to the
        // heuristic used before sample-count data was available.
        return (
            candidates.find(p => p.showProfileInAnalysisTab) || candidates[0]
        );
    }

    // The mRNA expression profile actually used by the tab: the user's
    // explicit choice (see selectedMrnaExpressionProfileId) when it's still
    // one of the current study's candidates, otherwise defaultMrnaExpressionProfile.
    readonly mrnaExpressionMolecularProfile = remoteData<
        MolecularProfile | undefined
    >({
        await: () => [
            this.parentStore.molecularProfilesInStudy,
            this.studySampleLists,
        ],
        invoke: async () => {
            const candidates = this.mrnaExpressionProfileCandidates;
            if (this.selectedMrnaExpressionProfileId) {
                const picked = candidates.find(
                    p =>
                        p.molecularProfileId ===
                        this.selectedMrnaExpressionProfileId
                );
                if (picked) {
                    return picked;
                }
            }
            return this.defaultMrnaExpressionProfile;
        },
    });

    // Full gene list for the mRNA tab gene chooser options.
    readonly mrnaTabAllGenes = remoteData<Gene[]>(
        {
            invoke: () =>
                getClient().getAllGenesUsingGET({ projection: 'SUMMARY' }),
        },
        []
    );

    // Resolve the effective gene symbols (after expanding groups) to Gene
    // objects (for entrez ids).
    readonly mrnaTabGenes = remoteData<Gene[]>(
        {
            invoke: () => {
                const symbols = this.effectiveGeneSymbols;
                if (symbols.length === 0) {
                    return Promise.resolve([]);
                }
                return getClient().fetchGenesUsingPOST({
                    geneIdType: 'HUGO_GENE_SYMBOL',
                    geneIds: symbols.map(g => g.toUpperCase()),
                });
            },
        },
        []
    );

    // mRNA expression data for the selected genes across the effective cohort.
    readonly mrnaExpressionDataForGenes = remoteData<
        NumericGeneMolecularData[]
    >(
        {
            await: () => [
                this.mrnaExpressionMolecularProfile,
                this.effectiveCohortSamples,
                this.mrnaTabGenes,
            ],
            invoke: async () => {
                const profile = this.mrnaExpressionMolecularProfile.result;
                const entrezGeneIds = this.mrnaTabGenes.result!.map(
                    g => g.entrezGeneId
                );
                const sampleIds = this.effectiveCohortSamples.result!.map(
                    s => s.sampleId
                );
                // Don't hit the API with an empty gene or sample list — the
                // backend rejects it. No genes selected simply means no data.
                if (
                    !profile ||
                    entrezGeneIds.length === 0 ||
                    sampleIds.length === 0
                ) {
                    return [];
                }
                return getClient().fetchAllMolecularDataInMolecularProfileUsingPOST(
                    {
                        molecularProfileId: profile.molecularProfileId,
                        molecularDataFilter: {
                            entrezGeneIds,
                            sampleIds,
                        } as MolecularDataFilter,
                    }
                );
            },
        },
        []
    );

    // Expression for the selected genes in the patient's own samples. Drives
    // the expression table's per-sample cells (the chart, by contrast, draws
    // from the reference cohort — see mrnaExpressionDataForGenes — which may
    // not include the patient's own sample(s) once cohort filters are
    // active). Fetches the patient's samples only, across the currently
    // selected genes.
    readonly patientSamplesExpression = remoteData<NumericGeneMolecularData[]>(
        {
            await: () => [
                this.mrnaExpressionMolecularProfile,
                this.mrnaTabGenes,
            ],
            invoke: async () => {
                const profile = this.mrnaExpressionMolecularProfile.result;
                const entrezGeneIds = this.mrnaTabGenes.result!.map(
                    g => g.entrezGeneId
                );
                const sampleIds = this.parentStore.sampleIds;
                if (
                    !profile ||
                    entrezGeneIds.length === 0 ||
                    sampleIds.length === 0
                ) {
                    return [];
                }
                return getClient().fetchAllMolecularDataInMolecularProfileUsingPOST(
                    {
                        molecularProfileId: profile.molecularProfileId,
                        molecularDataFilter: {
                            entrezGeneIds,
                            sampleIds,
                        } as MolecularDataFilter,
                    }
                );
            },
        },
        []
    );

    // The patient's highlighted sample ids — the focused sample in sample mode,
    // or all of the patient's samples in patient mode. Mirrors the chart's
    // highlighted-sample logic.
    @computed get outlierSampleIds(): string[] {
        return this.parentStore.pageMode === 'sample'
            ? [this.parentStore.sampleId]
            : this.parentStore.sampleIds;
    }

    // Per-gene cohort percentile of the patient's sample(s), computed
    // server-side by the /mrna-percentile endpoint, used by the outlier-gene
    // finder. This pushes the genes×cohort reduction down to the backend — only
    // one small percentile row per gene per sample crosses the wire (vs. the
    // whole expression matrix). The percentile is computed against the entire
    // ranking profile population, so it does NOT honor the reference-cohort
    // narrowing; outliers are always relative to the full study. Lazily fetched
    // — only invoked when the outlier dialog observes it.
    readonly mrnaSamplePercentiles = remoteData<MrnaPercentile[]>(
        {
            await: () => [
                this.parentStore.mrnaRankMolecularProfileId,
                this.mrnaTabAllGenes,
            ],
            invoke: async () => {
                const profileId = this.parentStore.mrnaRankMolecularProfileId
                    .result;
                if (!profileId) {
                    return [];
                }
                const entrezGeneIds = this.mrnaTabAllGenes.result!.map(
                    g => g.entrezGeneId
                );
                const sampleIds = this.outlierSampleIds;
                if (sampleIds.length === 0 || entrezGeneIds.length === 0) {
                    return [];
                }
                const client = getInternalClient();
                const perSample = await Promise.all(
                    sampleIds.map(sampleId =>
                        client
                            .fetchMrnaPercentileUsingPOST({
                                molecularProfileId: profileId,
                                sampleId,
                                entrezGeneIds,
                            })
                            .catch(() => [] as MrnaPercentile[])
                    )
                );
                return _.flatten(perSample);
            },
        },
        []
    );
}
