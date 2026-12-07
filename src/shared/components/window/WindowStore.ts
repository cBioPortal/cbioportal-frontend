import _ from 'lodash';
import autobind from 'autobind-decorator';
import { action, comparer, computed, makeObservable, observable } from 'mobx';
import { isWebdriver } from 'cbioportal-frontend-commons';

export interface WindowSize {
    width: number;
    height: number;
}

type WindowLike = Pick<
    Window,
    'innerWidth' | 'innerHeight' | 'addEventListener'
>;

// The window size pages lay themselves out against. The width leaves out
// whatever is reserved along the right edge (the docked chat sidebar), so
// components that size themselves from it fit beside that panel.
export class PortalWindowStore {
    @observable private viewport: WindowSize = { width: 0, height: 0 };
    @observable reservedRightWidth = 0;

    constructor(windowObj: WindowLike | undefined, debounceMs = 500) {
        makeObservable(this);
        if (!windowObj) return;
        const update = () => this.setViewport(windowObj);
        update();
        windowObj.addEventListener(
            'resize',
            debounceMs > 0 ? _.debounce(update, debounceMs) : update
        );
    }

    @action
    private setViewport(windowObj: WindowLike) {
        this.viewport = {
            width: windowObj.innerWidth,
            height: windowObj.innerHeight,
        };
    }

    @action
    setReservedRightWidth(width: number) {
        this.reservedRightWidth = Math.max(0, width);
    }

    @computed({ equals: comparer.structural })
    get size(): WindowSize {
        return {
            width: Math.max(0, this.viewport.width - this.reservedRightWidth),
            height: this.viewport.height,
        };
    }

    @autobind
    getWindowWidth() {
        return this.size.width;
    }

    @autobind
    getWindowHeight() {
        return this.size.height;
    }
}

const hasWindow = typeof window === 'object';

export default new PortalWindowStore(
    hasWindow ? window : undefined,
    hasWindow && isWebdriver() ? 0 : 500
);
