import { test, expect, Page } from '../fixtures';
import { byTestHandle } from './helpers/common';

/**
 * DOM/logic tests for the results-view Co-Expression tab: the log scale
 * option is offered for RNA-seq values, but not for RNA-seq values that are
 * already log-transformed.
 */

const coexpressionUrl = (studyId: string) =>
    `/results/coexpression?Action=Submit&cancer_study_list=${studyId}` +
    `&case_set_id=${studyId}_all&gene_list=TP53&tab_index=tab_visualize`;

// The plot is drawn once its data has loaded, including whether the values
// are already log-transformed, so from then on the toolbar shows the log
// scale option or not for good. The URL can't choose the profiles, so check
// that both axes show the one the test is about.
async function waitForCoexpressionPlot(page: Page, profileName: string) {
    const tab = byTestHandle(page, 'coExpressionTabDiv');
    await expect(tab.locator('[data-test="CoExpressionPlot"]')).toBeVisible({
        timeout: 30000,
    });
    for (const axis of ['query', 'subject']) {
        await expect(
            tab.locator(
                `.coexpression-select-${axis}-profile .Select-value-label`
            )
        ).toContainText(profileName);
    }
    return tab;
}

test.describe('coexpression tab', () => {
    test('offers log scale for RNA-seq values that are linear', async ({
        page,
    }) => {
        // acc_tcga's only RNA-seq profile is RNA Seq V2 RSEM, with linear
        // values (GAPDH and ACTB above 100 in every sample).
        await page.goto(coexpressionUrl('acc_tcga'));
        const tab = await waitForCoexpressionPlot(
            page,
            'mRNA expression (RNA Seq V2 RSEM)'
        );
        await expect(tab.locator('[data-test="logScale"]')).toHaveCount(1);
    });

    test('no log scale for RNA-seq values that are already log-transformed', async ({
        page,
    }) => {
        // brca_cptac_2020's only RNA-seq profile, which both axes default to,
        // has log2 FPKM values (GAPDH and ACTB below 13 in every sample).
        await page.goto(coexpressionUrl('brca_cptac_2020'));
        const tab = await waitForCoexpressionPlot(
            page,
            'mRNA expression (FPKM, log2 transformed)'
        );
        await expect(tab.locator('[data-test="logScale"]')).toHaveCount(0);
    });
});
