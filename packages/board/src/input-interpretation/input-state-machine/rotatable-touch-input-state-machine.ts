import {
    State,
    StateExtender,
    TemplateStateMachine,
    createStateExtender,
} from '@ue-too/being';
import type { Point } from '@ue-too/math';
import { PointCal } from '@ue-too/math';

import { angleSpan } from '../../camera/utils/rotation';
import { convertFromWindow2ViewPortWithCanvasOperator } from '../../utils/coorindate-conversion';
import { OneFingerPanPinchingState } from './one-finger-pan-touch-input-state-machine';
import { TouchContext, TouchPoints } from './touch-input-context';
import {
    IdleState,
    InProgressState,
    PendingState,
    TouchEventMapping,
    TouchEventPayload,
    TouchOutputEvent,
    TouchStates,
} from './touch-input-state-machine';

/** How far two fingers must turn before the content starts to turn. */
const TWIST_DEAD_ZONE = (10 * Math.PI) / 180;

/**
 * States of the rotatable touch input state machine.
 *
 * @remarks
 * The stock {@link TouchStates}, plus **TWISTING**: two fingers have turned
 * past the dead zone, and the content now follows both exactly.
 *
 * @category Input State Machine - Touch
 */
export type RotatableTouchStates = TouchStates | 'TWISTING';

/**
 * Outputs of the rotatable touch input state machine.
 *
 * @remarks
 * `touchmove` outputs a single `pan` or `zoom` like the stock machine, and an
 * array of `pan`, `zoom` and `rotate` while **TWISTING**.
 * {@link InputOrchestrator.processInputEventOutput} takes both.
 *
 * @category Input State Machine - Touch
 */
export type RotatableTouchInputEventOutputMapping = {
    touchmove: TouchOutputEvent | TouchOutputEvent[];
};

/** Where the two tracked fingers were at the last move, and are now. */
type FingerPairMove = {
    previous: [TouchPoints, TouchPoints];
    current: [TouchPoints, TouchPoints];
};

/** Call this before anything updates the context's touch points. */
function fingerPairMove(
    context: TouchContext,
    { points }: TouchEventPayload
): FingerPairMove | undefined {
    const [previousA, previousB] = context.getInitialTouchPointsPositions(
        points.map(point => point.ident)
    );
    if (previousA === undefined || previousB === undefined) {
        return undefined;
    }
    // The tracker only returns fingers whose idents are in `points`
    const now = (previous: TouchPoints) =>
        points.find(point => point.ident === previous.ident) as TouchPoints;
    return {
        previous: [previousA, previousB],
        current: [now(previousA), now(previousB)],
    };
}

function direction([from, to]: [Point, Point]): number {
    return Math.atan2(to.y - from.y, to.x - from.x);
}

/** How far the fingers turned, in radians, clockwise positive. */
function angleTurned(move: FingerPairMove): number {
    // angleSpan takes the short way round, so crossing ±180° is no jump
    return angleSpan(direction(move.previous), direction(move.current));
}

function createRotatableTouchStates(): Record<
    RotatableTouchStates,
    State<
        TouchEventMapping,
        TouchContext,
        RotatableTouchStates,
        RotatableTouchInputEventOutputMapping
    >
