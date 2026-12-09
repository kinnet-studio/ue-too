import {
    SCROLLBAR_REVEAL_EDGE_PX,
    isScrollBarRevealHover,
    scrollBarEdgeProximity,
} from '../src/components/canvas/scrollbar-reveal';

const rect = { left: 0, top: 0, right: 1200, bottom: 800 };
const both = { horizontal: true, vertical: true };
const neither = { horizontal: false, vertical: false };

describe('isScrollBarRevealHover', () => {
    it('accepts a hovering mouse or pen', () => {
        expect(
            isScrollBarRevealHover({ pointerType: 'mouse', buttons: 0 })
        ).toBe(true);
        expect(isScrollBarRevealHover({ pointerType: 'pen', buttons: 0 })).toBe(
            true
        );
    });

    it('rejects touch and any held button', () => {
        expect(
            isScrollBarRevealHover({ pointerType: 'touch', buttons: 0 })
        ).toBe(false);
        expect(
            isScrollBarRevealHover({ pointerType: 'mouse', buttons: 1 })
        ).toBe(false);
        expect(isScrollBarRevealHover({ pointerType: 'pen', buttons: 1 })).toBe(
            false
        );
        expect(
            isScrollBarRevealHover({ pointerType: 'mouse', buttons: 4 })
        ).toBe(false);
    });
});

describe('scrollBarEdgeProximity', () => {
    it('uses a 16 px band', () => {
        expect(SCROLLBAR_REVEAL_EDGE_PX).toBe(16);
    });

    it('bottom edge band is inclusive at 16 px', () => {
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 784 }, both)).toEqual({
            horizontal: true,
            vertical: false,
        });
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 783 }, both)).toEqual(
            neither
        );
    });

    it('right edge band is inclusive at 16 px', () => {
        expect(scrollBarEdgeProximity(rect, { x: 1184, y: 400 }, both)).toEqual(
            {
                horizontal: false,
                vertical: true,
            }
        );
        expect(scrollBarEdgeProximity(rect, { x: 1183, y: 400 }, both)).toEqual(
            neither
        );
    });

    it('the corner is near both', () => {
        expect(scrollBarEdgeProximity(rect, { x: 1199, y: 799 }, both)).toEqual(
            both
        );
    });

    it('a point outside the rect is near neither', () => {
        expect(scrollBarEdgeProximity(rect, { x: 600, y: 801 }, both)).toEqual(
            neither
        );
        expect(scrollBarEdgeProximity(rect, { x: -1, y: 795 }, both)).toEqual(
            neither
        );
        expect(scrollBarEdgeProximity(rect, { x: 1201, y: 400 }, both)).toEqual(
            neither
        );
    });

    it('follows an offset rect, not the window', () => {
        const offset = { left: 100, top: 50, right: 1300, bottom: 850 };
        expect(
            scrollBarEdgeProximity(offset, { x: 700, y: 845 }, both).horizontal
        ).toBe(true);
        expect(
            scrollBarEdgeProximity(offset, { x: 700, y: 795 }, both).horizontal
        ).toBe(false);
        expect(
            scrollBarEdgeProximity(offset, { x: 50, y: 845 }, both).horizontal
        ).toBe(false);
    });

    it('an axis without a thumb is never near', () => {
        expect(
            scrollBarEdgeProximity(
                rect,
                { x: 1190, y: 795 },
                { horizontal: false, vertical: true }
            )
        ).toEqual({ horizontal: false, vertical: true });
    });

    it('takes a custom band', () => {
        expect(
            scrollBarEdgeProximity(rect, { x: 600, y: 796 }, both, 4).horizontal
        ).toBe(true);
        expect(
            scrollBarEdgeProximity(rect, { x: 600, y: 795 }, both, 4).horizontal
        ).toBe(false);
    });
});
