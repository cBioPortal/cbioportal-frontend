import { FusionEvent, TranscriptData } from './types';
import { describeCallerSource } from './callerSource';

/**
 * Caller provenance for the VISUALIZED transcript combo.
 * - called    → the caller letters that identified the event (+ raw callMethod
 *               so DNA-SV variant-class strings still render on the default combo)
 * - userSelected → the user switched to an isoform the callers did not report;
 *               name the called transcript so the pill can say what was called.
 *               isRnaDerived decides the wording: an RNA fusion has a
 *               caller-reported isoform, a DNA SV only has an annotated one.
 */
export type CallerState =
    | { kind: 'called'; callers: string[]; rawCallMethod: string }
    | {
          kind: 'userSelected';
          calledTranscriptLabel: string;
          isRnaDerived: boolean;
      };

function called5p(fusion: FusionEvent): string {
    return fusion.gene1.selectedTranscriptId;
}

function called3p(fusion: FusionEvent): string {
    return fusion.gene2 ? fusion.gene2.selectedTranscriptId : '';
}

/** True when the visualized combo equals the caller-reported (called) combo. */
export function isCalledCombo(
    fusion: FusionEvent,
    active5pId: string,
    active3pId: string
): boolean {
    return active5pId === called5p(fusion) && active3pId === called3p(fusion);
}

/**
 * The fusion with the MSK canonical isoform filled in as the annotated
 * transcript of each partner whose structural variant names none (e.g. the MSK
 * studies, where site1/site2EnsemblTranscriptId are "NA"). The canonical isoform
 * is also the one the viewer shows by default, so without this the default view
 * is labelled "Alternate isoform" and its frame call is hidden. A partner keeps
 * its empty id when its default transcript is not the canonical one.
 *
 * DNA structural variants only: an RNA fusion's transcript is the one its caller
 * reported, so one the data does not name is not filled in.
 */
export function withCanonicalWhenUnannotated(
    fusion: FusionEvent,
    default5p: TranscriptData | undefined,
    default3p: TranscriptData | undefined
): FusionEvent {
    if (fusion.isRnaDerived) {
        return fusion;
    }
    const fill = (id: string, fallback: TranscriptData | undefined) =>
        id || (fallback && fallback.isCanonical ? fallback.transcriptId : '');
    return {
        ...fusion,
        gene1: {
            ...fusion.gene1,
            selectedTranscriptId: fill(
                fusion.gene1.selectedTranscriptId,
                default5p
            ),
        },
        gene2: fusion.gene2
            ? {
                  ...fusion.gene2,
                  selectedTranscriptId: fill(
                      fusion.gene2.selectedTranscriptId,
                      default3p
                  ),
              }
            : null,
    };
}

/** Label naming the called transcript combo, e.g. "ENST_5::ENST_3". */
export function calledTranscriptLabel(fusion: FusionEvent): string {
    const c3 = called3p(fusion);
    return c3 ? `${called5p(fusion)}::${c3}` : called5p(fusion);
}

export function resolveCallerState(
    fusion: FusionEvent,
    active5pId: string,
    active3pId: string
): CallerState {
    if (isCalledCombo(fusion, active5pId, active3pId)) {
        return {
            kind: 'called',
            callers: describeCallerSource(fusion.callMethod),
            rawCallMethod: fusion.callMethod,
        };
    }
    return {
        kind: 'userSelected',
        calledTranscriptLabel: calledTranscriptLabel(fusion),
        isRnaDerived: fusion.isRnaDerived,
    };
}
