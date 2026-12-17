import { test, expect, Page } from '../fixtures';
import { stubEmbeddingData } from './helpers/common';

/**
 * Port of end-to-end-test/local/specs/core/embeddings.spec.js.
 *
 * Functional (non-screenshot) coverage of the Similarity Maps tab: legend
 * toggling, sample counts, toolbar controls, selection/filtering, and URL
 * parameter handling. Lives in the remote lane for the same reason as
 * embeddings-screenshot.spec.ts: the embedding data and the
 * `msk_impact_50k_2026` cohort only exist against the public backend.
 *
 * The original wdio `coloring menu interactions` test targeted a
 * `[data-test="embeddings-coloring-menu"]` selector that does not exist in
 * the component and was guarded by `isExisting()`, so it never asserted
 * anything — it is intentionally not ported.
 */

const STUDY = 'msk_impact_50k_2026';
// Has a sample in the stubbed map.
const PATIENT = 'P-0000012';
const LEGEND = '[data-test="embeddings-legend"]';
const VIZ = '[data-test="embeddings-visualization"]';
const LEGEND_ITEM = `${LEGEND} [data-test="embeddings-legend-item"]`;
const LEGEND_SELECT_BUTTON = '[data-test="embeddings-legend-select-button"]';
const LEGEND_HIDE_BUTTON = '[data-test="embeddings-legend-hide-button"]';
const STATUS_BAR = '[data-test="embeddings-status-bar"]';
const PAN_BUTTON = '[data-test="embeddings-pan-button"]';
const SELECT_BUTTON = '[data-test="embeddings-select-button"]';
const FIT_BUTTON = '[data-test="embeddings-fit-button"]';
const SELECTION_CHIP = '[data-test="embeddings-selection-chip"]';
const CLEAR_BUTTON = '[data-test="embeddings-clear-button"]';
const MAKE_GLOBAL_BUTTON = '[data-test="embeddings-make-global-button"]';
const FILTER_TOGGLE = '[data-test="embeddings-filter-toggle"]';
const LOCK_MAP_BUTTON = '[data-test="embeddings-lock-map-button"]';
const STUDY_VIEW_LINK = '[data-test="patient-similarity-map-study-view-link"]';
const panelCountButton = (n: number) =>
    `[data-test="embeddings-panel-count-${n}"]`;

function coloringParam(selection: Record<string, string>): string {
    return encodeURIComponent(JSON.stringify(selection));
}

// Study-view filters are applied via the `#filterJson=` URL hash using the
// clinicalDataFilters schema (each value is an object); see
// tests/studyview.spec.ts for the canonical encoding.
function filterHash(values: string[]): string {
    return `#filterJson=${encodeURIComponent(
        JSON.stringify({
            clinicalDataFilters: [
                {
                    attributeId: 'CANCER_TYPE',
                    values: values.map(value => ({ value })),
                },
            ],
        })
    )}`;
}

async function gotoEmbeddings(page: Page, query = '') {
    await page.goto(
        `/study/embeddings?id=${STUDY}&featureFlags=EMBEDDINGS${query}`
    );
    await expect(page.locator(LEGEND)).toBeVisible({ timeout: 60000 });
}

// A closed loop around the middle of the map, which holds most of its points.
async function lassoLoop(page: Page) {
    const canvas = page.locator(`${VIZ} canvas`).first();
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const r = Math.min(box.width, box.height) * 0.35;
    return Array.from({ length: 41 }, (_, i) => {
        const a = (i / 40) * 2 * Math.PI;
        return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
    });
}

async function drawLasso(page: Page) {
    await page.locator(SELECT_BUTTON).click();
    const loop = await lassoLoop(page);
    await page.mouse.move(loop[0].x, loop[0].y);
    await page.mouse.down();
    for (const p of loop.slice(1)) {
        await page.mouse.move(p.x, p.y);
    }
    await page.mouse.up();
}

async function expectOneSelection(page: Page) {
    await expect(page.locator(SELECTION_CHIP)).toHaveCount(1, {
        timeout: 30000,
    });
    await expect(page.locator(STATUS_BAR)).toContainText(/Selection active/);
}

