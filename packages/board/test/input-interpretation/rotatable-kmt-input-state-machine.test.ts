import { describe, expect, it } from 'vitest';

import {
    DefaultBoardCamera,
    createDefaultCameraMux,
    createDefaultCameraRig,
} from '../../src/camera';
import { InputOrchestrator } from '../../src/input-interpretation/input-orchestrator';
import {
    KmtInputContext,
    KmtInputMode,
    KmtInputStateMachineWebWorkerProxy,
    ObservableInputTracker,
    createKmtInputStateMachine,
    createRotatableKmtInputStateMachine,
} from '../../src/input-interpretation/input-state-machine';
import { DummyCanvas } from '../../src/input-interpretation/input-state-machine/kmt-input-context';
import {
    StateMachine,
    VanillaKMTEventParser,
} from '../../src/input-interpretation/raw-input-parser';

const DEGREE = Math.PI / 180;

function setup({
    createMachine = createRotatableKmtInputStateMachine,
    align = true,
    mode = 'kmt',
}: {
    createMachine?: (context: KmtInputContext) => StateMachine;
    align?: boolean;
    mode?: KmtInputMode;
} = {}) {
    // Canvas at (50, 20), 600 × 500, so its center in the window is (350, 270)
    const canvas = new DummyCanvas();
    canvas.position = { x: 50, y: 20 };
    canvas.width = 600;
    canvas.height = 500;
    const tracker = new ObservableInputTracker(canvas);
    tracker.alignCoordinateSystem = align;
    tracker.setMode(mode);
    const camera = new DefaultBoardCamera({
        viewPortWidth: 600,
        viewPortHeight: 500,
    });
    const parser = new VanillaKMTEventParser(
        createMachine(tracker),
        new InputOrchestrator(
            createDefaultCameraMux(),
            createDefaultCameraRig(camera)
        )
    );
    let prevented = 0;
    /** Scrolls down 100 px, 120 px right of and 80 px above the center. */
    const scroll = (init: Partial<WheelEvent> = {}) =>
        parser.scrollHandler({
            deltaX: 0,
            deltaY: 100,
            clientX: 470,
            clientY: 190,
            timeStamp: 0,
            altKey: false,
            ctrlKey: false,
            preventDefault: () => prevented++,
            ...init,
        } as WheelEvent);
    /** How far the content turned on screen, clockwise, in degrees. */
    const turned = () => {
        const sign = align ? -1 : 1;
        const degrees = (sign * camera.rotation) / DEGREE;
        return (((degrees % 360) + 540) % 360) - 180;
    };
    const view = () => ({
        position: camera.position,
        zoom: camera.zoomLevel,
        rotation: camera.rotation,
    });
    return {
        camera,
        parser,
        scroll,
        turned,
        view,
        prevented: () => prevented,
    };
}

