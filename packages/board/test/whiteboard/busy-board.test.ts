import { describe, expect, it } from 'vitest';

import { WhiteboardDocument } from '../../src/whiteboard/document/document';
import type { PenShape, Shape } from '../../src/whiteboard/document/types';
import { busyBoard } from './busy-board';
import { makeEditor, mouse, wait } from './helpers';

// Per-event budgets on the busy board, generous enough for a slow CI machine
// (a 60 FPS frame has 16.7 ms for everything)
const ERASE_MOVE_BUDGET_MS = 6;
const HOVER_BUDGET_MS = 0.7;
const PEN_MOVE_BUDGET_MS = 1;

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)]!;
}

describe('a busy board stays responsive', () => {
    it('an eraser stroke moving 100 px per event fits the frame budget', () => {
        const { editor } = makeEditor({
            document: new WhiteboardDocument(busyBoard()),
            initialTool: 'eraser',
        });
        // Counts only the timed moves' edits, so the budget can't quietly go
        // back to timing a sweep that cuts nothing
        let timing = false;
        let cuts = 0;
        editor.document.subscribe(() => {
            if (timing) cuts++;
        });
        const times: number[] = [];
        for (let run = 0; run < 20; run++) {
            // Along the baseline of a pen row (rows 8 to 17)
            const y = 960 + (run % 10) * 120;
            editor.input.down(mouse(0, y));
            editor.input.move(mouse(10, y));
            timing = true;
            const started = performance.now();
            editor.input.move(mouse(110, y));
            times.push(performance.now() - started);
            timing = false;
            editor.input.cancel();
        }
        expect(cuts).toBeGreaterThan(0);
        expect(median(times)).toBeLessThan(ERASE_MOVE_BUDGET_MS);
    });

    it('hovering with the select tool fits the frame budget', () => {
        const { editor } = makeEditor({
            document: new WhiteboardDocument(busyBoard()),
            initialTool: 'select',
        });
        wait();
        const times: number[] = [];
        for (let i = 0; i < 60; i++) {
            const started = performance.now();
            editor.input.move(mouse(i * 37, (i * 53) % 1200));
            times.push(performance.now() - started);
        }
        expect(median(times)).toBeLessThan(HOVER_BUDGET_MS);
    });

    it('a long stroke stays cheap per move', () => {
        const { editor } = makeEditor({
            document: new WhiteboardDocument(busyBoard()),
            initialTool: 'pen',
        });
        // A wavy line of 2000 samples, 6 px apart across and up to ~19 px
        // apart along the line, bending enough that smoothing fills in
        // points between them
        const SAMPLES = 2000;
        const at = (i: number) => mouse(i * 6, 600 + 60 * Math.sin(i * 0.3));
        editor.input.down(at(0));
        const times: number[] = [];
        for (let i = 1; i < SAMPLES; i++) {
            const sample = at(i);
            const started = performance.now();
            editor.input.move(sample);
            if (i >= SAMPLES - 100) times.push(performance.now() - started);
        }
        // The timed moves smoothed: the stroke has points between samples
        const all = editor.document.all();
        const stroke = all[all.length - 1] as PenShape;
        expect(stroke.type).toBe('pen');
        expect(stroke.points.length).toBeGreaterThan(SAMPLES);
        expect(median(times)).toBeLessThan(PEN_MOVE_BUDGET_MS);
        editor.input.up(at(SAMPLES - 1));
    });

    it('the broad phase still finds what a stroke touches', () => {
        const shapes = busyBoard();
        const { editor } = makeEditor({
            document: new WhiteboardDocument(shapes),
            initialTool: 'eraser',
        });
        // Every piece keeps its stroke's position, which is unique on the grid
        const originalOf = (shape: Shape) =>
            shapes.find(s => s.x === shape.x && s.y === shape.y)!.id;
        const touched = new Set<string>();
        editor.document.subscribe(change => {
            for (const [before] of change.updated) {
                touched.add(originalOf(before));
            }
            for (const shape of [...change.removed, ...change.added]) {
                touched.add(originalOf(shape));
            }
        });
        // Along the middle of row 8, the first pen row (s200 to s224)
        editor.input.down(mouse(-5, 960));
        editor.input.move(mouse(10, 960));
        editor.input.move(mouse(250, 960));
        editor.input.up(mouse(250, 960));
        const row8 = new Set(
            Array.from({ length: 25 }, (_, i) => `s${200 + i}`)
        );
        expect(touched).toContain('s200');
        expect(touched).toContain('s201');
        for (const id of touched) {
            expect(row8.has(id)).toBe(true);
            expect(shapes.find(s => s.id === id)!.type).toBe('pen');
        }
    });
});
