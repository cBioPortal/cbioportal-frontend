import {
    buildPathRows,
    buildSampleUrl,
    buildSeqRows,
    buildWsiRows,
    stainValue,
} from './wsiMetaUtils';
import {
    configureWsiViewerRuntime,
    resetWsiViewerRuntime,
} from './wsiViewerConfig';
import { MatchLevel, Sample, Slide, TileMetadata } from './wsiViewerTypes';

const slide: Slide = {
    slide_key: '0a1b2c3d4e5f',
    stain_name: 'H&E',
    stain_group: 'Histology',
    stain_kind: 'hne',
    magnification: '20x',
    file_size_bytes: '100000000',
    can_serve_tiles: true,
    block_label: 'A1',
    block_number: '1',
};

const sample: Sample = {
    sample_id: 'S-1',
    sample_type: 'Primary',
    parts: [],
};

const metadata: TileMetadata = {
    dimensions: { width: 1000, height: 2000 },
    level_dimensions: [
        { width: 1000, height: 2000 },
        { width: 500, height: 1000 },
    ],
    levels: 2,
    max_zoom: 4,
    mpp: { x: 0.25, y: 0.25 },
    objective_power: 40,
    tile_size: 256,
    vendor: 'aperio',
};

function placedSlide(
    matchLevel: MatchLevel,
    overrides: Partial<Slide> = {}
): Slide {
    return {
        ...slide,
        sample_id: 'S-1',
        match_level: matchLevel,
        specimen_key: `${matchLevel}::${slide.slide_key}`,
        ...overrides,
    };
}

describe('buildSampleUrl', () => {
    afterEach(() => resetWsiViewerRuntime());

    it('links root-relative when the host gives no page URL builder', () => {
        expect(buildSampleUrl('study 1', 'S-1', 'P-1')).toBe(
            '/patient?studyId=study%201&caseId=P-1&sampleId=S-1'
        );
    });

    it('links through the host page URL builder, keeping its context path', () => {
        configureWsiViewerRuntime({
            buildApiUrl: path => `/beta/${path}`,
            buildPageUrl: (path, query) =>
                `https://portal.example/beta/${path}?${new URLSearchParams(
                    query
                )}`,
        });

        expect(buildSampleUrl('study-1', 'S-1', 'P-1')).toBe(
            'https://portal.example/beta/patient?studyId=study-1&caseId=P-1&sampleId=S-1'
        );
    });
});

