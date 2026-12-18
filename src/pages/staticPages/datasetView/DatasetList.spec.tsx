import { ReferenceCell } from './DatasetList';
import React from 'react';
import { assert } from 'chai';
import { shallow } from 'enzyme';

describe('DatasetList', () => {
    describe('ReferenceCell', () => {
        it('links the citation to its PubMed id', () => {
            const cell = shallow(
                <ReferenceCell citation="Smith et al. 2020" pmid="12345" />
            );
            const link = cell.find('a');
            assert.equal(link.length, 1);
            assert.include(link.prop<string>('href'), '/pubmed/12345');
            assert.include(link.text(), 'Smith et al. 2020');
        });

        it('shows the citation without a link when there is no PubMed id', () => {
            const cell = shallow(
                <ReferenceCell citation="Smith et al. 2020" />
            );
            assert.equal(cell.find('a').length, 0);
            assert.equal(cell.text(), 'Smith et al. 2020');
        });

        it('shows nothing when there is no citation', () => {
            const cell = shallow(<ReferenceCell citation="" pmid="12345" />);
            assert.equal(cell.find('a').length, 0);
            assert.equal(cell.text(), '');
        });
    });
});
