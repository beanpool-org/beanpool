import { useEffect } from 'react';
import { Platform, StatusBar } from 'react-native';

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

/**
 * The same for a page that fills an iPhone's whole screen over whatever opened it (a full-screen pop-up, components/PopUpBar.tsx;
 * the crop screen in a see-through one, components/PictureCrop.tsx): while `showing`, the clock follows the look the page is
 * drawn in. Android is left as it was: a pop-up there copies the bar once, as it opens.
 */
export function useFullPageBar(showing: boolean, darkLook: boolean): void {
    useMapStatusBar(Platform.OS === 'ios' && showing, darkLook);
}
