/**
 * How close (in CSS pixels) a hovering pointer must come to the canvas's
 * bottom or right edge to bring back that edge's hidden scroll bar thumb.
 *
 * The thumb sits 2–12 px from the edge (`bottom`/`right: 2`, 10 px thick), so
 * 16 covers the whole thumb plus a 4 px margin.
 */
export const SCROLLBAR_REVEAL_EDGE_PX = 16;

/** The canvas's bounding rectangle, in window (client) coordinates. */
export type ScrollBarRevealRect = {
    left: number;
    top: number;
    right: number;
    bottom: number;
};

/** One flag per scroll bar axis. */
export type ScrollBarAxes = { horizontal: boolean; vertical: boolean };

/**
 * Whether a pointer move is a hover that may reveal a hidden scroll bar: a
 * mouse or pen with no button pressed.
 *
 * Touch has no hover (a touch pan already shows the thumbs), and a move with a
 * button held is a drag on the canvas, which must not flash the thumbs up.
 */
export function isScrollBarRevealHover(event: {
    pointerType: string;
    buttons: number;
}): boolean {
    return (
        (event.pointerType === 'mouse' || event.pointerType === 'pen') &&
        event.buttons === 0
    );
}

/**
 * Which scroll bar edges a pointer is near: the bottom edge for the
 * horizontal thumb, the right edge for the vertical one.
 *
 * A point outside `rect` (edges inclusive) is near neither, and an axis whose
 * `has` flag is false (no thumb on that axis) is never near.
 */
export function scrollBarEdgeProximity(
    rect: ScrollBarRevealRect,
    point: { x: number; y: number },
    has: ScrollBarAxes,
    edgePx: number = SCROLLBAR_REVEAL_EDGE_PX
): ScrollBarAxes {
    const inside =
        point.x >= rect.left &&
        point.x <= rect.right &&
        point.y >= rect.top &&
        point.y <= rect.bottom;
    if (!inside) {
        return { horizontal: false, vertical: false };
    }
    return {
        horizontal: has.horizontal && rect.bottom - point.y <= edgePx,
        vertical: has.vertical && rect.right - point.x <= edgePx,
    };
}
