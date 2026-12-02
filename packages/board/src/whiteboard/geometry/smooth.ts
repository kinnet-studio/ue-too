import type { PointPair } from './simplify';

/**
 * How {@link smoothStroke} rounds a stroke.
 *
 * @group Whiteboard Geometry
 */
export interface SmoothOptions {
    /** A sample turning by at least this much (radians) stays a sharp corner. */
    cornerAngle: number;
    /** Segments shorter than this (world units) are left straight. */
    minSegment: number;
    /**
     * How far (world units) the filled-in line may stray from the curve.
     * Must be positive.
     */
    tolerance: number;
}

// Knot gap used in place of a zero-length one, so repeated samples don't
// divide by zero
const MIN_KNOT_GAP = 1e-9;

function lerp(a: PointPair, b: PointPair, s: number): PointPair {
    return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
}

// Centripetal knot gap between two control points: the square root of
// their distance
function knotGap(a: PointPair, b: PointPair): number {
    return Math.max(
        Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])),
        MIN_KNOT_GAP
    );
}

/**
 * Whether the stroke turns by at least `cornerAngle` (radians) at `at`,
 * between `at − prev` and `next − at`. A zero-length side has no direction
 * and counts as a corner.
 *
 * @group Whiteboard Geometry
 */
export function isCorner(
    prev: PointPair,
    at: PointPair,
    next: PointPair,
    cornerAngle: number
): boolean {
    const ux = at[0] - prev[0];
    const uy = at[1] - prev[1];
    const vx = next[0] - at[0];
    const vy = next[1] - at[1];
    if ((ux === 0 && uy === 0) || (vx === 0 && vy === 0)) return true;
    const turn = Math.atan2(Math.abs(ux * vy - uy * vx), ux * vx + uy * vy);
    return turn >= cornerAngle;
}

/**
 * The points strictly between `from` and `to` on the centripetal
 * Catmull–Rom curve through `prev`, `from`, `to`, `next`, spaced so the line
 * through them stays within about `tolerance` of the curve; `[]` when the
 * segment is shorter than `minSegment`.
 *
 * @remarks
 * A `null` neighbour is a one-sided end (a stroke's end, or a corner): it is
 * extended along the parabola through the three known points
 * (`3·from − 3·to + next`, `3·to − 3·from + prev`), so the curve keeps
 * bending as the samples on its side do and ignores anything across the
 * end. With both neighbours `null` the segment stays straight and gains no
 * points.
 *
 * @group Whiteboard Geometry
 */
export function smoothSegment(
    prev: PointPair | null,
    from: PointPair,
    to: PointPair,
    next: PointPair | null,
    options: SmoothOptions
): PointPair[] {
    if (
        (prev === null && next === null) ||
        Math.hypot(to[0] - from[0], to[1] - from[1]) < options.minSegment
    ) {
        return [];
    }
    const p0: PointPair = prev ?? [
        3 * from[0] - 3 * to[0] + next![0],
        3 * from[1] - 3 * to[1] + next![1],
    ];
    const p3: PointPair = next ?? [
        3 * to[0] - 3 * from[0] + prev![0],
        3 * to[1] - 3 * from[1] + prev![1],
    ];
    const t1 = knotGap(p0, from);
    const t2 = t1 + knotGap(from, to);
    const t3 = t2 + knotGap(to, p3);
    // Barry–Goldman evaluation at parameter t in [t1, t2] (t0 = 0)
    const at = (t: number): PointPair => {
        const a1 = lerp(p0, from, t / t1);
        const a2 = lerp(from, to, (t - t1) / (t2 - t1));
        const a3 = lerp(to, p3, (t - t2) / (t3 - t2));
        const b1 = lerp(a1, a2, t / t2);
        const b2 = lerp(a2, a3, (t - t1) / (t3 - t1));
        return lerp(b1, b2, (t - t1) / (t2 - t1));
    };
    const middle = at((t1 + t2) / 2);
    const bulge = Math.hypot(
        middle[0] - (from[0] + to[0]) / 2,
        middle[1] - (from[1] + to[1]) / 2
    );
    const steps = Math.max(1, Math.ceil(Math.sqrt(bulge / options.tolerance)));
    const points: PointPair[] = [];
    for (let i = 1; i < steps; i++) {
        points.push(at(t1 + ((t2 - t1) * i) / steps));
    }
    return points;
}

/**
 * Every sample in order, with each segment's {@link smoothSegment} points
 * between, so the result passes through every sample.
 *
 * @remarks
 * Segment `j` (`samples[j]` to `samples[j + 1]`) uses `samples[j − 1]` and
 * `samples[j + 2]` as its neighbours, except at the stroke's ends and at
 * corners ({@link isCorner}), where that side is one-sided (`null`). A
 * corner therefore stays a sharp point, and each segment depends only on
 * the samples from `j − 1` to `j + 2`.
 *
 * @group Whiteboard Geometry
 */
export function smoothStroke(
    samples: PointPair[],
    options: SmoothOptions
): PointPair[] {
    const last = samples.length - 1;
    const corner = samples.map(
        (at, i) =>
            i > 0 &&
            i < last &&
            isCorner(samples[i - 1]!, at, samples[i + 1]!, options.cornerAngle)
    );
    const points: PointPair[] = samples.slice(0, 1);
    for (let j = 0; j < last; j++) {
        const prev = j === 0 || corner[j] ? null : samples[j - 1]!;
        const next = j + 1 === last || corner[j + 1] ? null : samples[j + 2]!;
        const from = samples[j]!;
        const to = samples[j + 1]!;
        points.push(...smoothSegment(prev, from, to, next, options), to);
    }
    return points;
}
