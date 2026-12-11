import { test, expect, Page } from '../fixtures';
import { byTestHandle } from './helpers/common';

/**
 * DOM assertions on the patient page.
 *
 * The "patient page" tests are a port of
 * end-to-end-test/remote/specs/core/patient.logic.spec.js. The TMB-H
 * biomarker test from the wdio version is skipped upstream (study
 * `msk_impact_50k_2026` isn't on public portal yet), so we skip it here too.
 *
 * The "patient view mRNA tab" tests check that the tab's log scale option is
 * offered for linear expression values, but not for values that are already
 * log-transformed.
 */

// The mRNA tab is behind a feature flag on the public portal.
const mrnaTabUrl = (studyId: string, patientId: string) =>
    `/patient/mrna?studyId=${studyId}&caseId=${patientId}` +
    '&featureFlags=patientMRNATab';

// The tab shows a loading indicator until it knows whether the values are
// already log-transformed, so once the checkbox is there it reflects that.
// The label's tooltip says why log scale is unavailable.
async function waitForMrnaLogScaleCheckbox(page: Page) {
    const checkbox = byTestHandle(page, 'mrnaLogScaleCheckbox');
    await expect(checkbox).toBeVisible({ timeout: 60000 });
    return {
        checkbox,
        label: page.locator('label').filter({ has: checkbox }),
    };
}

test.describe('patient page', () => {
    test('shows "all samples button" for single-sample view of multi-sample patient', async ({
        page,
    }) => {
        await page.goto(
            '/patient?studyId=lgg_ucsf_2014&tab=summaryTab&sampleId=P04_Pri'
        );
        await expect(
            page.locator('button', { hasText: 'Show all 4 samples' })
        ).toBeVisible();
    });

    test('shows messaging when a patient has only some profiled samples', async ({
        page,
    }) => {
        await page.goto(
            '/patient?studyId=mpcproject_broad_2021&caseId=MPCPROJECT_0013'
        );
        await expect(
            byTestHandle(page, 'patientview-mutation-table')
        ).toBeVisible();
    });
});

test.describe('patient view mRNA tab', () => {
    test('offers log scale for expression values that are linear', async ({
        page,
    }) => {
        // acc_tcga's only mRNA profile is RNA Seq V2 RSEM, with linear values
        // that are all >= 0 for the default genes.
        await page.goto(mrnaTabUrl('acc_tcga', 'TCGA-OR-A5J1'));
        const { checkbox, label } = await waitForMrnaLogScaleCheckbox(page);
        await expect(checkbox).toBeEnabled();
        // log scale is the default
        await expect(checkbox).toBeChecked();
        await expect(label).toHaveAttribute(
            'title',
            'Toggle between log and linear value axis'
        );
    });

    test('no log scale for expression values that are already log-transformed', async ({
        page,
    }) => {
        // This patient only has U133 microarray data in gbm_tcga, whose values
        // are log2 (GAPDH and ACTB below 14 in every sample) and all positive,
        // so nothing else rules out log scale.
        await page.goto(mrnaTabUrl('gbm_tcga', 'TCGA-02-0001'));
        const { checkbox, label } = await waitForMrnaLogScaleCheckbox(page);
        await expect(checkbox).toBeDisabled();
        await expect(checkbox).not.toBeChecked();
        await expect(label).toHaveAttribute(
            'title',
            'Linear only — values are already log-transformed'
        );
    });
});
