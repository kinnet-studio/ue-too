import type { SmoothOptions } from './smooth';

/**
 * Points closer than this on screen add nothing a hand can draw (px).
 *
 * @group Whiteboard Geometry
 */
export const PEN_MIN_STEP_PX = 0.5;

/**
 * How far, in screen px, a point may stray from the finished stroke before
 * simplification keeps it: under half a pixel, the stroke doesn't visibly
 * change when the pen lifts.
 *
 * @group Whiteboard Geometry
 */
export const PEN_SIMPLIFY_TOLERANCE_PX = 0.5;

/**
 * A sample where the stroke turns by at least this much (radians) stays a
 * sharp corner.
 *
 * @group Whiteboard Geometry
 */
export const PEN_CORNER_ANGLE = Math.PI / 3;

/**
 * Segments shorter than this on screen (px) are already smooth: left
 * straight.
 *
 * @group Whiteboard Geometry
 */
export const PEN_SMOOTH_MIN_SEGMENT_PX = 4;

/**
 * How far, in screen px, the stored line may stray from the curve.
 *
 * @group Whiteboard Geometry
 */
export const PEN_SMOOTH_TOLERANCE_PX = 0.25;

/**
 * Pieces of an erased stroke shorter than this on screen (px) are dropped:
 * too small to see or grab.
 *
 * @group Whiteboard Geometry
 */
export const ERASER_MIN_PIECE_PX = 0.5;

/**
 * The smoothing options the pen uses at a zoom level, with the screen-pixel
 * tuning values converted to world units.
 *
 * @param zoom - The camera zoom (screen px per world unit)
 * @returns Options for `smoothStroke` and `extendSmoothStroke`
 *
 * @group Whiteboard Geometry
 */
export function penSmoothOptions(zoom: number): SmoothOptions {
    return {
        cornerAngle: PEN_CORNER_ANGLE,
        minSegment: PEN_SMOOTH_MIN_SEGMENT_PX / zoom,
        gaussianMaxStep: PEN_SMOOTH_MIN_SEGMENT_PX / zoom,
        tolerance: PEN_SMOOTH_TOLERANCE_PX / zoom,
    };
}
