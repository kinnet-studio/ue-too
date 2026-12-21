import type { Point } from '@ue-too/math';

import { indexBetween } from '../../document/fractional-index';
import { createId } from '../../document/ids';
import { type PenShape, type Shape, strokeWidth } from '../../document/types';
import { type Capsule, capsuleBox, cutPolyline } from '../../geometry/erase';
import { type PointPair, roundPoints } from '../../geometry/simplify';
import { ERASER_MIN_PIECE_PX } from '../../geometry/stroke-defaults';
import {
    type ToolContext,
    type ToolMachine,
    createToolMachine,
} from '../tool-context';
import { cancelGesture } from './shared';

/**
 * The eraser's states.
 *
 * @group Whiteboard Editor
 */
export type EraserStates = 'IDLE' | 'ERASING';

function samePoints(a: PointPair[], b: PointPair[]): boolean {
    return (
        a.length === b.length &&
        a.every(([x, y], i) => x === b[i]![0] && y === b[i]![1])
    );
}

// The stacking key of the first shape above `shape` (null when it is on top);
// a shape tied with it on index can't have anything slotted in between
function indexAbove(all: readonly Shape[], shape: Shape): string | null {
    for (let i = all.indexOf(shape) + 1; i < all.length; i++) {
        if (all[i]!.index > shape.index) return all[i]!.index;
    }
    return null;
}

/**
 * Cuts every pen stroke the band from `from` to `to` (world space) passes
 * over, as one document change. The first piece of a cut stroke keeps its id
 * and index; the others get new ids, stacked just above it and below the next
 * shape, so they sit where the stroke sat.
 */
function eraseAlong(context: ToolContext, from: Point, to: Point): void {
    const zoom = context.zoom();
    const radius = context.eraserWidth() / 2 / zoom;
    const minLength = ERASER_MIN_PIECE_PX / zoom;
    const strokes = context
        .shapesNear(capsuleBox({ from, to, radius }))
        .filter((shape): shape is PenShape => shape.type === 'pen');
    if (strokes.length === 0) return;
    // Stacking order before any cut: new pieces only ever land just above
    // their own stroke, so they never change another stroke's neighbour
    const all = context.doc.all();
    context.doc.transact(() => {
        for (const stroke of strokes) {
            // Points are relative to the stroke's x, y: cut in that frame. The
            // band reaches half the stroke's width further, so it cuts where
            // it touches ink and the round ends left behind stop at its edge.
            const capsule: Capsule = {
                from: { x: from.x - stroke.x, y: from.y - stroke.y },
                to: { x: to.x - stroke.x, y: to.y - stroke.y },
                radius: radius + strokeWidth(stroke.style) / 2,
            };
            const runs = cutPolyline(stroke.points, capsule, minLength);
            if (runs === null) continue;
            if (runs.length === 0) {
                context.doc.remove(stroke.id);
                continue;
            }
            const [first, ...rest] = runs.map(run => roundPoints(run));
            // Re-cutting a rounded end can give back the same points
            if (rest.length === 0 && samePoints(first!, stroke.points)) {
                continue;
            }
            context.doc.put({ ...stroke, points: first! });
            if (rest.length === 0) continue;
            const above = indexAbove(all, stroke);
            let below = stroke.index;
            for (const points of rest) {
                const index = indexBetween(below, above);
                context.doc.put({ ...stroke, id: createId(), index, points });
                below = index;
            }
        }
    });
}

/**
 * The eraser: it cuts pen strokes. Dragging sweeps a band as wide as the
 * eraser (`eraserWidth`, in screen pixels); every pen stroke it passes over is
 * cut where it crosses the band's edge, and the parts inside are gone. Cutting
 * happens live, on every move, and the whole drag is one undo step; a tap
 * erases a disk. Other shapes are never touched. It stays picked.
 *
 * @group Whiteboard Editor
 */
export function createEraserTool(
    context: ToolContext
): ToolMachine<EraserStates> {
    let last: Point = { x: 0, y: 0 };

    return createToolMachine<EraserStates>(
        context,
        {
            IDLE: {
                enter: ctx => ctx.setCursor('crosshair'),
                reactions: {
                    // Hovering (mouse or pen) shows the circle; a finger
                    // has no hover, so nothing arrives here for touch
                    pointerMove: {
                        action: (ctx, p) => {
                            ctx.overlay.eraser = p.client;
                        },
                    },
                    pointerLeave: {
                        action: ctx => {
                            ctx.overlay.eraser = null;
                        },
                    },
                    pointerDown: {
                        action: (ctx, p) => {
                            ctx.history.begin();
                            last = p.world;
                            ctx.overlay.eraser = p.client;
                            eraseAlong(ctx, p.world, p.world);
                        },
                        defaultTargetState: 'ERASING',
                    },
                },
            },
            ERASING: {
                reactions: {
                    pointerMove: {
                        // Every move cuts, drag or not: re-erasing a spot is
                        // harmless
                        action: (ctx, p) => {
                            ctx.overlay.eraser = p.client;
                            eraseAlong(ctx, last, p.world);
                            last = p.world;
                        },
                    },
                    pointerUp: {
                        action: (ctx, p) => {
                            ctx.history.end();
                            // A lifted finger leaves nothing to hover with
                            if (p.pointerType === 'touch') {
                                ctx.overlay.eraser = null;
                            }
                        },
                        defaultTargetState: 'IDLE',
                    },
                    cancel: {
                        action: ctx => {
                            cancelGesture.action(ctx);
                            ctx.overlay.eraser = null;
                        },
                        defaultTargetState: 'IDLE',
                    },
                },
            },
        },
        'IDLE'
    );
}
