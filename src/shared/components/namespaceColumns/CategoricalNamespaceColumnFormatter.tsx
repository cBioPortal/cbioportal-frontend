import * as React from 'react';
import _ from 'lodash';
import { WithNamespaceColumns } from './NumericNamespaceColumnFormatter';

/**
 * @author Pim van Nierop
 */
export default class CategoricalNamespaceColumnFormatter {
    public static getData(
        data: WithNamespaceColumns[],
        namespaceName: any,
        namespaceColumnName: any
    ): string | null {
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
    ): string | null {
        return CategoricalNamespaceColumnFormatter.getData(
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
        const value = CategoricalNamespaceColumnFormatter.getData(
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
        const download = CategoricalNamespaceColumnFormatter.getData(
            data,
            namespaceName,
            namespaceColumnName
        );
        return <div>{download}</div>;
    }
}
