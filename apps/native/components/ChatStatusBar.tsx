import React, { createContext, useContext } from 'react';
import { StatusBar } from 'expo-status-bar';

/**
 * True where the screen is drawn as an iPhone sheet over another: app/_layout.tsx says so for each screen it draws
 * (utils/screen-showing.ts drawnAsSheet). False everywhere else, and on Android, which has no sheets.
 */
export const DrawnAsSheetContext = createContext(false);

/**
 * A chat page's status bar. Opened full screen it follows the drawn theme, like every page. Opened over a sheet on an
 * iPhone the chat is a sheet too, and what is left under the clock is the green header behind them: a dark clock there
 * was unreadable in the light look (walk of 1.4.11), so it takes light icons.
 */
export function ChatStatusBar({ dark }: { dark: boolean }) {
    const sheet = useContext(DrawnAsSheetContext);
    return <StatusBar style={sheet || dark ? 'light' : 'dark'} />;
}
