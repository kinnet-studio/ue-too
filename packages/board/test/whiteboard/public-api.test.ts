import { describe, expect, it } from 'vitest';

import * as whiteboard from '../../src/whiteboard';

// Everything `@ue-too/board/whiteboard` exports at runtime. Adding to this is
// a feature; removing from it is a breaking change, so internals (tool
// machines, the tool context, the editor machine) stay out.
const PUBLIC = [
    // document
    'COLOR_NAMES',
    'DEFAULT_STYLE',
    'STROKE_WIDTH',
    'strokeWidth',
    'FONT_SIZE',
    'NOTE_SIZE',
    'createId',
    'createSeed',
    'indexBetween',
    'compareShapes',
    'WhiteboardDocument',
    'History',
    'SNAPSHOT_SCHEMA',
    'SNAPSHOT_VERSION',
    'SnapshotError',
    'isShape',
    'parseSnapshot',
    // geometry
    'normalizeBox',
    'unionBoxes',
    'boxContainsBox',
    'boxesOverlap',
    'LINE_HEIGHT',
    'NOTE_PADDING',
    'textFont',
    'textLines',
    'shapeBounds',
    'hitShape',
    'shapesInBox',
    'simplifyPoints',
    'roundPoints',
    'isCorner',
    'smoothSegment',
    'smoothStroke',
    'extendSmoothStroke',
    'insideCapsule',
    'capsuleBox',
    'cutPolyline',
    'PEN_MIN_STEP_PX',
    'PEN_SIMPLIFY_TOLERANCE_PX',
    'PEN_CORNER_ANGLE',
    'PEN_SMOOTH_MIN_SEGMENT_PX',
    'PEN_SMOOTH_TOLERANCE_PX',
    'ERASER_MIN_PIECE_PX',
    'penSmoothOptions',
    // rendering
    'seededRandom',
    'sketchShape',
    'noteTilt',
    'DEFAULT_THEME',
    'ShapePainter',
    'drawSelectionOverlay',
    'drawEraserCursor',
    // editor
    'TOOL_NAMES',
    'PointerInput',
    'DomTextInput',
    'shortcutFor',
    'Editor',
    'DEFAULT_ERASER_WIDTH',
];

describe('@ue-too/board/whiteboard', () => {
    it('exports exactly its public API', () => {
        expect(Object.keys(whiteboard).sort()).toEqual([...PUBLIC].sort());
    });
});
