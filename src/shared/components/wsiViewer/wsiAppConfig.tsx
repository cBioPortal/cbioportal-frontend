import * as React from 'react';
import { DownloadControlOption } from 'cbioportal-frontend-commons';
import {
    WsiMolecularServices,
    WsiViewerConfig,
    WsiViewerProps,
} from 'cbioportal-wsi-viewer';
import { getServerConfig } from 'config/config';
import { buildCBioPortalAPIUrl, buildCBioPortalPageUrl } from 'shared/api/urls';
import LoadingIndicator from 'shared/components/loadingIndicator/LoadingIndicator';
import { getSimplifiedMutationType } from 'shared/lib/oql/AccessorsForOqlFilter';
import { redirectToLogin } from 'shared/lib/redirectHelpers';
import {
    useWsiClinicalData,
    WsiClinicalState,
    WsiPatientClinicalData,
} from './wsiClinicalRows';

const WSI_OSD_PREFIX_URL = '/reactapp/osd-images/';

function renderWsiLoading() {
    return (
        <LoadingIndicator
            isLoading={true}
            center={true}
            size="big"
            noFade={true}
        />
    );
}

/** Molecular services for the viewer's tables. */
export function buildWsiMolecularServices(): WsiMolecularServices {
    return { getSimplifiedMutationType };
}

/** Viewer services from the portal configuration, installed at startup. */
export function buildWsiViewerConfig(): WsiViewerConfig {
    return {
        buildApiUrl: (path: string) => buildCBioPortalAPIUrl(path),
        buildPageUrl: (path: string, query: Record<string, string>) =>
            buildCBioPortalPageUrl(path, query),
        osdPrefixUrl: WSI_OSD_PREFIX_URL,
        molecular: buildWsiMolecularServices(),
        // Slides are authorized by the portal session, so an expired session
        // signs in again the way the portal's own 401s do.
        onSessionExpired: redirectToLogin,
        imageNotice: getServerConfig().wsi_image_notice || undefined,
    };
}

/**
 * Subject that scopes the viewer caches: the signed-in user name, else the
 * configured display name, else the anonymous user.
 */
export function wsiAuthScope(userName?: string): string {
    return userName || getServerConfig().user_display_name || 'anonymousUser';
}

// The viewer is its own async chunk, and OpenSeadragon another one loaded on
// first slide open: most patient pages have no slides.
export const LazyWsiViewer = React.lazy(() => {
    // The project TypeScript module target predates dynamic import syntax;
    // rspack still emits this as an async chunk.
    // @ts-ignore
    return import('cbioportal-wsi-viewer/viewer');
});

export type AppWsiViewerProps = Omit<
    WsiViewerProps,
    | 'authScope'
    | 'showDownload'
    | 'renderLoading'
    | 'clinicalRows'
    | 'sampleClinicalData'
> & {
    /** Signed-in user name, when the page knows it. */
    userName?: string;
    /**
     * The patient's clinical data for the sidebar, when the page has loaded
     * it (`null` while loading); fetched by the viewer when unset.
     */
    clinicalData?: WsiPatientClinicalData | null;
};

/**
 * The viewer's `sampleClinicalData`: the loaded sample data, `null` while it
 * loads, and unset after a failed request so the viewer requests the sample
 * attributes itself.
 */
export function wsiSampleClinicalData(
    clinical: WsiClinicalState | null | undefined
): WsiViewerProps['sampleClinicalData'] {
    if (clinical === null) return undefined;
    return clinical ? clinical.sampleData : null;
}

/** The package viewer configured for this portal, loaded lazily. */
export function AppWsiViewer({
    userName,
    clinicalData,
    ...viewerProps
}: AppWsiViewerProps) {
    // The viewer reads its sample attributes from the same data.
    const clinical = useWsiClinicalData(
        viewerProps.studyId,
        viewerProps.patientId,
        clinicalData
    );
    return (
        <React.Suspense
            fallback={
                <div
                    role="status"
                    aria-label="Loading pathology slides"
                    data-testid="wsi-viewer-loading"
                >
                    {renderWsiLoading()}
                </div>
            }
        >
            <LazyWsiViewer
                {...viewerProps}
                authScope={wsiAuthScope(userName)}
                showDownload={
                    getServerConfig().skin_hide_download_controls ===
                    DownloadControlOption.SHOW_ALL
                }
                renderLoading={renderWsiLoading}
                clinicalRows={clinical?.rows}
                sampleClinicalData={wsiSampleClinicalData(clinical)}
            />
        </React.Suspense>
    );
}
