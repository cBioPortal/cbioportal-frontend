import { deserialize, serialize } from 'node:v8';
import { generateText } from 'ai';
import { translate } from './translate.js';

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

type OqlSubmission = {
    oql: string;
    domains?: {
        trackIndex: number;
        geneIndex?: number;
        alterationIndex: number;
        domain: string;
    }[];
};

function modelSubmitsOql(...submissions: OqlSubmission[]) {
    submissions.forEach((submission, i) =>
        generate.mockResolvedValueOnce({
            usage: { inputTokenDetails: {}, outputTokens: 0 },
            toolCalls: [
                {
                    toolCallId: `oql-call${i}`,
                    toolName: 'submit_oql',
                    input: submission,
                },
            ],
            finishReason: 'tool-calls',
            text: '',
            response: { messages: [] },
        })
    );
}

const runOql = (prompt: string) =>
    translate({ prompt, portal: 'https://portal.test', mode: 'oql' });

describe('OQL-mode domain annotations', () => {
    it('attaches domains to ordinary tracks', async () => {
        modelSubmitsOql({
            oql: 'EGFR: MUT;\nTP53: MUT;',
            domains: [
                { trackIndex: 0, alterationIndex: 0, domain: 'kinase' },
                { trackIndex: 1, alterationIndex: 0, domain: 'DNA-binding' },
            ],
        });

        const r = await runOql(
            'EGFR kinase mutations and TP53 DNA-binding mutations'
        );

        expect(r.kind).toBe('ok');
        if (r.kind === 'ok') {
            expect(r.oql).toContain('EGFR');
            expect(r.oql).toContain('TP53');
            expect(r.oql).not.toContain('DOMAIN');
        }
        expect(r.oql).toContain('713-965');
        expect(r.oql).toContain('95-288');
    });

    it('asks the model to repair a merged-track annotation missing geneIndex', async () => {
        modelSubmitsOql(
            {
                oql: '[EGFR TP53: MUT;]',
                domains: [
                    { trackIndex: 0, alterationIndex: 0, domain: 'kinase' },
                ],
            },
            {
                oql: '[EGFR TP53: MUT;]',
                domains: [
                    {
                        trackIndex: 0,
                        geneIndex: 1,
                        alterationIndex: 0,
                        domain: 'kinase',
                    },
                ],
            }
        );

        const r = await runOql('EGFR kinase mutations, merged with TP53');

        expect(r.trace[0].ok).toBe(false);
        expect((r.trace[0].output as any).errors[0].code).toBe(
            'DOMAIN_ANNOTATION_INVALID'
        );
    });

    it('does not partially apply when one annotation is invalid', async () => {
        modelSubmitsOql(
            {
                oql: 'EGFR: MUT;\nTP53: MUT;',
                domains: [
                    { trackIndex: 0, alterationIndex: 0, domain: 'kinase' },
                    { trackIndex: 9, alterationIndex: 0, domain: 'DNA-binding' },
                ],
            },
            { oql: 'EGFR: MUT;\nTP53: MUT;' }
        );

        const r = await runOql('EGFR kinase and TP53 DNA-binding');

        expect(r.trace[0].ok).toBe(false);
        expect(r.kind).toBe('ok');
        if (r.kind === 'ok') {
            expect(r.oql).not.toContain('713-965');
            expect(r.oql).not.toContain('95-288');
        }
    });

    it('rejects domain annotations on non-mutation alterations', async () => {
        modelSubmitsOql(
            {
                oql: 'EGFR: AMP;',
                domains: [
                    { trackIndex: 0, alterationIndex: 0, domain: 'kinase' },
                ],
            },
            { oql: 'EGFR: AMP;' }
        );

        const r = await runOql('EGFR kinase amplification');

        expect((r.trace[0].output as any).errors[0].message).toMatch(
            /only target mutation/
        );
    });

    it('rejects duplicate annotations on one alteration', async () => {
        modelSubmitsOql(
            {
                oql: 'EGFR: MUT;',
                domains: [
                    { trackIndex: 0, alterationIndex: 0, domain: 'kinase' },
                    { trackIndex: 0, alterationIndex: 0, domain: 'Pkinase' },
                ],
            },
            { oql: 'EGFR: MUT;' }
        );

        const r = await runOql('EGFR kinase mutations');

        expect((r.trace[0].output as any).errors[0].message).toMatch(
            /only one domain/
        );
    });

    it('rejects an out-of-range alteration index', async () => {
        modelSubmitsOql(
            {
                oql: 'EGFR: MUT;',
                domains: [
                    { trackIndex: 0, alterationIndex: 5, domain: 'kinase' },
                ],
            },
            { oql: 'EGFR: MUT;' }
        );

        const r = await runOql('EGFR kinase mutations');

        expect(r.trace[0].ok).toBe(false);
        expect((r.trace[0].output as any).errors[0].code).toBe(
            'DOMAIN_ANNOTATION_INVALID'
        );
    });
});
