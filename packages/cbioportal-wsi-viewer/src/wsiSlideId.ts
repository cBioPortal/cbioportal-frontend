/**
 * Slide keys come in two forms:
 * - `WSI-0224-c7f9-4ba8-f4a6`: `WSI-` and 16 lower-case hex chars in four
 *   groups;
 * - `0224c7f94ba8`: 12 lower-case hex chars, used by older data and links.
 *   It is exactly the first 12 hex chars of the matching `WSI-` key.
 * Part, block and specimen keys embed slide-style keys (`part:<key>`,
 * `block::part:<key>::block:<key>`), in either form.
 */
const SHORT_SLIDE_KEY = /^[0-9a-f]{12}$/;
const SLIDE_KEY = /^WSI(?:-[0-9a-f]{4}){4}$/;
const EMBEDDED_SLIDE_KEY = /WSI-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-[0-9a-f]{4}(?![0-9a-f])/g;
// WSI-1234-094d-6bc6-a1b2 and 1234-094d-6bc6-a1b2, or WSI-1234094d6bc6a1b2.
const DISPLAYED_SLIDE_ID = /^(?:wsi-)?([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})$|^wsi-([0-9a-f]{16})$/i;
// WSI-1234-094d-6bc6 and 1234-094d-6bc6, or WSI-1234094d6bc6.
const DISPLAYED_SHORT_SLIDE_ID = /^(?:wsi-)?([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})$|^wsi-([0-9a-f]{12})$/i;

/** True for a slide key in either form. */
export function isSlideKey(value: string | null | undefined): boolean {
    return !!value && (SLIDE_KEY.test(value) || SHORT_SLIDE_KEY.test(value));
}

/**
 * A key with every `WSI-` slide key in it cut to its first 12 hex chars, so
 * `WSI-0224-c7f9-4ba8-f4a6` becomes `0224c7f94ba8` and
 * `part:WSI-0224-c7f9-4ba8-f4a6` becomes `part:0224c7f94ba8`.
 */
export function shortSlideKeyForm(key: string): string {
    return key.replace(EMBEDDED_SLIDE_KEY, '$1$2$3');
}

/**
 * Whether two slide, part, block or specimen keys name the same thing: they
 * are equal, or one is in the 12-hex form and equals the other cut to its
 * first 12 hex chars. Two different `WSI-` keys never match.
 */
export function slideKeysMatch(
    left: string | null | undefined,
    right: string | null | undefined
): boolean {
    if (!left || !right) return false;
    if (left === right) return true;
    const shortLeft = shortSlideKeyForm(left);
    const shortRight = shortSlideKeyForm(right);
    return (
        shortLeft === shortRight && (shortLeft === left || shortRight === right)
    );
}

/**
 * The item whose key is `key`, or else the one item whose key matches it in
 * the other form (see `slideKeysMatch`). Undefined when nothing matches or
 * the match is ambiguous.
 */
export function findBySlideKey<T>(
    items: Iterable<T>,
    key: string | null | undefined,
    keyOf: (item: T) => string | null | undefined
): T | undefined {
    if (!key) return undefined;
    let match: T | undefined;
    let matches = 0;
    for (const item of items) {
        const itemKey = keyOf(item);
        if (itemKey === key) return item;
        if (slideKeysMatch(itemKey, key)) {
            match = item;
            matches += 1;
        }
    }
    return matches === 1 ? match : undefined;
}

/**
 * How the UI shows a slide key: a `WSI-` key as it is, a 12-hex key as `WSI-`
 * and its hex chars in groups of four (`WSI-1234-094d-6bc6`). Keys, links and
 * the API keep the stored form; anything that is not a slide key is returned
 * unchanged.
 */
export function formatSlideId(slideKey: string): string {
    return SHORT_SLIDE_KEY.test(slideKey)
        ? `WSI-${slideKey.slice(0, 4)}-${slideKey.slice(4, 8)}-${slideKey.slice(
              8
          )}`
        : slideKey;
}

/**
 * The slide key a displayed Slide ID stands for, or null when the text is not
 * a displayed Slide ID. `WSI-1234-094d-6bc6-a1b2` (also without the prefix,
 * or as `WSI-` and 16 hex chars, any case) reads as that `WSI-` key;
 * `WSI-1234-094d-6bc6` (same variants) as the 12-hex key `1234094d6bc6`.
 */
export function slideKeyFromSlideId(text: string): string | null {
    const trimmed = text.trim();
    const full = trimmed.match(DISPLAYED_SLIDE_ID);
    if (full) {
        const hex = full
            .slice(1)
            .filter(Boolean)
            .join('')
            .toLowerCase();
        return `WSI-${hex.match(/.{4}/g)!.join('-')}`;
    }
    const short = trimmed.match(DISPLAYED_SHORT_SLIDE_ID);
    return short
        ? short
              .slice(1)
              .filter(Boolean)
              .join('')
              .toLowerCase()
        : null;
}
