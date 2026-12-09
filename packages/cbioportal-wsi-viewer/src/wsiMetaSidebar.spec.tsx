/**
 * @jest-environment jsdom
 */
import * as React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import {
    WsiMetaSidebar,
    wsiSidebarSectionCollapsedKey,
    wsiSidebarSectionExpandedKey,
} from './wsiMetaSidebar';
import {
    acknowledgeWsiImageNotice,
    splitImageNotice,
    wsiImageNoticeDismissedKey,
} from './wsiImageNotice';
import { WsiClinicalRow } from './wsiViewerTypes';

function renderSidebarJson(clinicalRows?: WsiClinicalRow[]): string {
    const renderer = TestRenderer.create(
        <WsiMetaSidebar
            width={300}
            showImageProperties={false}
            wsiRows={[]}
            showPathology={false}
            pathRows={[]}
            clinicalRows={clinicalRows}
        />
    );
    return JSON.stringify(renderer.toJSON());
}

describe('WsiMetaSidebar clinical section', () => {
    it('hides the Clinical section without clinical rows', () => {
        expect(renderSidebarJson(undefined)).not.toContain('"Clinical"');
    });

    it('renders clinical rows after Pathology', () => {
        const json = renderSidebarJson([
            { label: 'Sex', value: 'Female', labelTip: 'Sex' },
        ]);
        expect(json).toContain('"Clinical"');
        expect(json).toContain('"Female"');
        expect(json.indexOf('"Pathology"')).toBeLessThan(
            json.indexOf('"Clinical"')
        );
    });

    it('shows an empty state when no attributes have values', () => {
        const json = renderSidebarJson([]);
        expect(json).toContain('"Clinical"');
        expect(json).toContain('—');
    });
});

describe('WsiMetaSidebar collapsible sections', () => {
    beforeEach(() => window.localStorage.clear());

    function renderSidebar() {
        return TestRenderer.create(
            <WsiMetaSidebar
                width={300}
                showImageProperties={true}
                wsiRows={[{ label: 'Dimensions', value: '100 x 100' }]}
                showPathology={true}
                pathRows={[{ label: 'Stain', value: 'H&E' }]}
                clinicalRows={[{ label: 'Sex', value: 'Female' }]}
            />
        );
    }

    function isHidden(renderer: TestRenderer.ReactTestRenderer, id: string) {
        return renderer.root.findByProps({ id: `wsi-sidebar-section-${id}` })
            .props.hidden;
    }

    function toggle(renderer: TestRenderer.ReactTestRenderer, id: string) {
        return renderer.root.findByProps({
            'data-testid': `wsi-sidebar-section-${id}-toggle`,
        });
    }

    it.each(['imageProperties', 'pathology', 'clinical'])(
        'collapses and expands the %s section',
        id => {
            const renderer = renderSidebar();
            expect(toggle(renderer, id).props['aria-expanded']).toBe(true);

            act(() => toggle(renderer, id).props.onClick());
            expect(toggle(renderer, id).props['aria-expanded']).toBe(false);
            expect(isHidden(renderer, id)).toBe(true);
            expect(
                window.localStorage.getItem(wsiSidebarSectionCollapsedKey(id))
            ).toBe('1');

            act(() => toggle(renderer, id).props.onClick());
            expect(toggle(renderer, id).props['aria-expanded']).toBe(true);
            expect(
                window.localStorage.getItem(wsiSidebarSectionCollapsedKey(id))
            ).toBeNull();
        }
    );

    it('collapses one section without touching the others', () => {
        const renderer = renderSidebar();
        act(() => toggle(renderer, 'pathology').props.onClick());

        expect(isHidden(renderer, 'pathology')).toBe(true);
        expect(isHidden(renderer, 'imageProperties')).toBe(false);
        expect(isHidden(renderer, 'clinical')).toBe(false);
    });

    it('keeps collapsed content mounted', () => {
        const renderer = renderSidebar();
        act(() => toggle(renderer, 'clinical').props.onClick());
        expect(JSON.stringify(renderer.toJSON())).toContain('"Female"');
    });

    it('restores the stored collapsed state', () => {
        window.localStorage.setItem(
            wsiSidebarSectionCollapsedKey('clinical'),
            '1'
        );
        const renderer = renderSidebar();
        expect(toggle(renderer, 'clinical').props['aria-expanded']).toBe(false);
        expect(isHidden(renderer, 'clinical')).toBe(true);
    });
});

