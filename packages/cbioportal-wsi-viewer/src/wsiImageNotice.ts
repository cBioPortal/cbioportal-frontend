import { writeWsiPanelFlag } from './wsiPanelChrome';

// Words that end in a period without ending the sentence.
const NOTICE_ABBREVIATIONS = new Set([
    'e.g',
    'i.e',
    'etc',
    'vs',
    'dr',
    'mr',
    'mrs',
    'ms',
    'prof',
    'st',
    'no',
    'fig',
    'inc',
    'ltd',
    'co',
    'u.s',
    'u.k',
]);

/**
 * The notice with its first sentence in bold: deployments put the restriction
 * first ("... MSK investigators only ...") and the request after it. A blank
 * line ends the lead explicitly. Otherwise a sentence ends at `.`, `!` or `?`
 * (and any closing parentheses or quotes) followed by white space (line
 * breaks too) and a capital letter, digit or opening quote, but not after a
 * common abbreviation ("e.g.", "Dr.", "U.S.") or a single letter, which reads
 * as an initial ("J. Doe"); a lead ending in one ("Cohort A.") needs the blank
 * line.
 */
export function splitImageNotice(notice: string): [string, string] {
    const blank = /\n[ \t]*\n/.exec(notice);
    if (blank) {
        return [
            notice.slice(0, blank.index).trim(),
            notice.slice(blank.index).trim(),
        ];
    }
    const end = /[.!?]["'\u2019\u201d)\]]*(?=\s+["'\u2018\u201c(\[]?[A-Z0-9])/g;
    let match: RegExpExecArray | null;
    while ((match = end.exec(notice))) {
        if (match[0][0] === '.') {
            const word = (/([A-Za-z][A-Za-z.]*)$/.exec(
                notice.slice(0, match.index)
            ) || [''])[0].toLowerCase();
            if (word.length === 1 || NOTICE_ABBREVIATIONS.has(word)) continue;
        }
        const leadEnd = match.index + match[0].length;
        return [notice.slice(0, leadEnd), notice.slice(leadEnd).trim()];
    }
    return [notice, ''];
}

/** A short hash of the notice text, so that new wording shows again. */
export function wsiImageNoticeHash(notice: string): string {
    let hash = 5381;
    for (let k = 0; k < notice.length; k++) {
        hash = ((hash << 5) + hash + notice.charCodeAt(k)) | 0;
    }
    return (hash >>> 0).toString(36);
}

/** Storage key for a dismissed notice: tied to its text, so new wording shows again. */
export function wsiImageNoticeDismissedKey(notice: string): string {
    return `wsiImageNoticeDismissed:${wsiImageNoticeHash(notice)}`;
}

const ACKNOWLEDGED_EVENT = 'wsiImageNoticeAcknowledged';

/**
 * Records that the user acknowledged the notice outside the viewer (the
 * portal's banner): the sidebar callout is dismissed too, including one that
 * is already showing.
 */
export function acknowledgeWsiImageNotice(notice: string): void {
    const key = wsiImageNoticeDismissedKey(notice.trim());
    writeWsiPanelFlag(key, true);
    window.dispatchEvent(new CustomEvent(ACKNOWLEDGED_EVENT, { detail: key }));
}

/** Calls `listener` with the dismissal key of each acknowledged notice; returns the unsubscribe. */
export function onWsiImageNoticeAcknowledged(
    listener: (key: string) => void
): () => void {
    const handler = (event: Event) =>
        listener((event as CustomEvent<string>).detail);
    window.addEventListener(ACKNOWLEDGED_EVENT, handler);
    return () => window.removeEventListener(ACKNOWLEDGED_EVENT, handler);
}
