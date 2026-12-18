import { convertToCSV } from './JSONtoCSV';

describe('convertToCSV', () => {
    it('preserves false and zero in exported mutation fields', () => {
        expect(
            convertToCSV(
                [{ isHotspot: false, proteinPosStart: 0 }],
                ['isHotspot', 'proteinPosStart']
            )
        ).toBe('isHotspot,proteinPosStart\r\nfalse,0');
    });

    it('exports null, undefined and absent fields as empty cells', () => {
        expect(
            convertToCSV(
                [{ first: null, second: undefined }],
                ['first', 'second', 'third']
            )
        ).toBe('first,second,third\r\n,,');
    });

    it('preserves true, nonzero numbers and strings', () => {
        expect(
            convertToCSV(
                [
                    {
                        isHotspot: true,
                        proteinPosStart: 12,
                        sampleId: 'sample-1',
                    },
                ],
                ['sampleId', 'isHotspot', 'proteinPosStart']
            )
        ).toBe('sampleId,isHotspot,proteinPosStart\r\nsample-1,true,12');
    });

    it('returns an empty string for no rows', () => {
        expect(convertToCSV([], ['isHotspot'])).toBe('');
    });
});
