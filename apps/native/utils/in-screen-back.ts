/**
 * Where Android's Back goes from a page drawn INSIDE a screen: a Settings sub-page, a step inside one, Chat's Message
 * requests. Each answer is what that page's own Back or Cancel button does; null means the page is the screen's first, so
 * Back is the navigator's (the screen the member came from, or out of the app from the first one).
 *
 * The rule (sweep 23 Dec, A2): Back always goes back one step the way the member came, never out of the app from a page that
 * has a Back button of its own. utils/use-in-screen-back.ts hands these to Android while the screen is in front;
 * utils/__tests__/android-back-table.test.ts walks every case. No React Native here, so the rules are read without a phone.
 */

/** Settings' pages (app/(tabs)/settings.tsx `mode`): 'menu' is the list, each other one a page opened from it. */
export type SettingsMode =
    | 'menu' | 'profile' | 'seed' | 'advanced' | 'wipe' | 'notifications' | 'diagnostics' | 'protection' | 'chatMemory' | 'copyProfile';

/** Account Deletion & Sign Out's steps (settings.tsx `wipeType`): the two choices, then the confirmation of one. */
export type WipeStep = 'options' | 'local' | 'purge';

export type SettingsPlace = { mode: SettingsMode; wipeType: WipeStep };

/**
 * One step back inside Settings, as its buttons go: a confirmation ("← Choose Another Option") to the two choices, any
 * other page ("← Back", "Cancel", "← Back to Settings") to the list. The list itself: null.
 */
export function settingsBack(place: SettingsPlace): SettingsPlace | null {
    if (place.mode === 'menu') return null;
    if (place.mode === 'wipe' && place.wipeType !== 'options') return { mode: 'wipe', wipeType: 'options' };
    return { mode: 'menu', wipeType: place.wipeType };
}

/** Chat's Messages (app/(tabs)/chats.tsx `messagesFilter`): every chat, or the Message requests page opened from its row. */
export type ChatMessagesFilter = 'all' | 'requests';

/** One step back in Chat's Messages: Message requests to the chats ("Back to chats"). The chats themselves: null. */
export function chatMessagesBack(filter: ChatMessagesFilter): ChatMessagesFilter | null {
    return filter === 'requests' ? 'all' : null;
}
