import { describe, expect, it } from 'bun:test';

import { contentDegrees, resetTarget } from '../src/rotation/compass';

describe('contentDegrees', () => {
    it('counts clockwise from upright', () => {
        expect(contentDegrees(0)).toBe(0);
        // The camera turned 90° anticlockwise, so the content turned clockwise
        expect(contentDegrees((3 * Math.PI) / 2)).toBe(90);
        expect(contentDegrees(Math.PI / 2)).toBe(270);
    });

    it('never says 360', () => {
        expect(contentDegrees(0.001)).toBe(0);
        expect(contentDegrees(2 * Math.PI - 0.001)).toBe(0);
    });
});

describe('resetTarget', () => {
    it('takes the shorter way back', () => {
        expect(resetTarget(0.5)).toBe(0);
        expect(resetTarget(6)).toBe(2 * Math.PI);
    });
});
