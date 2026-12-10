import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    jest,
    spyOn,
} from 'bun:test';
import { JSDOM } from 'jsdom';

// React DOM reads these globals when it loads, so they must exist before the
// dynamic imports below. jsdom 22 has no PointerEvent: pointer events are
// dispatched as MouseEvents with the pointer type set on them.
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    pretendToBeVisual: true,
});
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.navigator = dom.window.navigator;
g.IS_REACT_ACT_ENVIRONMENT = true;

const { act, useEffect } = await import('react');
const { createRoot } = await import('react-dom/client');
const { DefaultBoardCamera, createDefaultCameraRig } =
    await import('@ue-too/board');
const { PixiCanvasProvider, usePixiCanvas } = await import('../src/contexts');
const { ScrollBarDisplay } = await import('../src/components/canvas/scrollbar');

type Rect = { left: number; top: number; right: number; bottom: number };
type Root = ReturnType<typeof createRoot>;

const HIDE_AFTER_MS = 3000;

function makeCanvas(
    rect: Rect = { left: 0, top: 0, right: 1200, bottom: 800 }
): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.getBoundingClientRect = () =>
        ({
            ...rect,
            x: rect.left,
            y: rect.top,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
            toJSON() {},
        }) as DOMRect;
    document.body.appendChild(canvas);
    return canvas;
}

function makeComponents(
    canvas: HTMLCanvasElement,
    {
        rotated = false,
        horizontalOnly = false,
    }: { rotated?: boolean; horizontalOnly?: boolean } = {}
) {
    const camera = new DefaultBoardCamera({
        viewPortWidth: 1200,
        viewPortHeight: 800,
        boundaries: { min: { x: -5000, y: -5000 }, max: { x: 5000, y: 5000 } },
    });
    // A rotated camera has no scroll bars: getScrollBar reports both
    // lengths as 0. (Leaving `boundaries` out doesn't do that: the camera
    // then defaults to ±10000 on both axes.)
    if (rotated) {
        camera.setRotation(Math.PI / 4);
    }
    // No y boundaries: horizontalLength > 0, verticalLength 0.
    if (horizontalOnly) {
        camera.boundaries = {
            min: { x: -5000, y: undefined },
            max: { x: 5000, y: undefined },
        };
    }
    return {
        app: {
            canvas,
            renderer: { width: 1200, height: 800, on() {}, off() {} },
        },
        camera,
        cameraRig: createDefaultCameraRig(camera),
    };
}

function Seed({ components }: { components: unknown }) {
    const { setResult } = usePixiCanvas();
    useEffect(() => {
        setResult({ initialized: true, success: true, components } as never);
    }, [components]);
    return null;
}

let root: Root | null = null;
let host: HTMLElement | null = null;

async function render(components: unknown) {
    await act(async () => {
        root!.render(
            <PixiCanvasProvider>
                <Seed components={components} />
                <ScrollBarDisplay />
            </PixiCanvasProvider>
        );
    });
}

async function mount(components: unknown) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    await render(components);
}

function thumbs() {
    return {
        h: host!.querySelector<HTMLElement>(
            '[aria-label="Horizontal scrollbar"]'
        )!,
        v: host!.querySelector<HTMLElement>(
            '[aria-label="Vertical scrollbar"]'
        )!,
    };
}

function look(el: HTMLElement) {
    return { opacity: el.style.opacity, pointerEvents: el.style.pointerEvents };
}
const SHOWN = { opacity: '0.9', pointerEvents: 'auto' };
const HIDDEN = { opacity: '0', pointerEvents: 'none' };

async function advance(ms: number) {
    await act(async () => {
        jest.advanceTimersByTime(ms);
    });
}

const idle = () => advance(HIDE_AFTER_MS);

async function move(
    canvas: HTMLCanvasElement,
    x: number,
    y: number,
    {
        pointerType = 'mouse',
        buttons = 0,
    }: { pointerType?: string; buttons?: number } = {}
): Promise<boolean> {
    const ev = new dom.window.MouseEvent('pointermove', {
        clientX: x,
        clientY: y,
        buttons,
        bubbles: true,
        cancelable: true,
    });
    Object.defineProperty(ev, 'pointerType', { value: pointerType });
    let notCancelled = true;
    await act(async () => {
        notCancelled = canvas.dispatchEvent(ev);
    });
    return notCancelled;
}

async function leave(canvas: HTMLCanvasElement) {
    await act(async () => {
        canvas.dispatchEvent(new dom.window.MouseEvent('pointerleave'));
    });
}

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(async () => {
    if (root != null) {
        const r = root;
        await act(async () => r.unmount());
    }
    root = null;
    host = null;
    document.body.innerHTML = '';
    jest.useRealTimers();
});

