import * as Device from 'expo-device';
import { Platform, AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { Notification, NotificationResponse } from 'expo-notifications';
import { loadIdentity, KEY_ITEM_OPTIONS } from '../utils/identity';
import { markAlertsOn } from '../utils/push-alerts-off';
import { communityAddress, registerAccountForPush, registerAfterKnock as registerAfterKnockAt, registerWhereMissing, retryDueRegistrations } from '../utils/push-registrations';
import { checkWhileOpen, followTap, verifiedNotice, type IncomingNotice } from '../utils/push-notice-check';
import { openNoticeIn } from '../utils/push-notice-switch';
import { countNotice, watchNoticeCounts } from '../utils/notice-counts';
import { keepsOtherCommunities, noticesAfterSync, roundWhileOpen, showUnreadSum, type PhoneNotices } from '../utils/other-communities-unread';
import type { LocalNotice } from '../utils/sync-notices';
import { setNotificationChannels, type ChannelMaker } from '../utils/notification-channels';
import { onCommunitySwitched } from '../utils/community-switch';
import { PUSH_TOKEN_STORE_KEY } from '../utils/storage-keys';
import { toolReminderRoute } from '../tools/reminders';
import { emitAppEvent, PUSH_RECEIVED_EVENT } from '../utils/app-events';
import { openPlace } from '../utils/open-tab';

const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
let Notifications: typeof import('expo-notifications') | null = null;

/** A notification as utils/push-notice-check.ts reads it: a push the phone's push service delivered has trigger `push`. */
function incoming(notification: Notification): IncomingNotice {
    const { identifier, content, trigger } = notification.request;
    return {
        identifier,
        remote: (trigger as { type?: unknown } | null)?.type === 'push',
        title: content.title ?? null,
        body: content.body ?? null,
        data: content.data,
    };
}

/**
 * A notice its own community signed for this account, counted for that community unless it is the one in use (the
 * numbers on the BeanPool sheet's rows: utils/notice-counts.ts), and returned, checked; null for any other. Checked on the
 * phone; nothing is asked of any community. Never throws.
 */
async function countForItsCommunity(n: IncomingNotice, recipient: string | null): Promise<Awaited<ReturnType<typeof verifiedNotice>>> {
    const notice = await verifiedNotice(n, { storage: AsyncStorage, recipient });
    if (notice) await countNotice(AsyncStorage, notice.community, notice.id);
    return notice;
}

/**
 * The notices waiting in the phone's notification list, counted for their communities: pushes that came while the app was
 * closed, which no app code saw. Never throws.
 */
async function countWaitingNotices(): Promise<void> {
    if (!Notifications) return;
    try {
        const waiting = await Notifications.getPresentedNotificationsAsync();
        const recipient = (await loadIdentity().catch(() => null))?.publicKey ?? null;
        for (const n of waiting) await countForItsCommunity(incoming(n), recipient);
        await showBadgeSum();
    } catch (e) {
        console.warn('[Push] Could not count the notices waiting on the phone', e);
    }
}

/** Post a notice on this phone, now: one shown in a push's place, or the sync's (utils/sync-notices.ts). */
async function postLocalNotice(notice: LocalNotice): Promise<void> {
    if (!Notifications) return;
    await Notifications.scheduleNotificationAsync({ content: { title: notice.title, body: notice.body, data: notice.data }, trigger: null });
}

/** What the rounds that ask the other communities need of the phone (utils/other-communities-unread.ts). Never asks for permission. */
const phoneNotices: PhoneNotices = {
    mayNotify: async () => (await Notifications?.getPermissionsAsync())?.status === 'granted',
    post: postLocalNotice,
    setBadge: async (count) => Notifications?.setBadgeCountAsync(count),
};

/**
 * The app-icon badge set to the sum over the phone's communities, from what it already knows, while the app is open (utils/
 * other-communities-unread.ts): the community in use isn't in that sum, so never while it's closed, when iOS can start it in
 * the background with the root layout running, and the sync's round sets the badge. Nothing on a phone with one community.
 * Never throws.
 */
export async function showBadgeSum(): Promise<void> {
    if (AppState.currentState !== 'active') return;
    await showUnreadSum(AsyncStorage, phoneNotices.setBadge);
}

/**
 * A round of the phone's other communities, as the app opens or comes back and with the 5-minute sync (app/_layout.tsx): at
 * most six are asked for their unread counts, at most every 5 minutes. Only while the app is open, as {@link showBadgeSum}:
 * the background sync has its own ({@link postNoticesAfterSync}). Never asks for permission. Never throws.
 */
export async function askOtherCommunitiesNow(): Promise<void> {
    if (AppState.currentState !== 'active') return;
    try {
        const me = await loadIdentity();
        // Each answer's number of the member's locked contacts copy there (utils/contacts-sync.ts): no request of its own.
        const heard = (community: string, body: unknown) => {
            void import('../utils/contacts-sync').then(({ contactsHeard }) => contactsHeard(me, community, body, true)).catch(() => {});
            // Across mail waiting there (slice S4, `mail`): that community's mailbox is fetched now, into its own file. None
            // waiting: nothing is kept of it (utils/outside-chat-live.ts roundWhereMailWaits).
            void import('../utils/outside-chat-live').then(({ roundWhereMailWaits }) => roundWhereMailWaits(community, body)).catch(() => {});
        };
        await roundWhileOpen(AsyncStorage, me, phoneNotices, heard);
    } catch (e) {
        console.warn('[Notices] The other communities were not asked', e);
    }
}

if (!isExpoGo) {
    try {
        Notifications = require('expo-notifications');
        // While the app is open, a push shows only when its own community signed it for this account and it is new;
        // an unsigned one from a community that signs nothing yet shows with fixed words; anything else is dropped
        // (utils/push-notice-check.ts). The app's own notices show as they are. Each one its own community signed is
        // counted for that community, unless it is the one in use (utils/notice-counts.ts). A push's own badge is its
        // community's number alone, so a phone with more than one community doesn't take it: it sets the sum itself
        // (utils/other-communities-unread.ts).
        Notifications?.setNotificationHandler({
            handleNotification: async (notification) => {
                const recipient = (await loadIdentity().catch(() => null))?.publicKey ?? null;
                const decision = await checkWhileOpen(incoming(notification), { storage: AsyncStorage, recipient });
                void countForItsCommunity(incoming(notification), recipient).then((notice) => {
                    void showBadgeSum();
                    // A ring from another community this phone holds (slice S4): its across mail fetched now, into its own
                    // file, so Chat shows the line (utils/outside-chat-live.ts roundOnRing; #3310 review F1).
                    if (notice) void import('../utils/outside-chat-live').then(({ roundOnRing }) => roundOnRing(notice)).catch(() => {});
                });
                // A chat open in place reads its community again (slice S2): it has no socket of its own.
                emitAppEvent(PUSH_RECEIVED_EVENT);
                if (decision.kind === 'replace') {
                    postLocalNotice(decision).catch((e) => console.warn('[Push] Could not show a notification in its own words', e));
                }
                const show = decision.kind === 'show';
                const pushBadge = show && !await keepsOtherCommunities(AsyncStorage);
                return { shouldPlaySound: show, shouldSetBadge: pushBadge, shouldShowBanner: show, shouldShowList: show };
            },
        });
    } catch (e) {
        console.warn('Failed to load expo-notifications', e);
    }
}

/**
 * Registers for Expo Push Notifications and transmits the token to the BeanPool server.
 * Should be called once the user is logged in and has an identity.
 *
 * With every community the phone keeps, each of which the phone records first: as the account leaves the phone, only
 * the communities it sent the token to are asked to drop it. One that doesn't land, the token not to be had yet included
 * (no connection), stays due and is tried again as the app comes back ({@link retryPushRegistrations};
 * utils/push-registrations.ts `registerAccountForPush`).
 */
export async function registerForPushNotifications(publicKey: string): Promise<string | null> {
    return registerAccountForPush(publicKey, () => phonePushToken(true), Platform.OS);
}

/**
 * The member picked another language (components/LanguageProvider.tsx `onPicked`): every community the phone keeps is
 * told at once, on the push registration's `lang`, so its next push is written in that language rather than after the
 * next app start. Never asks for permission; nothing without an account on the phone or a token. Never throws.
 */
export function registerPushInPickedLanguage(): void {
    void (async () => {
        const identity = await loadIdentity().catch(() => null);
        if (identity?.publicKey) await registerAccountForPush(identity.publicKey, () => phonePushToken(false), Platform.OS);
    })().catch(() => { /* registerAccountForPush never throws; a load that did leaves the next start to tell it */ });
}

/**
 * The registrations the account on the phone still needs, tried again as the app comes back, with the 5-minute sync
 * (app/_layout.tsx), after a join and after a restore's list of communities comes back: what failed, and any community
 * the phone keeps that was never asked (utils/push-registrations.ts `registerWhereMissing`). Never asks for permission.
 * Never throws.
 */
export function retryPushRegistrations(): Promise<void> {
    return registerWhereMissing(() => phonePushToken(false), Platform.OS);
}

/**
 * The account on the phone just asked `community` to join (app/find-community.tsx, app/community-card.tsx, after Send):
 * a phone waiting to be let in sends its token there again, even where it went for an earlier request that ended, so the
 * yes buzzes it (web push W4; utils/push-registrations.ts `registerAfterKnock`), then the rest of
 * {@link retryPushRegistrations}. Never asks for permission. Never throws.
 */
export function registerAfterKnock(community: string): Promise<void> {
    return registerAfterKnockAt(community, () => phonePushToken(false), Platform.OS);
}

/**
 * The per-community switch turned on again (design R8; the sheet's switch is its own slice): its community comes off the
 * alerts-off list and is registered with. Throws when the list can't be written.
 */
export async function turnAlertsOnAt(community: string): Promise<void> {
    const base = communityAddress(community);
    if (!base) return;
    await markAlertsOn(base);
    await retryPushRegistrations();
}

/**
 * This phone's Expo push token, fetched afresh and kept for the account's Sign Out (PUSH_TOKEN_STORE_KEY), then
 * Android's notification channels set up. Null where push can't work here: Expo Go, a simulator, or permission not
 * granted (asked for only when `ask`). Throws when the token can't be had, with no connection most often.
 */
async function phonePushToken(ask: boolean): Promise<string | null> {
    if (isExpoGo || !Notifications) {
        console.log('[Push] Push notifications are not available in Expo Go');
        return null;
    }

    // Push notifications only work on physical devices
    if (!Device.isDevice) {
        console.log('[Push] Push notifications are not available on simulator/emulator');
        return null;
    }

    // Check existing permission
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    // Request permission if not already granted
    if (existingStatus !== 'granted' && ask) {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
    }

    if (finalStatus !== 'granted') {
        console.log('[Push] Push notification permission denied');
        return null;
    }

    // Get the Expo Push Token
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const tokenData = await Notifications.getExpoPushTokenAsync({
        projectId: projectId || '17a2a61a-9cbe-457e-bb10-84d8a666e6eb',
    });
    const token = tokenData.data;

    // Store locally
    await SecureStore.setItemAsync(PUSH_TOKEN_STORE_KEY, token, KEY_ITEM_OPTIONS);

    try {
        // Android's notification channels, named in the member's language (utils/notification-channels.ts): set again with
        // each token, so a language change renames them in the phone's settings too. Also made before the phone's pop-up
        // (utils/notification-permission.ts `turnOnNotifications`), which Android 13 shows only once a channel exists.
        await setNotificationChannels(Notifications as unknown as ChannelMaker, Platform.OS === 'android');
    } catch (e) {
        // The token is had: the registration goes all the same.
        console.warn('[Push] Could not set up the notification channels', e);
    }
    return token;
}

// Unregistering is the leaving account's (utils/account-leaves-phone.ts `unregisterPushToken`): on each community the
// phone sent the token to, signed by its own key, before Sign Out, a replace or a delete takes the key off the phone.

/** The taps this run has followed, by notification: the one that launched the app can arrive twice. */
const followedTaps = new Set<string>();

/** What the root layout lends the taps. */
export interface NotificationTapOptions {
    /** Its recognition, asked again for the community now in use (app/NodeStatusContext.tsx `recheck`). */
    recheck(): Promise<unknown>;
}

/**
 * A tap on a notification, followed once (utils/push-notice-check.ts `followTap`): a notice its own community signed
 * for this account opens where the community says, through a fixed list of routes, and one from another community this
 * phone keeps moves the phone there first, as that community's row on the BeanPool sheet does, unless a join or another
 * switch is under way (utils/push-notice-switch.ts); the key vault's opens Settings, where the RecoveryAlertBanner reads
 * what is waiting and offers Stop (and "Yes, it's me"); one the phone can't trust opens nothing and shows the warning line
 * (components/PushNoticeWarning.tsx). Never throws.
 */
async function followNotificationTap(response: NotificationResponse, options: NotificationTapOptions): Promise<void> {
    const id = response.notification.request.identifier;
    if (followedTaps.has(id)) return;
    followedTaps.add(id);
    try {
        // A tool's own reminder (tools/reminders.ts), which only this app posts: it opens the tool.
        const activeAnchor = await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null);
        const { communityKey } = await import('../tools/community');
        const inc = incoming(response.notification);
        const toolRoute = toolReminderRoute(inc, communityKey(activeAnchor));
        if (toolRoute) {
            router.push(toolRoute as never);
            return;
        }
        const account = await loadIdentity().catch(() => null);
        await followTap(inc, {
            storage: AsyncStorage,
            account,
            openIn: async (community, id, route) => {
                if (!account) return;
                const [{ switchCommunity, communitySwitchUnderWay }, { getPendingOnboarding }] = await Promise.all([
                    import('../utils/use-communities'), import('../utils/onboarding-state'),
                ]);
                await openNoticeIn(community, id, route, {
                    storage: AsyncStorage,
                    publicKey: account.publicKey,
                    // A record that can't be read holds the phone where it is, as the root guard routes nowhere until it reads.
                    joinUnderWay: () => getPendingOnboarding().then((p) => !!p, () => true),
                    switchUnderWay: communitySwitchUnderWay,
                    switchTo: switchCommunity,
                    recheck: options.recheck,
                });
            },
        }, (route) => openPlace(route));
    } catch (e) {
        console.warn('[Push] Could not follow a tapped notification', e);
    }
}

