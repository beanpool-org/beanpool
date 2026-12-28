import React, { createContext, useContext } from 'react';
import { StatusBar } from 'expo-status-bar';

/**
 * True where the screen is drawn as an iPhone sheet over another: app/_layout.tsx says so for each screen it draws
 * (utils/screen-showing.ts drawnAsSheet). False everywhere else, and on Android, which has no sheets.
 */
export const DrawnAsSheetContext = createContext(false);

/**
 * The status bar of a chat, or of any page an iPhone can draw as a sheet. Opened full screen it follows the drawn theme, like
 * every page. Drawn as a sheet, what is left under the clock is the green header (dimmed) behind: a dark clock there was
 * unreadable in the light look (walk of 1.4.11), so it takes light icons.
 *
 * Every page whose bar goes by the theme uses this one, never a plain StatusBar: nearly any page can be opened over a sheet (by
 * a button there, a link or a notice). status-bar-every-screen.test.ts holds them to it.
 */
export function ChatStatusBar({ dark }: { dark: boolean }) {
    const sheet = useContext(DrawnAsSheetContext);
    return <StatusBar style={sheet || dark ? 'light' : 'dark'} />;
}

/** The light bar app/_layout.tsx adds to whatever is drawn as a sheet: a listing, an event, a profile, and a page pushed over one. */
export function SheetBar() {
    return <StatusBar style="light" />;
}
