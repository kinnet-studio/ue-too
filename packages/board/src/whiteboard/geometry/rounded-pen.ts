import { getStrokePoints } from 'perfect-freehand';

import type { PointPair } from './simplify';

/** Centerline filter applied before rounding the joins of a new pen stroke. */
export type PenSmoothing = 'classic' | 'perfect-freehand';

// Keep taps and short lines exact. Only store the centerline so cutting a
// stroke never re-runs the filter on either side of the cut.
export function freehand(
    samples: PointPair[],
    zoom: number,
    last: boolean
): PointPair[] {
    if (samples.length <= 2) return samples.slice();
    return getStrokePoints(samples, {
        size: 1 / zoom,
        streamline: 0.65,
        last,
    }).map(({ point }) => [point[0], point[1]]);
}

// Space the controls by distance so a slow turn gets the same rounding as
// a fast one. Keep the ends fixed and avoid adding detail to straight runs.
export function roundJoins(path: PointPair[], zoom: number): PointPair[] {
    if (path.length < 3) return path;
    const step = 9 / zoom;
    const controls = [path[0]!];
    let remaining = step;
    for (let i = 1; i < path.length; i++) {
        const [x, y] = path[i - 1]!;
        const dx = path[i]![0] - x;
        const dy = path[i]![1] - y;
        const length = Math.hypot(dx, dy);
        // Bound work for a jump in world coordinates during a zoom.
        if (length > step * 512) return path;
        while (remaining < length) {
            const t = remaining / length;
            controls.push([x + t * dx, y + t * dy]);
            remaining += step;
        }
        remaining -= length;
    }
    if (controls.length < 3) return quadraticJoins(path, zoom);
    controls.push(path[path.length - 1]!);
    return quadraticJoins(controls, zoom);
}

// Adjacent quadratics share their midpoint and tangent. Flatten them here
// so the renderer, eraser and hit tests all see the same centerline.
function quadraticJoins(points: PointPair[], zoom: number): PointPair[] {
    let start = points[0]!;
    const result = [start];
    for (let i = 1; i < points.length - 1; i++) {
        const [x, y] = points[i]!;
        const next = points[i + 1]!;
        const end: PointPair =
            i === points.length - 2
                ? next
                : [(x + next[0]) / 2, (y + next[1]) / 2];
        const bend = Math.hypot(
            start[0] - 2 * x + end[0],
            start[1] - 2 * y + end[1]
        );
        // The maximum chord error for n steps is bend / (4*n*n).
        const n = Math.min(64, Math.ceil(Math.sqrt((bend * zoom) / 0.24)));
        for (let j = 1; j < n; j++) {
            const t = j / n;
            const u = 1 - t;
            result.push([
                u * u * start[0] + 2 * u * t * x + t * t * end[0],
                u * u * start[1] + 2 * u * t * y + t * t * end[1],
            ]);
        }
        result.push(end);
        start = end;
    }
    return result;
}
