import {
    compareSlidesInSample,
    getOrderedServableSlidesForSampleReadOnly,
    getServableSlideIdsForPathologyFilterReadOnly,
    sampleHasMultiplePartDescriptions,
    sampleHasServableSlide,
} from './wsiSlideUtils';
import { makeSample, makeSlide } from './wsiTestFixtures';
import { PatientHierarchy, Sample, Slide } from './wsiViewerTypes';

describe('wsiSlideUtils read-only slide derivation', () => {
    it('memoizes servable slides by sample identity', () => {
        const sample = makeSample('S-1', [makeSlide({ slide_key: 'slide-1' })]);
        const first = getOrderedServableSlidesForSampleReadOnly(sample);

        expect(getOrderedServableSlidesForSampleReadOnly(sample)).toBe(first);
        expect(
            getOrderedServableSlidesForSampleReadOnly(
                makeSample('S-1', [
                    makeSlide({ slide_key: 'slide-1', can_serve_tiles: false }),
                ])
            )
        ).toEqual([]);
    });

    it('orders slides by part, then block, then H&E first', () => {
        const slide = (key: string, blockNumber: string, isHne: boolean) =>
            makeSlide({
                slide_key: key,
                block_number: blockNumber,
                stain_name: isHne ? 'H&E' : 'CD3',
                stain_kind: isHne ? 'hne' : 'ihc',
            });
        const part = (partNumber: string, slides: Slide[]) => ({
            ...makeSample('unused', []).parts[0],
            part_number: partNumber,
            blocks: [{ block_number: '', block_label: '', slides }],
        });
        // Hierarchy order differs from the expected display order.
        const sample: Sample = {
            ...makeSample('S-1', []),
            parts: [
                part('10', [slide('p10-b1-he', '1', true)]),
                part('2', [
                    slide('p2-b10-he', '10', true),
                    slide('p2-b2-ihc', '2', false),
                    slide('p2-b2-he', '2', true),
                ]),
            ],
        };

        expect(
            getOrderedServableSlidesForSampleReadOnly(sample).map(
                entry => entry.slide.slide_key
            )
        ).toEqual(['p2-b2-he', 'p2-b2-ihc', 'p2-b10-he', 'p10-b1-he']);
    });

    it('keeps hierarchy order for slides with the same part, block and stain', () => {
        const sample = makeSample('S-1', [
            makeSlide({ slide_key: 'first' }),
            makeSlide({ slide_key: 'second' }),
        ]);

        expect(
            getOrderedServableSlidesForSampleReadOnly(sample).map(
                entry => entry.slide.slide_key
            )
        ).toEqual(['first', 'second']);
    });

    it('sorts numeric part and block numbers before other and missing ones', () => {
        const entry = (partNumber: string | null, blockNumber: string) => ({
            partNumber,
            slide: makeSlide({ block_number: blockNumber }),
        });
        const ordered = [
            entry(null, '1'),
            entry('A', '1'),
            entry('3', ''),
            entry('3', 'B'),
            entry('3', '2'),
            entry('1', '1'),
        ].sort(compareSlidesInSample);

        expect(
            ordered.map(e => `${e.partNumber}/${e.slide.block_number}`)
        ).toEqual(['1/1', '3/2', '3/B', '3/', 'A/1', 'null/1']);
    });

    it('orders block-matched slides before part-matched ones', () => {
        const entry = (
            key: string,
            partNumber: string,
            blockNumber: string,
            matchLevel: Slide['match_level']
        ) => ({
            partNumber,
            slide: makeSlide({
                slide_key: key,
                block_number: blockNumber,
                match_level: matchLevel,
            }),
        });
        const ordered = [
            entry('part-1/1', '1', '1', 'PART'),
            entry('none', '1', '1', undefined),
            entry('block-2/3', '2', '3', 'BLOCK'),
            entry('part-1/2', '1', '2', 'PART'),
        ].sort(compareSlidesInSample);

        expect(ordered.map(e => e.slide.slide_key)).toEqual([
            'block-2/3',
            'part-1/1',
            'part-1/2',
            'none',
        ]);
    });

    it('orders non-H&E stains in one block by stain name', () => {
        const ordered = [
            makeSlide({
                slide_key: 'ki67',
                stain_name: 'Ki-67',
                stain_kind: 'unknown',
            }),
            makeSlide({
                slide_key: 'cd3',
                stain_name: 'CD3',
                stain_kind: 'unknown',
            }),
            makeSlide({ slide_key: 'he', stain_name: 'H&E' }),
        ]
            .map(slide => ({ slide, partNumber: '1' }))
            .sort(compareSlidesInSample);

        expect(ordered.map(e => e.slide.slide_key)).toEqual([
            'he',
            'cd3',
            'ki67',
        ]);
    });

    it('filters pathology slides by their own placement fields', () => {
        const hierarchy: PatientHierarchy = {
            patient_id: 'P-1',
            samples: [
                makeSample('S-1', [
                    makeSlide({
                        slide_key: 'slide-1',
                        sample_id: 'S-1',
                        match_level: 'BLOCK',
                        specimen_key: 'block::1::A1',
                    }),
                ]),
                makeSample('UNMATCHED', [
                    makeSlide({
                        slide_key: 'slide-2',
                        sample_id: null,
                        match_level: 'UNMATCHED',
                        specimen_key: 'unmatched::1::B1',
                    }),
                ]),
            ],
        };

        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                matchLevel: 'UNMATCHED',
                specimenKey: 'unmatched::1::B1',
            })
        ).toEqual(new Set(['slide-2']));
    });

    it('filters pathology slides to one part by its part key', () => {
        const unmatched = (
            slideKey: string,
            partKey: string,
            block: string,
            canServeTiles = true
        ) =>
            makeSlide({
                slide_key: slideKey,
                sample_id: null,
                match_level: 'UNMATCHED',
                part_key: partKey,
                specimen_key: `unmatched::${partKey}::block:${block}`,
                can_serve_tiles: canServeTiles,
            });
        const hierarchy: PatientHierarchy = {
            patient_id: 'P-1',
            samples: [
                makeSample('S-1', [
                    makeSlide({
                        slide_key: 'matched',
                        sample_id: 'S-1',
                        match_level: 'PART',
                        part_key: 'part:aaaaaaaaaaaa',
                        specimen_key:
                            'part::part:aaaaaaaaaaaa::block:aaaaaaaaaaaa',
                    }),
                ]),
                makeSample('UNMATCHED', [
                    unmatched('block-1', 'part:aaaaaaaaaaaa', '1'),
                    unmatched('block-2', 'part:aaaaaaaaaaaa', '2'),
                    unmatched('not-viewable', 'part:aaaaaaaaaaaa', '3', false),
                    unmatched('other-part', 'part:bbbbbbbbbbbb', '1'),
                ]),
            ],
        };

        const partFilter = {
            matchLevel: 'Unmatched',
            partKey: 'part:aaaaaaaaaaaa',
        };
        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, partFilter)
        ).toEqual(new Set(['block-1', 'block-2']));
        // The part key is part of the cache key.
        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                ...partFilter,
                partKey: 'part:bbbbbbbbbbbb',
            })
        ).toEqual(new Set(['other-part']));
        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                sampleId: 'S-1',
                matchLevel: 'PART',
                partKey: 'part:aaaaaaaaaaaa',
            })
        ).toEqual(new Set(['matched']));
    });

    it('matches linkouts whose source sample is represented by the unmatched group', () => {
        const hierarchy: PatientHierarchy = {
            patient_id: 'P-1',
            samples: [
                makeSample('UNMATCHED', [
                    makeSlide({
                        slide_key: 'source-slide',
                        sample_id: null,
                        match_level: 'BLOCK',
                        specimen_key: 'block::part:1::block:S16-1681/1-4TC',
                        block_number: 'S16-1681/1-4TC',
                        block_label: '4TC',
                    }),
                ]),
            ],
        };

        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                sampleId: 'P-1-T01-IM5',
                matchLevel: 'BLOCK',
                specimenKey: 'block::part:1::block:S16-1681/1-4TC',
            })
        ).toEqual(new Set(['source-slide']));
    });

    it.each([
        ['part:0224c7f94ba8', 'part:WSI-0224-c7f9-4ba8-f4a6'],
        ['part:WSI-0224-c7f9-4ba8-f4a6', 'part:0224c7f94ba8'],
    ])('matches part key %p against slides keyed %p', (linkKey, partKey) => {
        const hierarchy: PatientHierarchy = {
            patient_id: 'P-1',
            samples: [
                makeSample('S-1', [
                    makeSlide({
                        slide_key: 'slide-1',
                        sample_id: 'S-1',
                        part_key: partKey,
                    }),
                    makeSlide({
                        slide_key: 'slide-2',
                        sample_id: 'S-1',
                        part_key: 'part:WSI-0224-c7f9-4ba9-f4a6',
                    }),
                ]),
            ],
        };

        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                sampleId: 'S-1',
                partKey: linkKey,
            })
        ).toEqual(new Set(['slide-1']));
    });

    it('matches a non-portal source sample to the unmatched group by part key', () => {
        const unmatched = (slideKey: string, partKey: string) =>
            makeSlide({
                slide_key: slideKey,
                sample_id: null,
                match_level: 'PART',
                part_key: partKey,
                specimen_key: `part::${partKey}`,
            });
        const hierarchy: PatientHierarchy = {
            patient_id: 'P-1',
            samples: [
                makeSample('UNMATCHED', [
                    unmatched('source-part', 'part:aaaaaaaaaaaa'),
                    unmatched('other-part', 'part:bbbbbbbbbbbb'),
                ]),
            ],
        };

        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                sampleId: 'P-1-T01-IM5',
                matchLevel: 'PART',
                partKey: 'part:aaaaaaaaaaaa',
            })
        ).toEqual(new Set(['source-part']));
        // A sample ID alone does not fall back to the unmatched group.
        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                sampleId: 'P-1-T01-IM5',
                matchLevel: 'PART',
            })
        ).toEqual(new Set());
    });

    it.each([
        [
            'block::part:0224c7f94ba8::block:1111aaaa2222',
            'block::part:WSI-0224-c7f9-4ba8-f4a6::block:WSI-1111-aaaa-2222-3333',
        ],
        [
            'block::part:WSI-0224-c7f9-4ba8-f4a6::block:WSI-1111-aaaa-2222-3333',
            'block::part:0224c7f94ba8::block:1111aaaa2222',
        ],
    ])(
        'matches specimen key %p against slides keyed %p',
        (linkKey, slideKey) => {
            const hierarchy: PatientHierarchy = {
                patient_id: 'P-1',
                samples: [
                    makeSample('S-1', [
                        makeSlide({
                            slide_key: 'slide-1',
                            sample_id: 'S-1',
                            match_level: 'BLOCK',
                            specimen_key: slideKey,
                        }),
                        makeSlide({
                            slide_key: 'slide-2',
                            sample_id: 'S-1',
                            match_level: 'BLOCK',
                            specimen_key:
                                'block::part:WSI-0224-c7f9-4ba9-f4a6::block:WSI-1111-aaaa-2222-3333',
                        }),
                    ]),
                ],
            };

            expect(
                getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                    sampleId: 'S-1',
                    specimenKey: linkKey,
                })
            ).toEqual(new Set(['slide-1']));
        }
    );

    it('memoizes pathology filter results per hierarchy and filter', () => {
        const hierarchy: PatientHierarchy = {
            patient_id: 'P-1',
            samples: [
                makeSample('UNMATCHED', [
                    makeSlide({
                        slide_key: 'slide-1',
                        sample_id: null,
                        match_level: 'PART',
                        specimen_key: 'part::1',
                    }),
                    makeSlide({
                        slide_key: 'slide-2',
                        sample_id: null,
                        match_level: 'BLOCK',
                        specimen_key: 'block::1::A1',
                    }),
                ]),
            ],
        };
        const partFilter = {
            matchLevel: 'PART' as const,
            specimenKey: 'part::1',
        };
        const first = getServableSlideIdsForPathologyFilterReadOnly(
            hierarchy,
            partFilter
        );

        expect(first).toEqual(new Set(['slide-1']));
        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, partFilter)
        ).toBe(first);
        expect(
            getServableSlideIdsForPathologyFilterReadOnly(hierarchy, {
                matchLevel: 'BLOCK',
                specimenKey: 'block::1::A1',
            })
        ).toEqual(new Set(['slide-2']));
    });

    it('keeps sample lookup helpers based on the same cached slide set', () => {
        const sample = makeSample('S-1', [
            makeSlide({ slide_key: 'slide-1', part_description: 'Colon' }),
            makeSlide({ slide_key: 'slide-2', part_description: 'Liver' }),
        ]);

        expect(sampleHasServableSlide(sample, 'slide-1')).toBe(true);
        expect(sampleHasServableSlide(sample, 'missing')).toBe(false);
        expect(sampleHasMultiplePartDescriptions(sample)).toBe(true);
    });
});
