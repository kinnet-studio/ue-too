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
     * Filter non-corner samples when both steps fit this distance in
     * world units. Omit to keep every sample.
     */
    gaussianMaxStep?: number;
    /**
     * How far (world units) the line through the filled-in points may stray
     * from the curve. Must be positive.
     */
    tolerance: number;
}

// Knot gap used in place of a zero-length one, so repeated samples don't
// divide by zero
const MIN_KNOT_GAP = 1e-9;

// Most pieces one segment is cut into, so a huge bend has a bounded cost
const MAX_PIECES = 64;

// Centripetal knot gap between two control points: the square root of
// their distance
function knotGap(a: PointPair, b: PointPair): number {
    return Math.max(
        Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])),
        MIN_KNOT_GAP
    );
}

// The derivative at `b`, per unit of knot parameter, of the centripetal
// Catmull–Rom curve through a, b, c with knot gaps ab and bc
function tangentAt(
    a: PointPair,
    b: PointPair,
    c: PointPair,
    ab: number,
    bc: number
): PointPair {
    return [
        (b[0] - a[0]) / ab - (c[0] - a[0]) / (ab + bc) + (c[0] - b[0]) / bc,
        (b[1] - a[1]) / ab - (c[1] - a[1]) / (ab + bc) + (c[1] - b[1]) / bc,
    ];
}

function bezierPoint(
    b0: PointPair,
    b1: PointPair,
    b2: PointPair,
    b3: PointPair,
    u: number
): PointPair {
    const v = 1 - u;
    const w0 = v * v * v;
    const w1 = 3 * v * v * u;
    const w2 = 3 * v * u * u;
    const w3 = u * u * u;
    return [
        w0 * b0[0] + w1 * b1[0] + w2 * b2[0] + w3 * b3[0],
        w0 * b0[1] + w1 * b1[1] + w2 * b2[1] + w3 * b3[1],
    ];
}

// The size of `(1 − u)·d0 + u·d1` across the direction (dx, dy) of a chord
// `length` long; all of it when the chord has no length
function bendAcross(
    d0: PointPair,
    d1: PointPair,
    u: number,
    dx: number,
    dy: number,
    length: number
): number {
    const x = d0[0] + (d1[0] - d0[0]) * u;
    const y = d0[1] + (d1[1] - d0[1]) * u;
    return length > 0 ? Math.abs(x * dy - y * dx) / length : Math.hypot(x, y);
}

// The largest second difference across a piece's own chord, over the pieces
// from → inner → to (evenly spaced in u). The curve's second derivative is
// 6·((1 − u)·d0 + u·d1), linear in u, so on a piece it peaks at an end
function maxBend(
    from: PointPair,
    inner: PointPair[],
    to: PointPair,
    d0: PointPair,
    d1: PointPair
): number {
    const pieces = inner.length + 1;
    let bend = 0;
    let start = from;
    for (let i = 0; i < pieces; i++) {
        const end = i + 1 < pieces ? inner[i]! : to;
        const dx = end[0] - start[0];
        const dy = end[1] - start[1];
        const length = Math.hypot(dx, dy);
        bend = Math.max(
            bend,
            bendAcross(d0, d1, i / pieces, dx, dy, length),
            bendAcross(d0, d1, (i + 1) / pieces, dx, dy, length)
        );
        start = end;
    }
    return bend;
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
 * Catmull–Rom curve through `prev`, `from`, `to`, `next`: evenly spaced along
 * the curve's parameter, enough that the line through them stays within
 * `tolerance` of the curve. The count comes from a conservative bound, so it
 * may be a few more than strictly needed, and it is capped at 63 points: past
 * that the tolerance may not hold. `[]` when the segment is straight or
 * shorter than `minSegment`.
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
    // The segment as a cubic Bézier from `from` to `to`
    const gap = knotGap(from, to);
    const startTangent = tangentAt(p0, from, to, knotGap(p0, from), gap);
    const endTangent = tangentAt(from, to, p3, gap, knotGap(to, p3));
    const c1: PointPair = [
        from[0] + (startTangent[0] * gap) / 3,
        from[1] + (startTangent[1] * gap) / 3,
    ];
    const c2: PointPair = [
        to[0] - (endTangent[0] * gap) / 3,
        to[1] - (endTangent[1] * gap) / 3,
    ];
    const d0: PointPair = [
        from[0] - 2 * c1[0] + c2[0],
        from[1] - 2 * c1[1] + c2[1],
    ];
    const d1: PointPair = [
        c1[0] - 2 * c2[0] + to[0],
        c1[1] - 2 * c2[1] + to[1],
    ];
    // Over a piece 1/k long, the curve strays from the piece's chord by at
    // most (1/k)²/8 times its second derivative across that chord, which is
    // 3/4 · bend / k². Start with the segment's own chord and cut more pieces
    // until every piece meets `tolerance` against its own chord. Only bending
    // across a chord counts, so a straight segment stays whole however its
    // samples are spaced
    let pieces = 1;
    for (;;) {
        const points: PointPair[] = [];
        for (let i = 1; i < pieces; i++) {
            points.push(bezierPoint(from, c1, c2, to, i / pieces));
        }
        const bend = maxBend(from, points, to, d0, d1);
        const needed = Math.ceil(Math.sqrt((0.75 * bend) / options.tolerance));
        // Written so a NaN (from a non-positive tolerance) also stops here
        if (!(needed > pieces) || pieces === MAX_PIECES) return points;
        pieces = Math.min(MAX_PIECES, Math.max(pieces + 1, needed));
    }
}

