import {
    findBySlideKey,
    formatSlideId,
    isSlideKey,
    shortSlideKeyForm,
    slideKeyFromSlideId,
    slideKeysMatch,
} from './wsiSlideId';

const KEY = 'WSI-0224-c7f9-4ba8-f4a6';
const SHORT_KEY = '0224c7f94ba8';

describe('isSlideKey', () => {
    it.each([KEY, SHORT_KEY])('accepts %p', key => {
        expect(isSlideKey(key)).toBe(true);
    });

    it.each([
        '',
        undefined,
        '0224c7f94ba',
        '0224c7f94ba8f',
        '0224C7F94BA8',
        'WSI-0224-c7f9-4ba8',
        'wsi-0224-c7f9-4ba8-f4a6',
        'WSI-0224-C7F9-4BA8-F4A6',
        'WSI-0224c7f94ba8f4a6',
        'WSI-0224-c7f9-4ba8-f4a6-0000',
        'part:0224c7f94ba8',
    ])('rejects %p', value => {
        expect(isSlideKey(value)).toBe(false);
    });
});

describe('shortSlideKeyForm', () => {
    it.each([
        [KEY, SHORT_KEY],
        [SHORT_KEY, SHORT_KEY],
        ['part:WSI-0224-c7f9-4ba8-f4a6', 'part:0224c7f94ba8'],
        [
            'block::part:WSI-1111-2222-3333-4444::block:WSI-aaaa-bbbb-cccc-dddd',
            'block::part:111122223333::block:aaaabbbbcccc',
        ],
        ['P-0000012-T01-IM5', 'P-0000012-T01-IM5'],
    ])('reads %p as %p', (key, short) => {
        expect(shortSlideKeyForm(key)).toBe(short);
    });
});

describe('slideKeysMatch', () => {
    it.each([
        [KEY, KEY],
        [SHORT_KEY, SHORT_KEY],
        [SHORT_KEY, KEY],
        [KEY, SHORT_KEY],
        ['part:0224c7f94ba8', 'part:WSI-0224-c7f9-4ba8-f4a6'],
        ['block:WSI-0224-c7f9-4ba8-f4a6', 'block:0224c7f94ba8'],
        [
            'block::part:111122223333::block:aaaabbbbcccc',
            'block::part:WSI-1111-2222-3333-4444::block:WSI-aaaa-bbbb-cccc-dddd',
        ],
    ])('matches %p and %p', (left, right) => {
        expect(slideKeysMatch(left, right)).toBe(true);
    });

    it.each([
        [KEY, 'WSI-0224-c7f9-4ba8-0000'],
        [SHORT_KEY, 'WSI-0224-c7f9-4ba9-f4a6'],
        [SHORT_KEY, '0224c7f94ba9'],
        ['part:0224c7f94ba8', 'block:WSI-0224-c7f9-4ba8-f4a6'],
        ['part:0224c7f94ba8', KEY],
        [SHORT_KEY, ''],
        [undefined, undefined],
    ])('does not match %p and %p', (left, right) => {
        expect(slideKeysMatch(left, right)).toBe(false);
    });
});

describe('findBySlideKey', () => {
    const keyOf = (item: { key: string }) => item.key;

    it('prefers the exact key', () => {
        const items = [{ key: KEY }, { key: SHORT_KEY }];
        expect(findBySlideKey(items, SHORT_KEY, keyOf)).toBe(items[1]);
        expect(findBySlideKey(items, KEY, keyOf)).toBe(items[0]);
    });

    it('finds a WSI- key by its 12-hex form', () => {
        const items = [{ key: 'WSI-ffff-ffff-ffff-ffff' }, { key: KEY }];
        expect(findBySlideKey(items, SHORT_KEY, keyOf)).toBe(items[1]);
    });

    it('finds a 12-hex key by its WSI- form', () => {
        const items = [{ key: 'ffffffffffff' }, { key: SHORT_KEY }];
        expect(findBySlideKey(items, KEY, keyOf)).toBe(items[1]);
    });

    it('is undefined when nothing or more than one item matches', () => {
        expect(
            findBySlideKey([{ key: 'ffffffffffff' }], SHORT_KEY, keyOf)
        ).toBeUndefined();
        expect(
            findBySlideKey(
                [{ key: KEY }, { key: 'WSI-0224-c7f9-4ba8-0000' }],
                SHORT_KEY,
                keyOf
            )
        ).toBeUndefined();
        expect(findBySlideKey([{ key: KEY }], '', keyOf)).toBeUndefined();
    });
});

describe('formatSlideId', () => {
    it('prefixes a 12-hex key with WSI- and groups it in fours', () => {
        expect(formatSlideId('1234094d6bc6')).toBe('WSI-1234-094d-6bc6');
    });

    it('shows a WSI- key as it is', () => {
        expect(formatSlideId(KEY)).toBe(KEY);
    });

    it.each([
        '',
        'slide-1',
        '1234094d6bc',
        '1234094D6BC6',
        'WSI-1234-094d-6bc6',
    ])('leaves %p unchanged', value => {
        expect(formatSlideId(value)).toBe(value);
    });
});

describe('slideKeyFromSlideId', () => {
    it.each([
        ['WSI-1234-094d-6bc6', '1234094d6bc6'],
        [' wsi-1234-094D-6BC6 ', '1234094d6bc6'],
        ['1234-094d-6bc6', '1234094d6bc6'],
        ['WSI-1234094d6bc6', '1234094d6bc6'],
        [KEY, KEY],
        [' wsi-0224-C7F9-4ba8-f4a6 ', KEY],
        ['0224-c7f9-4ba8-f4a6', KEY],
        ['WSI-0224c7f94ba8f4a6', KEY],
    ])('reads %p as %p', (text, key) => {
        expect(slideKeyFromSlideId(text)).toBe(key);
    });

    it.each([
        '1234094d6bc6',
        '0224c7f94ba8f4a6',
        'P-0000012-T06-IM7',
        'WSI-1234-094d-6bc',
        'WSI-0224-c7f9-4ba8-f4a',
        'WSI-0224-c7f9-4ba8-f4a6-0000',
        'abcd-efgh-1234',
        'WSI_SAMPLE',
    ])('is null for %p', text => {
        expect(slideKeyFromSlideId(text)).toBeNull();
    });

    it.each(['0a1b2c3d4e5f', KEY])('round-trips formatted %p', key => {
        expect(slideKeyFromSlideId(formatSlideId(key))).toBe(key);
    });
});
