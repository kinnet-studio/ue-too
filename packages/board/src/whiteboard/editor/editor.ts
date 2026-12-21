import type { HostableStateMachine } from '@ue-too/being';
import type { Board } from '@ue-too/board';
import type { Point } from '@ue-too/math';

import { WhiteboardDocument } from '../document/document';
import { History } from '../document/history';
import {
    DEFAULT_STYLE,
    FONT_SIZE,
    type Shape,
    type ShapeStyle,
    strokeWidth,
} from '../document/types';
import { shapeBounds } from '../geometry/bounds';
import { type Box, boxContainsBox, boxesOverlap } from '../geometry/box';
import { hitShape } from '../geometry/hit-test';
import type { PenSmoothing } from '../geometry/rounded-pen';
import {
    LINE_HEIGHT,
    NOTE_PADDING,
    type TextEnv,
    textFont,
} from '../geometry/text';
import {
    type Handle,
    drawEraserCursor,
    drawSelectionOverlay,
} from '../render/overlay';
import { ShapePainter } from '../render/painter';
import { DEFAULT_THEME, type WhiteboardTheme } from '../render/theme';
import {
    type EditorMachineContext,
    createEditorMachine,
} from './editor-machine';
import {
    HIT_TOLERANCE_PX,
    type PointerSample,
    TOOL_NAMES,
    type ToolEvents,
    type ToolName,
} from './events';
import { type KeyLike, shortcutFor } from './keyboard';
import { PointerInput } from './pointer-input';
import { Selection, handlesFor, selectionBox } from './selection';
import { DomTextInput, type TextInput } from './text-input';
import {
    type EditorBackground,
    type ToolContext,
    type ToolOverlay,
    type ToolServices,
    createToolMachine,
    toolContext,
} from './tool-context';
import { createBoxTool } from './tools/box-tool';
import { createEraserTool } from './tools/eraser';
import { activateBackground, createHandTool } from './tools/hand';
import { createPenTool } from './tools/pen';
import { createPlaceTool } from './tools/place-tool';
import { createSegmentTool } from './tools/segment-tool';
import { createSelectTool } from './tools/select';

/**
 * The eraser's diameter in screen pixels unless set otherwise.
 *
 * @group Whiteboard Editor
 */
export const DEFAULT_ERASER_WIDTH = 16;

function clampEraserWidth(width: number): number {
    return Number.isFinite(width) ? Math.max(1, width) : DEFAULT_ERASER_WIDTH;
}

/**
 * How to set up an {@link Editor}.
 *
 * @group Whiteboard Editor
 */
export interface EditorOptions {
    /** The board whose camera the editor draws through */
    board: Board;
    /**
     * The board's canvas. Pointer and key listeners attach to it and its
     * window; leave it out to feed {@link Editor.input} yourself.
     */
    canvas?: HTMLCanvasElement;
    /** The document to edit; a new empty one by default */
    document?: WhiteboardDocument;
    /** Where typing happens while text is edited (see `DomTextInput`) */
    textInput?: TextInput;
    /** Holds the text-editing overlay; the canvas's parent by default */
    overlayParent?: HTMLElement;
    theme?: Partial<WhiteboardTheme>;
    background?: EditorBackground;
    /** The tool picked at the start; `'hand'` by default */
    initialTool?: ToolName;
    /** Makes an empty path; `new Path2D()` by default (for hosts without Path2D) */
    createPath?: () => Path2D;
    /** The eraser's diameter in screen pixels; {@link DEFAULT_ERASER_WIDTH} by default */
    eraserWidth?: number;
    /** Round joins with this filter. Omit to preserve sharp corners. */
    penSmoothing?: PenSmoothing;
}

/**
 * What a toolbar needs to show.
 *
 * @group Whiteboard Editor
 */
export interface EditorState {
    tool: ToolName;
    selection: readonly string[];
    /**
     * The style the next shape gets. Its `width`, when set, goes to new pen
     * strokes only; other new shapes draw at their size's width.
     */
    style: ShapeStyle;
    /**
     * The style values every selected shape shares, or null with nothing
     * selected. Its `width` is the stroke width they share, counting the
     * size's width for a shape that sets none (see `strokeWidth`).
     */
    selectionStyle: Partial<ShapeStyle> | null;
    canUndo: boolean;
    canRedo: boolean;
    empty: boolean;
    editingText: boolean;
    /** The eraser's diameter in screen pixels */
    eraserWidth: number;
    penSmoothing?: PenSmoothing;
}

