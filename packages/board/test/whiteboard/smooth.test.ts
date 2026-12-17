import { describe, expect, it } from 'vitest';

import type { PointPair } from '../../src/whiteboard/geometry/simplify';
import {
    type SmoothOptions,
    extendSmoothStroke,
    isCorner,
    smoothSegment,
    smoothStroke,
} from '../../src/whiteboard/geometry/smooth';
import { penSmoothOptions } from '../../src/whiteboard/geometry/stroke-defaults';

const options: SmoothOptions = {
    cornerAngle: Math.PI / 3,
    minSegment: 4,
    tolerance: 0.25,
};

// `count` samples on a circle around the origin, `step` radians apart
function arc(count: number, radius: number, step: number): PointPair[] {
    return Array.from({ length: count }, (_, i) => [
        radius * Math.cos(i * step),
        radius * Math.sin(i * step),
    ]);
}

// Three samples 30 apart: along the x axis, then turning by `degrees`
function turn(degrees: number): PointPair[] {
    const angle = (degrees * Math.PI) / 180;
    return [
        [0, 0],
        [30, 0],
        [30 + 30 * Math.cos(angle), 30 * Math.sin(angle)],
    ];
}

// The worst |distance to the origin − radius| over a polyline's vertices
// and segment midpoints
function roundness(points: PointPair[], radius: number): number {
    let worst = 0;
    for (let i = 0; i < points.length - 1; i++) {
        const [ax, ay] = points[i]!;
        const [bx, by] = points[i + 1]!;
        worst = Math.max(
            worst,
            Math.abs(Math.hypot(ax, ay) - radius),
            Math.abs(Math.hypot(bx, by) - radius),
            Math.abs(Math.hypot((ax + bx) / 2, (ay + by) / 2) - radius)
        );
    }
    return worst;
}

function indexOfPoint(
    points: PointPair[],
    [x, y]: PointPair,
    after = -1
): number {
    return points.findIndex((p, i) => i > after && p[0] === x && p[1] === y);
}

function allFinite(points: PointPair[]): boolean {
    return points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
}

// Samples from the origin, heading along the x axis: each step first turns
// by `degrees`, then goes `length`
function chain(steps: [length: number, degrees: number][]): PointPair[] {
    const samples: PointPair[] = [[0, 0]];
    let heading = 0;
    steps.forEach(([length, degrees]) => {
        heading += (degrees * Math.PI) / 180;
        const [x, y] = samples[samples.length - 1]!;
        samples.push([
            x + length * Math.cos(heading),
            y + length * Math.sin(heading),
        ]);
    });
    return samples;
}

// The centripetal Catmull–Rom curve between p1 and p2 at u in [0, 1],
// evaluated independently of the module (Barry–Goldman pyramid)
function catmullRom(
    p0: PointPair,
    p1: PointPair,
    p2: PointPair,
    p3: PointPair,
    u: number
): PointPair {
    const gap = (a: PointPair, b: PointPair) =>
        Math.max(Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])), 1e-9);
    const lerp = (a: PointPair, b: PointPair, s: number): PointPair => [
        a[0] + (b[0] - a[0]) * s,
        a[1] + (b[1] - a[1]) * s,
    ];
    const t1 = gap(p0, p1);
    const t2 = t1 + gap(p1, p2);
    const t3 = t2 + gap(p2, p3);
    const t = t1 + (t2 - t1) * u;
    const a1 = lerp(p0, p1, t / t1);
    const a2 = lerp(p1, p2, (t - t1) / (t2 - t1));
    const a3 = lerp(p2, p3, (t - t2) / (t3 - t2));
    return lerp(
        lerp(a1, a2, t / t2),
        lerp(a2, a3, (t - t1) / (t3 - t1)),
        (t - t1) / (t2 - t1)
    );
}

