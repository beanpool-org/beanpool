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
 */
export function ChatStatusBar({ dark }: { dark: boolean }) {
    const sheet = useContext(DrawnAsSheetContext);
    return <StatusBar style={sheet || dark ? 'light' : 'dark'} />;
}

/** The light bar app/_layout.tsx adds to a sheet itself (a listing, an event, a profile), most of which set no bar of their own. */
export function SheetBar() {
    return <StatusBar style="light" />;
}
