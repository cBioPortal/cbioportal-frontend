import * as React from 'react';
import _ from 'lodash';
import generalStyles from 'shared/components/mutationTable/column/styles.module.scss';

export type WithNamespaceColumns = {
    namespaceColumns: {};
};

/**
 * @author Pim van Nierop
 */
export default class NumericNamespaceColumnFormatter {
    public static getData(
        data: WithNamespaceColumns[],
        namespaceName: any,
        namespaceColumnName: any
    ): number | null {
        if (_.isEmpty(data)) {
            return null;
        }
        return _.get(
            data[0].namespaceColumns,
            [namespaceName, namespaceColumnName],
            null
        );
    }

    public static sortValue(
        data: WithNamespaceColumns[],
        namespaceName: string,
        namespaceColumnName: string
    ): number | null {
        return NumericNamespaceColumnFormatter.getData(
            data,
            namespaceName,
            namespaceColumnName
        );
    }

    public static download(
        data: WithNamespaceColumns[],
        namespaceName: string,
        namespaceColumnName: string
    ): string {
        const value = NumericNamespaceColumnFormatter.getData(
            data,
            namespaceName,
            namespaceColumnName
        );
        return _.isNil(value) ? '' : value.toString();
    }

    public static renderFunction(
        data: WithNamespaceColumns[],
        namespaceName: string,
        namespaceColumnName: string
    ) {
        const download = NumericNamespaceColumnFormatter.getData(
            data,
            namespaceName,
            namespaceColumnName
        );
        return <div className={generalStyles['integer-data']}>{download}</div>;
    }
}