describe('WsiMetaSidebar clinical show more', () => {
    beforeEach(() => window.localStorage.clear());

    function renderSidebar(clinicalRows: WsiClinicalRow[]) {
        return TestRenderer.create(
            <WsiMetaSidebar
                width={300}
                showImageProperties={false}
                wsiRows={[]}
                showPathology={false}
                pathRows={[]}
                clinicalRows={clinicalRows}
            />
        );
    }

    const rows: WsiClinicalRow[] = [
        { label: 'Sex', value: 'Female' },
        { label: 'Primary Site', value: 'Skin', more: true },
        { label: 'Smoking History', value: 'Never', more: true },
    ];

    function moreButton(renderer: TestRenderer.ReactTestRenderer) {
        return renderer.root.findByProps({
            'data-testid': 'wsi-sidebar-section-clinical-more',
        });
    }

    function json(renderer: TestRenderer.ReactTestRenderer) {
        return JSON.stringify(renderer.toJSON());
    }

    it('hides more rows until expanded, and remembers the choice', () => {
        const renderer = renderSidebar(rows);
        expect(json(renderer)).toContain('"Female"');
        expect(json(renderer)).not.toContain('"Skin"');
        expect(json(renderer)).toContain('Show 2 more');
        expect(moreButton(renderer).props['aria-expanded']).toBe(false);

        act(() => moreButton(renderer).props.onClick());
        expect(json(renderer)).toContain('"Skin"');
        expect(json(renderer)).toContain('"Never"');
        expect(json(renderer)).toContain('Show less');
        expect(
            window.localStorage.getItem(
                wsiSidebarSectionExpandedKey('clinical')
            )
        ).toBe('1');

        act(() => moreButton(renderer).props.onClick());
        expect(json(renderer)).not.toContain('"Skin"');
        expect(
            window.localStorage.getItem(
                wsiSidebarSectionExpandedKey('clinical')
            )
        ).toBeNull();
    });

    it('restores the stored expanded state', () => {
        window.localStorage.setItem(
            wsiSidebarSectionExpandedKey('clinical'),
            '1'
        );
        expect(json(renderSidebar(rows))).toContain('"Skin"');
    });

    it('has no toggle without more rows', () => {
        const renderer = renderSidebar([{ label: 'Sex', value: 'Female' }]);
        expect(
            renderer.root.findAllByProps({
                'data-testid': 'wsi-sidebar-section-clinical-more',
            })
        ).toHaveLength(0);
    });

    it('offers only the toggle when every row is a more row', () => {
        const renderer = renderSidebar(rows.filter(row => row.more));
        expect(json(renderer)).toContain('—');
        expect(json(renderer)).toContain('Show 2 more');
    });
});

describe('WsiMetaSidebar image notice', () => {
    function json(imageNotice?: string): string {
        return JSON.stringify(
            TestRenderer.create(
                <WsiMetaSidebar
                    width={300}
                    showImageProperties={false}
                    wsiRows={[]}
                    showPathology={false}
                    pathRows={[]}
                    imageNotice={imageNotice}
                />
            ).toJSON()
        );
    }

    it('shows the notice under the Details header, before the sections', () => {
        const out = json(
            'Images courtesy of MSK Pathology and Laboratory Medicine. Research use requires collaboration with the Department.'
        );
        expect(out).toContain('wsi-image-notice');
        expect(out).toContain('Research use requires collaboration');
        expect(out.indexOf('"Details"')).toBeLessThan(
            out.indexOf('wsi-image-notice')
        );
        expect(out.indexOf('wsi-image-notice')).toBeLessThan(
            out.indexOf('"Image properties"')
        );
    });

    it('shows nothing when unset or blank', () => {
        expect(json(undefined)).not.toContain('wsi-image-notice');
        expect(json('   ')).not.toContain('wsi-image-notice');
    });
    it('puts the first sentence in bold', () => {
        const renderer = TestRenderer.create(
            <WsiMetaSidebar
                width={300}
                showImageProperties={false}
                wsiRows={[]}
                showPathology={false}
                pathRows={[]}
                imageNotice="Pathology images are available to MSK investigators only. Please engage the Department."
            />
        );
        const strong = renderer.root.findByType('strong');
        expect(strong.children).toEqual([
            'Pathology images are available to MSK investigators only.',
        ]);
        expect(JSON.stringify(renderer.toJSON())).toContain(
            'Please engage the Department.'
        );
    });
});

