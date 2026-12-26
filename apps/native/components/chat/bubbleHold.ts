/**
 * The bubble's press and hold, for what sits inside it. A photo, a voice message, a quoted line and the listing card are
 * touch targets of their own (a tap does their own thing), so a hold on one would never reach the bubble. Each asks here
 * and hands it on as its own long press, so press and hold anywhere on a message opens its menu.
 */
import { createContext, useContext } from 'react';

export const BubbleHold = createContext<((event?: any) => void) | undefined>(undefined);
export const useBubbleHold = () => useContext(BubbleHold);