function distanceToPolyline(p: PointPair, polyline: PointPair[]): number {
    let nearest = Infinity;
    for (let i = 0; i < polyline.length - 1; i++) {
        const [ax, ay] = polyline[i]!;
        const [bx, by] = polyline[i + 1]!;
        const dx = bx - ax;
        const dy = by - ay;
        const lengthSq = dx * dx + dy * dy;
        const s =
            lengthSq === 0
                ? 0
                : Math.max(
                      0,
                      Math.min(
                          1,
                          ((p[0] - ax) * dx + (p[1] - ay) * dy) / lengthSq
                      )
                  );
        nearest = Math.min(
            nearest,
            Math.hypot(p[0] - ax - s * dx, p[1] - ay - s * dy)
        );
    }
    return nearest;
}

// How far the true curve of every segment strays from smoothStroke's
// polyline, sampling each segment densely. Neighbours follow smoothStroke's
// rule; a missing one is extended along the parabola, and a segment missing
// both (or shorter than minSegment) is its own chord
function worstDeviation(samples: PointPair[], opts: SmoothOptions): number {
    const polyline = smoothStroke(samples, opts);
    const last = samples.length - 1;
    const corner = (i: number) =>
        isCorner(
            samples[i - 1]!,
            samples[i]!,
            samples[i + 1]!,
            opts.cornerAngle
        );
    let worst = 0;
    for (let j = 0; j < last; j++) {
        const from = samples[j]!;
        const to = samples[j + 1]!;
        const prev = j === 0 || corner(j) ? null : samples[j - 1]!;
        const next = j + 1 === last || corner(j + 1) ? null : samples[j + 2]!;
        const short =
            Math.hypot(to[0] - from[0], to[1] - from[1]) < opts.minSegment;
        if ((prev === null && next === null) || short) continue;
        const p0: PointPair = prev ?? [
            3 * from[0] - 3 * to[0] + next![0],
            3 * from[1] - 3 * to[1] + next![1],
        ];
        const p3: PointPair = next ?? [
            3 * to[0] - 3 * from[0] + prev![0],
            3 * to[1] - 3 * from[1] + prev![1],
        ];
        for (let i = 0; i <= 400; i++) {
            const onCurve = catmullRom(p0, from, to, p3, i / 400);
            worst = Math.max(worst, distanceToPolyline(onCurve, polyline));
        }
    }
    return worst;
}

describe('pen sample filtering', () => {
    it.each([0.5, 1, 4])('damps screen-space jitter at zoom %s', zoom => {
        const samples: PointPair[] = [
            [0, 0],
            [2 / zoom, 1 / zoom],
            [4 / zoom, 0],
        ];
        const points = smoothStroke(samples, penSmoothOptions(zoom));
        expect(points[0]).toEqual(samples[0]);
        expect(points[1]![1] * zoom).toBeCloseTo(0.45186, 5);
        expect(points[points.length - 1]).toEqual(samples[2]);
        expect(samples[1]![1] * zoom).toBe(1);
    });

    it('keeps tight corners and sparse curves intact', () => {
        const samples: PointPair[] = [
            [0, 0],
            [2, 0],
            [2, 2],
            [20, 32],
            [50, 50],
        ];
        expect(smoothStroke(samples, penSmoothOptions(1))).toEqual(
            smoothStroke(samples, options)
        );
    });

    it('matches batch smoothing as dense and sparse samples alternate', () => {
        const path: PointPair[] = [
            [0, 0],
            [12, 0],
            [15, 1],
            [18, 1],
            [21, 2],
            [32, 6],
            [34, 6],
            [36, 7],
            [36, 10],
            [36, 10],
            [39, 11],
        ];
        const settled = [path[0]!];
        const opts = penSmoothOptions(1);
        for (let n = 2; n <= path.length; n++) {
            const samples = path.slice(0, n);
            const live = extendSmoothStroke(samples, settled, opts);
            expect(live).toEqual(smoothStroke(samples, opts));
            expect(live.slice(0, settled.length)).toEqual(settled);
        }
    });
});

