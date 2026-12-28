import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Share, TextInput, Platform, DeviceEventEmitter, Modal, Switch } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, ErrorBoundary } from 'expo-router';
import { leaveScreen } from '../utils/leave-screen';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ChatStatusBar } from '../components/ChatStatusBar';
import { useTheme, useStyles } from './ThemeContext';
import { useGuide } from '../utils/use-guide';
import { useWords } from '../components/LanguageProvider';
import {
    findGuidePage, manualSections, searchGuide, beanPoolSheetEntries, GUIDE_SLUGS, BEANPOOL_WEBSITE_URL,
    type GuidePage,
} from '../utils/guide';
import { openBeanPoolWebsite } from '../utils/beanpool-links';
import { useCommunities, type CommunityRow, type CommunityStatus } from '../utils/use-communities';
import { useNoticeCounts } from '../utils/use-notice-counts';
import { noticeCountFor } from '../utils/notice-counts';
import { readAlertsOff } from '../utils/push-alerts-off';
import { sameCommunity } from '../utils/push-pins';
import { useGlobalEntry } from '../utils/use-global-entry';
import { useGlobalDoor } from '../utils/use-global-door-open';
import { isGlobalCommunity } from '../utils/global-join-existing';
import { GLOBAL_NODE_URL } from '../utils/global-node-url';
import { globalEntryLine } from '../utils/global-entry-line';
import { useGlobalGuestVisit } from '../utils/use-global-guest-visit';
import { openTab } from '../utils/open-tab';
import { useIdentity } from './IdentityContext';
import { SetUpServerRow } from '../components/SetUpServerRow';
import appConfig from '../app.json';
import { FEEDBACK_LIVE, own, t, tn, word, type WordKey } from '@beanpool/core';

export { ErrorBoundary };

type IconName = keyof typeof MaterialCommunityIcons.glyphMap;

/** An icon per manual section; a section added later from the website gets the plain page icon. */
const SECTION_ICONS: Record<string, IconName> = {
    'getting-started': 'flag-outline',
    market: 'storefront-outline',
    map: 'map-outline',
    talk: 'chat-outline',
    pulse: 'broadcast',
    commons: 'account-group-outline',
    ledger: 'chart-bar',
    settings: 'cog-outline',
};

// The heading's status line for the community in use. Guest and "no community" each carry the next step. word() keys,
// shown through t().
const STATUS_TEXT: Record<CommunityStatus | 'none', WordKey> = {
    checking: word('Checking the connection…'),
    online: word('Connected. You are a member here.'),
    offline: word("Can't reach it right now"),
    guest: word('Visiting as a guest'),
    none: word('Not connected to a community yet'),
};

/** The mark and the website's name, as written in every language (the mark is never translated). */
const BEANPOOL_NAME = 'BeanPool';
const WEBSITE_NAME = 'beanpool.org';

// What TalkBack reads for a saved community's row: its name, its state, whether it is the one in use, and how many
// notices it sent since it was last open (its number on the row).
const savedRowLabel = (name: string, state: string, isCurrent: boolean, notices = 0) => {
    const row = isCurrent ? t('{name}, {state}, in use', { name, state }) : t('{name}, {state}', { name, state });
    return notices > 0 ? t('{row}, {notices}', { row, notices: tn(notices, '{n} new notification', '{n} new notifications') }) : row;
};

/** A row's number as drawn: up to 99, then "99+", as the tab bar's. */
const countText = (n: number) => (n > 99 ? '99+' : String(n));

// English writes one form for both counts ("synced 1s ago", "synced 5s ago"); a language with more forms has them.
function syncedAgo(at: number | null): string | null {
    if (!at) return null;
    const s = Math.max(0, Math.floor((Date.now() - at) / 1000));
    if (s < 60) return tn(s, 'synced {n}s ago', 'synced {n}s ago');
    if (s < 3600) return tn(Math.floor(s / 60), 'synced {n}m ago', 'synced {n}m ago');
    return tn(Math.floor(s / 3600), 'synced {n}h ago', 'synced {n}h ago');
}