// A width that can't be drawn is dropped, so it never reaches a record
function drawableStyle(style: Partial<ShapeStyle>): Partial<ShapeStyle> {
    const width = style.width;
    if (width === undefined || (Number.isFinite(width) && width > 0)) {
        return style;
    }
    const { width: _dropped, ...rest } = style;
    return rest;
}

// `change` laid over `base`. A width of undefined takes the base's own width
// away, and so does a size given without a width when `sizeReplacesWidth`.
function restyle(
    base: ShapeStyle,
    change: Partial<ShapeStyle>,
    sizeReplacesWidth: boolean
): ShapeStyle {
    const style = { ...base, ...change };
    const sizeOnly = change.size !== undefined && !('width' in change);
    if (
        ('width' in change && change.width === undefined) ||
        (sizeReplacesWidth && sizeOnly)
    ) {
        delete style.width;
    }
    return style;
}

function pointNearBox(p: Point, box: Box, reach: number): boolean {
    return (
        p.x >= box.x - reach &&
        p.x <= box.x + box.w + reach &&
        p.y >= box.y - reach &&
        p.y <= box.y + box.h + reach
    );
}

// Shapes are drawn when they come within this many screen pixels of the
// view, so sketchy wobble at the edge isn't cut off
const CULL_MARGIN_PX = 16;

// What the deprecated `Editor.erasing` reports: the eraser marks nothing
const NOTHING_ERASING: ReadonlySet<string> = new Set();

function sameState(a: EditorState, b: EditorState): boolean {
    return (
        a.tool === b.tool &&
        a.canUndo === b.canUndo &&
        a.canRedo === b.canRedo &&
        a.empty === b.empty &&
        a.editingText === b.editingText &&
        a.penSmoothing === b.penSmoothing &&
        a.eraserWidth === b.eraserWidth &&
        a.selection.length === b.selection.length &&
        a.selection.every((id, i) => id === b.selection[i]) &&
        JSON.stringify(a.style) === JSON.stringify(b.style) &&
        JSON.stringify(a.selectionStyle) === JSON.stringify(b.selectionStyle)
    );
}

/**
 * A whiteboard editor on a `@ue-too/board` board: tools, selection, undo,
 * and drawing the document each frame.
 *
 * @remarks
 * Each tool is a `@ue-too/being` state machine, hosted by an editor machine
 * with one state per tool. The editor works beside the board's own gestures:
 * scroll and Ctrl + scroll zoom, Space + drag and middle-drag pan, two
 * fingers pinch and pan; while the board is in one of them, tools stand
 * aside. The app keeps its frame loop and calls {@link Editor.draw} after
 * drawing its own background.
 *
 * @example
 * ```ts
 * const board = new Board(canvas);
 * const editor = new Editor({ board, canvas });
 * editor.setTool('pen');
 * function frame(timestamp: number) {
 *     board.step(timestamp);
 *     if (board.context) editor.draw(board.context);
 *     requestAnimationFrame(frame);
 * }
 * requestAnimationFrame(frame);
 * ```
 *
 * @group Whiteboard Editor
 */
export class Editor {
    readonly document: WhiteboardDocument;
    readonly history: History;
    readonly input: PointerInput;

    private readonly _board: Board;
    private readonly _canvas: HTMLCanvasElement | undefined;
    private readonly _selection = new Selection();
    private readonly _overlay: ToolOverlay = {
        marquee: null,
        eraser: null,
    };
    private readonly _services: ToolServices;
    private readonly _env: TextEnv;
    private _style: ShapeStyle = { ...DEFAULT_STYLE };
    private _penSmoothing: PenSmoothing | undefined;
    private _eraserWidth = DEFAULT_ERASER_WIDTH;
    private _theme: WhiteboardTheme;
    private _editingId: string | null = null;
    private _textInput: TextInput | undefined;

    private readonly _machine: ReturnType<typeof createEditorMachine>;
    private readonly _machineContext: EditorMachineContext;
    private readonly _painter: ShapePainter;
    private readonly _background: Required<EditorBackground>;
    private readonly _listeners = new Set<(state: EditorState) => void>();
    private readonly _cleanup: (() => void)[] = [];
    private _bounds = new WeakMap<Shape, Box>();
    private _toolCursor = 'default';
    private _cursorOverride: string | null = null;
    private _pendingTool: { tool: ToolName; select?: string[] } | null = null;
    private _lastState: EditorState;
    private _destroyed = false;
    private _fontRequested = false;

