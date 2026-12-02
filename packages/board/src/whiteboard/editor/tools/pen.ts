import type { PenShape } from '../../document/types';
import {
    type PointPair,
    roundPoints,
    simplifyPoints,
} from '../../geometry/simplify';
import {
    type SmoothOptions,
    isCorner,
    smoothSegment,
} from '../../geometry/smooth';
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

// Points closer than this on screen add nothing a hand can draw
const MIN_STEP_PX = 0.5;
// How far, in screen px, a point may stray from the finished stroke before
// simplification keeps it: under half a pixel, the stroke doesn't visibly
// change when the pen lifts
const SIMPLIFY_TOLERANCE_PX = 0.5;
// A sample where the stroke turns by at least this much stays a sharp corner
const CORNER_ANGLE = Math.PI / 3;
// Segments shorter than this on screen are already smooth: left straight
const SMOOTH_MIN_SEGMENT_PX = 4;
// How far, in screen px, the stored line may stray from the curve
const SMOOTH_TOLERANCE_PX = 0.25;

/**
 * The smoothed stroke after the newest of `samples` arrived (the same as
 * `smoothStroke(samples, options)`), settling one more segment into
 * `settled`, so each new sample smooths two segments however long the
 * stroke is.
 *
 * Sample `n` decides the last unknowns of segment `n − 2`: its far
 * neighbour, and whether sample `n − 1` is a corner. That segment and
 * sample `n − 1` join `settled`; segment `n − 1` is drawn one-sided, with
 * what is known so far.
 */
function addSample(
    samples: PointPair[],
    settled: PointPair[],
    options: SmoothOptions
): PointPair[] {
    const n = samples.length - 1;
    const newest = samples[n]!;
    const previous = samples[n - 1]!;
    if (n === 1) return [...settled, newest];
    const older = samples[n - 2]!;
    // Whether sample n − 1 is a corner, where the segments on both sides end
    const corner = isCorner(older, previous, newest, options.cornerAngle);
    // Whether segment n − 2 starts one-sided: at the stroke's start or a corner
    const startsOneSided =
        n === 2 ||
        isCorner(samples[n - 3]!, older, previous, options.cornerAngle);
    settled.push(
        ...smoothSegment(
            startsOneSided ? null : samples[n - 3]!,
            older,
            previous,
            corner ? null : newest,
            options
        ),
        previous
    );
    return [
        ...settled,
        ...smoothSegment(
            corner ? null : older,
            previous,
            newest,
            null,
            options
        ),
        newest,
    ];
}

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
                                MIN_STEP_PX / zoom
                            ) {
                                return;
                            }
                            samples.push([x, y]);
                            stroke = {
                                ...stroke,
                                points: addSample(samples, settled, {
                                    cornerAngle: CORNER_ANGLE,
                                    minSegment: SMOOTH_MIN_SEGMENT_PX / zoom,
                                    tolerance: SMOOTH_TOLERANCE_PX / zoom,
                                }),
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
                                        SIMPLIFY_TOLERANCE_PX / ctx.zoom()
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
