/**
 * "Small", as the phone tests for it everywhere (DESIGN-market-small-screens-2612 §2): the width divided by the text size
 * (capped at the app's 1.3x) is under 360. The floor is 320 dp with 1.3x text.
 */
export function isSmallScreen(width: number, fontScale: number): boolean {
    return width / Math.min(fontScale, 1.3) < 360;
}
