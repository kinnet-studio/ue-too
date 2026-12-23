import { type InputOrchestrator, VanillaKMTEventParser } from '@ue-too/board';

import { rotateAround } from './rotate-around';

const DEGREE = Math.PI / 180;
/** A standard mouse wheel notch is 100 pixels: 15 degrees. */
const ROTATION_PER_PIXEL = 0.15 * DEGREE;
const MAX_ROTATION_PER_EVENT = 15 * DEGREE;
/** A pause this long, in milliseconds, ends a scroll. */
const SCROLL_GAP = 150;

/** How far a wheel event turns the content, in radians, clockwise positive. */
export function wheelRotation(deltaY: number): number {
    return Math.max(
        -MAX_ROTATION_PER_EVENT,
        Math.min(MAX_ROTATION_PER_EVENT, deltaY * ROTATION_PER_PIXEL)
    );
}

/**
 * Decides whether a scroll rotates when it starts, and sticks to that until
 * the scroll pauses. A trackpad keeps sending wheel events after the fingers
 * lift; without this, letting go of Alt would turn the rest into a pan.
 */
export class WheelGestureLatch {
    private rotating = false;
    private lastTime = -Infinity;

    rotates(
        event: Pick<WheelEvent, 'altKey' | 'ctrlKey' | 'timeStamp'>
    ): boolean {
        // Ctrl + scroll is zoom, and how browsers report a trackpad pinch
        if (event.ctrlKey) {
            this.lastTime = -Infinity;
            return false;
        }
        if (event.timeStamp - this.lastTime >= SCROLL_GAP) {
            this.rotating = event.altKey;
        }
        this.lastTime = event.timeStamp;
        return this.rotating;
    }
}

/**
 * The board's keyboard, mouse and trackpad parser, plus Alt/Option + scroll
 * to rotate around the pointer.
 */
export class RotateWheelEventParser extends VanillaKMTEventParser {
    private readonly latch = new WheelGestureLatch();

    constructor(
        stateMachine: ConstructorParameters<typeof VanillaKMTEventParser>[0],
        private readonly inputOrchestrator: InputOrchestrator,
        canvas?: HTMLCanvasElement
    ) {
        super(stateMachine, inputOrchestrator, canvas);
    }

    override scrollHandler(e: WheelEvent): void {
        if (this.disabled || !this._canvas || !this.latch.rotates(e)) {
            super.scrollHandler(e);
            return;
        }
        e.preventDefault();
        const rect = this._canvas.getBoundingClientRect();
        this.inputOrchestrator.processInputEventOutput(
            rotateAround(wheelRotation(e.deltaY), {
                x: e.clientX - (rect.left + rect.width / 2),
                y: e.clientY - (rect.top + rect.height / 2),
            })
        );
    }
}