describe('buildPathRows', () => {
    it.each([
        ['BLOCK', 'Block-matched'],
        ['PART', 'Part-matched'],
    ] as const)('shows %s matching as %s', (matchLevel, expectedValue) => {
        const rows = buildPathRows(
            placedSlide(matchLevel),
            sample,
            'P-1',
            'study-1'
        );

        expect(rows).toContainEqual(
            expect.objectContaining({ label: 'Match', value: expectedValue })
        );
        const match = rows.find(row => row.label === 'Match');
        expect(match?.valueTip).toContain(
            matchLevel === 'BLOCK'
                ? 'same tissue block that was sequenced'
                : 'as the sequenced sample, but not known to come from the sequenced block'
        );
    });

    it('explains part, block and match in plain language', () => {
        const rows = buildPathRows(
            placedSlide('BLOCK', { part_number: '6', block_label: 'Block 1' }),
            sample,
            'P-1',
            'study-1'
        );
        const labelTip = (label: string) =>
            rows.find(row => row.label === label)?.labelTip;

        expect(labelTip('Part')).toContain('biopsy or surgery');
        expect(labelTip('Block')).toContain('paraffin block');
        expect(labelTip('Match')).toContain('Block-matched');
        expect(labelTip('Match')).toContain('Part-matched');
    });

    it('explains every pathology row with a tooltip', () => {
        const rows = buildPathRows(
            placedSlide('BLOCK', {
                part_number: '6',
                part_description: 'Specimen 6',
                block_label: 'Block 1',
            }),
            sample,
            'P-1',
            'study-1'
        );

        rows.forEach(row => expect(row.labelTip).toBeTruthy());
        const stainTip = rows.find(row => row.label === 'Stain')?.valueTip;
        expect(stainTip).toContain('Stain group:');
        expect(stainTip).toContain('Hematoxylin and eosin');
    });

    it('links the sample, shows its type on hover and leaves the block to its own row', () => {
        const rows = buildPathRows(
            placedSlide('BLOCK'),
            sample,
            'P-1',
            'study-1'
        );

        const sampleRow = rows.find(row => row.label === 'Sample');
        expect(sampleRow?.labelTip).toBe(
            'Click for cBioPortal sample view — hover for sample type'
        );
        expect(sampleRow?.valueTip).toBe('Type: Primary');
        rows.forEach(row => {
            expect(`${row.labelTip} ${row.valueTip} ${row.value}`).not.toMatch(
                /Accession|Barcode|Image ID/
            );
        });
    });

    it('shows the de-identified slide ID last, and only in its own row', () => {
        const rows = buildPathRows(
            placedSlide('BLOCK', { part_number: '4' }),
            sample,
            'P-1',
            'study-1'
        );

        expect(rows[rows.length - 1]).toEqual(
            expect.objectContaining({
                label: 'Slide ID',
                value: 'WSI-0a1b-2c3d-4e5f',
            })
        );
        expect(
            rows.filter(row =>
                JSON.stringify(row).includes('WSI-0a1b-2c3d-4e5f')
            )
        ).toHaveLength(1);
    });

    it('does not show a matching row for unmatched slides', () => {
        const rows = buildPathRows(
            placedSlide('UNMATCHED'),
            sample,
            'P-1',
            'study-1'
        );

        expect(rows.some(row => row.label === 'Match')).toBe(false);
    });

    it.each(['BLOCK', 'PART'] as const)(
        'shows the part and block of a %s-matched slide once each, without repeating their names',
        matchLevel => {
            const rows = buildPathRows(
                placedSlide(matchLevel, {
                    part_number: '4',
                    block_label: 'Block 2',
                }),
                sample,
                'P-1',
                'study-1'
            );

            expect(rows).toContainEqual(
                expect.objectContaining({ label: 'Part', value: '4' })
            );
            expect(rows).toContainEqual(
                expect.objectContaining({ label: 'Block', value: '2' })
            );
            expect(
                rows.filter(row => /\b(Part|Block) \d/.test(String(row.value)))
            ).toHaveLength(0);
        }
    );

    it('names a part with no number by its real description', () => {
        const rows = buildPathRows(
            placedSlide('PART', {
                part_number: undefined,
                part_description: 'Lung, left',
            }),
            sample,
            'P-1',
            'study-1'
        );

        expect(rows).toContainEqual(
            expect.objectContaining({ label: 'Part', value: 'Lung, left' })
        );
    });

    it('leaves patient, study and cancer type to the page and Clinical section', () => {
        const labels = buildPathRows(
            placedSlide('BLOCK'),
            {
                ...sample,
                cancer_type: 'Melanoma',
                cancer_type_detailed: 'Cutaneous Melanoma',
                oncotree_code: 'SKCM',
                primary_site: 'Skin',
            },
            'P-1',
            'study-1'
        ).map(row => row.label);

        [
            'Patient',
            'Study',
            'Cancer type',
            'OncoTree',
            'Primary site',
        ].forEach(label => expect(labels).not.toContain(label));
        expect(labels).toContain('Sample');
    });

    it('shows the anatomical site and no diagnosis title', () => {
        const rows = buildPathRows(
            placedSlide('BLOCK', {
                part_description: 'Colon adenocarcinoma',
            }),
            sample,
            'P-1',
            'study-1'
        );

        expect(rows).toContainEqual(
            expect.objectContaining({
                label: 'Anatomical site',
                value: 'Colon adenocarcinoma',
            })
        );
        expect(rows.some(row => row.label === 'Path Dx')).toBe(false);
    });

    it.each(['Specimen 5', 'Part 5'])(
        'drops a de-identified "%s" part description as an anatomical site',
        partDescription => {
            const rows = buildPathRows(
                placedSlide('BLOCK', { part_description: partDescription }),
                sample,
                'P-1',
                'study-1'
            );

            expect(rows.some(row => row.label === 'Anatomical site')).toBe(
                false
            );
        }
    );

    it('labels and values never say "specimen"; the Part tip relates the terms', () => {
        const rows = buildPathRows(
            placedSlide('BLOCK', {
                part_number: '6',
                part_description: 'Specimen 6',
                block_label: 'Block 1',
            }),
            sample,
            'P-1',
            'study-1'
        );

        rows.forEach(row =>
            expect(`${row.label} ${row.value}`).not.toMatch(/specimen/i)
        );
        expect(rows.find(row => row.label === 'Part')?.labelTip).toContain(
            'often called the specimen'
        );
    });
});

