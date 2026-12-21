import { describe, expect, it } from 'vitest';

import { WhiteboardDocument } from '../../src/whiteboard/document/document';
import type { PenShape, Shape } from '../../src/whiteboard/document/types';
import type { Editor, EditorOptions } from '../../src/whiteboard/editor/editor';
import type { PointPair } from '../../src/whiteboard/geometry/simplify';
import { fakeContext } from './fake-canvas';
import {
    arrow,
    click,
    drag,
    dragPath,
    ellipse,
    line,
    makeEditor,
    mouse,
    note,
    pen,
    rect,
    text,
    touch,
    wait,
} from './helpers';

function eraserOn(shapes: Shape[], options: Partial<EditorOptions> = {}) {
    return makeEditor({
        initialTool: 'eraser',
        document: new WhiteboardDocument(shapes),
        ...options,
    });
}

// A medium stroke, 2.5 wide. The eraser cuts it where it touches ink: half
// that width past the eraser's edge, so 8 + 1.25 = 9.25 from the default
// eraser's centre.
const stroke = () =>
    pen('p', {
        x: 0,
        y: 50,
        points: [
            [0, 0],
            [200, 0],
        ],
        index: 'a1',
    });

/** The pen strokes, in stacking order */
function pens(editor: Editor): PenShape[] {
    return editor.document
        .all()
        .filter((shape): shape is PenShape => shape.type === 'pen');
}

function expectPoints(actual: PointPair[], expected: PointPair[]): void {
    expect(actual.length).toBe(expected.length);
    actual.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(expected[i]![0], 2);
        expect(y).toBeCloseTo(expected[i]![1], 2);
    });
}

