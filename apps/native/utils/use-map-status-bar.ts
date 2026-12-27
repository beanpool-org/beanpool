import { useEffect } from 'react';
import { StatusBar } from 'react-native';

/**
 * The status bar's icons while a map fills a screen that sits over the tabs (app/new-listing.tsx's pin drop). That screen
 * is see-through, so the tabs' light icons, made for their dark header, stayed on the map: unreadable on the pale map of
 * the light look (walk of 1.4.11). While `showing`, the icons follow the map's own look; the entry is the newest on React
 * Native's stack, so it wins, and it is taken off again as the map closes.
 */
export function useMapStatusBar(showing: boolean, darkMap: boolean): void {
    useEffect(() => {
        if (!showing) return;
        const entry = StatusBar.pushStackEntry({ barStyle: darkMap ? 'light-content' : 'dark-content' });
        return () => { StatusBar.popStackEntry(entry); };
    }, [showing, darkMap]);
}
