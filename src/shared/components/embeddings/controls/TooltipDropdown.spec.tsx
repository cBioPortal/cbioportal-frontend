import { assert } from 'chai';
import { mount } from 'enzyme';
import * as React from 'react';
import AsyncSelect from 'react-select/async';
import { TooltipDropdown } from './TooltipDropdown';

describe('TooltipDropdown', () => {
    it('reflects newly arrived option groups without serving stale cached results', async () => {
        const clinicalGroup = {
            label: 'Clinical Attributes',
            options: [{ value: 'clinical_AGE', label: 'Age' }],
        };
        const geneGroup = {
            label: 'Genes',
            options: [{ value: 'gene_7157', label: 'TP53' }],
        };

        const wrapper = mount(
            <TooltipDropdown
                selectedFields={new Set()}
                onSelectionChange={() => {}}
                options={[clinicalGroup]}
            />
        );

        const initialSelect = wrapper.find(AsyncSelect);
        assert.isNotOk(initialSelect.prop('cacheOptions'));
        assert.deepEqual(initialSelect.prop('defaultOptions'), [clinicalGroup]);

        wrapper.setProps({ options: [geneGroup, clinicalGroup] });
        wrapper.update();

        const updatedSelect = wrapper.find(AsyncSelect);
        assert.deepEqual(updatedSelect.prop('defaultOptions'), [
            geneGroup,
            clinicalGroup,
        ]);

        const loadOptions = updatedSelect.prop('loadOptions') as (
            input: string
        ) => Promise<any[]>;
        const matches = await loadOptions('TP53');
        assert.deepEqual(matches, [geneGroup]);
        wrapper.unmount();
    });
});
