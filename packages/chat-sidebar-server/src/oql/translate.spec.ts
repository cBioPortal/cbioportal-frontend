import { deserialize, serialize } from 'node:v8';
import { generateText } from 'ai';
import { fixedRejection, translate, WILD_TYPE_REJECTION } from './translate.js';

// Jest's node environment does not expose Node's structuredClone global.
if (!globalThis.structuredClone)
    globalThis.structuredClone = (v: any) => deserialize(serialize(v));

// The ai package is ES-module only; translate needs only these from it.
jest.mock('ai', () => ({
    generateText: jest.fn(),
    jsonSchema: (schema: unknown) => schema,
    tool: (definition: unknown) => definition,
}));
jest.mock('../models.js', () => ({
    resolveOqlModel: () => ({ model: {}, providerId: 'test' }),
}));
jest.mock('./service/genes.js', () => ({
    resolveGenes: async (_portal: string, symbols: string[]) =>
        symbols.map(s =>
            s in require('./service/domain-fixtures.json')
                ? { input: s, status: 'found', hugo: s, entrezGeneId: 1 }
                : { input: s, status: 'unknown', suggestions: [] }
        ),
}));
jest.mock('./service/domains.js', () => ({
    ...jest.requireActual('./service/domains.js'),
    canonicalDomains: async (gene: string) =>
        require('./service/domain-fixtures.json')[gene] ?? null,
}));

const generate = generateText as jest.Mock;

/** One gene track per [gene, domain] pair, each a mutation in that domain. */
const query = (...tracks: [string, string][]) => ({
    tracks: tracks.map(([gene, domain]) => ({
        kind: 'gene',
        gene,
        alterations: [
            { type: 'mutation', modifiers: [{ type: 'DOMAIN', domain }] },
        ],
    })),
});

/** Makes the model submit these queries in turn. */
function modelSubmits(...queries: object[]) {
    queries.forEach((q, i) =>
        generate.mockResolvedValueOnce({
            usage: { inputTokenDetails: {}, outputTokens: 0 },
            toolCalls: [
                {
                    toolCallId: `call${i}`,
                    toolName: 'submit_query',
                    input: { query: q },
                },
            ],
            finishReason: 'tool-calls',
            text: '',
            response: { messages: [] },
        })
    );
}

const run = (prompt: string) =>
    translate({ prompt, portal: 'https://portal.test' });

const codes = (issues: { code: string }[]) => issues.map(i => i.code);

beforeEach(() => generate.mockReset());

