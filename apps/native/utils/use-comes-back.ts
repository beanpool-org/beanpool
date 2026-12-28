/**
 * For a tab that opens at its first page every way but one: Back from a screen opened from inside it comes back to where that was
 * (Settings' sections, app/(tabs)/settings.tsx). A focus doesn't say how the tab was reached; two things do (utils/root-stack.ts):
 * - `openTab` says each tab it opens (an alert's Review, a tapped notice, a button on a screen over the tabs): this one, which gets
 *   no focus when it is already in front, or another, which closes the screen opened from here, so Back is no longer from that;
 * - a move between the tabs (the header's cog, Home's cards) adds a step to their Back list, which only Back takes off.
 */
import { useEffect, useRef, useState } from 'react';
import { onTabOpened, tabSteps } from './root-stack';

/** `tab`: its path (root-stack.ts TAB_PATHS). `Place`: what the tab wants to know of where it was left. */
export function useComesBack<Place>(tab: string) {
    const left = useRef<{ at: Place; steps: number | null } | null>(null);
    const [opened, setOpened] = useState(0);
    useEffect(() => onTabOpened((to) => {
        // Left by way of another tab (The Pulse), at more steps now: that tab is still there for Back to go through.
        if (to === tab || left.current?.steps === tabSteps()) left.current = null;
        if (to === tab) setOpened((n) => n + 1);
    }), [tab]);
    return {
        /** A new number each time the tab is opened anew. Among the deps of what the tab does on focus, that is done in front too. */
        opened,
        /** As something inside the tab opens a screen: Back from there is to come back to `at`. */
        leftAt: (at: Place) => { left.current = { at, steps: tabSteps() }; },
        /** On focus: where the tab was left, if Back brought the member here from the screen opened there; null any other way. Asked once. */
        cameBackTo: (): Place | null => {
            const was = left.current;
            left.current = null;
            return was && was.steps === tabSteps() ? was.at : null;
        },
        /** The member moved on inside the tab: what was opened there is done with. */
        forget: () => { left.current = null; },
    };
}
