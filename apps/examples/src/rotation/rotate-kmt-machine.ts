import {
    type KmtInputContext,
    type KmtInputEventMapping,
    type KmtInputEventOutputMapping,
    type KmtInputStates,
    type ScrollWithCtrlEventPayload,
    convertFromWindow2ViewPortWithCanvasOperator,
    expandKmtInputStateMachine,
} from '@ue-too/board';

import { type RotateAroundOutput, rotateAround } from './rotate-around';

const DEGREE = Math.PI / 180;
/** A standard mouse wheel notch is 100 pixels: 15 degrees. */
const ROTATION_PER_PIXEL = 0.15 * DEGREE;
const MAX_ROTATION_PER_EVENT = 15 * DEGREE;

type RotateKmtEvents = KmtInputEventMapping & {
    /** Where the pointer is in the window, and how far it scrolled. */
    scrollWithAlt: ScrollWithCtrlEventPayload;
};

type RotateKmtOutputs = KmtInputEventOutputMapping & {
    scrollWithAlt: RotateAroundOutput[];
};

/** How far a wheel event turns the content, in radians, clockwise positive. */
export function wheelRotation(deltaY: number): number {
    return Math.max(
        -MAX_ROTATION_PER_EVENT,
        Math.min(MAX_ROTATION_PER_EVENT, deltaY * ROTATION_PER_PIXEL)
    );
}

/**
 * The board's keyboard, mouse and trackpad machine plus a `scrollWithAlt`
 * event, which rotates around the pointer. Like the other scrolls, it only
 * does something in `IDLE`, so not in the middle of a drag.
 *
 * Takes the stock machine's context, so the input mode and everything else
 * the board tracks there keep working.
 *
 * @example
 * ```ts
 * const machine = createRotateKmtInputStateMachine(
 *     board.kmtInputStateMachine!.context
 * );
 * ```
 */
export function createRotateKmtInputStateMachine(context: KmtInputContext) {
    return expandKmtInputStateMachine<
        RotateKmtEvents,
        KmtInputContext,
        KmtInputStates,
        RotateKmtOutputs
    >(context, (stock, extend) => ({
        ...stock,
        IDLE: extend(stock.IDLE, {
            eventReactions: {
                scrollWithAlt: {
                    action: (ctx, { x, y, deltaY }) =>
                        rotateAround(
                            wheelRotation(deltaY),
                            convertFromWindow2ViewPortWithCanvasOperator(
                                { x, y },
                                ctx.canvas
                            )
                        ),
                    defaultTargetState: 'IDLE',
                },
            },
        }),
    }));
}