/**
 * Follows taps on notifications, and the tap that launched the app; and keeps the BeanPool sheet's counts (utils/
 * notice-counts.ts): the community in use cleared now and at every switch, the notices waiting in the phone's list counted
 * now and each time the app comes back. Call this in the root layout, once the navigator is there. Returns a subscription
 * that should be cleaned up on unmount.
 */
export function setupNotificationResponseHandler(options: NotificationTapOptions) {
    if (isExpoGo || !Notifications) {
        return { remove: () => {} };
    }
    const notifications = Notifications;

    const subscription = notifications.addNotificationResponseReceivedListener((response: NotificationResponse) => {
        void followNotificationTap(response, options);
    });
    try {
        const launched = notifications.getLastNotificationResponse();
        if (launched) {
            notifications.clearLastNotificationResponse();
            void followNotificationTap(launched, options);
        }
    } catch (e) {
        console.warn('[Push] Could not read the notification that opened the app', e);
    }

    const stopCounting = watchNoticeCounts(AsyncStorage);
    // Every switch is another chance for what is still due (utils/community-switch.ts). What is due only: a phone set to
    // a community it has never registered with may be only looking, and a guest's mark can come just after the switch.
    const stopRetrying = onCommunitySwitched(() => { void retryDueRegistrations(() => phonePushToken(false), Platform.OS); });
    // The community now in use leaves the badge's sum, after its count clears above (notice-counts.ts orders them).
    const stopSumming = onCommunitySwitched(() => { void showBadgeSum(); });
    void countWaitingNotices();
    const appState = AppState.addEventListener('change', (next) => {
        if (next === 'active') void countWaitingNotices();
    });

    return {
        remove: () => {
            subscription.remove();
            stopCounting();
            stopRetrying();
            stopSumming();
            appState.remove();
        },
    };
}

/**
 * The background sync's notices (utils/sync-notices.ts): the community the phone is set to asked for its member's
 * unseen notices, and one posted on the phone for each recent one not shown before; and a round of its communities, the
 * one in use among them (utils/other-communities-unread.ts). Only while the app is not open (the socket's alerts and the
 * 5-minute tick do it then). Nothing is posted unless the phone lets the app notify, and a round still moves the numbers
 * and the badge when it doesn't. Returns how many were posted. Never throws.
 */
export async function postNoticesAfterSync(): Promise<number> {
    if (isExpoGo || !Notifications) return 0;
    try {
        if (AppState.currentState === 'active') return 0;
        // The unseen notices, the answers to this phone's requests to join, new requests for an owner or admin with no
        // push here, and the round, all at once under one deadline (utils/sync-notices.ts), inside the task's ~30 seconds.
        return await noticesAfterSync({ storage: AsyncStorage, account: await loadIdentity(), phone: phoneNotices });
    } catch (e) {
        console.warn('[Notices] The sync\'s notices were not posted', e);
        return 0;
    }
}