describe('the eraser', () => {
    it('cuts a denoised stroke twice without reshaping the surviving points', () => {
        const { editor } = makeEditor({ initialTool: 'pen' });
        const path = Array.from({ length: 61 }, (_, i) => ({
            x: 20 + i * 2,
            y: 50 + 0.9 * (i % 2),
        }));
        dragPath(editor, path);
        const original = pens(editor);
        // The alternating 0.9 px jitter is now within simplification tolerance.
        expect(original[0]!.points).toHaveLength(2);
        editor.setTool('eraser');
        drag(editor, { x: 60, y: 20 }, { x: 60, y: 80 });
        const once = pens(editor);
        expect(once).toHaveLength(2);
        drag(editor, { x: 100, y: 20 }, { x: 100, y: 80 });
        const twice = pens(editor);
        expect(twice).toHaveLength(3);
        expect(twice[0]).toEqual(once[0]);
        expectPoints(twice[1]!.points, [
            [49.25, 0],
            [70.75, 0],
        ]);
        expectPoints(twice[2]!.points, [
            [89.25, 0],
            [120, 0],
        ]);
        editor.undo();
        expect(pens(editor)).toEqual(once);
        editor.undo();
        expect(pens(editor)).toEqual(original);
        editor.redo();
        editor.redo();
        expect(pens(editor)).toEqual(twice);
    });

    it('a drag across a stroke cuts it in two', () => {
        const { editor } = eraserOn([stroke()]);
        drag(editor, { x: 100, y: 0 }, { x: 100, y: 100 });
        const [first, second] = pens(editor);
        expect(pens(editor)).toHaveLength(2);
        expect(first!.id).toBe('p');
        expectPoints(first!.points, [
            [0, 0],
            [90.75, 0],
        ]);
        expectPoints(second!.points, [
            [109.25, 0],
            [200, 0],
        ]);
        expect(editor.tool).toBe('eraser');
    });

    it('cutting happens while dragging, before release', () => {
        const { editor } = eraserOn([stroke()]);
        editor.input.down(mouse(100, 0));
        editor.input.move(mouse(100, 60));
        expect(editor.document.size).toBe(2);
        editor.input.up(mouse(100, 60));
        expect(editor.document.size).toBe(2);
    });

    it('cutting through an end leaves one piece', () => {
        const { editor } = eraserOn([stroke()]);
        drag(editor, { x: 195, y: 0 }, { x: 195, y: 100 });
        const [only] = pens(editor);
        expect(pens(editor)).toHaveLength(1);
        expect(only!.id).toBe('p');
        expectPoints(only!.points, [
            [0, 0],
            [185.75, 0],
        ]);
    });

    it('one drag can cut a stroke many times, as one undo step', () => {
        const { editor } = eraserOn([stroke()]);
        dragPath(editor, [
            { x: 50, y: 0 },
            { x: 50, y: 100 },
            { x: 150, y: 100 },
            { x: 150, y: 0 },
        ]);
        const pieces = pens(editor);
        expect(pieces).toHaveLength(3);
        expectPoints(pieces[0]!.points, [
            [0, 0],
            [40.75, 0],
        ]);
        expectPoints(pieces[1]!.points, [
            [59.25, 0],
            [140.75, 0],
        ]);
        expectPoints(pieces[2]!.points, [
            [159.25, 0],
            [200, 0],
        ]);
        editor.undo();
        expect(editor.document.all()).toEqual([stroke()]);
        editor.redo();
        expect(pens(editor)).toHaveLength(3);
    });

    it('a tap erases a disk', () => {
        const { editor } = eraserOn([stroke()]);
        wait();
        click(editor, { x: 100, y: 50 });
        const [first, second] = pens(editor);
        expect(pens(editor)).toHaveLength(2);
        expectPoints(first!.points, [
            [0, 0],
            [90.75, 0],
        ]);
        expectPoints(second!.points, [
            [109.25, 0],
            [200, 0],
        ]);
    });

    it('a stroke or dot fully inside is removed', () => {
        const { editor } = eraserOn([
            pen('s', {
                x: 96,
                y: 50,
                points: [
                    [0, 0],
                    [8, 0],
                ],
            }),
            pen('d', { x: 100, y: 50, points: [[0, 0]] }),
        ]);
        wait();
        click(editor, { x: 100, y: 50 });
        expect(editor.document.size).toBe(0);
    });

    it('other shapes are never touched', () => {
        const others = [
            rect('r', { x: 50, y: 10, index: 'a0' }),
            ellipse('e', { x: 50, y: 20, index: 'a1' }),
            line('l', { x: 50, y: 40, end: [100, 0], index: 'a2' }),
            arrow('a', { x: 50, y: 60, end: [100, 0], index: 'a3' }),
            note('n', { x: 0, y: 0, index: 'a4' }),
            text('t', { x: 95, y: 45, index: 'a5' }),
        ];
        const { editor } = eraserOn(others);
        drag(editor, { x: 100, y: 0 }, { x: 100, y: 100 });
        expect(editor.document.all()).toEqual(others);
        expect(editor.history.canUndo).toBe(false);
    });

    it('ink under a note is still cut', () => {
        const above = note('n', { x: 50, y: 0, w: 100, h: 100, index: 'a2' });
        const { editor } = eraserOn([stroke(), above]);
        drag(editor, { x: 100, y: 0 }, { x: 100, y: 100 });
        expect(pens(editor)).toHaveLength(2);
        expect(pens(editor)[0]!.id).toBe('p');
        expect(editor.document.get('n')).toEqual(above);
    });

    it("pieces keep style, seed and position, and stay in the stroke's stacking slot", () => {
        const style = { color: 'red', size: 'l', fill: 'none' } as const;
        const { editor } = eraserOn([
            rect('below', { index: 'a0' }),
            { ...stroke(), style, seed: 7 },
            rect('above', { index: 'a2' }),
        ]);
        drag(editor, { x: 100, y: 0 }, { x: 100, y: 100 });
        const ids = editor.document.all().map(shape => shape.id);
        expect(ids).toHaveLength(4);
        expect(ids[0]).toBe('below');
        expect(ids[1]).toBe('p');
        expect(ids[3]).toBe('above');
        const piece = editor.document.get(ids[2]!);
        expect(piece).toMatchObject({
            type: 'pen',
            x: 0,
            y: 50,
            rotation: 0,
            seed: 7,
            style,
        });
        expect(piece!.id).not.toBe('p');
        expect(editor.document.get('p')).toMatchObject({
            x: 0,
            y: 50,
            seed: 7,
            style,
            index: 'a1',
        });
    });

    it('cancel reverts every cut', () => {
        const { editor } = eraserOn([stroke()]);
        editor.input.down(mouse(100, 0));
        editor.input.move(mouse(100, 100));
        expect(editor.document.size).toBe(2);
        editor.input.cancel();
        expect(editor.document.all()).toEqual([stroke()]);
        expect(editor.history.canUndo).toBe(false);
    });

    it('missing everything changes nothing', () => {
        const { editor } = eraserOn([stroke()]);
        drag(editor, { x: 0, y: 300 }, { x: 200, y: 300 });
        expect(editor.document.all()).toEqual([stroke()]);
        expect(editor.history.canUndo).toBe(false);
    });

    it('a wider eraser cuts more', () => {
        const { editor } = eraserOn([stroke()], { eraserWidth: 40 });
        drag(editor, { x: 100, y: 0 }, { x: 100, y: 100 });
        const [first, second] = pens(editor);
        expect(pens(editor)).toHaveLength(2);
        expectPoints(first!.points, [
            [0, 0],
            [78.75, 0],
        ]);
        expectPoints(second!.points, [
            [121.25, 0],
            [200, 0],
        ]);
    });

    it('the width is in screen pixels', () => {
        const { board, editor } = eraserOn([]);
        board.camera.setZoomLevel(2);
        const middle = editor.toWorld({ x: 100, y: 50 });
        editor.document.put(
            pen('p', {
                x: middle.x - 50,
                y: middle.y,
                points: [
                    [0, 0],
                    [100, 0],
                ],
            })
        );
        drag(editor, { x: 100, y: 0 }, { x: 100, y: 100 });
        const [first, second] = pens(editor);
        expect(pens(editor)).toHaveLength(2);
        // 16 screen px across at zoom 2 is 8 world units: 4 each side, and
        // the stroke's half width (1.25 world units) on top
        const gap = second!.points[0]![0] - first!.points[1]![0];
        expect(gap).toBeCloseTo(10.5, 2);
        expect(first!.points[1]![0]).toBeCloseTo(44.75, 2);
    });

    it('scrubbing over a cut adds no pieces or points', () => {
        const { editor } = eraserOn([stroke()]);
        // A slanted band: its edges cross the stroke off the 0.01 grid
        // (x 90.288 and 109.712), so the rounded cut ends (90.29, 109.71) sit
        // a hair inside it and every pass re-cuts them
        const top = { x: 84, y: 0 };
        const bottom = { x: 116, y: 100 };
        drag(editor, top, bottom);
        const afterFirst = pens(editor).map(shape => shape.points);
        expect(afterFirst).toHaveLength(2);
        let changes = 0;
        editor.document.subscribe(() => changes++);
        dragPath(
            editor,
            Array.from({ length: 21 }, (_, i) => (i % 2 ? bottom : top))
        );
        const after = pens(editor);
        expect(after).toHaveLength(2);
        expect(after.map(shape => shape.points.length)).toEqual(
            afterFirst.map(points => points.length)
        );
        expect(after.map(shape => shape.points)).toEqual(afterFirst);
        // A re-cut that rounds back to the same points is no edit
        expect(changes).toBe(0);
    });

    it('a stroke removed remotely mid-drag stays removed', () => {
        const { editor } = eraserOn([stroke()]);
        editor.input.down(mouse(100, 0));
        editor.input.move(mouse(100, 100));
        const cut = pens(editor);
        expect(cut).toHaveLength(2);
        editor.document.applyRemote({
            added: [],
            updated: [],
            removed: cut,
            source: 'remote',
        });
        expect(() => {
            editor.input.move(mouse(60, 50));
            editor.input.move(mouse(140, 50));
            editor.input.up(mouse(140, 50));
        }).not.toThrow();
        const ids = new Set(cut.map(shape => shape.id));
        expect(pens(editor).filter(shape => ids.has(shape.id))).toEqual([]);
    });

    it('undo mid-drag restores every stroke', () => {
        const { editor } = eraserOn([stroke()]);
        editor.input.down(mouse(100, 0));
        editor.input.move(mouse(100, 100));
        expect(editor.document.size).toBe(2);
        editor.undo();
        expect(editor.document.all()).toEqual([stroke()]);
    });

    it('undo mid-drag keeps the cuts of earlier drags', () => {
        const other = pen('q', {
            x: 0,
            y: 150,
            points: [
                [0, 0],
                [200, 0],
            ],
            index: 'a2',
        });
        const { editor } = eraserOn([stroke(), other]);
        drag(editor, { x: 100, y: 0 }, { x: 100, y: 100 });
        expect(editor.document.size).toBe(3);
        editor.input.down(mouse(100, 120));
        editor.input.move(mouse(100, 180));
        expect(editor.document.size).toBe(4);
        editor.undo();
        expect(editor.document.size).toBe(3);
        expect(editor.document.get('q')).toEqual(other);
        expect(pens(editor).filter(shape => shape.y === 50)).toHaveLength(2);
    });

    it('erasing is always empty (deprecated)', () => {
        const { editor } = eraserOn([stroke()]);
        editor.input.down(mouse(100, 0));
        editor.input.move(mouse(100, 100));
        expect(editor.document.size).toBe(2);
        expect(editor.erasing.size).toBe(0);
        editor.input.up(mouse(100, 100));
        expect(editor.erasing.size).toBe(0);
    });
});