describe('translate with domains', () => {
    it('fails the request when a gene has no kinase domain, without asking the model again', async () => {
        modelSubmits(
            query(['KRAS', 'tyrosine kinase']),
            query(['KRAS', 'PF00071'])
        );
        const r = await run('KRAS tyrosine kinase domain mutations');
        expect(generate).toHaveBeenCalledTimes(1);
        expect(r.kind).toBe('fail');
        if (r.kind !== 'fail') return;
        expect(codes(r.errors)).toEqual(['DOMAIN_ABSENT']);
    });

    it('sends an unmatched domain back once, then fails when it is named again', async () => {
        modelSubmits(
            query(['PIK3CA', 'Helical']),
            query(['PIK3CA', 'helical'])
        );
        const r = await run('PIK3CA Helical domain mutations');
        expect(generate).toHaveBeenCalledTimes(2);
        expect(r.kind).toBe('fail');
        if (r.kind !== 'fail') return;
        expect(codes(r.errors)).toEqual(['DOMAIN_UNKNOWN']);
        expect(r.reason).toBe("the request can't be run as written");
    });

    it('warns when the model picks a domain from the list', async () => {
        modelSubmits(
            query(['PIK3CA', 'helical']),
            query(['PIK3CA', 'PF00613'])
        );
        const r = await run('PIK3CA helical domain mutations');
        expect(r.kind).toBe('ok');
        if (r.kind !== 'ok') return;
        expect(r.oql).toBe('PIK3CA: MUT_(520-703);');
        const chosen = r.warnings.filter(w => w.code === 'DOMAIN_CHOSEN');
        expect(chosen).toHaveLength(1);
        expect(chosen[0].message).toContain(
            '"helical" does not name exactly one Pfam domain of PIK3CA'
        );
    });

    it('warns only for the gene whose domain was picked from the list', async () => {
        modelSubmits(
            query(['EGFR', 'kinase'], ['TP53', 'DBD']),
            query(['EGFR', 'kinase'], ['TP53', 'PF00870'])
        );
        const r = await run('EGFR kinase domain and TP53 DBD mutations');
        expect(r.kind).toBe('ok');
        if (r.kind !== 'ok') return;
        expect(r.oql).toBe('EGFR: MUT_(713-965);\nTP53: MUT_(95-288);');
        const chosen = r.warnings.filter(w => w.code === 'DOMAIN_CHOSEN');
        expect(chosen).toHaveLength(1);
        expect(chosen[0].message).toContain(
            '"DBD" does not name exactly one Pfam domain of TP53'
        );
        expect(chosen[0].message).toContain('TP53 domain = Pfam PF00870');
    });

    it('fails the request when a gene has two kinase domains', async () => {
        modelSubmits(query(['JAK2', 'kinase']));
        const r = await run('JAK2 kinase domain mutations');
        expect(generate).toHaveBeenCalledTimes(1);
        expect(r.kind).toBe('fail');
        if (r.kind !== 'fail') return;
        expect(codes(r.errors)).toEqual(['DOMAIN_AMBIGUOUS']);
        expect(r.errors[0].message).toContain('546-805, 849-1120');
    });

    it('does not let the model resolve a two-kinase gene by accession', async () => {
        modelSubmits(query(['JAK2', 'JH1']), query(['JAK2', 'PF07714']));
        const r = await run('JAK2 JH1 domain mutations');
        expect(generate).toHaveBeenCalledTimes(2);
        expect(r.kind).toBe('fail');
        if (r.kind !== 'fail') return;
        expect(codes(r.errors)).toEqual(['DOMAIN_AMBIGUOUS']);
    });
});

/** Makes the model make these tool calls in turn, one per turn. */
function modelCalls(...calls: { toolName: string; input: object }[]) {
    calls.forEach((c, i) =>
        generate.mockResolvedValueOnce({
            usage: { inputTokenDetails: {}, outputTokens: 0 },
            toolCalls: [{ toolCallId: `call${i}`, ...c }],
            finishReason: 'tool-calls',
            text: '',
            response: { messages: [] },
        })
    );
}

const gene = (symbol: string, alterations: object[] = []) => ({
    kind: 'gene',
    gene: symbol,
    alterations,
});
const notesOf = (r: { warnings?: { code: string; message: string }[] }) =>
    (r.warnings ?? [])
        .filter(w => w.code === 'NOT_EXPRESSIBLE')
        .map(w => w.message);

