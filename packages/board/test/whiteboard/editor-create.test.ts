import type { Board } from '@ue-too/board';
import { describe, expect, it } from 'vitest';

import type {
    ArrowShape,
    LineShape,
    PenShape,
} from '../../src/whiteboard/document/types';
import type { Editor } from '../../src/whiteboard/editor/editor';
import type { PointPair } from '../../src/whiteboard/geometry/simplify';
import {
    type SmoothOptions,
    isCorner,
    smoothStroke,
} from '../../src/whiteboard/geometry/smooth';
import { type PathOp, sketchShape } from '../../src/whiteboard/render/sketch';
import {
    click,
    drag,
    dragPath,
    makeEditor,
    mouse,
    only,
    touch,
    wait,
} from './helpers';

type Pt = { x: number; y: number };

// The rendered stroke as a polyline: lines as they are, curves finely cut
function flatten(ops: PathOp[]): Pt[] {
    const out: Pt[] = [];
    let at: Pt = { x: 0, y: 0 };
    for (const op of ops) {
        if (op[0] === 'M' || op[0] === 'L') {
            at = { x: op[1], y: op[2] };
            out.push(at);
        } else if (op[0] === 'C') {
            const [, x1, y1, x2, y2, x, y] = op;
            for (let i = 1; i <= 32; i++) {
                const t = i / 32;
                const u = 1 - t;
                out.push({
                    x:
                        u ** 3 * at.x +
                        3 * u * u * t * x1 +
                        3 * u * t * t * x2 +
                        t ** 3 * x,
                    y:
                        u ** 3 * at.y +
                        3 * u * u * t * y1 +
                        3 * u * t * t * y2 +
                        t ** 3 * y,
                });
            }
            at = { x, y };
        }
    }
    return out;
}

function distanceToPolyline(p: Pt, line: Pt[]): number {
    if (line.length === 1)
        return Math.hypot(p.x - line[0]!.x, p.y - line[0]!.y);
    let best = Infinity;
    for (let i = 0; i < line.length - 1; i++) {
        const a = line[i]!;
        const b = line[i + 1]!;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const lengthSq = dx * dx + dy * dy;
        const t =
            lengthSq === 0
                ? 0
                : Math.max(
                      0,
                      Math.min(
                          1,
                          ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq
                      )
                  );
        best = Math.min(
            best,
            Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
        );
    }
    return best;
}

// How far, in screen px, the finished stroke strays from where the pointer went
function strayFromDrawn(editor: Editor, board: Board, drawn: Pt[]): number {
    const rendered = flatten(sketchShape(only(editor))[0]!.ops);
    const zoom = board.camera.zoomLevel;
    return Math.max(
        ...drawn.map(
            client =>
                distanceToPolyline(editor.toWorld(client), rendered) * zoom
        )
    );
}

// A hand-drawn zigzag, then a small loop, sampled every screen px
function scribble(): Pt[] {
    const corners: Pt[] = [
        { x: 100, y: 100 },
        { x: 140, y: 160 },
        { x: 180, y: 100 },
        { x: 220, y: 160 },
    ];
    const points: Pt[] = [];
    for (let i = 0; i < corners.length - 1; i++) {
        const a = corners[i]!;
        const b = corners[i + 1]!;
        const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y));
        for (let k = 0; k < n; k++) {
            points.push({
                x: a.x + ((b.x - a.x) * k) / n,
                y: a.y + ((b.y - a.y) * k) / n,
            });
        }
    }
    for (let t = 0; t <= Math.PI * 2; t += 1 / 30) {
        points.push({ x: 220 + 30 * Math.sin(t), y: 130 + 30 * Math.cos(t) });
    }
    return points;
}

// A fast hand's circle: 12 samples, 30° apart, on a circle of radius 50
// around (200, 200), open at the end
function quickCircle(): Pt[] {
    return Array.from({ length: 12 }, (_, i) => ({
        x: 200 + 50 * Math.cos((i * Math.PI) / 6),
        y: 200 + 50 * Math.sin((i * Math.PI) / 6),
    }));
}

// A pen stroke's points in world space
function worldPoints(stroke: PenShape): Pt[] {
    return stroke.points.map(([x, y]) => ({
        x: stroke.x + x,
        y: stroke.y + y,
    }));
}

