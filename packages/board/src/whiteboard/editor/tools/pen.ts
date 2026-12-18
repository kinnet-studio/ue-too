import type { PenShape } from '../../document/types';
import {
    type PenSmoothing,
    freehand,
    roundJoins,
} from '../../geometry/rounded-pen';
import {
    type PointPair,
    roundPoints,
    simplifyPoints,
} from '../../geometry/simplify';
import { extendSmoothStroke } from '../../geometry/smooth';
import {
    PEN_MIN_STEP_PX,
    PEN_SIMPLIFY_TOLERANCE_PX,
    penSmoothOptions,
} from '../../geometry/stroke-defaults';
import {
    type ToolContext,
    type ToolMachine,
    createToolMachine,
} from '../tool-context';
import { cancelGesture, newShape } from './shared';

/**
 * The pen's states.
 *
 * @group Whiteboard Editor
 */
export type PenStates = 'IDLE' | 'DRAWING';

/**
 * The pen: drag to draw a stroke; a tap leaves a dot. The pen stays picked.
 *
 * @remarks
 * Both filters feed the same rounded centerline. Keep the classic
 * filter's settled points separate so rounding is applied only once.
 *
 * @group Whiteboard Editor
 */
export function createPenTool(
    context: ToolContext,
    smoothing: () => PenSmoothing | undefined
): ToolMachine<PenStates> {
    let mode: PenSmoothing | undefined;
    let stroke: PenShape | null = null;
    // The pointer samples, relative to the stroke's x, y
    let samples: PointPair[] = [];
    // The prefix of the stroke that later samples can no longer change.
    let settled: PointPair[] = [];

    return createToolMachine<PenStates>(
        context,
        {
            IDLE: {
                enter: ctx => ctx.setCursor('crosshair'),
                reactions: {
                    pointerDown: {
                        action: (ctx, p) => {
                            ctx.history.begin();
                            mode = smoothing();
                            const start: PointPair = [0, 0];
                            samples = [start];
                            settled = [start];
                            stroke = {
                                ...newShape(ctx, 'pen', p.world.x, p.world.y),
                                points: [start],
                            };
                            ctx.doc.put(stroke);
                        },
                        defaultTargetState: 'DRAWING',
                    },
                },
            },
            DRAWING: {
                reactions: {
                    pointerMove: {
                        action: (ctx, p) => {
                            if (!stroke) return;
                            const x = p.world.x - stroke.x;
                            const y = p.world.y - stroke.y;
                            const zoom = ctx.zoom();
                            const [lx, ly] = samples[samples.length - 1]!;
                            if (
                                Math.hypot(x - lx, y - ly) <
                                PEN_MIN_STEP_PX / zoom
                            ) {
                                return;
                            }
                            samples.push([x, y]);
                            const path =
                                mode === 'perfect-freehand'
                                    ? freehand(samples, zoom, false)
                                    : extendSmoothStroke(
                                          samples,
                                          settled,
                                          penSmoothOptions(zoom)
                                      );
                            stroke = {
                                ...stroke,
                                points: mode ? roundJoins(path, zoom) : path,
                            };
                            ctx.doc.put(stroke);
                        },
                    },
                    pointerUp: {
                        action: (ctx, p) => {
                            if (!stroke) return;
                            let points = stroke.points;
                            if (mode === 'perfect-freehand') {
                                const x = p.world.x - stroke.x;
                                const y = p.world.y - stroke.y;
                                const [lx, ly] = samples[samples.length - 1]!;
                                if (x !== lx || y !== ly) samples.push([x, y]);
                                points = roundJoins(
                                    freehand(samples, ctx.zoom(), true),
                                    ctx.zoom()
                                );
                            }
                            ctx.doc.put({
                                ...stroke,
                                points: roundPoints(
                                    simplifyPoints(
                                        points,
                                        (mode
                                            ? 0.08
                                            : PEN_SIMPLIFY_TOLERANCE_PX) /
                                            ctx.zoom()
                                    )
                                ),
                            });
                            ctx.history.end();
                            stroke = null;
                            samples = [];
                            settled = [];
                        },
                        defaultTargetState: 'IDLE',
                    },
                    cancel: {
                        action: ctx => {
                            stroke = null;
                            samples = [];
                            settled = [];
                            cancelGesture.action(ctx);
                        },
                        defaultTargetState: 'IDLE',
                    },
                },
            },
        },
        'IDLE'
    );
}
