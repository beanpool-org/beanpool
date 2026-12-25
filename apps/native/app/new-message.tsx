import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    Pressable,
    TextInput,
    Platform,
    Image,
    ActivityIndicator,
    Animated,
    useWindowDimensions,
} from 'react-native';
import { wordsThatFit } from '../utils/words-that-fit';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, ErrorBoundary } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export { ErrorBoundary };
import { useIdentity } from './IdentityContext';
import { useContactsRecord } from '../utils/use-contacts';
import { getDb, createConversationApi, getRecentChatMembers, getFriendsLocal, isNoCopyInPlace } from '../utils/db';
import { heldCommunityList, heldPeopleMatching, type HeldPerson } from '../utils/held-chats';
import { sameCommunity } from '../utils/push-pins';
import { acrossRefusedWords, existingChatRoute, messagePathOnPhone, openAcrossChat, startChatInPlace } from '../utils/message-anyone';
import { useNodeProfile } from '../utils/use-node-profile';
import { membersByKey, outsideMessagesOn } from '../utils/node-profile';
import { keepCards, lookUpMembers, searchPath } from '../utils/members-lookup';
import { joinedWords, pickerEmpty, pickerHeading } from '../utils/community-list-note';
import { personAccountSql, t, tn, type MessagePath } from '@beanpool/core';
import { MemberAvatar } from '../components/MemberAvatar';
import { signedRequestWords } from '../components/signed-request-lines';
import { useTheme, useStyles } from './ThemeContext';
import { useScreenKeyboardOffset } from '../components/useScreenKeyboardOffset';

// ── Fixed Row Height for getItemLayout ──────────────────────────────────────
const MEMBER_ROW_HEIGHT = 72;
const SEPARATOR_HEIGHT = 0;
const ITEM_HEIGHT = MEMBER_ROW_HEIGHT + SEPARATOR_HEIGHT;

// ── Shimmer Placeholder ─────────────────────────────────────────────────────
function ShimmerRow({ index, styles }: { index: number; styles: any }) {
    const anim = useRef(new Animated.Value(0.3)).current;
    useEffect(() => {
        Animated.loop(
            Animated.sequence([
                Animated.timing(anim, { toValue: 1, duration: 800, delay: index * 60, useNativeDriver: true }),
                Animated.timing(anim, { toValue: 0.3, duration: 800, useNativeDriver: true }),
            ])
        ).start();
    }, []);
    return (
        <Animated.View style={[styles.shimmerRow, { opacity: anim }]}>
            <View style={styles.shimmerAvatar} />
            <View style={styles.shimmerTextGroup}>
                <View style={[styles.shimmerLine, { width: '55%' }]} />
                <View style={[styles.shimmerLine, { width: '35%', marginTop: 6 }]} />
            </View>
        </Animated.View>
    );
}

/** Build a cache-busting URI for avatar images so updates propagate immediately. */

/** The search box's text size, which its placeholder's room is measured in. */
const NEW_MESSAGE_SEARCH_SP = 16;

