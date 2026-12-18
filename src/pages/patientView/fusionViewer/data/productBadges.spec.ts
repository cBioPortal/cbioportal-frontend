import { assert } from 'chai';
import {
    isCalledCombo,
    calledTranscriptLabel,
    resolveCallerState,
    withCanonicalWhenUnannotated,
} from './productBadges';
import { FusionEvent, TranscriptData } from './types';

const fusion = {
    gene1: { selectedTranscriptId: 'ENST_5' },
    gene2: { selectedTranscriptId: 'ENST_3' },
    callMethod: 'AFS',
    isRnaDerived: true,
} as FusionEvent;

describe('isCalledCombo', () => {
    it('is true only for the caller-reported combo', () => {
        assert.isTrue(isCalledCombo(fusion, 'ENST_5', 'ENST_3'));
        assert.isFalse(isCalledCombo(fusion, 'ENST_5', 'ENST_ALT'));
    });
});

describe('calledTranscriptLabel', () => {
    it('joins the two called transcripts', () => {
        assert.equal(calledTranscriptLabel(fusion), 'ENST_5::ENST_3');
    });
    it('omits the 3p side when gene2 is null', () => {
        const single = {
            gene1: { selectedTranscriptId: 'ENST_5' },
            gene2: null,
        } as FusionEvent;
        assert.equal(calledTranscriptLabel(single), 'ENST_5');
    });
});

describe('resolveCallerState', () => {
    it('returns the caller letters on the called combo', () => {
        const s = resolveCallerState(fusion, 'ENST_5', 'ENST_3');
        assert.equal(s.kind, 'called');
        if (s.kind === 'called') {
            assert.deepEqual(s.callers, [
                'Arriba',
                'FusionCatcher',
                'StarFusion',
            ]);
            assert.equal(s.rawCallMethod, 'AFS');
        }
    });

    it('returns a user-selected marker on any other combo', () => {
        const s = resolveCallerState(fusion, 'ENST_5', 'ENST_ALT');
        assert.equal(s.kind, 'userSelected');
        if (s.kind === 'userSelected') {
            assert.equal(s.calledTranscriptLabel, 'ENST_5::ENST_3');
            assert.isTrue(s.isRnaDerived);
        }
    });

    it('carries the DNA-SV flag through to the user-selected state', () => {
        const sv = { ...fusion, isRnaDerived: false } as FusionEvent;
        const s = resolveCallerState(sv, 'ENST_5', 'ENST_ALT');
        assert.equal(s.kind, 'userSelected');
        if (s.kind === 'userSelected') {
            assert.isFalse(s.isRnaDerived);
        }
    });
});

describe('withCanonicalWhenUnannotated', () => {
    const tx = (transcriptId: string, isCanonical: boolean) =>
        ({ transcriptId, isCanonical } as TranscriptData);
    const unannotated = {
        gene1: { selectedTranscriptId: '' },
        gene2: { selectedTranscriptId: '' },
        callMethod: 'INVERSION',
        isRnaDerived: false,
    } as FusionEvent;

    it('treats the canonical isoforms as annotated when the SV names none', () => {
        const f = withCanonicalWhenUnannotated(
            unannotated,
            tx('ENST_C5', true),
            tx('ENST_C3', true)
        );
        assert.equal(f.gene1.selectedTranscriptId, 'ENST_C5');
        assert.equal(f.gene2!.selectedTranscriptId, 'ENST_C3');
        assert.equal(
            resolveCallerState(f, 'ENST_C5', 'ENST_C3').kind,
            'called'
        );
        assert.equal(
            resolveCallerState(f, 'ENST_ALT', 'ENST_C3').kind,
            'userSelected'
        );
    });

    it('keeps a transcript the SV names', () => {
        const f = withCanonicalWhenUnannotated(
            fusion,
            tx('ENST_C5', true),
            tx('ENST_C3', true)
        );
        assert.equal(f.gene1.selectedTranscriptId, 'ENST_5');
        assert.equal(f.gene2!.selectedTranscriptId, 'ENST_3');
    });

    it('does not use a default transcript that is not canonical', () => {
        const f = withCanonicalWhenUnannotated(
            unannotated,
            tx('ENST_FIRST', false),
            undefined
        );
        assert.equal(f.gene1.selectedTranscriptId, '');
        assert.equal(f.gene2!.selectedTranscriptId, '');
    });

    it('does not fill in a transcript for an RNA-derived fusion', () => {
        const rna = { ...unannotated, isRnaDerived: true } as FusionEvent;
        const f = withCanonicalWhenUnannotated(
            rna,
            tx('ENST_C5', true),
            tx('ENST_C3', true)
        );
        assert.equal(f.gene1.selectedTranscriptId, '');
        assert.equal(f.gene2!.selectedTranscriptId, '');
    });

    it('leaves gene2 null for a single-gene event', () => {
        const single = { ...unannotated, gene2: null } as FusionEvent;
        const f = withCanonicalWhenUnannotated(
            single,
            tx('ENST_C5', true),
            undefined
        );
        assert.equal(f.gene1.selectedTranscriptId, 'ENST_C5');
        assert.isNull(f.gene2);
    });
});