describe('translate with what OQL cannot express', () => {
    it('always makes the model call a tool', async () => {
        modelCalls({
            toolName: 'submit_query',
            input: { query: { tracks: [gene('KRAS')] } },
        });
        await run('KRAS');
        expect(generate.mock.calls[0][0].toolChoice).toBe('required');
    });

    it('shows the parts the model could not express, beside or inside the query', async () => {
        modelCalls({
            toolName: 'submit_query',
            input: {
                query: {
                    tracks: [gene('KRAS', [{ type: 'mutation' }])],
                    unsupported: ['clinical stage IV'],
                },
            },
        });
        const r = await run('stage IV KRAS mutations');
        expect(r.kind).toBe('ok');
        if (r.kind !== 'ok') return;
        expect(r.oql).toBe('KRAS: MUT;');
        expect(notesOf(r)).toEqual(['Not in the query: clinical stage IV']);
    });

    it('replaces the model note on a known topic with the fixed one', async () => {
        modelCalls({
            toolName: 'submit_query',
            input: {
                query: { tracks: [gene('KRAS', [{ type: 'mutation' }])] },
                unsupported: ['median: EXP>0 is the median'],
            },
        });
        const r = await run('KRAS mutations above the median');
        if (r.kind !== 'ok') throw new Error(r.kind);
        expect(notesOf(r)).toEqual([
            expect.stringContaining('z-score 0 is the mean, not the median'),
        ]);
    });

    it('notes co-occurrence the model left out, only with two or more genes', async () => {
        modelCalls(
            {
                toolName: 'submit_query',
                input: {
                    query: {
                        tracks: [
                            gene('TP53', [{ type: 'mutation' }]),
                            gene('KRAS', [{ type: 'cna', level: 'AMP' }]),
                        ],
                    },
                },
            },
            {
                toolName: 'submit_query',
                input: { query: { tracks: [gene('TP53')] } },
            }
        );
        const both = await run('TP53: MUT AND KRAS: AMP');
        if (both.kind !== 'ok') throw new Error(both.kind);
        expect(notesOf(both)).toEqual([
            expect.stringContaining('co-occurrence'),
        ]);
        const one = await run('TP53 AND');
        if (one.kind !== 'ok') throw new Error(one.kind);
        expect(notesOf(one)).toEqual([]);
    });

    it('sends a rejection back once when the request names a gene', async () => {
        modelCalls(
            {
                toolName: 'reject_request',
                input: { message: 'Which alterations of TP53?' },
            },
            {
                toolName: 'submit_query',
                input: { query: { tracks: [gene('TP53')] } },
            }
        );
        const r = await run('TP53 in stage IV tumors');
        expect(generate).toHaveBeenCalledTimes(2);
        expect(r.kind).toBe('ok');
        if (r.kind !== 'ok') return;
        expect(r.oql).toBe('TP53');
    });

    it('rejects a request for an analysis without asking the model', async () => {
        for (const prompt of [
            'Differential expression between normal and tumor for ADA',
            'HIF1A correlated genes',
            'KYAT1 high vs low overall survival',
            'VHL methylated',
            'NRF2 mRNA level vs amplification',
            'VHL Genes functional vs VHL gene non functional',
        ]) {
            const r = await run(prompt);
            expect(r).toMatchObject({
                kind: 'rejected',
                message: expect.stringContaining(
                    'only builds queries that select samples'
                ),
            });
        }
        expect(generate).not.toHaveBeenCalled();
    });

    it('sends back a rejection that asks the user something, even with no gene symbol', async () => {
        modelCalls(
            {
                toolName: 'reject_request',
                input: {
                    message: 'Please specify which alterations to query.',
                },
            },
            {
                toolName: 'submit_query',
                input: { query: { tracks: [gene('KRAS')] } },
            }
        );
        const r = await run('the RAS family');
        expect(generate).toHaveBeenCalledTimes(2);
        expect(r).toMatchObject({ kind: 'ok', oql: 'KRAS' });
    });

    it('does not reject alterations named side by side', () => {
        for (const prompt of [
            'cxcl13 amplification versus cxcl13 mutations',
            'EGFR expression > 2 vs EGFR amplification',
            'KRAS G12C vs G12D',
            'VHL genes non functional',
            'VHL non function',
        ])
            expect(fixedRejection(prompt)).toBeUndefined();
    });

    it('accepts a rejection of a family too large to list', async () => {
        modelCalls({
            toolName: 'reject_request',
            input: {
                message:
                    'Collagen covers too many genes to list: please name the genes you want to query.',
            },
        });
        const r = await run('Collagen');
        expect(generate).toHaveBeenCalledTimes(1);
        expect(r).toMatchObject({ kind: 'rejected' });
    });

    it('accepts the model rejecting an analysis the server does not catch', async () => {
        modelCalls({
            toolName: 'reject_request',
            input: {
                message:
                    'The OQL wizard only builds queries that select samples by their alterations: it cannot plot mRNA against copy number.',
            },
        });
        const r = await run('MIR6855 expression and tumor subtypes');
        expect(generate).toHaveBeenCalledTimes(1);
        expect(r).toMatchObject({ kind: 'rejected' });
    });

    it('rejects any wild-type filter without calling the model', async () => {
        for (const prompt of [
            'KRAS WT patients',
            'EGFR mutant, TP53 wild-type',
            'KRAS wildtype tumors',
            'kras wild type',
            'TP53: one mutation and one wildtype',
            'TP53 mutated but not KRAS mutated',
            'KRAS unmutated',
            'lung tumors without KRAS mutations',
        ]) {
            const r = await run(prompt);
            expect(r).toMatchObject({
                kind: 'rejected',
                message: WILD_TYPE_REJECTION,
            });
        }
        expect(generate).not.toHaveBeenCalled();
    });

    it('rejects variants named other than by a protein change without calling the model', async () => {
        const cases: [string, string][] = [
            ['EGFRvIII', 'EGFRvIII'],
            ['EGFR vIII amplified tumors', 'EGFR vIII'],
            ['AR-V7 in prostate cancer', 'AR-V7'],
            ['MET c.3028+1G>C', 'c.3028+1G>C'],
            ['TP53 rs1042522', 'rs1042522'],
        ];
        for (const [prompt, name] of cases) {
            const r = await run(prompt);
            expect(r).toMatchObject({ kind: 'rejected' });
            expect((r as any).message).toMatch(
                new RegExp(
                    `^OQL cannot select ${name.replace(/[.+]/g, '\\$&')}:`
                )
            );
        }
        expect(generate).not.toHaveBeenCalled();
    });

    it('does not reject protein changes, exons, fusions or WT1', () => {
        for (const prompt of [
            'BRAF V600E',
            'KRAS G12C vs G12D',
            'WT1 mutations',
            'MET exon 14 skipping',
            'EML4-ALK fusions',
            'ERBB2 exon 20 insertions',
            'BRCA1 VUS',
            'TP53 without truncating mutations',
            'Show me samples without truncating TP53 mutations',
        ])
            expect(fixedRejection(prompt)).toBeUndefined();
    });

    it('accepts a second rejection, and one that names no gene', async () => {
        modelCalls(
            { toolName: 'reject_request', input: { message: 'first' } },
            { toolName: 'reject_request', input: { message: 'second' } },
            { toolName: 'reject_request', input: { message: 'no genes' } }
        );
        const named = await run('TP53 in stage IV tumors');
        expect(named).toMatchObject({ kind: 'rejected', message: 'second' });
        const none = await run('resident macrophages');
        expect(none).toMatchObject({ kind: 'rejected', message: 'no genes' });
        expect(generate).toHaveBeenCalledTimes(3);
    });

    it('sends back a negated mutation class the request does not mention', async () => {
        const negated = (cls: string) => ({
            query: {
                tracks: [
                    gene('KRAS', [
                        {
                            type: 'mutation',
                            negate: true,
                            match: { by: 'class', value: cls },
                        },
                    ]),
                ],
            },
        });
        modelCalls(
            { toolName: 'submit_query', input: negated('MISSENSE') },
            {
                toolName: 'submit_query',
                input: {
                    query: { tracks: [gene('KRAS', [{ type: 'mutation' }])] },
                },
            },
            { toolName: 'submit_query', input: negated('MISSENSE') }
        );
        const notMutated = await run('KRAS mutations');
        expect(generate).toHaveBeenCalledTimes(2);
        if (notMutated.kind !== 'ok') throw new Error(notMutated.kind);
        expect(notMutated.oql).toBe('KRAS: MUT;');
        const otherThan = await run('KRAS mutations other than missense');
        if (otherThan.kind !== 'ok') throw new Error(otherThan.kind);
        expect(otherThan.oql).toBe('KRAS: MUT!=MISSENSE;');
    });
});