    constructor(options: EditorOptions) {
        this._board = options.board;
        this._canvas = options.canvas;
        this._penSmoothing = options.penSmoothing;
        this.document = options.document ?? new WhiteboardDocument();
        this.history = new History(this.document);
        this._theme = { ...DEFAULT_THEME, ...options.theme };
        if (options.eraserWidth !== undefined) {
            this._eraserWidth = clampEraserWidth(options.eraserWidth);
        }
        this._painter = new ShapePainter({ createPath: options.createPath });
        const overlayParent =
            options.overlayParent ?? options.canvas?.parentElement;
        this._textInput =
            options.textInput ??
            (overlayParent ? new DomTextInput(overlayParent) : undefined);
        this._background = {
            hitTest:
                options.background?.hitTest?.bind(options.background) ??
                (() => false),
            activate:
                options.background?.activate?.bind(options.background) ??
                (() => {}),
            ownsPointer:
                options.background?.ownsPointer?.bind(options.background) ??
                (() => false),
        };
        this._env = this.createTextEnv();
        this._services = this.createServices();
        this.input = new PointerInput({
            toWorld: client => this.toWorld(client),
            boardBusy: () =>
                (this._board.kmtInputStateMachine?.currentState ?? 'IDLE') !==
                'IDLE',
            ownsPointer: client => this._background.ownsPointer(client),
            dispatch: (event, payload) => this.dispatch(event, payload),
            middleClick: pointer => {
                if (this.tool === 'hand' || this.tool === 'select') {
                    activateBackground(this._services, pointer);
                }
            },
            setCursor: cursor => {
                this._cursorOverride = cursor;
                this.applyCursor();
            },
        });
        const initial = options.initialTool ?? 'hand';
        this._machineContext = {
            requestedTool: initial,
            setup() {},
            cleanup() {},
        };
        this._machine = createEditorMachine(
            this.createToolMachines(),
            this._machineContext,
            initial
        );
        this._lastState = this.computeState();

        this._cleanup.push(
            this.document.subscribe(() => {
                this._selection.prune(this.document);
                this.emit();
            }),
            this.history.subscribe(() => this.emit()),
            this._selection.subscribe(() => this.emit())
        );
        if (this._canvas) this.listen(this._canvas);
        // A board loaded with text needs the handwriting font straight away
        this.loadHandFont();
    }

    /** The tool in use */
    get tool(): ToolName {
        return this._machine.currentState as ToolName;
    }

    /**
     * @deprecated The eraser cuts pen strokes live and marks nothing; always
     * empty.
     */
    get erasing(): ReadonlySet<string> {
        return NOTHING_ERASING;
    }

    /** Switches tools, abandoning any gesture under way */
    setTool(tool: ToolName): void {
        if (tool === this.tool) return;
        this.cancelGesture();
        this.switchTool(tool);
        this.emit();
    }

    /** Converts a window point (CSS pixels) to world coordinates */
    toWorld(client: Point): Point {
        return this._board.convertWindowPoint2WorldCoord(client);
    }

    /** Replaces parts of the theme (after a light/dark switch, say) */
    setTheme(theme: Partial<WhiteboardTheme>): void {
        this._theme = { ...this._theme, ...theme };
        // Text measures with the theme's font
        this._bounds = new WeakMap();
    }

    getTheme(): WhiteboardTheme {
        return this._theme;
    }

    getState(): EditorState {
        return this._lastState;
    }

    /**
     * Listens for changes to {@link EditorState}; called only when something
     * in it changed.
     *
     * @returns A function that stops the listener
     */
    subscribe(listener: (state: EditorState) => void): () => void {
        this._listeners.add(listener);
        return () => this._listeners.delete(listener);
    }

    /**
     * Draws the document and the selection overlay. Call it each frame with
     * the board's context, after the board's `step` and your own background.
     */
    draw(ctx: CanvasRenderingContext2D): void {
        const zoom = this._board.camera.zoomLevel;
        const view = this.visibleBox(CULL_MARGIN_PX / zoom);
        for (const shape of this.document.all()) {
            if (!boxesOverlap(this.bounds(shape), view)) continue;
            this._painter.paint(ctx, shape, this._theme, this._env, {
                hideText: shape.id === this._editingId,
            });
        }
        if (this.tool === 'eraser' && this._overlay.eraser) {
            drawEraserCursor(
                ctx,
                {
                    center: this.toWorld(this._overlay.eraser),
                    radius: this._eraserWidth / 2 / zoom,
                    zoom,
                },
                this._theme
            );
        }
        drawSelectionOverlay(
            ctx,
            {
                ...this.selectionOverlay(),
                marquee: this._overlay.marquee,
                zoom,
            },
            this._theme
        );
        this.followText();
    }

