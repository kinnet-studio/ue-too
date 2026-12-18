import { describe, expect, it } from 'vitest';

import type { PenShape } from '../../src/whiteboard/document/types';
import { click, dragPath, makeEditor, mouse } from './helpers';

const turn = [
    { x: 0, y: 0 },
    ...Array.from({ length: 20 }, (_, i) => ({ x: (i + 1) * 5, y: 0 })),
    ...Array.from({ length: 20 }, (_, i) => ({ x: 100, y: (i + 1) * 5 })),
];

describe('pen smoothing', () => {
    for (const mode of ['classic', 'perfect-freehand'] as const) {
        it(`${mode} rounds the turn, preserves endpoints and supports partial erasing`, () => {
            const { editor } = makeEditor({
                initialTool: 'pen',
                penSmoothing: mode,
                eraserWidth: 12,
            });
            dragPath(editor, turn);
            const stroke = editor.document.all()[0] as PenShape;
            expect(stroke.points[0]).toEqual([0, 0]);
            const [x, y] = stroke.points.at(-1)!;
            expect(x).toBe(100);
            expect(Math.abs(y)).toBe(100);
            expect(
                stroke.points.some(([x, y]) => x < 100 && Math.abs(y) > 0)
            ).toBe(true);
            editor.setTool('eraser');
            click(editor, { x: 50, y: 0 });
            expect(editor.document.size).toBe(2);
            editor.undo();
            expect(editor.document.all()).toEqual([stroke]);
            editor.redo();
            expect(editor.document.size).toBe(2);
        });
    }

    it('switches on the next pen down without rewriting earlier points', () => {
        const { editor } = makeEditor({
            initialTool: 'pen',
            penSmoothing: 'classic',
        });
        dragPath(editor, turn);
        const first = editor.document.all()[0] as PenShape;
        editor.input.down(mouse(0, 0));
        for (const p of turn.slice(1)) editor.input.move(mouse(p.x, p.y));
        const seen: (string | undefined)[] = [];
        const stop = editor.subscribe(state => seen.push(state.penSmoothing));
        editor.setPenSmoothing('perfect-freehand');
        stop();
        expect(seen).toEqual(['perfect-freehand']);
        editor.input.up(mouse(100, 100));
        dragPath(editor, turn);
        const strokes = editor.document.all() as readonly PenShape[];
        expect(strokes[0]).toEqual(first);
        expect(strokes[1]!.points).toEqual(first.points);
        expect(strokes[2]!.points).not.toEqual(first.points);
        editor.setPenSmoothing(undefined);
        expect(editor.getState().penSmoothing).toBeUndefined();
    });
});