describe('eraser width', () => {
    it('defaults to 16 screen pixels', () => {
        expect(makeEditor().editor.getState().eraserWidth).toBe(16);
    });
    it('takes a width from the options', () => {
        expect(
            makeEditor({ eraserWidth: 24 }).editor.getState().eraserWidth
        ).toBe(24);
    });
    it('setEraserWidth updates the state and tells listeners once', () => {
        const { editor } = makeEditor();
        const seen: number[] = [];
        editor.subscribe(s => seen.push(s.eraserWidth));
        editor.setEraserWidth(32);
        expect(seen).toEqual([32]);
    });
    it('clamps to at least 1 and ignores non-finite widths', () => {
        const { editor } = makeEditor();
        editor.setEraserWidth(0);
        expect(editor.getState().eraserWidth).toBe(1);
        editor.setEraserWidth(-5);
        expect(editor.getState().eraserWidth).toBe(1);
        editor.setEraserWidth(Number.NaN);
        expect(editor.getState().eraserWidth).toBe(1);
    });
});

describe('eraser cursor', () => {
    const arcs = (editor: Editor) => {
        const ctx = fakeContext();
        editor.draw(ctx);
        return ctx.called('arc');
    };

    it("hovering shows a circle of the eraser's width", () => {
        const { editor } = eraserOn([]);
        editor.input.move(mouse(100, 50));
        const calls = arcs(editor);
        expect(calls).toHaveLength(1);
        expect(calls[0]!.args).toEqual([100, 50, 8, 0, 2 * Math.PI]);
    });

    it('the circle keeps its size on screen when zoomed', () => {
        const { board, editor } = eraserOn([]);
        board.camera.setZoomLevel(2);
        editor.input.move(mouse(100, 50));
        const calls = arcs(editor);
        expect(calls).toHaveLength(1);
        expect(calls[0]!.args[2]).toBe(4);
    });

    it('leaving the canvas hides it', () => {
        const { editor } = eraserOn([]);
        editor.input.move(mouse(100, 50));
        editor.input.leave(mouse(100, 50));
        expect(arcs(editor)).toHaveLength(0);
    });

    it('a finger shows it only while pressed', () => {
        const { editor } = eraserOn([]);
        editor.input.down(touch(2, 100, 50));
        editor.input.move(touch(2, 110, 50));
        expect(arcs(editor)).toHaveLength(1);
        editor.input.up(touch(2, 110, 50));
        expect(arcs(editor)).toHaveLength(0);
    });

    it('cancel hides the circle', () => {
        const { editor } = eraserOn([]);
        editor.input.down(touch(2, 100, 50));
        editor.input.move(touch(2, 110, 50));
        expect(arcs(editor)).toHaveLength(1);
        editor.input.cancel();
        expect(arcs(editor)).toHaveLength(0);
    });

    it('other tools show no circle', () => {
        const { editor } = makeEditor({ initialTool: 'pen' });
        editor.input.move(mouse(100, 50));
        expect(arcs(editor)).toHaveLength(0);
    });

    it('a pen hover shows it', () => {
        const { editor } = eraserOn([]);
        editor.input.move(mouse(100, 50, { pointerType: 'pen' }));
        expect(arcs(editor)).toHaveLength(1);
    });

    it('stays under the pointer when the camera pans without a pointer move', () => {
        const { board, editor } = eraserOn([]);
        editor.input.move(mouse(100, 50));
        board.getCameraRig().panByViewPort({ x: 30, y: 0 });
        const calls = arcs(editor);
        expect(calls).toHaveLength(1);
        const world = editor.toWorld({ x: 100, y: 50 });
        expect(world.x).not.toBe(100);
        expect(calls[0]!.args[0]).toBeCloseTo(world.x);
        expect(calls[0]!.args[1]).toBeCloseTo(world.y);
    });

    it('hides over an app-owned control and returns outside it', () => {
        const { editor } = eraserOn([], {
            background: {
                hitTest: () => false,
                activate: () => {},
                ownsPointer: client => client.x > 150,
            },
        });
        editor.input.move(mouse(100, 50));
        expect(arcs(editor)).toHaveLength(1);
        editor.input.move(mouse(200, 50));
        expect(arcs(editor)).toHaveLength(0);
        editor.input.move(mouse(120, 50));
        expect(arcs(editor)).toHaveLength(1);
    });

    it('setEraserWidth resizes it', () => {
        const { editor } = eraserOn([]);
        editor.setEraserWidth(32);
        editor.input.move(mouse(100, 50));
        expect(arcs(editor)[0]!.args[2]).toBe(16);
    });
});
