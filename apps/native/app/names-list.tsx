/**
 * The names list, for a community's owners and admins (community modes slice 2). Logic and words: utils/names-list.ts;
 * styles: utils/names-list-style.ts; the server: apps/server/src/routes/names-list.ts; the trust model:
 * scratch/global-node/DESIGN-names-list-trust-fable.md.
 *
 * Opening it syncs this phone's own record of the list's key history and the keys it holds (utils/names-list.ts
 * openNamesList): it takes a new key only from an admin it trusts, gives the keys only to admins it trusts (without a
 * tap, every send logged on the node), and reads or writes only when it holds the newest key the server names. When it
 * refuses, it says why and offers the one way forward: check an admin in person, put the key history back, start again,
 * make a new key nobody can hand over, or follow the server's history. Each of those asks first. Every name is
 * sealed here before it is sent, and opened here: the community's server keeps scrambled text.
 *
 * Admins trust each other by checking each other in person: both phones show their key as a QR code and 20 digits, and
 * each scans the other's (the camera in a full-screen view of its own, with no keyboard in it), or compares the digits.
 *
 * One screen, four views in one keyboard-aware scroll (no Modal around anything with a keyboard: a nested keyboard
 * provider breaks keyboards app-wide): the list, an entry's form, the member picker, and checking each other. Every read
 * the phone makes is logged on the node, so a write updates the list here rather than reading it all again. Every button
 * is at least 48dp tall and every row wraps at 320dp and 1.3× text.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, Pressable, ActivityIndicator, Switch, Modal, Share, ScrollView } from 'react-native';
import { LightBarModal } from '../components/LightBarModal';
import { Alert } from '../utils/keyboard-alert';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams, ErrorBoundary } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import QRCode from 'react-native-qrcode-svg';
import { StatusBar } from 'expo-status-bar';
import { useIdentity } from './IdentityContext';
import { useTheme, useStyles } from './ThemeContext';
import { anchorUrl as getAnchorUrl } from '../utils/node-post';
import { getAllCommunityMembers, createDecision } from '../utils/db';
import { namesListStyleSpec } from '../utils/names-list-style';
import { namedPrintedPdf } from '../utils/recovery-kit';
import {
    exceptionRows, departedRows, healthLogSections, readHealthTotals, readWaitingLines, totalsRows, notOnThisNode, exceptionsFailureText, HEALTH_COPY, type HealthExceptionsBody, type HealthLogSection, type HealthTotals,
} from '../utils/community-health';
import {
    NAMES_COPY as COPY, DEVICE_NAMES_STORE as STORE, openNamesList, fetchNamesList, fetchNamesLog, fetchHealthExceptions, fetchHealthLog, fetchHealthSummary, checkEachOther, removeOldKeyAndOpen, unkeptRemovalsOf,
    putHistoryBack, makeKeyOnThisPhone, followServerHistory, startAfreshOnThisPhone, COPY_REFUSED_CODES, sendKeysAgain, myKeyCheck, openEntries, filterEntries, saveNamesEntry,
    deleteNamesEntry, confirmableMembers, confirmationLimit, confirmMember, secondConfirmation, revokeConfirmation, confirmationLine, confirmationActions,
    logLineText, namesListHtml, setNamesSettings, planWords, newEntryId, listKeyOf, pendingRemovals, followRemovesAny,
    inviteForNamesEntry, revokeEntryInvite, readBoundInvites, firstSentence, makeNamesVoucher, fetchVouchers,
    type NamesOpened, type OpenedEntry, type NamesLogLine, type CommunityMember, type NamesAdminRow, type VouchersBlockBody,
} from '../utils/names-list';
import { VoucherCard } from '../components/VoucherCard';
import {
    canMakeVoucher, ownerOnlyVoucherTargets, voucherCallsignFor, roleVouchersWithoutEntry, filterRoleVouchers, nearestBudgetLevel, budgetLevelUp, budgetLevelDown,
    passedOnAmountOf,
} from '../utils/voucher-rules';
import { inviteThisPerson, invitesForEntry, boundInviteLine, inviteLink, showsBoundInviteLine, type BoundInvite } from '../utils/names-invite';
import { makeOfflineTicket } from '../utils/member-statements';
import {
    DEBT_COPY, fetchNamesDebts, workOffDebt, settleDebt, debtsOfEntry, openDebtOf, debtLine, openDebtForName, leftOf, type NamesDebt,
} from '../utils/names-debts';
import { keyLineWords } from '../components/key-lines';
import { beans, forgiveDebtDecisionWords, formatHundredths, formatNumber, inviteOutLine, inviteRevokeAsk, inviteRevokeWords, ownerMakesAdminVoucherWords, ruleStartsLine, t, tn, waitingLineSentences, type WaitingLines } from '@beanpool/core';
import { signedRequestWords } from '../components/signed-request-lines';

/**
 * The words this screen shows from utils/names-list.ts, names-debts.ts and community-health.ts (which hold the list's
 * keys and sign its requests, so stay off the words layer): each in the member's language where components/key-lines.ts
 * knows it, paragraph by paragraph; anything else (a server's own words, a sentence with an amount in it) as written.
 */
function say(text: string): string {
    return text.split('\n\n').map(keyLineWords).join('\n\n');
}

/**
 * names-debts.ts debtBeans() in the member's language: "1 Bean", "12 Beans", "12.50 Beans", from whole hundredths of a Bean
 * (formatHundredths; the singular for one, as debtBeans() writes it). Anything but whole hundredths reads "—".
 */
function beansWords(c: number): string {
    return tn(c / 100, '{n} Bean', '{n} Beans', { n: formatHundredths(c) });
}

export { ErrorBoundary };

/** The admin picked to check, or null for "check an admin" with nobody picked (a reinstalled phone, say). */
type Picked = { pubkey: string; callsign: string } | null;
/** `addId`: a new entry's id, chosen when its form opens and kept until the add is confirmed (a Save after a lost answer is the same add). */
/** `confirmFor`: the one-step add-and-confirm from a member's profile (invites-vouching I4): the entry is added, then this member is confirmed against it. */
/** `workOff`: the pick confirms the member to work this open debt off (POST /api/names/debts/:id/work-off). */
type Mode = { kind: 'list' } | { kind: 'edit'; entry: OpenedEntry | null; addId?: string; confirmFor?: { publicKey: string; callsign: string } } | { kind: 'pick'; entry: OpenedEntry; workOff?: NamesDebt } | { kind: 'check'; picked: Picked }
    // Settling an entry's open debt with the payment the member made for it (#1597): its reference, typed or pasted.
    | { kind: 'settle'; entry: OpenedEntry; debt: NamesDebt }
    // Community health's exceptions (slice 6): opened by a tap, each opening logged; names overlaid from this list.
    // The totals (any community) and the two access-log lists: looks at a balance, looks at trades and alerts (#1608).
    // `totalsMissing`: why there are no totals (a node from before #1599 needs an update; otherwise "just now").
    | { kind: 'health'; body: HealthExceptionsBody | null; waiting: WaitingLines | null; totals: HealthTotals | null; totalsMissing: string; logs: { balance: HealthLogSection; trades: HealthLogSection }; refused: string | null }
    // Making a confirmed entry a voucher (§10): budget from 100 to 2,000, prefilled with community setting (1,000).
    | { kind: 'make_voucher'; entry: OpenedEntry; memberPubkey: string; callsign: string };

