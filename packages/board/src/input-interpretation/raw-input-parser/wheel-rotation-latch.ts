/** A pause this long, in milliseconds, ends a scroll. */
const SCROLL_GAP = 150;

/**
 * Decides whether a scroll rotates when it starts, and sticks to that until
 * the scroll pauses. A trackpad keeps sending wheel events after the fingers
 * lift; without this, letting go of Alt would turn the rest into a pan.
 *
 * @internal
 */
export class WheelRotationLatch {
    private _rotating = false;
    private _lastTime = -Infinity;

    rotates(
        event: Pick<WheelEvent, 'altKey' | 'ctrlKey' | 'timeStamp'>
    ): boolean {
        // Ctrl + scroll is zoom, and how browsers report a trackpad pinch
        if (event.ctrlKey) {
            this._lastTime = -Infinity;
            return false;
        }
        if (event.timeStamp - this._lastTime >= SCROLL_GAP) {
            this._rotating = event.altKey;
        }
        this._lastTime = event.timeStamp;
        return this._rotating;
    }
}
