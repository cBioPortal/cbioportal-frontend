import { TextEncoder, TextDecoder } from 'util';
(global as any).URL.createObjectURL = jest.fn();
(global as any).TextEncoder = TextEncoder;
(global as any).TextDecoder = TextDecoder;

import { observable, runInAction } from 'mobx';
import ResultsViewMutationMapper from './ResultsViewMutationMapper';
import ResultsViewMutationTable from './ResultsViewMutationTable';

describe('ResultsViewMutationMapper', () => {
    describe('columns', () => {
        it('includes clinical attribute columns alongside default and namespace columns', () => {
            const store = observable({
                namespaceColumnConfig: {
                    nsCol1: [{ label: 'NS 1' }],
                } as Record<string, { label: string }[]>,
                mutationsTabClinicalAttributes: {
                    result: [
                        {
                            clinicalAttributeId: 'AGE',
                            displayName: 'Diagnosis Age',
                        },
                        {
                            clinicalAttributeId: 'OS_STATUS',
                            displayName: 'Overall Survival Status',
                        },
                        {
                            clinicalAttributeId: 'SEX',
                            displayName: 'Sex',
                        },
                    ],
                },
            });

            const columnsDescriptor = Object.getOwnPropertyDescriptor(
                ResultsViewMutationMapper.prototype,
                'columns'
            )!;
            const context = { props: { store } };
            const getColumns = () =>
                columnsDescriptor.get!.call(context) as string[];

            const initialColumns = getColumns();
            expect(initialColumns).toEqual(
                expect.arrayContaining([
                    ...ResultsViewMutationTable.defaultProps.columns,
                    'nsCol1 0',
                    'AGE',
                    'OS_STATUS',
                    'SEX',
                ])
            );

            // Recompute columns (e.g. after transcript switch or data reload updates namespaceColumnConfig)
            runInAction(() => {
                store.namespaceColumnConfig = {
                    nsCol2: [{ label: 'NS 2' }],
                };
            });

            const updatedColumns = getColumns();
            expect(updatedColumns).toEqual(
                expect.arrayContaining([
                    ...ResultsViewMutationTable.defaultProps.columns,
                    'nsCol2 0',
                    'AGE',
                    'OS_STATUS',
                    'SEX',
                ])
            );
        });

        it('handles missing or empty clinical attributes without duplicating default columns', () => {
            const store = observable({
                namespaceColumnConfig: {},
                mutationsTabClinicalAttributes: {
                    result: undefined,
                },
            });

            const columnsDescriptor = Object.getOwnPropertyDescriptor(
                ResultsViewMutationMapper.prototype,
                'columns'
            )!;
            const columns = columnsDescriptor.get!.call({
                props: { store },
            }) as string[];

            expect(columns).toEqual(
                ResultsViewMutationTable.defaultProps.columns
            );
        });
    });
});
