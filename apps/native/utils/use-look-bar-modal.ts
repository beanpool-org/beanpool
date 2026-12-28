import { useEffect, useState } from 'react';
import { Platform, StatusBar } from 'react-native';

/**
 * Status-bar icons for a Modal drawn in the look's own colours (the radius picker, the Pricing Guide), opened over the tabs.
 * An Android Modal copies the screen's light/dark bar once, as it shows, and over the tabs that is white icons: on a light
 * page they could not be read. So the look's bar goes on the stack first and the Modal opens after that flush, as
 * components/LightBarModal.tsx does for dark sheets. Returns what the Modal's `visible` takes.
 *
 * An iPhone's page sheet leaves the clock over the screen behind, so there the bar is left as it is.
 */
export function useLookBarModal(visible: boolean, darkLook: boolean): boolean {
    const [shown, setShown] = useState(false);
    useEffect(() => {
        if (Platform.OS !== 'android' || !visible) {
            setShown(false);
            return;
        }
        let live = true;
        const entry = StatusBar.pushStackEntry({ barStyle: darkLook ? 'light-content' : 'dark-content' });
        queueMicrotask(() => { if (live) setShown(true); });
        return () => {
            live = false;
            StatusBar.popStackEntry(entry);
        };
    }, [visible, darkLook]);
    return Platform.OS === 'android' ? visible && shown : visible;
}