describe('ScrollBarDisplay edge reveal', () => {
    it('hidden thumbs ignore the pointer but stay reachable by Tab', async () => {
        await mount(makeComponents(makeCanvas()));
        await idle();
        const { h, v } = thumbs();
        expect(look(h)).toEqual(HIDDEN);
        expect(look(v)).toEqual(HIDDEN);
        expect(h.tabIndex).toBe(0);
        expect(v.tabIndex).toBe(0);
    });

    it.each([
        ['bottom', 600, 784],
        ['right', 1184, 400],
    ])(
        'a mouse within 16 px of the %s edge reveals both thumbs',
        async (_edge, x, y) => {
            const canvas = makeCanvas();
            await mount(makeComponents(canvas));
            await idle();
            await move(canvas, x, y);
            const { h, v } = thumbs();
            expect(look(h)).toEqual(SHOWN);
            expect(look(v)).toEqual(SHOWN);
        }
    );

    it('hovering 17 px from both edges does not reveal', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas));
        await idle();
        await move(canvas, 1183, 783);
        expect(look(thumbs().h)).toEqual(HIDDEN);
        expect(look(thumbs().v)).toEqual(HIDDEN);
    });

    it('touch, or a mouse with a button held, does not reveal', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas));
        await idle();
        await move(canvas, 600, 795, { pointerType: 'touch' });
        expect(look(thumbs().h)).toEqual(HIDDEN);
        await move(canvas, 600, 795, { buttons: 1 });
        expect(look(thumbs().h)).toEqual(HIDDEN);
    });

    it('stays shown while the pointer stays in the zone, past the hide delay', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas));
        await idle();
        await move(canvas, 600, 795);
        await advance(5000);
        await move(canvas, 610, 795);
        expect(look(thumbs().h)).toEqual(SHOWN);
        await advance(5000);
        expect(look(thumbs().h)).toEqual(SHOWN);
    });

    it('leaving the zone keeps the thumbs for the hide delay, then hides them', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas));
        await idle();
        await move(canvas, 600, 795);
        await move(canvas, 600, 400);
        await advance(HIDE_AFTER_MS - 1);
        expect(look(thumbs().h)).toEqual(SHOWN);
        await advance(1);
        expect(look(thumbs().h)).toEqual(HIDDEN);
    });

    it('pointerleave on the canvas counts as leaving the zone', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas));
        await idle();
        await move(canvas, 600, 795);
        await leave(canvas);
        // No blink while the pointer hands over from the canvas to the thumb.
        expect(look(thumbs().h)).toEqual(SHOWN);
        await advance(HIDE_AFTER_MS - 1);
        expect(look(thumbs().h)).toEqual(SHOWN);
        await advance(1);
        expect(look(thumbs().h)).toEqual(HIDDEN);
    });

    it('a held button while in the zone counts as leaving it', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas));
        await idle();
        await move(canvas, 600, 795);
        await move(canvas, 600, 795, { buttons: 1 });
        await advance(HIDE_AFTER_MS);
        expect(look(thumbs().h)).toEqual(HIDDEN);
    });

    it('measures the zone from the canvas rectangle, not the window', async () => {
        const canvas = makeCanvas({
            left: 100,
            top: 50,
            right: 1300,
            bottom: 850,
        });
        await mount(makeComponents(canvas));
        await idle();
        await move(canvas, 700, 795);
        expect(look(thumbs().h)).toEqual(HIDDEN);
        await move(canvas, 700, 845);
        expect(look(thumbs().h)).toEqual(SHOWN);
    });

    it('leaves the event alone', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas));
        await idle();
        const seen: Event[] = [];
        canvas.addEventListener('pointermove', e => seen.push(e));
        // Window- or document-level listeners must still get the move, so
        // the component must not stop propagation either.
        const bubbled: Event[] = [];
        const onDocument = (e: Event) => bubbled.push(e);
        document.addEventListener('pointermove', onDocument);
        const notCancelled = await move(canvas, 600, 795);
        document.removeEventListener('pointermove', onDocument);
        expect(notCancelled).toBe(true);
        expect(seen).toHaveLength(1);
        expect(seen[0].defaultPrevented).toBe(false);
        expect(bubbled).toHaveLength(1);
    });

    it('each axis reveals and takes Tab only if it has a thumb', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas, { horizontalOnly: true }));
        await idle();
        const { h, v } = thumbs();
        expect(h.tabIndex).toBe(0);
        expect(v.tabIndex).toBe(-1);
        // The right edge belongs to the missing vertical thumb.
        await move(canvas, 1195, 400);
        expect(look(h)).toEqual(HIDDEN);
        // The bottom edge belongs to the horizontal thumb.
        await move(canvas, 600, 795);
        expect(look(h)).toEqual(SHOWN);
    });

    it('a camera without thumbs neither reveals nor takes Tab', async () => {
        const canvas = makeCanvas();
        await mount(makeComponents(canvas, { rotated: true }));
        await idle();
        await move(canvas, 1195, 795);
        const { h, v } = thumbs();
        expect(h.style.opacity).toBe('0');
        expect(v.style.opacity).toBe('0');
        expect(h.tabIndex).toBe(-1);
        expect(v.tabIndex).toBe(-1);
    });

    it('follows a replaced canvas and cleans up on unmount', async () => {
        const canvasA = makeCanvas();
        await mount(makeComponents(canvasA));
        const canvasB = makeCanvas();
        await render(makeComponents(canvasB));
        await idle();
        await move(canvasA, 600, 795);
        expect(look(thumbs().h)).toEqual(HIDDEN);
        await move(canvasB, 600, 795);
        expect(look(thumbs().h)).toEqual(SHOWN);

        const off = spyOn(canvasB, 'removeEventListener');
        const r = root!;
        await act(async () => r.unmount());
        root = null;
        const removed = off.mock.calls.map(call => call[0]);
        expect(removed).toContain('pointermove');
        expect(removed).toContain('pointerleave');
    });

    it('a canvas replaced while the pointer rests at the edge does not leave the thumbs stuck', async () => {
        // A canvas taken out of the DOM gets no pointerleave, so the edge
        // state must be reset when the listener moves to the new canvas.
        const canvasA = makeCanvas();
        await mount(makeComponents(canvasA));
        await idle();
        await move(canvasA, 600, 795);
        expect(look(thumbs().h)).toEqual(SHOWN);
        await render(makeComponents(makeCanvas()));
        await advance(HIDE_AFTER_MS);
        expect(look(thumbs().h)).toEqual(HIDDEN);
    });
});

