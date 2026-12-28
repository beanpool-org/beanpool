import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { router, ErrorBoundary, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { leaveScreen } from '../utils/leave-screen';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    COMMUNITY_CARD_WORDS as W, communityCardFacts, communityCardName, isPeekTicket, knockTickOf, landingPostId, readCommunityCard, t, tn, word, type CommunityCard, type KnockWatchTick,
} from '@beanpool/core';
import { useStyles } from './ThemeContext';
import { useIdentity } from './IdentityContext';
import type { BeanPoolIdentity } from '../utils/identity';
import type { JoinKey } from '../utils/door-key';
import { communityOrigin } from '../utils/community-origin';
import {
    sendKnock, rememberedKnocks, cancelledKnocks, rememberKnock, forgetKnock, readKnockStatus, knockCardState, knockFormProblem,
    KNOCK_MESSAGES, KNOCK_MESSAGE_CHARS, KNOCK_CALLSIGN_CHARS, type KnockCardState, type KnockStatusResult,
} from '../utils/knock';
import { knockFromNode } from '../utils/knock-address';
import { useForumAskPicks } from '../utils/forum-ask-picks';
import { KnockForumPicker } from '../components/KnockForumPicker';
import { joinAnotherCommunity, joinedNudge, PROTECT_REDIRECT, HOME_REDIRECT } from '../utils/join-another-community';
import { joinedNudgeWords } from '../utils/joined-nudge-words';
import { joinedForListing, keepListingAfterJoin } from '../utils/listing-after-join';
import { useKnockStatusWatch } from '../utils/use-knock-status-watch';
import { copiesAtFor } from '../utils/copies-rule';
import { findLineWords } from '../components/find-community-lines';
import { welcomeLineWords } from '../components/welcome/welcome-lines';
import { failedTitle } from '../components/signed-request-lines';
import { useNotifyLine, useScreenShowing } from '../components/NotifyLine';
import { DoorRuleLine } from '../components/DoorRuleLine';
import { communityRecordNaming, linkLanding, recordAddresses } from '../utils/community-index';
import { askMemberHere } from '../utils/member-here';
import { communityRecordsReady } from '../utils/community-record';
import { openTab } from '../utils/open-tab';

export { ErrorBoundary };

/** The card screen's own words: word() keys, t()'d where shown. The card's are core's (COMMUNITY_CARD_WORDS). */
const CARD_SCREEN_WORDS = {
    title: word('COMMUNITY'),
    member: word("You're a member of {name}."),
    open: word('Open {name}'),
    noCommunity: word("This link doesn't name a community this app can open."),
} as const;

const TIMEOUT_MS = 15_000;

/**
 * A community's public card, read unsigned from the community itself (GET /api/community/card): nothing to sign for.
 * A link may name any server, and the card's name and host are only that server's claim: the host is always the one it
 * was read from (shown under the name), and a card that names another host loses its name, so no server reads as
 * another community, and a request to join is never sent to a server that looks like one it isn't.
 */
async function readCard(origin: string): Promise<CommunityCard | 'unreachable' | 'unreadable'> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
        const res = await fetch(`${origin}/api/community/card`, { signal: ctl.signal, headers: { Accept: 'application/json' } });
        if (!res.ok) return 'unreadable';
        const card = readCommunityCard(await res.json());
        if (!card) return 'unreadable';
        const host = origin.replace(/^https:\/\//, '');
        const claimed = card.host?.replace(/:443$/, '') ?? null;
        return { ...card, name: claimed && claimed !== host ? null : card.name, host };
    } catch {
        return 'unreachable';
    } finally {
        clearTimeout(timer);
    }
}

