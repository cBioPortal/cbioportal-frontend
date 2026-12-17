import { assert } from 'chai';
import { autorun } from 'mobx';
import { remoteData } from 'cbioportal-frontend-commons';
import { Gene } from 'cbioportal-ts-api-client';
import { MapColoringContext } from './MapColoringContext';

describe('MapColoringContext', () => {
    function makeContext() {
        const emptyRemote = <T>(val: T) =>
            remoteData<T>({ invoke: async () => val, default: val });
        const patientStore: any = {
            entrezGeneIdToGeneAll: emptyRemote({}),
            driverAnnotationSettings: {
                oncoKb: false,
                hotspots: false,
                customBinary: false,
                driversAnnotated: false,
            },
            oncoKbAnnotatedGenes: emptyRemote({}),
            allGenes: emptyRemote([]),
            clinicalAttributes: emptyRemote([]),
            genesets: emptyRemote([]),
            mutationData: emptyRemote([]),
            discreteCNAData: emptyRemote([]),
            structuralVariantData: emptyRemote([]),
            oncoKbCancerGenes: emptyRemote([]),
        };
        return new MapColoringContext(patientStore, () => ['study_a']);
    }

    const tp53: Gene = {
        entrezGeneId: 7157,
        hugoGeneSymbol: 'TP53',
        type: 'protein-coding',
    } as Gene;
    const kras: Gene = {
        entrezGeneId: 3845,
        hugoGeneSymbol: 'KRAS',
        type: 'protein-coding',
    } as Gene;

    it('unions coloring genes across panels without one panel wiping another', async () => {
        const context = makeContext();
        const disposer = autorun(() => {
            // Observe plotsSelectedGenes so MobxPromise evaluates.
            // eslint-disable-next-line @typescript-eslint/no-unused-expressions
            context.plotsSelectedGenes.result;
        });

        const flush = () => new Promise(resolve => setTimeout(resolve, 0));

        try {
            context.setColoringGenes([tp53], 'panel-1');
            await flush();
            assert.deepEqual(
                context.plotsSelectedGenes.result.map(g => g.entrezGeneId),
                [7157]
            );

            // A second panel mounting with clinical coloring must not clear panel 1's gene.
            context.setColoringGenes([], 'panel-2');
            await flush();
            assert.deepEqual(
                context.plotsSelectedGenes.result.map(g => g.entrezGeneId),
                [7157]
            );

            // A second panel picking a different gene adds it to the union.
            context.setColoringGenes([kras], 'panel-2');
            await flush();
            assert.deepEqual(
                context.plotsSelectedGenes.result.map(g => g.entrezGeneId),
                [3845, 7157]
            );

            // Unmounting panel 1 leaves panel 2's gene intact.
            context.setColoringGenes([], 'panel-1');
            await flush();
            assert.deepEqual(
                context.plotsSelectedGenes.result.map(g => g.entrezGeneId),
                [3845]
            );
        } finally {
            disposer();
        }
    });
});
