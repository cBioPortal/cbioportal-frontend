import fixtures from './domain-fixtures.json';
import { DomainTable, listDomains, matchDomain } from './domains.js';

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