    /**
     * Takes back your last change. During a gesture that has changed the
     * document (a stroke being drawn, shapes being erased or moved), it takes
     * back just that gesture.
     */
    undo(): void {
        this.finishText();
        // Abandoning the gesture reverts what it changed; that is the undo
        let reverted = false;
        const stop = this.document.subscribe(() => (reverted = true));
        try {
            this.cancelGesture();
        } finally {
            stop();
        }
        if (!reverted) this.history.undo();
    }

    /** Puts back the last change you undid */
    redo(): void {
        this.cancelGesture();
        this.history.redo();
    }

    /**
     * Sets the style the next shape gets, and restyles the selected shapes
     * (as one undo step).
     *
     * @remarks
     * A `width` sets the stroke width in world units: new pen strokes take it,
     * other new shapes keep drawing at their size's width. Pass
     * `width: undefined` to go back to the size's width. A width that isn't a
     * positive, finite number is ignored. Picking a `size` without a `width`
     * takes a selected shape's own width away, so it draws at that size; the
     * pen keeps its width for the next stroke.
     */
    setStyle(style: Partial<ShapeStyle>): void {
        const change = drawableStyle(style);
        if (Object.keys(change).length === 0) return;
        this._style = restyle(this._style, change, false);
        const selected = this.selectedShapes();
        if (selected.length > 0) {
            this.document.put(
                selected.map(shape => ({
                    ...shape,
                    style: restyle(shape.style, change, true),
                }))
            );
        }
        this.emit();
    }

    /**
     * Sets the eraser's diameter in screen pixels (at least 1; non-finite
     * widths are ignored)
     */
    setEraserWidth(width: number): void {
        if (!Number.isFinite(width)) return;
        this._eraserWidth = Math.max(1, width);
        this.emit();
    }

    /** Applies to the next stroke. Existing geometry stays unchanged. */
    setPenSmoothing(mode: PenSmoothing | undefined): void {
        this._penSmoothing = mode;
        this.emit();
    }

    /** Removes every shape, as one undo step */
    clear(): void {
        this.cancelGesture();
        if (this.document.size === 0) return;
        this.document.remove(this.document.all().map(shape => shape.id));
    }

    /**
     * Runs the shortcut a key press stands for (see `shortcutFor`). The
     * editor calls it for key presses on the canvas's window; call it
     * yourself for other key sources.
     *
     * @returns Whether the key was handled (its default is then prevented)
     */
    handleKey(event: KeyLike & { preventDefault(): void }): boolean {
        if (this._editingId !== null) return false;
        const command = shortcutFor(event);
        if (!command) return false;
        switch (command.type) {
            case 'tool':
                this.setTool(command.tool);
                break;
            case 'delete':
                if (this._selection.ids.length === 0) return false;
                this.deleteSelection();
                break;
            case 'escape':
                if (this.input.pressed) this.cancelGesture();
                else this._selection.clear();
                break;
            case 'undo':
                this.undo();
                break;
            case 'redo':
                this.redo();
                break;
            case 'selectAll':
                this.selectAll();
                break;
        }
        event.preventDefault();
        return true;
    }

    /** Deletes the selected shapes, as one undo step */
    deleteSelection(): void {
        this.cancelGesture();
        this.document.remove([...this._selection.ids]);
    }

    /** Selects every shape, switching to the select tool */
    selectAll(): void {
        this.setTool('select');
        this._selection.set(this.document.all().map(shape => shape.id));
    }

    /** Removes the editor's listeners; the document is left as it is */
    destroy(): void {
        this._destroyed = true;
        this.cancelGesture();
        for (const stop of this._cleanup) stop();
        this._cleanup.length = 0;
        this._listeners.clear();
        this.history.dispose();
    }

    /** The world box a shape covers, cached per record */
    private bounds(shape: Shape): Box {
        let box = this._bounds.get(shape);
        if (!box) {
            box = shapeBounds(shape, this._env);
            this._bounds.set(shape, box);
        }
        return box;
    }