describe('ScrollBarDisplay follows the camera boundaries', () => {
    // The camera: 1200 × 800 viewport at zoom 1, centred on the origin,
    // boundaries ±5000. A thumb's length is the viewport's share of the
    // boundaries, and its offset is where the viewport starts in them:
    // horizontal 1200 / 10000 × 1200 = 144 px long at 4400 / 10000 × 1200 =
    // 528 px; vertical 800 / 10000 × 800 = 64 px long at 4600 / 10000 × 800 =
    // 368 px.
    function geometry() {
        const { h, v } = thumbs();
        return {
            h: { length: h.style.width, offset: h.style.left },
            v: { length: v.style.height, offset: v.style.top },
        };
    }

    async function change(fn: () => void) {
        // Camera events arrive on a microtask; act flushes them.
        await act(async () => fn());
    }

    it('assigning new boundaries updates both thumbs without a pan or zoom', async () => {
        const components = makeComponents(makeCanvas());
        await mount(components);
        expect(geometry()).toEqual({
            h: { length: '144px', offset: '528px' },
            v: { length: '64px', offset: '368px' },
        });

        // ±10000: 1200 / 20000 × 1200 = 72 px at 9400 / 20000 × 1200 =
        // 564 px; 800 / 20000 × 800 = 32 px at 9600 / 20000 × 800 = 384 px.
        await change(() => {
            components.camera.boundaries = {
                min: { x: -10000, y: -10000 },
                max: { x: 10000, y: 10000 },
            };
        });
        expect(geometry()).toEqual({
            h: { length: '72px', offset: '564px' },
            v: { length: '32px', offset: '384px' },
        });
    });

    it('setHorizontalBoundaries, which writes the boundaries in place, updates the thumb', async () => {
        const components = makeComponents(makeCanvas());
        await mount(components);

        await change(() =>
            components.camera.setHorizontalBoundaries(-10000, 10000)
        );
        expect(geometry()).toEqual({
            h: { length: '72px', offset: '564px' },
            v: { length: '64px', offset: '368px' },
        });
    });

    it('a boundaries change reveals hidden thumbs for the hide delay', async () => {
        const components = makeComponents(makeCanvas());
        await mount(components);
        await idle();
        expect(look(thumbs().h)).toEqual(HIDDEN);

        await change(() =>
            components.camera.setVerticalBoundaries(-10000, 10000)
        );
        expect(look(thumbs().h)).toEqual(SHOWN);
        expect(look(thumbs().v)).toEqual(SHOWN);
        await idle();
        expect(look(thumbs().h)).toEqual(HIDDEN);
    });
});
