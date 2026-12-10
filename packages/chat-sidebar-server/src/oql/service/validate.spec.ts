import { OqlQuery, serializeChecked } from '../dsl/index.js';
import fixtures from './domain-fixtures.json';
import { DomainTable } from './domains.js';
import { validateQuery } from './validate.js';
import { deserialize, serialize } from 'node:v8';

// Jest's node environment does not expose Node's structuredClone global.
if (!globalThis.structuredClone)
    globalThis.structuredClone = (v: any) => deserialize(serialize(v));

jest.mock('./genes.js', () => ({
    resolveGenes: async (_portal: string, symbols: string[]) =>
        symbols.map(s => ({
            input: s,
            status: 'found',
            hugo: s,
            entrezGeneId: 1,
        })),
}));
jest.mock('./domains.js', () => ({
    ...jest.requireActual('./domains.js'),
    canonicalDomains: async (gene: string) =>
        (fixtures as Record<string, DomainTable>)[gene] ?? null,
}));

const opts = { portal: 'https://portal.test' };
const inDomain = (gene: string, domain: string, extra: object = {}) =>
    ({
        tracks: [
            {
                kind: 'gene',
                gene,
                alterations: [
                    {
                        type: 'mutation',
                        ...extra,
                        modifiers: [{ type: 'DOMAIN', domain }],
                    },
                ],
            },
        ],
    } as OqlQuery);

const oqlOf = async (q: OqlQuery) => {
    const v = await validateQuery(q, opts);
    expect(v.errors).toEqual([]);
    const rt = serializeChecked(v.dsl!);
    expect(rt.ok).toBe(true);
    return { oql: rt.oql, v };
};

describe('validateQuery with DOMAIN', () => {
    it('maps a kinase domain to its Pfam range', async () => {
        const { oql, v } = await oqlOf(inDomain('MET', 'kinase'));
        expect(oql).toBe('MET: MUT_(1078-1336);');
        expect(v.lookedUp).toEqual([1078, 1336]);
        expect(v.warnings).toEqual([
            expect.objectContaining({
                code: 'DOMAIN_MAPPED',
                message: expect.stringContaining(
                    'PF07714 Pkinase_Tyr (Protein tyrosine kinase), residues 1078-1336 on ENST00000397752'
                ),
            }),
        ]);
    });

    it('keeps the mutation class and flags', async () => {
        const { oql } = await oqlOf(
            inDomain('TP53', 'DNA-binding', {
                match: { by: 'class', value: 'MISSENSE' },
            })
        );
        expect(oql).toBe('TP53: MISSENSE_(95-288);');
    });

    it('turns each copy of a repeated domain into its own alteration', async () => {
        const { oql } = await oqlOf(inDomain('BRCA1', 'BRCT'));
        expect(oql).toBe('BRCA1: MUT_(1662-1723) MUT_(1757-1842);');
    });

    it('lists the gene domains when the name does not match', async () => {
        const v = await validateQuery(inDomain('PIK3CA', 'helical'), opts);
        expect(v.valid).toBe(false);
        expect(v.errors).toEqual([
            expect.objectContaining({
                code: 'DOMAIN_UNKNOWN',
                term: 'helical',
                path: ['tracks', 0, 'alterations', 0],
                message: expect.stringContaining(
                    'PF00613 PI3Ka (Phosphoinositide 3-kinase family, accessory domain (PIK domain)): 520-703'
                ),
            }),
        ]);
        // The domain stays unresolved so error paths still point at the right alteration.
        expect((v.dsl!.tracks[0] as any).alterations[0].modifiers[0].type).toBe(
            'DOMAIN'
        );
    });

    it('reports a kinase domain the protein does not have', async () => {
        const v = await validateQuery(inDomain('KRAS', 'kinase'), opts);
        expect(v.errors).toEqual([
            expect.objectContaining({
                code: 'DOMAIN_ABSENT',
                term: 'kinase',
                message: expect.stringContaining(
                    'KRAS has no kinase domain on ENST00000311936; its Pfam domains are PF00071 Ras'
                ),
            }),
        ]);
    });

    it('rejects a domain in DATATYPES', async () => {
        const v = await validateQuery(
            {
                defaults: [
                    {
                        type: 'mutation',
                        modifiers: [{ type: 'DOMAIN', domain: 'kinase' }],
                    },
                ],
                tracks: [{ kind: 'gene', gene: 'EGFR', alterations: [] }],
            },
            opts
        );
        expect(v.errors.map(e => e.code)).toEqual(['DOMAIN_NEEDS_GENE']);
    });

    it('rejects DOMAIN combined with RANGE', async () => {
        const v = await validateQuery(
            {
                tracks: [
                    {
                        kind: 'gene',
                        gene: 'EGFR',
                        alterations: [
                            {
                                type: 'mutation',
                                modifiers: [
                                    { type: 'DOMAIN', domain: 'kinase' },
                                    { type: 'RANGE', start: 1, end: 5 },
                                ],
                            },
                        ],
                    },
                ],
            },
            opts
        );
        expect(v.valid).toBe(false);
        expect(v.errors[0].message).toContain('DOMAIN cannot be combined');
    });
});
