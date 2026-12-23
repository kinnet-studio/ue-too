import { describe, expect, it } from 'vitest';

import Board from '../../src/boardify';
import {
    createKmtInputStateMachine,
    createRotatableKmtInputStateMachine,
} from '../../src/input-interpretation/input-state-machine';
import { VanillaKMTEventParser } from '../../src/input-interpretation/raw-input-parser';

// See set-touch-input-state-machine.test.ts for why no-op stubs suffice.
class NoopObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): unknown[] {
        return [];
    }
}
globalThis.ResizeObserver ??= NoopObserver as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver ??=
    NoopObserver as unknown as typeof IntersectionObserver;
globalThis.MutationObserver ??=
    NoopObserver as unknown as typeof MutationObserver;

function altScroll(board: Board): void {
    (board.kmtParser as VanillaKMTEventParser).scrollHandler({
        deltaX: 0,
        deltaY: 100,
        clientX: 0,
        clientY: 0,
        timeStamp: 0,
        altKey: true,
        ctrlKey: false,
        preventDefault: () => {},
    } as WheelEvent);
}

describe('Board.setKmtInputStateMachine', () => {
    it('installs and returns the machine the factory builds', () => {
        const board = new Board();
        const machine = board.setKmtInputStateMachine(
            createRotatableKmtInputStateMachine
        );
        expect(board.kmtParser.stateMachine).toBe(machine);
        expect(board.kmtInputStateMachine).toBe(machine);
        altScroll(board);
        expect(board.camera.rotation).not.toBe(0);
    });

    it("builds the machine on the board's own context", () => {
        const board = new Board();
        board.setInputMode('trackpad');
        const machine = board.setKmtInputStateMachine(
            createRotatableKmtInputStateMachine
        );
        expect(machine.context.mode).toBe('trackpad');
        board.setInputMode('kmt');
        board.alignCoordinateSystem = false;
        expect(machine.context.mode).toBe('kmt');
        expect(machine.context.alignCoordinateSystem).toBe(false);
    });

    it('keeps input disabled if it was disabled', () => {
        const board = new Board();
        board.kmtParser.disable();
        board.setKmtInputStateMachine(createRotatableKmtInputStateMachine);
        expect(board.kmtParser.disabled).toBe(true);
    });

    it('can switch back to the default machine', () => {
        const board = new Board();
        board.setKmtInputStateMachine(createRotatableKmtInputStateMachine);
        board.setKmtInputStateMachine(createKmtInputStateMachine);
        altScroll(board);
        expect(board.camera.rotation).toBe(0);
        expect(board.camera.zoomLevel).not.toBe(1);
    });
});
