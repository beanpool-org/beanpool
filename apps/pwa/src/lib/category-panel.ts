/**
 * The least an open panel of category tiles keeps when the window is very short (a phone on its side), in px. Both web
 * pickers use it: the Market's (components/CategoryPickerModal.tsx, where the page scrolls) and the map's (pages/MapPage.tsx,
 * which does not scroll, so there it also stops at the window's foot).
 */
export const PANEL_MIN_PX = 168;
