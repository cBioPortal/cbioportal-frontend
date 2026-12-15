/**
 * @jest-environment jsdom
 */
import * as React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import {
    CnaTable,
    MUTATION_ROW_LIMIT,
    MutationTable,
    StructuralVariantTable,
} from './wsiMolecularTables';
import { MutationDetail, Sample } from './wsiViewerTypes';

function makeSample(overrides: Partial<Sample> = {}): Sample {
    return { sample_id: 'S-1', parts: [], ...overrides };
}

const KRAS: MutationDetail = {
    token: 'KRAS G12D',
    gene: 'KRAS',
    proteinChange: 'G12D',
    type: 'Missense',
    consequence: 'Missense_Mutation',
    vaf: 35,
    cohortAlteredCount: 3,
    cohortProfiledCount: 120,
};

describe('MutationTable rows', () => {
    const manyMutations = (n: number): MutationDetail[] =>
        Array.from({ length: n }, (_, i) => ({
            token: `G${i} X${i}`,
            variantKey: `G${i}:${i}`,
            gene: `G${i}`,
            proteinChange: `X${i}`,
        }));

    it('shows the first MUTATION_ROW_LIMIT rows, then all on request', () => {
        const n = MUTATION_ROW_LIMIT + 7;
        render(
            <MutationTable
                sample={makeSample({ mutations: manyMutations(n) })}
            />
        );
        const rows = () => document.querySelectorAll('tbody tr').length;
        expect(rows()).toBe(MUTATION_ROW_LIMIT);

        const toggle = screen.getByTestId('wsi-mutation-table-show-all');
        expect(toggle.textContent).toBe(`Show all ${n}`);
        fireEvent.click(toggle);
        expect(rows()).toBe(n);
        expect(toggle.textContent).toBe(`Show first ${MUTATION_ROW_LIMIT}`);
    });

    it('has no toggle for a short list', () => {
        render(
            <MutationTable
                sample={makeSample({ mutations: manyMutations(3) })}
            />
        );
        expect(document.querySelectorAll('tbody tr').length).toBe(3);
        expect(screen.queryByTestId('wsi-mutation-table-show-all')).toBeNull();
    });

    it('renders rows that share a token under their own keys', () => {
        const tert = (variantKey: string): MutationDetail => ({
            token: 'TERT Promoter',
            variantKey,
            gene: 'TERT',
            proteinChange: 'Promoter',
        });
        render(
            <MutationTable
                sample={makeSample({
                    mutations: [tert('TERT:5:1'), tert('TERT:5:2')],
                })}
            />
        );
        expect(screen.getAllByText('Promoter')).toHaveLength(2);
    });
});

describe('MutationTable states', () => {
    it.each([
        ['loading', 'wsi-mutation-table-loading', 'Loading variants…'],
        ['error', 'wsi-mutation-table-error', 'Variant data unavailable.'],
        [
            'unprofiled',
            'wsi-mutation-table-unprofiled',
            'Not profiled for mutations.',
        ],
    ] as const)('shows the %s status', (status, testId, text) => {
        render(
            <MutationTable sample={makeSample()} mutationDataStatus={status} />
        );
        expect(screen.getByTestId(testId).textContent).toBe(text);
    });

    it('tells a sample without mutations from one not profiled', () => {
        const { rerender } = render(
            <MutationTable
                sample={makeSample({ mutations: [] })}
                mutationDataStatus="ready"
            />
        );
        expect(screen.getByTestId('wsi-mutation-table-empty').textContent).toBe(
            'No mutations.'
        );

        rerender(
            <MutationTable
                sample={makeSample()}
                mutationDataStatus="unprofiled"
            />
        );
        expect(screen.queryByTestId('wsi-mutation-table-empty')).toBeNull();
        expect(
            screen.getByTestId('wsi-mutation-table-unprofiled')
        ).toBeTruthy();
    });

    it('shows nothing for a sample whose mutations were not loaded', () => {
        const { container } = render(
            <MutationTable sample={makeSample()} mutationDataStatus="ready" />
        );
        expect(container.innerHTML).toBe('');
    });

    it('goes from loading to the table', () => {
        const sample = makeSample();
        const { rerender } = render(
            <MutationTable sample={sample} mutationDataStatus="loading" />
        );

        rerender(
            <MutationTable
                sample={{ ...sample, mutations: [KRAS] }}
                mutationDataStatus="ready"
            />
        );

        expect(screen.getByRole('table')).toBeTruthy();
        expect(screen.getByText('G12D')).toBeTruthy();
    });

    it('shows non-protein changes without a p. prefix', () => {
        render(
            <MutationTable
                sample={makeSample({
                    mutations: [
                        {
                            token: 'TERT Promoter',
                            gene: 'TERT',
                            proteinChange: 'Promoter',
                        },
                        { token: 'NF1', gene: 'NF1', proteinChange: '' },
                    ],
                })}
            />
        );
        expect(screen.getByText('Promoter')).toBeTruthy();
        expect(screen.getByText('—')).toBeTruthy();
        expect(screen.queryByText(/p\./)).toBeNull();
    });

    it('labels germline mutations', () => {
        render(
            <MutationTable
                sample={makeSample({
                    mutations: [
                        { ...KRAS, germline: true },
                        {
                            token: 'TP53 R175H',
                            gene: 'TP53',
                            proteinChange: 'R175H',
                        },
                    ],
                })}
            />
        );

        const labels = screen.getAllByTestId('wsi-mutation-germline');
        expect(labels).toHaveLength(1);
        expect(labels[0].textContent).toBe('Germline');
        expect(labels[0].closest('tr')!.textContent).toContain('KRAS');
    });
});

describe('molecular table details', () => {
    it('gives the mutation details to keyboard and screen reader users', () => {
        render(
            <MutationTable
                sample={makeSample({
                    mutations: [KRAS],
                    cna_alterations: [{ gene: 'KRAS', cnaValue: 2 }],
                })}
            />
        );

        const value = screen.getByText('G12D');
        expect(value.getAttribute('tabindex')).toBe('0');
        expect(value.textContent).toBe(
            'G12D: Type: Missense; VAF: 35%; Copy number: AMP; Samples in study with this variant: 3/120 (2.5%)'
        );

        act(() => {
            fireEvent.focus(value);
        });
        expect(screen.getByRole('tooltip').textContent).toContain(
            'Samples in study with this variant: 3/120 (2.5%)'
        );
    });

    it('gives the copy-number study counts', () => {
        render(
            <CnaTable
                sample={makeSample({
                    cna_alterations: [
                        {
                            gene: 'ERBB2',
                            cnaValue: 2,
                            cohortAlteredCount: 10,
                            cohortProfiledCount: 200,
                        },
                    ],
                })}
            />
        );
        expect(screen.getByText('AMP').textContent).toBe(
            'AMP: Samples in study with this alteration: 10/200 (5.0%)'
        );
    });

    it('renders the structural variant table as its data changes', () => {
        const sample = makeSample({
            structural_variants: [
                {
                    gene1: 'EML4',
                    gene2: 'ALK',
                    variantClass: 'FUSION',
                    svStatus: 'SOMATIC',
                },
            ],
        });
        const { rerender, container } = render(
            <StructuralVariantTable sample={makeSample()} />
        );
        expect(container.innerHTML).toBe('');

        rerender(<StructuralVariantTable sample={sample} />);
        expect(screen.getByText('FUSION').textContent).toBe(
            'FUSION: Status: SOMATIC'
        );

        rerender(<StructuralVariantTable sample={makeSample()} />);
        expect(container.innerHTML).toBe('');
    });
});
