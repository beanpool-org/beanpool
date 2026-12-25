/**
 * PeoplePage — Friends, Community, Invites
 *
 * Multi-view People tab with search, avatars, and relative dates.
 */

import { useState, useEffect, useMemo, useRef, useCallback, type KeyboardEvent } from 'react';
import {
    getFriends, addFriendApi, removeFriendApi, getAddedYou, getJoinRequests, request,
    type FriendEntry, type Member, type MemberCard, type AddedYou, type CommunityInfo,
} from '../lib/api';
import { type BeanPoolIdentity } from '../lib/identity';
import { resolveAvatarUrl } from '../lib/avatar';
import { InvitePage } from './InvitePage';
import { WantsToJoin } from '../components/WantsToJoin';
import { getBlockedUsers, onBlocklistUpdated } from '../lib/blocklist';
import {
    useMembersOnDemand, useMemberSearch, membersNear, dayBudgetWords, getMembersWhole, isMembersOnDemandRefusal,
    MEMBERS_SEARCH_LIMIT, MEMBERS_SEARCH_MIN_CHARS,
} from '../lib/members-on-demand';
import { MEMBER_SORT_WORDS, friendRemovalNoneThere, t, tn, word, type MemberSort, type WordKey } from '@beanpool/core';
import { MEMBERS_DRAWN_STEP, keepMemberSort, keptMemberSort, memberSortsFor, orderMembers } from '../lib/member-sort';
import { readMyArea } from '../lib/member-area';
import { type LocalCommunityWays } from '../components/LocalCommunityMark';
import { Sentence } from '../components/Sentence';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';
import { onlyAdminsInvite, readInviteRole, roleReadRefused, mayInviteHere, takesKnocks, type InviteRole } from '../lib/node-invites';
import { CreditPeoplePanel, type CreditStart } from '../components/CreditPeoplePanel';

interface Props extends LocalCommunityWays {
    identity: BeanPoolIdentity;
    initialView?: SubView;
    navNonce?: number;
    onViewChange?: (view: SubView) => void;
    /** Opened from the line "N people asked to join" (the Needs-you icon, Home): Invites says so if nobody is waiting now. */
    fromNotice?: boolean;
    onNavigate?: (tab: string, conversationId?: string) => void;
    onOpenProfile?: (pubkey: string) => void;
    preview?: boolean;
    canSeeKnocks?: boolean;
    /** Opened from the bell's `credit` row or the Invites door: Community with Show credit on at this chip (App carries it). */
    creditStart?: CreditStart | null;
}

type SubView = 'friends' | 'community' | 'invites';

const SUB_VIEWS: SubView[] = ['friends', 'community', 'invites'];
const tabId = (v: SubView) => `people-tab-${v}`;
const panelId = (v: SubView) => `people-panel-${v}`;
/** The three panes' names on the sub-nav (the phone's): word() keys, shown through t(). */
const PANE_WORDS: Readonly<Record<SubView, WordKey>> = {
    friends: word('👫 Friends'),
    community: word('🏘️ Community'),
    invites: word('🎟️ Invites'),
};

/** Convert a date to a relative "Xd ago" / "Xw ago" string, in the member's language (the phone's short forms). */
function relativeDate(dateStr: string): string {
    const now = Date.now();
    const then = new Date(dateStr).getTime();
    const diffMs = now - then;
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return t('just now');
    if (diffMin < 60) return t('{n}m ago', { n: diffMin });
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return t('{n}h ago', { n: diffHr });
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays < 7) return t('{n}d ago', { n: diffDays });
    const diffWeeks = Math.floor(diffDays / 7);
    if (diffWeeks < 5) return t('{n}w ago', { n: diffWeeks });
    const diffMonths = Math.floor(diffDays / 30);
    if (diffMonths < 12) return t('{n}mo ago', { n: diffMonths });
    const diffYears = Math.floor(diffDays / 365);
    return t('{n}y ago', { n: diffYears });
}

/** Avatar circle with image or deterministic preset (no bare initials, Pictures S4) */
function Avatar({ callsign, avatarUrl, pubkey, size = 40 }: { callsign: string; avatarUrl?: string | null; pubkey?: string | null; size?: number }) {
    const sizeStyle = { width: size, height: size, minWidth: size };
    const resolved = resolveAvatarUrl(avatarUrl, pubkey || callsign) || '/avatars/avatar_bean_green.webp';

    return (
        <img 
            src={resolved} 
            alt={callsign}
            className="rounded-full object-cover border border-nature-200 dark:border-nature-700 shrink-0"
            style={sizeStyle}
        />
    );
}