/**
 * A community's public card (front doors S15): what a stranger reads at its bare address, opened in the app by that
 * address or by the card's own Ask to join on an Android phone's browser (utils/community-card-link.ts). Member or not:
 *   - this phone's own community: "You're a member", Open it;
 *   - an account elsewhere: Ask to join, here (the request goes to the community itself, signed with the phone's key, as
 *     from Find a community: utils/knock.ts); once asked, what the community answered (waiting, a yes to join with, or
 *     ask again), as Find a community shows it; and I have an invite (People's Join Another Community, as it is: no route
 *     fills its server box, so no link can point a member's join at another server: pair-link.test.ts holds it);
 *   - an account in no community yet (waiting to be let in, slice S3): the same, but its yes goes to welcome, which joins
 *     it through the invite step so the 12 words its key has never shown come next (as Find a community's Join does);
 *   - no account yet (DESIGN-shared-listing-door-fable.md §2.3, slice A2): Ask to join {name}, here, as Find a community
 *     asks with no account (utils/knock-key.ts): the key is drafted in memory when the form opens and written to the phone
 *     only when Send is tapped, before the request goes; the phone then waits on welcome (utils/waiting-to-join.ts), whose
 *     yes joins through the invite step and shows the 12 words. The line under the button says so, in the web's words.
 *     And the first screen's own steps: an invite (I have an invite) and the ways back (Already a member).
 * Nothing is read but the community's public card; nothing is written or sent until Send is tapped.
 */
