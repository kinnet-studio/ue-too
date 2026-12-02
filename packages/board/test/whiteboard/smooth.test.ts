import { describe, expect, it } from 'vitest';

import type { PointPair } from '../../src/whiteboard/geometry/simplify';
import {
    type SmoothOptions,
    isCorner,
    smoothSegment,
    smoothStroke,
} from '../../src/whiteboard/geometry/smooth';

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
        const smoothed = smoothStroke(circle, options);
        // From the second sample to the second-to-last every segment has
        // both neighbours. The first and last are one-sided: they leave the
        // stroke's end along the chord, so they round less (about 0.9)
        const inner = smoothed.slice(
            indexOfPoint(smoothed, circle[1]!),
            indexOfPoint(smoothed, circle[10]!) + 1
        );
        expect(inner.length).toBeGreaterThan(10);
        expect(roundness(inner, 50)).toBeLessThan(0.5);
        expect(roundness(smoothed, 50)).toBeLessThan(1);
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

    it('treats a missing neighbour as the reflection across its end', () => {
        const oneSided = smoothSegment(null, from, to, next, options);
        expect(oneSided.length).toBeGreaterThan(0);
        expect(oneSided).toEqual(
            smoothSegment(
                [2 * from[0] - to[0], 2 * from[1] - to[1]],
                from,
                to,
                next,
                options
            )
        );
        expect(smoothSegment(from, to, next, null, options)).toEqual(
            smoothSegment(
                from,
                to,
                next,
                [2 * next[0] - to[0], 2 * next[1] - to[1]],
                options
            )
        );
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
});
