import fixtures from './domain-fixtures.json';
import {
    DomainTable,
    canonicalDomains,
    domainKey,
    listDomains,
    matchDomain,
    severalKinases,
} from './domains.js';

// Pfam domains of the MSKCC canonical transcripts, as Genome Nexus returns them.
const tables = fixtures as Record<string, DomainTable>;

const ranges = (gene: string, query: string) =>
    matchDomain(tables[gene], query)?.map(d => [d.start, d.end]) ?? null;

describe('matchDomain', () => {
    it.each([
        ['EGFR', 'kinase', [[713, 965]]],
        ['EGFR', 'tyrosine kinase domain', [[713, 965]]],
        ['MET', 'kinase', [[1078, 1336]]],
        ['MET', 'Kinase domain', [[1078, 1336]]],
        ['PIK3CA', 'kinase', [[798, 1014]]],
        ['TP53', 'DNA-binding', [[95, 288]]],
        ['TP53', 'DNA binding domain', [[95, 288]]],
        ['TP53', 'tetramerisation', [[318, 358]]],
        ['PIK3CA', 'ras-binding', [[174, 291]]],
        ['PIK3CA', 'PF00613', [[520, 703]]],
        ['PIK3CA', 'pi3ka', [[520, 703]]],
    ])('%s %s', (gene, query, expected) => {
        expect(ranges(gene, query)).toEqual(expected);
    });

    it('returns every copy of a repeated domain', () => {
        expect(ranges('BRCA1', 'BRCT')).toEqual([
            [1662, 1723],
            [1757, 1842],
        ]);
        expect(ranges('EGFR', 'receptor L')).toEqual([
            [57, 167],
            [361, 480],
        ]);
    });

    it('does not match "kinase" to a kinase-family accessory domain', () => {
        // PIK3CA also has "PI3-kinase family, p85-binding domain" and "...ras-binding domain".
        expect(ranges('PIK3CA', 'kinase')).toEqual([[798, 1014]]);
    });

    it('returns null for a name it cannot pin to one family', () => {
        expect(ranges('PIK3CA', 'helical')).toBeNull();
        expect(ranges('PIK3CA', 'binding')).toBeNull();
        expect(ranges('KRAS', 'kinase')).toBeNull();
        expect(ranges('EGFR', 'PF00454')).toBeNull();
    });

    it('does not pick between two kinase domains', () => {
        // JAK2's JH2 pseudokinase (546-805) and JH1 kinase (849-1120) are both Pkinase_Tyr.
        expect(ranges('JAK2', 'kinase')).toBeNull();
        expect(ranges('JAK2', 'tyrosine kinase domain')).toBeNull();
    });

    it('returns every copy for an accession', () => {
        expect(ranges('JAK2', 'PF07714')).toEqual([
            [546, 805],
            [849, 1120],
        ]);
    });
});

describe('severalKinases', () => {
    it('flags a kinase domain that has several copies', () => {
        expect(severalKinases(tables.JAK2, 'kinase', null)).toBe(true);
        expect(
            severalKinases(
                tables.JAK2,
                'PF07714',
                matchDomain(tables.JAK2, 'PF07714')
            )
        ).toBe(true);
        expect(
            severalKinases(tables.JAK2, 'SH2', matchDomain(tables.JAK2, 'SH2'))
        ).toBe(false);
        expect(
            severalKinases(
                tables.EGFR,
                'kinase',
                matchDomain(tables.EGFR, 'kinase')
            )
        ).toBe(false);
    });
});

describe('domainKey', () => {
    it('ignores case and punctuation', () => {
        expect(domainKey('DNA-binding')).toBe(domainKey('dna binding '));
        expect(domainKey('Kinase')).toBe(domainKey('kinase'));
    });
});

describe('listDomains', () => {
    it('lists each family once with all its copies', () => {
        expect(listDomains(tables.EGFR)).toBe(
            'PF01030 Recep_L_domain (Receptor L domain): 57-167, 361-480; ' +
                'PF00757 Furin-like (Furin-like cysteine rich region): 185-338; ' +
                'PF14843 GF_recep_IV (Growth factor receptor domain IV): 505-636; ' +
                'PF07714 Pkinase_Tyr (Protein tyrosine kinase): 713-965'
        );
    });
});

describe('canonicalDomains', () => {
    const realFetch = global.fetch;
    afterEach(() => {
        global.fetch = realFetch;
    });
    const respond = (status: number, body: unknown) =>
        Promise.resolve({
            ok: status < 400,
            status,
            json: async () => body,
            text: async () => JSON.stringify(body),
        } as Response);

    it('returns null for a gene Genome Nexus does not know', async () => {
        global.fetch = jest.fn(() => respond(404, { message: 'not found' }));
        await expect(canonicalDomains('NOTAGENE1')).resolves.toBeNull();
    });

    it('does not cache a Genome Nexus outage', async () => {
        const fetch = jest
            .fn()
            .mockImplementationOnce(() => respond(503, 'unavailable'))
            .mockImplementationOnce(() =>
                respond(200, {
                    transcriptId: 'ENST1',
                    pfamDomains: [
                        {
                            pfamDomainId: 'PF07714',
                            pfamDomainStart: 10,
                            pfamDomainEnd: 20,
                        },
                    ],
                })
            )
            .mockImplementationOnce(() =>
                respond(200, [
                    {
                        pfamAccession: 'PF07714',
                        name: 'Pkinase_Tyr',
                        description: 'Protein tyrosine kinase',
                    },
                ])
            );
        global.fetch = fetch;
        await expect(canonicalDomains('OUTAGE1')).rejects.toThrow('503');
        await expect(canonicalDomains('OUTAGE1')).resolves.toEqual({
            transcriptId: 'ENST1',
            domains: [
                {
                    accession: 'PF07714',
                    name: 'Pkinase_Tyr',
                    description: 'Protein tyrosine kinase',
                    start: 10,
                    end: 20,
                },
            ],
        });
        expect(fetch).toHaveBeenCalledTimes(3);
    });
});
