import { type Point, PointCal, segmentCircleIntersections } from '@ue-too/math';

import { type Box, normalizeBox } from './box';
import type { PointPair } from './simplify';

/**
 * The area one eraser move sweeps: the segment `from`–`to` thickened by
 * `radius`, a rectangle with a half-disk at each end. When `from` equals
 * `to` it is a disk.
 *
 * @group Whiteboard Geometry
 */
export interface Capsule {
    from: Point;
    to: Point;
    radius: number;
}

// An inside stretch of a stroke segment shorter than this (world units) is
// no cut, so a near-tangent graze can't split a stroke with an invisible gap
const MIN_INSIDE_LENGTH = 1e-6;

/**
 * Whether `p` is strictly inside the capsule: closer than `radius` to the
 * segment `from`–`to`. A point on the edge is outside.
 *
 * @group Whiteboard Geometry
 */
export function insideCapsule(p: Point, capsule: Capsule): boolean {
    const { from, to, radius } = capsule;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const lengthSq = dx * dx + dy * dy;
    const t =
        lengthSq === 0
            ? 0
            : Math.max(
                  0,
                  Math.min(
                      1,
                      ((p.x - from.x) * dx + (p.y - from.y) * dy) / lengthSq
                  )
              );
    const ex = p.x - (from.x + t * dx);
    const ey = p.y - (from.y + t * dy);
    return radius > 0 && ex * ex + ey * ey < radius * radius;
}

/**
 * The box around a capsule: its segment's box grown by `radius`.
 *
 * @group Whiteboard Geometry
 */
export function capsuleBox(capsule: Capsule): Box {
    const { from, to, radius } = capsule;
    const box = normalizeBox(from.x, from.y, to.x, to.y);
    return {
        x: box.x - radius,
        y: box.y - radius,
        w: box.w + radius * 2,
        h: box.h + radius * 2,
    };
}

// The walk along a polyline: the runs kept so far, the one being built (null
// while inside) and whether anything was inside at all
interface Walk {
    runs: PointPair[][];
    run: PointPair[] | null;
    touched: boolean;
}

// The point at `t` along a→b, with the ends exactly as given
function pointAt(a: Point, b: Point, t: number): PointPair {
    if (t === 0) return [a.x, a.y];
    if (t === 1) return [b.x, b.y];
    const p = PointCal.linearInterpolation(a, b, t);
    return [p.x, p.y];
}

// [t0, t1] of a→b is outside: open a run at t0 if none is open; the segment's
// end vertex is the only point added along the way
function walkOutside(
    walk: Walk,
    a: Point,
    b: Point,
    t0: number,
    t1: number
): void {
    if (walk.run === null) walk.run = [pointAt(a, b, t0)];
    if (t1 === 1) walk.run.push([b.x, b.y]);
}

// [t0, t1] of a→b is inside: the open run ends at t0 (already its last point
// when t0 is the segment's start). Too short a stretch counts as outside.
function walkInside(
    walk: Walk,
    a: Point,
    b: Point,
    t0: number,
    t1: number
): void {
    if ((t1 - t0) * Math.hypot(b.x - a.x, b.y - a.y) < MIN_INSIDE_LENGTH) {
        walkOutside(walk, a, b, t0, t1);
        return;
    }
    walk.touched = true;
    if (walk.run !== null) {
        if (t0 > 0) walk.run.push(pointAt(a, b, t0));
        walk.runs.push(walk.run);
        walk.run = null;
    }
}

function runLength(run: PointPair[]): number {
    let length = 0;
    for (let i = 1; i < run.length; i++) {
        length += Math.hypot(
            run[i]![0] - run[i - 1]![0],
            run[i]![1] - run[i - 1]![1]
        );
    }
    return length;
}