describe('smoothStroke', () => {
    const circle = arc(12, 50, Math.PI / 6);

    it('a straight run gains no points', () => {
        const samples: PointPair[] = [
            [0, 0],
            [10, 0],
            [20, 0],
            [30, 0],
        ];
        expect(smoothStroke(samples, options)).toEqual(samples);
    });

    it('a straight stroke with uneven spacing gains no points', () => {
        const xs = [0, 1, 3, 7, 15, 31];
        const along = xs.map((x): PointPair => [x, 0]);
        const diagonal = xs.map(
            (x): PointPair => [10 + x * Math.cos(0.7), -5 + x * Math.sin(0.7)]
        );
        const dense = { ...options, minSegment: 0 };
        expect(smoothStroke(along, dense)).toEqual(along);
        expect(smoothStroke(diagonal, dense)).toEqual(diagonal);
    });

    it('an S-bend is flattened within tolerance', () => {
        // Turn one way then back by the same angle: the middle segment
        // bends both ways and crosses its chord at its midpoint
        for (const [degrees, length] of [
            [35, 20],
            [59, 40],
        ] as const) {
            const samples = chain([
                [length, 0],
                [length, degrees],
                [length, -degrees],
            ]);
            expect(worstDeviation(samples, options)).toBeLessThanOrEqual(
                0.25 + 1e-9
            );
        }
    });

    it('wavy strokes stay within tolerance', () => {
        const wave = Array.from(
            { length: 16 },
            (_, i): PointPair => [
                18 * i,
                30 * Math.sin((2 * Math.PI * 18 * i) / 160),
            ]
        );
        expect(worstDeviation(wave, options)).toBeLessThanOrEqual(0.25 + 1e-9);
    });

    it('a long segment between short ones stays within tolerance', () => {
        // Uneven spacing makes the curve speed up and slow down along the
        // long segment
        const samples = chain([
            [5, 0],
            [100, 50],
            [5, 50],
        ]);
        expect(worstDeviation(samples, options)).toBeLessThanOrEqual(
            0.25 + 1e-9
        );
    });

    it('passes through every sample, in order', () => {
        const smoothed = smoothStroke(circle, options);
        expect(smoothed.length).toBeGreaterThan(circle.length);
        let at = -1;
        for (const sample of circle) {
            const found = indexOfPoint(smoothed, sample, at);
            expect(found).toBeGreaterThan(at);
            at = found;
        }
    });

    it('a coarse circle becomes round', () => {
        expect(roundness(circle, 50)).toBeCloseTo(1.7, 2);
        expect(roundness(smoothStroke(circle, options), 50)).toBeLessThan(0.5);
    });

    it('a zigzag keeps its corners', () => {
        const samples: PointPair[] = [
            [0, 0],
            [20, 20],
            [40, 0],
            [60, 20],
            [80, 0],
        ];
        expect(smoothStroke(samples, options)).toEqual(samples);
    });

    it('a turn under the corner angle is rounded, at or over it stays sharp', () => {
        expect(smoothStroke(turn(55), options).length).toBeGreaterThan(3);
        expect(smoothStroke(turn(65), options)).toEqual(turn(65));
    });

    it('short segments are left alone', () => {
        // Samples 3 apart turning 50° each: bent enough that they would be
        // filled in if the segments were long enough
        const step = (50 * Math.PI) / 180;
        const samples = arc(8, 1.5 / Math.sin(step / 2), step);
        const [[ax, ay], [bx, by]] = samples as [PointPair, PointPair];
        expect(Math.hypot(bx - ax, by - ay)).toBeCloseTo(3, 9);
        expect(
            smoothStroke(samples, { ...options, minSegment: 0 }).length
        ).toBeGreaterThan(samples.length);
        expect(smoothStroke(samples, options)).toEqual(samples);
    });

    it('a hairpin turn stays a sharp point', () => {
        const samples: PointPair[] = [
            [0, 0],
            [30, 0],
            [0, 1],
        ];
        expect(smoothStroke(samples, options)).toEqual(samples);
    });

    it('repeated samples stay finite', () => {
        const samples: PointPair[] = [
            [0, 0],
            [0, 0],
            [30, 10],
            [60, 0],
        ];
        expect(allFinite(smoothStroke(samples, options))).toBe(true);
        expect(
            allFinite(smoothStroke(samples, { ...options, minSegment: 0 }))
        ).toBe(true);
        // Called directly, a repeated neighbour reaches the curve itself,
        // which still bends towards the other neighbour
        const repeatedPrev = smoothSegment(
            samples[0]!,
            samples[1]!,
            samples[2]!,
            samples[3]!,
            options
        );
        const repeatedNext = smoothSegment(
            [0, 0],
            [30, 10],
            [60, 0],
            [60, 0],
            options
        );
        expect(repeatedPrev.length).toBeGreaterThan(0);
        expect(allFinite(repeatedPrev)).toBe(true);
        expect(repeatedNext.length).toBeGreaterThan(0);
        expect(allFinite(repeatedNext)).toBe(true);
    });

    it('two samples are a straight segment', () => {
        const samples: PointPair[] = [
            [0, 0],
            [30, 10],
        ];
        expect(smoothStroke(samples, options)).toEqual(samples);
    });

    it('fewer than two samples come back as they are', () => {
        expect(smoothStroke([], options)).toEqual([]);
        expect(smoothStroke([[5, 5]], options)).toEqual([[5, 5]]);
    });
});

