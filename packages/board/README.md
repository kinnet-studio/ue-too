<h1 align="center">
    uē-tôo
</h1>
<p align="center">
    pan, zoom, rotate, and more with your html canvas.
</p>

<div align="center">

[![npm version](https://img.shields.io/npm/v/@ue-too/board.svg?style=for-the-badge)](https://www.npmjs.com/package/@ue-too/board)
[![ci tests](https://img.shields.io/github/actions/workflow/status/ue-too/ue-too/ci-test.yml?label=test&style=for-the-badge)](https://github.com/kinnet-studio/ue-too/actions/workflows/ci-test.yml)
[![License](https://img.shields.io/github/license/ue-too/ue-too?style=for-the-badge)](https://github.com/kinnet-studio/ue-too/blob/main/LICENSE.txt)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@ue-too/board?color=success&label=gzipped%20bundle%20size&style=for-the-badge)](https://bundlephobia.com/package/@ue-too/board)

</div>

<p align="center">
  <a href="#examples">Examples</a> •
  <a href="#quick-coding-demo">Quick Coding Demo</a> •
  <a href="https://ue-too.dev/board/">Documentation</a> •
  <a href="#installation-and-usage">Install</a> •
  <a href="#key-features">Key Features</a> •
  <a href="#quick-start-html-canvas">Quick Start</a> •
  <a href="#development">Development</a> •
  <a href="#under-the-hood">Basic API Overview</a>
</p>

![small-demo](https://examples.ue-too.dev/assets/doc-media/small-demo-with-cursor.gif)

<p align="center">
    A demonstration of uē-tôo's core functionality.
</p>

> Note: This library is under active development. Some APIs may change in future releases.

## Overview

### What This Library Provides

- Transforms HTML canvas into a near-infinite canvas with panning, zooming, and rotation capabilities
- Provides utility functions that simplify the complex mathematics required for infinite canvas operations
- Compatible with multiple canvas frameworks (vanilla, Pixi.js, Fabric.js, Konva) as the underlying mathematical principles remain consistent
- Serves as a foundation library for building your own infinite canvas applications
- Accomplishes the same goal as pixi-viewport but without pixi.js dependency

### What This Library Is Not

- A complete drawing application like Excalidraw or tldraw. The optional [`@ue-too/board/whiteboard`](#whiteboard) entry adds sketchy drawing tools on top of the board, but no user interface: your app draws its own toolbar
- A full-featured package with built-in user interfaces

## Examples

A live website containing the examples is available [here](https://examples.ue-too.dev/).

You can also pan, zoom and edit live examples right in the docs: [Live examples](https://ue-too.dev/board/live-examples).

This monorepo includes comprehensive examples demonstrating various packages and integrations:

### Core Examples

- [**Base Example**](https://examples.ue-too.dev/base/) - Basic canvas viewport with pan, zoom, and rotate
- [**Attach / Detach Example**](https://examples.ue-too.dev/attach-detach/) - Dynamically attach and detach a canvas from the board
- [**Navigation Example**](https://examples.ue-too.dev/navigation/) - Keyboard-driven camera panning via `panByViewPort()`
- [**Rotation Example**](https://examples.ue-too.dev/rotation/) - Rotate the canvas with Alt/Option + scroll or a two-finger twist
- [**Ruler Example**](https://examples.ue-too.dev/ruler/) - Measurement ruler overlay that updates with pan and zoom
- [**Camera Animation**](https://examples.ue-too.dev/camera-animation/) - Click to fly the camera anywhere, or back to the start, along a smooth zoom-and-pan path
- [**Image Example**](https://examples.ue-too.dev/image-example/) - Upload and display an image on the pannable canvas
- [**SVG Example**](https://examples.ue-too.dev/svg/) - Board camera system applied to SVG elements
- [**Whiteboard**](https://examples.ue-too.dev/whiteboard/) - Shapes, arrows, pen strokes, text and sticky notes with `@ue-too/board/whiteboard`

### Framework Integrations

- [**PixiJS Integration**](https://examples.ue-too.dev/pixi-integration/) - Full-screen PixiJS canvas with board camera controls
- [**Konva Integration**](https://examples.ue-too.dev/konva-integration/) - Konva.js stage synchronized with board camera transforms
- [**Fabric Integration**](https://examples.ue-too.dev/fabric-integration/) - Fabric.js with toggleable movement/selection modes

## Documentation

The documentation is available [here](https://ue-too.dev/board/).

## Installation and Usage

### Installation

```bash
npm install @ue-too/board
```

```javascript
import { Board } from '@ue-too/board';
```

## Key Features

- Modularity: Use only the components you need (details in the [Under the Hood](#under-the-hood) section)
- Comprehensive input support: touch, trackpad (macOS), keyboard, and mouse, with customizable behavior
- Framework-agnostic: Works with HTML and JavaScript, and can be integrated with frontend frameworks/libraries
- Multi-framework compatibility: Works with pixi.js, fabric.js, Konva, and vanilla HTML canvas
- Smooth camera flights: `createZoomPanPath()` gives the path between two views that zooms out, glides across, and zooms back in (Van Wijk & Nuij), ready to drive with any animation loop

## Quick Start (HTML Canvas)

This example is based on the MDN documentation for the [Canvas API](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API). (turning the MDN example into an infinite canvas)

HTML:

```html
<canvas id="graph"></canvas>
```

```javascript
import { Board } from '@ue-too/board';

const canvas = document.getElementById('graph');

const board = new Board(canvas);

function draw(timestamp) {
    // step the board
    board.step(timestamp);

    // add the rectangle back to the canvas, the drawing steps is the same as the MDN example but we're using the context from the board instance.
    board.context.fillStyle = 'green';
    board.context.fillRect(10, 10, 150, 100);

    // request the next frame
    requestAnimationFrame(draw);
}

// call the draw function every frame
requestAnimationFrame(draw);
```

### Stackblitz Example to try out the library

[Stackblitz example link](https://stackblitz.com/edit/vitejs-vite-jpxrtxzg?file=index.html): This example demonstrates the basic functionality shown in the [Quick Start (HTML Canvas)](#quick-start-html-canvas) section.

### Default Input Controls

A board starts set up for a keyboard + mouse. Mouse and trackpad scrolling look alike to the browser, so the board doesn't guess: give your users a way to pick their device and call `setInputMode` with their choice.

```ts
const board = new Board(canvas);
board.setInputMode('trackpad'); // or 'kmt' (keyboard + mouse, the default)
```

Pan:

- Keyboard + mouse: Drag while holding spacebar or use scroll wheel button
- Trackpad: Two-finger swipe
- Touch: Two-finger swipe

Zoom:

- Keyboard + mouse: Scroll wheel (Ctrl + scroll wheel also works)
- Trackpad: Two-finger pinch
- Touch: Two-finger pinch

`board.toggleInputMode()` flips between the two modes and `board.inputMode` reads the current one. To fall back to the old automatic behavior, call `board.enableAutoInputMode()`: the scroll wheel pans until the user middle-clicks, which switches to keyboard + mouse.

By default a single finger does nothing, so taps and drags stay free for your app's own UI. To pan with one finger and pinch-zoom with two, as in a map app, swap in the built-in one-finger-pan touch machine:

```ts
import { Board, createOneFingerPanTouchInputStateMachine } from '@ue-too/board';

const board = new Board(canvas);
board.setTouchInputStateMachine(createOneFingerPanTouchInputStateMachine);
```

To tweak it further, build your own variant with `expandOneFingerPanTouchInputStateMachine` and pass a function that builds it to `setTouchInputStateMachine`.

Nothing rotates the canvas by default. To let your users rotate it, swap in the built-in rotatable machines, both or just one:

```ts
import {
    Board,
    createRotatableKmtInputStateMachine,
    createRotatableTouchInputStateMachine,
} from '@ue-too/board';

const board = new Board(canvas);
// Alt/Option + scroll rotates around the pointer
board.setKmtInputStateMachine(createRotatableKmtInputStateMachine);
// Twisting two fingers rotates; they still pan and zoom
board.setTouchInputStateMachine(createRotatableTouchInputStateMachine);
```

If you write your own mouse parser, send `scrollWithAlt` for Alt/Option + scroll. The Pixi, Konva and Fabric integrations' parsers don't do this yet.

The board has one touch machine at a time, so choose between the two-finger twist and one-finger pan. The [rotation example](https://examples.ue-too.dev/rotation/) shows both gestures, with a compass that turns the canvas back.

### A Few Things to Note

- All drawing operations should be performed in the `requestAnimationFrame` callback after the `step` function of the `Board` class instance is called, the `step` function clears the canvas.
- The `Board` class is designed for minimal setup but offers less flexibility
- For more customization, refer to the [Under the Hood](#under-the-hood) section

The `Board` class handles:

- Input event interpretation
- Automatic camera zoom boundary adjustments
- And more...

All components and utility functions are accessible, allowing you to create your own board implementation without using the `requestAnimationFrame` callback method.

For detailed camera control information, refer to the [Board Camera](https://github.com/kinnet-studio/ue-too/tree/main/packages/board/src/camera) section.

## Whiteboard

`@ue-too/board/whiteboard` is a whiteboard editor in the spirit of Excalidraw and tldraw, built on the board: rectangles, ellipses, arrows, lines, pen strokes, text and sticky notes, drawn in a hand-drawn style, with select, move, resize, an eraser and undo. It is a separate entry point, so apps that only use the board don't load any of it.

```ts
import { Board } from '@ue-too/board';
import { Editor, WhiteboardDocument } from '@ue-too/board/whiteboard';

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const board = new Board(canvas);

function loadDrawing(): WhiteboardDocument {
    try {
        const saved = localStorage.getItem('drawing');
        if (saved) return WhiteboardDocument.fromSnapshot(JSON.parse(saved));
    } catch {
        // Unreadable, or saved by a newer version: start fresh. The old value
        // stays stored until the first edit is saved over it
    }
    return new WhiteboardDocument();
}

const editor = new Editor({ board, canvas, document: loadDrawing() });
editor.setTool('pen'); // or a toolbar calling setTool, setStyle, undo, redo, clear
editor.subscribe(state => console.log(state.tool, state.canUndo));

// Save a moment after the drawing last changed, not on every pointer move
let saveTimer: ReturnType<typeof setTimeout> | undefined;
editor.document.subscribe(() => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        try {
            localStorage.setItem(
                'drawing',
                JSON.stringify(editor.document.toSnapshot())
            );
        } catch {
            // Storage is full or blocked; the board keeps working
        }
    }, 400);
});

function frame(timestamp: number) {
    board.step(timestamp);
    if (board.context) editor.draw(board.context); // after your own background
    requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
```

- **Tools**: hand, select, rectangle, ellipse, arrow, line, pen, text, sticky note and eraser, with keyboard shortcuts (H V R O A L P T N E, Delete, Escape, Ctrl/Cmd + Z). Each tool is a `@ue-too/being` state machine. The board's own gestures keep working: scroll to zoom, Space + drag or middle-drag to pan, two fingers to pinch and pan.
- **The pen** filters small jitters in closely spaced samples as you draw. Fast curves stay round and sharp corners (the point of a Z, a zigzag) stay sharp. The stored points are the smooth stroke, so it doesn't change shape when the pen lifts and the eraser cuts exactly where the ink is.
- **Rounded joins** are optional. Set `penSmoothing: 'classic'` in the editor options for the example's Catmull–Rom filter or call `editor.setPenSmoothing('perfect-freehand')` for Perfect Draw. Both modes round the centerline with quadratic Bézier curves and keep a constant width. The toolbar reads `state.penSmoothing`. Changes apply on the next pen down and leave saved points, erasing and undo intact. Pass `undefined` to restore the default sharp corners.
- **Stroke width**: shapes draw at the width their size gives (small, medium, large), or at a style's own `width` in world units. `editor.setStyle({ width })` sets it for the next pen stroke (other new shapes keep their size's width) and for the selected shapes, for a slider say; `strokeWidth(style)` gives the width a style draws at. Picking a size takes a selected shape's own width away.
- **The eraser** cuts pen strokes like a real eraser: dragging sweeps a band of adjustable width (the `eraserWidth` option and `setEraserWidth`, in screen pixels), and every pen stroke it passes over is cut where the band touches its ink, live while you drag; the whole drag is one undo step. Other shapes are never erased: delete them with Select + Delete.
- **The document** is a set of plain JSON records with a stream of changes (`subscribe`), batched with `transact`, so saving, and later syncing between people, listen in one place. `applyRemote` applies another client's changes, which undo never takes back.
- **Things under the drawing**: the `background` option lets clicks with the hand and select tools reach things your app draws beneath the shapes, and `ownsPointer` keeps presses on your own screen-space controls away from the tools.
- **Fonts and colours**: shapes store colour names (`ink`, `red`, `blue`, `green`, `orange`); `setTheme` maps them to CSS colours, for a dark theme say. Text and notes use the `fonts.hand` family (Caveat by default); load it in your app, for example from `@fontsource/caveat`.

The whiteboard reaches the board only through the `@ue-too/board` package name, and is headed for a package of its own.

## Development

> This section is for working directly with the library's source code. If you're using the library and need to customize component behavior, skip to the [Under the Hood](#under-the-hood) section.

> Currently not ready for contribution. If you have any suggestions or ideas, please let me know by creating an issue.

Please refer to the [README](https://github.com/kinnet-studio/ue-too/) in the root directory for the overall development setup.

1. This package is within a monorepo, and is managed by nx and bun. I am not super familiar with nx or monorepo; this is kind of an experiment and a learning experience for me as well. (if you have any suggestions on how to improve the setup, please let me know!)
2. Bundling the package is done through rollup and testing through bun test.

## Under the Hood

ue-too consists of 3 core components:

- `Board Camera (viewport)`: This is the core of the cores xD; It's the class that holds the information about the viewport.
- `Camera Input Multiplexer`: This is the part that determines which kind of input should be passed through based on the current condition. This is to support multiple input methods. For example, user input would take precedence over the transition animation input and so on.
- `User Input Interpretation`: This is the part that handles the user input events from the canvas element (pointer, keyboard, touch, etc.), and based on the events determine what the user intentions are.

To see detail of each component navigate to the respective readme in the subdirectories.

- [Board Camera](https://github.com/kinnet-studio/ue-too/tree/main/packages/board/src/camera)
- [Camera Mux](https://github.com/kinnet-studio/ue-too/tree/main/packages/board/src/camera/camera-mux)
- [User Input Interpreter](https://github.com/kinnet-studio/ue-too/tree/main/packages/board/src/input-interpretation)

It's recommended to start with the [Board Camera](https://github.com/kinnet-studio/ue-too/tree/main/packages/board/src/camera) since the other parts are built on top of it.

Below is a diagram showing the data flow from user input to camera updates.

```mermaid
flowchart TB
    subgraph Input ["Input Layer"]
        CE["🖼️ Canvas Element"]
        CDP["📐 Canvas Proxy"]
        CEP["🎯 Event Parsers<br/><small>KMT + Touch</small>"]
    end

    subgraph Interpretation ["Input Interpretation"]
        ISM["🔄 Input State Machine<br/><small>interprets user intent</small>"]
        IT["📋 Input Tracker<br/><small>cursor position, canvas info</small>"]
    end

    subgraph Orchestration ["Input Orchestration"]
        IO["🎛️ Input Orchestrator<br/><small>central routing hub</small>"]
    end

    subgraph Publishing ["Raw Input Publishing"]
        RIP["📡 Raw Input Publisher"]
        RIO["👂 User Callbacks<br/><small>onInput handlers</small>"]
    end

    subgraph CameraControl ["Camera Control"]
        CM["🚦 Camera Mux<br/><small>permission control</small>"]
        OCIS["🎬 Other Input Sources<br/><small>animations, programmatic</small>"]
        CR["🎮 Camera Rig<br/><small>restrictions & clamping</small>"]
    end

    subgraph Camera ["Camera"]
        OC["📷 Observable Camera"]
        ACMO["👂 Camera Observers<br/><small>on handlers</small>"]
    end

    %% Canvas setup
    CDP -.->|"tracks dimensions"| CE
    CE -->|"DOM events"| CEP
    CDP -->|"canvas info"| IT

    %% Input interpretation
    CEP -->|"state machine events"| ISM
    ISM <-->|"read/update context"| IT
    ISM -->|"pan, zoom, rotate"| IO

    %% Orchestrator routing (parallel paths)
    IO -->|"always publish"| RIP
    RIP --> RIO
    IO -->|"ask permission"| CM

    %% Camera Mux
    OCIS -->|"request input"| CM
    CM -->|"allowPassThrough?"| IO

    %% Camera execution
    IO -->|"if allowed"| CR
    CR --> OC
    OC --> ACMO
```

**Key concepts:**

- **Event Parsers**: Register listeners on canvas (should work with vanilla out of the box, pixi.js, fabric.js, konva with some modifications)
- **Input State Machine**: Interprets raw events into camera intents (pan/zoom/rotate)
- **Input Orchestrator**: Routes outputs in parallel — always publishes raw input, and asks CameraMux for permission to pass through the input to the camera rig.
- **Camera Mux**: Controls input priority (e.g., user input can cancel animations). Returns `{allowPassThrough: true/false}`
- **Camera Rig**: Applies movement restrictions and clamping before updating camera
- **Observable Camera**: Final camera state with change observers
