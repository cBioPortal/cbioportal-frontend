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

        it('measures the timeout in real time when ticks are delayed', async () => {
            // Make every tick look a second apart, as in a background tab.
            const realNow = Date.now;
            let calls = 0;
            let checks = 0;
            Date.now = () => calls++ * 1000;
            try {
                await sleepUntil(
                    () => {
                        checks++;
                        return false;
                    },
                    10,
                    2500
                );
                assert.fail('should have timed out');
            } catch (e) {
                assert.equal((e as Error).message, 'sleepUntil timeout');
            } finally {
                Date.now = realNow;
            }
            assert.equal(checks, 3);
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