describe('WsiMetaSidebar image notice dismissal', () => {
    beforeEach(() => window.localStorage.clear());

    function sidebar(imageNotice: string) {
        return (
            <WsiMetaSidebar
                width={300}
                showImageProperties={false}
                wsiRows={[]}
                showPathology={false}
                pathRows={[]}
                imageNotice={imageNotice}
            />
        );
    }
    const has = (r: TestRenderer.ReactTestRenderer, id: string) =>
        r.root.findAll(
            n => n.props['data-testid'] === id && typeof n.type === 'string'
        ).length > 0;

    it('hides the notice behind a link that reopens it, remembered per text', () => {
        let r!: TestRenderer.ReactTestRenderer;
        act(() => {
            r = TestRenderer.create(sidebar('Terms A. More.'));
        });
        expect(has(r, 'wsi-image-notice')).toBe(true);
        act(() => {
            r.root
                .findByProps({ 'data-testid': 'wsi-image-notice-dismiss' })
                .props.onClick();
        });
        expect(has(r, 'wsi-image-notice')).toBe(false);
        expect(has(r, 'wsi-image-notice-show')).toBe(true);

        // Remembered on the next render of the same text ...
        let again!: TestRenderer.ReactTestRenderer;
        act(() => {
            again = TestRenderer.create(sidebar('Terms A. More.'));
        });
        expect(has(again, 'wsi-image-notice')).toBe(false);
        // ... but new wording shows again.
        let changed!: TestRenderer.ReactTestRenderer;
        act(() => {
            changed = TestRenderer.create(sidebar('Terms B. More.'));
        });
        expect(has(changed, 'wsi-image-notice')).toBe(true);

        act(() => {
            again.root
                .findByProps({ 'data-testid': 'wsi-image-notice-show' })
                .props.onClick();
        });
        expect(has(again, 'wsi-image-notice')).toBe(true);
    });

    it('hides the notice when it is acknowledged outside the viewer', () => {
        let r!: TestRenderer.ReactTestRenderer;
        act(() => {
            r = TestRenderer.create(sidebar('Terms A. More.'));
        });
        // Another notice's acknowledgement leaves this one showing.
        act(() => acknowledgeWsiImageNotice('Terms B. More.'));
        expect(has(r, 'wsi-image-notice')).toBe(true);

        act(() => acknowledgeWsiImageNotice(' Terms A. More. '));
        expect(has(r, 'wsi-image-notice')).toBe(false);
        expect(has(r, 'wsi-image-notice-show')).toBe(true);

        let again!: TestRenderer.ReactTestRenderer;
        act(() => {
            again = TestRenderer.create(sidebar('Terms A. More.'));
        });
        expect(has(again, 'wsi-image-notice')).toBe(false);
    });

    it('keys the dismissal to the wording', () => {
        expect(wsiImageNoticeDismissedKey('a')).toBe(
            wsiImageNoticeDismissedKey('a')
        );
        expect(wsiImageNoticeDismissedKey('a')).not.toBe(
            wsiImageNoticeDismissedKey('b')
        );
    });
});

describe('splitImageNotice', () => {
    it('splits off the first sentence', () => {
        expect(splitImageNotice('One. Two. Three.')).toEqual([
            'One.',
            'Two. Three.',
        ]);
        expect(splitImageNotice('Only one sentence.')).toEqual([
            'Only one sentence.',
            '',
        ]);
        expect(splitImageNotice('No end mark')).toEqual(['No end mark', '']);
    });

    it('does not split at abbreviations or initials', () => {
        expect(
            splitImageNotice(
                'Images are restricted (e.g. IRB-approved projects) to MSK investigators. Contact us.'
            )
        ).toEqual([
            'Images are restricted (e.g. IRB-approved projects) to MSK investigators.',
            'Contact us.',
        ]);
        expect(
            splitImageNotice('Ask Dr. Smith or J. Doe first. Then apply.')
        ).toEqual(['Ask Dr. Smith or J. Doe first.', 'Then apply.']);
        expect(splitImageNotice('For U.S. sites only. More.')).toEqual([
            'For U.S. sites only.',
            'More.',
        ]);
    });

    it('ends the lead inside closing parentheses and quotes', () => {
        expect(
            splitImageNotice('Do not share them (see the policy.) Please ask.')
        ).toEqual(['Do not share them (see the policy.)', 'Please ask.']);
        expect(
            splitImageNotice('Images are \u201cMSK only.\u201d Please ask.')
        ).toEqual(['Images are \u201cMSK only.\u201d', 'Please ask.']);
    });

    it('reads a single letter as an initial unless a blank line ends the lead', () => {
        expect(
            splitImageNotice('Use is limited to Cohort A. Contact us.')
        ).toEqual(['Use is limited to Cohort A. Contact us.', '']);
        expect(
            splitImageNotice(
                'Use is limited to Cohort A.\n\nContact us. Thanks.'
            )
        ).toEqual(['Use is limited to Cohort A.', 'Contact us. Thanks.']);
    });

    it('splits across a line break', () => {
        expect(splitImageNotice('Line one\ncontinues here.\nSecond.')).toEqual([
            'Line one\ncontinues here.',
            'Second.',
        ]);
    });
});
