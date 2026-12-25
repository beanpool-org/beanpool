import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Linking } from 'react-native';
import { Alert } from '../utils/keyboard-alert';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { router, ErrorBoundary, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { leaveScreen } from '../utils/leave-screen';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { useTheme, useStyles } from './ThemeContext';
import { useIdentity } from './IdentityContext';
import type { BeanPoolIdentity } from '../utils/identity';
import {
    fetchCommunities, fetchGlobalHome, watchPlace, unwatchPlace, communityLabel, communityFacts, notAnsweringLine, promiseLine,
    type DirectoryCommunity, type PlaceWatch, type Point,
} from '../utils/community-directory';
import {
    sendKnock, readKnockStatus, rememberedKnocks, rememberKnock, forgetKnock, knockCardState, knockFormProblem, cancelKnock, cancelledKnocks,
    KNOCK_MESSAGES, KNOCK_MESSAGE_CHARS, KNOCK_CALLSIGN_CHARS, type KnockStatusResult, type RememberedKnock, type KnockCardState,
} from '../utils/knock';
import { joinAnotherCommunity, joinedNudge, PROTECT_REDIRECT, HOME_REDIRECT } from '../utils/join-another-community';
import { joinedForListing } from '../utils/listing-after-join';
import { knockAddressFrom, knockFromNode, knockScanTarget } from '../utils/knock-address';
import { handScannedInvite, scannedInviteGoesToRoot } from '../utils/scanned-invite';
import type { JoinKey } from '../utils/door-key';
import { claimProbeOrigin } from '../utils/claim-link';
import { readClaimStatus } from '../utils/node-claim';
import { FIND_COMMUNITY_WORDS, NOT_HERE_TYPE_YOUR_TOWN, TYPE_YOUR_TOWN, combineKnockTicks, findCommunityState, knockTickOf, t, type AddressResult, type KnockWatchTick, PLACE_CIRCLE_WORDS } from '@beanpool/core';
import { useKnockStatusWatch } from '../utils/use-knock-status-watch';
import { useForumAskPicks } from '../utils/forum-ask-picks';
import { KnockForumPicker } from '../components/KnockForumPicker';
import { AddressSearch } from '../components/AddressSearch';
import { SetUpServerRow } from '../components/SetUpServerRow';
import { NoOwnerCard, type OwnerlessServer } from '../components/NoOwnerCard';
import { readTypedPlace, saveTypedPlace, forgetTypedPlace, LOCATION_NOTES, type TypedPlace } from '../utils/typed-place';
import { joinedNudgeWords } from '../utils/joined-nudge-words';
import { copiesAtFor } from '../utils/copies-rule';
import { findLineWords, findTownSearchWords, nearWords } from '../components/find-community-lines';
import { welcomeLineWords } from '../components/welcome/welcome-lines';
import { failedTitle } from '../components/signed-request-lines';
import { useNotifyLine, useScreenShowing } from '../components/NotifyLine';
import { DoorRuleLine } from '../components/DoorRuleLine';
import { communityRecordByKey, directoryRowCommunity, recordAddresses } from '../utils/community-index';
import { askMemberHere, directoryRowDoor } from '../utils/member-here';
import { communityRecordsReady } from '../utils/community-record';
import { twoParagraphs } from '../utils/alert-words';
import { readPhoneOwnPosition } from '../utils/device-position';

export { ErrorBoundary };

/** core's links to the town search: word() keys, t()'d where shown. */
const LINES = { typeYourTown: TYPE_YOUR_TOWN, notHereTypeYourTown: NOT_HERE_TYPE_YOUR_TOWN };

const LIST_LIMIT = 20;

/**
 * Find a community near you (design §3.2–§3.5), reached from the worldwide community's Market card.
 *
 * Communities near the phone (or by name), each with "Ask to join": a knock sent to THAT community's own address,
 * signed with the member's own key (utils/knock.ts). The answers to this phone's knocks are read from those
 * communities only; an invite that comes back is joined with one tap through the ordinary invite path
 * (utils/join-another-community.ts). Nothing near? Watch the place, or start a community.
 *
 * "Near" is the phone's location, or a town the member typed instead (Marty, 14 Oct: utils/typed-place.ts, with the
 * shared address search); the name box below is for a community whose name they know. `?town=1` opens the town box
 * (the Home card's "or type your town"); Cancel closes it, leaving the place as it was. A place from the phone's
 * location keeps a quiet "Not here? Type your town".
 *
 * With no account on the phone (DESIGN-account-without-global-fable.md §2.4, slice S3; the first screen's "Know a community
 * near you? Ask to join it"): the community's address, typed or scanned, and Ask to join it. The list of communities near
 * you is the global community's directory and is not read: nothing of ours is asked. The knock's key is drafted when its
 * form opens and written to the phone when Send is tapped (utils/knock-key.ts); from then the phone waits on welcome's
 * waiting mode (utils/waiting-to-join.ts). A typed or scanned address works for an account too, for a community the list
 * doesn't have. A knock says it came from the global community only from a member there (utils/knock-address.ts).
 */
export default function FindCommunityScreen() {
    const { colors } = useTheme();
    const insets = useSafeAreaInsets();
    const { identity, setIdentity } = useIdentity();
    const pubkey = identity?.publicKey ?? null;
    const params = useLocalSearchParams<{ town?: string }>();

    const styles = useStyles(({ theme, colors }) => StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surface.page },
        header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 56, borderBottomWidth: 1, borderBottomColor: colors.border.default, backgroundColor: theme === 'dark' ? colors.surface.card : colors.text.heading },
        backButton: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' },
        // In capitals in the words, never a textTransform (the phone's rules, not the language's).
        headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: 'bold', color: colors.brand.onDark, letterSpacing: 0.5 },
        scroll: { padding: 16 },
        lead: { fontSize: 15, color: colors.text.body, lineHeight: 21, marginBottom: 12 },
        sectionLabel: { fontSize: 12, fontWeight: 'bold', color: colors.text.secondary, letterSpacing: 1, marginTop: 20, marginBottom: 8, marginLeft: 4 },
        searchBox: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.card, paddingLeft: 12 },
        searchInput: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 16, color: colors.text.body, paddingVertical: 8, paddingHorizontal: 8 },
        placeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12 },
        placeName: { fontSize: 15, fontWeight: '700', color: colors.text.heading, flexShrink: 1 },
        linkBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4, marginTop: 10 },
        linkText: { fontSize: 15, fontWeight: '600', color: colors.text.link, textDecorationLine: 'underline' },
        pillBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', minHeight: 48, paddingHorizontal: 16, borderRadius: 24, borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.card, marginTop: 10 },
        pillText: { fontSize: 15, fontWeight: '700', color: colors.text.body, flexShrink: 1 },
        card: { backgroundColor: colors.surface.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border.default, padding: 14, marginBottom: 10 },
        name: { fontSize: 17, fontWeight: '800', color: colors.text.heading },
        facts: { fontSize: 13, color: colors.text.secondary, marginTop: 2, lineHeight: 18 },
        /** "Not answering lately" under the name: the facts' size and colour, set apart by its slant alone. */
        quiet: { fontStyle: 'italic' },
        contact: { fontSize: 13, color: colors.brand.primary, marginTop: 4, textDecorationLine: 'underline' },
        note: { fontSize: 14, color: colors.text.body, marginTop: 8, lineHeight: 20 },
        refusal: { fontSize: 14, color: colors.feedback.warning.fg, marginTop: 8, lineHeight: 20 },
        actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
        primary: { minHeight: 48, paddingHorizontal: 18, borderRadius: 12, backgroundColor: colors.brand.fill, alignItems: 'center', justifyContent: 'center' },
        primaryText: { color: colors.text.inverse, fontSize: 15, fontWeight: '800', textAlign: 'center' },
        secondary: { minHeight: 48, paddingHorizontal: 18, borderRadius: 12, borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.card, alignItems: 'center', justifyContent: 'center' },
        secondaryText: { color: colors.text.body, fontSize: 15, fontWeight: '700', textAlign: 'center' },
        label: { fontSize: 13, fontWeight: '700', color: colors.text.secondary, marginTop: 10, marginBottom: 4 },
        input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.border.strong, backgroundColor: colors.surface.app, color: colors.text.heading, fontSize: 16, paddingHorizontal: 12, paddingVertical: 10 },
        multiline: { minHeight: 96, textAlignVertical: 'top' },
        counter: { fontSize: 12, color: colors.text.muted, alignSelf: 'flex-end', marginTop: 2 },
        formError: { fontSize: 14, color: colors.feedback.danger.fg, marginTop: 8, lineHeight: 20 },
        empty: { fontSize: 15, color: colors.text.body, lineHeight: 22, paddingVertical: 12 },
        row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10 },
        rowText: { flex: 1, minWidth: 0 },
        rowTitle: { fontSize: 16, fontWeight: '600', color: colors.text.heading },
        rowSub: { fontSize: 13, color: colors.text.secondary, marginTop: 2, lineHeight: 18 },
        divider: { borderTopWidth: 1, borderTopColor: colors.border.default },
    }));

    // ── Where "near" is ─────────────────────────────────────────────────────────────────────────────────
    const [point, setPoint] = useState<Point | null>(null);
    const [locating, setLocating] = useState(false);
    const [locationNote, setLocationNote] = useState<string | null>(null);
    // A town the member typed instead (utils/typed-place.ts): it wins over the phone's place until "Use my location".
    const [typed, setTyped] = useState<TypedPlace | null>(null);
    const [townOpen, setTownOpen] = useState(params.town === '1');

    useEffect(() => {
        // With no account there is no list to place: nothing about where the phone is is read.
        if (!pubkey) return;
        let alive = true;
        readTypedPlace().then(async t => {
            if (!alive) return;
            if (t) { setTyped(t); setPoint({ lat: t.lat, lng: t.lng }); return; }
            // Only a location the phone already may read: this screen asks when the member taps "Use my location".
            const { status } = await Location.getForegroundPermissionsAsync();
            if (status !== 'granted') return;
            const last = await Location.getLastKnownPositionAsync();
            if (alive && last) setPoint(was => was ?? { lat: last.coords.latitude, lng: last.coords.longitude });
        }).catch(() => {});
        return () => { alive = false; };
    }, [pubkey]);

    const pickTown = async (r: AddressResult) => {
        const t = await saveTypedPlace(r);
        if (!t) return;
        setTyped(t);
        setPoint({ lat: t.lat, lng: t.lng });
        setTownOpen(false);
        setLocationNote(null);
    };

    const locateMe = async () => {
        setLocating(true);
        setLocationNote(null);
        try {
            const now = await Location.getForegroundPermissionsAsync();
            let status = now.status;
            if (status !== 'granted' && now.canAskAgain) status = (await Location.requestForegroundPermissionsAsync()).status;
            if (status !== 'granted') {
                setLocationNote(LOCATION_NOTES.off);
                setTownOpen(true);
                return;
            }
            let point: { lat: number; lng: number } | null = null;
            try {
                const here = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
                point = { lat: here.coords.latitude, lng: here.coords.longitude };
            } catch {
                // None, as on a phone without Google Play services: the phone's own providers (utils/device-position.ts).
                const plain = await readPhoneOwnPosition();
                point = plain ? { lat: plain.latitude, lng: plain.longitude } : null;
            }
            if (!point) throw new Error('no position');
            setPoint(point);
            setTyped(null);
            setTownOpen(false);
            void forgetTypedPlace();
        } catch {
            setLocationNote(LOCATION_NOTES.failed);
            setTownOpen(true);
        } finally {
            setLocating(false);
        }
    };

    // ── The list ────────────────────────────────────────────────────────────────────────────────────────
    const [query, setQuery] = useState('');
    const [communities, setCommunities] = useState<DirectoryCommunity[] | null>(null);
    const [listError, setListError] = useState<string | null>(null);
    // When the node last fetched the directory: until it has, an empty list is unknown, never "none" (M3).
    const [listFetchedAt, setListFetchedAt] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const listAsk = useRef(0);

    const loadList = useCallback(async () => {
        const mine = ++listAsk.current;
        setLoading(true);
        const r = await fetchCommunities({ point, q: query.trim() || undefined, limit: LIST_LIMIT });
        if (mine !== listAsk.current) return;
        setLoading(false);
        if (r.ok) { setCommunities(r.value.communities); setListFetchedAt(r.value.fetchedAt); setListError(null); }
        else { setCommunities([]); setListError(r.message); }
    }, [point, query]);

    useEffect(() => {
        // The global community's directory, read only for an account (S3): with none, the address box and Scan a code.
        if (!pubkey) return;
        const t = setTimeout(loadList, query ? 400 : 0);
        return () => clearTimeout(t);
    }, [loadList, query, pubkey]);

    // ── A typed server address with no owner yet: "Claim ‹name›" (utils/node-claim.ts) ─────────────────────
    // Asked only for an address, never a name, and offered only while that server answers that it has no owner: a
    // community with an owner never shows it.
    // The name is the server's, cleaned (node-claim.ts cleanClaimName), or the address's host when it gave none.
    const [claimable, setClaimable] = useState<OwnerlessServer | null>(null);
    useEffect(() => {
        const origin = claimProbeOrigin(query);
        setClaimable(null);
        if (!origin) return;
        let alive = true;
        const t = setTimeout(async () => {
            const s = await readClaimStatus(origin);
            if (alive && s.kind === 'unclaimed') setClaimable({ origin, name: s.communityName, codeId: s.codeId });
        }, 500);
        return () => { alive = false; clearTimeout(t); };
    }, [query]);

    // ── This phone's knocks, and their answers ──────────────────────────────────────────────────────────
    const [asked, setAsked] = useState<RememberedKnock[]>([]);
    const [statuses, setStatuses] = useState<Record<string, KnockStatusResult | null>>({});
    const [members, setMembers] = useState<Record<string, string>>({});
    // Requests this key cancelled within the day (utils/knock.ts cancelledKnocks): said so, and not asked again yet.
    const [cancelled, setCancelled] = useState<Record<string, number>>({});
    // The community just asked here: once its request reads as waiting, the named line "Hear when Riverside answers." under
    // it (slice N2a; core's rule says whether), in place of the old pop-up before the request went.
    const [justAsked, setJustAsked] = useState<{ url: string; name: string } | null>(null);
    // One visit: a screen opened over this one (a community's card) and back, and the line is gone.
    const inFront = useScreenShowing();
    const notify = useNotifyLine(pubkey, inFront);
    // The community in front, once the records are read: a row whose key is one of the phone's communities opens it
    // (addresses S5, §3.6; community-index.ts directoryRowCommunity), whatever address the row carries.
    const [anchorNow, setAnchorNow] = useState<string | null | undefined>(undefined);
    useEffect(() => {
        let alive = true;
        Promise.all([AsyncStorage.getItem('beanpool_anchor_url'), communityRecordsReady()])
            .then(([anchor]) => { if (alive) setAnchorNow(anchor); })
            .catch(() => { if (alive) setAnchorNow(null); });
        return () => { alive = false; };
    }, []);
    // Whether this phone is a member of each row's community that is one of its own (utils/member-here.ts): asked of the
    // community once per row key while the screen is open, never by a record alone. Until it answers, the row knocks.
    const [memberAt, setMemberAt] = useState<Record<string, boolean>>({});
    const memberAsked = useRef(new Set<string>());
    // Which account the asks are for: an answer is kept while the phone shows the account it was asked for, whatever list
    // run asked it (a search, the place arriving or Try again reloads the list while an ask is out: #3251 review, its key
    // stayed asked and the member's own row knocked for the rest of the visit). Another account: every row is asked again,
    // and an earlier account's answer never lands.
    const memberAccount = useRef(0);
    useEffect(() => { memberAccount.current += 1; memberAsked.current.clear(); setMemberAt({}); }, [pubkey]);
    useEffect(() => () => { memberAccount.current += 1; }, []);
    useEffect(() => {
        if (anchorNow === undefined || !communities) return;
        const account = memberAccount.current;
        for (const c of communities) {
            const record = communityRecordByKey(c.key);
            if (!record || memberAsked.current.has(c.key)) continue;
            memberAsked.current.add(c.key);
            void askMemberHere({ using: record.using, addresses: recordAddresses(record) }, identity)
                .then((member) => { if (account === memberAccount.current) setMemberAt((m) => ({ ...m, [c.key]: member })); });
        }
    }, [communities, anchorNow, identity]);
    const [opening, setOpening] = useState<string | null>(null);
    /** Open a community the phone is a member of from its row: the one switch to the address it uses, then the newest list asked. */
    const openMine = async (mine: { using: string; askList: boolean }) => {
        // Loaded at the tap: the switch and the check bring the whole sync with them, which this screen needs only then.
        const [{ communitySwitchUnderWay, switchCommunity }, { askNewestListOnce }] = await Promise.all([
            import('../utils/use-communities'), import('../utils/address-verify'),
        ]);
        if (opening || communitySwitchUnderWay()) return;
        setOpening(mine.using);
        try {
            await switchCommunity(mine.using);
        } catch (e) {
            console.warn('[Find] Could not open a community this phone has', e);
        } finally {
            setOpening(null);
        }
        // The row named an address the kept list lacks: the community's own address is asked for the newest list, once.
        if (mine.askList) askNewestListOnce(mine.using).catch(() => {});
    };
    // The community in front listed at an address its kept list lacks: its own address is asked for the newest list, once per
    // community in front per app open (address-verify.ts askNewestListOnce), however many searches reload the rows.
    useEffect(() => {
        if (!anchorNow || !communities) return;
        if (communities.some((c) => { const m = directoryRowCommunity(c, anchorNow); return !!m && m.inFront && m.askList; })) {
            import('../utils/address-verify').then((m) => m.askNewestListOnce(anchorNow)).catch(() => {});
        }
    }, [communities, anchorNow]);

    const readStatus = useCallback(async (url: string, signer?: BeanPoolIdentity) => {
        const key = signer ?? identity;
        if (!key) return;
        setStatuses(s => ({ ...s, [url]: null }));
        const r = await readKnockStatus(url, key);
        setStatuses(s => ({ ...s, [url]: r }));
    }, [identity]);

    useEffect(() => {
        if (!pubkey) return;
        let alive = true;
        rememberedKnocks(pubkey).then(list => { if (alive) setAsked(list); });
        cancelledKnocks(pubkey).then(c => { if (alive) setCancelled(c); });
        return () => { alive = false; };
    }, [pubkey]);

    // Only the communities this key asked (a signed read shows a community who is asking): each when the list is here, then by
    // itself while this screen is in front (Damo, 9 Nov 2026: the yes showed only after a manual refresh), on
    // utils/use-knock-status-watch.ts's schedule. One that has its answer is not asked again; Check again still reads one.
    const [shown, setShown] = useState(true);
    useFocusEffect(useCallback(() => {
        setShown(true);
        return () => setShown(false);
    }, []));
    const statusesRef = useRef(statuses);
    statusesRef.current = statuses;
    const askedRef = useRef(asked);
    askedRef.current = asked;
    const identityRef = useRef(identity);
    identityRef.current = identity;
    const readRound = async (): Promise<KnockWatchTick> => {
        const me = identityRef.current;
        if (!me) return { kind: 'settled' };
        const ticks = await Promise.all(askedRef.current.map(async (k): Promise<KnockWatchTick> => {
            const held = statusesRef.current[k.url];
            if (held && knockTickOf(held).kind === 'settled') return { kind: 'settled' };
            const r = await readKnockStatus(k.url, me);
            setStatuses(s => ({ ...s, [k.url]: r }));
            return knockTickOf(r);
        }));
        return combineKnockTicks(ticks);
    };
    // Keyed on each request (its address and when it was sent), not on the addresses: Ask to join again to a community whose
    // earlier request has its answer is a new request there, and the watcher begins again for it (round 2 of #3009).
    useKnockStatusWatch(readRound, !!pubkey && asked.length > 0, `${pubkey ?? ''}|${asked.map(a => `${a.url} ${a.sentAt}`).join(' ')}`, shown);

    // ── Watches ─────────────────────────────────────────────────────────────────────────────────────────
    const [watches, setWatches] = useState<PlaceWatch[] | null>(null);
    const [watchNote, setWatchNote] = useState<string | null>(null);
    const [watchBusy, setWatchBusy] = useState(false);
    /**
     * Whether the phone is in a community. An account that is a member nowhere yet (waiting to be let in, S3) sends the
     * global community nothing signed with its key: no watches are read or kept for it.
     */
    const [inCommunity, setInCommunity] = useState(false);
    useEffect(() => {
        if (!pubkey) { setInCommunity(false); return; }
        let alive = true;
        AsyncStorage.getItem('beanpool_anchor_url').then(a => { if (alive) setInCommunity(!!a); }).catch(() => {});
        return () => { alive = false; };
    }, [pubkey]);

    useEffect(() => {
        if (!identity || !inCommunity) return;
        let alive = true;
        fetchGlobalHome(point, identity).then(r => {
            if (alive && r.ok) setWatches(r.value.watches);
        });
        return () => { alive = false; };
    }, [identity, point, inCommunity]);

    const watchHere = async () => {
        if (!identity || !point) return;
        setWatchBusy(true);
        setWatchNote(null);
        const r = await watchPlace(identity, point);
        setWatchBusy(false);
        if (r.ok) {
            setWatches(w => [...(w ?? []).filter(x => x.id !== r.value.id), r.value]);
            setWatchNote(t("Done. You'll be told when a community starts near here."));
        } else {
            setWatchNote(findLineWords(r.message));
        }
    };

    const helpHere = async () => {
        if (!identity || !point) return;
        setWatchBusy(true);
        setWatchNote(null);
        const r = await watchPlace(identity, point, undefined, { wouldHelp: true });
        setWatchBusy(false);
        if (r.ok) {
            setWatches(w => [...(w ?? []).filter(x => x.id !== r.value.id), r.value]);
            setWatchNote(t(PLACE_CIRCLE_WORDS.helpDone));
        } else {
            setWatchNote(findLineWords(r.message));
        }
    };

    const stopWatching = async (id: string) => {
        if (!identity) return;
        const r = await unwatchPlace(identity, id);
        if (r.ok) setWatches(w => (w ?? []).filter(x => x.id !== id));
        else setWatchNote(findLineWords(r.message));
    };

    // ── Scan a code (S3): a community's QR (its address, its card, its door) fills the address box. An invite's goes as
    // that invite opened as a link goes: for a phone in a community, the root layout's "Switch Nodes?" (utils/scanned-invite.ts),
    // since the root guard takes a member off welcome; with no account, or waiting to be let in, the first screen's invite
    // step, as it is. The camera loads, and is asked for, only at the tap. ────────────────────────────────────────────
    const [Scanner, setScanner] = useState<null | typeof import('../components/ScanCodeModal').default>(null);
    const openScanner = async () => {
        const m = await import('../components/ScanCodeModal');
        setScanner(() => m.default);
    };
    const goWithInvite = async (raw: string) => {
        // Read at the scan, not from `inCommunity`: a member's invite is never sent to welcome before that read is back.
        const anchorUrl = identity ? await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null) : null;
        if (scannedInviteGoesToRoot({ hasIdentity: !!identity, anchorUrl })) handScannedInvite(raw);
        else router.push({ pathname: '/welcome', params: { invite: raw } });
    };
    const onScanned = (data: string): boolean => {
        const target = knockScanTarget(data);
        if (!target) return false;
        setScanner(null);
        if (target.kind === 'invite') {
            void goWithInvite(target.raw);
            return true;
        }
        setQuery(target.origin.replace(/^https:\/\//, ''));
        return true;
    };

    // ── Asking, and joining ─────────────────────────────────────────────────────────────────────────────
    const [openForm, setOpenForm] = useState<string | null>(null);
    const [callsign, setCallsign] = useState(identity?.callsign ?? '');
    const [message, setMessage] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [sending, setSending] = useState(false);
    const [joining, setJoining] = useState<string | null>(null);
    /**
     * The key a knock from a phone with no account signs with (utils/knock-key.ts): drafted in memory when the form opens,
     * written to the phone only at Send. With an account, the account's key, and nothing is drafted.
     */
    const [heldKey, setHeldKey] = useState<JoinKey | null>(null);
    // Up to three of the asker's own worldwide forum posts, for a phone that is a member there (forums F11b).
    const forumPicks = useForumAskPicks(openForm, identity ?? null);

    useEffect(() => { if (identity?.callsign && !callsign) setCallsign(identity.callsign.slice(0, KNOCK_CALLSIGN_CHARS)); }, [identity?.callsign]);

    useEffect(() => {
        if (!openForm || identity) return;
        let alive = true;
        // Loaded at the tap, as the key store is only needed here (utils/knock-key.ts).
        import('../utils/knock-key').then(m => m.knockKeyForThisPhone(heldKey)).then(k => { if (alive) setHeldKey(k); }).catch(() => {});
        return () => { alive = false; };
    }, [openForm, !!identity]);

    const send = async (c: DirectoryCommunity) => {
        if (!c.url) return;
        const problem = knockFormProblem({ callsign, message });
        if (problem) { setFormError(problem); return; }
        // The key the knock signs with: the account's, or the one this form drafted, written to the phone now, before the
        // knock goes out, and never taken off again on its own (utils/knock-key.ts). An account the phone has stored since
        // the form opened (an invite join in between) signs it instead, and the draft is dropped: never a second key.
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
        // From the global community only for a member there; otherwise the knock names no community it came from.
        const anchor = identity ? await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null) : null;
        const guest = anchor ? await import('../utils/nodes').then(m => m.isGuestNode(anchor)).catch(() => true) : false;
        // Up to three of the asker's own worldwide forum posts, only when picked (F11b): otherwise the same request as before.
        const forum = forumPicks.sendFor(signer.publicKey);
        const r = await sendKnock(c.url, signer, { callsign, message, avatar, ...(forum ? { forum } : {}) }, knockFromNode(anchor, guest));
        setSending(false);
        switch (r.kind) {
            case 'waiting':
            case 'invited': {
                await rememberKnock(signer.publicKey, c);
                // A phone that allows notifications and is waiting to be let in sends its token to the community it just asked, so
                // the yes buzzes it, again where an earlier request there ended (web push W4; utils/push-registrations.ts
                // registerAfterKnock). Never asks for permission.
                const justAsked = c.url;
                void import('../services/push-notifications').then((m) => m.registerAfterKnock(justAsked)).catch(() => {});
                setAsked(await rememberedKnocks(signer.publicKey));
                setJustAsked({ url: c.url, name: c.name || c.url.replace(/^https:\/\//, '') });
                setOpenForm(null);
                setMessage('');
                readStatus(c.url, signer);
                return;
            }
            case 'member':
                setMembers(m => ({ ...m, [c.url!]: r.message }));
                setOpenForm(null);
                return;
            default:
                // The community's own words, exactly as it sent them.
                setFormError(r.message);
        }
    };

    const join = async (url: string, name: string | null, invite: string) => {
        if (!identity) return;
        const returnUrl = await AsyncStorage.getItem('beanpool_anchor_url').catch(() => null);
        if (!returnUrl) {
            // No community yet (waiting to be let in, slice S3): welcome joins it through the invite step, so the wizard
            // shows Your Photo and then the 12 words this key has never shown. Handed over in memory, never by a link.
            (await import('../utils/waiting-to-join')).handKnockYesToWelcome({ url, invite, name }, identity.publicKey);
            router.replace('/welcome');
            return;
        }
        setJoining(url);
        try {
            const joined = await joinAnotherCommunity({ targetUrl: url, code: invite, identity, returnUrl, knownName: name });
            await forgetKnock(identity.publicKey, url);
            // A request sent from a copy's door (list on global G4): its listing opens once Home has nothing else to show.
            await joinedForListing(url).catch(() => {});
            // Where a copy made there goes, by the new community's rule (vault rethink VR2, utils/copies-rule.ts).
            const nudge = joinedNudgeWords(joinedNudge(joined.name, await copiesAtFor(joined.url)), joined.name);
            Alert.alert(nudge.title, nudge.body, [
                { text: nudge.later, onPress: () => router.replace({ pathname: '/profile-setup', params: { redirect: HOME_REDIRECT } }) },
                // Only where each community keeps its own sign-in copy (a build without a key vault, or its rule).
                ...(nudge.protect
                    ? [{ text: nudge.protect, onPress: () => router.replace({ pathname: '/profile-setup', params: { redirect: PROTECT_REDIRECT } }) }]
                    : []),
            ], { cancelable: false });
        } catch (e: any) {
            // The redeem's own words (the community's) as given; the phone's (redeemInvite's: a lost answer, a page that is
            // no node's, a refusal with no words; the refusal of an address) in the member's language, as the invite join says
            // them. A lost answer's line says they may have joined: its title says no answer, never "Couldn't join" (failedTitle).
            const line = e?.message ? welcomeLineWords(e.message) : t('Please try again.');
            Alert.alert(failedTitle(line, t("Couldn't join")), line);
        } finally {
            setJoining(null);
        }
    };

    // "Cancel my request" (front doors S1): asked first, since the key can't ask that community again for a day.
    const [cancelling, setCancelling] = useState<string | null>(null);
    const [cancelNotes, setCancelNotes] = useState<Record<string, string>>({});
    const cancel = (url: string, name: string | null) => {
        if (!identity) return;
        // The name in the message: a community's address can be longer than a title's two lines.
        Alert.alert(t('Cancel request'), twoParagraphs(t('Cancel your request to join {name}?', { name: name ?? url.replace(/^https:\/\//, '') }), t('You can ask again after 24 hours.')), [
            { text: t('Keep it'), style: 'cancel' },
            {
                text: t('Cancel my request'), style: 'destructive', onPress: async () => {
                    setCancelling(url);
                    const r = await cancelKnock(url, identity);
                    setCancelling(null);
                    if (!r.ok) {
                        // The community's own words (nothing open any more: it lapsed, or a member said yes), and what it says now.
                        setCancelNotes(n => ({ ...n, [url]: r.message }));
                        readStatus(url);
                        return;
                    }
                    setAsked(await rememberedKnocks(identity.publicKey));
                    setCancelled(await cancelledKnocks(identity.publicKey));
                },
            },
        ]);
    };

    const askedUrls = useMemo(() => new Set(asked.map(a => a.url)), [asked]);
    const stateFor = (url: string | null): KnockCardState => url && cancelled[url] && !askedUrls.has(url)
        ? { kind: 'cancelled', note: KNOCK_MESSAGES.cancelled }
        : knockCardState(!!url, !!url && askedUrls.has(url), url && askedUrls.has(url) ? statuses[url] : undefined, url ? members[url] : null);
    const justAskedWaits = !!justAsked && stateFor(justAsked.url).kind === 'waiting';
    useEffect(() => {
        if (justAskedWaits && justAsked) void notify.offer({ kind: 'join', name: justAsked.name, anchor: justAsked.url });
    }, [justAskedWaits]);

    // ── Drawing ─────────────────────────────────────────────────────────────────────────────────────────
    // A plain function, not a component: a component made inside render is a new type on every render, and its
    // text fields would lose focus at each keystroke.
    const renderKnock = (url: string | null, name: string | null, community?: DirectoryCommunity) => {
        const state = stateFor(url);
        if (state.kind === 'waiting' && url) {
            const label = name ?? url.replace(/^https:\/\//, '');
            return (
                <View>
                    {/* Polite: the yes that replaces this line is read out (the same Text, its words changed). */}
                    <Text style={styles.note} accessibilityLiveRegion="polite">{findLineWords(state.note)}</Text>
                    {notify.line?.anchor === url && notify.view}
                    {!!cancelNotes[url] && <Text style={styles.refusal}>{findLineWords(cancelNotes[url])}</Text>}
                    <View style={styles.actions}>
                        <Pressable
                            style={[styles.secondary, cancelling === url && { opacity: 0.6 }]}
                            onPress={() => cancel(url, name)}
                            disabled={!!cancelling}
                            accessibilityRole="button"
                            accessibilityLabel={t('Cancel your request to join {name}', { name: label })}
                            testID="find-cancel-request"
                        >
                            <Text style={styles.secondaryText}>{cancelling === url ? t('Cancelling…') : t('Cancel my request')}</Text>
                        </Pressable>
                    </View>
                </View>
            );
        }
        if (state.kind === 'no_address' || state.kind === 'waiting' || state.kind === 'cancelled' || state.kind === 'member') {
            return <Text style={styles.note}>{findLineWords(state.note)}</Text>;
        }
        if (state.kind === 'checking') {
            return <ActivityIndicator style={{ marginTop: 10, alignSelf: 'flex-start' }} color={colors.brand.primary} />;
        }
        if (state.kind === 'unreachable') {
            return (
                <View>
                    <Text style={styles.refusal}>{findLineWords(state.note)}</Text>
                    <View style={styles.actions}>
                        <Pressable style={styles.secondary} onPress={() => url && readStatus(url)} accessibilityRole="button">
                            <Text style={styles.secondaryText}>{t('Check again')}</Text>
                        </Pressable>
                    </View>
                </View>
            );
        }
        if (state.kind === 'invited') {
            return (
                <View>
                    <Text style={styles.note} accessibilityLiveRegion="polite">{findLineWords(state.note)}</Text>
                    {/* The rule, where this community confirms its members: the sentence its join screen says (Marty, 3 Nov). */}
                    <DoorRuleLine url={url} testID="find-join-rule" />
                    <View style={styles.actions}>
                        <Pressable
                            style={[styles.primary, joining === url && { opacity: 0.6 }]}
                            onPress={() => url && join(url, name, state.invite)}
                            disabled={!!joining}
                            accessibilityRole="button"
                            accessibilityLabel={name ? t('Join {name}', { name }) : t('Join this community')}
                        >
                            <Text style={styles.primaryText}>{joining === url ? t('Joining…') : name ? t('Join {name}', { name }) : t('Join now')}</Text>
                        </Pressable>
                    </View>
                </View>
            );
        }
        // 'ask', or a refusal: the community's own words, and the button only where asking again could work.
        const refused = state.kind === 'refused';
        const noteView = state.note ? <Text style={refused ? styles.refusal : styles.note}>{findLineWords(state.note)}</Text> : null;
        if (!community || (refused && !state.canAsk)) return noteView;
        if (openForm !== community.key) {
            return (
                <View>
                    {noteView}
                    <View style={styles.actions}>
                        <Pressable
                            style={styles.primary}
                            onPress={() => { setOpenForm(community.key); setFormError(null); }}
                            accessibilityRole="button"
                            accessibilityLabel={t('Ask to join {name}', { name: communityLabel(community) })}
                        >
                            <Text style={styles.primaryText}>{t('Ask to join')}</Text>
                        </Pressable>
                    </View>
                </View>
            );
        }
        return (
            <View>
                <Text style={styles.label}>{t('Your name')}</Text>
                <TextInput
                    style={styles.input}
                    value={callsign}
                    onChangeText={v => setCallsign(v.slice(0, KNOCK_CALLSIGN_CHARS))}
                    maxLength={KNOCK_CALLSIGN_CHARS}
                    autoCapitalize="words"
                    accessibilityLabel={t('Your name')}
                />
                <Text style={styles.label}>{t('A few words about yourself')}</Text>
                <TextInput
                    style={[styles.input, styles.multiline]}
                    value={message}
                    onChangeText={v => setMessage(Array.from(v).slice(0, KNOCK_MESSAGE_CHARS).join(''))}
                    multiline
                    placeholder={t("Where you live, what you'd like to share or learn")}
                    placeholderTextColor={colors.text.muted}
                    accessibilityLabel={t('A few words about yourself')}
                />
                <Text style={styles.counter}>{Array.from(message).length}/{KNOCK_MESSAGE_CHARS}</Text>
                <KnockForumPicker picks={forumPicks} testID={`find-forum-picker-${community.key}`} />
                {!!formError && <Text style={styles.formError} accessibilityLiveRegion="polite">{findLineWords(formError)}</Text>}
                <View style={styles.actions}>
                    <Pressable
                        style={[styles.primary, sending && { opacity: 0.6 }]}
                        onPress={() => send(community)}
                        disabled={sending}
                        accessibilityRole="button"
                    >
                        <Text style={styles.primaryText}>{sending ? t('Sending…') : t('Send')}</Text>
                    </Pressable>
                    <Pressable style={styles.secondary} onPress={() => { setOpenForm(null); setFormError(null); }} accessibilityRole="button">
                        <Text style={styles.secondaryText}>{t('Cancel')}</Text>
                    </Pressable>
                </View>
            </View>
        );
    };

    /**
     * A row of a community this phone is a MEMBER of (its own key, asked of the community: utils/member-here.ts): said so,
     * and opened from here. Any other row knocks as before, a guest's, a visitor's or a removed account's included: Ask to
     * join, the waiting request, Join.
     */
    const renderMineOrKnock = (c: DirectoryCommunity) => {
        const door = directoryRowDoor(anchorNow === undefined ? null : directoryRowCommunity(c, anchorNow), memberAt[c.key]);
        if (door.kind === 'knock') return renderKnock(c.url, c.name, c);
        const name = communityLabel(c);
        return (
            <View testID={`find-mine-${c.key}`}>
                <Text style={styles.note}>{findLineWords(KNOCK_MESSAGES.member)}</Text>
                {door.kind === 'open' && (
                    <View style={styles.actions}>
                        <Pressable
                            style={[styles.primary, opening === door.using && { opacity: 0.6 }]}
                            onPress={() => { void openMine(door); }}
                            disabled={!!opening}
                            accessibilityRole="button"
                            accessibilityLabel={t('Open {name}', { name })}
                        >
                            <Text style={styles.primaryText}>{t('Open {name}', { name })}</Text>
                        </Pressable>
                    </View>
                )}
            </View>
        );
    };

    const listed = communities ?? [];
    // Nearest first from a place, with no name typed, and the nearest past 250 km: say so above the list (B2).
    const farLine = point && !query.trim() && findCommunityState({ communities: listed, point: 'request', directoryFetchedAt: listFetchedAt }) === 'far'
        ? FIND_COMMUNITY_WORDS.farLine(listed.length)
        : null;
    const askedNotListed = asked.filter(a => !listed.some(c => c.url === a.url));
    // An address typed or scanned (S3): asked directly, with no list in between. Not when the list has it already, nor
    // when this key's requests above have it.
    const typedOrigin = knockAddressFrom(query);
    const typedCommunity: DirectoryCommunity | null = typedOrigin && !listed.some(c => c.url === typedOrigin) && !askedNotListed.some(a => a.url === typedOrigin)
        ? {
            key: `address:${typedOrigin}`, name: typedOrigin.replace(/^https:\/\//, ''), url: typedOrigin, lat: null, lng: null, radiusKm: null,
            memberCount: null, contactEmail: null, contactPhone: null, distanceKm: null,
        }
        : null;

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <StatusBar style="light" />
            <View style={styles.header}>
                <Pressable onPress={() => leaveScreen(router, 'find-community')} style={styles.backButton} accessibilityRole="button" accessibilityLabel={t('Back')}>
                    <MaterialCommunityIcons name="arrow-left" size={26} color={colors.text.inverse} />
                </Pressable>
                <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} accessibilityRole="header">{t('FIND A COMMUNITY')}</Text>
                <View style={{ width: 48 }} />
            </View>

            <KeyboardAwareScrollView
                contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}
                keyboardShouldPersistTaps="handled"
                bottomOffset={16}
            >
                <Text style={styles.lead}>
                    {t('Communities are where neighbours trade and help each other. Ask to join one near you: any member there can let you in.')}
                </Text>
                {!pubkey && (
                    <Text style={styles.lead} testID="find-no-account">
                        {t("Type the community's address, or scan its code. Communities near you show here once you have an account.")}
                    </Text>
                )}

                {asked.length > 0 && (
                    <>
                        <Text style={styles.sectionLabel}>{t('YOUR REQUESTS TO JOIN')}</Text>
                        {askedNotListed.map(a => (
                            <View key={a.url} style={styles.card}>
                                <Text style={styles.name} numberOfLines={2}>{a.name ?? a.url.replace(/^https:\/\//, '')}</Text>
                                {renderKnock(a.url, a.name)}
                            </View>
                        ))}
                        {asked.length > askedNotListed.length && (
                            <Text style={styles.rowSub}>{t('The others are in the list below.')}</Text>
                        )}
                    </>
                )}

                {/* Where "near" is: only for an account, whose list it places (S3: with none, the address and the code). */}
                {!!pubkey && <>
                <Text style={styles.sectionLabel}>{point ? t('NEAREST FIRST') : t('COMMUNITIES')}</Text>
                {typed && !townOpen && (
                    <View style={styles.placeRow} testID="find-town-picked">
                        <Text style={styles.placeName} numberOfLines={2}>{nearWords(typed)}</Text>
                        <Pressable style={[styles.linkBtn, { marginTop: 0 }]} onPress={() => setTownOpen(true)} accessibilityRole="button" accessibilityLabel={t('Change the town')}>
                            <Text style={styles.linkText}>{t('change', undefined, 'the town')}</Text>
                        </Pressable>
                    </View>
                )}
                {(!point || !!typed) && (
                    <View style={styles.placeRow}>
                        <Pressable style={styles.pillBtn} onPress={locateMe} disabled={locating} accessibilityRole="button">
                            <MaterialCommunityIcons name="crosshairs-gps" size={20} color={colors.brand.primary} />
                            <Text style={styles.pillText}>{locating ? t('Finding you…') : t('Use my location')}</Text>
                        </Pressable>
                        {!point && !townOpen && (
                            <Pressable style={styles.linkBtn} onPress={() => setTownOpen(true)} accessibilityRole="button" testID="find-type-town">
                                <Text style={styles.linkText}>{t(LINES.typeYourTown)}</Text>
                            </Pressable>
                        )}
                    </View>
                )}
                {!!point && !typed && !townOpen && (
                    <Pressable style={[styles.linkBtn, { alignSelf: 'flex-start', marginTop: 0 }]} onPress={() => setTownOpen(true)} accessibilityRole="button" testID="find-type-town-instead">
                        <Text style={styles.linkText}>{t(LINES.notHereTypeYourTown)}</Text>
                    </Pressable>
                )}
                {!!locationNote && <Text style={[styles.rowSub, { marginTop: 6 }]} accessibilityLiveRegion="polite">{findLineWords(locationNote)}</Text>}
                {townOpen && (
                    <View style={{ marginTop: 10 }}>
                        <AddressSearch onPick={r => void pickTown(r)} accent={colors.brand.primary} words={findTownSearchWords()} />
                        <Pressable style={[styles.linkBtn, { alignSelf: 'flex-start', marginTop: 4 }]} onPress={() => setTownOpen(false)} accessibilityRole="button"
                            accessibilityLabel={typed ? t('Cancel, and keep {place}', { place: nearWords(typed) }) : t('Cancel the town search')} testID="find-town-cancel">
                            <Text style={styles.linkText}>{t('Cancel')}</Text>
                        </Pressable>
                    </View>
                )}
                </>}

                <Text style={[styles.label, { marginTop: 16 }]}>{pubkey ? t("Know the community's name, or its server address?") : t("The community's address")}</Text>
                <View style={styles.searchBox}>
                    <MaterialCommunityIcons name={pubkey ? 'magnify' : 'web'} size={20} color={colors.text.muted} />
                    <TextInput
                        style={styles.searchInput}
                        value={query}
                        onChangeText={setQuery}
                        placeholder={pubkey ? t('Community name or address') : t('Its address, like riverside.example.org')}
                        placeholderTextColor={colors.text.muted}
                        returnKeyType={pubkey ? 'search' : 'done'}
                        autoCorrect={false}
                        autoCapitalize="none"
                        keyboardType={pubkey ? 'default' : 'url'}
                        accessibilityLabel={pubkey ? t('Search communities by name') : t("The community's address")}
                        testID="find-address"
                    />
                </View>
                <Pressable style={styles.pillBtn} onPress={() => { void openScanner(); }} accessibilityRole="button" testID="find-scan">
                    <MaterialCommunityIcons name="qrcode-scan" size={20} color={colors.brand.primary} />
                    <Text style={styles.pillText}>{t('Scan a code')}</Text>
                </Pressable>
                {typedCommunity && (
                    <View style={[styles.card, { marginTop: 10 }]} testID="find-typed-community">
                        <Text style={styles.name} numberOfLines={2}>{typedCommunity.name}</Text>
                        {renderKnock(typedCommunity.url, typedCommunity.name, typedCommunity)}
                    </View>
                )}
                {claimable && <NoOwnerCard server={claimable} style={{ marginTop: 10 }} testID="find-no-owner" />}

                {!!pubkey && <View style={{ marginTop: 12 }}>
                    {loading && communities === null ? (
                        <ActivityIndicator color={colors.brand.primary} style={{ marginVertical: 24 }} />
                    ) : listError ? (
                        <View>
                            <Text style={styles.empty}>{findLineWords(listError)}</Text>
                            <Pressable style={styles.secondary} onPress={loadList} accessibilityRole="button">
                                <Text style={styles.secondaryText}>{t('Try again')}</Text>
                            </Pressable>
                        </View>
                    ) : listed.length === 0 ? (
                        <Text style={styles.empty} testID="find-empty">
                            {!listFetchedAt ? t(FIND_COMMUNITY_WORDS.notLoaded) : query.trim() ? t('No community by that name is listed.') : t(FIND_COMMUNITY_WORDS.noneNear)}
                        </Text>
                    ) : [
                        farLine ? <Text key="far" style={styles.empty} testID="find-far">{farLine}</Text> : null,
                        ...listed.map(c => (
                        <View key={c.key} style={styles.card}>
                            <Text style={styles.name} numberOfLines={2}>{communityLabel(c)}</Text>
                            {!!notAnsweringLine(c) && <Text style={[styles.facts, styles.quiet]} testID={`find-not-answering-${c.key}`}>{notAnsweringLine(c)}</Text>}
                            {!!communityFacts(c) && <Text style={styles.facts}>{communityFacts(c)}</Text>}
                            {!!promiseLine(c) && <Text style={styles.facts} testID={`find-promise-${c.key}`}>{promiseLine(c)}</Text>}
                            {!!c.contactEmail && (
                                <Text style={styles.contact} onPress={() => Linking.openURL(`mailto:${c.contactEmail}`).catch(() => {})} accessibilityRole="link">
                                    {c.contactEmail}
                                </Text>
                            )}
                            {renderMineOrKnock(c)}
                        </View>
                    )),
                    ]}
                </View>}

                <Text style={styles.sectionLabel}>{t('NOTHING NEAR YOU?')}</Text>
                <View style={styles.card}>
                    <Pressable style={styles.row} onPress={() => router.push('/start-community')} accessibilityRole="button">
                        <MaterialCommunityIcons name="home-plus-outline" size={24} color={colors.brand.primary} />
                        <View style={styles.rowText}>
                            <Text style={styles.rowTitle}>{t('Start a community')}</Text>
                            <Text style={styles.rowSub}>{t('What it takes, and how to begin')}</Text>
                        </View>
                        <MaterialCommunityIcons name="chevron-right" size={22} color={colors.text.muted} />
                    </Pressable>
                    <SetUpServerRow divider />
                    {inCommunity && <>
                    <View style={[styles.row, styles.divider]}>
                        <MaterialCommunityIcons name="bell-ring-outline" size={24} color={colors.brand.primary} />
                        <View style={styles.rowText}>
                            <Text style={styles.rowTitle}>{t('Tell me when one starts here')}</Text>
                            <Text style={styles.rowSub}>
                                {point ? t('Only the area (about 10 km) is kept, never where you are exactly.') : t('Use your location or type your town first, so we know where "here" is.')}
                            </Text>
                        </View>
                    </View>
                    {!!point && (
                        <Pressable style={[styles.secondary, watchBusy && { opacity: 0.6 }]} onPress={watchHere} disabled={watchBusy || !identity} accessibilityRole="button">
                            <Text style={styles.secondaryText}>{watchBusy ? t('Saving…') : t('Tell me')}</Text>
                        </Pressable>
                    )}
                    {!!point && !(watches ?? []).some(w => w.wouldHelp) && (
                        <Pressable style={[styles.secondary, watchBusy && { opacity: 0.6 }]} onPress={helpHere} disabled={watchBusy || !identity} accessibilityRole="button" testID="find-help">
                            <Text style={styles.secondaryText}>{t(PLACE_CIRCLE_WORDS.help)}</Text>
                        </Pressable>
                    )}
                    {!!watchNote && <Text style={styles.note}>{watchNote}</Text>}
                    {(watches ?? []).map(w => (
                        <View key={w.id} style={[styles.row, styles.divider]}>
                            <View style={styles.rowText}>
                                {/* The coordinates as a map writes them: a place's code, not a number to read. */}
                                <Text style={styles.rowTitle}>{t('Watching {lat}, {lng}', { lat: w.lat.toFixed(1), lng: w.lng.toFixed(1) })}</Text>
                                <Text style={styles.rowSub}>{t('Within {km} km', { km: w.radiusKm })}</Text>
                            </View>
                            <Pressable style={styles.secondary} onPress={() => stopWatching(w.id)} accessibilityRole="button" accessibilityLabel={t('Stop watching this place')}>
                                <Text style={styles.secondaryText}>{t('Stop')}</Text>
                            </Pressable>
                        </View>
                    ))}
                    </>}
                </View>
            </KeyboardAwareScrollView>
            {Scanner && (
                <Scanner
                    hint={t("Point the camera at the community's code.")}
                    deniedText={t("Allow the camera for BeanPool in your phone settings, or type the community's address.")}
                    onRead={onScanned}
                    onClose={() => setScanner(null)}
                />
            )}
        </SafeAreaView>
    );
}
