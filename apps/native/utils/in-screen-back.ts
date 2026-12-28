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

/**
 * Settings' pages (app/(tabs)/settings.tsx `mode`): 'menu' is the lists (the index, or the section opened from it), each other
 * one a page opened from one of them. 'protection' is
 * "Your way back in"; 'addWords', the form for a phone with no copy of the 12 words, is opened from there.
 */
export type SettingsMode =
    | 'menu' | 'profile' | 'advanced' | 'signOut' | 'delete' | 'notifications' | 'diagnostics' | 'protection' | 'addWords' | 'keyCode' | 'chatMemory' | 'copyProfile';

/**
 * The way out that is open (settings.tsx `signOutStep`): none, the sign-out sheet, the question behind its quiet link, or
 * the delete page. It stays open under "Your way back in" opened from it (the 12 words, a sign-in), so Back from there comes back to it.
 */
export type SignOutStep = 'closed' | 'sheet' | 'question' | 'delete';

/** The sections of Settings that open as a page of rows (the web's lib/settings-sections.ts), in the index's order. 'admin' is a role holder's. */
export const SETTINGS_SECTIONS = ['admin', 'account', 'app', 'signs', 'beanpool', 'legal', 'system', 'leaving'] as const;
export type SettingsSection = typeof SETTINGS_SECTIONS[number];

/** `section`: the one open, or the one the page was opened from; null (or left out) is the index. */
export type SettingsPlace = { mode: SettingsMode; signOutStep: SignOutStep; section?: SettingsSection | null };

/** What is drawn, as one name: a page, else the section open, else the index. */
export type SettingsPart = 'index' | SettingsSection | Exclude<SettingsMode, 'menu'>;
export const settingsPart = (mode: SettingsMode, section: SettingsSection | null): SettingsPart => (mode === 'menu' ? section ?? 'index' : mode);

/**
 * One step back inside Settings, as its buttons go: the add-words form to "Your way back in", the question to the sheet, a page
 * opened from the sheet or the delete page to it, any other page ("← Back", "Cancel", "← Back to Settings") to the section it
 * was opened from, a section to the index. The index itself: null.
 */
export function settingsBack({ mode, signOutStep, section }: SettingsPlace): SettingsPlace | null {
    const list: SettingsPlace = { mode: 'menu', signOutStep: 'closed', section };
    if (mode === 'menu') return section ? { ...list, section: null } : null;
    if (mode === 'addWords') return { mode: 'protection', signOutStep, section };
    if (signOutStep === 'delete') return mode === 'protection' ? { mode: 'delete', signOutStep: 'delete', section } : list;
    const toSheet = mode === 'signOut' ? signOutStep === 'question' : signOutStep !== 'closed';
    return toSheet ? { mode: 'signOut', signOutStep: 'sheet', section } : list;
}

/**
 * The step once `mode` shows: kept on the sheet's or the delete page's own page and on "Your way back in", which both open,
 * with its add-words form; closed by any other, so a sheet left without its Cancel is not where Back goes from the next page
 * (deciding review of #3499).
 */
export function signOutStepOn(mode: SettingsMode, step: SignOutStep): SignOutStep {
    if (mode === 'protection' || mode === 'addWords') return step;
    if (mode === 'delete') return step === 'delete' ? step : 'closed';
    return mode === 'signOut' && step !== 'delete' ? step : 'closed';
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
