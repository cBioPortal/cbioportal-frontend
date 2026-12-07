import { assert } from 'chai';
import { PortalWindowStore } from './WindowStore';

function fakeWindow(width: number, height: number) {
    const listeners: (() => void)[] = [];
    return {
        innerWidth: width,
        innerHeight: height,
        addEventListener: (_type: string, listener: () => void) => {
            listeners.push(listener);
        },
        resize(w: number, h: number) {
            this.innerWidth = w;
            this.innerHeight = h;
            listeners.forEach(l => l());
        },
    };
}

describe('PortalWindowStore', () => {
    it('reports the window size when nothing is reserved', () => {
        const store = new PortalWindowStore(fakeWindow(1440, 900) as any, 0);
        assert.deepEqual(store.size, { width: 1440, height: 900 });
    });

    it('leaves the reserved width out of the reported width', () => {
        const store = new PortalWindowStore(fakeWindow(1440, 900) as any, 0);
        store.setReservedRightWidth(400);
        assert.deepEqual(store.size, { width: 1040, height: 900 });
        assert.equal(store.getWindowWidth(), 1040);
        assert.equal(store.getWindowHeight(), 900);
    });

    it('follows window resizes with the reservation still applied', () => {
        const win = fakeWindow(1440, 900);
        const store = new PortalWindowStore(win as any, 0);
        store.setReservedRightWidth(400);
        win.resize(1920, 1080);
        assert.deepEqual(store.size, { width: 1520, height: 1080 });
    });

    it('never reports a negative width', () => {
        const store = new PortalWindowStore(fakeWindow(300, 900) as any, 0);
        store.setReservedRightWidth(400);
        assert.equal(store.size.width, 0);
        store.setReservedRightWidth(-20);
        assert.equal(store.reservedRightWidth, 0);
        assert.equal(store.size.width, 300);
    });

    it('reports zero without a window', () => {
        const store = new PortalWindowStore(undefined);
        assert.deepEqual(store.size, { width: 0, height: 0 });
    });
});
