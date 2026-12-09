import * as React from 'react';
import {
    acknowledgeWsiImageNotice,
    splitImageNotice,
    wsiImageNoticeHash,
} from 'cbioportal-wsi-viewer';
import { getServerConfig } from 'config/config';
import UserMessager, {
    IUserMessage,
} from 'shared/components/userMessager/UserMessage';

/**
 * The portal banner message for the slide images' terms of use
 * (`wsi_image_notice`), or undefined when none is configured. Its id is tied
 * to the wording, so an acknowledged notice shows again when the text changes.
 * Acknowledging it also dismisses the notice in the viewer's sidebar.
 */
export function wsiImageNoticeMessage(
    notice: string | null | undefined
): IUserMessage | undefined {
    const text = notice?.trim();
    if (!text) {
        return undefined;
    }
    const [lead, rest] = splitImageNotice(text);
    return {
        id: `wsi_image_notice_${wsiImageNoticeHash(text)}`,
        dateEnd: Number.MAX_SAFE_INTEGER,
        // Only "I understand" dismisses it.
        hideClose: true,
        // Acknowledging it also dismisses the viewer's sidebar copy.
        onDismiss: () => acknowledgeWsiImageNotice(text),
        content: (
            <span data-testid="wsi-image-notice-banner">
                <i className="fa fa-lock" aria-hidden="true" />{' '}
                <strong>{lead}</strong>
                {rest && ` ${rest}`}
                <button
                    type="button"
                    className="btn btn-xs"
                    data-action="dismiss"
                >
                    I understand
                </button>
            </span>
        ),
    };
}

/** Shows the image-use notice in the portal's top banner until the user acknowledges it. */
export default function WsiImageNoticeBanner() {
    const notice = getServerConfig().wsi_image_notice;
    const messages = React.useMemo(() => {
        const message = wsiImageNoticeMessage(notice);
        return message ? [message] : undefined;
    }, [notice]);
    if (!messages) {
        return null;
    }
    return (
        <UserMessager
            key={messages[0].id}
            messages={messages}
            includeStatusMessages={false}
        />
    );
}