export function PeoplePage({ identity, initialView = 'friends', navNonce, onViewChange, fromNotice, onNavigate, onOpenProfile, preview, canSeeKnocks, creditStart, ...ways }: Props) {
    const [view, setView] = useState<SubView>(initialView);
    // Invites was opened from the line "N people asked to join" (App carries it across a remount; it ends here with the next
    // pill the member picks, and in App with a tab-bar visit): WantsToJoin says so if nobody is waiting now.
    const [askedNotice, setAskedNotice] = useState(!!fromNotice);
    useEffect(() => { setAskedNotice(!!fromNotice); }, [fromNotice, navNonce]);
    const switchView = (v: SubView) => {
        setView(v);
        setAskedNotice(false);
        onViewChange?.(v);
    };
    const [friends, setFriends] = useState<FriendEntry[]>([]);
    const [members, setMembers] = useState<Member[]>([]);
    const [loading, setLoading] = useState(false);
    // The whole list couldn't be read (offline, the node busy): said, with Try again, never an empty list.
    const [membersFailed, setMembersFailed] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    // Show credit is on: the node's credit list replaces the plain member list below (same people, search and order).
    const [creditShowing, setCreditShowing] = useState(false);
    // The credit start (the bell's ask, the Invites door) already used in this visit: Community opened by hand starts with credit off.
    const [creditUsed, setCreditUsed] = useState<number | null>(null);
    // The Show credit panel says this viewer's credit view is an owner's or admin's: only then is Trusted offered (lib/member-sort).
    const [seesGrantedCredit, setSeesGrantedCredit] = useState(false);
    // The Community list's sort, the phone's five (Newest first): the last one picked, kept for the life of the page as the
    // phone keeps it (lib/member-sort).
    const [sortPicked, setSortPicked] = useState<MemberSort>(keptMemberSort);
    const pickSort = (s: MemberSort) => { keepMemberSort(s); setSortPicked(s); };

    const [blocklistVersion, setBlocklistVersion] = useState(0);

    const tabRefs = useRef<Partial<Record<SubView, HTMLButtonElement | null>>>({});

    // WAI-ARIA tabs pattern: one tab in the Tab order (the selected one); Left/Right move between tabs and
    // wrap, Home/End jump to the ends. Moving focus also selects, as the tabs only swap an in-page view.
    const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
        const i = SUB_VIEWS.indexOf(view);
        let next: SubView | null = null;
        if (e.key === 'ArrowRight') next = SUB_VIEWS[(i + 1) % SUB_VIEWS.length];
        else if (e.key === 'ArrowLeft') next = SUB_VIEWS[(i - 1 + SUB_VIEWS.length) % SUB_VIEWS.length];
        else if (e.key === 'Home') next = SUB_VIEWS[0];
        else if (e.key === 'End') next = SUB_VIEWS[SUB_VIEWS.length - 1];
        if (!next) return;
        e.preventDefault();
        switchView(next);
        tabRefs.current[next]?.focus();
    };

    // On a community where people are asked for, not read whole (lib/members-on-demand, the worldwide one): the 50
    // nearest the member's area and a search the node answers. Elsewhere, and while the node hasn't said, as before.
    const onDemand = useMembersOnDemand();
    const [near, setNear] = useState<MemberCard[]>([]);
    // 'none': the member has set no area; 'failed': it couldn't be read, or the nearest couldn't be.
    const [nearState, setNearState] = useState<'loading' | 'done' | 'none' | 'failed'>('loading');
    const [nearTry, setNearTry] = useState(0);
    // With 'failed': the node's words when today's "near you" reads are spent (dayBudgetWords), else null.
    const [nearRefusal, setNearRefusal] = useState<string | null>(null);

    // Where canSeeKnocks wasn't passed by the caller, derive it from the same facts (lib/node-invites.ts):
    // takesKnocks(info) && mayInviteHere(info, role), as the phone does.
    const [pageNodeInfo, setPageNodeInfo] = useState<CommunityInfo | null>(null);
    useEffect(() => {
        if (canSeeKnocks !== undefined) return;
        let alive = true;
        Promise.resolve().then(() => communityInfoOnce()).then((i) => { if (alive) setPageNodeInfo(i); }).catch(() => {});
        return () => { alive = false; };
    }, [canSeeKnocks]);

    const pageDoorAdmins = canSeeKnocks === undefined && !preview && onlyAdminsInvite(pageNodeInfo);
    const [pageRole, setPageRole] = useState<InviteRole | undefined>(undefined);
    useEffect(() => {
        if (!pageDoorAdmins) return;
        let alive = true;
        request<{ role?: unknown }>('GET', '/api/node-admin/me')
            .then((body) => { if (alive) setPageRole(readInviteRole(body?.role)); })
            .catch((e) => { if (alive && roleReadRefused(e)) setPageRole(null); });
        return () => { alive = false; };
    }, [pageDoorAdmins]);

    const canSee = canSeeKnocks !== undefined
        ? canSeeKnocks
        : (!preview && takesKnocks(pageNodeInfo) && mayInviteHere(pageNodeInfo, pageRole));

    // How many ask to join, for the Invites tab, as the phone's People reads it on open (front doors S2). Nothing where the
    // community takes no requests or this member can't answer them (getJoinRequests' 'hidden'); none in a preview.
    const [knockCount, setKnockCount] = useState(0);
    useEffect(() => {
        if (!canSee) { setKnockCount(0); return; }
        let alive = true;
        getJoinRequests().then(r => { if (alive) setKnockCount(r.ok ? r.total : 0); }, () => { if (alive) setKnockCount(0); });
        return () => { alive = false; };
    }, [canSee, identity.publicKey]);

    useEffect(() => { loadFriends(); loadAddedYou(); }, []);
    useEffect(() => { if (view === 'community' && onDemand === false) loadMembers(); }, [view, onDemand]);
    useEffect(() => { if (initialView) setView(initialView); }, [initialView, navNonce]);

    useEffect(() => {
        if (view !== 'community' || onDemand !== true) return;
        let cancelled = false;
        setNearState('loading');
        setNearRefusal(null);
        (async () => {
            const area = await readMyArea();
            if (cancelled) return;
            if (area === undefined) { setNearState('failed'); return; }
            // A key the node says isn't a member (a private preview, a closed account): its sentence, not "set your area".
            if (area && 'sentence' in area) { setNearRefusal(area.sentence); setNearState('failed'); return; }
            if (area === null) { setNear([]); setNearState('none'); return; }
            try {
                const people = await membersNear(area);
                if (!cancelled) { setNear(people); setNearState('done'); }
            } catch (e) {
                if (!cancelled) { setNearRefusal(dayBudgetWords(e)); setNearState('failed'); }
            }
        })();
        return () => { cancelled = true; };
    }, [view, onDemand, nearTry]);

    // The search goes to the node once the typing pauses, from 2 characters.
    const { found, state: searchState, refusal: searchRefusal } = useMemberSearch(searchQuery, onDemand === true);

    useEffect(() => {
        return onBlocklistUpdated(() => {
            setBlocklistVersion(v => v + 1);
        });
    }, []);

    const blockedSet = useMemo(() => new Set(getBlockedUsers()), [blocklistVersion]);

    async function loadFriends() {
        try {
            const data = await getFriends(identity.publicKey);
            setFriends(data);
        } catch { /* offline */ }
    }

    // "Added you · Add back": who added you lately and hasn't been added back. Nothing when nobody has, or the node can't say.
    const [addedYou, setAddedYou] = useState<AddedYou[]>([]);
    const [addedYouMore, setAddedYouMore] = useState(0);
    // An add the node refused (100 a day, or someone you blocked), in its words: said, never dropped.
    const [addRefusal, setAddRefusal] = useState<string | null>(null);
    // A removal that didn't go through: said, and they stay on the list.
    const [removeRefusal, setRemoveRefusal] = useState<string | null>(null);
    async function loadAddedYou() {
        try {
            const data = await getAddedYou();
            setAddedYou(Array.isArray(data?.addedYou) ? data.addedYou : []);
            setAddedYouMore(Number(data?.more) || 0);
        } catch { /* an older node, or offline: nothing to show */ }
    }

    async function loadMembers() {
        setLoading(true);
        setMembersFailed(false);
        try {
            const data = await getMembersWhole();
            setMembers(data);
        } catch (e) {
            // A 403 members_on_demand has turned the switch on: the by-area view replaces this one (review of #1999,
            // item 1). Anything else is said, with Try again.
            if (!isMembersOnDemandRefusal(e)) setMembersFailed(true);
        }
        setLoading(false);
    }

    async function handleAddFriend(pubkey: string) {
        setAddRefusal(null);
        try {
            await addFriendApi(identity.publicKey, pubkey);
            setAddedYou(a => a.filter(x => x.publicKey !== pubkey));
            await loadFriends();
        } catch (e) {
            setAddRefusal(e instanceof Error && e.message ? e.message : t('Your community did not add them.'));
        }
    }

    /**
     * Asked first, in the phone's words (components/friend-remove-ask.ts); then the community removes them and only then
     * the list. One the community had no such friend for is done too (core friendRemovalNoneThere). Anything else is said,
     * and they stay listed: the phone's sync mirrors the community's list, so a removal it never took would come back.
     */
    async function handleRemoveFriend(pubkey: string, callsign: string) {
        if (!window.confirm(t('Remove {name} from your friends?', { name: callsign }))) return;
        setRemoveRefusal(null);
        try {
            await removeFriendApi(identity.publicKey, pubkey);
        } catch (e) {
            if (!friendRemovalNoneThere(e instanceof Error ? e.message : null)) {
                setRemoveRefusal(e instanceof TypeError
                    ? t('Couldn’t reach your community, so they are still your friend. Check your connection and try again.')
                    : (e instanceof Error && e.message ? e.message : t('That did not go through, so they are still your friend. Please try again.')));
                return;
            }
        }
        setFriends(f => f.filter(fr => fr.publicKey !== pubkey));
    }

    async function handleMessage(friendPubkey: string) {
        if (onNavigate) {
            // Navigate to messages tab and open conversation with this friend
            onNavigate('messages', friendPubkey);
        }
    }

    // Filter friends who are not blocked
    const visibleFriends = useMemo(() => {
        return friends.filter(f => !blockedSet.has(f.publicKey));
    }, [friends, blockedSet]);

    // ⚡ Bolt: Memoize friendPubkeys Set to prevent rebuilding on every render cycle
    const friendPubkeys = useMemo(() => new Set(visibleFriends.map(f => f.publicKey)), [visibleFriends]);

    // Build avatar lookup from members for friends view
    const memberAvatarMap = useMemo(() => {
        const map: Record<string, string | null> = {};
        for (const m of members) {
            if (m.avatarUrl) map[m.publicKey] = m.avatarUrl;
        }
        return map;
    }, [members]);

    // The people the node gave, without this member and anyone they've blocked.
    const shown = (people: MemberCard[]) => people.filter(m => m.publicKey !== identity.publicKey && !blockedSet.has(m.publicKey));
    const visibleNear = useMemo(() => shown(near), [near, identity.publicKey, blockedSet]);
    const visibleFound = useMemo(() => (found ? shown(found) : null), [found, identity.publicKey, blockedSet]);

    /** One person on the by-area view: face and name open the profile; every control at least 44 px. */
    const personRow = (m: MemberCard, distance: boolean) => (
        <div key={m.publicKey} data-testid="people-row" className="p-2 px-3 flex items-center justify-between gap-2 min-w-0">
            <button
                type="button"
                aria-label={t("View {name}'s profile", { name: m.callsign })}
                className="flex-1 flex items-center gap-3 min-w-0 min-h-[44px] bg-transparent border-none p-0 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
                onClick={() => onOpenProfile && onOpenProfile(m.publicKey)}
            >
                <Avatar callsign={m.callsign} avatarUrl={m.avatarUrl} pubkey={m.publicKey} size={36} />
                <span className="min-w-0">
                    <span className="block font-bold text-[14px] text-nature-900 dark:text-white break-words">{m.callsign}</span>
                    <span className="block text-[11px] text-nature-500 dark:text-nature-400 font-medium mt-0.5">
                        {distance && typeof m.distanceKm === 'number'
                            ? (m.distanceKm < 1 ? t('Under 1 km away') : t('About {km} km away', { km: m.distanceKm }))
                            : t('Joined {when}', { when: relativeDate(m.joinedAt) })}
                    </span>
                </span>
            </button>
            <div className="shrink-0 flex items-center gap-2">
                {onNavigate && (
                    <button
                        type="button"
                        onClick={() => handleMessage(m.publicKey)}
                        className="bg-bp-commit-fill hover:bg-bp-commit-hover border-none text-bp-commit-on rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 min-h-[44px] min-w-[44px] flex items-center justify-center"
                        title={t('Message {name}', { name: m.callsign })}
                        aria-label={t('Message {name}', { name: m.callsign })}
                    >
                        💬
                    </button>
                )}
                {friendPubkeys.has(m.publicKey) ? (
                    <span className="shrink-0 text-xs font-bold text-bp-chip-ok-ink bg-bp-chip-ok-tint px-2.5 py-1 rounded-lg border border-transparent">
                        {t('✓ Friend')}
                    </span>
                ) : (
                    <button
                        type="button"
                        onClick={() => handleAddFriend(m.publicKey)}
                        aria-label={t('Add {name} as friend', { name: m.callsign })}
                        className="shrink-0 min-h-[44px] min-w-[44px] bg-bp-commit-fill hover:bg-bp-commit-hover border-none text-bp-commit-on rounded-lg px-3 text-xs font-bold cursor-pointer shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                        {t('+ Add')}
                    </button>
                )}
            </div>
        </div>
    );
    const listBox = 'bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 shadow-sm divide-y divide-nature-100 dark:divide-nature-800 overflow-hidden';
    const lineText = 'm-0 px-1 text-sm text-nature-600 dark:text-nature-300';
    const linkButton = 'min-h-[44px] px-2 font-bold underline text-nature-800 dark:text-nature-100 bg-transparent border-none cursor-pointer';

    // Filtered community members (excluding blocked users)
    const filteredMembers = useMemo(() => {
        const base = members.filter(m => m.publicKey !== identity.publicKey && !blockedSet.has(m.publicKey));
        if (!searchQuery.trim()) return base;
        const q = searchQuery.trim().toLowerCase();
        return base.filter(m => m.callsign.toLowerCase().includes(q));
    }, [members, searchQuery, identity.publicKey, blockedSet]);

    // The sorts this viewer is offered, and the one in force: a pick it isn't offered (Trusted, kept from an owner's visit, or
    // before the node has said who this is) is Newest, never an order by a figure this viewer may not see.
    const sorts = memberSortsFor(seesGrantedCredit);
    const sort: MemberSort = sorts.includes(sortPicked) ? sortPicked : sorts[0];
    // Search filters the whole list, then the sort applies.
    const sortedMembers = useMemo(() => orderMembers(filteredMembers, sort, friendPubkeys), [filteredMembers, sort, friendPubkeys]);

    // Drawn 50 at a time (the whole list is already here: no request), more as its end comes into view or with Show more. A new
    // sort or search starts again from the first 50.
    const drawnFor = `${sort}\u0000${searchQuery}`;
    const [drawn, setDrawn] = useState({ for: drawnFor, count: MEMBERS_DRAWN_STEP });
    const drawnCount = drawn.for === drawnFor ? drawn.count : MEMBERS_DRAWN_STEP;
    const moreToDraw = sortedMembers.length > drawnCount;
    const drawMore = () => setDrawn({ for: drawnFor, count: drawnCount + MEMBERS_DRAWN_STEP });
    const drawMoreNow = useRef(drawMore);
    drawMoreNow.current = drawMore;
    // The list's end, watched from the moment it is on the page until it leaves (a callback ref, so an end drawn again, after a
    // reload's "Loading" or Show credit, is the one watched). It is keyed by the step, so each step watches a new end: one still
    // in view after a step (a tall screen) draws the next. No observer (an older browser): Show more, always there while more
    // remain, is the way on.
    const endWatch = useRef<IntersectionObserver | null>(null);
    const watchListEnd = useCallback((end: HTMLDivElement | null) => {
        endWatch.current?.disconnect();
        endWatch.current = null;
        if (!end || typeof IntersectionObserver === 'undefined') return;
        const seen = new IntersectionObserver((entries) => { if (entries.some(e => e.isIntersecting)) drawMoreNow.current(); }, { rootMargin: '0px 0px 400px 0px' });
        seen.observe(end);
        endWatch.current = seen;
    }, []);

    return (
        <div className="p-4 md:p-6 max-w-4xl lg:max-w-6xl xl:max-w-7xl mx-auto w-full">
            {/* Sub-nav pills */}
            <div className="flex flex-wrap gap-1 mb-5 bg-oat-100 dark:bg-nature-900 rounded-xl p-1 shadow-inner border border-nature-200 dark:border-nature-800" role="tablist" aria-label={t('People navigation')}>
                {SUB_VIEWS.map(v => (
                    <button
                        key={v}
                        ref={el => { tabRefs.current[v] = el; }}
                        type="button"
                        role="tab"
                        id={tabId(v)}
                        aria-selected={view === v}
                        aria-controls={panelId(v)}
                        tabIndex={view === v ? 0 : -1}
                        onClick={() => switchView(v)}
                        onKeyDown={onTabKeyDown}
                        // A tab never goes narrower than its longest word (no min-w-0; break-keep keeps a Chinese, Japanese or Korean
                        // name whole too), so a word is never split. Each tab starts from that width and shares what is left; where
                        // the three cannot sit side by side (130 % text, a longer language) the row wraps, so all three stay in view.
                        // break-words is only the backstop for one word wider than the whole row, and max-w-full is what lets it be one:
                        // a flex item's automatic minimum is its min-content width, which break-words does not lower, so without the
                        // clamp that word would push the tab (and the page) past the screen instead of breaking. The phone's rule
                        // (people.tsx): a name is never broken mid-word.
                        className={`grow basis-[min-content] max-w-full break-words break-keep leading-tight min-h-[48px] py-2 px-1 border-none rounded-lg text-xs font-bold cursor-pointer transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                            view === v 
                                ? 'bg-white dark:bg-nature-800 text-rainbow shadow-sm border border-nature-200/50 dark:border-nature-700/50 scale-95 drop-shadow-sm' 
                                : 'bg-transparent text-nature-500 dark:text-nature-400 hover:text-nature-700 dark:hover:text-oat-50 hover:bg-oat-200 dark:hover:bg-nature-800'
                        }`}
                    >
                        {v === 'invites' && knockCount > 0 ? tn(knockCount, '🎟️ Invites ({n})', '🎟️ Invites ({n})') : t(PANE_WORDS[v])}
                    </button>
                ))}
            </div>

            {addRefusal && (
                <p role="alert" data-testid="add-refusal" className="mb-3 p-3 rounded-xl border border-border-primary bg-bg-card text-text-primary text-[13px] font-medium">
                    {addRefusal}
                </p>
            )}
            {removeRefusal && (
                <p role="alert" data-testid="remove-refusal" className="mb-3 p-3 rounded-xl border border-border-primary bg-bg-card text-text-primary text-[13px] font-medium">
                    {removeRefusal}
                </p>
            )}
            {/* Each tab's panel always exists so aria-controls points at something; only the selected one is shown
                and has content, so Community and Invites still load only when opened. */}
            {/* ===== FRIENDS ===== */}
            <div role="tabpanel" id={panelId('friends')} aria-labelledby={tabId('friends')} hidden={view !== 'friends'} tabIndex={0} className="focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl">
            {view === 'friends' && (
                <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                    {addedYou.filter(a => !blockedSet.has(a.publicKey)).length > 0 && (
                        <ul data-testid="added-you" aria-label={t('People who added you')} className="mb-4 list-none p-0 m-0 bg-bg-card rounded-2xl border border-border-primary shadow-sm divide-y divide-border-primary overflow-hidden">
                            {addedYou.filter(a => !blockedSet.has(a.publicKey)).map(a => (
                                <li key={a.publicKey} className="p-2 px-3 flex items-center justify-between gap-2 min-w-0">
                                    <button
                                        type="button"
                                        onClick={() => onOpenProfile?.(a.publicKey)}
                                        aria-label={t('{name} added you. Open their profile', { name: a.callsign })}
                                        className="flex items-center gap-3 min-w-0 min-h-[44px] bg-transparent border-none p-0 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill rounded-lg"
                                    >
                                        <Avatar callsign={a.callsign} avatarUrl={a.avatarUrl} pubkey={a.publicKey} size={32} />
                                        <span className="min-w-0 text-[14px] text-text-primary break-words">
                                            <Sentence text={t('{name} added you')} parts={{ name: <strong className="font-bold">{a.callsign}</strong> }} />
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleAddFriend(a.publicKey)}
                                        aria-label={t('Add {name} back', { name: a.callsign })}
                                        className="shrink-0 min-h-[44px] min-w-[44px] px-3 rounded-lg border border-bp-accent-fill bg-transparent text-text-primary text-xs font-bold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-bp-accent-fill"
                                    >
                                        {t('Add back')}
                                    </button>
                                </li>
                            ))}
                            {addedYouMore > 0 && (
                                <li className="p-2 px-3 text-[12px] text-text-muted">{tn(addedYouMore, 'and {n} more', 'and {n} more')}</li>
                            )}
                        </ul>
                    )}
                    {visibleFriends.length === 0 ? (
                        <div className="text-center p-10 text-nature-500 dark:text-nature-400 bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 shadow-sm mt-4">
                            <p className="text-4xl mb-3">👫</p>
                            <p className="text-[15px] font-semibold text-nature-800 dark:text-white">{t('No friends yet')}</p>
                            <p className="text-xs mt-2 text-nature-500 dark:text-nature-400 leading-relaxed">
                                <Sentence text={t('Go to {community} to browse members and add friends.')} parts={{ community: (
                                    <button
                                        type="button"
                                        onClick={() => switchView('community')}
                                        className="inline-flex items-center min-h-[44px] px-1 font-bold underline text-nature-700 dark:text-oat-50 bg-transparent border-none cursor-pointer rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                    >
                                        {t('Community')}
                                    </button>
                                ) }} />
                            </p>
                        </div>
                    ) : (
                        <div className="bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 shadow-sm divide-y divide-nature-100 dark:divide-nature-800 overflow-hidden">
                            {visibleFriends.map(f => (
                                <div key={f.publicKey} data-testid="friend-row" className="p-3 px-4 flex flex-wrap items-center justify-between gap-2 transition-colors hover:bg-oat-50/50 dark:hover:bg-nature-800/30">
                                    {/* The whole row but its buttons opens the person, as on the phone. Laid out as the Community row: the
                                        name keeps its width and 💬 and Remove wrap under it when they leave it no room (320 px at 130%
                                        text), never "Tes / s" (owed web walk, 25 Dec 2026). */}
                                    <button
                                        type="button"
                                        aria-label={t("View {name}'s profile", { name: f.callsign })}
                                        className="group grow flex items-center gap-3 min-w-0 min-h-[44px] bg-transparent border-none p-0 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
                                        onClick={() => onOpenProfile && onOpenProfile(f.publicKey)}
                                    >
                                        <Avatar
                                            callsign={f.callsign}
                                            avatarUrl={f.avatarUrl || memberAvatarMap[f.publicKey]}
                                            pubkey={f.publicKey}
                                            size={36}
                                        />
                                        <span className="min-w-0">
                                            <span className="block font-bold text-[14px] text-nature-900 dark:text-white break-words group-hover:underline">{f.callsign}</span>
                                            <span className="block text-[11px] text-nature-400 dark:text-nature-300 font-medium mt-0.5">
                                                {t('Added {when}', { when: relativeDate(f.addedAt) })}
                                            </span>
                                        </span>
                                    </button>
                                    <div className="shrink-0 ml-auto flex items-center gap-2">
                                        {onNavigate && (
                                            <button
                                                type="button"
                                                onClick={() => handleMessage(f.publicKey)}
                                                className="bg-bp-commit-fill hover:bg-bp-commit-hover border-none text-bp-commit-on rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                                title={t('Message {name}', { name: f.callsign })}
                                                aria-label={t('Message {name}', { name: f.callsign })}
                                            >
                                                💬
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => handleRemoveFriend(f.publicKey, f.callsign)}
                                            aria-label={t('Remove {name} from friends', { name: f.callsign })}
                                            className="bg-transparent border-none text-red-500 dark:text-red-300 text-xs font-semibold cursor-pointer px-2.5 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                        >
                                            {t('Remove')}
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            </div>

            {/* ===== COMMUNITY ===== */}
            <div role="tabpanel" id={panelId('community')} aria-labelledby={tabId('community')} hidden={view !== 'community'} tabIndex={0} className="focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl">
            {view === 'community' && onDemand === true && (
                <div className="animate-in fade-in slide-in-from-bottom-2 duration-300" data-testid="people-on-demand">
                    <p className="text-[13px] font-medium text-nature-600 dark:text-nature-300 mb-4 bg-oat-50 dark:bg-nature-900 p-3 rounded-xl border border-nature-200 dark:border-nature-800 shadow-sm">
                        <Sentence text={t("Find someone by name, or see who's near you. Tap {add} to add someone as a friend.")} parts={{ add: <strong className="text-emerald-700 dark:text-emerald-300 font-bold">{t('+ Add')}</strong> }} />
                    </p>

                    {/* Search: the node answers, from 2 characters */}
                    <div className="mb-4">
                        <label htmlFor="people-search" className="sr-only">{t('Search members by name')}</label>
                        <input
                            id="people-search"
                            type="search"
                            placeholder={t('🔍 Search by name...')}
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="w-full min-h-[44px] p-3 rounded-xl border border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-900 text-nature-900 dark:text-white text-[14px] font-medium focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none shadow-sm placeholder:text-nature-500 dark:placeholder:text-nature-400"
                        />
                        <div className="text-xs text-nature-600 dark:text-nature-300 mt-1.5 font-medium" aria-live="polite" data-testid="people-search-status">
                            {searchQuery.trim() && searchQuery.trim().length < MEMBERS_SEARCH_MIN_CHARS
                                ? tn(MEMBERS_SEARCH_MIN_CHARS, 'Type at least {n} letter of a name.', 'Type at least {n} letters of a name.')
                                : searchState === 'searching' ? t('Searching…')
                                : searchState === 'failed' ? (searchRefusal ?? t("Couldn't search just now. Check your connection and try again."))
                                : visibleFound ? (visibleFound.length === 0
                                    ? t('Nobody here has a name starting with that.')
                                    : (found?.length ?? 0) >= MEMBERS_SEARCH_LIMIT
                                        ? tn(visibleFound.length, '{n} member found (the first {limit}: type more of the name to narrow it)', '{n} members found (the first {limit}: type more of the name to narrow it)', { limit: MEMBERS_SEARCH_LIMIT })
                                        : tn(visibleFound.length, '{n} member found', '{n} members found'))
                                : null}
                        </div>
                    </div>
                    {visibleFound && visibleFound.length > 0 && (
                        <div className={`${listBox} mb-5`} data-testid="people-found">
                            {visibleFound.map(m => personRow(m, false))}
                        </div>
                    )}

                    {/* Near you: the 50 nearest the member's area, never everyone */}
                    <h3 className="text-[13px] font-bold text-nature-800 dark:text-oat-50 mb-2 px-1">{t('Near you')}</h3>
                    {nearState === 'loading' ? (
                        <p className={`${lineText} p-4 text-center animate-pulse`}>{t("Finding who's near you…")}</p>
                    ) : nearState === 'none' ? (
                        <div className="space-y-3" data-testid="people-no-area">
                            <p className={lineText}>{t("Set your area to see who's near you (Settings → Your area). Search works without it.")}</p>
                            {onNavigate && (
                                <button
                                    type="button"
                                    onClick={() => onNavigate('settings-area')}
                                    className="px-4 py-2 bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on rounded-xl text-sm font-semibold shadow-sm transition-colors min-h-[44px]"
                                    data-testid="people-set-area-btn"
                                >
                                    {t('Set your area')}
                                </button>
                            )}
                        </div>
                    ) : nearState === 'failed' ? (
                        <p className={`${lineText} flex flex-wrap items-center gap-x-2`} data-testid="people-near-failed">
                            {/* A spent day says so in the node's words, which say when it lets up: no Try again for it. */}
                            {nearRefusal ? <span>{nearRefusal}</span> : <>
                                <span>{t("Couldn't check who's near you just now.")}</span>
                                <button type="button" onClick={() => setNearTry(n => n + 1)} className={linkButton}>{t('Try again')}</button>
                            </>}
                        </p>
                    ) : visibleNear.length === 0 ? (
                        <p className={lineText}>{t('Nobody else is here yet. Search by name, or invite someone.')}</p>
                    ) : (
                        <>
                            <p className={`${lineText} mb-2`}>{tn(visibleNear.length, 'The {n} closest member to your area.', 'The {n} closest members to your area.')}</p>
                            <div className={listBox} data-testid="people-near">
                                {visibleNear.map(m => personRow(m, true))}
                            </div>
                        </>
                    )}
                </div>
            )}
            {view === 'community' && onDemand !== true && (
                <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                    <p className="text-[13px] font-medium text-nature-500 dark:text-nature-400 mb-4 bg-oat-50 dark:bg-nature-900 p-3 rounded-xl border border-nature-200 dark:border-nature-800 shadow-sm">
                        <Sentence text={t('All members on this node. Tap {add} to add someone as a friend.')} parts={{ add: <strong className="text-emerald-600 dark:text-emerald-400 font-bold bg-emerald-50 dark:bg-emerald-900/40 px-1.5 py-0.5 rounded shadow-sm border border-emerald-100 dark:border-emerald-800">{t('+ Add')}</strong> }} />
                    </p>

                    {/* Show credit: only for someone who can give credit, the node's word; off at every visit (components/CreditPeoplePanel). */}
                    {!preview && <CreditPeoplePanel query={searchQuery} blocked={blockedSet} onOpenProfile={onOpenProfile} start={creditStart && creditStart.nonce !== creditUsed ? creditStart : null} onShowing={setCreditShowing} onStartUsed={setCreditUsed} onFullSight={setSeesGrantedCredit} />}

                    {/* Search */}
                    <div className="mb-4">
                        <input
                            type="text"
                            placeholder={t('🔍 Search members...')}
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="w-full p-3 rounded-xl border border-nature-200 dark:border-nature-500 bg-white dark:bg-nature-900 text-nature-900 dark:text-white text-[14px] font-medium focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 outline-none shadow-sm transition-all placeholder:text-nature-400"
                        />
                        {searchQuery && !creditShowing && (
                            <div className="text-xs text-nature-400 mt-1.5 font-medium">
                                {tn(filteredMembers.length, '{n} member found', '{n} members found')}
                            </div>
                        )}
                    </div>

                    {/* The phone's sort row (people.tsx), gone while the credit list replaces this one. It wraps: five sorts in a
                        longer language need more than 320 px at 130 % text. */}
                    {!creditShowing && (
                        <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label={t('Sort by')} data-testid="member-sort">
                            {sorts.map(s => (
                                <button
                                    key={s}
                                    type="button"
                                    aria-pressed={sort === s}
                                    onClick={() => pickSort(s)}
                                    // A rem size (13 px at the browser's default), so a larger text setting grows the words too.
                                    className={`min-h-[44px] px-3 rounded-xl border text-[0.8125rem] font-bold cursor-pointer break-words focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${sort === s
                                        ? 'border-transparent bg-bp-commit-fill text-bp-commit-on'
                                        : 'border-nature-200 dark:border-nature-700 bg-white dark:bg-nature-900 text-nature-900 dark:text-white'}`}
                                >
                                    {t(MEMBER_SORT_WORDS[s])}
                                </button>
                            ))}
                        </div>
                    )}

                    {creditShowing ? null : loading || onDemand === null ? (
                        <p className="text-center text-nature-500 p-8 font-medium animate-pulse">{t('Loading community...')}</p>
                    ) : membersFailed && members.length === 0 ? (
                        <p className={`${lineText} flex flex-wrap items-center gap-x-2`} data-testid="people-members-failed">
                            <span>{t("Couldn't load this community's members just now.")}</span>
                            <button type="button" onClick={() => loadMembers()} className={linkButton}>{t('Try again')}</button>
                        </p>
                    ) : (
                        <>
                        <div className="bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 shadow-sm divide-y divide-nature-100 dark:divide-nature-800 overflow-hidden">
                            {sortedMembers.slice(0, drawnCount).map(m => (
                                    <div key={m.publicKey} data-testid="community-row" className="p-3 px-4 flex flex-wrap items-center justify-between gap-2 transition-colors hover:bg-oat-50/50 dark:hover:bg-nature-800/30">
                                        {/* The whole row but its buttons opens the person, as on the phone; it still lets them wrap under it. */}
                                        <button
                                            type="button"
                                            aria-label={t("View {name}'s profile", { name: m.callsign })}
                                            className="group grow flex items-center gap-3 min-w-0 min-h-[44px] bg-transparent border-none p-0 cursor-pointer text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-lg"
                                            onClick={() => onOpenProfile && onOpenProfile(m.publicKey)}
                                        >
                                            <Avatar callsign={m.callsign} avatarUrl={m.avatarUrl} pubkey={m.publicKey} size={36} />
                                            <span className="min-w-0">
                                                <span className="block font-bold text-[14px] text-nature-900 dark:text-white break-words group-hover:underline">{m.callsign}</span>
                                                <span className="block text-[11px] text-nature-400 dark:text-nature-300 font-medium mt-0.5">
                                                    {t('Joined {when}', { when: relativeDate(m.joinedAt) })}
                                                </span>
                                            </span>
                                        </button>
                                        {/* Wraps under the name when 💬 and + Add leave it no room (320 px at 130% text). */}
                                        <div className="shrink-0 ml-auto flex items-center gap-2">
                                            {onNavigate && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleMessage(m.publicKey)}
                                                    className="bg-bp-commit-fill hover:bg-bp-commit-hover border-none text-bp-commit-on rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 min-h-[44px] min-w-[44px] flex items-center justify-center"
                                                    title={t('Message {name}', { name: m.callsign })}
                                                    aria-label={t('Message {name}', { name: m.callsign })}
                                                >
                                                    💬
                                                </button>
                                            )}
                                            {friendPubkeys.has(m.publicKey) ? (
                                                <span className="text-xs font-bold text-bp-chip-ok-ink bg-bp-chip-ok-tint px-2.5 py-1 rounded-lg border border-transparent shadow-sm">
                                                    {t('✓ Friend')}
                                                </span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => handleAddFriend(m.publicKey)}
                                                    aria-label={t('Add {name} as friend', { name: m.callsign })}
                                                    className="min-h-[44px] whitespace-nowrap bg-bp-commit-fill hover:bg-bp-commit-hover border-none text-bp-commit-on rounded-lg px-3.5 py-1.5 text-xs font-bold cursor-pointer shadow-sm transition-all hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                                                >
                                                    {t('+ Add')}
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                ))}
                        </div>
                        {moreToDraw && (
                            <>
                                {/* The list's end: coming into view draws the next 50 (watchListEnd above). */}
                                <div key={`${drawnFor}\u0000${drawnCount}`} ref={watchListEnd} aria-hidden="true" className="h-px" />
                                <button type="button" onClick={drawMore} className="mt-3 w-full min-h-[48px] rounded-xl border border-bp-accent-fill bg-transparent text-text-primary text-sm font-bold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                                    {t('Show more people')}
                                </button>
                            </>
                        )}
                        </>
                    )}
                </div>
            )}

            </div>

            {/* ===== INVITES ===== */}
            <div role="tabpanel" id={panelId('invites')} aria-labelledby={tabId('invites')} hidden={view !== 'invites'} tabIndex={0} className="focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-2xl">
            {view === 'invites' && (
                <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 bg-white dark:bg-nature-900 rounded-2xl shadow-soft border border-nature-200 dark:border-nature-800 overflow-hidden">
                    {/* Each visit the line begins is a new Wants to join: People stays mounted while the owner sits on Invites, so the
                        list read when Invites opened may be old, and "nobody is waiting" is said only from a read this visit made
                        (and an answer given in an earlier visit no longer counts). The nav nonce changes with every tap of the line. */}
                    {!preview && <WantsToJoin key={askedNotice ? `asked-${navNonce ?? 0}` : 'ordinary'} onCount={setKnockCount} canSee={canSee} fromNotice={askedNotice} />}
                    <InvitePage identity={identity} onNavigate={onNavigate} preview={preview} {...ways} />
                </div>
            )}
            </div>


        </div>
    );
}
