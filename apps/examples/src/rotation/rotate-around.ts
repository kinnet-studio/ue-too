import { type Point, PointCal } from '@ue-too/math';

/** Input events the board's orchestrator applies in order. */
export type RotateAroundOutput =
    | { type: 'rotate'; deltaRotation: number }
    | { type: 'pan'; delta: Point };

/**
 * The events that turn the content by `contentAngle` radians (positive is
 * clockwise on screen) while the content under the pivot stays put.
 *
 * The camera rig rotates around the centre of the view, so a pan puts the
 * pivot back afterwards. The pivot is in viewport coordinates: CSS pixels
 * from the canvas centre, y down.
 */
export function rotateAround(
    contentAngle: number,
    pivotInViewPort: Point
): RotateAroundOutput[] {
    // Turning the camera one way turns the content the other way
    const deltaRotation = -contentAngle;
    return [
        { type: 'rotate', deltaRotation },
        {
            type: 'pan',
            delta: PointCal.subVector(
                PointCal.rotatePoint(pivotInViewPort, -deltaRotation),
                pivotInViewPort
            ),
        },
    ];
}
