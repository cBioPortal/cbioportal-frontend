import { test, expect } from '../fixtures';
import {
    expectOncoprintScreenshot,
    getTextInOncoprintLegend,
    waitForOncoprint,
    waitForOncoprintLayout,
} from './helpers/oncoprint';

/**
 * Clonality (cancer cell fraction) heatmap tracks, drawn from the
 * allele-specific copy number data on mutations. msk_impact_50k_2026 is the
 * public study with CCF data. A fixed sample list keeps the oncoprint small
 * and covers mutations with high CCF, low CCF and no CCF estimate.
 */
const STUDY = 'msk_impact_50k_2026';
const SAMPLES = [
    // KRAS and TP53 mutated, both with CCF
    'P-0000082-T01-IM3',
    'P-0000083-T01-IM3',
    'P-0000144-T01-IM3',
    'P-0000367-T01-IM3',
    'P-0000562-T01-IM3',
    'P-0000625-T01-IM3',
    // TP53 mutated with CCF
    'P-0000004-T01-IM3',
    'P-0000015-T01-IM3',
    'P-0000055-T01-IM3',
    'P-0000060-T01-IM3',
    // TP53 mutated with low CCF
    'P-0000322-T01-IM3',
    'P-0000412-T01-IM3',
    'P-0000661-T01-IM3',
    'P-0000679-T01-IM3',
    // mutated without a CCF estimate
    'P-0000121-T01-IM3',
    'P-0000141-T01-IM3',
];
const MUTATION_PROFILE = `${STUDY}_mutations`;
const CCF_PROFILE = `${MUTATION_PROFILE}_ccf_heatmap`;

const URL =
    `/results/oncoprint?cancer_study_list=${STUDY}&case_set_id=-1` +
    `&case_ids=${encodeURIComponent(
        SAMPLES.map(s => `${STUDY}:${s}`).join('\n')
    )}` +
    '&profileFilter=mutations&gene_list=KRAS%20TP53&geneset_list=%20' +
    '&tab_index=tab_visualize&Action=Submit' +
    `&heatmap_track_groups=${encodeURIComponent(
        `${MUTATION_PROFILE},KRAS,TP53;${CCF_PROFILE},KRAS,TP53`
    )}`;

test.describe('oncoprint clonality (CCF) heatmap', () => {
    test('shows CCF heatmap tracks next to VAF heatmap tracks', async ({
        page,
    }) => {
        await page.goto(URL);
        await waitForOncoprint(page, 60000);
        // Heatmap tracks are added after the genetic tracks, once the
        // mutations have loaded: wait for both VAF and CCF track groups.
        await expect(
            page.locator('#oncoprintDiv').getByText('Clonality (CCF)')
        ).toBeVisible({ timeout: 30000 });
        await expect
            .poll(() => getTextInOncoprintLegend(page), { timeout: 30000 })
            .toMatch(/VAF Heatmap[\s\S]*CCF Heatmap/);
        await expect
            .poll(
                () =>
                    page.evaluate(() => {
                        const model = (window as any).frontendOnc.model;
                        return model
                            .getTracks()
                            .filter((id: number) =>
                                /^(KRAS|TP53)$/.test(
                                    model.getTrackLabel(id) || ''
                                )
                            ).length;
                    }),
                { timeout: 30000 }
            )
            // genetic, VAF and CCF tracks for each of the two genes
            .toBe(6);
        await waitForOncoprintLayout(page);
        await expectOncoprintScreenshot(page, 'clonality-ccf-heatmap.png');
    });
});