    /** The selection box and handles to draw, while the select tool is picked */
    private selectionOverlay(): { selection: Box | null; handles: Handle[] } {
        if (this.tool !== 'select') return { selection: null, handles: [] };
        const shapes = this.selectedShapes();
        return {
            selection: selectionBox(shapes, this._env),
            handles: handlesFor(shapes, this._env),
        };
    }

    /** The style values every selected shape shares, or null with none selected */
    private sharedStyle(): Partial<ShapeStyle> | null {
        const shapes = this.selectedShapes();
        if (shapes.length === 0) return null;
        const shared: Partial<ShapeStyle> = {};
        for (const key of ['color', 'size', 'fill'] as const) {
            const value = shapes[0]!.style[key];
            if (shapes.every(shape => shape.style[key] === value)) {
                (shared as Record<string, unknown>)[key] = value;
            }
        }
        const width = strokeWidth(shapes[0]!.style);
        if (shapes.every(shape => strokeWidth(shape.style) === width)) {
            shared.width = width;
        }
        return shared;
    }

    /** The selected shapes, in selection order */
    private selectedShapes(): Shape[] {
        return this._selection.ids
            .map(id => this.document.get(id))
            .filter((shape): shape is Shape => shape !== undefined);
    }

    private computeState(): EditorState {
        return {
            tool: this.tool,
            selection: this._selection.ids,
            style: { ...this._style },
            selectionStyle: this.sharedStyle(),
            canUndo: this.history.canUndo,
            canRedo: this.history.canRedo,
            empty: this.document.size === 0,
            editingText: this._editingId !== null,
            eraserWidth: this._eraserWidth,
            penSmoothing: this._penSmoothing,
        };
    }

    /** Tells listeners when the state changed */
    private emit(): void {
        if (this._destroyed) return;
        this.loadHandFont();
        const state = this.computeState();
        if (sameState(state, this._lastState)) return;
        this._lastState = state;
        for (const listener of [...this._listeners]) listener(state);
    }

    /** Abandons the gesture under way, if any; text being typed is kept */
    private cancelGesture(): void {
        this.finishText();
        if (this.input.pressed) this.input.cancel();
        else this.dispatch('cancel', {});
        if (this.history.open) this.history.cancel();
    }

    /** Starts editing a text shape's or note's text */
    private editText(id: string): void {
        const shape = this.document.get(id);
        const input = this._textInput;
        if (!input || (shape?.type !== 'text' && shape?.type !== 'note'))
            return;
        this.finishText();
        this.history.begin();
        this._editingId = id;
        const size = FONT_SIZE[shape.style.size];
        input.open({
            text: shape.text,
            font: textFont(shape.style.size, this._env.family),
            color:
                shape.type === 'note'
                    ? this._theme.paperText
                    : this._theme.colors[shape.style.color],
            lineHeight: size * LINE_HEIGHT,
            rect: this.textRect(shape),
            scale: this._board.camera.zoomLevel,
            wrap: shape.type === 'note',
            onInput: text => {
                const current = this.document.get(id);
                if (current?.type === 'text' || current?.type === 'note') {
                    this.document.put({ ...current, text });
                }
            },
            onCommit: text => {
                this._editingId = null;
                const current = this.document.get(id);
                if (current?.type === 'text' && text.trim() === '') {
                    this.document.remove(id);
                } else if (
                    (current?.type === 'text' || current?.type === 'note') &&
                    current.text !== text
                ) {
                    this.document.put({ ...current, text });
                }
                this.history.end();
                this.emit();
            },
        });
        this.emit();
    }

    /** Ends text editing, keeping what was typed */
    private finishText(): void {
        if (this._textInput?.active) this._textInput.close();
    }

    private dispatch(event: keyof ToolEvents, payload: unknown): void {
        // A press elsewhere ends text editing before anything else happens
        if (event === 'pointerDown') this.finishText();
        (this._machine.happens as (event: string, payload: unknown) => unknown)(
            event,
            payload
        );
        const pending = this._pendingTool;
        if (pending) {
            this._pendingTool = null;
            this.switchTool(pending.tool);
            if (pending.select) this._selection.set(pending.select);
        }
        this.emit();
    }

    private switchTool(tool: ToolName): void {
        this._overlay.marquee = null;
        this._overlay.eraser = null;
        // Selections belong to the select tool; drawing starts fresh
        if (tool !== 'select') this._selection.clear();
        this._machineContext.requestedTool = tool;
        (this._machine.happens as (event: string, payload: unknown) => unknown)(
            'pickTool',
            {}
        );
    }