/**
 * Cuts a pen polyline where it crosses the capsule's edge and keeps the parts
 * outside.
 *
 * @remarks
 * Each kept run starts and ends at an exact cut point (or at the stroke's own
 * end) and keeps every original point in between, gaining no others. Runs
 * shorter than `minLength` are dropped. A one-point polyline (a dot) is removed
 * when its point is inside.
 *
 * @returns `null` when no part of the polyline is inside (it is untouched);
 * otherwise the outside runs, which is `[]` when all of it is inside
 *
 * @group Whiteboard Geometry
 */
export function cutPolyline(
    points: PointPair[],
    capsule: Capsule,
    minLength: number
): PointPair[][] | null {
    const { from, to, radius } = capsule;
    const box = capsuleBox(capsule);
    // The two long sides: the eraser segment shifted by ±radius along its
    // normal. A zero-length capsule is a disk and has none.
    const sides: [Point, Point][] = [];
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length > 0) {
        const nx = (-(to.y - from.y) / length) * radius;
        const ny = ((to.x - from.x) / length) * radius;
        sides.push(
            [
                { x: from.x + nx, y: from.y + ny },
                { x: to.x + nx, y: to.y + ny },
            ],
            [
                { x: from.x - nx, y: from.y - ny },
                { x: to.x - nx, y: to.y - ny },
            ]
        );
    }

    const walk: Walk = { runs: [], run: null, touched: false };
    let hasSegment = false;
    for (let i = 1; i < points.length; i++) {
        const a: Point = { x: points[i - 1]![0], y: points[i - 1]![1] };
        const b: Point = { x: points[i]![0], y: points[i]![1] };
        if (a.x === b.x && a.y === b.y) {
            // A repeated point shares the state of the one before it
            walk.run?.push([b.x, b.y]);
            continue;
        }
        hasSegment = true;

        // Broad phase: a segment clear of the capsule's box is all outside
        if (
            Math.max(a.x, b.x) <= box.x ||
            Math.min(a.x, b.x) >= box.x + box.w ||
            Math.max(a.y, b.y) <= box.y ||
            Math.min(a.y, b.y) >= box.y + box.h
        ) {
            walkOutside(walk, a, b, 0, 1);
            continue;
        }

        // Every crossing of the capsule's edge is a breakpoint. Extra ones
        // (crossings of the sides' full lines, or of arcs inside the
        // rectangle) only subdivide; the midpoint test decides each piece.
        const ts = [0, 1];
        for (const hit of segmentCircleIntersections(a, b, from, radius)) {
            ts.push(hit.offset);
        }
        for (const hit of segmentCircleIntersections(a, b, to, radius)) {
            ts.push(hit.offset);
        }
        for (const [s1, s2] of sides) {
            const hit = PointCal.getLineIntersection(a, b, s1, s2);
            if (hit.offset !== undefined) ts.push(hit.offset);
        }
        ts.sort((x, y) => x - y);

        // Neighbouring inside pieces merge, so the length check sees the
        // whole inside stretch
        let insideFrom = -1;
        for (let k = 1; k < ts.length; k++) {
            const t0 = ts[k - 1]!;
            const t1 = ts[k]!;
            if (t1 <= t0) continue;
            const mid = PointCal.linearInterpolation(a, b, (t0 + t1) / 2);
            if (insideCapsule(mid, capsule)) {
                if (insideFrom < 0) insideFrom = t0;
                continue;
            }
            if (insideFrom >= 0) {
                walkInside(walk, a, b, insideFrom, t0);
                insideFrom = -1;
            }
            walkOutside(walk, a, b, t0, t1);
        }
        if (insideFrom >= 0) walkInside(walk, a, b, insideFrom, 1);
    }
    if (walk.run !== null) walk.runs.push(walk.run);

    if (!hasSegment) {
        // No points, or a dot (possibly repeated): gone when it's inside
        const dot = points[0];
        return dot !== undefined &&
            insideCapsule({ x: dot[0], y: dot[1] }, capsule)
            ? []
            : null;
    }
    if (!walk.touched) return null;
    return walk.runs.filter(
        run => run.length >= 2 && runLength(run) >= minLength
    );
}