describe('createRotatableKmtInputStateMachine', () => {
    for (const align of [true, false]) {
        it(`turns the content clockwise around the pointer (y ${align ? 'down' : 'up'})`, () => {
            const { camera, scroll, turned, prevented } = setup({ align });
            const pointer = { x: 120, y: align ? -80 : 80 };
            const before = camera.convertFromViewPort2WorldSpace(pointer);
            scroll({ altKey: true });
            const after = camera.convertFromViewPort2WorldSpace(pointer);
            expect(turned()).toBeCloseTo(15, 6);
            expect(after.x).toBeCloseTo(before.x, 6);
            expect(after.y).toBeCloseTo(before.y, 6);
            expect(prevented()).toBe(1);
        });
    }

    it('turns 0.15 degrees per pixel, at most 15 per event', () => {
        for (const [deltaY, degrees] of [
            [10, 1.5],
            [-100, -15],
            [5000, 15],
        ]) {
            const { scroll, turned } = setup();
            scroll({ altKey: true, deltaY });
            expect(turned()).toBeCloseTo(degrees, 6);
        }
    });

    it('keeps rotating on momentum after Alt is released', () => {
        const { camera, scroll, turned } = setup({ mode: 'trackpad' });
        scroll({ altKey: true, deltaY: 10, timeStamp: 0 });
        scroll({ deltaY: 10, timeStamp: 100 });
        scroll({ deltaY: 10, timeStamp: 240 });
        expect(turned()).toBeCloseTo(4.5, 6);
        const { x, y } = camera.position;
        // A new scroll after a pause pans again
        scroll({ deltaY: 10, timeStamp: 400 });
        expect(turned()).toBeCloseTo(4.5, 6);
        expect(camera.position).not.toEqual({ x, y });
    });

    it('does not start rotating in the middle of a pan', () => {
        const { scroll, turned } = setup({ mode: 'trackpad' });
        scroll({ timeStamp: 0 });
        scroll({ altKey: true, timeStamp: 100 });
        expect(turned()).toBeCloseTo(0, 6);
        scroll({ altKey: true, timeStamp: 260 });
        expect(turned()).toBeCloseTo(15, 6);
    });

    it('zooms on Ctrl + Alt + scroll, then can rotate at once', () => {
        const { camera, scroll, turned } = setup();
        scroll({ altKey: true, ctrlKey: true, timeStamp: 0 });
        expect(turned()).toBeCloseTo(0, 6);
        expect(camera.zoomLevel).toBeLessThan(1);
        scroll({ altKey: true, timeStamp: 10 });
        expect(turned()).toBeCloseTo(15, 6);
    });

    it('does nothing during a Space + drag pan', () => {
        const { parser, scroll, view, prevented } = setup();
        const machine = parser.stateMachine;
        machine.happens('spacebarDown');
        machine.happens('leftPointerDown', { x: 300, y: 200 });
        machine.happens('leftPointerMove', { x: 310, y: 200 });
        const before = view();
        scroll({ altKey: true });
        expect(view()).toEqual(before);
        expect(prevented()).toBe(1);
    });

    it('does nothing while the parser is disabled', () => {
        const { parser, scroll, view } = setup();
        const before = view();
        parser.disable();
        scroll({ altKey: true });
        expect(view()).toEqual(before);
    });
});

describe('a parser that overrides processEvent', () => {
    it('sees Alt + scroll', () => {
        const seen: string[] = [];
        class LoggingParser extends VanillaKMTEventParser {
            protected processEvent(
                ...args: Parameters<VanillaKMTEventParser['processEvent']>
            ): void {
                seen.push(args[0]);
                super.processEvent(...args);
            }
        }
        const { parser } = setup();
        const logging = new LoggingParser(
            parser.stateMachine,
            parser['_orchestrator']
        );
        logging.scrollHandler({
            deltaX: 0,
            deltaY: 100,
            clientX: 0,
            clientY: 0,
            timeStamp: 0,
            altKey: true,
            ctrlKey: false,
            preventDefault: () => {},
        } as WheelEvent);
        expect(seen).toEqual(['scrollWithAlt']);
    });
});

describe('Alt + scroll on machines that do not rotate', () => {
    for (const mode of ['kmt', 'trackpad'] as const) {
        it(`does what a plain scroll does on the stock machine (${mode})`, () => {
            const createMachine = createKmtInputStateMachine;
            const plain = setup({ createMachine, mode });
            const alt = setup({ createMachine, mode });
            const untouched = plain.view();
            plain.scroll();
            alt.scroll({ altKey: true });
            expect(alt.view()).toEqual(plain.view());
            expect(alt.view()).not.toEqual(untouched);
        });
    }

    it('reaches a custom machine as one plain scroll', () => {
        const handled: string[] = [];
        const { scroll } = setup({
            createMachine: () => ({
                happens: (event: string) => {
                    if (event !== 'scroll') return { handled: false };
                    handled.push(event);
                    return { handled: true };
                },
            }),
        });
        scroll({ altKey: true });
        expect(handled).toEqual(['scroll']);
    });

    it('reaches a web worker as one plain scroll', () => {
        const posted: string[] = [];
        const { scroll } = setup({
            createMachine: () =>
                new KmtInputStateMachineWebWorkerProxy({
                    postMessage: ({ event }: { event: string }) =>
                        posted.push(event),
                } as unknown as Worker),
        });
        scroll({ altKey: true });
        expect(posted).toEqual(['scroll']);
    });
});
