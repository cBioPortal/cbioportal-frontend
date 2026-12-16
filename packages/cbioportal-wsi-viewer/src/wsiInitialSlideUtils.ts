import { Sample, Slide, WsiStainFilter } from './wsiViewerTypes';
import { matchesWsiStainFilter } from './wsiSlideUtils';
import { slideKeysMatch } from './wsiSlideId';

export interface InitialSlideEntry {
    slide: Slide;
    sample: Sample;
}

export interface InitialSlideOptions {
    preferredSampleId?: string;
    /** Slide restored from the URL hash; takes precedence over all others. */
    preferredSlideId?: string;
    /** Slide named by a `slideKey` link; used when no hash slide matches. */
    requestedSlideKey?: string;
    stainFilter: WsiStainFilter;
    /** Only slides it accepts are considered. */
    matchesEntry?: (entry: InitialSlideEntry) => boolean;
}

/**
 * Picks the initial slide. Precedence: the hash slide, then the requested
 * link slide, then the default ranking (preferred sample and stain, H&E,
 * first). Unknown IDs fall through to the next level. A hash or link key
 * matches its own key first, then the same slide's key in the other form
 * (see `slideKeysMatch`).
 */
export function chooseInitialServableSlide(
    allSlides: Iterable<InitialSlideEntry>,
    options: InitialSlideOptions
): InitialSlideEntry | undefined {
    let preferredOtherForm: InitialSlideEntry | undefined;
    let requested: InitialSlideEntry | undefined;
    let requestedOtherForm: InitialSlideEntry | undefined;
    let preferredSampleMatchingStain: InitialSlideEntry | undefined;
    let preferredSampleHne: InitialSlideEntry | undefined;
    let preferredSampleAny: InitialSlideEntry | undefined;
    let matchingStain: InitialSlideEntry | undefined;
    let hne: InitialSlideEntry | undefined;
    let first: InitialSlideEntry | undefined;

    for (const entry of allSlides) {
        if (options.matchesEntry && !options.matchesEntry(entry)) {
            continue;
        }

        if (!first) {
            first = entry;
        }

        if (
            options.preferredSlideId &&
            entry.slide.slide_key === options.preferredSlideId
        ) {
            return entry;
        }
        if (slideKeysMatch(entry.slide.slide_key, options.preferredSlideId)) {
            preferredOtherForm = preferredOtherForm ?? entry;
        }

        if (
            options.requestedSlideKey &&
            entry.slide.slide_key === options.requestedSlideKey
        ) {
            requested = requested ?? entry;
        } else if (
            slideKeysMatch(entry.slide.slide_key, options.requestedSlideKey)
        ) {
            requestedOtherForm = requestedOtherForm ?? entry;
        }

        const inPreferredSample =
            !!options.preferredSampleId &&
            entry.sample.sample_id === options.preferredSampleId;
        const matchesRequestedStain = matchesWsiStainFilter(
            entry.slide,
            options.stainFilter
        );

        if (inPreferredSample) {
            preferredSampleAny = preferredSampleAny ?? entry;
            if (matchesRequestedStain) {
                preferredSampleMatchingStain =
                    preferredSampleMatchingStain ?? entry;
            }
            if (entry.slide.stain_kind === 'hne') {
                preferredSampleHne = preferredSampleHne ?? entry;
            }
        }

        if (matchesRequestedStain) {
            matchingStain = matchingStain ?? entry;
        }
        if (entry.slide.stain_kind === 'hne') {
            hne = hne ?? entry;
        }
    }

    return (
        preferredOtherForm ??
        requested ??
        requestedOtherForm ??
        preferredSampleMatchingStain ??
        preferredSampleHne ??
        preferredSampleAny ??
        matchingStain ??
        hne ??
        first
    );
}