    private createServices(): ToolServices {
        return {
            doc: this.document,
            history: this.history,
            env: this._env,
            zoom: () => this._board.camera.zoomLevel,
            panByScreen: delta =>
                this._board.getCameraRig().panByViewPort(delta),
            shapeAt: world => {
                const tolerance =
                    HIT_TOLERANCE_PX / this._board.camera.zoomLevel;
                const shapes = this.document.all();
                for (let i = shapes.length - 1; i >= 0; i--) {
                    const shape = shapes[i]!;
                    // Broad phase: only shapes whose box is within reach
                    if (!pointNearBox(world, this.bounds(shape), tolerance)) {
                        continue;
                    }
                    if (hitShape(shape, world, tolerance, this._env)) {
                        return shape;
                    }
                }
                return null;
            },
            shapesNear: box =>
                this.document
                    .all()
                    .filter(shape => boxesOverlap(this.bounds(shape), box)),
            shapesInBox: box =>
                this.document
                    .all()
                    .filter(shape => boxContainsBox(box, this.bounds(shape))),
            background: this._background,
            selection: this._selection,
            style: () => this._style,
            eraserWidth: () => this._eraserWidth,
            setCursor: cursor => {
                this._toolCursor = cursor;
                this.applyCursor();
            },
            requestTool: (tool, select) => {
                this._pendingTool = { tool, select };
            },
            editText: id => this.editText(id),
            overlay: this._overlay,
        };
    }

    /** One machine per tool; later tasks fill in the ones still idle */
    private createToolMachines(): Record<ToolName, HostableStateMachine> {
        const machines = {} as Record<ToolName, HostableStateMachine>;
        for (const name of TOOL_NAMES) {
            machines[name] = this.createToolMachine(
                name,
                toolContext(this._services)
            );
        }
        return machines;
    }

    private createToolMachine(
        name: ToolName,
        context: ToolContext
    ): HostableStateMachine {
        switch (name) {
            case 'hand':
                return createHandTool(context);
            case 'select':
                return createSelectTool(context);
            case 'rect':
            case 'ellipse':
                return createBoxTool(context, name);
            case 'arrow':
            case 'line':
                return createSegmentTool(context, name);
            case 'pen':
                return createPenTool(context, () => this._penSmoothing);
            case 'eraser':
                return createEraserTool(context);
            case 'text':
            case 'note':
                return createPlaceTool(context, name);
            default:
                return createToolMachine(
                    context,
                    { IDLE: { reactions: {} } },
                    'IDLE'
                );
        }
    }

    private createTextEnv(): TextEnv {
        const theme = () => this._theme;
        const measurer = this._canvas?.ownerDocument
            .createElement('canvas')
            .getContext('2d');
        const measure = measurer
            ? (text: string, font: string) => {
                  measurer.font = font;
                  return measurer.measureText(text).width;
              }
            : (text: string, font: string) =>
                  text.length *
                  parseFloat(font.split(' ')[1] ?? `${FONT_SIZE.m}`) *
                  0.5;
        return {
            measure,
            get family() {
                return theme().fonts.hand;
            },
        };
    }

    private visibleBox(margin: number): Box {
        const camera = this._board.camera;
        const hw = camera.viewPortWidth / 2;
        const hh = camera.viewPortHeight / 2;
        const corners = [
            { x: -hw, y: -hh },
            { x: hw, y: -hh },
            { x: hw, y: hh },
            { x: -hw, y: hh },
        ].map(corner => camera.convertFromViewPort2WorldSpace(corner));
        const xs = corners.map(c => c.x);
        const ys = corners.map(c => c.y);
        const x = Math.min(...xs) - margin;
        const y = Math.min(...ys) - margin;
        return {
            x,
            y,
            w: Math.max(...xs) + margin - x,
            h: Math.max(...ys) + margin - y,
        };
    }