// Normalized outer weight of a three-sample Gaussian with sigma = 1.
const SIDE_WEIGHT = 1 / (2 + Math.exp(0.5));

// Classify corners on the original samples, before their neighbours move.
function knot(samples: PointPair[], i: number, options: SmoothOptions) {
    const at = samples[i]!;
    const prev = samples[i - 1];
    const next = samples[i + 1];
    if (!prev || !next || isCorner(prev, at, next, options.cornerAngle)) {
        return { point: at, oneSided: true };
    }
    const maxStep = options.gaussianMaxStep;
    if (
        maxStep !== undefined &&
        Math.hypot(at[0] - prev[0], at[1] - prev[1]) <= maxStep &&
        Math.hypot(next[0] - at[0], next[1] - at[1]) <= maxStep
    ) {
        const point: PointPair = [
            at[0] + SIDE_WEIGHT * (prev[0] - 2 * at[0] + next[0]),
            at[1] + SIDE_WEIGHT * (prev[1] - 2 * at[1] + next[1]),
        ];
        return { point, oneSided: false };
    }
    return { point: at, oneSided: false };
}

// Append segments starting at index start. Only the first segment can
// become permanent on this move; the rest belong to the live preview.
function appendSegments(
    samples: PointPair[],
    options: SmoothOptions,
    start: number,
    points: PointPair[],
    settleFirst: boolean
): PointPair[] {
    const offset = Math.max(0, start - 1);
    const knots = [];
    for (let i = offset; i < samples.length; i++) {
        knots.push(knot(samples, i, options));
    }
    for (let i = start - offset; i + 1 < knots.length; i++) {
        const from = knots[i]!;
        const to = knots[i + 1]!;
        const prev = from.oneSided ? null : knots[i - 1]!.point;
        const next = to.oneSided ? null : knots[i + 2]!.point;
        points.push(
            ...smoothSegment(prev, from.point, to.point, next, options),
            to.point
        );
        if (settleFirst) {
            points = points.slice();
            settleFirst = false;
        }
    }
    return points;
}

/**
 * Interpolate the samples with {@link smoothSegment}, optionally applying
 * a three-point Gaussian to dense samples first. Endpoints and sharp turns
 * stay fixed and use one-sided tangents.
 *
 * @group Whiteboard Geometry
 */
export function smoothStroke(
    samples: PointPair[],
    options: SmoothOptions
): PointPair[] {
    return appendSegments(samples, options, 0, samples.slice(0, 1), false);
}

/**
 * Produce the same line as {@link smoothStroke} after one new sample.
 * Segment j needs knots through j + 2. With filtering, that last knot
 * needs sample j + 3, so the last two segments remain provisional.
 *
 * @param samples - The pointer samples so far, at least two
 * @param settled - Initialize with [samples[0]] and reuse for this stroke.
 * @param options - How to smooth
 * @group Whiteboard Geometry
 */
export function extendSmoothStroke(
    samples: PointPair[],
    settled: PointPair[],
    options: SmoothOptions
): PointPair[] {
    const lookahead = options.gaussianMaxStep === undefined ? 2 : 3;
    const start = samples.length - 1 - lookahead;
    return start < 0
        ? appendSegments(samples, options, 0, settled.slice(), false)
        : appendSegments(samples, options, start, settled, true);
}