describe('buildPathRows timeline row', () => {
    function timeline(rows: ReturnType<typeof buildPathRows>) {
        return rows.find(row => row.label === 'Sample dates')?.value;
    }

    it('shows the sample acquisition and sequencing days in one row', () => {
        const rows = buildPathRows({ ...slide }, sample, 'P-1', 'study-1', {
            acquisitionDays: -242,
            sequencingDays: 7,
        });

        expect(timeline(rows)).toBe('tissue collected d-242 · sequenced d+7');
        const labels = rows.map(row => row.label);
        ['Acquired', 'Sequenced'].forEach(label =>
            expect(labels).not.toContain(label)
        );
    });

    it('shows days past a year in years, with the exact days on hover', () => {
        const rows = buildPathRows({ ...slide }, sample, 'P-1', 'study-1', {
            acquisitionDays: -2393,
            sequencingDays: 0,
        });
        const row = rows.find(r => r.label === 'Sample dates')!;

        expect(row.value).toBe('tissue collected -6.6y · sequenced d0');
        expect(row.valueTip).toContain(
            'Exact days: tissue collected d-2393 · sequenced d0.'
        );
        expect(row.valueTip).toContain("day 0 (d0) of the patient's timeline");
    });

    it('shows only the known day', () => {
        expect(
            timeline(
                buildPathRows({ ...slide }, sample, 'P-1', 'study-1', {
                    sequencingDays: 7,
                })
            )
        ).toBe('sequenced d+7');
    });

    it('has no timeline row for unmatched slides', () => {
        expect(
            timeline(
                buildPathRows(
                    { ...slide },
                    { ...sample, sample_id: 'UNMATCHED' },
                    'P-1',
                    'study-1',
                    { acquisitionDays: 1, sequencingDays: 7 }
                )
            )
        ).toBe(undefined);
    });

    it('has no timeline row without the sample timeline', () => {
        expect(
            timeline(buildPathRows({ ...slide }, sample, 'P-1', 'study-1'))
        ).toBe(undefined);
    });
});

describe('buildSeqRows', () => {
    it('lists the sequencing properties of an enriched sample', () => {
        const enrichedSample = {
            ...sample,
            tumor_purity: '65',
            tmb_score: '7.123',
            metastatic_site: 'Not Applicable',
        } as Sample;

        expect(buildSeqRows(enrichedSample, '/patient?sampleId=S-1')).toEqual([
            expect.objectContaining({ label: 'Tumor purity', value: '65%' }),
            expect.objectContaining({
                label: 'TMB',
                value: '7.1 mut/Mb',
                href: '/patient?sampleId=S-1',
            }),
        ]);
    });

    it('scales a fractional purity to a percentage', () => {
        expect(buildSeqRows({ ...sample, tumor_purity: '0.42' })[0].value).toBe(
            '42%'
        );
        expect(buildSeqRows({ ...sample, tumor_purity: '1' })[0].value).toBe(
            '100%'
        );
        expect(buildSeqRows({ ...sample, tumor_purity: 'High' })[0].value).toBe(
            'High'
        );
    });

    it('rounds TMB and shows the MSI score in its own row', () => {
        const rows = buildSeqRows({
            ...sample,
            tmb_score: '12',
            msi_type: 'Stable',
            msi_score: '0.31234',
        });

        expect(rows.map(row => [row.label, row.value])).toEqual([
            ['TMB', '12 mut/Mb'],
            ['MSI', 'Stable'],
            ['MSI score', '0.31'],
        ]);
    });
});

describe('buildWsiRows', () => {
    it('shows dimensions, magnification and scanner', () => {
        expect(buildWsiRows(slide, metadata)).toEqual([
            {
                label: 'Dimensions',
                labelTip: 'Width × height at full resolution',
                value: '1,000 × 2,000 px',
                valueTip: 'About 0.3 × 0.5 mm of glass\nFile size 95.4 MB',
            },
            {
                label: 'Magnification',
                labelTip:
                    'Scanner magnification and microns per pixel at full resolution',
                value: '20x · 0.2500 µm/px',
                valueTip:
                    'Each pixel spans 0.2500 µm; 1 mm is about 4,000 pixels',
            },
            {
                label: 'Scanner vendor',
                labelTip: 'Scanner manufacturer recorded in the slide file',
                value: 'aperio',
            },
        ]);
    });

    it('falls back to objective power and omits unavailable optional properties', () => {
        const rows = buildWsiRows(
            { ...slide, magnification: '', file_size_bytes: '' },
            {
                ...metadata,
                mpp: undefined,
                objective_power: 40,
                vendor: undefined,
            }
        );

        expect(rows.map(row => [row.label, row.value])).toEqual([
            ['Dimensions', '1,000 × 2,000 px'],
            ['Magnification', '40×'],
        ]);
        expect(rows[0].valueTip).toBeUndefined();
    });

    it('returns frozen rows', () => {
        const rows = buildWsiRows(slide, metadata);

        expect(Object.isFrozen(rows)).toBe(true);
        expect(Object.isFrozen(rows[0])).toBe(true);
    });
});

describe('stainValue', () => {
    it.each([
        ['H&E', 'H&E', 'H&E'],
        ['H&E', 'HE', 'H&E'],
        ['IHC', 'IHC', 'IHC'],
        ['Other', 'Other', 'Other'],
        ['IHC', '', 'IHC'],
        ['IHC', 'Ki-67', 'IHC — Ki-67'],
        ['Other', 'Trichrome', 'Other — Trichrome'],
    ])('shows group %s with stain %s as %s', (badge, name, expected) => {
        expect(stainValue(badge, name)).toBe(expected);
    });
});