    /**
     * Where a text shape's or note's text sits: window position, and its
     * size at zoom 1
     */
    private textRect(shape: Shape): Box {
        const inset = shape.type === 'note' ? NOTE_PADDING : 0;
        const camera = this._board.camera;
        const viewPort = camera.convertFromWorld2ViewPort({
            x: shape.x + inset,
            y: shape.y + inset,
        });
        const canvas = this._canvas?.getBoundingClientRect();
        const frame = shape.type === 'note' ? shape : this.bounds(shape);
        return {
            x: (canvas?.left ?? 0) + camera.viewPortWidth / 2 + viewPort.x,
            y: (canvas?.top ?? 0) + camera.viewPortHeight / 2 + viewPort.y,
            w: Math.max(frame.w - inset * 2, FONT_SIZE[shape.style.size]),
            h: Math.max(
                frame.h - inset * 2,
                FONT_SIZE[shape.style.size] * LINE_HEIGHT
            ),
        };
    }

    /** Keeps the text being edited over its shape as the camera moves */
    private followText(): void {
        const id = this._editingId;
        const shape = id ? this.document.get(id) : undefined;
        if (!shape || !this._textInput?.active) return;
        this._textInput.reposition(
            this.textRect(shape),
            this._board.camera.zoomLevel
        );
    }

    // The handwriting font loads only once text is on the board, or about to be
    private loadHandFont(): void {
        if (this._fontRequested) return;
        const needed =
            this.tool === 'text' ||
            this.tool === 'note' ||
            this.document
                .all()
                .some(s => s.type === 'text' || s.type === 'note');
        const fonts = this._canvas?.ownerDocument.fonts;
        if (!needed || !fonts) return;
        this._fontRequested = true;
        fonts.load(textFont('m', this._env.family)).catch(() => {});
    }

    private applyCursor(): void {
        if (this._canvas)
            this._canvas.style.cursor =
                this._cursorOverride ?? this._toolCursor;
    }

    private listen(canvas: HTMLCanvasElement): void {
        const view = canvas.ownerDocument.defaultView;
        const sample = (e: PointerEvent): PointerSample => ({
            id: e.pointerId,
            pointerType:
                e.pointerType === 'touch' || e.pointerType === 'pen'
                    ? e.pointerType
                    : 'mouse',
            button: e.button,
            client: { x: e.clientX, y: e.clientY },
            shiftKey: e.shiftKey,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            altKey: e.altKey,
            timeStamp: e.timeStamp,
        });
        const down = (e: PointerEvent) => {
            try {
                canvas.setPointerCapture(e.pointerId);
            } catch {
                // Synthetic events can't be captured; the gesture still works
            }
            this.input.down(sample(e));
        };
        const move = (e: PointerEvent) => this.input.move(sample(e));
        const up = (e: PointerEvent) => this.input.up(sample(e));
        const leave = (e: PointerEvent) => this.input.leave(sample(e));
        const cancel = () => this.input.cancel();
        const lost = (e: PointerEvent) => this.input.lostCapture(e.pointerId);
        // The board only records touches while two fingers are down. Keep its
        // record of a one-finger gesture current, so a second finger landing
        // mid-gesture isn't read as a pinch spanning the whole gesture
        const touchMove = (e: TouchEvent) => {
            const machine = this._board.touchInputStateMachine;
            if (!machine || machine.currentState !== 'IDLE') return;
            machine.context.updateTouchPoints(
                [...e.targetTouches].map(t => ({
                    ident: t.identifier,
                    x: t.clientX,
                    y: t.clientY,
                }))
            );
        };
        canvas.addEventListener('pointerdown', down);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointerleave', leave);
        canvas.addEventListener('pointercancel', cancel);
        canvas.addEventListener('lostpointercapture', lost);
        canvas.addEventListener('touchmove', touchMove, { passive: true });
        // Text measured before a web font arrived has the fallback's widths
        const fonts = canvas.ownerDocument.fonts;
        const remeasure = () => {
            this._bounds = new WeakMap();
        };
        fonts?.addEventListener('loadingdone', remeasure);
        this._cleanup.push(() =>
            fonts?.removeEventListener('loadingdone', remeasure)
        );
        const keyDown = (e: KeyboardEvent) => this.handleKey(e);
        view?.addEventListener('keydown', keyDown);
        view?.addEventListener('blur', cancel);
        this._cleanup.push(() => {
            canvas.removeEventListener('pointerdown', down);
            canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerup', up);
            canvas.removeEventListener('pointerleave', leave);
            canvas.removeEventListener('pointercancel', cancel);
            canvas.removeEventListener('lostpointercapture', lost);
            canvas.removeEventListener('touchmove', touchMove);
            view?.removeEventListener('keydown', keyDown);
            view?.removeEventListener('blur', cancel);
        });
        this.applyCursor();
    }
}