// The BeanPool sheet — the one sheet for the community and for help. The header's bean opens it, and so does
// Settings → "Help & how it works". Top to bottom: the community in use (name and status), your communities to
// switch between, then the guides and the BeanPool project. Guides render from useGuide (bundled, cached or
// newer from beanpool.org) and never wait on the network; the community part fills in as nodes answer. The guide
// search runs on the phone, over the text it already has.
export default function BeanPoolSheet() {
    const { theme, colors } = useTheme();
    const insets = useSafeAreaInsets();
    const { guide, source } = useGuide();
    // The guide is searched in the language it is shown in (and English): search drops that language's little words only.
    const { lang } = useWords();
    const communities = useCommunities();
    // The notices each other community sent since it was last open, counted on this phone (utils/notice-counts.ts).
    const noticeCounts = useNoticeCounts();
    const status: CommunityStatus | 'none' = communities.active === null ? 'none'
        : communities.current?.status ?? 'checking';
    const [query, setQuery] = useState('');
    const results = useMemo(() => searchGuide(guide, query, 20, lang), [guide, query, lang]);
    const searching = query.trim().length >= 2;

    const styles = useStyles(({ theme, colors }) => StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surface.page },
        header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: theme === 'dark' ? colors.surface.card : colors.text.heading },
        backButton: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
        headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: 'bold', color: colors.brand.onDark, letterSpacing: 0.5, textTransform: 'uppercase' },
        scroll: { padding: 16 },
        searchBox: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.card, paddingLeft: 12 },
        searchInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 16, color: colors.text.body, paddingVertical: 8, paddingHorizontal: 8 },
        clearBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
        sectionLabel: { fontSize: 12, fontWeight: 'bold', color: colors.text.secondary, letterSpacing: 1, marginTop: 20, marginBottom: 8, marginLeft: 4 },
        group: { backgroundColor: colors.surface.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border.default, overflow: 'hidden' },
        row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 12, paddingHorizontal: 14, gap: 12 },
        rowDivider: { borderTopWidth: 1, borderTopColor: colors.border.default },
        rowText: { flex: 1, minWidth: 0 },
        rowTitle: { fontSize: 16, fontWeight: '600', color: colors.text.heading },
        rowSub: { fontSize: 13, color: colors.text.secondary, marginTop: 2, lineHeight: 18 },
        chevron: { flexShrink: 0 },
        // components/SetUpServerRow.tsx in this list: the side padding and height of the rows above it.
        setUpServer: { paddingHorizontal: 14, paddingVertical: 12 },
        statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
        dot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
        // Capped, its word shrinking to fit, so a longer language's "Share" leaves the website's line room at 320 dp.
        shareBtn: { minWidth: 48, maxWidth: 104, minHeight: 48, paddingHorizontal: 12, borderRadius: 24, borderWidth: 1, borderColor: colors.border.strong, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
        shareText: { fontSize: 14, fontWeight: '600', color: colors.text.body },
        community: { paddingHorizontal: 4, paddingTop: 4 },
        communityName: { fontSize: 24, fontWeight: '800', color: colors.text.heading, letterSpacing: -0.3 },
        rowCurrent: { backgroundColor: colors.accent.tint },
        rowSubCurrent: { color: colors.text.body }, // text.secondary is 4.22 on the dark sage tint
        rowPressed: { backgroundColor: colors.surface.subtle },
        guestTag: { fontSize: 12, fontWeight: '600', color: colors.feedback.warning.fg, flexShrink: 0 },
        // A row's number of notices: the chat list's unread pill, grown with the member's text size.
        countBadge: { minWidth: 22, minHeight: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.accent.fill, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
        countText: { color: colors.text.onAccent, fontSize: 12, fontWeight: '800' },
        cta: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16, borderRadius: 24, borderWidth: 1, marginTop: 12 },
        ctaGuest: { backgroundColor: colors.feedback.warning.bg, borderColor: colors.feedback.warning.border },
        ctaNone: { backgroundColor: colors.feedback.danger.bg, borderColor: colors.feedback.danger.border },
        // Shrinks beside its icon: a longer language's words wrap inside the button rather than past the screen's edge.
        ctaText: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
        empty: { fontSize: 15, color: colors.text.body, lineHeight: 22, padding: 16 },
        foot: { fontSize: 12, color: colors.text.muted, textAlign: 'center', marginTop: 24, lineHeight: 18 },
        modalBackdrop: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.5)', justifyContent: 'center', alignItems: 'center', padding: 16 },
        optionsCard: { width: '100%', maxWidth: 360, backgroundColor: colors.surface.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: colors.border.default },
        optionsTitle: { fontSize: 18, fontWeight: '700', color: colors.text.heading, marginBottom: 8 },
        switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, minHeight: 48, gap: 12 },
        switchTextWrap: { flex: 1, minWidth: 0 },
        switchLabel: { fontSize: 15, fontWeight: '600', color: colors.text.body },
        switchNote: { fontSize: 13, color: colors.text.secondary, lineHeight: 18, paddingBottom: 8 },
        switchSub: { fontSize: 13, color: colors.text.secondary, marginTop: 2, lineHeight: 18 },
        optionsDivider: { borderTopWidth: 1, borderTopColor: colors.border.default, marginVertical: 8 },
        removeBtn: { minHeight: 48, justifyContent: 'center' },
        removeBtnText: { fontSize: 15, fontWeight: '600', color: colors.feedback.danger.fg },
        optionsDoneBtn: { minHeight: 48, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.surface.subtle, borderRadius: 12, marginTop: 12 },
        optionsDoneText: { fontSize: 15, fontWeight: '700', color: colors.text.heading },
    }));

    const dotFor = (st: CommunityStatus | 'none') => st === 'online' ? colors.feedback.success.solid
        : st === 'guest' ? colors.feedback.warning.solid
        : st === 'checking' ? colors.text.muted
        : colors.feedback.danger.solid;
    const { current } = communities;
    const synced = status === 'online' ? syncedAgo(communities.lastSync) : null;
    // The status and, once online, when it last synced: one line, and the same two read by TalkBack.
    const statusLine = synced ? t('{status} · {synced}', { status: t(STATUS_TEXT[status]), synced }) : t(STATUS_TEXT[status]);
    const statusLabel = synced ? t('{status}, {synced}', { status: t(STATUS_TEXT[status]), synced }) : t(STATUS_TEXT[status]);
    // Where a guest joins and a phone with no community connects: the same places the header's pill goes.
    const join = () => {
        DeviceEventEmitter.emit('set_people_view', { view: 'invites' });
        openTab({ pathname: '/(tabs)/people', params: { view: 'invites' } });
    };
    const connect = () => openTab({ pathname: '/(tabs)/settings', params: { section: 'advanced' } });

    // The global community's row (DESIGN-global-entry §B.3, decisions 1 and 8): under YOUR COMMUNITIES there is always
    // exactly one, never hidden, never hideable. Its shape comes from the list: the saved row where the phone has one (its
    // dot, "in use", long press to remove it from the list, after which this row is the Join row), else a row of its own
    // after the others. What it says and does comes from the one rule (utils/global-entry.ts), read from what the global
    // community itself answered about this key, never from the list: a member's row switches to it; otherwise its second
    // line says where the door stands (Join with this account; checking; can't reach it; not taking members; a private
    // preview; this account closed there). No-domain-lock-in: every state but member and join is "the global community
    // isn't available from here right now", and nothing else on the sheet waits on it.
    const { identity } = useIdentity();
    const [optionsCommunity, setOptionsCommunity] = useState<CommunityRow | null>(null);
    const [alertsOff, setAlertsOff] = useState<string[]>([]);
    const [togglingAlerts, setTogglingAlerts] = useState(false);

    React.useEffect(() => {
        let alive = true;
        readAlertsOff(AsyncStorage).then((list) => { if (alive) setAlertsOff(list); }).catch(() => {});
        return () => { alive = false; };
    }, []);

    // What the switch has to say beyond its position: it could not be changed, or the community could not be asked to stop
    // yet. Cleared as the sheet opens or closes and as the switch is touched again.
    const [alertsNote, setAlertsNote] = useState<string | null>(null);

    // A switch never says more than is so (Marty: never a false success): it moves once the change is written on this phone
    // and, going off, once the community has answered. Off with the community out of reach moves it too (the phone stops
    // asking and registering there at once, and the DELETE is owed and tried again: utils/account-leaves-phone.ts
    // `retryLeavesOwed`) and says so in plain words. A change that can't be written leaves it where it was, and says that.
    React.useEffect(() => { setAlertsNote(null); }, [optionsCommunity?.url]);
    const alertsOn = !!optionsCommunity && !alertsOff.some((c) => sameCommunity(c, optionsCommunity.url));

    const toggleAlerts = async () => {
        if (!optionsCommunity || togglingAlerts) return;
        setTogglingAlerts(true);
        setAlertsNote(null);
        const target = optionsCommunity.url;
        const isOff = alertsOff.some((c) => sameCommunity(c, target));
        try {
            if (isOff) {
                const { turnAlertsOnAt } = await import('../services/push-notifications');
                await turnAlertsOnAt(target);
                setAlertsOff((prev) => prev.filter((c) => !sameCommunity(c, target)));
            } else {
                const { turnAlertsOff } = await import('../utils/account-leaves-phone');
                const reached = await turnAlertsOff(identity, target);
                setAlertsOff((prev) => [...prev, target]);
                if (!reached) setAlertsNote(t("Alerts are off on this phone. It couldn't reach this community to stop them there yet, and will try again."));
            }
        } catch (e) {
            console.warn('[Push] Could not change the alerts switch', e);
            setAlertsNote(t("Something went wrong. Try again in a moment."));
        } finally {
            setTogglingAlerts(false);
        }
    };

    const globalSaved = communities.rows.find(r => isGlobalCommunity(r.url)) ?? null;
    const globalDoor = useGlobalDoor(!!identity);
    const globalEntry = useGlobalEntry(!!identity, globalDoor.state, !!globalSaved);
    const globalUrl = globalSaved?.url ?? GLOBAL_NODE_URL;
    const globalHost = globalUrl.replace(/^https?:\/\//, '');
    const globalInUse = !!globalSaved && globalSaved.url === communities.active;
    const guestVisit = useGlobalGuestVisit();
    // While a visit asks (the door, then the key's standing): Checking…, as the row says while it asks anything.
    const globalLine = guestVisit.visiting ? t('Checking…')
        : globalEntryLine(globalEntry, { host: globalHost, wordsDoor: globalDoor.wordsDoor, saved: !!globalSaved, visit: !globalInUse })
        ?? t('Explore BeanPool worldwide');
    // A member's row switches to it. Where the door is open, guest view first (Marty, 21 Oct 2026; §A row 16), as the web
    // opens its lobby: the row opens the global community as a guest (utils/global-guest-visit.ts), where the header's Join
    // pill leads to the door; already there as a guest, the row is the door itself (what its line says), saved or not. A
    // saved row otherwise keeps what any saved row does (switch to it); an unsaved one opens the door screen's own page for
    // a door that can't be used (it asks again, with Try again), asks again itself when nothing answered, and otherwise
    // waits.
    const switchToGlobal = () => communities.switchTo(globalUrl);
    const openDoor = () => router.push('/join-global');
    const visitGlobal = () => { void guestVisit.visit(globalUrl); };
    const globalTap: (() => void) | undefined = globalEntry === 'member' ? switchToGlobal
        : globalEntry === 'join' ? (globalInUse ? openDoor : visitGlobal)
        : globalEntry === 'noAccount' ? () => router.navigate('/welcome')
        : globalSaved ? switchToGlobal
        : globalEntry === 'unreachable' ? globalDoor.retry
        : globalEntry === 'closed' || globalEntry === 'preview' ? openDoor
        : undefined;
    const globalHint = globalSaved && globalTap === switchToGlobal ? t('Switches to this community. Long press for its options.') : undefined;
    // The global community can't be reached, and the community in use is another one this account is a member of and that
    // answers (online; a guest's isn't "your own"): say so under the line
    // (DESIGN-global-mothership-fable.md §2.5, pick 1: one community among many, which yours never needs). Not while the
    // phone is on the global community, nor while the community in use can't be reached either: it would read as false.
    const globalAside = globalEntry === 'unreachable' && !!communities.active && !isGlobalCommunity(communities.active)
        && current?.status === 'online' ? t("Your own community isn't affected.") : null;
    // TalkBack reads the two as sentences: a line without its own stop (the saved row's "Can't reach it right now") gets one,
    // the language's own as the aside ends with it ("।" in hi and bn, "۔" in ur, "。" in ja and zh), never a second.
    const globalState = globalAside
        ? `${globalLine}${/[.!?…。।۔！？]$/.test(globalLine) ? '' : globalAside.match(/[.。।۔]$/)?.[0] ?? '.'} ${globalAside}`
        : globalLine;

    const openGuide = (slug: string) => router.push({ pathname: '/guide/[slug]', params: { slug } });

    const page = (slug: string) => findGuidePage(guide, slug);

    const Row = ({ icon, title, sub, onPress, first, label, hint }: {
        icon: IconName; title: string; sub?: string; onPress: () => void; first?: boolean; label?: string; hint?: string;
    }) => (
        <Pressable
            style={[styles.row, !first && styles.rowDivider]}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label ?? title}
            accessibilityHint={hint ?? sub}
        >
            <MaterialCommunityIcons name={icon} size={24} color={colors.brand.primary} />
            <View style={styles.rowText}>
                {/* Never cut: a guide title in a longer language takes another line (titles are capped: packages/beanpool-guide/src/titles.mjs). */}
                <Text style={styles.rowTitle}>{title}</Text>
                {!!sub && <Text style={styles.rowSub} numberOfLines={2}>{sub}</Text>}
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text.muted} style={styles.chevron} />
        </Pressable>
    );

    // A saved row's number of notices since it was last open; nothing at 0. TalkBack reads it in the row's label.
    const renderCount = (n: number) => (n > 0 ? (
        <View style={styles.countBadge} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text style={styles.countText}>{countText(n)}</Text>
        </View>
    ) : null);

    // The global community's row: the saved row's shape when the phone has one, else its own (earth, chevron). Its second
    // line up to two at 320 dp and 1.3× (DESIGN-global-entry §B.3). Called, not a component: this is the row that changes
    // while the member looks at it (each ping, the door, the probe), and a component made in here would be a new one on each
    // draw, so React would swap the Pressable under a press, a long press or TalkBack's focus.
    const renderGlobalRow = (saved: CommunityRow | null, first: boolean) => {
        const isCurrent = !!saved && saved.url === communities.active;
        // A saved row keeps the saved rows' dot while its state is being asked (a member's own row never flashes the door's
        // earth); the earth is for a row whose line is about the door.
        const dot = !!saved && (globalEntry === 'member' || globalEntry === 'checking');
        // Its number, as the saved rows beside it show theirs: only a saved row the phone isn't on now has notices counted.
        const notices = saved && !isCurrent ? noticeCountFor(noticeCounts, saved.url) : 0;
        return (
            <Pressable
                key={saved?.url ?? 'global'}
                style={({ pressed }) => [styles.row, !first && styles.rowDivider, isCurrent && styles.rowCurrent, pressed && styles.rowPressed]}
                onPress={globalTap}
                onLongPress={saved ? () => setOptionsCommunity(saved) : undefined}
                delayLongPress={500}
                disabled={!globalTap || communities.switching || guestVisit.visiting}
                accessibilityRole="button"
                accessibilityState={{
                    selected: isCurrent,
                    disabled: !globalTap || communities.switching || guestVisit.visiting,
                    busy: guestVisit.visiting || communities.switching,
                }}
                // The saved row is read as the saved rows beside it: the name it shows, then a member's connection (what the
                // dot's colour says) or what its line says, and in use; a switch to the one in use does nothing.
                accessibilityLabel={saved
                    ? savedRowLabel(saved.name, globalEntry === 'member' ? t(STATUS_TEXT[saved.status]) : globalState, isCurrent, notices)
                    : t('Global community, {state}', { state: globalState })}
                accessibilityHint={isCurrent ? undefined : globalHint}
                testID="global-community-row"
            >
                {dot && saved
                    ? <View style={[styles.dot, { backgroundColor: dotFor(saved.status) }]} />
                    : <MaterialCommunityIcons name="earth" size={24} color={colors.brand.primary} />}
                <View style={styles.rowText}>
                    {/* One line in English; a longer language's name ("Pandaigdigang komunidad") takes a second rather than being cut. */}
                    <Text style={[styles.rowTitle, isCurrent && { color: colors.accent.primary }]} numberOfLines={2}>{saved?.name ?? t('Global community')}</Text>
                    {/* Two lines at most, as the rows beside it; TalkBack reads all of it (the label), and a sentence the floor
                        cuts (the preview's) is whole on the page the row opens. */}
                    <Text style={[styles.rowSub, isCurrent && styles.rowSubCurrent]} numberOfLines={2}>{globalLine}</Text>
                    {/* Never cut: nothing opens it whole, and in de, fr, ru, ml and ta it takes three lines at 320 dp and 1.3×.
                        It shows only while the global community can't be reached, so the row grows instead. */}
                    {!!globalAside && <Text style={[styles.rowSub, isCurrent && styles.rowSubCurrent]}>{globalAside}</Text>}
                </View>
                {renderCount(notices)}
                {isCurrent
                    ? <MaterialCommunityIcons name="check" size={22} color={colors.accent.primary} style={styles.chevron} />
                    : saved?.status === 'guest' ? <Text style={styles.guestTag}>{t('Guest')}</Text>
                    : globalTap && !saved ? <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text.muted} style={styles.chevron} />
                    : null}
            </Pressable>
        );
    };

    const GuideRow = ({ p, icon, first }: { p: GuidePage | null; icon: IconName; first?: boolean }) =>
        p ? <Row icon={icon} title={p.title} sub={p.summary} first={first} onPress={() => openGuide(p.slug)} /> : null;

    const projectRows = beanPoolSheetEntries(FEEDBACK_LIVE);

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <ChatStatusBar dark={theme === 'dark'} />
            <View style={styles.header}>
                {/* The global community's link opens this sheet for a member (utils/global-link.ts), on a cold start too. */}
                <Pressable onPress={() => leaveScreen(router, 'beanpool')} style={styles.backButton} accessibilityRole="button" accessibilityLabel={t('Back')}>
                    <MaterialCommunityIcons name="arrow-left" size={26} color={colors.text.inverse} />
                </Pressable>
                <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">{BEANPOOL_NAME}</Text>
                <View style={{ width: 48 }} />
            </View>

            {/* The guide search sits mid-page: the scroll view keeps it above the keyboard. */}
            <KeyboardAwareScrollView
                contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                bottomOffset={24}
            >
                {/* The community in use: its name heads the sheet (the header row no longer shows it). */}
                <View style={styles.community}>
                    <Text style={styles.communityName} numberOfLines={2} accessibilityRole="header">
                        {current?.name ?? (status === 'none' ? t('No community yet') : ' ')}
                    </Text>
                    <View style={styles.statusRow} accessible accessibilityLabel={statusLabel}>
                        <View style={[styles.dot, { backgroundColor: dotFor(status) }]} />
                        <Text style={[styles.rowSub, { marginTop: 0, flex: 1 }]} numberOfLines={2}>
                            {statusLine}
                        </Text>
                    </View>
                    {(status === 'guest' || status === 'none') && (
                        <Pressable
                            style={[styles.cta, status === 'guest' ? styles.ctaGuest : styles.ctaNone]}
                            onPress={status === 'guest' ? join : connect}
                            accessibilityRole="button"
                            accessibilityLabel={status === 'guest' ? t('Join this community') : t('Connect to a community')}
                        >
                            <MaterialCommunityIcons name={status === 'guest' ? 'account-alert-outline' : 'link-variant'} size={20}
                                color={status === 'guest' ? colors.feedback.warning.fg : colors.feedback.danger.fg} />
                            <Text style={[styles.ctaText, { color: status === 'guest' ? colors.feedback.warning.fg : colors.feedback.danger.fg }]}>
                                {status === 'guest' ? t('Join this community') : t('Connect to a community')}
                            </Text>
                        </Pressable>
                    )}
                </View>

                <Text style={styles.sectionLabel}>{t('YOUR COMMUNITIES')}</Text>
                <View style={styles.group}>
                    {communities.rows.map((r, i) => {
                        if (r === globalSaved) return renderGlobalRow(r, i === 0);
                        const isCurrent = r.url === communities.active;
                        const notices = isCurrent ? 0 : noticeCountFor(noticeCounts, r.url);
                        return (
                            <Pressable
                                key={r.url}
                                style={({ pressed }) => [styles.row, i > 0 && styles.rowDivider, isCurrent && styles.rowCurrent, pressed && styles.rowPressed]}
                                onPress={() => communities.switchTo(r.url)}
                                onLongPress={() => setOptionsCommunity(r)}
                                delayLongPress={500}
                                disabled={communities.switching}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isCurrent }}
                                accessibilityLabel={savedRowLabel(r.name, t(STATUS_TEXT[r.status]), isCurrent, notices)}
                                accessibilityHint={isCurrent ? undefined : t('Switches to this community. Long press for its options.')}
                            >
                                <View style={[styles.dot, { backgroundColor: dotFor(r.status) }]} />
                                <View style={styles.rowText}>
                                    <Text style={[styles.rowTitle, isCurrent && { color: colors.accent.primary }]} numberOfLines={1}>{r.name}</Text>
                                    <Text style={[styles.rowSub, isCurrent && styles.rowSubCurrent]} numberOfLines={1}>{r.url.replace(/^https?:\/\//, '')}</Text>
                                </View>
                                {renderCount(notices)}
                                {isCurrent
                                    ? <MaterialCommunityIcons name="check" size={22} color={colors.accent.primary} style={styles.chevron} />
                                    : r.status === 'guest' && <Text style={styles.guestTag}>{t('Guest')}</Text>}
                            </Pressable>
                        );
                    })}
                    {/* Not while the saved list is still being read: the phone may have it saved, and its row would then move from
                        here, under another name, into the saved row's place. */}
                    {!globalSaved && communities.active !== undefined && renderGlobalRow(null, communities.rows.length === 0)}
                    <Pressable
                        style={({ pressed }) => [styles.row, styles.rowDivider, pressed && styles.rowPressed]}
                        onPress={connect}
                        accessibilityRole="button"
                        accessibilityLabel={t('Add a community')}
                        accessibilityHint={t('Opens Settings, where you can connect to another community')}
                    >
                        <MaterialCommunityIcons name="plus-circle-outline" size={24} color={colors.brand.primary} />
                        <View style={styles.rowText}>
                            <Text style={styles.rowTitle}>{t('Add a community')}</Text>
                        </View>
                        <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text.muted} style={styles.chevron} />
                    </Pressable>
                    {/* The claim screen for someone who has just installed BeanPool on a server, on every phone, always
                        (DESIGN-new-operator-path-fable.md, decision 2): from a local community it was the camera or nothing. */}
                    <SetUpServerRow divider style={styles.setUpServer} />
                </View>

                <View style={[styles.searchBox, { marginTop: 20 }]}>
                    <MaterialCommunityIcons name="magnify" size={22} color={colors.text.muted} />
                    <TextInput
                        value={query}
                        onChangeText={setQuery}
                        placeholder={t('Search the guide')}
                        placeholderTextColor={colors.text.muted}
                        style={styles.searchInput}
                        returnKeyType="search"
                        autoCorrect={false}
                        accessibilityLabel={t('Search the guide')}
                    />
                    {query.length > 0 && (
                        <Pressable style={styles.clearBtn} onPress={() => setQuery('')} accessibilityRole="button" accessibilityLabel={t('Clear the search')}>
                            <MaterialCommunityIcons name="close-circle" size={20} color={colors.text.muted} />
                        </Pressable>
                    )}
                </View>

                {searching ? (
                    <>
                        <Text style={styles.sectionLabel} accessibilityLiveRegion="polite">
                            {results.length === 0 ? t('NOTHING FOUND') : tn(results.length, '{n} PAGE', '{n} PAGES')}
                        </Text>
                        <View style={styles.group}>
                            {results.length === 0 ? (
                                <Text style={styles.empty}>{t('No page has all of those words. Try one word, like "gift" or "vote".')}</Text>
                            ) : results.map((r, i) => (
                                <Row key={r.page.slug} icon="file-document-outline" title={r.page.title} sub={r.snippet} first={i === 0} onPress={() => openGuide(r.page.slug)} />
                            ))}
                        </View>
                    </>
                ) : (
                    <>
                        <Text style={styles.sectionLabel}>{t('GUIDES')}</Text>
                        <View style={styles.group}>
                            <GuideRow p={page(GUIDE_SLUGS.howItWorks)} icon="book-open-variant" first />
                            <GuideRow p={page(GUIDE_SLUGS.rules)} icon="scale-balance" />
                            <GuideRow p={page(GUIDE_SLUGS.faq)} icon="help-circle-outline" />
                        </View>

                        <Text style={styles.sectionLabel}>{t('HOW TO USE THE APP')}</Text>
                        <View style={styles.group}>
                            {manualSections(guide).map((s, i) => (
                                <Row
                                    key={s.id}
                                    icon={own(SECTION_ICONS, s.id) ?? 'file-document-outline'}
                                    title={s.title}
                                    sub={s.summary}
                                    first={i === 0}
                                    onPress={() => router.push({ pathname: '/guide/section/[id]', params: { id: s.id } })}
                                />
                            ))}
                        </View>

                        <Text style={styles.sectionLabel}>{t('THE BEANPOOL PROJECT')}</Text>
                        <View style={styles.group}>
                            {projectRows.map((entry, i) => {
                                if (entry === 'suggest') {
                                    // Only while FEEDBACK_LIVE (@beanpool/core feedback.ts): the same screen Settings opens.
                                    return <Row key={entry} icon="message-draw" title={t('Suggest a change')} sub={t('Ideas and problems go to the BeanPool project team')} label={t('Suggest a change to BeanPool')} first={i === 0} onPress={() => router.push('/suggest-change')} />;
                                }
                                if (entry === 'whats-new') {
                                    const p = page(GUIDE_SLUGS.whatsNew);
                                    return p ? <Row key={entry} icon="new-box" title={p.title} sub={p.summary} first={i === 0} onPress={() => openGuide(p.slug)} /> : null;
                                }
                                return (
                                    <View key={entry} style={[styles.row, i > 0 && styles.rowDivider]}>
                                        <Pressable
                                            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}
                                            onPress={() => { void openBeanPoolWebsite(); }}
                                            accessibilityRole="link"
                                            accessibilityLabel={t('beanpool.org, opens in your browser')}
                                        >
                                            <MaterialCommunityIcons name="web" size={24} color={colors.brand.primary} />
                                            <View style={styles.rowText}>
                                                <Text style={styles.rowTitle}>{WEBSITE_NAME}</Text>
                                                <Text style={styles.rowSub} numberOfLines={2}>{t('The public website, to share with friends')}</Text>
                                            </View>
                                        </Pressable>
                                        <Pressable
                                            style={styles.shareBtn}
                                            onPress={() => Share.share({ message: t('BeanPool: trade with your neighbours using beans. {url}', { url: BEANPOOL_WEBSITE_URL }) }).catch(() => {})}
                                            accessibilityRole="button"
                                            accessibilityLabel={t('Share beanpool.org')}
                                        >
                                            <Text style={styles.shareText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Share')}</Text>
                                        </Pressable>
                                    </View>
                                );
                            })}
                        </View>

                        {/* Three whole sentences, one a line, in one block of text. */}
                        <Text style={styles.foot}>
                            <Text>{t('BeanPool v{version} ({build})', { version: appConfig.expo.version, build: Platform.OS === 'ios' ? appConfig.expo.ios.buildNumber : appConfig.expo.android.versionCode })}</Text>
                            {'\n'}
                            <Text>{source === 'bundled' ? t('Guide version {version} · built into the app', { version: guide.version }) : t('Guide version {version} · updated from beanpool.org', { version: guide.version })}</Text>
                            {'\n'}
                            <Text>{t('Works without a connection.')}</Text>
                        </Text>
                    </>
                )}
            </KeyboardAwareScrollView>

            {optionsCommunity && (
                <Modal
                    visible={!!optionsCommunity}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setOptionsCommunity(null)}
                >
                    <View style={styles.modalBackdrop}>
                        <Pressable
                            style={StyleSheet.absoluteFill}
                            onPress={() => setOptionsCommunity(null)}
                            accessibilityRole="button"
                            accessibilityLabel={t('Done')}
                        />
                        <View
                            style={styles.optionsCard}
                            testID="community-options-modal"
                        >
                            <Text style={styles.optionsTitle} numberOfLines={1}>{optionsCommunity.name}</Text>
                            <View style={styles.switchRow}>
                                <View style={styles.switchTextWrap}>
                                    <Text style={styles.switchLabel}>{t('Alerts from this community')}</Text>
                                    <Text style={styles.switchSub}>{t('Stops notifications and unread message checks from this community')}</Text>
                                </View>
                                <Switch
                                    value={alertsOn}
                                    onValueChange={() => void toggleAlerts()}
                                    disabled={togglingAlerts}
                                    // Off: the border colour as the track (as Pulse's switch), and a thumb that stands off the card
                                    // (text.muted, over 5:1 on it in both themes; the subtle fill and the card itself were about 1.1:1).
                                    trackColor={{ false: colors.border.default, true: colors.brand.primary }}
                                    thumbColor={alertsOn ? colors.surface.card : colors.text.muted}
                                    accessibilityRole="switch"
                                    accessibilityLabel={t('Alerts from this community')}
                                />
                            </View>
                            {alertsNote && (
                                <Text style={styles.switchNote} accessibilityRole="alert" testID="alerts-switch-note">{alertsNote}</Text>
                            )}
                            {communities.active && !sameCommunity(optionsCommunity.url, communities.active) && (
                                <>
                                    <View style={styles.optionsDivider} />
                                    <Pressable
                                        style={[styles.removeBtn, togglingAlerts && { opacity: 0.5 }]}
                                        // Not while the switch is changing: a Remove then could leave an alerts-off entry behind.
                                        disabled={togglingAlerts}
                                        onPress={() => {
                                            const target = optionsCommunity;
                                            setOptionsCommunity(null);
                                            communities.remove(target);
                                        }}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('Remove from your saved list')}
                                    >
                                        <Text style={styles.removeBtnText}>{t('Remove from your saved list')}</Text>
                                    </Pressable>
                                </>
                            )}
                            <Pressable
                                style={styles.optionsDoneBtn}
                                onPress={() => setOptionsCommunity(null)}
                                accessibilityRole="button"
                                accessibilityLabel={t('Done')}
                            >
                                <Text style={styles.optionsDoneText}>{t('Done')}</Text>
                            </Pressable>
                        </View>
                    </View>
                </Modal>
            )}
        </SafeAreaView>
    );
}
