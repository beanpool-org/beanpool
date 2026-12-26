/**
 * Where Android's Back goes from a page drawn INSIDE a screen: a Settings sub-page, a step inside one, Chat's Message
 * requests. Each answer is what that page's own Back or Cancel button does; null means the page is the screen's first, so
 * Back is the navigator's (the screen the member came from, or out of the app from the first one).
 *
 * The rule (sweep 23 Dec, A2): Back always goes back one step the way the member came, never out of the app from a page that
 * has a Back button of its own. utils/use-in-screen-back.ts hands these to Android while the screen is in front;
 * utils/__tests__/android-back-table.test.ts walks every case. No React Native here, so the rules are read without a phone.
 */
import type { ChatSide } from '@beanpool/core';
import type { TalkView } from './talk-views';

/** Settings' pages (app/(tabs)/settings.tsx `mode`): 'menu' is the list, each other one a page opened from it. */
export type SettingsMode =
    | 'menu' | 'profile' | 'seed' | 'advanced' | 'signOut' | 'delete' | 'notifications' | 'diagnostics' | 'protection' | 'chatMemory' | 'copyProfile';

/**
 * The sign-out sheet (settings.tsx `signOutStep`): not open, the sheet, or the question behind its quiet link. It stays open
 * under a page opened from it (the 12 words, a sign-in), so Back from there comes back to it.
 */
export type SignOutStep = 'closed' | 'sheet' | 'question';

export type SettingsPlace = { mode: SettingsMode; signOutStep: SignOutStep };

/**
 * One step back inside Settings, as its buttons go: the question to the sheet, the sheet to the list, a page opened from the
 * sheet to the sheet, any other page ("← Back", "Cancel", "← Back to Settings") to the list. The list itself: null.
 */
export function settingsBack({ mode, signOutStep }: SettingsPlace): SettingsPlace | null {
    if (mode === 'menu') return null;
    const toSheet = mode === 'signOut' ? signOutStep === 'question' : signOutStep !== 'closed';
    return toSheet ? { mode: 'signOut', signOutStep: 'sheet' } : { mode: 'menu', signOutStep: 'closed' };
}

/**
 * The sign-out step once `mode` shows: kept on the sheet's own page and the two it opens (the 12 words, a sign-in), closed by
 * any other. The profile card is drawn above every page, so its Edit or photo leaves the sheet without its Cancel: left open,
 * Back from the next page went to the sheet and not to the list (deciding review of #3499).
 */
export function signOutStepOn(mode: SettingsMode, step: SignOutStep): SignOutStep {
    return mode === 'signOut' || mode === 'seed' || mode === 'protection' ? step : 'closed';
}

/** Chat's Messages (app/(tabs)/chats.tsx `messagesFilter`): every chat, or the Message requests page opened from its row. */
export type ChatMessagesFilter = 'all' | 'requests';

/**
 * What Chat is showing (app/(tabs)/chats.tsx): the side drawn (Chats or Forum, core chatSideShown), the pane picked on the
 * Chats side (Messages · Groups · People), Messages' filter, and whether there are requests to draw (`requestsHere`).
 */
export type ChatPlace = { side: ChatSide; talkView: TalkView; filter: ChatMessagesFilter; requestsKept: boolean };

/**
 * Whether Message requests is on screen: only on the Chats side under Messages, opened from its row, with requests to draw
 * (until they are read the chats list is drawn in its place). The Forum side and the Groups and People panes are drawn
 * instead of Messages under the same two switches, and leave the filter as it was, so Messages shows the requests again when
 * it is picked; while one of them shows, Message requests is not on screen and its Back is not asked (#3455 review).
 */
export function chatRequestsShown(place: ChatPlace): boolean {
    return place.side === 'chats' && place.talkView === 'messages' && place.filter === 'requests' && place.requestsKept;
}

/** One step back in Chat: Message requests, while it shows, to the chats ("Back to chats"). Anything else: null (the tabs'). */
export function chatMessagesBack(place: ChatPlace): ChatMessagesFilter | null {
    return chatRequestsShown(place) ? 'all' : null;
}
