import { assert } from 'chai';
import { MyVariantInfo } from 'genome-nexus-ts-api-client';
import { download, sortValue } from './Gnomad';

function myVariantInfoWithGnomadExome(
    ac: number,
    an: number,
    af: number | null
): MyVariantInfo {
    return {
        gnomadExome: {
            alleleCount: { ac },
            alleleNumber: { an },
            alleleFrequency: { af },
        },
    } as any;
}

describe('Gnomad column', () => {
    it('downloads a zero allele frequency as 0, as the table shows it', () => {
        const myVariantInfo = myVariantInfoWithGnomadExome(0, 1000, 0);

        assert.strictEqual(sortValue(myVariantInfo), 0);
        assert.strictEqual(download(myVariantInfo), '0');
    });

    it('downloads a non-zero allele frequency', () => {
        assert.strictEqual(
            download(myVariantInfoWithGnomadExome(5, 1000, 0.005)),
            '0.005'
        );
    });

    it('downloads an empty string when there is no gnomAD data', () => {
        assert.isNull(sortValue(undefined));
        assert.strictEqual(download(undefined), '');
        assert.strictEqual(download({} as MyVariantInfo), '');
    });
});