export default function NewMessageScreen() {
    const { identity } = useIdentity();
    // The record beside the list, never the list (use-contacts.ts): with none yet the row reads Import contacts (design §3.1).
    const hasContacts = (useContactsRecord(identity)?.fileSeq ?? 0) > 0;
    const { theme, colors } = useTheme();
    // The screen's top in the window, for the KeyboardAvoidingView (an iPhone sheet starts ~50 pt down: utils/screen-keyboard-offset).
    const screenKeyboard = useScreenKeyboardOffset();
    const styles = useStyles(({ theme, colors, patternEnabled }) => StyleSheet.create({
        safeArea: { flex: 1, backgroundColor: patternEnabled ? colors.surface.page : colors.surface.card },
        container: { flex: 1 },

        // Header
        header: {
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
            paddingHorizontal: 16, paddingVertical: 12,
            borderBottomWidth: 1, borderBottomColor: colors.border.default,
        },
        backBtn: { padding: 8, borderRadius: 12, backgroundColor: colors.surface.subtle },
        title: { fontSize: 18, fontWeight: '800', color: colors.text.heading, letterSpacing: -0.3 },

        // Search
        outsideRow: {
            flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginBottom: 8, minHeight: 48,
            paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.card,
        },
        outsideRowText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text.body },
        searchContainer: {
            flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginVertical: 12,
            backgroundColor: colors.surface.subtle, borderRadius: 14, paddingHorizontal: 14,
            borderWidth: 1, borderColor: colors.border.default,
        },
        searchIcon: { marginRight: 8 },
        searchInput: { flex: 1, paddingVertical: 14, fontSize: NEW_MESSAGE_SEARCH_SP, color: colors.text.body, fontWeight: '500' },
        clearBtn: { padding: 4 },

        // Shimmer loading
        shimmerContainer: { flex: 1, paddingHorizontal: 16, paddingTop: 16 },
        shimmerRow: {
            flexDirection: 'row', alignItems: 'center', height: MEMBER_ROW_HEIGHT,
            paddingHorizontal: 16, paddingVertical: 14,
        },
        shimmerAvatar: {
            width: 44, height: 44, borderRadius: 22, backgroundColor: colors.border.default, marginRight: 14,
        },
        shimmerTextGroup: { flex: 1 },
        shimmerLine: { height: 12, borderRadius: 6, backgroundColor: colors.border.default },

        // List
        list: { paddingBottom: 100 },

        // Contacts
        contactsRow: {
            flexDirection: 'row', alignItems: 'center', minHeight: 48, marginHorizontal: 16, marginTop: 4, paddingHorizontal: 14,
            borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.card,
        },
        contactsRowText: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text.body },
        contactsRowNote: { fontSize: 12, color: colors.text.muted, marginHorizontal: 16, marginTop: 6, marginBottom: 4 },

        // Recents
        recentsSection: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border.default },
        recentsList: { gap: 12, paddingTop: 12 },
        recentChip: { alignItems: 'center', width: 72 },
        recentAvatar: {
            width: 52, height: 52, borderRadius: 26, backgroundColor: colors.surface.subtle,
            justifyContent: 'center', alignItems: 'center', marginBottom: 6,
            borderWidth: 2, borderColor: colors.border.default,
        },
        recentAvatarImage: { width: 52, height: 52, borderRadius: 26 },
        recentAvatarText: { fontSize: 20, fontWeight: 'bold', color: colors.text.secondary },
        recentName: { fontSize: 11, fontWeight: '600', color: colors.text.secondary, textAlign: 'center' },
        recentStar: { fontSize: 10, color: colors.trust.star, marginTop: 1 },

        // Directory header
        directoryHeader: {
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
            paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8,
        },
        sectionTitle: { fontSize: 13, fontWeight: '800', color: colors.text.secondary, letterSpacing: 0.3, textTransform: 'uppercase' },
        memberCount: { fontSize: 12, fontWeight: '600', color: colors.text.muted },

        // Member Cards (fixed height)
        memberCard: {
            flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16,
            height: MEMBER_ROW_HEIGHT,
            borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border.default,
        },
        memberCardActive: { backgroundColor: colors.accent.tint },
        memberAvatarWrap: { position: 'relative', marginRight: 14 },
        avatarImage: { width: 44, height: 44, borderRadius: 22 },
        avatarFallback: {
            width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface.subtle,
            justifyContent: 'center', alignItems: 'center',
        },
        avatarInitial: { fontSize: 18, fontWeight: 'bold', color: colors.text.secondary },
        friendBadge: {
            position: 'absolute', bottom: -2, right: -2, width: 18, height: 18, borderRadius: 9,
            backgroundColor: colors.feedback.warning.solid, justifyContent: 'center', alignItems: 'center',
            borderWidth: 2, borderColor: colors.text.inverse,
        },
        // The library's gold pair, charcoal on gold: the white star on trust.star was 1.67:1.
        friendBadgeText: { fontSize: 9, color: colors.text.onGold, fontWeight: '800' },
        memberInfo: { flex: 1, justifyContent: 'center' },
        memberNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
        memberName: { fontSize: 15, fontWeight: '700', color: colors.text.heading, flexShrink: 1 },
        friendLabel: {
            fontSize: 10, fontWeight: '800', color: colors.trust.resident.fg, backgroundColor: colors.trust.resident.bg,
            paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8, overflow: 'hidden',
        },
        memberMeta: { fontSize: 12, color: colors.text.muted, marginTop: 2, fontWeight: '500' },



        // Empty state
        emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
        emptyTitle: { marginTop: 12, fontSize: 15, color: colors.text.secondary, fontWeight: '700' },
        emptySubtitle: { marginTop: 4, fontSize: 13, color: colors.text.muted, fontWeight: '500', textAlign: 'center', paddingHorizontal: 32 },
        // On a community that says `membersOnDemand` the line is the way on (search, or connect): read at 4.5:1.
        emptySubtitleOnDemand: { color: colors.text.secondary },
    }));

    const [searchQuery, setSearchQuery] = useState('');
    // The search box's room for its placeholder (utils/words-that-fit.ts): at 320 dp with 1.3× text the long one was cut.
    const [searchRoom, setSearchRoom] = useState(0);
    const { fontScale } = useWindowDimensions();
    // On a community that says `membersOnDemand` the phone holds only the people this member has dealt with: recents and
    // friends come from those, and a search of 2 letters or more also asks the node (DESIGN-global-members-by-area §2.3).
    const features = useNodeProfile()?.features;
    const membersOnDemand = membersByKey(features);
    // Someone in another community, by their address card (slice X3): only where this community takes such messages.
    const outsideOn = outsideMessagesOn(features);
    const [nodeResults, setNodeResults] = useState<any[]>([]);
    // The people of every other community this phone holds whose name holds what was typed (slice S5 part 2), each with its community.
    const [heldPeople, setHeldPeople] = useState<HeldPerson[]>([]);
    const [nodeSearch, setNodeSearch] = useState<'none' | 'answered' | 'unreachable'>('none');
    const searchRef = useRef<TextInput>(null);

    // ── Data state ──────────────────────────────────────────────────────────
    const [allMembers, setAllMembers] = useState<any[]>([]);
    const [friendPubkeys, setFriendPubkeys] = useState<Set<string>>(new Set());
    const [recents, setRecents] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [creating, setCreating] = useState<string | null>(null);

    // ── Load on mount ───────────────────────────────────────────────────────
    useEffect(() => {
        if (!identity?.publicKey) return;

        const load = async () => {
            setLoading(true);
            try {
                const database = await getDb();

                // Paginated initial load — pull all non-pruned members, people only by the node's one rule (core
                // personAccountSql; the phone's copy holds no treasury column): never the system account, an escrow or a project.
                const members = await database.getAllAsync<any>(
                    `SELECT public_key, callsign, avatar_url, joined_at
                     FROM members
                     WHERE public_key != ?
                       AND (status IS NULL OR status != 'pruned')
                       AND ${personAccountSql('public_key', null)}
                     ORDER BY callsign COLLATE NOCASE ASC`,
                    [identity.publicKey]
                );
                setAllMembers(members);

                // Friends
                const friends = await getFriendsLocal(identity.publicKey);
                setFriendPubkeys(new Set(friends.map((f: any) => f.publicKey)));

                // Recents
                const recentMembers = await getRecentChatMembers(identity.publicKey, 8);
                setRecents(recentMembers);
            } catch (e) {
                console.error('[NewMessage] Load error:', e);
            } finally {
                setLoading(false);
            }
        };
        load();
    }, [identity?.publicKey]);

    useEffect(() => {
        if (!membersOnDemand) return;
        const path = searchPath(searchQuery);
        if (!path) {
            setNodeResults([]);
            setNodeSearch('none');
            return;
        }
        let cancelled = false;
        const timeout = setTimeout(async () => {
            const rows = await lookUpMembers(path);
            // Offline the held cards are the results, filtered as always.
            if (cancelled) return;
            setNodeResults(rows ?? []);
            setNodeSearch(rows === null ? 'unreachable' : 'answered');
        }, 400);
        return () => { cancelled = true; clearTimeout(timeout); };
    }, [searchQuery, membersOnDemand]);

    // Every other community this phone holds is searched too (slice S5 part 2: DESIGN-no-switch-messaging-fable.md §6 row
    // S5), from its own copy through a read-only handle (utils/held-chats.ts heldPeopleMatching), 2 letters or more.
    useEffect(() => {
        const typed = searchQuery.trim();
        if (!identity?.publicKey || typed.length < 2) { setHeldPeople([]); return; }
        let cancelled = false;
        const timeout = setTimeout(async () => {
            const found = await heldPeopleMatching(identity.publicKey, typed).catch(() => [] as HeldPerson[]);
            if (!cancelled) setHeldPeople(found);
        }, 350);
        return () => { cancelled = true; clearTimeout(timeout); };
    }, [searchQuery, identity?.publicKey]);

    // ── Search / sort (memo) ────────────────────────────────────────────────
    const filteredMembers = useMemo(() => {
        let list = allMembers;

        if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase().trim();
            list = list.filter(m =>
                m.callsign?.toLowerCase().includes(q) ||
                m.public_key?.toLowerCase().includes(q)
            );
        }

        if (nodeResults.length > 0) {
            const shown = new Set(list.map(m => m.public_key));
            list = [...list, ...nodeResults.filter(m => !shown.has(m.public_key) && m.public_key !== identity?.publicKey)];
        }

        // Friends-first sort, then alphabetical
        const sorted = [...list].sort((a, b) => {
            const aF = friendPubkeys.has(a.public_key) ? 0 : 1;
            const bF = friendPubkeys.has(b.public_key) ? 0 : 1;
            if (aF !== bF) return aF - bF;
            return (a.callsign || '').localeCompare(b.callsign || '');
        });
        // Then the people found in other communities this phone holds, each once, under the name of where they were found.
        const shown = new Set(sorted.map((m) => m.public_key));
        const elsewhere = heldPeople.filter((m) => m.public_key !== identity?.publicKey && !shown.has(m.public_key) && (shown.add(m.public_key), true));
        return [...sorted, ...elsewhere];
    }, [allMembers, searchQuery, friendPubkeys, nodeResults, heldPeople, identity?.publicKey]);

    // ── Handlers ────────────────────────────────────────────────────────────
    const handleSelectMember = useCallback(async (pubkey: string, held?: HeldPerson) => {
        if (!identity?.publicKey || creating) return;
        setCreating(pubkey);
        try {
            // Message's one rule (slice S5 part 2, utils/message-anyone.ts): an existing chat with them wins (here, in place in
            // a held community, or across), else the community shared with them: the one in use, else where they were found.
            // On a guest's look, a direct chat the member already has there opens; a new one is not theirs to start.
            const heldList = await heldCommunityList().catch(() => [] as Array<{ url: string; name: string }>);
            const heldUrls = heldList.map((h) => h.url);
            const anchor = await AsyncStorage.getItem('beanpool_anchor_url');
            const where = held?.community ?? anchor;
            // Someone blocked on this phone's own list (Marty 22 Nov, the S7 rule) is refused on every path, an existing chat
            // included (#3354 review); lists that can't be read open nothing (`nothing`), and neither falls through to a chat here.
            // Found in that community's own copy, so named by the address the phone reaches it at (utils/community-homes.ts).
            const path: MessagePath = where
                ? await messagePathOnPhone(identity.publicKey, [{ community: where, key: pubkey, name: held?.callsign ?? null }], heldUrls).catch(() => ({ open: 'nothing' as const }))
                : { open: 'nothing' };
            if (path.open === 'blocked') throw new Error(t('You have blocked this user. Messaging is disabled.'));
            if (path.open === 'switch' || (path.open === 'nothing' && where)) throw new Error(t('Please try again.'));
            const nameOf = (c: string) => heldList.find((h) => sameCommunity(h.url, c))?.name ?? held?.communityName ?? '';
            if (path.open === 'existing') {
                router.replace(existingChatRoute(path.chat, anchor, nameOf) as any);
                return;
            }
            if (path.open === 'shared' && !(anchor && sameCommunity(path.community, anchor))) {
                const conv = await startChatInPlace(identity.publicKey, path.key, path.community);
                router.replace({ pathname: '/chat/[id]', params: { id: conv.id, community: conv.community, communityName: nameOf(path.community) } });
                return;
            }
            if (path.open === 'across') {
                const opened = await openAcrossChat(path);
                if ('chatId' in opened) { router.replace(`/outside-chat/${opened.chatId}`); return; }
                if ('refused' in opened) throw new Error(opened.refused === 'uncertain' ? t('Please try again.') : acrossRefusedWords(opened.refused));
            }
            const fromNode = nodeResults.find(m => m.public_key === pubkey);
            if (fromNode) await keepCards([fromNode]);
            const apiConv = await createConversationApi('dm', [identity.publicKey, pubkey], identity.publicKey);
            router.replace(`/chat/${apiConv.id}`);
        } catch (e: any) {
            console.error('[NewMessage] Create conversation error:', e);
            setCreating(null);
            // Said, as Profile and People say it: the node's words when it refused (a paused account opens no new
            // conversation, 403 `paused`), db.ts's own sentence in the member's language when it gave none, else that
            // the phone isn't connected. Never a tap that does nothing.
            // A held result whose copy can't be opened in place just now (a move or a delete under way: db.ts isNoCopyInPlace)
            // asks for another try, never db.ts's own "switched community" sentence (#3354 review, noted).
            const isOffline = !e?.message || /off-grid|network|fetch failed|failed to fetch|offline|timeout|abort/i.test(e.message);
            Alert.alert(t('Error'), isNoCopyInPlace(e) ? t('Please try again.') : isOffline ? t('Connect to your community to start a chat.') : signedRequestWords(e.message));
        }
    }, [identity?.publicKey, creating, nodeResults]);



    // ── getItemLayout for zero-measurement scrolling ────────────────────────
    const getItemLayout = useCallback((_data: any, index: number) => ({
        length: ITEM_HEIGHT,
        offset: ITEM_HEIGHT * index,
        index,
    }), []);

    // ── Render: Member Row ──────────────────────────────────────────────────
    const renderMemberCard = useCallback(({ item }: { item: any }) => {
        const isFriend = friendPubkeys.has(item.public_key);
        const isCreating = creating === item.public_key;

        return (
            <Pressable
                accessibilityRole="button"
                style={[styles.memberCard, isCreating && styles.memberCardActive]}
                onPress={() => handleSelectMember(item.public_key, item.community ? item : undefined)}
                disabled={!!creating}
            >
                <View style={styles.memberAvatarWrap}>
                    <MemberAvatar avatarUrl={item.avatar_url} pubkey={item.public_key} callsign={item.callsign || '?'} size={44} />
                    {isFriend && (
                        <View style={styles.friendBadge}>
                            <Text style={styles.friendBadgeText}>★</Text>
                        </View>
                    )}
                </View>

                <View style={styles.memberInfo}>
                    <View style={styles.memberNameRow}>
                        <Text style={styles.memberName} numberOfLines={1}>{item.callsign || t('Unknown')}</Text>
                        {isFriend && <Text style={styles.friendLabel} numberOfLines={1}>{t('Friend')}</Text>}
                    </View>
                    <Text style={styles.memberMeta} numberOfLines={1}>
                        {item.communityName ?? joinedWords(item.joined_at)}
                    </Text>
                </View>

                {isCreating ? (
                    <ActivityIndicator size="small" color={colors.accent.primary} style={{ marginLeft: 8 }} />
                ) : (
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.text.secondary} style={{ marginLeft: 4 }} />
                )}
            </Pressable>
        );
    }, [friendPubkeys, creating, handleSelectMember]);

    // ── Render: Recents Chip ────────────────────────────────────────────────
    const renderRecentCard = useCallback(({ item }: { item: any }) => {
        const isFriend = friendPubkeys.has(item.publicKey);

        return (
            <Pressable
                accessibilityRole="button"
                style={styles.recentChip}
                onPress={() => handleSelectMember(item.publicKey)}
                disabled={!!creating}
            >
                <View style={styles.recentAvatar}>
                    <MemberAvatar avatarUrl={item.avatar_url} pubkey={item.publicKey} callsign={item.callsign || '?'} size={52} />
                </View>
                <Text style={styles.recentName} numberOfLines={1}>{item.callsign}</Text>
                {isFriend && <Text style={styles.recentStar}>★</Text>}
            </Pressable>
        );
    }, [friendPubkeys, creating, handleSelectMember]);

    const showRecents = !searchQuery.trim() && recents.length > 0;

    // ── Header component (Recents + Directory label) ────────────────────────
    const ListHeader = useMemo(() => (
        <>
            {/* The member's private contacts (DESIGN-private-contacts-fable.md §3.1): the first row, as the web's New Message. */}
            <Pressable accessibilityRole="button" testID="new-message-contacts" style={styles.contactsRow} onPress={() => router.push(hasContacts ? '/contacts' : '/contacts?start=import')}>
                <Text style={styles.contactsRowText}>{hasContacts ? t('👥 Your contacts') : t('👥 Import contacts')}</Text>
                <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text.muted} />
            </Pressable>
            <Text style={styles.contactsRowNote}>{t('Chats between two people are end-to-end encrypted.')}</Text>
            {/* Recents */}
            {showRecents && (
                <View style={styles.recentsSection}>
                    <Text style={styles.sectionTitle}>{t('💬 Recently Chatted')}</Text>
                    <FlatList
                        data={recents}
                        keyExtractor={item => item.publicKey}
                        renderItem={renderRecentCard}
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.recentsList}
                    />
                </View>
            )}

            {/* Directory Header */}
            <View style={styles.directoryHeader}>
                <Text style={styles.sectionTitle}>
                    {membersOnDemand ? pickerHeading(searchQuery) : searchQuery ? t('🔍 Results') : t('🏘️ Community Directory')}
                </Text>
                <Text style={styles.memberCount}>
                    {tn(filteredMembers.length, '{n} member', '{n} members')}
                </Text>
            </View>
        </>
    ), [showRecents, recents, searchQuery, filteredMembers.length, renderRecentCard, membersOnDemand, styles, colors, hasContacts]);

    // ── Main Return ─────────────────────────────────────────────────────────
    return (
        <SafeAreaView style={styles.safeArea} onLayout={screenKeyboard.onScreenLayout}>
            <KeyboardAvoidingView
                style={styles.container}
                behavior="padding"
                keyboardVerticalOffset={screenKeyboard.keyboardVerticalOffset}
            >
                {/* Header Bar */}
                <View style={styles.header}>
                    <Pressable style={styles.backBtn} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('Go back')}>
                        <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text.body} />
                    </Pressable>
                    <Text style={styles.title} numberOfLines={1}>{t('New Message')}</Text>
                    <View style={{ width: 40 }} />
                </View>

                {/* Search Input — pinned at the top */}
                <View style={styles.searchContainer}>
                    <MaterialCommunityIcons name="magnify" size={20} color={colors.text.muted} style={styles.searchIcon} />
                    <TextInput
                        accessibilityLabel={t('Search by callsign or public key')}
                        ref={searchRef}
                        style={styles.searchInput}
                        // On its one line: the long words only where the box is wide enough for them (walk of 25 Dec 2026).
                        onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); setSearchRoom((prev) => (prev === w ? prev : w)); }}
                        placeholder={wordsThatFit([t('Search by callsign or public key...'), t('Search')], searchRoom, NEW_MESSAGE_SEARCH_SP, fontScale)}
                        placeholderTextColor={colors.text.muted}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        autoFocus={true}
                        returnKeyType="search"
                        autoCapitalize="none"
                        autoCorrect={false}
                    />
                    {searchQuery.length > 0 && (
                        <Pressable onPress={() => setSearchQuery('')} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel={t('Clear search')}>
                            <MaterialCommunityIcons name="close-circle" size={18} color={colors.text.muted} />
                        </Pressable>
                    )}
                </View>

                {outsideOn && (
                    <Pressable style={styles.outsideRow} onPress={() => router.push('/address-card?mode=scan')} accessibilityRole="button" testID="new-message-outside">
                        <MaterialCommunityIcons name="card-account-details-outline" size={22} color={colors.accent.primary} />
                        <Text style={styles.outsideRowText}>{t('Someone in another community')}</Text>
                        <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text.muted} />
                    </Pressable>
                )}

                {/* Body */}
                {loading ? (
                    <View style={styles.shimmerContainer}>
                        {Array.from({ length: 8 }).map((_, i) => <ShimmerRow key={i} index={i} styles={styles} />)}
                    </View>
                ) : (
                    <FlatList
                        data={filteredMembers}
                        keyExtractor={item => item.public_key}
                        renderItem={renderMemberCard}
                        getItemLayout={getItemLayout}
                        contentContainerStyle={styles.list}
                        keyboardShouldPersistTaps="handled"
                        keyboardDismissMode="on-drag"
                        // ── Performance tuning for 1,000+ rows ──
                        initialNumToRender={15}
                        maxToRenderPerBatch={20}
                        windowSize={7}
                        removeClippedSubviews={Platform.OS !== 'web'}
                        ListHeaderComponent={ListHeader}
                        ListEmptyComponent={
                            <View style={styles.emptyContainer}>
                                <MaterialCommunityIcons name="account-search-outline" size={48} color={colors.border.strong} />
                                <Text style={styles.emptyTitle}>
                                    {membersOnDemand ? pickerEmpty(searchQuery, nodeSearch).title : searchQuery ? t('No members match your search') : t('No community members found')}
                                </Text>
                                <Text style={[styles.emptySubtitle, membersOnDemand && styles.emptySubtitleOnDemand]}>
                                    {membersOnDemand
                                        ? pickerEmpty(searchQuery, nodeSearch).subtitle
                                        : searchQuery
                                        ? t('Try a different callsign or public key.')
                                        : t('Sync with a node to populate your directory.')}
                                </Text>
                            </View>
                        }
                    />
                )}
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}


