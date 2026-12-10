import { cached } from './cache.js';
import { GENOME_NEXUS_URL, getJson, UpstreamError } from './upstream.js';

/** One copy of a Pfam domain on a protein, in residues. */
export type PfamDomain = {
    accession: string;
    name: string;
    description: string;
    start: number;
    end: number;
};

export type DomainTable = {
    transcriptId: string;
    /** Every Pfam domain copy, ordered by start. */
    domains: PfamDomain[];
};

type CanonicalTranscript = {
    transcriptId: string;
    pfamDomains?: {
        pfamDomainId: string;
        pfamDomainStart: number;
        pfamDomainEnd: number;
    }[];
};
type GnPfamDomain = {
    pfamAccession: string;
    name: string;
    description?: string;
};

const DAY = 24 * 60 * 60 * 1000;
const tableCache = cached<DomainTable | null>(DAY);
const pfamCache = cached<GnPfamDomain | null>(DAY);

async function pfamEntries(
    accessions: string[]
): Promise<Map<string, GnPfamDomain | null>> {
    let batch: Promise<GnPfamDomain[]> | undefined;
    const fetchAll = () => {
        if (!batch)
            batch = getJson<GnPfamDomain[]>(
                'Genome Nexus',
                `${GENOME_NEXUS_URL}/pfam/domain`,
                { method: 'POST', body: JSON.stringify(accessions) }
            );
        return batch;
    };
    const entries = await Promise.all(
        accessions.map(a =>
            pfamCache(
                a,
                async () =>
                    (await fetchAll()).find(d => d.pfamAccession === a) ?? null
            )
        )
    );
    return new Map(accessions.map((a, i) => [a, entries[i]]));
}

/**
 * Pfam domains of the gene's canonical (MSKCC isoform) transcript, from Genome Nexus: the same
 * source and isoform as the domains drawn in cBioPortal's mutation lollipop plot.
 */
export function canonicalDomains(gene: string): Promise<DomainTable | null> {
    return tableCache(gene, async () => {
        const t = await getJson<CanonicalTranscript>(
            'Genome Nexus',
            `${GENOME_NEXUS_URL}/ensembl/canonical-transcript/hgnc/${encodeURIComponent(
                gene
            )}?isoformOverrideSource=mskcc`
        ).catch(e => {
            if (e instanceof UpstreamError && e.status === 404) return null;
            throw e;
        });
        if (!t) return null;
        const ranges = t.pfamDomains ?? [];
        const entries = await pfamEntries([
            ...new Set(ranges.map(r => r.pfamDomainId)),
        ]);
        return {
            transcriptId: t.transcriptId,
            domains: ranges
                .map(r => ({
                    accession: r.pfamDomainId,
                    name: entries.get(r.pfamDomainId)?.name ?? r.pfamDomainId,
                    description: entries.get(r.pfamDomainId)?.description ?? '',
                    start: r.pfamDomainStart,
                    end: r.pfamDomainEnd,
                }))
                .sort((a, b) => a.start - b.start),
        };
    });
}

/** Pfam families that are a protein kinase catalytic domain. */
const KINASE_FAMILIES = new Set([
    'PF07714', // Pkinase_Tyr
    'PF00069', // Pkinase
    'PF00454', // PI3_PI4_kinase
    'PF06293', // Kdo (lipopolysaccharide kinase)
    'PF01636', // APH
]);
const KINASE_WORDS = new Set([
    'kinase',
    'tyrosine kinase',
    'protein kinase',
    'serine threonine kinase',
    'catalytic kinase',
    'tk',
    'tkd',
]);

function words(text: string): string {
    return ` ${text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()} `;
}

function requested(text: string): string {
    return words(text)
        .replace(/ (domains?|regions?|motifs?|repeats?)\s*$/, ' ')
        .replace(/^ the /, ' ')
        .trim();
}

/** True when the request names a kinase domain and the protein has none in Pfam. */
export function lacksKinase(table: DomainTable, query: string): boolean {
    return (
        KINASE_WORDS.has(requested(query)) &&
        !table.domains.some(d => KINASE_FAMILIES.has(d.accession))
    );
}

/**
 * True when the request names a kinase domain, or resolves to one, and the protein has several,
 * as the JAK kinases do: Pfam calls both the kinase and the pseudokinase domain Pkinase_Tyr, so it
 * cannot say which one is meant.
 */
export function severalKinases(
    table: DomainTable,
    query: string,
    copies: PfamDomain[] | null
): boolean {
    const kinases = table.domains.filter(d => KINASE_FAMILIES.has(d.accession));
    if (kinases.length < 2) return false;
    return (
        KINASE_WORDS.has(requested(query)) ||
        (!!copies &&
            copies.length > 1 &&
            copies.every(d => KINASE_FAMILIES.has(d.accession)))
    );
}

/** The copies of one Pfam family, or null when there is not exactly one family. */
function oneFamily(domains: PfamDomain[]): PfamDomain[] | null {
    const families = new Set(domains.map(d => d.accession));
    return families.size === 1 ? domains : null;
}

/**
 * The domain copies a request names on this protein: a Pfam accession, a Pfam name, "kinase", or a
 * phrase found word for word in exactly one family's description or name ("DNA-binding" finds "P53
 * DNA-binding domain"). Null when nothing matches, several families do, or a kinase word matches
 * several kinase domains.
 */
export function matchDomain(
    table: DomainTable,
    query: string
): PfamDomain[] | null {
    const q = query.trim();
    const accession = /^PF\d{5}$/i.test(q) ? q.toUpperCase() : undefined;
    if (accession)
        return oneFamily(table.domains.filter(d => d.accession === accession));
    const byName = table.domains.filter(
        d => d.name.toLowerCase() === q.toLowerCase()
    );
    if (byName.length) return oneFamily(byName);
    const phrase = requested(q);
    if (!phrase) return null;
    if (KINASE_WORDS.has(phrase)) {
        const kinases = table.domains.filter(d =>
            KINASE_FAMILIES.has(d.accession)
        );
        return kinases.length === 1 ? kinases : null;
    }
    return oneFamily(
        table.domains.filter(
            d =>
                words(d.description).includes(` ${phrase} `) ||
                words(d.name).includes(` ${phrase} `)
        )
    );
}

/** A domain name compared case- and punctuation-insensitively ("DNA-binding" = "dna binding"). */
export function domainKey(domain: string): string {
    return words(domain).trim();
}

/** The gene's domains as one line per family, for an error message. */
export function listDomains(table: DomainTable): string {
    const byFamily = new Map<string, PfamDomain[]>();
    for (const d of table.domains)
        byFamily.set(d.accession, [...(byFamily.get(d.accession) ?? []), d]);
    return [...byFamily.values()]
        .map(
            ([d, ...more]) =>
                `${d.accession} ${d.name} (${d.description}): ${[d, ...more]
                    .map(c => `${c.start}-${c.end}`)
                    .join(', ')}`
        )
        .join('; ');
}
