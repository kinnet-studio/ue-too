import {
    DefaultBoardCamera,
    DefaultCameraRig,
    InputOrchestrator,
    createDefaultCameraMux,
} from '@ue-too/board';
import { describe, expect, it } from 'bun:test';

import { rotateAround } from '../src/rotation/rotate-around';
import {
    RotateWheelEventParser,
    WheelGestureLatch,
    wheelRotation,
} from '../src/rotation/rotate-wheel-parser';

describe('rotateAround', () => {
    it('keeps the pivot fixed', () => {
        const camera = new DefaultBoardCamera({
            viewPortWidth: 600,
            viewPortHeight: 500,
        });
        camera.setZoomLevel(2);
        camera.setRotation(0.7);
        camera.setPosition({ x: 30, y: -20 });
        const rig = new DefaultCameraRig({}, camera);
        const pivot = { x: 120, y: -80 };
        const before = camera.convertFromViewPort2WorldSpace(pivot);

        for (const output of rotateAround(0.4, pivot)) {
            if (output.type === 'rotate') rig.rotateBy(output.deltaRotation);
            else rig.panByViewPort(output.delta);
        }

        const after = camera.convertFromViewPort2WorldSpace(pivot);
        expect(camera.rotation).toBeCloseTo(0.3, 6);
        expect(after.x).toBeCloseTo(before.x, 6);
        expect(after.y).toBeCloseTo(before.y, 6);
    });
});

describe('wheelRotation', () => {
    it('one notch is 15 degrees, which is also the cap', () => {
        expect(wheelRotation(100)).toBeCloseTo(Math.PI / 12, 6);
        expect(wheelRotation(-100)).toBeCloseTo(-Math.PI / 12, 6);
        expect(wheelRotation(5000)).toBeCloseTo(Math.PI / 12, 6);
        expect(wheelRotation(10)).toBeCloseTo(Math.PI / 120, 6);
    });
});

describe('WheelGestureLatch', () => {
    const wheel = (timeStamp: number, altKey = false, ctrlKey = false) => ({
        timeStamp,
        altKey,
        ctrlKey,
    });

    it('momentum after Alt is released still rotates', () => {
        const latch = new WheelGestureLatch();
        expect(latch.rotates(wheel(0, true))).toBe(true);
        expect(latch.rotates(wheel(100))).toBe(true);
        expect(latch.rotates(wheel(240))).toBe(true);
        expect(latch.rotates(wheel(400))).toBe(false);
    });

    it('Alt during pan momentum does not rotate', () => {
        const latch = new WheelGestureLatch();
        expect(latch.rotates(wheel(0))).toBe(false);
        expect(latch.rotates(wheel(100, true))).toBe(false);
        expect(latch.rotates(wheel(260, true))).toBe(true);
    });

    it('Ctrl wins', () => {
        const latch = new WheelGestureLatch();
        expect(latch.rotates(wheel(0, true, true))).toBe(false);
        expect(latch.rotates(wheel(10, true))).toBe(true);
    });
});

describe('RotateWheelEventParser', () => {
    function setup() {
        const camera = new DefaultBoardCamera({
            viewPortWidth: 600,
            viewPortHeight: 500,
        });
        const machineEvents: string[] = [];
        const parser = new RotateWheelEventParser(
            {
                happens: (event: string) => {
                    machineEvents.push(event);
                    return { handled: false };
                },
            },
            new InputOrchestrator(
                createDefaultCameraMux(),
                new DefaultCameraRig({}, camera)
            ),
            {
                getBoundingClientRect: () => ({
                    left: 50,
                    top: 20,
                    width: 600,
                    height: 500,
                }),
            } as HTMLCanvasElement
        );
        let prevented = 0;
        const scroll = (init: Partial<WheelEvent>) =>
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
        return {
            camera,
            parser,
            machineEvents,
            scroll,
            prevented: () => prevented,
        };
    }

    it('Alt + scroll rotates around the pointer', () => {
        const { camera, machineEvents, scroll, prevented } = setup();
        // (470, 190) in the window is (120, -80) from the canvas centre
        const before = camera.convertFromViewPort2WorldSpace({
            x: 120,
            y: -80,
        });
        scroll({ altKey: true });
        const after = camera.convertFromViewPort2WorldSpace({ x: 120, y: -80 });
        expect(camera.rotation).toBeCloseTo((2 - 1 / 12) * Math.PI, 6);
        expect(after.x).toBeCloseTo(before.x, 6);
        expect(after.y).toBeCloseTo(before.y, 6);
        expect(prevented()).toBe(1);
        expect(machineEvents).toEqual([]);
    });

    it('leaves plain and Ctrl scrolls to the board', () => {
        const { camera, machineEvents, scroll } = setup();
        scroll({});
        scroll({ altKey: true, ctrlKey: true, timeStamp: 1000 });
        expect(camera.rotation).toBe(0);
        expect(machineEvents).toEqual(['scroll', 'scrollWithCtrl']);
    });

    it('does nothing while disabled', () => {
        const { camera, parser, machineEvents, scroll } = setup();
        parser.disable();
        scroll({ altKey: true });
        expect(camera.rotation).toBe(0);
        expect(machineEvents).toEqual([]);
    });
});
