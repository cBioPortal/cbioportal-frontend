import { assert } from 'chai';
import { sleepUntil } from './TimeUtils';

describe('TimeUtils', () => {
    describe('sleepUntil', () => {
        it('resolves once the predicate becomes true', async () => {
            let ready = false;
            setTimeout(() => (ready = true), 30);
            await sleepUntil(() => ready, 10, 1000);
            assert.isTrue(ready);
        });

        it('rejects when the predicate is still false after the timeout', async () => {
            let error: Error | undefined;
            try {
                await sleepUntil(() => false, 10, 50);
            } catch (e) {
                error = e as Error;
            }
            assert.equal(error?.message, 'sleepUntil timeout');
        });

        it('rejects when the predicate throws', async () => {
            let error: Error | undefined;
            try {
                await sleepUntil(
                    () => {
                        throw new Error('window is gone');
                    },
                    10,
                    1000
                );
            } catch (e) {
                error = e as Error;
            }
            assert.equal(error?.message, 'window is gone');
        });
    });
});
