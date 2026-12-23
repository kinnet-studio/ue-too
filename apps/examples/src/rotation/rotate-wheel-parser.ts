import { type InputOrchestrator, VanillaKMTEventParser } from '@ue-too/board';

import type { createRotateKmtInputStateMachine } from './rotate-kmt-machine';

/** A pause this long, in milliseconds, ends a scroll. */
const SCROLL_GAP = 150;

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
 * The board's keyboard, mouse and trackpad parser, which also tells the state
 * machine about Alt/Option + scroll, as `scrollWithAlt`.
 */
export class RotateWheelEventParser extends VanillaKMTEventParser {
    private readonly latch = new WheelGestureLatch();

    constructor(
        private readonly rotateMachine: ReturnType<
            typeof createRotateKmtInputStateMachine
        >,
        private readonly inputOrchestrator: InputOrchestrator,
        canvas?: HTMLCanvasElement
    ) {
        super(rotateMachine, inputOrchestrator, canvas);
    }

    override scrollHandler(e: WheelEvent): void {
        if (this.disabled || !this.latch.rotates(e)) {
            super.scrollHandler(e);
            return;
        }
        e.preventDefault();
        const result = this.rotateMachine.happens('scrollWithAlt', {
            x: e.clientX,
            y: e.clientY,
            deltaX: e.deltaX,
            deltaY: e.deltaY,
        });
        if (result.handled && 'output' in result) {
            this.inputOrchestrator.processInputEventOutput(result.output);
        }
    }
}
