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
 * first ("... MSK investigators only ...") and the request after it. A
 * sentence ends at `.`, `!` or `?` followed by white space (line breaks too)
 * and a capital letter, digit or opening quote, but not after a common
 * abbreviation ("e.g.", "Dr.", "U.S.") or a single initial ("J.").
 */
export function splitImageNotice(notice: string): [string, string] {
    const end = /[.!?](?=\s+["'(\[]?[A-Z0-9])/g;
    let match: RegExpExecArray | null;
    while ((match = end.exec(notice))) {
        if (match[0] === '.') {
            const word = (/([A-Za-z][A-Za-z.]*)$/.exec(
                notice.slice(0, match.index)
            ) || [''])[0].toLowerCase();
            if (word.length === 1 || NOTICE_ABBREVIATIONS.has(word)) continue;
        }
        return [
            notice.slice(0, match.index + 1),
            notice.slice(match.index + 1).trim(),
        ];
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
