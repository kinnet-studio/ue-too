import { describe, expect, it } from 'vitest';

import {
    ERASER_MIN_PIECE_PX,
    PEN_CORNER_ANGLE,
    PEN_MIN_STEP_PX,
    PEN_SIMPLIFY_TOLERANCE_PX,
    PEN_SMOOTH_MIN_SEGMENT_PX,
    PEN_SMOOTH_TOLERANCE_PX,
    penSmoothOptions,
} from '../../src/whiteboard/geometry/stroke-defaults';

describe('stroke defaults', () => {
    it('keeps the tuning values', () => {
        expect(PEN_MIN_STEP_PX).toBe(0.5);
        expect(PEN_SIMPLIFY_TOLERANCE_PX).toBe(0.5);
        expect(PEN_CORNER_ANGLE).toBe(Math.PI / 3);
        expect(PEN_SMOOTH_MIN_SEGMENT_PX).toBe(4);
        expect(PEN_SMOOTH_TOLERANCE_PX).toBe(0.25);
        expect(ERASER_MIN_PIECE_PX).toBe(0.5);
    });

    it('penSmoothOptions converts screen px to world units by zoom', () => {
        expect(penSmoothOptions(2)).toEqual({
            cornerAngle: Math.PI / 3,
            minSegment: 2,
            gaussianMaxStep: 2,
            tolerance: 0.125,
        });
    });
});
