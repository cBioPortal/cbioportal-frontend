/**
 * @jest-environment jsdom
 */
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { wsiImageNoticeDismissedKey } from 'cbioportal-wsi-viewer';
import UserMessager from 'shared/components/userMessager/UserMessage';
import WsiImageNoticeBanner, {
    wsiImageNoticeMessage,
} from './WsiImageNoticeBanner';

const mockServerConfig: Record<string, unknown> = {};

jest.mock('config/config', () => ({
    getServerConfig: () => mockServerConfig,
}));

const NOTICE =
    'Images are not to be shared outside of MSK. Please engage the Department.';

describe('wsiImageNoticeMessage', () => {
    it('is undefined when no notice is configured', () => {
        expect(wsiImageNoticeMessage(undefined)).toBeUndefined();
        expect(wsiImageNoticeMessage(null)).toBeUndefined();
        expect(wsiImageNoticeMessage('  ')).toBeUndefined();
    });

    it('keys the message by its wording and never expires it', () => {
        const message = wsiImageNoticeMessage(NOTICE)!;
        expect(message.id).toBe(wsiImageNoticeMessage(` ${NOTICE} `)!.id);
        expect(message.id).not.toBe(
            wsiImageNoticeMessage(`${NOTICE} New.`)!.id
        );
        expect(message.dateEnd).toBeGreaterThan(Date.now());
    });
});

describe('WsiImageNoticeBanner', () => {
    let top: HTMLElement;

    beforeEach(() => {
        localStorage.clear();
        sessionStorage.clear();
        top = document.createElement('div');
        top.id = 'pageTopContainer';
        document.body.appendChild(top);
        mockServerConfig.wsi_image_notice = NOTICE;
    });

    afterEach(() => {
        top.remove();
    });

    it('shows nothing when no notice is configured', () => {
        mockServerConfig.wsi_image_notice = '';
        const { container } = render(<WsiImageNoticeBanner />);
        expect(container.innerHTML).toBe('');
        expect(top.innerHTML).toBe('');
    });

    it('shows the notice in the top banner with its first sentence in bold', async () => {
        render(<WsiImageNoticeBanner />);
        const banner = await screen.findByTestId('wsi-image-notice-banner');
        expect(top.contains(banner)).toBe(true);
        expect(banner.querySelector('strong')!.textContent).toBe(
            'Images are not to be shared outside of MSK.'
        );
        expect(banner.textContent).toContain('Please engage the Department.');
    });

    it('has no close button: only "I understand" dismisses it', async () => {
        render(<WsiImageNoticeBanner />);
        await screen.findByTestId('wsi-image-notice-banner');
        expect(top.querySelector('.fa-close')).toBeNull();
        expect(screen.getByText('I understand')).toBeTruthy();
    });

    it('stays acknowledged until the wording changes', async () => {
        const first = render(<WsiImageNoticeBanner />);
        fireEvent.click(await screen.findByText('I understand'));
        expect(screen.queryByTestId('wsi-image-notice-banner')).toBeNull();
        expect(
            localStorage.getItem(
                `portalMessageKey-${wsiImageNoticeMessage(NOTICE)!.id}`
            )
        ).toBe('shown');
        // ... which also dismisses the viewer's sidebar copy.
        expect(localStorage.getItem(wsiImageNoticeDismissedKey(NOTICE))).toBe(
            '1'
        );
        first.unmount();

        // A banner for other wording, mounted alongside, shows once the
        // messages have loaded; the acknowledged one must still be absent.
        const other = `${NOTICE} Ask first.`;
        const again = render(
            <>
                <WsiImageNoticeBanner />
                <UserMessager
                    messages={[wsiImageNoticeMessage(other)!]}
                    includeStatusMessages={false}
                />
            </>
        );
        const shown = await screen.findAllByTestId('wsi-image-notice-banner');
        expect(shown).toHaveLength(1);
        expect(shown[0].textContent).toContain('Ask first.');
        again.unmount();

        mockServerConfig.wsi_image_notice = other;
        render(<WsiImageNoticeBanner />);
        expect(
            await screen.findByTestId('wsi-image-notice-banner')
        ).toBeTruthy();
    });
});
