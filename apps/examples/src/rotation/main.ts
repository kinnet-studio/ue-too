import { Animation, NumberAnimationHelper } from '@ue-too/animate';
import { Board, CameraMuxWithAnimationAndLock } from '@ue-too/board';

import { fitToPage } from '../fit-to-page';
import { followInputMode } from '../input-mode';
import { contentDegrees, resetTarget } from './compass';
import { createRotateKmtInputStateMachine } from './rotate-kmt-machine';
import { RotateWheelEventParser } from './rotate-wheel-parser';
import { createTwistTouchInputStateMachine } from './twist-touch-machine';

const canvas = document.getElementById('graph') as HTMLCanvasElement;
// 600 × 500, or smaller to fit a phone or a short window; the board
// follows the canvas's CSS size
fitToPage(canvas, 600, 500, ({ width, height }) => {
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
});
const board = new Board(canvas);
followInputMode(mode => board.setInputMode(mode));
const cameraMux = board.cameraMux as CameraMuxWithAnimationAndLock;
const cameraRig = board.getCameraRig();

// Alt/Option + scroll rotates; every other mouse, trackpad and keyboard
// gesture is still handled by the board's own states
board.kmtParser = new RotateWheelEventParser(
    createRotateKmtInputStateMachine(board.kmtInputStateMachine!.context),
    board.inputOrchestrator,
    canvas
);
// Two fingers pan and zoom as usual, and rotate once they twist
board.setTouchInputStateMachine(createTwistTouchInputStateMachine);

const compass = document.getElementById('compass') as HTMLButtonElement;
const needle = document.getElementById('compass-needle') as HTMLElement;
const angle = document.getElementById('compass-angle') as HTMLElement;

function showRotation() {
    needle.style.transform = `rotate(${-board.camera.rotation}rad)`;
    angle.textContent = `${contentDegrees(board.camera.rotation)}°`;
}
board.on('rotate', showRotation);

const RESET_DURATION = 400;
let from = 0;
let to = 0;
const reset = new Animation(
    [
        { percentage: 0, value: 0 },
        { percentage: 1, value: 1 },
    ],
    (progress: number) => {
        const target = from + (to - from) * progress;
        cameraMux.notifyRotateToAnimationInput(target);
        cameraRig.rotateTo(target);
    },
    new NumberAnimationHelper(),
    RESET_DURATION
);
reset.easeFunction = (t: number) => (1 - Math.cos(Math.PI * t)) / 2;

compass.addEventListener('click', event => {
    // After a mouse click, give focus back to the page so the next Space
    // pans instead of pressing the compass again
    if (event.detail > 0) compass.blur();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        cameraRig.rotateTo(0);
        return;
    }
    from = board.camera.rotation;
    to = resetTarget(from);
    // Put the mux's rotation into its animation state; a rotate gesture
    // moves it out of it again
    cameraMux.initateRotateTransition();
    reset.start();
});

function drawGrid(
    ctx: CanvasRenderingContext2D,
    spacing: number,
    extent: number
) {
    ctx.strokeStyle = '#e0e0e0';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let at = -extent; at <= extent; at += spacing) {
        ctx.moveTo(at, -extent);
        ctx.lineTo(at, extent);
        ctx.moveTo(-extent, at);
        ctx.lineTo(extent, at);
    }
    ctx.stroke();
}

const landmarks = [
    { x: 0, y: 0, r: 30, color: '#3498db', label: 'Origin' },
    { x: 150, y: -120, r: 25, color: '#e74c3c', label: 'A' },
    { x: -160, y: 110, r: 25, color: '#2ecc71', label: 'B' },
    { x: 200, y: 140, r: 25, color: '#f39c12', label: 'C' },
    { x: -180, y: -150, r: 25, color: '#9b59b6', label: 'D' },
];

function drawLandmarks(ctx: CanvasRenderingContext2D) {
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const { x, y, r, color, label } of landmarks) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(label, x, y);
    }
}

let lastTimestamp: number | undefined;

function step(timestamp: number) {
    const deltaTime =
        lastTimestamp === undefined ? 0 : timestamp - lastTimestamp;
    lastTimestamp = timestamp;

    // The user rotated during the reset: let them have the camera
    if (
        reset.playing &&
        cameraMux.rotateStateMachine.currentState !== 'TRANSITION'
    ) {
        reset.stop();
    }
    reset.animate(deltaTime);

    board.step(timestamp);
    const ctx = board.context;
    if (ctx) {
        drawGrid(ctx, 50, 500);
        drawLandmarks(ctx);
    }
    requestAnimationFrame(step);
}

showRotation();
requestAnimationFrame(step);