describe('smoothSegment', () => {
    const [from, to, next] = turn(40) as [PointPair, PointPair, PointPair];

    it('extends a missing neighbour along the parabola through the other three', () => {
        const missingPrev = smoothSegment(null, from, to, next, options);
        expect(missingPrev.length).toBeGreaterThan(0);
        expect(missingPrev).toEqual(
            smoothSegment(
                [
                    3 * from[0] - 3 * to[0] + next[0],
                    3 * from[1] - 3 * to[1] + next[1],
                ],
                from,
                to,
                next,
                options
            )
        );
        // Segment to → next with `from` before it and nothing after
        const missingNext = smoothSegment(from, to, next, null, options);
        expect(missingNext.length).toBeGreaterThan(0);
        expect(missingNext).toEqual(
            smoothSegment(
                from,
                to,
                next,
                [
                    3 * next[0] - 3 * to[0] + from[0],
                    3 * next[1] - 3 * to[1] + from[1],
                ],
                options
            )
        );
    });

    it('a segment with neither neighbour stays straight', () => {
        expect(smoothSegment(null, from, to, null, options)).toEqual([]);
    });

    it('cuts a segment into at most 64 pieces', () => {
        expect(
            smoothSegment(null, from, to, next, { ...options, tolerance: 1e-9 })
                .length
        ).toBe(63);
    });

    it('adds nothing to a segment shorter than minSegment', () => {
        expect(
            smoothSegment(null, from, to, next, { ...options, minSegment: 31 })
        ).toEqual([]);
    });
});

describe('isCorner', () => {
    it('isCorner', () => {
        const ninety = turn(90);
        const ten = turn(10);
        expect(isCorner(ninety[0]!, ninety[1]!, ninety[2]!, Math.PI / 3)).toBe(
            true
        );
        expect(isCorner(ten[0]!, ten[1]!, ten[2]!, Math.PI / 3)).toBe(false);
        expect(isCorner([0, 0], [0, 0], [30, 10], Math.PI / 3)).toBe(true);
        expect(isCorner([0, 0], [30, 10], [30, 10], Math.PI / 3)).toBe(true);
    });

    it('extendSmoothStroke gives smoothStroke after every sample, and settled only grows', () => {
        // a curve, a sharp turn, another curve
        const all: PointPair[] = [
            [0, 0],
            [10, 0],
            [20, 2],
            [30, 8],
            [30, 40],
            [31, 80],
            [60, 82],
            [90, 80],
        ];
        const strokeOptions = penSmoothOptions(1);
        const samples: PointPair[] = [all[0]!];
        const settled: PointPair[] = [all[0]!];
        for (const s of all.slice(1)) {
            const before = settled.map(p => [...p]);
            samples.push(s);
            const live = extendSmoothStroke(samples, settled, strokeOptions);
            expect(live).toEqual(smoothStroke(samples, strokeOptions));
            expect(settled.slice(0, before.length)).toEqual(before);
            expect(live.slice(0, settled.length)).toEqual(settled);
        }
    });
});
