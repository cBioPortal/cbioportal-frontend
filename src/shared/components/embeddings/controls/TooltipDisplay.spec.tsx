import { assert } from 'chai';
import { mount } from 'enzyme';
import * as React from 'react';
import { TooltipDisplay, TooltipDisplayProps } from './TooltipDisplay';
import { EmbeddingPoint } from '../EmbeddingTypes';

describe('TooltipDisplay', () => {
    const point: EmbeddingPoint = {
        x: 1.5,
        y: -2.5,
        patientId: 'P-0000012',
        sampleId: 'P-0000012-T03-IM3',
        uniqueSampleKey: 'key1',
        studyId: 'msk_impact_50k_2026',
        displayLabel: 'Breast Cancer',
        isInCohort: true,
    };

    function makeProps(
        overrides: Partial<TooltipDisplayProps> = {}
    ): TooltipDisplayProps {
        return {
            hoveredPoint: point,
            embeddingType: 'samples',
            ...overrides,
        };
    }

    function caseLinks(props: TooltipDisplayProps) {
        const wrapper = mount(<TooltipDisplay {...props} />);
        return wrapper
            .find('a[data-test="embeddings-tooltip-case-link"]')
            .map(a => ({ text: a.text(), href: a.prop('href') as string }));
    }

    it('leaves the case ids as plain text while the tooltip only follows the cursor', () => {
        assert.deepEqual(caseLinks(makeProps()), []);
    });

    it('links the patient and sample ids once the tooltip is pinned', () => {
        const links = caseLinks(makeProps({ isPinned: true }));
        assert.equal(links.length, 2);
        assert.equal(links[0].text, 'P-0000012');
        assert.include(links[0].href, 'caseId=P-0000012');
        assert.include(links[0].href, 'studyId=msk_impact_50k_2026');
        assert.equal(links[1].text, 'P-0000012-T03-IM3');
        assert.include(links[1].href, 'sampleId=P-0000012-T03-IM3');
        assert.include(links[1].href, 'studyId=msk_impact_50k_2026');
    });

    it('leaves a point with no study unlinked, since no page could be named', () => {
        const links = caseLinks(
            makeProps({
                isPinned: true,
                hoveredPoint: { ...point, studyId: undefined },
            })
        );
        assert.deepEqual(links, []);
    });

    it('leaves an out-of-cohort point unlinked', () => {
        const links = caseLinks(
            makeProps({
                isPinned: true,
                hoveredPoint: {
                    ...point,
                    isInCohort: false,
                    studyId: undefined,
                },
            })
        );
        assert.deepEqual(links, []);
    });

    describe('field picker', () => {
        const fieldProps = {
            tooltipFieldGroups: [
                {
                    label: 'Clinical',
                    options: [{ value: 'clinical_AGE', label: 'Age' }],
                },
            ],
            onTooltipFieldsChange: () => {},
        };
        const picker = (props: TooltipDisplayProps) =>
            mount(<TooltipDisplay {...props} />).find(
                '[data-test="embeddings-tooltip-field-picker"]'
            );

        it('is offered once the tooltip is pinned', () => {
            assert.equal(
                picker(makeProps({ ...fieldProps, isPinned: true })).length,
                1
            );
        });

        it('is replaced by a hint while the tooltip only follows the cursor', () => {
            const wrapper = mount(
                <TooltipDisplay {...makeProps(fieldProps)} />
            );
            assert.equal(
                wrapper.find('[data-test="embeddings-tooltip-field-picker"]')
                    .length,
                0
            );
            assert.include(
                wrapper.text(),
                'Click the point to pin this tooltip'
            );
        });

        it('is not offered for a point outside the cohort, which has no fields', () => {
            assert.equal(
                picker(
                    makeProps({
                        ...fieldProps,
                        isPinned: true,
                        hoveredPoint: { ...point, isInCohort: false },
                    })
                ).length,
                0
            );
        });

        describe('added fields', () => {
            const addedProps = (overrides: Partial<TooltipDisplayProps>) =>
                makeProps({
                    ...fieldProps,
                    tooltipFieldOptions: [
                        { value: 'clinical_AGE', label: 'Age' },
                    ],
                    selectedTooltipFields: new Set(['clinical_AGE']),
                    clinicalAttributeValueMaps: new Map([
                        ['AGE', new Map([['key1', '54']])],
                    ]),
                    ...overrides,
                });
            const removeButtons = (props: TooltipDisplayProps) =>
                mount(<TooltipDisplay {...props} />).find(
                    'button[data-test="embeddings-tooltip-remove-field"]'
                );

            it('can each be removed from a pinned tooltip', () => {
                let changed: Set<string> | undefined;
                const buttons = removeButtons(
                    addedProps({
                        isPinned: true,
                        onTooltipFieldsChange: fields => (changed = fields),
                    })
                );
                assert.equal(buttons.length, 1);
                buttons.simulate('click');
                assert.deepEqual(Array.from(changed!), []);
            });

            it('have no remove button while the tooltip only follows the cursor', () => {
                assert.equal(removeButtons(addedProps({})).length, 0);
            });

            it('stay listed as NA in a pinned tooltip when the point has no value, so they can still be removed', () => {
                const wrapper = mount(
                    <TooltipDisplay
                        {...addedProps({
                            isPinned: true,
                            clinicalAttributeValueMaps: new Map(),
                        })}
                    />
                );
                assert.include(wrapper.text(), 'Age: NA');
                assert.equal(
                    wrapper.find(
                        'button[data-test="embeddings-tooltip-remove-field"]'
                    ).length,
                    1
                );
            });
        });
    });
});
