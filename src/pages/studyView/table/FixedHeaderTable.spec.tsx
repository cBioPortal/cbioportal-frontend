import { assert } from 'chai';
import React from 'react';
import FixedHeaderTable from './FixedHeaderTable';
import { SelectionOperatorEnum } from '../TableUtils';

describe('FixedHeaderTable', () => {
    it('keeps hidden rows and pins each selection once when the download sort changes', () => {
        const data = [{ count: 1 }, { count: 3 }];
        const pinned = { count: 2 };
        const hidden = { count: 4 };
        const source = [data[0], pinned, hidden, data[1]];
        const table = new FixedHeaderTable<{ count: number }>({
            columns: [
                {
                    name: 'count',
                    render: row => <span>{row.count}</span>,
                    sortBy: row => row.count,
                },
            ],
            data,
            fixedTopRowsData: [pinned],
            numberOfSelectedRows: 1,
            sortBy: 'count',
            sortDirection: 'desc',
        });

        assert.deepEqual(table.getDownloadRowsData(source), [
            pinned,
            hidden,
            data[1],
            data[0],
        ]);
        table.sort({ sortBy: 'count' });
        assert.deepEqual(table.getDownloadRowsData(source), [
            pinned,
            data[0],
            data[1],
            hidden,
        ]);
        assert.deepEqual(source, [data[0], pinned, hidden, data[1]]);
    });

    it('marks the current selection operator as active in the dropdown', () => {
        const component = new FixedHeaderTable<any>({
            columns: [],
            data: [],
            numberOfSelectedRows: 2,
            defaultSelectionOperator: SelectionOperatorEnum.UNION,
        });

        const options = (component as any).getSelectionOptions() as React.ReactElement[];
        const byLabel = Object.fromEntries(
            options.map(option => [option.props.children.props.overlay.split(' ')[0], option])
        );

        assert.isFalse(byLabel.Intersection.props.active);
        assert.isTrue(byLabel.Union.props.active);
    });
});