export default function NamesListScreen() {
    const { theme, colors } = useTheme();
    const styles = useStyles(({ colors }) => StyleSheet.create(namesListStyleSpec(colors)));
    const { identity } = useIdentity();
    const params = useLocalSearchParams<{ community?: string; act?: string; forMember?: string; forCallsign?: string }>();
    const communityName = typeof params.community === 'string' && params.community.trim() ? params.community.trim() : 'This community';

    const [anchor, setAnchor] = useState<string | null>(null);
    const [opened, setOpened] = useState<NamesOpened | null>(null);
    const [log, setLog] = useState<NamesLogLine[]>([]);
    const [members, setMembers] = useState<CommunityMember[]>([]);
    const [loading, setLoading] = useState(true);
    /**
     * Round 13: the list on screen is no longer what the pin says (an action, or a reload, failed after it): null when it
     * is; else the removals the pin still stands by, by callsign. The ready list isn't offered from a stale snapshot.
     */
    const [stale, setStale] = useState<string[] | null>(null);
    /** Round 16 (:186): keys whose Remove this phone couldn't keep. Until each is tried again and kept, the list isn't offered. */
    const [unkept, setUnkept] = useState<string[]>([]);
    const openedRef = useRef<NamesOpened | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    /** The node's copy of this admin's record was refused (design §5): "Start afresh on this phone" is offered. */
    const [copyRefused, setCopyRefused] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const [mode, setMode] = useState<Mode>({ kind: 'list' });
    const [filter, setFilter] = useState<'all' | 'vouchers'>('all');
    const [selectedVoucherPubkey, setSelectedVoucherPubkey] = useState<string | null>(null);
    const [makeVoucherAmount, setMakeVoucherAmount] = useState(() => nearestBudgetLevel(null));
    // The vouchers block, as the node answers GET /api/names/vouchers: it answers only owners and credit-committee admins,
    // so having it IS being on the committee (null: refused, or not asked yet). Kept apart from `opened`, which the list's
    // own actions replace, so a save never drops it.
    const [voucherBlock, setVoucherBlock] = useState<VouchersBlockBody | null>(null);
    const [query, setQuery] = useState('');
    const [memberQuery, setMemberQuery] = useState('');
    const [name, setName] = useState('');
    const [note, setNote] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [typedCode, setTypedCode] = useState('');
    const [checkError, setCheckError] = useState<string | null>(null);
    const [scanning, setScanning] = useState(false);
    // Invites bound to entries (community modes slice 3): the node's list, and the one just made, shown as a QR code.
    const [boundInvites, setBoundInvites] = useState<BoundInvite[]>([]);
    /** This admin's own unused codes by entry id (GET /api/invite/mine, theirs alone), for Share again on an entry's line (I2). */
    const [myEntryCodes, setMyEntryCodes] = useState<ReadonlyMap<string, string>>(new Map());
    const [invited, setInvited] = useState<{ name: string; code: string; offline: boolean } | null>(null);
    const [showMyKey, setShowMyKey] = useState(false);
    /** The opening paragraph: its first sentence, the rest behind More (the rehearsal's 320dp finding). */
    const [showWho, setShowWho] = useState(false);
    /** Every entry's debt history (#1597), from GET /api/names/debts; empty until read, or on a node that has none. */
    const [debts, setDebts] = useState<NamesDebt[]>([]);
    const [payRef, setPayRef] = useState('');
    const [settleNote, setSettleNote] = useState('');
    const [permission, requestPermission] = useCameraPermissions();
    const scanLock = useRef(false); // one scan at a time: the camera reports the same code many times a second
    const loadingRef = useRef(false);
    /**
     * One thing at a time on this screen (round 12): no action starts while the list loads, and no load while an action
     * runs, so a reload never saves the pin over a Remove, a check or a new key (the module also queues every pin save).
     */
    const busyRef = useRef(false);
    const begin = (): boolean => {
        if (loadingRef.current || busyRef.current) return false;
        busyRef.current = true;
        setBusy(true);
        return true;
    };
    const finish = () => { busyRef.current = false; setBusy(false); };

    /** What an open, or an action that opens again, came back with. */
    const take = useCallback(async (url: string, result: Awaited<ReturnType<typeof openNamesList>>) => {
        if (!identity) return;
        setUnkept(unkeptRemovalsOf(identity, url));
        if (!result.ok) {
            // A Remove this phone couldn't keep (round 16, :186): its own card says so and offers it again, in place of the list.
            if (result.code === 'remove_not_kept') return;
            setCopyRefused(COPY_REFUSED_CODES.includes(result.code ?? ''));
            setError(result.status === 404 ? t('This community keeps no names list.') : result.message);
            // Show the state the pin is in, not the last list: a Remove whose open failed still stands.
            if (openedRef.current) setStale(await pendingRemovals(STORE, identity, url, openedRef.current.state).catch(() => []));
            return;
        }
        setStale(null);
        setCopyRefused(false);
        setOpened(result.value);
        if (result.value.notices.length) setNotice(result.value.notices.join('\n\n'));
        if (!result.value.list) return;
        const lines = await fetchNamesLog(url, identity, 30);
        if (lines.ok) setLog(lines.value.log);
        setMembers(await getAllCommunityMembers().catch(() => []));
    }, [identity]);

    const load = useCallback(async () => {
        if (loadingRef.current || busyRef.current || !identity) return;
        loadingRef.current = true;
        setLoading(true);
        setError(null);
        try {
            const url = await getAnchorUrl();
            if (!url) { setError(t('This phone isn’t connected to a community.')); return; }
            setAnchor(url);
            const [result, block] = await Promise.all([openNamesList(url, identity, STORE), fetchVouchers(url, identity)]);
            setVoucherBlock(block.ok ? block.value : null);
            await take(url, result);
        } finally {
            loadingRef.current = false;
            setLoading(false);
        }
    }, [identity, take]);

    useFocusEffect(useCallback(() => { void load(); }, [load]));

    useEffect(() => { openedRef.current = opened; }, [opened]);
    const state = opened?.state ?? null;
    const plan = opened?.plan ?? null;
    const list = opened?.list ?? null;
    const vouchers = voucherBlock?.vouchers ?? null;
    const entries = useMemo(() => (opened?.list ? openEntries(opened.list, opened, vouchers) : []), [opened, vouchers]);
    const shown = useMemo(() => filterEntries(entries, query), [entries, query]);
    const isCommittee = voucherBlock !== null;
    const amOwner = !!state?.admins.some((a) => a.pubkey === identity?.publicKey && a.role === 'owner');
    // Only an owner makes an admin a voucher (I5): to anyone else no admin's entry offers Make a voucher, as the profile's button doesn't.
    const ownerOnlyTargets = useMemo(() => ownerOnlyVoucherTargets(state?.admins, amOwner), [state, amOwner]);
    const filteredRoleVouchers = useMemo(() => filterRoleVouchers(roleVouchersWithoutEntry(vouchers, entries), query), [vouchers, entries, query]);
    const filteredShown = useMemo(() => {
        if (filter === 'vouchers') {
            return shown.filter((e) => !!e.voucher);
        }
        return shown;
    }, [shown, filter]);
    const callsignOf = useMemo(() => {
        const m = new Map<string, string>();
        for (const x of members) m.set(x.publicKey, x.callsign);
        for (const [k, c] of Object.entries(state?.callsigns ?? {})) m.set(k, c);
        for (const a of state?.admins ?? []) m.set(a.pubkey, a.callsign);
        return (pubkey: string) => m.get(pubkey) ?? '';
    }, [members, state]);
    const at = (pubkey: string) => (callsignOf(pubkey) ? `@${callsignOf(pubkey)}` : 'an admin');
    const trusted = (pubkey: string) => !!opened?.pin.trusted.includes(pubkey);

    /** Runs an action that opens the list again, with the busy spinner and its refusal said. */
    const run = async (fn: (url: string) => Promise<Awaited<ReturnType<typeof openNamesList>>>) => {
        if (!anchor || !begin()) return;
        setError(null);
        try {
            await take(anchor, await fn(anchor));
        } finally {
            finish();
        }
    };

    // ── the key: each of these asks first ──────────────────────────────────────────────────────

    const ask = (title: string, message: string, confirm: string, onConfirm: () => void, destructive = true) =>
        askUnder(say(title), message, confirm, onConfirm, destructive);

    /** ask(), under a title already in the member's language. */
    const askUnder = (title: string, message: string, confirm: string, onConfirm: () => void, destructive = true) => {
        Alert.alert(title, say(message), [
            { text: t('Cancel'), style: 'cancel' },
            { text: say(confirm), style: destructive ? 'destructive' : 'default', onPress: onConfirm },
        ]);
    };

    const startAgain = () => {
        if (!identity || !state) return;
        const words = plan?.kind === 'wait' ? (planWords(opened!) ?? '') : COPY.startAgain(state.counts?.entries ?? 0);
        ask(plan?.kind === 'wait' ? COPY.makeNewTitle : COPY.startAgainTitle, words, plan?.kind === 'wait' ? COPY.makeNewButton : COPY.startAgainButton,
            () => { void run((url) => makeKeyOnThisPhone(url, identity, STORE)); });
    };

    const putBack = () => {
        if (!identity || plan?.kind !== 'refused') return;
        ask(COPY.putBackTitle, COPY.refusedRolledBack(plan.offered?.n ?? 0, plan.newest?.n ?? 0), COPY.putBackButton,
            () => { void run((url) => putHistoryBack(url, identity, STORE)); }, false);
    };

    /** A Remove that couldn't be kept stops with its words, and isn't opened as if it had been (round 16, :186). */
    const removeKey = (admin: Pick<NamesAdminRow, 'pubkey' | 'callsign'>) => {
        if (!identity || !anchor) return;
        // The title names no one: Android cuts a title at two lines, and a callsign can be any length (#3284,
        // utils/__tests__/alert-words-in-message.test.ts). The message opens with the same question, name and all.
        askUnder(t('Remove'), COPY.removeKey(admin.callsign), COPY.removeKeyButton(admin.callsign), () => {
            void run((url) => removeOldKeyAndOpen(url, identity, STORE, admin));
        });
    };

    /** "Start afresh on this phone" (design §5): asked first; the only way a fresh record replaces the node's copy. */
    const startAfresh = () => {
        if (!identity) return;
        ask(COPY.startAfresh, t('This phone starts the names list from nothing, and the copy on the server is replaced. Then check codes with another admin and their phone will send the keys.'), COPY.startAfresh, () => {
            void run((url) => startAfreshOnThisPhone(url, identity, STORE));
        });
    };

    /** "Follow the server's history" (design Addendum 3): asked first; no check in person needed. */
    const follow = () => {
        if (!identity) return;
        if (!opened) return;
        ask(COPY.followTitle, followRemovesAny(opened) ? COPY.follow : COPY.followNone, COPY.followButton, () => {
            void run((url) => followServerHistory(url, identity, STORE));
        });
    };

    const sendAgain = async (admin: NamesAdminRow) => {
        if (!identity || !anchor) return;
        if (!begin()) return;
        let done: Awaited<ReturnType<typeof sendKeysAgain>>;
        try {
            done = await sendKeysAgain(anchor, identity, STORE, admin.pubkey);
        } finally {
            finish();
        }
        if (!done.ok) { setError(done.message); return; }
        setNotice(t('Sent the keys to @{name}.', { name: admin.callsign }));
    };

    // ── checking each other ────────────────────────────────────────────────────────────────────

    const startCheck = (picked: Picked) => {
        setTypedCode('');
        setCheckError(null);
        setScanning(false);
        scanLock.current = false;
        setMode({ kind: 'check', picked });
    };

    /**
     * What was scanned or typed. A QR code pins the key it shows: when it isn't the key the server lists for the admin
     * picked, that is said loudly, and nothing is sent to either until the server lists the scanned key as an admin.
     */
    const finishCheck = async (text: string) => {
        if (mode.kind !== 'check' || !anchor || !identity || !state) return;
        if (!begin()) { scanLock.current = false; return; }
        const { picked } = mode;
        setScanning(false);
        const r = await checkEachOther(STORE, identity, anchor, state, text, picked).finally(finish);
        if (!r.ok) {
            const who = picked?.callsign ?? '';
            setCheckError(r.reason === 'mismatch' ? COPY.codeMismatch(who) : r.reason === 'self' ? COPY.self : r.reason === 'no_match' ? COPY.noMatch
                : r.reason === 'not_kept' ? COPY.checkNotKept : COPY.unreadable);
            setTimeout(() => { scanLock.current = false; }, 600);
            return;
        }
        if (r.mismatch && picked) setError(COPY.mismatch(picked.callsign));
        else setNotice(COPY.matched(callsignOf(r.pinned) || picked?.callsign || ''));
        setMode({ kind: 'list' });
        void load();
    };

    const onScanned = ({ data }: BarcodeScanningResult) => {
        if (scanLock.current) return;
        scanLock.current = true;
        void finishCheck(data);
    };

    // ── entries ────────────────────────────────────────────────────────────────────────────────

    const openForm = (entry: OpenedEntry | null) => {
        setName(entry?.text?.name ?? '');
        setNote(entry?.text?.note ?? '');
        setFormError(null);
        setMode({ kind: 'edit', entry, addId: entry ? undefined : newEntryId() });
    };

    // Arriving from a member's profile (invites-vouching I4, DESIGN §3 ask 2): `act=add` opens the one-step add-and-confirm form
    // with the name prefilled with their callsign; `act=make` opens Make a voucher for their confirmed entry. Once, when the
    // list is open: a phone that can't open it (no key yet) shows the list's own guidance, as always.
    const arrived = useRef('');
    useEffect(() => {
        const member = typeof params.forMember === 'string' ? params.forMember : '';
        // Once per arrival: the same screen opened again for another member (or another act) is a new arrival.
        const arrival = `${params.act}:${member}`;
        if (arrived.current === arrival || !opened || !list || loading) return;
        if ((params.act !== 'add' && params.act !== 'make') || !/^[0-9a-f]{64}$/.test(member)) return;
        arrived.current = arrival;
        const forCallsign = typeof params.forCallsign === 'string' ? params.forCallsign : '';
        // The profile's button can be a step behind (the node's state moved on: this phone just added them, or another admin did).
        // A member already holding a live confirmation is never added a second time (the node refuses the second confirmation,
        // 409 already_confirmed, and the entry sealed for it would stay behind), and a Make that cannot open says why.
        const mine = entries.find((x) => x.confirmation?.memberPubkey === member);
        if (params.act === 'add' && mine?.confirmation) {
            const who = mine.confirmation.callsign || forCallsign;
            setNotice(mine.text?.name ? t('@{member} is confirmed against {name}.', { member: who, name: mine.text.name })
                : t('@{member} is confirmed against the entry.', { member: who }));
            return;
        }
        if (params.act === 'add') {
            setName(forCallsign);
            setNote('');
            setFormError(null);
            setMode({ kind: 'edit', entry: null, addId: newEntryId(), confirmFor: { publicKey: member, callsign: forCallsign } });
            return;
        }
        if (mine?.confirmation && canMakeVoucher(mine, isCommittee, identity?.publicKey, ownerOnlyTargets)) {
            setMakeVoucherAmount(nearestBudgetLevel(voucherBlock?.settings?.voucherBudget));
            setMode({ kind: 'make_voucher', entry: mine, memberPubkey: member, callsign: voucherCallsignFor(mine, callsignOf) || forCallsign });
        } else if (mine?.voucher) {
            setNotice(t('@{member} is a voucher already.', { member: forCallsign || mine.confirmation?.callsign || '' }));
        } else if (!isCommittee) {
            setError(t('Only an owner or an admin on the credit committee makes vouchers and sets their budgets.'));
        } else if (mine?.confirmation && ownerOnlyTargets.has(mine.confirmation.memberPubkey)) {
            setNotice(ownerMakesAdminVoucherWords());
        } else {
            setNotice(t('@{member} isn’t confirmed on this list yet, so there is no voucher to make.', { member: forCallsign }));
        }
    }, [opened, list, loading, entries, isCommittee, identity?.publicKey, ownerOnlyTargets, voucherBlock, callsignOf, params.act, params.forMember, params.forCallsign]);

    /** The matching-name warning (#1597): a name typed here that is on another entry with an open debt is said first. */
    const saveChecked = () => {
        if (mode.kind !== 'edit') return;
        const match = openDebtForName(name, entries, debts, mode.entry?.id);
        if (!match) { void save(); return; }
        ask(DEBT_COPY.sameNameTitle, DEBT_COPY.sameName(match.name, match.debt), DEBT_COPY.sameNameAdd, () => { void save(); }, false);
    };

    const save = async () => {
        if (mode.kind !== 'edit' || !anchor || !identity || !opened || !list) return;
        if (!begin()) return;
        let sent: Awaited<ReturnType<typeof saveNamesEntry>>;
        try {
            sent = await saveNamesEntry(anchor, identity, STORE, opened, { name, note }, mode.entry?.id, mode.addId);
        } finally {
            finish();
        }
        if (!sent.ok) {
            setFormError(sent.message);
            // Decided from the pin (round 13): a removal still standing, or the list no longer ready, means the list on
            // screen is stale.
            if (sent.code === 'still_removing' || sent.code === 'not_ready') setStale(await pendingRemovals(STORE, identity, anchor, opened.state).catch(() => []));
            if (sent.code === 'remove_not_kept') setUnkept(unkeptRemovalsOf(identity, anchor));
            return;
        }
        // Sealed under a key the list on screen doesn't show as its head: open it again.
        if (sent.value.keyId !== opened.pin.chain[opened.pin.chain.length - 1]?.id) void load();
        const base = sent.value.opened ?? opened;
        const body = base.list ?? list;
        const now = new Date().toISOString();
        const before = body.entries.find((e) => e.id === sent.value.id);
        setOpened({
            ...base,
            list: {
                ...body,
                entries: [...body.entries.filter((e) => e.id !== sent.value.id), {
                    id: sent.value.id, ciphertext: sent.value.ciphertext, keyId: sent.value.keyId, createdBy: before?.createdBy ?? identity.publicKey,
                    createdAt: before?.createdAt ?? now, updatedBy: identity.publicKey, updatedAt: now,
                }],
            },
        });
        const confirmFor = mode.confirmFor;
        setMode({ kind: 'list' });
        // The one-step add-and-confirm (I4): the entry is on the list; now confirm this member against it. A refusal leaves the
        // entry added and says why, so nothing is half-done in silence.
        if (confirmFor) await confirmNewEntry(sent.value.id, confirmFor, name);
    };

    const confirmNewEntry = async (entryId: string, who: { publicKey: string; callsign: string }, typedName: string) => {
        if (!anchor || !identity) return;
        if (!begin()) return;
        const done = await confirmMember(anchor, identity, who.publicKey, entryId);
        if (done.ok) await afterConfirmation();
        finish();
        if (!done.ok) { setError(done.message); return; }
        setNotice(done.value.status === 'awaiting_second'
            ? t('@{member} is confirmed by you and waits for a second admin.', { member: who.callsign })
            : t('@{member} is confirmed against {name}.', { member: who.callsign, name: typedName.trim() }));
    };

    const remove = (entry: OpenedEntry) => {
        if (!anchor || !identity || !opened || !list) return;
        if (entry.confirmation) { setFormError(COPY.deleteConfirmed); return; }
        Alert.alert(t('Delete this entry?'), t('It goes from the list for every admin. Your paper copy, if you keep one, is yours to update.'), [
            { text: t('Cancel'), style: 'cancel' },
            {
                text: t('Delete'), style: 'destructive', onPress: async () => {
                    if (!begin()) return;
                    const done = await deleteNamesEntry(anchor, identity, entry.id, STORE);
                    finish();
                    if (!done.ok) { setFormError(done.message); return; }
                    setOpened({ ...opened, list: { ...list, entries: list.entries.filter((e) => e.id !== entry.id) } });
                    setMode({ kind: 'list' });
                },
            },
        ]);
    };

    /** Confirmations come back from the node with its ids: read the list again (a read, logged). */
    const afterConfirmation = async () => {
        if (!anchor || !identity || !opened) return;
        const l = await fetchNamesList(anchor, identity);
        if (l.ok) setOpened({ ...opened, list: l.value });
    };

    const confirmAs = async (entry: OpenedEntry, member: CommunityMember) => {
        if (mode.kind === 'pick' && mode.workOff) { workOffAs(entry, mode.workOff, member); return; }
        if (!anchor || !identity) return;
        if (!begin()) return;
        const done = await confirmMember(anchor, identity, member.publicKey, entry.id);
        if (done.ok) await afterConfirmation();
        finish();
        if (!done.ok) { setError(done.message); return; }
        setNotice(done.value.status === 'awaiting_second'
            ? t('@{member} is confirmed by you and waits for a second admin.', { member: member.callsign })
            : entry.text?.name
                ? t('@{member} is confirmed against {name}.', { member: member.callsign, name: entry.text.name })
                : t('@{member} is confirmed against the entry.', { member: member.callsign }));
        setMode({ kind: 'list' });
    };

    const refreshBoundInvites = useCallback(async () => {
        if (!anchor || !identity) return;
        const r = await readBoundInvites(anchor, identity);
        if (r.ok) setBoundInvites(r.value.invites);
        // The bound invites name no code, not even to their maker; the maker's own list does (Share again, I2).
        try {
            const res = await fetch(`${anchor}/api/invite/mine/${identity.publicKey}`);
            const body = res.ok ? await res.json() : null;
            const mine = new Map<string, string>();
            for (const i of (body?.invites ?? []) as { code: string; usedBy?: string | null; namesEntryId?: string | null }[]) {
                if (i.namesEntryId && !i.usedBy) mine.set(i.namesEntryId, i.code);
            }
            setMyEntryCodes(mine);
        } catch { /* Share again waits for the next read */ }
    }, [anchor, identity]);
    useEffect(() => { if (opened) refreshBoundInvites(); }, [opened, refreshBoundInvites]);

    const refreshDebts = useCallback(async () => {
        if (!anchor || !identity) return;
        const r = await fetchNamesDebts(anchor, identity);
        if (r.ok) setDebts(r.value);
    }, [anchor, identity]);
    useEffect(() => { if (opened) refreshDebts(); }, [opened, refreshDebts]);

    /** Work it off: asked first, then the node confirms the member with a known floor of 0 and the repayment flag. */
    const workOffAs = (entry: OpenedEntry, debt: NamesDebt, member: CommunityMember) => {
        ask(DEBT_COPY.workOffTitle, DEBT_COPY.workOff(`@${member.callsign}`, entry.text?.name ?? 'this person', debt), DEBT_COPY.workOffButton, async () => {
            if (!anchor || !identity || !begin()) return;
            const done = await workOffDebt(anchor, identity, debt.id, member.publicKey);
            if (done.ok) { await afterConfirmation(); await refreshDebts(); }
            finish();
            if (!done.ok) { setError(done.message); return; }
            setNotice(done.value.status === 'awaiting_second'
                ? t('@{member} is confirmed by you to work off the debt, and waits for a second admin.', { member: member.callsign })
                : entry.text?.name
                    ? t('@{member} is confirmed against {name} and is working off {amount}.', { member: member.callsign, name: entry.text.name, amount: beansWords(leftOf(debt)) })
                    : t('@{member} is confirmed against the entry and is working off {amount}.', { member: member.callsign, amount: beansWords(leftOf(debt)) }));
            setMode({ kind: 'list' });
        }, false);
    };

    /** Count a payment the member made without the code: asked first; the node counts it once, up to what is left. */
    const settleWith = (entry: OpenedEntry, debt: NamesDebt) => {
        if (!payRef.trim()) { setError(t('Paste the payment’s reference the member gave you.')); return; }
        ask(DEBT_COPY.settleTitle, DEBT_COPY.settle(debt), DEBT_COPY.settleButton, async () => {
            if (!anchor || !identity || !begin()) return;
            const done = await settleDebt(anchor, identity, debt.id, payRef, settleNote);
            if (done.ok) await refreshDebts();
            finish();
            if (!done.ok) { setError(done.message); return; }
            setNotice(entry.text?.name
                ? t('The debt on {name} is settled: paid back.', { name: entry.text.name })
                : t('The debt on this entry is settled: paid back.'));
            setMode({ kind: 'list' });
        }, false);
    };

    /** Forgiven is the community's Decision (forgive_debt, subject the record's id): asked first; it names no one. */
    const askToForgive = (debt: NamesDebt) => {
        // The record's figures, which every voter's app draws the title and description from in their own language (core
        // decisionShownWords); the title and description sent with them are the English copy for a reader without them.
        const figures = { owed_c: debt.amount_c, repaid_c: debt.repaid_c };
        ask(DEBT_COPY.forgiveTitle, DEBT_COPY.forgive(debt), DEBT_COPY.forgiveButton, async () => {
            if (!identity || !begin()) return;
            try {
                await createDecision({
                    authorPubkey: identity.publicKey, touches: 'pool', effect: 'forgive_debt', subject: debt.id,
                    params: figures, ...forgiveDebtDecisionWords(figures, 'en'),
                });
                setNotice(t('The Decision is open: the community votes on forgiving the debt.'));
            } catch (e: any) {
                setError(typeof e?.message === 'string' && e.message ? signedRequestWords(e.message) : t('The Decision couldn’t be started. Nothing was changed.'));
            } finally {
                finish();
            }
        }, false);
    };

    const sharePayBackCode = (debt: NamesDebt) => { void Share.share({ message: DEBT_COPY.shareCode(debt) }).catch(() => {}); };

    /** Invite this person: a code bound to the entry, or with no signal an offline ticket bound to it. */
    const inviteEntry = async (entry: OpenedEntry) => {
        if (!anchor || !identity) return;
        if (!begin()) return;
        const made = await inviteThisPerson(
            () => inviteForNamesEntry(anchor, identity, entry.id),
            () => makeOfflineTicket(anchor, identity.publicKey, identity.privateKey, { namesEntryId: entry.id }),
        );
        finish();
        if (!made.ok) { setError(made.message); return; }
        setInvited({ name: entry.text?.name ?? 'this person', code: made.code, offline: made.offline });
        if (!made.offline) refreshBoundInvites();
    };

    /** Revoke the invite out for this entry (I2): its maker or an owner, asked first with the design's words. */
    const revokeOut = (entry: OpenedEntry) => {
        if (!anchor || !identity) return;
        const words = inviteRevokeAsk({ namesEntryId: entry.id }, entry.text?.name);
        Alert.alert(words.title, words.body, [
            { text: inviteRevokeWords.cancel(), style: 'cancel' },
            {
                text: inviteRevokeWords.revoke(), style: 'destructive', onPress: async () => {
                    if (!begin()) return;
                    const done = await revokeEntryInvite(anchor, identity, entry.id);
                    finish();
                    if (!done.ok) { setError(done.message); return; }
                    await refreshBoundInvites();
                },
            },
        ]);
    };

    const second = async (entry: OpenedEntry) => {
        if (!anchor || !identity || !entry.confirmation) return;
        if (!begin()) return;
        const done = await secondConfirmation(anchor, identity, entry.confirmation.id);
        if (done.ok) await afterConfirmation();
        finish();
        if (!done.ok) setError(done.message);
    };

    const revoke = (entry: OpenedEntry) => {
        if (!anchor || !identity || !entry.confirmation) return;
        const member = entry.confirmation.callsign;
        Alert.alert(say(COPY.removedConfirmTitle), member
            ? t('@{member} will no longer be confirmed against this entry. You can confirm them again later.', { member })
            : t('This member will no longer be confirmed against this entry. You can confirm them again later.'), [
            { text: t('Cancel'), style: 'cancel' },
            {
                text: t('Revoke'), style: 'destructive', onPress: async () => {
                    if (!begin()) return;
                    const done = await revokeConfirmation(anchor, identity, entry.confirmation!.id);
                    if (done.ok) await afterConfirmation();
                    finish();
                    if (!done.ok) setError(done.message);
                },
            },
        ]);
    };

    const exportPdf = () => {
        if (!anchor || !identity || !opened) return;
        Alert.alert(say(COPY.exportTitle), say(COPY.export), [
            { text: t('Cancel'), style: 'cancel' },
            {
                text: t('Export'), onPress: async () => {
                    if (!begin()) return;
                    try {
                        // Fetched for the export, so the node logs it as one: the PDF is made from this answer.
                        const fresh = await fetchNamesList(anchor, identity, true);
                        if (!fresh.ok) { setError(fresh.message); return; }
                        const html = namesListHtml({ communityName, exportedBy: `@${identity.callsign}`, at: new Date(), entries: openEntries(fresh.value, opened, vouchers) });
                        // Required here, not at the top: a phone built before expo-print fails this export alone, and says so below.
                        const Print = require('expo-print') as typeof import('expo-print');
                        const Sharing = require('expo-sharing') as typeof import('expo-sharing');
                        const FileSystem = require('expo-file-system/legacy') as typeof import('expo-file-system/legacy');
                        const printed = await Print.printToFileAsync({ html });
                        const uri = await namedPrintedPdf(printed.uri, t('Names list'), FileSystem);
                        try {
                            await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: t('Names list') });
                        } finally {
                            // The copy this phone made for sharing goes: what was shared is the admin's to keep safe.
                            await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
                        }
                    } catch {
                        setError(t('The PDF couldn’t be made on this phone. Update the app and try again.'));
                    } finally {
                        finish();
                    }
                },
            },
        ]);
    };

    /**
     * Reads the community's totals and opens the exceptions (the node logs this opening before it answers), then reads
     * the access log, this opening included.
     */
    const openHealth = async () => {
        if (!anchor || !identity) return;
        if (!begin()) return;
        const [summary, ex] = await Promise.all([fetchHealthSummary(anchor, identity), fetchHealthExceptions(anchor, identity)]);
        const lines = await fetchHealthLog(anchor, identity, 30);
        finish();
        setMode({
            kind: 'health',
            body: ex.ok ? ex.value : null,
            waiting: summary.ok ? readWaitingLines(summary.value) : null,
            totals: summary.ok ? readHealthTotals(summary.value) : null,
            totalsMissing: notOnThisNode(summary) ? HEALTH_COPY.totalsNotOnThisNode : HEALTH_COPY.totalsMissing,
            // A log the phone couldn't read says so in both lists, never "nobody has looked".
            logs: lines.ok ? healthLogSections(lines.value) : healthLogSections(null, notOnThisNode(lines) ? 'not_on_this_node' : 'unreadable'),
            // "Couldn't reach" only when nothing answered; an error answer says which part is missing (exceptionsFailureText).
            refused: exceptionsFailureText(ex),
        });
    };

    const setTwoAdmins = async (on: boolean) => {
        if (!anchor || !identity || !opened) return;
        if (!begin()) return;
        const done = await setNamesSettings(anchor, identity, { twoAdminsToConfirm: on });
        finish();
        if (!done.ok) { setError(done.message); return; }
        setOpened({ ...opened, state: { ...opened.state, settings: { ...opened.state.settings, twoAdminsToConfirm: done.value.twoAdminsToConfirm } } });
    };

    // ── views ────────────────────────────────────────────────────────────────────────────────

    const header = (
        <View style={styles.header}>
            <Pressable
                onPress={() => (mode.kind === 'list' ? router.back() : setMode({ kind: 'list' }))}
                style={styles.backButton} accessibilityRole="button" accessibilityLabel={mode.kind === 'list' ? t('Back') : t('Back to the list')}
            >
                <MaterialCommunityIcons name="arrow-left" size={26} color={colors.text.heading} />
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={2} accessibilityRole="header">
                {mode.kind === 'edit' ? (mode.entry ? t('Change an entry') : t('Add a name')) : mode.kind === 'pick' ? (mode.workOff ? t('Work off a debt') : t('Confirm a member'))
                    : mode.kind === 'settle' ? t('Settle a debt')
                    : mode.kind === 'health' ? t('Community health')
                    : mode.kind === 'make_voucher' ? t('Make a voucher')
                    : say(mode.kind === 'check' ? COPY.checkEachOtherTitle : COPY.title)}
            </Text>
        </View>
    );

    /** Buttons are off while an action runs and while the list (re)loads. */
    const off = busy || loading;
    const BUTTONS = {
        primary: [styles.primaryBtn, styles.primaryBtnText], secondary: [styles.secondaryBtn, styles.secondaryBtnText],
        danger: [styles.dangerBtn, styles.dangerBtnText], small: [styles.smallBtn, styles.smallBtnText],
    } as const;
    const btn = (label: string, onPress: () => void, kind: keyof typeof BUTTONS = 'primary', hint?: string) => (
        <Pressable
            key={label}
            style={[BUTTONS[kind][0], off && styles.disabled]}
            onPress={onPress}
            disabled={off}
            accessibilityRole="button"
            accessibilityState={{ disabled: off, busy: off }}
            {...(hint ? { accessibilityHint: hint } : {})}
        >
            <Text style={BUTTONS[kind][1]}>{say(label)}</Text>
        </Pressable>
    );

    const statusBlocks = (
        <>
            {notice ? <View style={styles.notice} accessibilityLiveRegion="polite"><Text style={styles.noticeText}>{say(notice)}</Text></View> : null}
            {error ? (
                <View style={styles.error} accessibilityLiveRegion="assertive">
                    <Text style={styles.errorText}>{say(error)}</Text>
                    {copyRefused ? <View style={styles.buttonRow}>{btn(COPY.startAfresh, startAfresh, 'danger')}</View> : null}
                </View>
            ) : null}
        </>
    );

    /** This phone's own key, for another admin to check in person: a QR code and the same key as a code. */
    const mine = identity ? myKeyCheck(identity) : null;
    /** The list key this phone adds names under, when it can: two admins checking each other compare it too. */
    const listKey = opened ? listKeyOf(opened) : null;
    const myKeyCard = mine ? (
        <View style={styles.keyCard}>
            <Text style={styles.keyCardTitle} accessibilityRole="header">{say(COPY.myKeyTitle)}</Text>
            <Text style={styles.keyCardText}>{say(COPY.myKey)}</Text>
            <View style={styles.qrBox}>
                <QRCode value={mine.qr} size={200} quietZone={8} backgroundColor="#ffffff" color="#000000" />
            </View>
            {/* names-list.ts NAMES_COPY.myCode and listKey, said again with the same code: the code is never looked up. */}
            <Text style={styles.codeText} selectable accessibilityLabel={t('Your code: {code}', { code: mine.code.split('').join(' ') })}>{t('Your code: {code}', { code: mine.code })}</Text>
            {listKey ? (
                <>
                    <Text style={styles.codeText} selectable>{t('This phone adds names under list key {n}, code {code}.', { n: listKey.n, code: listKey.code })}</Text>
                    <Text style={styles.keyCardText}>{say(COPY.compareListKey)}</Text>
                </>
            ) : null}
        </View>
    ) : null;
    const checkSomeone = btn(COPY.checkSomeone, () => startCheck(null), 'secondary');

    let body: React.ReactNode;
    if (loading && !opened) {
        body = <ActivityIndicator color={colors.brand.primary} accessibilityLabel={t('Opening the names list')} />;
    } else if (mode.kind === 'edit') {
        const entry = mode.entry;
        body = (
            <>
                {entry && !entry.text ? (
                    <View style={styles.warn}>
                        <Text style={styles.warnText}>{say(COPY.lockedEntry(entry.key?.n ?? null, callsignOf(entry.key?.maker ?? ''), entry.holders, entry.notTrusting, entry.checkedHere))}</Text>
                    </View>
                ) : null}
                {mode.confirmFor ? <Text style={styles.hint} testID="names-add-confirm-hint">{t('Confirm only someone you know is them.')}</Text> : null}
                <Text style={styles.label}>{t('NAME')}</Text>
                <TextInput
                    style={styles.input} value={name} onChangeText={setName} placeholder={t('Their real name')}
                    placeholderTextColor={colors.text.muted} autoCapitalize="words" autoCorrect={false} accessibilityLabel={t('Their real name')}
                    maxLength={200} editable={!busy}
                />
                <Text style={styles.label}>{t('NOTE (OPTIONAL)')}</Text>
                <TextInput
                    style={[styles.input, styles.noteInput]} value={note} onChangeText={setNote} multiline
                    placeholder={t('How the community knows them')} placeholderTextColor={colors.text.muted}
                    accessibilityLabel={t('A note: how the community knows them')} maxLength={1000} editable={!busy}
                />
                <Text style={styles.hint}>{t('A name and a short note only: no address, date of birth or ID number. Sealed on this phone before it’s sent.')}</Text>
                {formError ? <View style={styles.error}><Text style={styles.errorText}>{say(formError)}</Text></View> : null}
                <View style={styles.buttonRow}>
                    {mode.confirmFor ? btn(t('Add and confirm @{member}', { member: mode.confirmFor.callsign }), saveChecked, 'primary') : btn(t('Save'), saveChecked, 'primary')}
                    {btn(t('Cancel'), () => setMode({ kind: 'list' }), 'secondary')}
                </View>
                {entry ? <View style={styles.buttonRow}>{btn(t('Delete this entry'), () => remove(entry), 'danger')}</View> : null}
            </>
        );
    } else if (mode.kind === 'pick') {
        const candidates = confirmableMembers(members, list ?? { current: null, entries: [], confirmations: [] }, identity?.publicKey ?? '', state?.admins.length ?? 0)
            .filter((m) => !memberQuery.trim() || m.callsign.toLocaleLowerCase().includes(memberQuery.trim().toLocaleLowerCase()));
        // What confirming does, in plain words: the known floor is on by default, so a confirmation gives a limit.
        const givesLimit = mode.workOff ? null : confirmationLimit(state);
        body = (
            <>
                <Text style={styles.body}>
                    {mode.entry.text?.name
                        ? t('Which member is {name}? Confirm only someone you know is them.', { name: mode.entry.text.name })
                        : t('Which member is this person? Confirm only someone you know is them.')}
                </Text>
                {mode.workOff ? <Text style={styles.hint}>{t('They work off {amount}: a known floor of 0, and every Bean they receive above 0 goes to the Commons until it is cleared.', { amount: beansWords(leftOf(mode.workOff)) })}</Text> : null}
                {givesLimit !== null ? <Text style={styles.hint}>{t('Once confirmed, their limit grows by up to {amount}: your community’s known floor, while they keep an offer listed.', { amount: beansWords(givesLimit) })}</Text> : null}
                <TextInput
                    style={styles.search} value={memberQuery} onChangeText={setMemberQuery} placeholder={t('Find a member')}
                    placeholderTextColor={colors.text.muted} autoCorrect={false} accessibilityLabel={t('Find a member by name')}
                />
                {candidates.length === 0 ? <Text style={styles.hint}>{t('Nobody here is waiting to be confirmed.')}</Text> : null}
                {candidates.slice(0, 100).map((m) => (
                    <Pressable
                        key={m.publicKey} style={[styles.pickRow, off && styles.disabled]} disabled={off}
                        onPress={() => confirmAs(mode.entry, m)} accessibilityRole="button"
                        accessibilityLabel={mode.entry.text?.name
                            ? t('Confirm @{member} as {name}', { member: m.callsign, name: mode.entry.text.name })
                            : t('Confirm @{member} as this entry', { member: m.callsign })}
                    >
                        <Text style={styles.pickName}>@{m.callsign}</Text>
                    </Pressable>
                ))}
            </>
        );
    } else if (mode.kind === 'settle') {
        body = (
            <>
                <Text style={styles.body}>{debtLine(mode.debt, at)}</Text>
                <Text style={styles.hint}>{DEBT_COPY.settle(mode.debt)}</Text>
                <Text style={styles.label}>{t('THE PAYMENT’S REFERENCE')}</Text>
                <TextInput
                    style={styles.input} value={payRef} onChangeText={setPayRef} placeholder={t('As their app showed it')}
                    placeholderTextColor={colors.text.muted} autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('The payment’s reference')}
                    maxLength={100} editable={!busy}
                />
                <Text style={styles.label}>{t('NOTE (OPTIONAL)')}</Text>
                <TextInput
                    style={[styles.input, styles.noteInput]} value={settleNote} onChangeText={setSettleNote} multiline
                    placeholder={t('No name: it is kept unsealed')} placeholderTextColor={colors.text.muted}
                    accessibilityLabel={t('A note, with no name in it')} maxLength={200} editable={!busy}
                />
                <View style={styles.buttonRow}>
                    {btn(DEBT_COPY.settleButton, () => settleWith(mode.entry, mode.debt), 'primary')}
                    {btn(t('Cancel'), () => setMode({ kind: 'list' }), 'secondary')}
                </View>
            </>
        );
    } else if (mode.kind === 'health') {
        const rows = mode.body ? exceptionRows(mode.body, entries) : [];
        const departed = mode.body ? departedRows(mode.body, entries) : [];
        const logList = (section: HealthLogSection) => (
            <>
                <Text style={styles.label} accessibilityRole="header">{section.heading}</Text>
                <Text style={styles.hint}>{section.hint}</Text>
                {section.lines.length === 0 ? <Text style={styles.hint}>{section.empty}</Text> : null}
                {section.lines.map((l) => <Text key={l.key} style={styles.logLine}>{l.text}</Text>)}
            </>
        );
        body = (
            <>
                <Text style={styles.label} accessibilityRole="header">{say(HEALTH_COPY.totalsHeading)}</Text>
                <Text style={styles.hint}>{say(HEALTH_COPY.totalsHint)}</Text>
                {mode.totals ? (
                    <View style={styles.entry}>
                        {totalsRows(mode.totals).map((row) => (
                            <View key={row.label} accessible accessibilityLabel={t('{label}: {value}', { label: row.label, value: row.value })}>
                                <Text style={styles.hint}>{row.label}</Text>
                                <Text style={styles.entryName}>{row.value}</Text>
                            </View>
                        ))}
                    </View>
                ) : <Text style={styles.hint}>{say(mode.totalsMissing)}</Text>}
                {mode.refused ? (
                    <View style={styles.warn} accessibilityLiveRegion="polite"><Text style={styles.warnText}>{say(mode.refused)}</Text></View>
                ) : null}
                {mode.body ? (
                    <>
                        <Text style={styles.body}>
                            {tn(mode.body.settings.quietDays,
                                'Only confirmed members, past {pct}% of their floor or in debit with no sale for {n} day. Their trades are never shown.',
                                'Only confirmed members, past {pct}% of their floor or in debit with no sale for {n} days. Their trades are never shown.',
                                { pct: mode.body.settings.debtLinePct })}
                        </Text>
                        {[ruleStartsLine(mode.body.rule), ...waitingLineSentences(mode.waiting)].filter((line): line is string => !!line).map((line) => (
                            <Text key={line} style={styles.body} testID="health-rule-date">{line}</Text>
                        ))}
                        <Text style={styles.label}>{t('PAST A LINE')}</Text>
                        {rows.length === 0 ? <Text style={styles.hint}>{t('Nobody is past a line.')}</Text> : null}
                        {rows.map((r) => (
                            <View key={r.key} style={styles.entry}>
                                <Text style={styles.entryName}>{r.name}</Text>
                                <Text style={styles.entryNote}>{r.detail}</Text>
                            </View>
                        ))}
                        <Text style={styles.label}>{t('LEFT WITH A DEBT')}</Text>
                        {departed.length === 0 ? <Text style={styles.hint}>{t('Nobody left owing Beans.')}</Text> : null}
                        {departed.map((r) => (
                            <View key={r.key} style={styles.entry}>
                                <Text style={styles.entryName}>{r.name}</Text>
                                <Text style={styles.entryNote}>{r.detail}</Text>
                            </View>
                        ))}
                        {vouchers && (
                            <>
                                <Text style={styles.label} accessibilityRole="header">{t('VOUCHERS')}</Text>
                                <Text style={styles.hint}>{t('Members who vouch for new joiners, and how much of their vouched credit was written off.')}</Text>
                                {vouchers.length === 0 ? <Text style={styles.hint}>{t('Nobody has a voucher budget.')}</Text> : null}
                                {[...vouchers].sort((a, b) => (b.writtenOff || 0) - (a.writtenOff || 0)).map((v) => (
                                    <View key={v.memberPubkey} style={styles.entry}>
                                        <Text style={styles.entryName}>{(callsignOf(v.memberPubkey) || v.callsign) ? `@${callsignOf(v.memberPubkey) || v.callsign}` : t('a voucher')}</Text>
                                        <Text style={styles.entryNote}>
                                            {v.noLimit
                                                // An owner vouches with no limit (Marty, 9 Nov): no budget figure.
                                                // Every budget figure is whole hundredths (formatHundredths); belowZero is a count of people.
                                                ? t('No limit · {vouched} vouched · {belowZero} below zero · {writtenOff} written off · {passedOn} passed on', {
                                                    vouched: formatHundredths(v.vouched),
                                                    belowZero: v.belowZero,
                                                    writtenOff: formatHundredths(v.writtenOff),
                                                    passedOn: formatHundredths(passedOnAmountOf(v.passedOn) ?? 0),
                                                })
                                                : t('{left} of {level} left · {vouched} vouched · {belowZero} below zero · {writtenOff} written off · {passedOn} passed on', {
                                                left: formatHundredths(v.left),
                                                level: formatHundredths(v.level),
                                                vouched: formatHundredths(v.vouched),
                                                belowZero: v.belowZero,
                                                writtenOff: formatHundredths(v.writtenOff),
                                                passedOn: formatHundredths(passedOnAmountOf(v.passedOn) ?? 0),
                                            })}
                                        </Text>
                                    </View>
                                ))}
                            </>
                        )}
                    </>
                ) : null}
                {logList(mode.logs.balance)}
                {logList(mode.logs.trades)}
                <View style={styles.buttonRow}>{btn(t('Back to the list'), () => setMode({ kind: 'list' }), 'secondary')}</View>
            </>
        );
    } else if (mode.kind === 'make_voucher') {
        // 500 to 2,000 Beans, in whole hundredths as every budget figure is (core beans()).
        const QUICK_BUDGETS = [beans(500), beans(1000), beans(1500), beans(2000)];
        body = (
            <>
                <Text style={styles.body}>
                    {t('Make @{callsign} a voucher?', { callsign: mode.callsign })}
                </Text>
                <Text style={styles.hint}>
                    {t('They get a budget of {amount} Beans to vouch for the people they invite, up to 100 each. Every owner and admin can see this in the known floor’s log.', { amount: formatHundredths(makeVoucherAmount) })}
                </Text>

                <Text style={styles.label}>{t('BUDGET AMOUNT')}</Text>
                <View style={styles.chipRow}>
                    {QUICK_BUDGETS.map((amt) => (
                        <Pressable
                            key={amt}
                            style={[styles.chip, makeVoucherAmount === amt && styles.chipActive, off && styles.disabled]}
                            onPress={() => setMakeVoucherAmount(amt)}
                            disabled={off}
                            accessibilityRole="button"
                            accessibilityLabel={formatHundredths(amt)}
                        >
                            <Text style={[styles.chipText, makeVoucherAmount === amt && styles.chipTextActive]}>
                                {formatHundredths(amt)}
                            </Text>
                        </Pressable>
                    ))}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16, marginVertical: 16 }}>
                    <Pressable
                        style={[styles.smallBtn, (budgetLevelDown(makeVoucherAmount) === null || off) && styles.disabled]}
                        onPress={() => setMakeVoucherAmount((a) => budgetLevelDown(a) ?? a)}
                        disabled={budgetLevelDown(makeVoucherAmount) === null || off}
                        accessibilityRole="button"
                        accessibilityLabel={t('Decrease budget by 100')}
                    >
                        <Text style={styles.smallBtnText}>−</Text>
                    </Pressable>
                    <Text style={{ fontSize: 18, fontWeight: '700', color: colors.text.heading }}>
                        {tn(makeVoucherAmount / 100, '{amount} Bean', '{amount} Beans', { amount: formatHundredths(makeVoucherAmount) })}
                    </Text>
                    <Pressable
                        style={[styles.smallBtn, (budgetLevelUp(makeVoucherAmount) === null || off) && styles.disabled]}
                        onPress={() => setMakeVoucherAmount((a) => budgetLevelUp(a) ?? a)}
                        disabled={budgetLevelUp(makeVoucherAmount) === null || off}
                        accessibilityRole="button"
                        accessibilityLabel={t('Increase budget by 100')}
                    >
                        <Text style={styles.smallBtnText}>+</Text>
                    </Pressable>
                </View>

                <View style={styles.buttonRow}>
                    {btn(t('Make a voucher'), async () => {
                        if (!anchor || !identity || !begin()) return;
                        const done = await makeNamesVoucher(anchor, identity, mode.entry.id, makeVoucherAmount);
                        finish();
                        if (!done.ok) { setError(done.message); return; }
                        setNotice(t('Made @{callsign} a voucher with a budget of {amount} Beans.', { callsign: mode.callsign, amount: formatHundredths(makeVoucherAmount) }));
                        setMode({ kind: 'list' });
                        void load();
                    }, 'primary')}
                    {btn(t('Cancel'), () => setMode({ kind: 'list' }), 'secondary')}
                </View>
            </>
        );
    } else if (mode.kind === 'check') {
        const who = mode.picked?.callsign ?? '';
        body = (
            <>
                <Text style={styles.body}>{say(COPY.checkIntro(who))}</Text>
                {myKeyCard}
                {scanning && permission && !permission.granted ? <Text style={styles.hint}>{say(COPY.cameraNeeded)}</Text> : null}
                <View style={styles.buttonRow}>
                    {btn(COPY.scanButton, async () => {
                        setCheckError(null);
                        scanLock.current = false;
                        if (!permission?.granted) await requestPermission();
                        setScanning(true);
                    }, 'primary')}
                </View>
                <Text style={styles.label}>{say(COPY.codeLabel)}</Text>
                <TextInput
                    style={styles.input} value={typedCode} onChangeText={setTypedCode} placeholder="0000 0000 0000 0000 0000"
                    placeholderTextColor={colors.text.muted} keyboardType="number-pad" autoCorrect={false} maxLength={30}
                    accessibilityLabel={who ? t("The code on @{member}'s phone", { member: who }) : t('The code on the other admin’s phone')}
                />
                {checkError ? <View style={styles.error} accessibilityLiveRegion="assertive"><Text style={styles.errorText}>{say(checkError)}</Text></View> : null}
                <View style={styles.buttonRow}>
                    {btn(COPY.compareButton, () => { void finishCheck(typedCode); }, 'primary')}
                    {btn(t('Cancel'), () => setMode({ kind: 'list' }), 'secondary')}
                </View>
            </>
        );
    } else if (plan && plan.kind !== 'ready' && opened) {
        const words = planWords(opened);
        const maker = plan.kind === 'refused' ? plan.maker ?? null : null;
        body = (
            <>
                {words ? (
                    <View style={styles.warn} accessibilityLiveRegion="polite">
                        <Text style={styles.warnText}>{say(words)}</Text>
                    </View>
                ) : null}
                <View style={styles.buttonRow}>
                    {plan.kind === 'refused' && plan.reason === 'untrusted_maker' && plan.canCheck && maker
                        ? btn(COPY.checkButton(callsignOf(maker)), () => startCheck({ pubkey: maker, callsign: callsignOf(maker) }), 'primary') : null}
                    {plan.kind === 'refused' && plan.reason === 'untrusted_maker' && plan.canStartAgain && opened.pin.chain.length === 0
                        ? btn(COPY.startAgainButton, startAgain, 'danger') : null}
                    {plan.kind === 'wait' && plan.canMakeNew ? btn(COPY.makeNewButton, startAgain, 'danger') : null}
                    {plan.kind === 'refused' && plan.reason === 'rolled_back' ? btn(COPY.putBackButton, putBack, 'primary') : null}
                    {plan.kind === 'refused' && plan.canFollow && (plan.reason === 'different_history' || (plan.reason === 'untrusted_maker' && opened.pin.chain.length > 0))
                        ? btn(COPY.followButton, follow, 'danger') : null}
                    {plan.kind === 'refused' && plan.reason === 'other_community' ? null : checkSomeone}
                </View>
                {myKeyCard}
            </>
        );
    } else if (plan?.kind === 'ready' && opened && unkept.length) {
        // A Remove this phone couldn't keep (round 16, :186): nothing is written, and the list isn't offered, until it is.
        const who = unkept.map((k) => ({ pubkey: k, callsign: callsignOf(k) }));
        body = (
            <>
                <View style={styles.warn} accessibilityLiveRegion="assertive">
                    <Text style={styles.warnText}>{say(COPY.removeNotKept(who.map((a) => a.callsign)))}</Text>
                </View>
                <View style={styles.buttonRow}>{who.map((a) => btn(COPY.removeKeyButton(a.callsign), () => removeKey(a), 'primary'))}</View>
            </>
        );
    } else if (plan?.kind === 'ready' && state && opened && !stale) {
        const others = state.admins.filter((a) => a.pubkey !== identity?.publicKey);
        body = (
            <>
                {others.map((a) => (
                    <View key={a.pubkey} style={styles.entry}>
                        {trusted(a.pubkey) ? (
                            <>
                                <Text style={styles.entryName}>@{a.callsign}</Text>
                                <View style={styles.buttonRow}>
                                    {btn(COPY.sendAgainButton(a.callsign), () => { void sendAgain(a); }, 'small')}
                                    {btn(COPY.removeKeyButton(a.callsign), () => removeKey(a), 'small')}
                                </View>
                            </>
                        ) : (
                            <>
                                <Text style={styles.entryNote}>{say(COPY.toCheck(a.callsign))}</Text>
                                {/* Remove works for any admin the server lists, checked here or not (design Addendum 2, ruling 4). */}
                                <View style={styles.buttonRow}>
                                    {btn(COPY.checkButton(a.callsign), () => startCheck({ pubkey: a.pubkey, callsign: a.callsign }), 'small')}
                                    {btn(COPY.removeKeyButton(a.callsign), () => removeKey(a), 'small')}
                                </View>
                            </>
                        )}
                    </View>
                ))}
                <View style={styles.buttonRow}>
                    {btn(t('Add a name'), () => openForm(null), 'primary')}
                    {btn(t('Export as PDF'), exportPdf, 'secondary', t('Makes a PDF of the list on this phone, to keep with your paper copy'))}
                    {btn(t('Community health'), () => { void openHealth(); }, 'secondary', t('Opens who is past a debt line (every opening is logged for all admins)'))}
                </View>
                {isCommittee && (
                    <View style={styles.chipRow}>
                        <Pressable
                            style={[styles.chip, filter === 'all' && styles.chipActive]}
                            onPress={() => setFilter('all')}
                            accessibilityRole="button"
                            accessibilityLabel={t('All')}
                        >
                            <Text style={[styles.chipText, filter === 'all' && styles.chipTextActive]}>{t('All')}</Text>
                        </Pressable>
                        <Pressable
                            style={[styles.chip, filter === 'vouchers' && styles.chipActive]}
                            onPress={() => setFilter('vouchers')}
                            accessibilityRole="button"
                            accessibilityLabel={t('Vouchers')}
                        >
                            <Text style={[styles.chipText, filter === 'vouchers' && styles.chipTextActive]}>{t('Vouchers')}</Text>
                        </Pressable>
                    </View>
                )}
                <TextInput
                    style={styles.search} value={query} onChangeText={setQuery} placeholder={t('Search names and notes')}
                    placeholderTextColor={colors.text.muted} autoCorrect={false} accessibilityLabel={t('Search names and notes')}
                />
                {/* The counts, each its own phrase in the line. */}
                <Text style={styles.hint}>
                    <Text>{tn(state.counts.entries, '{n} entry', '{n} entries')}</Text>
                    <Text>{' · '}</Text>
                    <Text>{tn(state.counts.confirmed, '{n} confirmed', '{n} confirmed')}</Text>
                    {state.counts.awaitingSecond ? <Text>{' · '}</Text> : null}
                    {state.counts.awaitingSecond ? <Text>{tn(state.counts.awaitingSecond, '{n} waiting for a second admin', '{n} waiting for a second admin')}</Text> : null}
                    {vouchers ? <Text>{' · '}</Text> : null}
                    {vouchers ? <Text>{tn(vouchers.length, '{n} voucher', '{n} vouchers')}</Text> : null}
                </Text>
                {filteredShown.map((e) => {
                    const acts = e.confirmation ? confirmationActions(e.confirmation, identity?.publicKey ?? '') : null;
                    // Its debt history (#1597): while one is open, nobody is confirmed against it; the way on is settling it.
                    const history = debtsOfEntry(debts, e.id);
                    const open = openDebtOf(debts, e.id);
                    const invite = invitesForEntry(boundInvites, e.id)[0];
                    // An invite out for this entry (I2): who made it and the days it has left; Share again for its maker, Revoke
                    // for its maker or an owner, and no second Invite this person while it lives (the node refuses one).
                    const out = invite ? inviteOutLine(invite, callsignOf(invite.createdBy), Date.now()) : null;
                    const mineOut = !!out && invite?.createdBy === identity?.publicKey;
                    const shareAgainCode = mineOut ? myEntryCodes.get(e.id) : undefined;
                    const mayRevokeOut = !!out && (mineOut || amOwner);
                    return (
                        <View key={e.id} style={styles.entry}>
                            {e.text ? (
                                <>
                                    <Text style={styles.entryName}>{e.text.name}</Text>
                                    {e.text.note ? <Text style={styles.entryNote}>{e.text.note}</Text> : null}
                                </>
                            ) : (
                                <Text style={styles.lockedText}>{say(COPY.lockedEntry(e.key?.n ?? null, callsignOf(e.key?.maker ?? ''), e.holders, e.notTrusting, e.checkedHere))}</Text>
                            )}
                            {e.voucher ? (
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                                    <View style={styles.voucherTag}>
                                        <Text style={styles.voucherTagText}>{t('Voucher')}</Text>
                                    </View>
                                    <Text style={styles.entryMeta}>
                                        {e.voucher.noLimit
                                            ? t('No limit')
                                            : t('{left} of {level} left', { left: formatHundredths(e.voucher.left), level: formatHundredths(e.voucher.level) })}
                                    </Text>
                                </View>
                            ) : null}
                            <Text style={styles.entryMeta}>{e.confirmation ? confirmationLine(e.confirmation, at) : t('No member confirmed against it')}</Text>
                            {/* Its newest bound invite: on an unconfirmed entry, always; on a confirmed or waiting one, when the invite
                                promised a voucher budget, so what became of it is seen (#2970's review, note 2). */}
                            {out ? (
                                <Text style={styles.entryMeta} testID="names-entry-invite-out">{out}</Text>
                            ) : invite && showsBoundInviteLine(invite, !!e.confirmation) ? (
                                <Text style={styles.entryMeta}>{boundInviteLine(invite, (pk) => (callsignOf(pk) ? `@${callsignOf(pk)}` : 'Someone'))}</Text>
                            ) : null}
                            {history.map((d) => (
                                <Text key={d.id} style={[styles.entryMeta, d.status === 'open' && styles.lockedText]}>{debtLine(d, at)}</Text>
                            ))}
                            <View style={styles.buttonRow}>
                                {e.voucher ? btn(t('See voucher card ›'), () => setSelectedVoucherPubkey(e.voucher!.memberPubkey), 'small') : null}
                                {canMakeVoucher(e, isCommittee, identity?.publicKey, ownerOnlyTargets) && e.confirmation
                                    ? btn(t('Make a voucher'), () => {
                                        setMakeVoucherAmount(nearestBudgetLevel(voucherBlock?.settings?.voucherBudget));
                                        setMode({ kind: 'make_voucher', entry: e, memberPubkey: e.confirmation!.memberPubkey, callsign: voucherCallsignFor(e, callsignOf) });
                                    }, 'small')
                                    : null}
                                {btn(e.text ? t('Change') : t('Type it again'), () => openForm(e), 'small')}
                                {shareAgainCode && e.text ? btn(t('Share again'), () => setInvited({ name: e.text!.name, code: shareAgainCode, offline: false }), 'small') : null}
                                {mayRevokeOut ? btn(inviteRevokeWords.revoke(), () => revokeOut(e), 'small') : null}
                                {!e.confirmation && e.text && !open && !out ? btn(t('Invite this person'), () => inviteEntry(e), 'small') : null}
                                {!e.confirmation && e.text && !open ? btn(t('Confirm a member'), () => { setMemberQuery(''); setMode({ kind: 'pick', entry: e }); }, 'small') : null}
                                {!e.confirmation && e.text && open && !open.repaying_pubkey
                                    ? btn(t('Work it off'), () => { setMemberQuery(''); setMode({ kind: 'pick', entry: e, workOff: open }); }, 'small') : null}
                                {e.text && open ? btn(t('Count a payment made without the code'), () => { setPayRef(''); setSettleNote(''); setMode({ kind: 'settle', entry: e, debt: open }); }, 'small') : null}
                                {e.text && open ? btn(t('Share the pay-back code'), () => sharePayBackCode(open), 'small') : null}
                                {open ? btn(t('Ask to forgive it'), () => askToForgive(open), 'small') : null}
                                {acts?.second ? btn(t('Confirm as second admin'), () => second(e), 'small') : null}
                                {acts?.revoke ? btn(t('Revoke'), () => revoke(e), 'small') : null}
                            </View>
                        </View>
                    );
                })}
                {filter === 'vouchers' && filteredRoleVouchers.map((rv) => (
                    <View key={rv.memberPubkey} style={styles.entry}>
                        <Text style={styles.entryName}>@{rv.callsign}</Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                            <View style={styles.voucherTag}>
                                <Text style={styles.voucherTagText}>{t('Voucher')}</Text>
                            </View>
                            <Text style={styles.entryMeta}>
                                {rv.noLimit
                                    // An owner vouches with no limit (Marty, 9 Nov): no budget figure, as the VOUCHERS section.
                                    ? t('No limit · {vouched} vouched', { vouched: formatNumber(rv.peopleVouched) })
                                    : t('{left} of {level} left · {vouched} vouched', {
                                        left: formatHundredths(rv.left),
                                        level: formatHundredths(rv.level),
                                        vouched: formatNumber(rv.peopleVouched),
                                    })}
                            </Text>
                        </View>
                        <View style={styles.buttonRow}>
                            {btn(t('See voucher card ›'), () => setSelectedVoucherPubkey(rv.memberPubkey), 'small')}
                            {btn(t('Add their name'), () => openForm(null), 'small')}
                        </View>
                    </View>
                ))}
                {filter === 'vouchers' && filteredShown.length === 0 && filteredRoleVouchers.length === 0 ? (
                    <Text style={styles.hint}>
                        {query.trim()
                            ? t('No vouchers match your search.')
                            : t('No vouchers yet. Vouchers get a budget to vouch for new members they invite.')}
                    </Text>
                ) : null}
                {state.me.owner ? (
                    <>
                        <Text style={styles.label}>{t('SETTINGS (OWNERS)')}</Text>
                        <View style={styles.switchRow}>
                            <Text style={styles.switchLabel}>{say(COPY.twoAdminsLabel)}</Text>
                            <Switch
                                value={state.settings.twoAdminsToConfirm} onValueChange={setTwoAdmins} disabled={off}
                                accessibilityLabel={say(COPY.twoAdminsLabel)} accessibilityHint={say(COPY.twoAdminsHelp)}
                            />
                        </View>
                        <Text style={styles.hint}>{say(COPY.twoAdminsHelp)}</Text>
                    </>
                ) : null}
                <Text style={styles.hint}>{say(COPY.notShownToMembers)}</Text>
                <Text style={styles.label}>{t('WHO OPENED OR CHANGED THE LIST')}</Text>
                {log.length === 0 ? <Text style={styles.hint}>{t('Nothing yet.')}</Text> : null}
                {log.map((l) => <Text key={l.id} style={styles.logLine}>{logLineText(l, at)}</Text>)}
                <View style={styles.buttonRow}>
                    {checkSomeone}
                    {btn(showMyKey ? COPY.hideMyKey : COPY.showMyKey, () => setShowMyKey(!showMyKey), 'secondary')}
                </View>
                {showMyKey ? myKeyCard : null}
            </>
        );
    } else if (stale && opened) {
        // The list on screen is stale (round 13): say what the pin stands by, and offer to open it again.
        body = (
            <>
                <View style={styles.warn} accessibilityLiveRegion="polite">
                    <Text style={styles.warnText}>{say(stale.length ? COPY.stillRemoving(stale) : COPY.notReady)}</Text>
                </View>
                <View style={styles.buttonRow}>{btn(COPY.openAgainButton, () => { void load(); }, 'primary')}</View>
            </>
        );
    } else if (error) {
        // The server answered nothing usable (a re-keyed account is refused, say): this phone's key can still be shown.
        body = myKeyCard;
    } else {
        body = null;
    }

    return (
        <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
            <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
            {header}
            <KeyboardAwareScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bottomOffset={24}>
                {mode.kind === 'list' ? (
                    <>
                        <Text style={styles.body}>{say(showWho ? COPY.who : firstSentence(COPY.who).first)}</Text>
                        <Pressable
                            style={[styles.smallBtn, styles.moreBtn]} onPress={() => setShowWho(!showWho)} accessibilityRole="button"
                            accessibilityState={{ expanded: showWho }}
                        >
                            <Text style={styles.smallBtnText}>{say(showWho ? COPY.whoLess : COPY.whoMore)}</Text>
                        </Pressable>
                    </>
                ) : null}
                {statusBlocks}
                {body}
                {busy ? <ActivityIndicator color={colors.brand.primary} accessibilityLabel={t('Working')} /> : null}
                {loading && opened ? (
                    <View style={styles.notice} accessibilityLiveRegion="polite">
                        <ActivityIndicator color={colors.brand.primary} accessibilityLabel={say(COPY.reloading)} />
                        <Text style={styles.noticeText}>{say(COPY.reloading)}</Text>
                    </View>
                ) : null}
            </KeyboardAwareScrollView>
            {/* The scanner: full screen, a camera and one button, no text field (so no keyboard provider in a Modal). */}
            <LightBarModal visible={scanning && !!permission?.granted} animationType="slide" onRequestClose={() => setScanning(false)}>
                <SafeAreaView style={styles.scanner} edges={['top', 'left', 'right', 'bottom']}>
                    <Text style={styles.scannerText}>{say(COPY.checkIntro(mode.kind === 'check' ? mode.picked?.callsign ?? '' : ''))}</Text>
                    <View style={styles.camera}>
                        <CameraView style={StyleSheet.absoluteFillObject} barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScanned} />
                    </View>
                    <View style={styles.buttonRow}>{btn(COPY.stopScan, () => setScanning(false), 'secondary')}</View>
                </SafeAreaView>
            </LightBarModal>
            <Modal visible={!!invited} animationType="slide" onRequestClose={() => setInvited(null)}>
                <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
                    <ScrollView contentContainerStyle={styles.scroll}>
                        <Text style={styles.headerTitle} accessibilityRole="header">{t('Invite {name}', { name: invited?.name ?? '' })}</Text>
                        <Text style={styles.body}>
                            {invited?.offline
                                ? t('No signal, so this is an offline ticket. When they join with it, they are confirmed as this person, by you.')
                                : t('When they join with this invite, they are confirmed as this person, by you. Give it to them yourself.')}
                        </Text>
                        {invited && anchor ? (
                            <View style={styles.keyCard}>
                                <View style={styles.qrBox}>
                                    <QRCode value={invited.offline ? invited.code : inviteLink(anchor, invited.code)} size={200} quietZone={8} backgroundColor="#ffffff" color="#000000" />
                                </View>
                                <Text style={styles.codeText} selectable>{invited.code}</Text>
                            </View>
                        ) : null}
                        <View style={styles.buttonRow}>
                            {btn(t('Share'), () => {
                                if (invited && anchor) Share.share({ message: invited.offline ? invited.code : t('Join us on BeanPool: {link}\n\nOr enter this invite code in the app: {code}', { link: inviteLink(anchor, invited.code), code: invited.code }) }).catch(() => {});
                            }, 'secondary')}
                            {btn(t('Done'), () => setInvited(null))}
                        </View>
                    </ScrollView>
                </SafeAreaView>
            </Modal>
            <Modal visible={!!selectedVoucherPubkey} animationType="slide" onRequestClose={() => setSelectedVoucherPubkey(null)}>
                <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
                    {anchor && identity && selectedVoucherPubkey && (
                        <VoucherCard
                            anchorUrl={anchor}
                            identity={identity}
                            memberPubkey={selectedVoucherPubkey}
                            entry={entries.find((e) => e.voucher?.memberPubkey === selectedVoucherPubkey || e.confirmation?.memberPubkey === selectedVoucherPubkey) ?? null}
                            nameOf={callsignOf}
                            onClose={() => setSelectedVoucherPubkey(null)}
                            onVoucherUpdated={() => { void load(); }}
                        />
                    )}
                </SafeAreaView>
            </Modal>
        </SafeAreaView>
    );
}
