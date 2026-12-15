import type { PenShape } from '../../document/types';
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
 * Strokes are smoothed as they are drawn: the stored points follow a curve
 * through the pointer samples, so a curve drawn quickly comes out round,
 * while a sample where the stroke turns sharply stays a sharp corner. The
 * newest segment bends with the samples so far and settles when the next
 * sample arrives; nothing is reshaped when the pen lifts, so the finished
 * stroke is the one on screen (only simplified, within half a screen pixel).
 *
 * @group Whiteboard Editor
 */
export function createPenTool(context: ToolContext): ToolMachine<PenStates> {
    let stroke: PenShape | null = null;
    // The pointer samples, relative to the stroke's x, y
    let samples: PointPair[] = [];
    // The smoothed stroke up to the second-to-last sample: segments that no
    // later sample can change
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
                            stroke = {
                                ...stroke,
                                points: extendSmoothStroke(
                                    samples,
                                    settled,
                                    penSmoothOptions(zoom)
                                ),
                            };
                            ctx.doc.put(stroke);
                        },
                    },
                    pointerUp: {
                        action: ctx => {
                            if (!stroke) return;
                            ctx.doc.put({
                                ...stroke,
                                points: roundPoints(
                                    simplifyPoints(
                                        stroke.points,
                                        PEN_SIMPLIFY_TOLERANCE_PX / ctx.zoom()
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
