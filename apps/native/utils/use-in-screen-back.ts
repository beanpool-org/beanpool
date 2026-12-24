import { useCallback, useRef } from 'react';
import { BackHandler } from 'react-native';
import { useFocusEffect } from 'expo-router';

/**
 * Android's Back for a page drawn inside a screen (utils/in-screen-back.ts has the rules): while the screen is in front and
 * `back` is given, Back calls it and goes no further; with `back` null, Back is the navigator's.
 *
 * Only while the screen is in front: a tab stays mounted under the other tabs and under every screen opened over them, so a
 * listener kept while it is hidden would answer Back for whatever the member is looking at. React Native asks the newest
 * listener first, so this one is asked before the navigator's own, which goes back a screen.
 */
export function useInScreenBack(back: (() => void) | null): void {
    const latest = useRef(back);
    latest.current = back;
    const open = back !== null;
    useFocusEffect(useCallback(() => {
        if (!open) return undefined;
        const sub = BackHandler.addEventListener('hardwareBackPress', () => {
            const go = latest.current;
            if (!go) return false;
            go();
            return true;
        });
        return () => sub.remove();
    }, [open]));
}
