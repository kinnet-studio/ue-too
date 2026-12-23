import { describe, expect, it } from 'vitest';

import {
    DefaultBoardCamera,
    createCameraMuxWithAnimationAndLock,
    createDefaultCameraMux,
    createDefaultCameraRig,
} from '../../src/camera';
import { InputOrchestrator } from '../../src/input-interpretation/input-orchestrator';
import {
    RawUserInputEvent,
    RawUserInputPublisher,
} from '../../src/input-interpretation/raw-input-publisher';

function setup() {
    const camera = new DefaultBoardCamera();
    const publisher = new RawUserInputPublisher();
    const published: RawUserInputEvent[] = [];
    publisher.on('all', event => published.push(event));
    const orchestrator = new InputOrchestrator(
        createDefaultCameraMux(),
        createDefaultCameraRig(camera),
        publisher
    );
    return { camera, orchestrator, published };
}

const settled = () => new Promise(resolve => setTimeout(resolve, 0));

describe('InputOrchestrator rotate output', () => {
    it('rotates around the anchor and publishes it', async () => {
        const { camera, orchestrator, published } = setup();
        const anchor = { x: 120, y: -80 };
        const before = camera.convertFromViewPort2WorldSpace(anchor);
        orchestrator.processInputEventOutput({
            type: 'rotate',
            deltaRotation: 0.4,
            anchorPointInViewPort: anchor,
        });
        const after = camera.convertFromViewPort2WorldSpace(anchor);
        expect(camera.rotation).toBeCloseTo(0.4, 6);
        expect(after.x).toBeCloseTo(before.x, 6);
        expect(after.y).toBeCloseTo(before.y, 6);
        await settled();
        expect(published).toEqual([
            { type: 'rotate', deltaRotation: 0.4, anchorPoint: anchor },
        ]);
    });

    it('does not move a camera that is locked on an object', () => {
        const camera = new DefaultBoardCamera();
        const mux = createCameraMuxWithAnimationAndLock();
        mux.panStateMachine.happens('lockedOnObjectPanToInput', {
            target: { x: 0, y: 0 },
        });
        expect(mux.panStateMachine.currentState).toBe('LOCKED_ON_OBJECT');
        new InputOrchestrator(
            mux,
            createDefaultCameraRig(camera)
        ).processInputEventOutput({
            type: 'rotate',
            deltaRotation: 0.4,
            anchorPointInViewPort: { x: 120, y: -80 },
        });
        expect(camera.rotation).toBeCloseTo(0.4, 6);
        expect(camera.position.x).toBeCloseTo(0, 6);
        expect(camera.position.y).toBeCloseTo(0, 6);
    });

    it('rotates around the view centre without an anchor', async () => {
        const { camera, orchestrator, published } = setup();
        camera.setPosition({ x: 30, y: -20 });
        orchestrator.processInputEventOutput({
            type: 'rotate',
            deltaRotation: 0.4,
        });
        expect(camera.rotation).toBeCloseTo(0.4, 6);
        expect(camera.position).toEqual({ x: 30, y: -20 });
        await settled();
        expect(published).toStrictEqual([
            { type: 'rotate', deltaRotation: 0.4 },
        ]);
    });
});
