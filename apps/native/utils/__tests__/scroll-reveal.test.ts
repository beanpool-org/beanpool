/** Where a form scrolls when a row at its end opens its choices (utils/scroll-caret-visible.ts scrollTargetToReveal). */
import { describe, expect, it } from 'vitest';
import { scrollTargetToReveal } from '../scroll-caret-visible';

const at = (o: Partial<Parameters<typeof scrollTargetToReveal>[0]>) => scrollTargetToReveal({ scrollY: 100, viewportHeight: 400, top: 440, height: 200, gap: 12, ...o });

describe('scrollTargetToReveal', () => {
    it('brings the end of a block that runs under the form\'s foot up to it', () => { expect(at({})).toBe(252); });
    it('leaves a block that is all in view', () => { expect(at({ top: 200, height: 100 })).toBeNull(); });
    it('never scrolls a block taller than the view past its own top', () => { expect(at({ height: 900 })).toBe(440); });
    it('never scrolls back up', () => { expect(at({ scrollY: 500, height: 900 })).toBeNull(); });
    it('does nothing before the view is measured', () => { expect(at({ viewportHeight: 0 })).toBeNull(); });
});
