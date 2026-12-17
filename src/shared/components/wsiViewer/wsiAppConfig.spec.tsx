/**
 * @jest-environment jsdom
 */
import * as React from 'react';
import { act, render, screen } from '@testing-library/react';
import {
    AppWsiViewer,
    buildWsiMolecularServices,
    buildWsiViewerConfig,
    wsiAuthScope,
    wsiSampleClinicalData,
} from './wsiAppConfig';

const mockServerConfig: Record<string, unknown> = {};
const mockWsiViewer = jest.fn((_props: Record<string, unknown>) => null);

jest.mock('config/config', () => ({
    getServerConfig: () => mockServerConfig,
}));

jest.mock('shared/api/urls', () => ({
    buildCBioPortalAPIUrl: (path: string) =>
        `https://portal.example/beta/${path}`,
}));

const mockSampleData = [
    {
        sampleId: 'S-1',
        clinicalAttributeId: 'TMB_NONSYNONYMOUS',
        value: '8.2',
    },
];

const mockRedirectToLogin = jest.fn();
jest.mock('shared/lib/redirectHelpers', () => ({
    redirectToLogin: () => mockRedirectToLogin(),
}));

const mockClinicalState = () => ({
    rows: [{ label: 'Sex', value: 'Female' }],
    sampleData: mockSampleData,
});
const mockUseWsiClinicalData = jest.fn(mockClinicalState);
jest.mock('./wsiClinicalRows', () => ({
    useWsiClinicalData: () => mockUseWsiClinicalData(),
}));

jest.mock('cbioportal-wsi-viewer/viewer', () => ({
    __esModule: true,
    default: (props: Record<string, unknown>) => mockWsiViewer(props),
}));

describe('buildWsiViewerConfig', () => {
    beforeEach(() => {
        Object.keys(mockServerConfig).forEach(
            key => delete mockServerConfig[key]
        );
        mockServerConfig.skin_hide_download_controls = 'show';
    });

    it('builds portal API URLs and the host services', () => {
        const config = buildWsiViewerConfig();

        expect(config.buildApiUrl('api/resource-table/query/fetch')).toBe(
            'https://portal.example/beta/api/resource-table/query/fetch'
        );
        expect(config.osdPrefixUrl).toBe('/reactapp/osd-images/');
    });

    it('signs in again when the viewer reports an expired session', () => {
        buildWsiViewerConfig().onSessionExpired!();
        expect(mockRedirectToLogin).toHaveBeenCalledTimes(1);
    });

    it('scopes caches by the user, the display name or the anonymous user', () => {
        mockServerConfig.user_display_name = 'display-user';
        expect(wsiAuthScope('user-a')).toBe('user-a');
        expect(wsiAuthScope()).toBe('display-user');

        delete mockServerConfig.user_display_name;
        expect(wsiAuthScope()).toBe('anonymousUser');
    });

    it('passes the image notice from the frontend properties', () => {
        expect(buildWsiViewerConfig().imageNotice).toBeUndefined();
        mockServerConfig.wsi_image_notice = '';
        expect(buildWsiViewerConfig().imageNotice).toBeUndefined();
        mockServerConfig.wsi_image_notice =
            'Images courtesy of MSK Pathology and Laboratory Medicine.';
        expect(buildWsiViewerConfig().imageNotice).toBe(
            'Images courtesy of MSK Pathology and Laboratory Medicine.'
        );
    });
});

describe('buildWsiMolecularServices', () => {
    it('simplifies mutation types like the rest of the portal', () => {
        const services = buildWsiMolecularServices();

        expect(services.getSimplifiedMutationType('Frame_Shift_Del')).toBe(
            'frameshift'
        );
        expect(buildWsiViewerConfig().molecular).toEqual(
            expect.objectContaining({
                getSimplifiedMutationType: expect.any(Function),
            })
        );
    });
});

describe('wsiSampleClinicalData', () => {
    it('is the sample data, null while loading, unset after a failure', () => {
        expect(wsiSampleClinicalData(mockClinicalState() as any)).toBe(
            mockSampleData
        );
        expect(wsiSampleClinicalData(undefined)).toBeNull();
        expect(wsiSampleClinicalData(null)).toBeUndefined();
    });
});

describe('AppWsiViewer', () => {
    beforeEach(() => {
        mockWsiViewer.mockClear();
        mockUseWsiClinicalData.mockImplementation(mockClinicalState);
    });

    it('leaves the sample attributes to the viewer when the clinical request fails', async () => {
        mockUseWsiClinicalData.mockImplementation((() => null) as any);

        await act(async () => {
            render(
                <AppWsiViewer
                    patientId="P-1"
                    studyId="study-1"
                    tileServerUrl="/wsi"
                    height={600}
                />
            );
        });

        const props =
            mockWsiViewer.mock.calls[mockWsiViewer.mock.calls.length - 1][0];
        expect(props.clinicalRows).toBeUndefined();
        expect('sampleClinicalData' in props).toBe(true);
        expect(props.sampleClinicalData).toBeUndefined();
    });

    it('hides the download control unless downloads are shown', async () => {
        mockServerConfig.skin_hide_download_controls = 'hide';

        await act(async () => {
            render(
                <AppWsiViewer
                    patientId="P-1"
                    studyId="study-1"
                    tileServerUrl="/wsi"
                    height={600}
                />
            );
        });

        expect(mockWsiViewer).toHaveBeenLastCalledWith(
            expect.objectContaining({ showDownload: false })
        );
    });

    it('loads the package viewer with the portal settings', async () => {
        mockServerConfig.skin_hide_download_controls = 'show';
        mockServerConfig.user_display_name = 'display-user';

        await act(async () => {
            render(
                <AppWsiViewer
                    userName="user-a"
                    patientId="P-1"
                    studyId="study-1"
                    tileServerUrl="/wsi"
                    height={600}
                />
            );
        });

        expect(screen.queryByTestId('wsi-viewer-loading')).toBeNull();
        expect(mockWsiViewer).toHaveBeenLastCalledWith(
            expect.objectContaining({
                patientId: 'P-1',
                studyId: 'study-1',
                tileServerUrl: '/wsi',
                height: 600,
                authScope: 'user-a',
                showDownload: true,
                renderLoading: expect.any(Function),
                clinicalRows: [{ label: 'Sex', value: 'Female' }],
                sampleClinicalData: mockSampleData,
            })
        );
    });
});
