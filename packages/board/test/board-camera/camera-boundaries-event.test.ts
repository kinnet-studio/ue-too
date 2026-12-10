import { DefaultBoardCamera } from '../../src/camera';

/**
 * Changing the camera's position boundaries changes what a scroll bar shows
 * (its length and position are relative to the boundaries) without moving
 * the camera, so it needs an event of its own: before it, a scroll bar kept
 * its old thumb until the next pan or zoom.
 *
 * Camera events are delivered on a microtask, hence the awaits.
 */
const flush = () => new Promise<void>(resolve => queueMicrotask(resolve));

const START = { min: { x: -100, y: -100 }, max: { x: 100, y: 100 } };

describe('camera boundaries event', () => {
    it('assigning boundaries notifies with the new boundaries and the camera state', async () => {
        const camera = new DefaultBoardCamera({ boundaries: START });
        const calls: unknown[][] = [];
        camera.on('boundaries', (event, state) => calls.push([event, state]));

        camera.boundaries = {
            min: { x: -200, y: -50 },
            max: { x: 300, y: 50 },
        };
        await flush();

        expect(calls).toEqual([
            [
                {
                    boundaries: {
                        min: { x: -200, y: -50 },
                        max: { x: 300, y: 50 },
                    },
                },
                { position: { x: 0, y: 0 }, rotation: 0, zoomLevel: 1 },
            ],
        ]);
    });

    it('removing the boundaries notifies with undefined', async () => {
        const camera = new DefaultBoardCamera({ boundaries: START });
        const events: unknown[] = [];
        camera.on('boundaries', event => events.push(event));

        camera.boundaries = undefined;
        await flush();

        expect(events).toEqual([{ boundaries: undefined }]);
    });

    it('setHorizontalBoundaries and setVerticalBoundaries notify', async () => {
        const camera = new DefaultBoardCamera({ boundaries: START });
        const events: unknown[] = [];
        camera.on('boundaries', event => events.push(event));

        camera.setHorizontalBoundaries(-300, 300);
        camera.setVerticalBoundaries(-400, 400);
        await flush();

        expect(events).toEqual([
            {
                boundaries: {
                    min: { x: -300, y: -100 },
                    max: { x: 300, y: 100 },
                },
            },
            {
                boundaries: {
                    min: { x: -300, y: -400 },
                    max: { x: 300, y: 400 },
                },
            },
        ]);
    });

    it("relays through 'all' with type 'boundaries'", async () => {
        const camera = new DefaultBoardCamera({ boundaries: START });
        const events: unknown[] = [];
        camera.on('all', event => events.push(event));

        camera.boundaries = { min: { x: -1, y: -2 }, max: { x: 3, y: 4 } };
        await flush();

        expect(events).toEqual([
            {
                type: 'boundaries',
                boundaries: { min: { x: -1, y: -2 }, max: { x: 3, y: 4 } },
            },
        ]);
    });

    it('setting the boundaries the camera already has does not notify', async () => {
        const camera = new DefaultBoardCamera({ boundaries: START });
        let count = 0;
        camera.on('all', () => count++);

        camera.boundaries = {
            min: { x: -100, y: -100 },
            max: { x: 100, y: 100 },
        };
        camera.setHorizontalBoundaries(-100, 100);
        camera.setVerticalBoundaries(100, -100); // swapped: same limits
        await flush();

        expect(count).toBe(0);
    });

    it("hands listeners a copy, not the camera's own boundaries", async () => {
        const camera = new DefaultBoardCamera({ boundaries: START });
        const minX: (number | undefined)[] = [];
        camera.on('boundaries', event => {
            minX.push(event.boundaries?.min?.x);
            // Writing to the event doesn't reach the camera.
            event.boundaries!.min!.x = 0;
        });

        // The setters write the camera's boundaries in place, and both
        // events are delivered only after the second write: each must still
        // describe its own change.
        camera.setHorizontalBoundaries(-300, 300);
        camera.setHorizontalBoundaries(-500, 500);
        await flush();

        expect(minX).toEqual([-300, -500]);
        expect(camera.boundaries?.min?.x).toBe(-500);
    });
});
