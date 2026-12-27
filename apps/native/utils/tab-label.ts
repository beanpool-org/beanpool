/**
 * The size of a main tab's name: by the room the screen gives it, never by the phone's text setting (DESIGN-looks-colour-roles
 * §5.2). The tab's width over 4.9, between 11 and 13: 11 on a 320 dp phone, 12 at 360, 13 from about 385.
 * "Commons" in bold fits its tab at exactly that (measured on the emulator), so English is never shrunk; a longer word in
 * another language may shrink by 15 % at most (tab-bar-words-render.test.ts holds every catalog's to it).
 */
export const TAB_LABEL_MIN = 11;
export const TAB_LABEL_MAX = 13;
export const TAB_LABEL_PER_WIDTH = 4.9;
export const TAB_LABEL_MIN_SCALE = 0.85;

export function tabLabelSize(screenWidth: number, tabs: number): number {
    return Math.min(TAB_LABEL_MAX, Math.max(TAB_LABEL_MIN, screenWidth / tabs / TAB_LABEL_PER_WIDTH));
}