test.describe('embeddings tab interactions', () => {
    test.beforeEach(async ({ page }) => {
        await stubEmbeddingData(page);
    });

    test.describe('legend interactions', () => {
        test('offers Select and Hide on a legend row, swapping them in for the count on hover', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            const firstItem = page.locator(LEGEND_ITEM).first();
            await expect(firstItem).toBeVisible();

            await expect(firstItem.locator(LEGEND_SELECT_BUTTON)).toHaveCount(
                0
            );

            await firstItem.hover({ timeout: 30000 });
            await expect(firstItem.locator(LEGEND_SELECT_BUTTON)).toContainText(
                'Select'
            );
            await expect(firstItem.locator(LEGEND_HIDE_BUTTON)).toContainText(
                'Hide'
            );
        });

        test('hiding a category removes it from the plot; selecting one offers Unselect', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            const firstItem = page.locator(LEGEND_ITEM).first();
            await expect(firstItem).toBeVisible();

            // Select is its own axis, so the row stays visible and offers to undo.
            await firstItem.hover({ timeout: 30000 });
            await firstItem
                .locator(LEGEND_SELECT_BUTTON)
                .click({ timeout: 30000 });
            await firstItem.hover({ timeout: 30000 });
            await expect(firstItem.locator(LEGEND_SELECT_BUTTON)).toContainText(
                'Unselect'
            );

            // Hiding is the other axis - the category drops out of the plot
            // entirely, so its visible count goes to "0 / N", and a hidden
            // row can no longer be selected.
            await firstItem
                .locator(LEGEND_HIDE_BUTTON)
                .click({ timeout: 30000 });
            // The cursor is still sitting over the row after that click, and
            // the row shows its hover actions (not the count) while hovered -
            // move away so the count is what's actually rendered.
            await page.mouse.move(0, 0);
            await expect(firstItem).toContainText(/0\s*\/\s*[\d,]+/);
            await firstItem.hover({ timeout: 30000 });
            await expect(firstItem.locator(LEGEND_HIDE_BUTTON)).toContainText(
                'Show'
            );
            await expect(firstItem.locator(LEGEND_SELECT_BUTTON)).toHaveCount(
                0
            );
        });

        test('shows/hides all categories with the Show All/Hide All button', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            // Not getByRole('button').first(): the collapse/expand chevron is also a button and sits before this one.
            const toggle = page.locator(
                '[data-test="embeddings-legend-toggle-all"]'
            );
            await expect(toggle).toBeVisible();

            // Recomputes visibility for all 50k samples, can outrun the default click timeout.
            await toggle.click({ timeout: 30000 });
            await expect(toggle).toContainText('Show All');

            await toggle.click({ timeout: 30000 });
            await expect(toggle).toContainText('Hide All');
        });

        test('a legend search filters rows by name, case-insensitively', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            const search = page.locator(
                '[data-test="embeddings-legend-search"]'
            );
            await expect(search).toBeVisible();

            const itemCount = await page.locator(LEGEND_ITEM).count();
            // Default coloring is Cancer Type Detailed, so this matches
            // "Colorectal Adenocarcinoma" - not the coarser "Colorectal
            // Cancer" bucket from the plain Cancer Type attribute.
            await search.fill('COLORECTAL');
            await expect(page.locator(LEGEND_ITEM)).toHaveCount(1);
            await expect(page.locator(LEGEND_ITEM)).toContainText('Colorectal');

            // Clearing the search restores every row.
            await search.fill('');
            await expect(page.locator(LEGEND_ITEM)).toHaveCount(itemCount);
        });

        test('displays the total embedded sample count in the status bar', async ({
            page,
        }) => {
            // Total/visible counts live in the shared status bar, not the legend (which only shows per-category counts).
            await gotoEmbeddings(page);
            await expect(page.locator(STATUS_BAR)).toContainText(
                /[\d,]+ samples embedded in/
            );
            // An unfiltered cohort still has every patient "selected" in the
            // store, which must not read as an active selection here.
            await expect(page.locator(STATUS_BAR)).not.toContainText(
                /Selection active/
            );
            await expect(page.locator(FILTER_TOGGLE)).toHaveCount(0);
        });

        test('status bar switches to "Selection active" once a category is selected, and Clear restores it', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            const firstItem = page.locator(LEGEND_ITEM).first();
            await expect(firstItem).toBeVisible();

            // A selection masks the rest of the map rather than removing
            // it, so the count reads "selected", not "visible" (that is what
            // Filter does - see the dedicated test below).
            await firstItem.click({ timeout: 30000 });
            await expect(page.locator(STATUS_BAR)).toContainText(
                /Selection active.*[\d,]+\s*\/\s*[\d,]+.*selected/
            );
            await expect(page.locator(CLEAR_BUTTON)).toBeVisible();
            await expect(page.locator(MAKE_GLOBAL_BUTTON)).toBeVisible();

            await page.locator(CLEAR_BUTTON).click({ timeout: 30000 });
            await expect(page.locator(STATUS_BAR)).toContainText(
                /[\d,]+ samples embedded in/
            );
            await expect(page.locator(CLEAR_BUTTON)).not.toBeVisible();
        });

        test('legend counts reflect the selection while it is only masked, with nothing removed from the plot', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            const firstItem = page.locator(LEGEND_ITEM).first();
            const secondItem = page.locator(LEGEND_ITEM).nth(1);
            await expect(firstItem).toBeVisible();

            // Every row reserves a 1px border to avoid layout shift, so
            // check it's specifically no longer transparent once selected.
            await expect(firstItem).toHaveAttribute(
                'style',
                /border:\s*1px solid transparent/
            );

            await firstItem.click({ timeout: 30000 });
            await expect(firstItem).not.toHaveAttribute(
                'style',
                /border:\s*1px solid transparent/
            );
            // The mask only dims the remainder, but the counts still track
            // the selection: everything outside it reads "0 / total".
            await expect(secondItem).toContainText(/0\s*\/\s*[\d,]+/);
        });

        test('Filter reports the same selection as "visible" rather than "selected"', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            const firstItem = page.locator(LEGEND_ITEM).first();
            const secondItem = page.locator(LEGEND_ITEM).nth(1);
            await expect(firstItem).toBeVisible();

            await firstItem.click({ timeout: 30000 });
            await page.locator(FILTER_TOGGLE).click({ timeout: 30000 });
            await expect(page.locator(STATUS_BAR)).toContainText(
                /Selection active.*[\d,]+\s*\/\s*[\d,]+.*visible/
            );
            await expect(secondItem).toContainText(/0\s*\/\s*[\d,]+/);

            // Toggling it off puts the rest of the map back.
            await page.locator(FILTER_TOGGLE).click({ timeout: 30000 });
            await expect(page.locator(STATUS_BAR)).toContainText(
                /Selection active.*[\d,]+\s*\/\s*[\d,]+.*selected/
            );
        });
    });

    test.describe('toolbar controls', () => {
        test('renders control buttons in the visualization toolbar', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            await expect(page.locator(`${VIZ} button`).first()).toBeVisible();
        });
    });

    test.describe('selection and filtering', () => {
        // Navigate straight to the embeddings route with the filter in the
        // URL: clicking the tab from a freshly-loaded summary view is not
        // actionable within the action timeout while the 50k-sample study
        // view renders.
        test('a study-view filter highlights in place, without collapsing the rest into an Unselected bucket', async ({
            page,
        }) => {
            await page.goto(
                `/study/embeddings?id=${STUDY}&featureFlags=EMBEDDINGS${filterHash(
                    ['Colorectal Cancer']
                )}`
            );
            await expect(page.locator(LEGEND)).toBeVisible({ timeout: 60000 });
            await expect(
                page.locator(STATUS_BAR)
            ).toContainText(/Selection active/, { timeout: 60000 });

            // Everything outside the filter keeps its own category and just
            // dims, so its count reads "0 / total" rather than being rolled
            // into one grey row.
            await expect(page.locator(LEGEND)).not.toContainText('Unselected');
            await expect(page.locator(LEGEND)).toContainText(/0\s*\/\s*[\d,]+/);
        });

        test('a study-view filter alone (no local lasso/legend action) still offers Filter', async ({
            page,
        }) => {
            await page.goto(
                `/study/embeddings?id=${STUDY}&featureFlags=EMBEDDINGS${filterHash(
                    ['Colorectal Cancer']
                )}`
            );
            await expect(page.locator(LEGEND)).toBeVisible({ timeout: 60000 });

            // No local selection was made, so Clear/Make Global shouldn't
            // show - there's nothing local to clear/promote - but Filter
            // should, since it also governs this page-wide selection.
            const filterToggle = page.locator(FILTER_TOGGLE);
            await expect(filterToggle).toBeVisible({ timeout: 60000 });
            await expect(page.locator(CLEAR_BUTTON)).not.toBeVisible();
            await expect(page.locator(MAKE_GLOBAL_BUTTON)).not.toBeVisible();

            await filterToggle.click({ timeout: 30000 });
            await expect(page.locator(STATUS_BAR)).toContainText(
                /Selection active.*[\d,]+\s*\/\s*[\d,]+.*visible/
            );
        });
    });

    test.describe('multi-panel split view', () => {
        test('Pan/Select and panel-count controls are visible', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            await expect(page.locator(PAN_BUTTON)).toBeVisible();
            await expect(page.locator(SELECT_BUTTON)).toBeVisible();
            await expect(page.locator(FIT_BUTTON)).toBeVisible();
            await expect(page.locator(panelCountButton(1))).toBeVisible();
        });

        test('hides the per-embedding status sentence once Lock Map is disabled with multiple panels open', async ({
            page,
        }) => {
            // Single panel: the status bar reports this one panel's map and
            // its sample counts.
            await gotoEmbeddings(page);
            await expect(page.locator(STATUS_BAR)).toContainText(
                /[\d,]+ samples embedded in/
            );

            // Lock Map defaults to on, so opening a second panel still
            // shows one shared map/sample-size in the status bar.
            await page.locator(panelCountButton(2)).click({ timeout: 30000 });
            await expect(page.locator(VIZ)).toHaveCount(2, { timeout: 60000 });
            await expect(
                page.locator(STATUS_BAR)
            ).toContainText(/[\d,]+ samples embedded in/, { timeout: 60000 });

            // Disabling Lock Map lets each panel pick a different map, so
            // there's no longer a single "the" map/sample-size to report.
            await page
                .locator(LOCK_MAP_BUTTON)
                .first()
                .click({ timeout: 30000 });
            await expect(
                page.locator(STATUS_BAR)
            ).not.toContainText(/embedded in/, { timeout: 30000 });

            // Switching back to a single panel restores it regardless.
            await page.locator(panelCountButton(1)).click({ timeout: 30000 });
            await expect(page.locator(VIZ)).toHaveCount(1, { timeout: 60000 });
            await expect(
                page.locator(STATUS_BAR)
            ).toContainText(/[\d,]+ samples embedded in/, { timeout: 30000 });
        });

        test('a cross-panel selection filter is reflected in every open panel', async ({
            page,
        }) => {
            // Load directly into 2-panel mode via URL params, avoiding a race with the panel-count button.
            await page.goto(
                `/study/embeddings?id=${STUDY}&featureFlags=EMBEDDINGS&embeddings_panel2_map=msk_mosaic_2026_he`
            );
            await expect(page.locator(VIZ)).toHaveCount(2, { timeout: 60000 });
            await expect(page.locator(LEGEND).first()).toBeVisible({
                timeout: 60000,
            });

            // Cross-panel filter recomputes visibility across both panels' 50k samples, can outrun the default click timeout.
            const firstPanelFirstItem = page.locator(LEGEND_ITEM).first();
            await expect(firstPanelFirstItem).toBeVisible();
            await firstPanelFirstItem.click({ timeout: 60000 });

            await expect(page.locator(STATUS_BAR)).toContainText(
                /Selection active/
            );
            await expect(page.locator(CLEAR_BUTTON)).toBeVisible();

            await page.locator(CLEAR_BUTTON).click({ timeout: 60000 });
            await expect(
                page.locator(STATUS_BAR)
            ).not.toContainText(/Selection active/, { timeout: 30000 });
        });
    });

    test.describe('URL parameter handling', () => {
        test('initializes gene mutation coloring from the URL', async ({
            page,
        }) => {
            // Gene coloring is keyed by `<entrezGeneId>_<...>`; EGFR = 1956.
            const param = coloringParam({
                selectedOption: '1956_undefined',
                colorByMutationType: 'true',
                colorByCopyNumber: 'true',
                colorBySv: 'true',
            });
            await gotoEmbeddings(
                page,
                `&embeddings_coloring_selection=${param}`
            );
            // Mutation coloring replaces the default cancer-type legend
            // once the gene's mutation data loads; allow time for it.
            await expect(page.locator(LEGEND)).toContainText(
                /Missense|Truncating|Inframe|Not mutated/,
                {
                    timeout: 60000,
                }
            );
        });

        test('initializes clinical attribute coloring from the URL', async ({
            page,
        }) => {
            const param = coloringParam({
                selectedOption: `undefined_${JSON.stringify({
                    clinicalAttributeId: 'SEX',
                    patientAttribute: true,
                    studyId: STUDY,
                })}`,
                colorByMutationType: 'false',
                colorByCopyNumber: 'false',
                colorBySv: 'false',
            });
            await gotoEmbeddings(
                page,
                `&embeddings_coloring_selection=${param}`
            );
            await expect(page.locator(LEGEND)).toContainText(/Male|Female/, {
                timeout: 60000,
            });
        });
    });

    test.describe('lasso selection', () => {
        test('a mouse drag in Select mode makes a selection', async ({
            page,
        }) => {
            await gotoEmbeddings(page);
            await drawLasso(page);
            await expectOneSelection(page);
        });

        test('the patient view links to the selected samples, in Highlight and Filter mode', async ({
            page,
        }) => {
            await page.goto(
                `/patient/similarityMap?studyId=${STUDY}&caseId=${PATIENT}&featureFlags=EMBEDDINGS`
            );
            await expect(page.locator(LEGEND)).toBeVisible({ timeout: 60000 });
            await drawLasso(page);
            await expectOneSelection(page);
            const link = page.locator(STUDY_VIEW_LINK);
            await expect(link).toContainText(/Open [\d,]+ selected/);

            await page.locator(FILTER_TOGGLE).click();
            await expect(page.locator(STATUS_BAR)).toContainText('visible');
            await expect(link).toContainText(/Open [\d,]+ selected/);
        });

        test('the patient view links to the samples selected in another panel', async ({
            page,
        }) => {
            await page.goto(
                `/patient/similarityMap?studyId=${STUDY}&caseId=${PATIENT}&featureFlags=EMBEDDINGS`
            );
            await expect(page.locator(LEGEND)).toBeVisible({ timeout: 60000 });
            await page.locator(panelCountButton(2)).click();
            await expect(page.locator(`${VIZ} canvas`)).toHaveCount(2, {
                timeout: 30000,
            });
            const row = page
                .locator(LEGEND)
                .nth(1)
                .locator('[data-test="embeddings-legend-item"]')
                .first();
            await row.hover({ timeout: 30000 });
            await row.locator(LEGEND_SELECT_BUTTON).click();
            await expect(page.locator(STATUS_BAR)).toContainText(
                /Selection active/
            );

            const status = await page.locator(STATUS_BAR).innerText();
            const [, selected, total] = status.match(/([\d,]+) \/ ([\d,]+)/)!;
            expect(selected).not.toBe(total);
            await expect(page.locator(STUDY_VIEW_LINK)).toContainText(
                `Open ${selected} selected`
            );
        });

        test.describe('on a touch screen', () => {
            test.use({ hasTouch: true });

            test('a finger drag in Select mode makes a selection without scrolling the page', async ({
                page,
            }) => {
                await gotoEmbeddings(page);
                await page.locator(SELECT_BUTTON).tap();
                const loop = await lassoLoop(page);
                const scrollBefore = await page.evaluate(() => window.scrollY);

                // Playwright has no touch-drag API; CDP sends the raw touches.
                const cdp = await page.context().newCDPSession(page);
                await cdp.send('Input.dispatchTouchEvent', {
                    type: 'touchStart',
                    touchPoints: [loop[0]],
                });
                for (const p of loop.slice(1)) {
                    await cdp.send('Input.dispatchTouchEvent', {
                        type: 'touchMove',
                        touchPoints: [p],
                    });
                }
                await cdp.send('Input.dispatchTouchEvent', {
                    type: 'touchEnd',
                    touchPoints: [],
                });

                await expectOneSelection(page);
                expect(await page.evaluate(() => window.scrollY)).toBe(
                    scrollBefore
                );
            });
        });
    });
});
