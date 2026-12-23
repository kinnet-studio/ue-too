import {
    type Canvas,
    DefaultBoardCamera,
    DefaultCameraRig,
    InputOrchestrator,
    TouchInputTracker,
    type TouchPoints,
    createDefaultCameraMux,
} from '@ue-too/board';
import { describe, expect, it } from 'bun:test';

import { createTwistTouchInputStateMachine } from '../src/rotation/twist-touch-machine';

const DEGREE = Math.PI / 180;
const CENTRE = { x: 350, y: 220 };

/** Two fingers `spread` apart around `centre`, turned by `degrees`. */
function fingers(
    degrees: number,
    centre = CENTRE,
    spread = 200
): TouchPoints[] {
    const x = (Math.cos(degrees * DEGREE) * spread) / 2;
    const y = (Math.sin(degrees * DEGREE) * spread) / 2;
    return [
        { ident: 0, x: centre.x - x, y: centre.y - y },
        { ident: 1, x: centre.x + x, y: centre.y + y },
    ];
}

function setup(startDegrees = 0) {
    const canvas = {
        width: 600,
        height: 500,
        position: { x: 0, y: 0 },
    } as Canvas;
    const machine = createTwistTouchInputStateMachine(
        new TouchInputTracker(canvas)
    );
    const outputs = (points: TouchPoints[]) => {
        const result = machine.happens('touchmove', { points });
        const output =
            result.handled && 'output' in result ? result.output : undefined;
        return output === undefined ? [] : [output].flat();
    };
    /** The camera rotation a move asks for, in degrees; undefined if none. */
    const rotation = (points: TouchPoints[]) => {
        const rotate = outputs(points).find(o => o.type === 'rotate');
        return rotate && 'deltaRotation' in rotate
            ? rotate.deltaRotation / DEGREE
            : undefined;
    };
    machine.happens('touchstart', { points: fingers(startDegrees) });
    return { machine, outputs, rotation };
}

describe('two-finger twist', () => {
    it('a 9 degree twist does not rotate', () => {
        const { machine, rotation } = setup();
        for (const degrees of [3, 6, 9]) {
            expect(rotation(fingers(degrees))).toBeUndefined();
        }
        expect(machine.currentState).toBe('IN_PROGRESS');
    });

    it('wobbling back and forth does not add up', () => {
        const { rotation } = setup();
        for (const degrees of [6, 0, 6, 0, -6, 0]) {
            expect(rotation(fingers(degrees))).toBeUndefined();
        }
    });

    it('rotation starts past 10 degrees without a jump', () => {
        for (const sign of [1, -1]) {
            const { machine, rotation } = setup();
            rotation(fingers(5 * sign));
            expect(rotation(fingers(10.5 * sign))).toBeUndefined();
            expect(machine.currentState).toBe('TWISTING');
            expect(rotation(fingers(13.5 * sign))).toBeCloseTo(-3 * sign, 6);
        }
    });

    it('content stays under both fingers', () => {
        const { outputs } = setup();
        outputs(fingers(11));
        const camera = new DefaultBoardCamera({
            viewPortWidth: 600,
            viewPortHeight: 500,
        });
        const orchestrator = new InputOrchestrator(
            createDefaultCameraMux(),
            new DefaultCameraRig({}, camera)
        );
        const worldUnder = (points: TouchPoints[]) =>
            points.map(p =>
                camera.convertFromViewPort2WorldSpace({
                    x: p.x - 300,
                    y: p.y - 250,
                })
            );
        const before = worldUnder(fingers(11));

        const moved = fingers(20, { x: 380, y: 200 }, 260);
        orchestrator.processInputEventOutput(outputs(moved));

        worldUnder(moved).forEach((point, i) => {
            expect(point.x).toBeCloseTo(before[i].x, 6);
            expect(point.y).toBeCloseTo(before[i].y, 6);
        });
        expect(camera.zoomLevel).toBeCloseTo(1.3, 6);
        expect(camera.rotation / DEGREE).toBeCloseTo(351, 6);
    });

    it('crossing 180 degrees stays small', () => {
        const { rotation } = setup(165);
        rotation(fingers(179));
        expect(rotation(fingers(181))).toBeCloseTo(-2, 6);
    });

    it('a third finger ends the twist', () => {
        const { machine, rotation } = setup();
        rotation(fingers(11));
        const third = [{ ident: 2, x: 10, y: 10 }];
        machine.happens('touchstart', { points: third });
        expect(machine.currentState).not.toBe('TWISTING');
        machine.happens('touchend', { points: third });
        expect(rotation(fingers(16))).toBeUndefined();
    });

    it('lifting and re-placing a finger resets the dead zone', () => {
        const { machine, rotation } = setup();
        rotation(fingers(11));
        const [, second] = fingers(11);
        machine.happens('touchend', { points: [second] });
        machine.happens('touchstart', { points: [second] });
        expect(rotation(fingers(16))).toBeUndefined();
    });

    describe('when fingers move between touches', () => {
        const away = { x: 250, y: 320 };

        it('a finger that slid alone does not jump or turn the content', () => {
            const { machine, outputs, rotation } = setup();
            rotation(fingers(11));
            machine.happens('touchend', { points: [fingers(11)[1]] });
            const [first, second] = fingers(60, away);
            machine.happens('touchmove', { points: [first] });
            machine.happens('touchstart', { points: [second] });

            expect(outputs(fingers(60, away))).toEqual([
                { type: 'pan', delta: { x: 0, y: 0 } },
            ]);
            expect(rotation(fingers(65, away))).toBeUndefined();
            expect(machine.currentState).toBe('IN_PROGRESS');
        });

        it('turning with three fingers down does not use up the dead zone', () => {
            const { machine, rotation } = setup();
            const third = { ident: 2, x: 10, y: 10 };
            machine.happens('touchstart', { points: [third] });
            machine.happens('touchmove', { points: [...fingers(40), third] });
            machine.happens('touchend', { points: [third] });
            expect(rotation(fingers(43))).toBeUndefined();
            expect(rotation(fingers(46))).toBeUndefined();
        });

        it('swapping a finger mid-twist hands over to the new pair', () => {
            const { machine, outputs, rotation } = setup();
            rotation(fingers(11));
            // The third finger lands where the first one is, then takes over
            const swapped = (degrees: number) => {
                const [first, second] = fingers(degrees);
                return [second, { ...first, ident: 2 }];
            };
            machine.happens('touchstart', { points: [swapped(11)[1]] });
            machine.happens('touchend', { points: [fingers(11)[0]] });

            expect(outputs(swapped(11))).toEqual([
                { type: 'pan', delta: { x: 0, y: 0 } },
            ]);
            expect(rotation(swapped(22))).toBeUndefined();
            expect(rotation(swapped(25))).toBeCloseTo(-3, 6);
        });
    });
});
