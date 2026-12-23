import { TemplateStateMachine, createStateExtender } from '@ue-too/being';
import {
    IdleState,
    InProgressState,
    OneFingerPanPinchingState,
    PendingState,
    type TouchContext,
    type TouchEventMapping,
    type TouchEventPayload,
    type TouchOutputEvent,
    type TouchStates,
    angleSpan,
    convertFromWindow2ViewPortWithCanvasOperator,
} from '@ue-too/board';
import { type Point, PointCal } from '@ue-too/math';

import { type RotateAroundOutput, rotateAround } from './rotate-around';

/** How far two fingers must turn before the content starts to turn. */
export const TWIST_DEAD_ZONE = (10 * Math.PI) / 180;

type TwistTouchStates = TouchStates | 'TWISTING';

type TwistTouchOutputs = {
    touchmove: TouchOutputEvent | (TouchOutputEvent | RotateAroundOutput)[];
};

function direction(from: Point, to: Point): number {
    return Math.atan2(to.y - from.y, to.x - from.x);
}

/**
 * How far two fingers turned since the last move, in radians, clockwise
 * positive. Call it before anything updates the context's touch points.
 */
function fingersTurned(
    context: TouchContext,
    { points }: TouchEventPayload
): number {
    const [previousA, previousB] = context.getInitialTouchPointsPositions(
        points.map(point => point.ident)
    );
    if (previousA === undefined || previousB === undefined) {
        return 0;
    }
    const currentA = points.find(point => point.ident === previousA.ident)!;
    const currentB = points.find(point => point.ident === previousB.ident)!;
    // angleSpan takes the short way round, so crossing ±180° is no jump
    return angleSpan(
        direction(previousA, previousB),
        direction(currentA, currentB)
    );
}

/**
 * The board's touch machine plus a two-finger twist.
 *
 * ```
 * IDLE ──2 fingers──▶ PENDING ──move──▶ IN_PROGRESS ──turned 10°──▶ TWISTING
 *  ▲                                         │                         │
 *  └──────────── a finger goes up or down ───┴─────────────────────────┘
 * ```
 *
 * Until the fingers have turned past the dead zone, they pan and zoom as on
 * any board. From then on the content follows both fingers exactly.
 *
 * @example
 * ```ts
 * board.setTouchInputStateMachine(createTwistTouchInputStateMachine);
 * ```
 */
export function createTwistTouchInputStateMachine(context: TouchContext) {
    let turned = 0;
    const pinching = new OneFingerPanPinchingState();

    const extend = createStateExtender<
        TouchEventMapping,
        TouchContext,
        TwistTouchStates,
        TwistTouchOutputs
    >();

    // The stock machine only follows fingers while exactly two are down. Keep
    // following them at other times too: a stale position would show up as a
    // jump, or as a twist nobody made, once two fingers are down again.
    const addFingers = {
        action: (ctx: TouchContext, payload: TouchEventPayload) =>
            ctx.addTouchPoints(payload.points),
        defaultTargetState: 'IDLE',
    } as const;

    const watchForTwist = (state: PendingState | InProgressState) =>
        extend(state, {
            eventReactions: inherited => ({
                touchstart: addFingers,
                touchmove: {
                    ...inherited.touchmove!,
                    action: (ctx, payload, machine) => {
                        turned += fingersTurned(ctx, payload);
                        return inherited.touchmove!.action(
                            ctx,
                            payload,
                            machine
                        );
                    },
                },
            }),
            guards: {
                pastDeadZone: () => Math.abs(turned) >= TWIST_DEAD_ZONE,
            },
            eventGuards: {
                touchmove: [{ guard: 'pastDeadZone', target: 'TWISTING' }],
            },
        });

    return new TemplateStateMachine<
        TouchEventMapping,
        TouchContext,
        TwistTouchStates,
        TwistTouchOutputs
    >(
        {
            IDLE: extend(new IdleState(), {
                eventReactions: {
                    touchmove: {
                        action: (ctx, payload) =>
                            ctx.updateTouchPoints(payload.points),
                        defaultTargetState: 'IDLE',
                    },
                },
            }),
            PENDING: extend(watchForTwist(new PendingState()), {
                uponEnter: () => {
                    turned = 0;
                },
            }),
            IN_PROGRESS: watchForTwist(new InProgressState()),
            TWISTING: extend(new InProgressState(), {
                eventReactions: {
                    touchstart: addFingers,
                    touchmove: {
                        action: (ctx, payload) => {
                            const angle = fingersTurned(ctx, payload);
                            const panAndZoom = pinching.touchmove(ctx, payload);
                            if (panAndZoom.length === 0) {
                                return [];
                            }
                            const midpoint = PointCal.linearInterpolation(
                                payload.points[0],
                                payload.points[1],
                                0.5
                            );
                            return [
                                ...panAndZoom,
                                ...rotateAround(
                                    angle,
                                    convertFromWindow2ViewPortWithCanvasOperator(
                                        midpoint,
                                        ctx.canvas
                                    )
                                ),
                            ];
                        },
                        defaultTargetState: 'TWISTING',
                    },
                },
            }),
        },
        'IDLE',
        context
    );
}