export default function CommunityCardScreen() {
    const params = useLocalSearchParams<{ node?: string; peek?: string; listing?: string }>();
    const origin = communityOrigin(params.node);
    // Opened from a shared post's screen: its link's ticket, sent with the request (shared-listing door A3), so the
    // members who answer read which listing it came after and who shared it. Nothing of it is shown here.
    const peekTicket = isPeekTicket(params.peek) ? params.peek : null;
    // Opened from a copy on the global community: the listing here it stands for (list on global G4), kept on the phone at
    // Send and opened once the yes is joined (utils/listing-after-join.ts). Nothing of it is sent or shown here.
    const listing = landingPostId(params.listing);
    const { identity, setIdentity } = useIdentity();
    const insets = useSafeAreaInsets();
    const styles = useStyles(({ theme, colors }) => StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surface.page },
        header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: theme === 'dark' ? colors.surface.card : colors.text.heading },
        backButton: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
        backIcon: { color: colors.text.inverse },
        headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: 'bold', color: colors.brand.onDark, letterSpacing: 0.5 },
        scroll: { padding: 16 },
        card: { backgroundColor: colors.surface.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border.default, padding: 16 },
        kicker: { fontSize: 13, fontWeight: '700', color: colors.text.secondary, marginBottom: 4 },
        name: { fontSize: 22, fontWeight: '800', color: colors.text.heading, marginBottom: 8 },
        host: { fontSize: 14, color: colors.text.secondary, marginTop: -6, marginBottom: 8 },
        fact: { fontSize: 15, color: colors.text.body, lineHeight: 21 },
        chip: { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.surface.subtle },
        chipText: { fontSize: 14, fontWeight: '700', color: colors.brand.primary },
        note: { fontSize: 15, color: colors.text.body, marginTop: 12, lineHeight: 21 },
        askNote: { fontSize: 15, color: colors.text.body, lineHeight: 21 },
        refusal: { fontSize: 15, color: colors.feedback.warning.fg, marginTop: 12, lineHeight: 21 },
        actions: { gap: 10, marginTop: 16 },
        primary: { minHeight: 48, paddingHorizontal: 18, borderRadius: 12, backgroundColor: colors.brand.fill, alignItems: 'center', justifyContent: 'center' },
        primaryText: { color: colors.text.inverse, fontSize: 16, fontWeight: '800', textAlign: 'center' },
        secondary: { minHeight: 48, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.card, alignItems: 'center', justifyContent: 'center' },
        secondaryText: { color: colors.text.body, fontSize: 16, fontWeight: '700', textAlign: 'center' },
        label: { fontSize: 13, fontWeight: '700', color: colors.text.secondary, marginTop: 12, marginBottom: 4 },
        input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.app, color: colors.text.heading, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
        multiline: { minHeight: 96, textAlignVertical: 'top' },
        counter: { fontSize: 12, color: colors.text.muted, alignSelf: 'flex-end', marginTop: 2 },
        formError: { fontSize: 14, color: colors.feedback.danger.fg, marginTop: 8, lineHeight: 20 },
    }));

    const [card, setCard] = useState<CommunityCard | 'loading' | 'unreachable' | 'unreadable'>('loading');
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        if (!origin) return;
        let alive = true;
        setCard('loading');
        readCard(origin).then(c => { if (alive) setCard(c); });
        return () => { alive = false; };
    }, [origin, attempt]);

    // This phone's own community; whether it has asked this one (utils/knock.ts remembers each knock), or cancelled a
    // request to it within the day; and, where it asked, what the community answered, read signed from the community
    // itself, as Find a community reads it. `asked` is null until the phone's memory is read.
    const [memberHere, setMemberHere] = useState(false);
    const [asked, setAsked] = useState<boolean | null>(null);
    const [cancelledHere, setCancelledHere] = useState(false);
    const [memberNote, setMemberNote] = useState<string | null>(null);
    useEffect(() => {
        if (!origin || !identity) return;
        let alive = true;
        // Any address of the community in front is it (addresses S5, §3.6: its signed list, kept in its record), and the phone
        // is a member there only when the community says this key is one (utils/member-here.ts): a guest visit's community in
        // front keeps Ask to join and Join.
        Promise.all([AsyncStorage.getItem('beanpool_anchor_url'), communityRecordsReady()])
            .then(async ([anchor]) => {
                if (!anchor || linkLanding(origin, anchor).kind !== 'in-use') return false;
                const record = communityRecordNaming(origin);
                return askMemberHere(record ? { using: record.using, addresses: recordAddresses(record) } : { using: anchor, addresses: [anchor] }, identity);
            })
            .then((member) => { if (alive) setMemberHere(member); })
            .catch(() => {});
        // One after the other: each forgets what has aged out of the same store.
        cancelledKnocks(identity.publicKey)
            .then(async cancelled => {
                const knocks = await rememberedKnocks(identity.publicKey);
                if (!alive) return;
                setCancelledHere(!!cancelled[origin]);
                setAsked(knocks.some(k => k.url === origin));
            })
            .catch(() => { if (alive) setAsked(false); });
        return () => { alive = false; };
    }, [origin, identity?.publicKey]);

    // The community's answer, only where this key asked it: a signed read shows a community who is asking.
    const [status, setStatus] = useState<KnockStatusResult | null>(null);
    // Read when the card knows it was asked, then by itself while this screen is in front (Damo, 9 Nov 2026: the yes showed
    // only after a manual refresh), on utils/use-knock-status-watch.ts's schedule; Check again reads at once.
    const [shown, setShown] = useState(true);
    useFocusEffect(useCallback(() => {
        setShown(true);
        return () => setShown(false);
    }, []));
    useEffect(() => { setStatus(null); }, [origin, identity?.publicKey, asked]);
    const identityRef = useRef(identity);
    identityRef.current = identity;
    const readRound = async (): Promise<KnockWatchTick> => {
        const me = identityRef.current;
        if (!origin || !me) return { kind: 'settled' };
        const r: KnockStatusResult = await readKnockStatus(origin, me)
            .catch((): KnockStatusResult => ({ ok: false, kind: 'unreachable', message: KNOCK_MESSAGES.unreachable }));
        setStatus(r);
        return knockTickOf(r);
    };
    const watch = useKnockStatusWatch(readRound, !!origin && !!identity && !!asked, `${origin ?? ''}|${identity?.publicKey ?? ''}`, shown);

    // What this key's request says here, as Find a community decides it (app/find-community.tsx stateFor).
    const knock: KnockCardState = asked === null
        ? { kind: 'checking' }
        : cancelledHere && !asked
            ? { kind: 'cancelled', note: KNOCK_MESSAGES.cancelled }
            : knockCardState(true, asked, asked ? status : undefined, memberNote);
    // Asked from this card: once the request reads as waiting, the named line "Hear when Riverside answers." under it (slice
    // N2a; core's rule says whether), in place of the old pop-up before the request went.
    const [justAsked, setJustAsked] = useState<string | null>(null);
    // One visit: a screen opened over the card and back, and the line is gone.
    const inFront = useScreenShowing();
    const notify = useNotifyLine(identity?.publicKey, inFront);
    const justAskedWaits = !!justAsked && knock.kind === 'waiting';
    useEffect(() => {
        if (justAskedWaits && justAsked) void notify.offer({ kind: 'join', name: justAsked });
    }, [justAskedWaits]);

    // The request to join: as on Find a community, to the community itself, with the phone's own key; on a phone with no
    // account, with the key this form drafted (utils/knock-key.ts).
    const [formOpen, setFormOpen] = useState(false);
    const [callsign, setCallsign] = useState((identity?.callsign ?? '').slice(0, KNOCK_CALLSIGN_CHARS));
    const [message, setMessage] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    /**
     * The key a request from a phone with no account signs with: drafted in memory when the form opens, written to the
     * phone only at Send (utils/knock-key.ts). With an account, the account's key, and nothing is drafted.
     */
    const [heldKey, setHeldKey] = useState<JoinKey | null>(null);
    // Up to three of the asker's own worldwide forum posts, for a phone that is a member there (forums F11b).
    const forumPicks = useForumAskPicks(formOpen ? 'card' : null, identity ?? null);
    useEffect(() => {
        if (!formOpen || identity) return;
        let alive = true;
        // Loaded at the tap, as the key store is only needed here.
        import('../utils/knock-key').then(m => m.knockKeyForThisPhone(heldKey)).then(k => { if (alive) setHeldKey(k); }).catch(() => {});
        return () => { alive = false; };
    }, [formOpen, !!identity]);
    const openForm = () => { setFormOpen(true); setFormError(null); };

    const send = async (c: CommunityCard) => {
        if (!origin) return;
        const problem = knockFormProblem({ callsign, message });
        if (problem) { setFormError(problem); return; }
        // The key the request signs with: the account's, or the one this form drafted, written to the phone now, before
        // the request goes out, and never taken off again on its own (utils/knock-key.ts). An account the phone has stored
        // since the form opened (an invite join in between) signs it instead, and the draft is dropped: never a second key.
        let signer: BeanPoolIdentity;
        try {
            if (identity) signer = identity;
            else {
                const { commitKnockKey, knockKeyForThisPhone } = await import('../utils/knock-key');
                signer = await commitKnockKey(await knockKeyForThisPhone(heldKey), callsign);
            }
        } catch (e: any) {
            setFormError(e?.message ? welcomeLineWords(e.message) : t('Please try again.'));
            return;
        }
        if (!identity) setIdentity(signer);
        setSending(true);
        setFormError(null);
        // Profile S2-W: knocks do not leak another community's photo
        const avatar = null;
        // From the global community only for a member there, as Find a community says it (utils/knock-address.ts): a phone
        // waiting to be let in (S3), one in a local community, or one that had no account when the form opened, names no
        // community it came from.
        const anchor = identity ? await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null) : null;
        const guest = anchor ? await import('../utils/nodes').then(m => m.isGuestNode(anchor)).catch(() => true) : false;
        // Up to three of the asker's own worldwide forum posts, only when picked (F11b): otherwise the same request as before.
        const forum = forumPicks.sendFor(signer.publicKey);
        const r = await sendKnock(origin, signer, { callsign, message, avatar, peek: peekTicket, ...(forum ? { forum } : {}) }, knockFromNode(anchor, guest));
        setSending(false);
        if (r.kind === 'waiting' || r.kind === 'invited') {
            await rememberKnock(signer.publicKey, { url: origin, name: c.name });
            // A phone that allows notifications and is waiting to be let in sends its token to the community it just asked, so
            // the yes buzzes it, again where an earlier request there ended (web push W4; utils/push-registrations.ts
            // registerAfterKnock). Never asks for permission.
            void import('../services/push-notifications').then((m) => m.registerAfterKnock(origin)).catch(() => {});
            if (listing) await keepListingAfterJoin(origin, listing).catch(() => {});
            setFormOpen(false);
            setMessage('');
            // Asked from a phone that had no account: it is waiting to be let in now, and welcome is where it waits (its
            // waiting mode: this request, Check again, and a yes joined through the invite step, then the 12 words).
            if (!identity && !(await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null))) {
                router.replace('/welcome');
                return;
            }
            // Read what it says now: waiting, or a yes with its invite. The old answer goes first (as Check again does), so the
            // card shows "checking", never the earlier request's "no longer open" and a second Ask, while the read is out.
            setJustAsked(communityCardName(c, { t }));
            setAsked(true);
            setStatus(null);
            watch.restart();
        } else if (r.kind === 'member') {
            setFormOpen(false);
            setMemberNote(r.message);
        } else {
            setFormError(r.message);
        }
    };

    // A yes: join with its invite, as from Find a community (app/find-community.tsx join).
    const [joining, setJoining] = useState(false);
    const join = async (c: CommunityCard, invite: string) => {
        if (!identity || !origin) return;
        const returnUrl = await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null);
        if (!returnUrl) {
            // No community yet (waiting to be let in, slice S3), as Find a community's Join does: welcome joins it through
            // the invite step, so the wizard shows Your Photo and then the 12 words this key has never shown. Handed over
            // in memory, never by a link.
            (await import('../utils/waiting-to-join')).handKnockYesToWelcome({ url: origin, invite, name: c.name }, identity.publicKey);
            router.replace('/welcome');
            return;
        }
        setJoining(true);
        try {
            const joined = await joinAnotherCommunity({ targetUrl: origin, code: invite, identity, returnUrl, knownName: c.name });
            await forgetKnock(identity.publicKey, origin);
            // The yes this phone asked for is joined: a listing it asked from opens once Home has nothing else to show.
            await joinedForListing(origin).catch(() => {});
            const nudge = joinedNudgeWords(joinedNudge(joined.name, await copiesAtFor(joined.url)), joined.name);
            Alert.alert(nudge.title, nudge.body, [
                { text: nudge.later, onPress: () => router.replace({ pathname: '/profile-setup', params: { redirect: HOME_REDIRECT } }) },
                // Only where each community keeps its own sign-in copy (a build without a key vault).
                ...(nudge.protect
                    ? [{ text: nudge.protect, onPress: () => router.replace({ pathname: '/profile-setup', params: { redirect: PROTECT_REDIRECT } }) }]
                    : []),
            ], { cancelable: false });
        } catch (e: any) {
            // The redeem's own words (the community's) as given; the phone's in the member's language. A lost answer's line
            // says they may have joined: its title says no answer, never "Couldn't join" (failedTitle).
            const line = e?.message ? welcomeLineWords(e.message) : t('Please try again.');
            Alert.alert(failedTitle(line, t("Couldn't join")), line);
        } finally {
            setJoining(false);
        }
    };

    const leave = () => leaveScreen(router, 'community-card');
    const welcome = (mode: 'create' | 'member') => router.replace({ pathname: '/welcome', params: { mode } });

    /** The request's form: the same for an account and for none (whose key Send writes first). */
    const askForm = (c: CommunityCard) => (
        <View>
            <Text style={styles.label}>{t('Your name')}</Text>
            <TextInput style={styles.input} value={callsign} onChangeText={v => setCallsign(v.slice(0, KNOCK_CALLSIGN_CHARS))}
                maxLength={KNOCK_CALLSIGN_CHARS} autoCapitalize="words" accessibilityLabel={t('Your name')} />
            <Text style={styles.label}>{t('A few words about yourself')}</Text>
            <TextInput style={[styles.input, styles.multiline]} value={message} multiline
                onChangeText={v => setMessage(Array.from(v).slice(0, KNOCK_MESSAGE_CHARS).join(''))}
                placeholder={t("Where you live, what you'd like to share or learn")} accessibilityLabel={t('A few words about yourself')} />
            <Text style={styles.counter}>{Array.from(message).length}/{KNOCK_MESSAGE_CHARS}</Text>
            <KnockForumPicker picks={forumPicks} testID="card-forum-picker" />
            {!!formError && <Text style={styles.formError} accessibilityLiveRegion="polite">{findLineWords(formError)}</Text>}
            <View style={styles.actions}>
                <Pressable style={[styles.primary, sending && { opacity: 0.6 }]} onPress={() => send(c)} disabled={sending} accessibilityRole="button">
                    <Text style={styles.primaryText}>{sending ? t('Sending…') : t('Send')}</Text>
                </Pressable>
                <Pressable style={styles.secondary} onPress={() => { setFormOpen(false); setFormError(null); }} accessibilityRole="button">
                    <Text style={styles.secondaryText}>{t('Cancel')}</Text>
                </Pressable>
            </View>
        </View>
    );

    const body = () => {
        if (!origin) return <Text style={styles.note}>{t(CARD_SCREEN_WORDS.noCommunity)}</Text>;
        if (card === 'loading') return <ActivityIndicator style={{ marginTop: 24 }} />;
        if (card === 'unreachable' || card === 'unreadable') {
            return (
                <View>
                    <Text style={styles.refusal}>{card === 'unreachable' ? t(KNOCK_MESSAGES.unreachable) : t(KNOCK_MESSAGES.unreadable)}</Text>
                    <View style={styles.actions}>
                        <Pressable style={styles.secondary} onPress={() => setAttempt(n => n + 1)} accessibilityRole="button">
                            <Text style={styles.secondaryText}>{t('Try again')}</Text>
                        </Pressable>
                    </View>
                </View>
            );
        }
        const name = communityCardName(card, { t });
        const facts = communityCardFacts(card, { t, tn });
        return (
            <View style={styles.card} testID="community-card">
                <Text style={styles.kicker}>{t(W.kicker)}</Text>
                <Text style={styles.name} accessibilityRole="header" testID="community-card-name">{name}</Text>
                {/* The address it was read from, never the card's own word for it: the name is a claim. */}
                {!!card.host && name !== card.host && <Text style={styles.host} testID="community-card-host">{card.host}</Text>}
                {!!facts.members && <Text style={styles.fact} testID="community-card-members">{facts.members}</Text>}
                {!!facts.area && <Text style={styles.fact} testID="community-card-area">{facts.area}</Text>}
                <View style={styles.chip}><Text style={styles.chipText} testID="community-card-joining">{facts.joining}</Text></View>
                {/* The rule, where this community confirms its members: the sentence its join screen says (Marty, 3 Nov). */}
                <DoorRuleLine url={origin} testID="community-card-rule" />

                {memberHere ? (
                    <View>
                        <Text style={styles.note}>{t(CARD_SCREEN_WORDS.member, { name })}</Text>
                        <View style={styles.actions}>
                            <Pressable style={styles.primary} onPress={() => router.replace('/')} accessibilityRole="button" testID="community-card-open">
                                <Text style={styles.primaryText}>{t(CARD_SCREEN_WORDS.open, { name })}</Text>
                            </Pressable>
                        </View>
                    </View>
                ) : identity ? (
                    <View>
                        {knock.kind === 'checking' && <ActivityIndicator style={{ marginTop: 12, alignSelf: 'flex-start' }} testID="community-card-checking" />}
                        {'note' in knock && !!knock.note && (
                            <Text style={knock.kind === 'refused' || knock.kind === 'unreachable' ? styles.refusal : styles.note} testID="community-card-asked">
                                {findLineWords(knock.note)}
                            </Text>
                        )}
                        {knock.kind === 'waiting' && notify.view}
                        {knock.kind === 'unreachable' && (
                            <View style={styles.actions}>
                                <Pressable style={styles.secondary} onPress={() => { setStatus(null); void watch.readNow(); }} accessibilityRole="button" testID="community-card-check-again">
                                    <Text style={styles.secondaryText}>{t('Check again')}</Text>
                                </Pressable>
                            </View>
                        )}
                        {knock.kind === 'invited' && (
                            <View style={styles.actions}>
                                <Pressable style={[styles.primary, joining && { opacity: 0.6 }]} onPress={() => join(card, knock.invite)} disabled={joining}
                                    accessibilityRole="button" testID="community-card-join">
                                    <Text style={styles.primaryText}>{joining ? t('Joining…') : t('Join {name}', { name })}</Text>
                                </Pressable>
                            </View>
                        )}
                        {/* Ask to join: nothing asked, no answer came, or a refusal that asking again could get past. */}
                        {card.joining === 'requests' && (knock.kind === 'ask' || (knock.kind === 'refused' && knock.canAsk)) && !formOpen && (
                            <View style={styles.actions}>
                                <Pressable style={styles.primary} onPress={openForm} accessibilityRole="button" testID="community-card-ask">
                                    <Text style={styles.primaryText}>{t(W.askName, { name })}</Text>
                                </Pressable>
                            </View>
                        )}
                        {formOpen && askForm(card)}
                        {!formOpen && (
                            <View style={styles.actions}>
                                <Pressable style={styles.secondary} accessibilityRole="button" testID="community-card-invite"
                                    onPress={() => openTab({ pathname: '/(tabs)/people', params: { view: 'invites' } })}>
                                    <Text style={styles.secondaryText}>{t(W.haveInvite)}</Text>
                                </Pressable>
                            </View>
                        )}
                    </View>
                ) : (
                    <View>
                        {/* No account: Ask to join makes it here, at Send, as the web's card says (A1). */}
                        {card.joining === 'requests' && !formOpen && (
                            <View style={styles.actions}>
                                <Pressable style={styles.primary} onPress={openForm} accessibilityRole="button" testID="community-card-ask">
                                    <Text style={styles.primaryText}>{t(W.askName, { name })}</Text>
                                </Pressable>
                                <Text style={styles.askNote} testID="community-card-ask-note">{t(W.askNote, { name })}</Text>
                            </View>
                        )}
                        {formOpen && askForm(card)}
                        {!formOpen && (
                            <View style={styles.actions}>
                                <Pressable style={card.joining === 'requests' ? styles.secondary : styles.primary} onPress={() => welcome('create')} accessibilityRole="button" testID="community-card-invite">
                                    <Text style={card.joining === 'requests' ? styles.secondaryText : styles.primaryText}>{t(W.haveInvite)}</Text>
                                </Pressable>
                                <Pressable style={styles.secondary} onPress={() => welcome('member')} accessibilityRole="button" testID="community-card-signin">
                                    <Text style={styles.secondaryText}>{t(W.member)}</Text>
                                </Pressable>
                            </View>
                        )}
                    </View>
                )}
            </View>
        );
    };

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <StatusBar style="light" />
            <View style={styles.header}>
                <Pressable onPress={leave} style={styles.backButton} accessibilityRole="button" accessibilityLabel={t('Back')}>
                    <MaterialCommunityIcons name="arrow-left" size={26} color={styles.backIcon.color} />
                </Pressable>
                <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityRole="header">{t(CARD_SCREEN_WORDS.title)}</Text>
                <View style={{ width: 48 }} />
            </View>
            <KeyboardAwareScrollView contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]} keyboardShouldPersistTaps="handled" bottomOffset={16}>
                {body()}
            </KeyboardAwareScrollView>
        </SafeAreaView>
    );
}
