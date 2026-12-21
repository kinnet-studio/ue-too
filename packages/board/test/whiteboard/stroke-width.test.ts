import { describe, expect, it } from 'vitest';

import { WhiteboardDocument } from '../../src/whiteboard/document/document';
import { isShape } from '../../src/whiteboard/document/snapshot';
import {
    DEFAULT_STYLE,
    type PenShape,
    type Shape,
    strokeWidth,
} from '../../src/whiteboard/document/types';
import { shapeBounds } from '../../src/whiteboard/geometry/bounds';
import { hitShape } from '../../src/whiteboard/geometry/hit-test';
import { ShapePainter } from '../../src/whiteboard/render/painter';
import { DEFAULT_THEME } from '../../src/whiteboard/render/theme';
import { fakeContext, fakePath } from './fake-canvas';
import { drag, env, makeEditor, pen, rect } from './helpers';

const thick = (id: string, width: number, o: Partial<PenShape> = {}) =>
    pen(id, { style: { ...DEFAULT_STYLE, width }, ...o });

function withShapes(shapes: Shape[]) {
    return makeEditor({ document: new WhiteboardDocument(shapes) });
}

describe('stroke width', () => {
    it('comes from the size unless the style sets a width', () => {
        expect(strokeWidth({ ...DEFAULT_STYLE, size: 's' })).toBe(1.5);
        expect(strokeWidth({ ...DEFAULT_STYLE, size: 'l' })).toBe(4.5);
        expect(strokeWidth({ ...DEFAULT_STYLE, size: 's', width: 7 })).toBe(7);
    });

    it('is drawn, hit and bounded at the style width', () => {
        const p = thick('p', 10, {
            points: [
                [0, 0],
                [100, 0],
            ],
        });
        const ctx = fakeContext();
        new ShapePainter({ createPath: fakePath }).paint(
            ctx,
            p,
            DEFAULT_THEME,
            env
        );
        expect(ctx.sets('lineWidth')).toContain(10);
        // Half the width (5) plus the tolerance (1) reaches 6 from the line
        expect(hitShape(p, { x: 50, y: 5.5 }, 1, env)).toBe(true);
        expect(hitShape(p, { x: 50, y: 6.5 }, 1, env)).toBe(false);
        expect(shapeBounds(p, env)).toEqual({ x: -5, y: -5, w: 110, h: 10 });
    });

    it('is a valid record only as a positive, finite number', () => {
        expect(isShape(thick('a', 3))).toBe(true);
        expect(isShape(pen('b'))).toBe(true);
        for (const width of [0, -2, Number.NaN, Infinity, '3', null]) {
            const record = {
                ...pen('c'),
                style: { ...DEFAULT_STYLE, width },
            };
            expect(isShape(record)).toBe(false);
        }
    });

    it('survives a snapshot round trip', () => {
        const doc = new WhiteboardDocument([thick('a', 6.5)]);
        const copy = WhiteboardDocument.fromSnapshot(
            JSON.parse(JSON.stringify(doc.toSnapshot()))
        );
        expect(copy.get('a')!.style.width).toBe(6.5);
    });
});

describe('the editor and stroke width', () => {
    it('gives the width to new pen strokes but not to other shapes', () => {
        const { editor } = makeEditor({ initialTool: 'pen' });
        editor.setStyle({ width: 9 });
        expect(editor.getState().style.width).toBe(9);
        drag(editor, { x: 0, y: 0 }, { x: 80, y: 40 });
        expect(editor.document.all()[0]!.style.width).toBe(9);
        editor.setTool('rect');
        drag(editor, { x: 0, y: 200 }, { x: 80, y: 260 });
        const made = editor.document.all()[1]!;
        expect(made.type).toBe('rect');
        expect('width' in made.style).toBe(false);
    });

    it('restyles the selected strokes as one step', () => {
        const { editor } = withShapes([pen('a'), pen('b', { x: 300 })]);
        editor.selectAll();
        editor.setStyle({ width: 12 });
        expect(editor.document.all().map(s => s.style.width)).toEqual([12, 12]);
        editor.undo();
        expect(editor.document.all().map(s => s.style.width)).toEqual([
            undefined,
            undefined,
        ]);
    });

    it('picking a size drops a selected stroke’s own width, not the pen’s', () => {
        const { editor } = withShapes([thick('a', 12)]);
        editor.setStyle({ width: 8 });
        editor.selectAll();
        editor.setStyle({ size: 'l' });
        const restyled = editor.document.get('a')!;
        expect(restyled.style.size).toBe('l');
        expect('width' in restyled.style).toBe(false);
        expect(editor.getState().style.width).toBe(8);
    });

    it('a width of undefined goes back to the size', () => {
        const { editor } = withShapes([thick('a', 12)]);
        editor.setStyle({ width: 8 });
        editor.selectAll();
        editor.setStyle({ width: undefined });
        expect('width' in editor.document.get('a')!.style).toBe(false);
        expect('width' in editor.getState().style).toBe(false);
    });

    it('ignores widths that are not positive, finite numbers', () => {
        const { editor } = withShapes([thick('a', 12)]);
        editor.selectAll();
        for (const width of [0, -1, Number.NaN, Infinity]) {
            editor.setStyle({ width, color: 'red' });
        }
        expect(editor.document.get('a')!.style).toMatchObject({
            width: 12,
            color: 'red',
        });
        expect('width' in editor.getState().style).toBe(false);
    });

    it('selectionStyle reports the stroke width the selection shares', () => {
        const same = withShapes([thick('a', 2.5), pen('b', { x: 300 })]);
        same.editor.selectAll();
        // b sets no width: medium draws at 2.5, the same as a
        expect(same.editor.getState().selectionStyle!.width).toBe(2.5);
        const mixed = withShapes([thick('a', 2.5), thick('c', 6, { x: 300 })]);
        mixed.editor.selectAll();
        expect(mixed.editor.getState().selectionStyle).not.toHaveProperty(
            'width'
        );
    });

    it('the eraser cuts a stroke where it touches its ink', () => {
        const { editor } = withShapes([
            thick('p', 20, {
                y: 50,
                points: [
                    [0, 0],
                    [200, 0],
                ],
            }),
            rect('r', { x: 400 }),
        ]);
        editor.setEraserWidth(4);
        editor.setTool('eraser');
        // 8 from the centre line: outside a thin stroke, inside a 20-wide one
        drag(editor, { x: 100, y: 58 }, { x: 101, y: 58 });
        expect(
            editor.document.all().filter(shape => shape.type === 'pen')
        ).toHaveLength(2);
    });
});
