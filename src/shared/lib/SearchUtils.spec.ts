import { assert } from 'chai';
import { matchesSearchPattern } from './SearchUtils';

describe('SearchUtils', () => {
    describe('matchesSearchPattern', () => {
        it('matches a plain substring, ignoring case', () => {
            assert.isTrue(matchesSearchPattern('TCGA-A1-A0SB-01', 'a0sb'));
            assert.isFalse(matchesSearchPattern('TCGA-A1-A0SB-01', 'XYZ'));
        });

        it('keeps supporting valid regular expressions', () => {
            assert.isTrue(matchesSearchPattern('TCGA-A1-A0SB-01', '^tcga'));
            assert.isTrue(matchesSearchPattern('KRAS mutated', 'tp53|kras'));
            assert.isFalse(matchesSearchPattern('TCGA-A1-A0SB-01', '01$x'));
        });

        it('does not throw on an invalid regular expression', () => {
            ['(', '[', '*', '+', '?', '\\', 'TP53 (mut'].forEach(pattern => {
                assert.doesNotThrow(() =>
                    matchesSearchPattern('TP53 (mutated)', pattern)
                );
            });
        });

        it('falls back to a literal match when the pattern is not a valid regular expression', () => {
            assert.isTrue(matchesSearchPattern('TP53 (mutated)', 'tp53 (mut'));
            assert.isTrue(matchesSearchPattern('Amp + Mut', '+ mut'));
            assert.isTrue(matchesSearchPattern('[Unknown]', '['));
            assert.isFalse(matchesSearchPattern('TP53 mutated', '('));
        });

        it('searches non-string values by their string form', () => {
            const summary = ([
                'V600E',
                ', ',
                'G12D (germline)',
            ] as any) as string;
            assert.isTrue(matchesSearchPattern(summary, 'g12d'));
            assert.isTrue(matchesSearchPattern(summary, '(germ'));
            assert.isFalse(matchesSearchPattern(summary, 'KRAS'));
        });

        it('matches everything for an empty pattern', () => {
            assert.isTrue(matchesSearchPattern('anything', ''));
        });
    });
});