> {
    const extend = createStateExtender<
        TouchEventMapping,
        TouchContext,
        RotatableTouchStates,
        RotatableTouchInputEventOutputMapping
    >();
    const pinching = new OneFingerPanPinchingState();
    /** How far the fingers have turned since the two of them went down. */
    let turned = 0;

    // The stock states only follow fingers while exactly two are down. Keep
    // following them at other times too: a stale position would show up as a
    // jump, or as a twist nobody made, once two fingers are down again.
    const addFingers = {
        action: (context: TouchContext, payload: TouchEventPayload) =>
            context.addTouchPoints(payload.points),
        defaultTargetState: 'IDLE',
    } as const;

    const watchForTwist = (state: PendingState | InProgressState) =>
        extend(state, {
            eventReactions: inherited => ({
                touchstart: addFingers,
                touchmove: {
                    ...inherited.touchmove!,
                    action: (context, payload, machine) => {
                        const move = fingerPairMove(context, payload);
                        if (move) turned += angleTurned(move);
                        return inherited.touchmove!.action(
                            context,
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

    const twist = (
        context: TouchContext,
        payload: TouchEventPayload
    ): TouchOutputEvent[] => {
        const move = fingerPairMove(context, payload);
        const panAndZoom = pinching.touchmove(context, payload);
        if (!move) return panAndZoom;
        const contentAngle = angleTurned(move);
        return [
            ...panAndZoom,
            {
                type: 'rotate',
                // The content turns the opposite way to the camera, and
                // clockwise is the negative direction when y points up
                deltaRotation: context.alignCoordinateSystem
                    ? -contentAngle
                    : contentAngle,
                anchorPointInViewPort:
                    convertFromWindow2ViewPortWithCanvasOperator(
                        PointCal.linearInterpolation(
                            move.current[0],
                            move.current[1],
                            0.5
                        ),
                        context.canvas,
                        {
                            x: context.canvas.width / 2,
                            y: context.canvas.height / 2,
                        },
                        !context.alignCoordinateSystem
                    ),
            },
        ];
    };

    return {
        IDLE: extend(new IdleState(), {
            eventReactions: {
                touchmove: {
                    action: (context, payload) =>
                        context.updateTouchPoints(payload.points),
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
                touchmove: { action: twist, defaultTargetState: 'TWISTING' },
            },
        }),
    };
}

/**
 * Type alias for the rotatable touch input state machine.
 *
 * @category Input State Machine - Touch
 */
export type RotatableTouchInputStateMachine = TemplateStateMachine<
    TouchEventMapping,
    TouchContext,
    RotatableTouchStates,
    RotatableTouchInputEventOutputMapping
>;

/**
 * Creates a touch input state machine where a two-finger twist rotates the
 * camera.
 *
 * @param context - Touch point tracking and canvas access, e.g. a
 * {@link TouchInputTracker}
 * @returns A machine that takes the same events as
 * {@link createTouchInputStateMachine}'s
 *
 * @remarks
 * An opt-in alternative to the board's default touch machine. Two fingers pan
 * and zoom as they do there until they have turned 10°. From then on the
 * content pans, zooms and rotates to stay under both fingers. The first 10°
 * are dropped, so rotation starts without a jump.
 *
 * **State Flow**:
 * ```
 * IDLE ──2 fingers──▶ PENDING ──move──▶ IN_PROGRESS ──turned 10°──▶ TWISTING
 *  ▲                                         │                         │
 *  └──────────── a finger goes up or down ───┴─────────────────────────┘
 * ```
 *
 * A single finger does nothing: this machine and
 * {@link createOneFingerPanTouchInputStateMachine} can't be combined yet. To
 * change the behaviour, start from
 * {@link expandRotatableTouchInputStateMachine}.
 *
 * @category Input State Machine - Touch
 *
 * @example
 * ```typescript
 * const board = new Board(canvas);
 * board.setTouchInputStateMachine(createRotatableTouchInputStateMachine);
 * ```
 *
 * @see {@link createRotatableKmtInputStateMachine} for mouse and trackpad
 */
export function createRotatableTouchInputStateMachine(
    context: TouchContext
): RotatableTouchInputStateMachine {
    return new TemplateStateMachine<
        TouchEventMapping,
        TouchContext,
        RotatableTouchStates,
        RotatableTouchInputEventOutputMapping
    >(createRotatableTouchStates(), 'IDLE', context);
}

/**
 * The callback {@link expandRotatableTouchInputStateMachine} calls with the
 * stock states.
 *
 * @remarks
 * `stock` holds every built-in rotatable touch state already typed for the
 * expanded machine; `extend` is {@link createStateExtender} bound to the same
 * generics. Return the full state map for the expanded machine.
 *
 * @category Input State Machine - Touch
 */
export type RotatableTouchInputStateMachineExpansion<
    E extends TouchEventMapping,
    C extends TouchContext,
    S extends string,
    O extends RotatableTouchInputEventOutputMapping &
        Partial<Record<keyof E, unknown>>,
> = (
    stock: Record<RotatableTouchStates, State<E, C, S, O>>,
    extend: StateExtender<E, C, S, O>
) => Record<S, State<E, C, S, O>>;

/**
 * Builds a rotatable touch input state machine with more events, states,
 * context or outputs than the stock one, reusing every built-in state.
 *
 * @param context - The expanded context; must satisfy {@link TouchContext}
 * @param define - Receives the stock states and an `extend` helper, returns
 * the expanded state map. See {@link RotatableTouchInputStateMachineExpansion}.
 * @param initialState - Defaults to `'IDLE'`
 * @returns A machine over the expanded generics
 *
 * @remarks
 * Same rules as {@link expandTouchInputStateMachine}: every generic must be a
 * superset of the stock one, `S` must include every
 * {@link RotatableTouchStates} member, and shared events keep the stock
 * payload.
 *
 * @category Input State Machine - Touch
 *
 * @example
 * Show a compass while the user twists:
 * ```typescript
 * board.setTouchInputStateMachine(context =>
 *     expandRotatableTouchInputStateMachine<
 *         TouchEventMapping,
 *         TouchContext,
 *         RotatableTouchStates,
 *         RotatableTouchInputEventOutputMapping
 *     >(context, (stock, extend) => ({
 *         ...stock,
 *         TWISTING: extend(stock.TWISTING, {
 *             uponEnter: () => compass.show(),
 *         }),
 *     }))
 * );
 * ```
 */
export function expandRotatableTouchInputStateMachine<
    E extends TouchEventMapping,
    C extends TouchContext,
    S extends string,
    O extends RotatableTouchInputEventOutputMapping &
        Partial<Record<keyof E, unknown>>,
>(
    context: C,
    define: [RotatableTouchStates] extends [S]
        ? RotatableTouchInputStateMachineExpansion<E, C, S, O>
        : {
              error: 'expanded states must include every RotatableTouchStates member';
          },
    initialState: S = 'IDLE' as S
): TemplateStateMachine<E, C, S, O> {
    // The generic constraints guarantee the superset relation
    const stock = createRotatableTouchStates() as unknown as Record<
        RotatableTouchStates,
        State<E, C, S, O>
    >;
    const states = (
        define as RotatableTouchInputStateMachineExpansion<E, C, S, O>
    )(stock, createStateExtender<E, C, S, O>());
    return new TemplateStateMachine<E, C, S, O>(states, initialState, context);
}
