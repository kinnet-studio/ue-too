import { describe, expect, it } from 'vitest';

import {
    type Capsule,
    capsuleBox,
    cutPolyline,
    insideCapsule,
} from '../../src/whiteboard/geometry/erase';
import type { PointPair } from '../../src/whiteboard/geometry/simplify';

const C: Capsule = {
    from: { x: 100, y: 0 },
    to: { x: 100, y: 100 },
    radius: 8,
};

function cut(
    points: PointPair[],
    capsule: Capsule = C,
    minLength = 0.5
): PointPair[][] | null {
    return cutPolyline(points, capsule, minLength);
}

function expectRuns(
    actual: PointPair[][] | null,
    expected: PointPair[][]
): void {
    expect(actual).not.toBeNull();
    expect(actual!.length).toBe(expected.length);
    actual!.forEach((run, i) => {
        expect(run.length).toBe(expected[i]!.length);
        run.forEach((point, k) => {
            expect(point[0]).toBeCloseTo(expected[i]![k]![0], 6);
            expect(point[1]).toBeCloseTo(expected[i]![k]![1], 6);
        });
    });
}

describe('insideCapsule', () => {
    it('is strictly inside', () => {
        expect(insideCapsule({ x: 100, y: 50 }, C)).toBe(true);
        expect(insideCapsule({ x: 92, y: 50 }, C)).toBe(false);
    });
});

describe('capsuleBox', () => {
    it('is the eraser segment box grown by the radius', () => {
        expect(capsuleBox(C)).toEqual({ x: 92, y: -8, w: 16, h: 116 });
    });
});

describe('cutPolyline', () => {
    it('returns null when the stroke misses', () => {
        expect(
            cut([
                [0, 200],
                [200, 200],
            ])
        ).toBeNull();
    });

    it('cuts through the flat sides', () => {
        expectRuns(
            cut([
                [0, 50],
                [200, 50],
            ]),
            [
                [
                    [0, 50],
                    [92, 50],
                ],
                [
                    [108, 50],
                    [200, 50],
                ],
            ]
        );
    });

    it('cuts through a rounded end', () => {
        expectRuns(
            cut([
                [0, -4],
                [200, -4],
            ]),
            [
                [
                    [0, -4],
                    [100 - Math.sqrt(48), -4],
                ],
                [
                    [100 + Math.sqrt(48), -4],
                    [200, -4],
                ],
            ]
        );
    });

    it('keeps outside vertices and adds none', () => {
        const runs = cut([
            [0, 50],
            [50, 60],
            [100, 50],
            [150, 40],
            [200, 50],
        ]);
        expectRuns(runs, [
            [
                [0, 50],
                [50, 60],
                [92, 51.6],
            ],
            [
                [108, 48.4],
                [150, 40],
                [200, 50],
            ],
        ]);
        for (const run of runs!) {
            expect(run).not.toContainEqual([100, 50]);
        }
    });

    it('removes a stroke lying fully inside', () => {
        expect(
            cut([
                [98, 40],
                [102, 60],
            ])
        ).toEqual([]);
    });

    it('removes a dot inside, leaves a dot outside', () => {
        expect(cut([[100, 50]])).toEqual([]);
        expect(cut([[0, 0]])).toBeNull();
    });

    it('a zigzag crossing four times keeps four runs', () => {
        const runs = cut([
            [90, 0],
            [110, 20],
            [90, 40],
            [110, 60],
        ]);
        expect(runs).toHaveLength(4);
    });

    it('a tangent touch is no cut', () => {
        expect(
            cut([
                [0, -8],
                [200, -8],
            ])
        ).toBeNull();
    });

    it('a diagonal tangent touch of an end disk is no cut', () => {
        // Touches the r = 5 disk at (0, 0) only at (3, -4)
        const capsule: Capsule = {
            from: { x: 0, y: 0 },
            to: { x: 0, y: 100 },
            radius: 5,
        };
        expect(
            cut(
                [
                    [-5, -10],
                    [11, 2],
                ],
                capsule
            )
        ).toBeNull();
    });

    it('a near-tangent graze is no cut', () => {
        // Dips 1e-14 into the end disk: a sliver under 1e-6 long is no cut
        expect(
            cut([
                [99, -8 + 1e-14],
                [101, -8 + 1e-14],
            ])
        ).toBeNull();
    });

    it('an endpoint exactly on the edge is no cut', () => {
        expect(
            cut([
                [0, 50],
                [92, 50],
            ])
        ).toBeNull();
    });

    it('a diagonal endpoint exactly on the arc is no cut', () => {
        // 3^2 + 4^2 = 5^2: the stroke ends on the end disk's edge
        const capsule: Capsule = {
            from: { x: 0, y: 0 },
            to: { x: 0, y: 100 },
            radius: 5,
        };
        expect(
            cut(
                [
                    [10, -20],
                    [3, -4],
                ],
                capsule
            )
        ).toBeNull();
    });

    it('a zero-length capsule is a disk', () => {
        const disk: Capsule = {
            from: { x: 100, y: 50 },
            to: { x: 100, y: 50 },
            radius: 8,
        };
        expectRuns(
            cut(
                [
                    [0, 50],
                    [200, 50],
                ],
                disk
            ),
            [
                [
                    [0, 50],
                    [92, 50],
                ],
                [
                    [108, 50],
                    [200, 50],
                ],
            ]
        );
    });

    it('drops runs shorter than minLength', () => {
        expectRuns(
            cut([
                [91.8, 50],
                [200, 50],
            ]),
            [
                [
                    [108, 50],
                    [200, 50],
                ],
            ]
        );
    });

    it('a stroke along the eraser path loses exactly the covered part', () => {
        expectRuns(
            cut([
                [100, -50],
                [100, 150],
            ]),
            [
                [
                    [100, -50],
                    [100, -8],
                ],
                [
                    [100, 108],
                    [100, 150],
                ],
            ]
        );
    });

    it("repeated points don't produce NaN", () => {
        const runs = cut([
            [0, 50],
            [0, 50],
            [200, 50],
        ]);
        expect(runs).toHaveLength(2);
        for (const run of runs!) {
            for (const [x, y] of run) {
                expect(Number.isFinite(x)).toBe(true);
                expect(Number.isFinite(y)).toBe(true);
            }
        }
    });
});