// How far each polyline's vertices stray from the other polyline, at worst
function apart(a: Pt[], b: Pt[]): number {
    return Math.max(
        ...a.map(p => distanceToPolyline(p, b)),
        ...b.map(p => distanceToPolyline(p, a))
    );
}

describe('creating shapes', () => {
    it('drags a rectangle corner to corner, either direction', () => {
        const { editor } = makeEditor();
        editor.setTool('rect');
        drag(editor, { x: 100, y: 80 }, { x: 20, y: 10 });
        expect(only(editor)).toMatchObject({
            type: 'rect',
            x: 20,
            y: 10,
            w: 80,
            h: 70,
        });
        expect(editor.tool).toBe('select');
        expect(editor.getState().selection).toEqual([only(editor).id]);
    });

    it('gives new shapes the current style, a seed and an index', () => {
        const { editor } = makeEditor();
        editor.setTool('ellipse');
        drag(editor, { x: 0, y: 0 }, { x: 50, y: 30 });
        const shape = only(editor);
        expect(shape.style).toEqual({ color: 'ink', size: 'm', fill: 'none' });
        expect(Number.isInteger(shape.seed)).toBe(true);
        expect(shape.index.length).toBeGreaterThan(0);
        expect(shape.id).toMatch(/^[0-9A-Za-z]{16}$/);
    });

    it('Shift makes a circle', () => {
        const { editor } = makeEditor();
        editor.setTool('ellipse');
        drag(editor, { x: 0, y: 0 }, { x: 100, y: 40 }, { shiftKey: true });
        expect(only(editor)).toMatchObject({ type: 'ellipse', w: 100, h: 100 });
    });

    it('Shift keeps the drag direction', () => {
        const { editor } = makeEditor();
        editor.setTool('rect');
        drag(editor, { x: 0, y: 0 }, { x: -100, y: 40 }, { shiftKey: true });
        expect(only(editor)).toMatchObject({ x: -100, y: 0, w: 100, h: 100 });
    });

    it('a click makes a default shape', () => {
        const { editor } = makeEditor();
        editor.setTool('rect');
        wait();
        click(editor, { x: 0, y: 0 });
        expect(only(editor)).toMatchObject({ x: -80, y: -50, w: 160, h: 100 });
    });

    it('drags an arrow from start to end', () => {
        const { editor } = makeEditor();
        editor.setTool('arrow');
        drag(editor, { x: 10, y: 10 }, { x: 110, y: 60 });
        const arrow = only(editor) as ArrowShape;
        expect(arrow).toMatchObject({ type: 'arrow', x: 10, y: 10 });
        expect(arrow.end).toEqual([100, 50]);
        expect(editor.tool).toBe('select');
    });

    it('Shift snaps arrows to 15 degrees', () => {
        const { editor } = makeEditor();
        editor.setTool('arrow');
        drag(editor, { x: 0, y: 0 }, { x: 100, y: 8 }, { shiftKey: true });
        const arrow = only(editor) as ArrowShape;
        expect(arrow.end[1]).toBeCloseTo(0);
        expect(arrow.end[0]).toBeCloseTo(Math.hypot(100, 8));
    });

    it('a click makes a default line', () => {
        const { editor } = makeEditor();
        editor.setTool('line');
        wait();
        click(editor, { x: 5, y: 5 });
        expect((only(editor) as LineShape).end).toEqual([160, 0]);
    });

    it('pen keeps drawing and thins points by screen distance', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        dragPath(
            editor,
            Array.from({ length: 50 }, (_, i) => ({ x: i * 0.2, y: 0 }))
        );
        expect(editor.tool).toBe('pen');
        expect((only(editor) as PenShape).points.length).toBeLessThan(25);
    });

    it('pen strokes are simplified and rounded when they end', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        dragPath(
            editor,
            Array.from({ length: 40 }, (_, i) => ({ x: i * 3.333, y: 7.777 }))
        );
        const stroke = only(editor) as PenShape;
        expect(stroke.points.length).toBe(2);
        for (const [x, y] of stroke.points) {
            expect(Math.round(x * 100) / 100).toBe(x);
            expect(Math.round(y * 100) / 100).toBe(y);
        }
    });

    it('a finished pen stroke stays where it was drawn', () => {
        const { board, editor } = makeEditor();
        editor.setTool('pen');
        const drawn = scribble();
        dragPath(editor, drawn);
        expect(strayFromDrawn(editor, board, drawn)).toBeLessThanOrEqual(0.55);
    });

    it('a stroke drawn zoomed in keeps its detail when it ends', () => {
        const { board, editor } = makeEditor();
        board.camera.setZoomLevel(4);
        editor.setTool('pen');
        const drawn = scribble();
        dragPath(editor, drawn);
        expect(strayFromDrawn(editor, board, drawn)).toBeLessThanOrEqual(0.55);
    });

    it('a quick curve is drawn round', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        dragPath(editor, quickCircle());
        const points = worldPoints(only(editor) as PenShape);
        const offCircle = (p: Pt) =>
            Math.abs(Math.hypot(p.x - 200, p.y - 200) - 50);
        let worst = 0;
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[i]!;
            const b = points[i + 1]!;
            worst = Math.max(
                worst,
                offCircle(a),
                offCircle(b),
                offCircle({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
            );
        }
        // Straight chords between the samples stray 1.70
        expect(worst).toBeLessThan(1.0);
    });

    it('a zigzag keeps its sharp corners', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        const zigzag: Pt[] = [
            { x: 0, y: 0 },
            { x: 40, y: 40 },
            { x: 80, y: 0 },
            { x: 120, y: 40 },
        ];
        dragPath(editor, zigzag);
        const points = worldPoints(only(editor) as PenShape);
        for (const vertex of zigzag) {
            const nearest = Math.min(
                ...points.map(p => Math.hypot(p.x - vertex.x, p.y - vertex.y))
            );
            expect(nearest).toBeLessThanOrEqual(0.5);
        }
        for (const p of points) {
            expect(distanceToPolyline(p, zigzag)).toBeLessThanOrEqual(0.5);
        }
    });

    it("the stroke doesn't change when the pen lifts", () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        const [first, ...rest] = quickCircle();
        editor.input.down(mouse(first!.x, first!.y));
        for (const p of rest) editor.input.move(mouse(p.x, p.y));
        const live = worldPoints(only(editor) as PenShape);
        const last = rest[rest.length - 1]!;
        editor.input.up(mouse(last.x, last.y));
        const finished = worldPoints(only(editor) as PenShape);
        expect(apart(live, finished)).toBeLessThanOrEqual(0.55);
    });

    it('the live stroke matches smoothStroke', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        const options: SmoothOptions = {
            cornerAngle: Math.PI / 3,
            minSegment: 4,
            tolerance: 0.25,
        };
        const [first, ...rest] = quickCircle();
        editor.input.down(mouse(first!.x, first!.y));
        const origin = editor.toWorld(first!);
        const samples: PointPair[] = [[0, 0]];
        for (const p of rest) {
            editor.input.move(mouse(p.x, p.y));
            const world = editor.toWorld(p);
            samples.push([world.x - origin.x, world.y - origin.y]);
            expect((only(editor) as PenShape).points).toEqual(
                smoothStroke(samples, options)
            );
        }
    });

    it('a curve, a sharp turn and a curve match smoothStroke at every move', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        const options: SmoothOptions = {
            cornerAngle: Math.PI / 3,
            minSegment: 4,
            tolerance: 0.25,
        };
        // Walk a heading: [turn in degrees, step length] per sample
        const steps: [number, number][] = [
            [0, 30],
            [25, 30],
            [25, 30],
            [25, 30],
            [25, 30],
            // The sharp turn, long segments on both sides
            [100, 30],
            [25, 30],
            // A segment under 4 px
            [25, 3],
            [25, 30],
            [25, 30],
            [25, 30],
        ];
        const path: Pt[] = [{ x: 150, y: 300 }];
        let heading = 0;
        for (const [turn, length] of steps) {
            heading += (turn * Math.PI) / 180;
            const last = path[path.length - 1]!;
            path.push({
                x: last.x + length * Math.cos(heading),
                y: last.y + length * Math.sin(heading),
            });
        }
        const cornerIndex = 5;
        const [first, ...rest] = path;
        editor.input.down(mouse(first!.x, first!.y));
        const origin = editor.toWorld(first!);
        const samples: PointPair[] = [[0, 0]];
        for (const p of rest) {
            editor.input.move(mouse(p.x, p.y));
            const world = editor.toWorld(p);
            samples.push([world.x - origin.x, world.y - origin.y]);
            expect((only(editor) as PenShape).points).toEqual(
                smoothStroke(samples, options)
            );
        }
        // The turn really is a corner, and the arcs on both sides aren't
        expect(
            isCorner(
                samples[cornerIndex - 1]!,
                samples[cornerIndex]!,
                samples[cornerIndex + 1]!,
                options.cornerAngle
            )
        ).toBe(true);
        const last = rest[rest.length - 1]!;
        editor.input.up(mouse(last.x, last.y));
        const points = worldPoints(only(editor) as PenShape);
        const corner = path[cornerIndex]!;
        const nearest = Math.min(
            ...points.map(p => Math.hypot(p.x - corner.x, p.y - corner.y))
        );
        expect(nearest).toBeLessThanOrEqual(0.01);
        // Both arcs gained curve points that aren't samples
        const split = points.findIndex(
            p => Math.hypot(p.x - corner.x, p.y - corner.y) <= 0.01
        );
        const extra = (part: Pt[]) =>
            part.filter(
                p => !path.some(v => Math.hypot(p.x - v.x, p.y - v.y) <= 0.01)
            ).length;
        expect(extra(points.slice(0, split))).toBeGreaterThan(0);
        expect(extra(points.slice(split + 1))).toBeGreaterThan(0);
    });

    it('the eraser cuts a smoothed stroke where it is drawn', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        dragPath(editor, quickCircle());
        const drawn = worldPoints(only(editor) as PenShape);
        editor.setTool('eraser');
        // Down through the top of the circle, at (200, 150)
        drag(editor, { x: 200, y: 120 }, { x: 200, y: 180 });
        const pieces = editor.document
            .all()
            .filter((shape): shape is PenShape => shape.type === 'pen');
        expect(pieces).toHaveLength(2);
        for (const piece of pieces) {
            for (const p of worldPoints(piece)) {
                expect(distanceToPolyline(p, drawn)).toBeLessThanOrEqual(0.01);
            }
        }
    });

    it('a pen tap leaves a dot', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        wait();
        click(editor, { x: 3, y: 4 });
        expect(only(editor)).toMatchObject({
            type: 'pen',
            x: 3,
            y: 4,
            points: [[0, 0]],
        });
    });

    it('one gesture is one undo step', () => {
        const { editor } = makeEditor();
        editor.setTool('rect');
        drag(editor, { x: 0, y: 0 }, { x: 80, y: 80 });
        editor.undo();
        expect(editor.document.size).toBe(0);
        editor.redo();
        expect(editor.document.size).toBe(1);
    });

    it('new shapes stack on top', () => {
        const { editor } = makeEditor();
        editor.setTool('rect');
        drag(editor, { x: 0, y: 0 }, { x: 80, y: 80 });
        editor.setTool('rect');
        drag(editor, { x: 10, y: 10 }, { x: 90, y: 90 });
        const [first, second] = editor.document.all();
        expect(second!.index > first!.index).toBe(true);
    });

    it('drawing tools ignore the background', () => {
        let activated = 0;
        const { editor } = makeEditor({
            background: { hitTest: () => true, activate: () => activated++ },
        });
        editor.setTool('rect');
        wait();
        click(editor, { x: 0, y: 0 });
        expect(activated).toBe(0);
        expect(editor.document.size).toBe(1);
    });

    it('undo mid-drag cancels the gesture', () => {
        const { editor } = makeEditor();
        editor.setTool('rect');
        editor.input.down(mouse(0, 0));
        editor.input.move(mouse(50, 50));
        editor.undo();
        expect(editor.document.size).toBe(0);
        expect(editor.history.canRedo).toBe(false);
        editor.input.up(mouse(50, 50));
        expect(editor.document.size).toBe(0);
        expect(editor.history.canUndo).toBe(false);
    });

    it('a second finger cancels a stroke', () => {
        const { editor } = makeEditor();
        editor.setTool('pen');
        editor.input.down(touch(1, 0, 0));
        editor.input.move(touch(1, 20, 0));
        editor.input.down(touch(2, 50, 50));
        expect(editor.document.size).toBe(0);
        expect(editor.history.canUndo).toBe(false);
        editor.input.up(touch(1, 20, 0));
        editor.input.up(touch(2, 50, 50));
        expect(editor.document.size).toBe(0);
        expect(editor.tool).toBe('pen');
    });
});
