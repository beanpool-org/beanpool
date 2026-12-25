import { useState, useEffect, useRef, useMemo } from 'react';
import {
    getMemberProfile, getMemberRatings, getMarketplacePosts, getBalance, getRatingsGiven, getFriends,
    addFriendApi, submitRating, getPublicChannels, getMyVouching, getTrustProfile,
    type MemberProfile, type Rating, type MarketplacePost, type BalanceInfo, type PublicCreatorChannel, type MyVouching
} from '../lib/api';
import * as api from '../lib/api';
import { type BeanPoolIdentity } from '../lib/identity';
import { resolveAvatarUrl } from '../lib/avatar';
import { MemberAvatar } from '../components/MemberAvatar';
import { ChannelChips } from '../components/ChannelChips';
import { ArchetypeQuizModal } from '../components/ArchetypeQuizModal';
import { parseArchetype, calculateSynergy, ARCHETYPES, formatDate, formatNumber, t, tn, vouchFor, raiseVouchFor, vouchMaxFor, type QuizResult, formatHundredths } from '@beanpool/core';
import { VouchPresetChoice } from '../components/VouchPresetChoice';
import { ListPhoto } from '../components/ListPhoto';
import { buildSynergyCollabMessage, buildSynergyNudgeMessage, setChatPrefill } from '../lib/archetypes';
import { keepQuizResult, publishQuizResult, shownWorkingStyle } from '../lib/working-style';
import { RemoveWorkingStyleButton } from '../components/RemoveWorkingStyleButton';
import { isUserBlocked, blockUser, unblockUser, onBlocklistUpdated } from '../lib/blocklist';
import { afterBlockWords } from '../lib/blocked-here';
import { ReportModal } from '../components/ReportModal';
import { ImageLightbox } from '../components/ImageLightbox';
import { marked, readsOwn, useFeatureMode } from '../lib/features';
import { LocalCommunityLine } from '../components/LocalCommunityMark';
import { LOCAL_COMMUNITY_LINES, LOCAL_GUIDE_WORDS, freePriceWords, isLocalGuide } from '@beanpool/core';
import { tierWords } from '../lib/trust-tier';
import { Sentence } from '../components/Sentence';
import { InvitedByCard } from '../components/InvitedByCard';
import { ProfileVoucherButton } from '../components/ProfileVoucherButton';
import { CreditCard } from '../components/CreditCard';
import { AddToContacts } from '../components/AddToContacts';
import { ReadFailed } from '../components/ReadFailed';

/**
 * The node's own answer that it holds nothing here for this reader: a 404 ("Member not found") or a refusal, in its own
 * JSON (a proxy's page without it is not the node's answer). That read did answer, so it is never a failed one (#3452 review).
 */
function nodeAnswered(e: unknown): boolean {
    const err = e as { status?: number; unsaid?: boolean } | null;
    return !err?.unsaid && (err?.status === 404 || err?.status === 403);
}

interface Props {
    identity: BeanPoolIdentity;
    pubkey: string;
    onBack: () => void;
    onMessage: (pubkey: string) => void;
    onNavigatePost: (postId: string) => void;
    onEditProfile?: () => void;
    onNavigateTab?: (tab: string, subView?: string) => void;
    /**
     * Opens the enterprise page instead, for a key that is an enterprise's or a project's: the profile says `isTreasury`
     * (DESIGN-shops-round3-enterprise-shopfront §1.1, slice E1). Every door that opens someone by key lands on this page
     * (App.tsx's one profile overlay), so this is where an enterprise is told apart, and no Trust Profile is drawn for it.
     */
    onOpenTreasury?: (pubkey: string) => void;
    /** Opens another member's profile in this overlay: a profile's inviter, or someone in its Brought in list (I3). */
    onOpenProfile?: (pubkey: string) => void;
}

export function PublicProfilePage({ identity, pubkey, onBack, onMessage, onNavigatePost, onEditProfile, onNavigateTab, onOpenTreasury, onOpenProfile }: Props) {
    // Beans live in a local community here (preview or read-only): the trust card's slot carries the line (§1 row 9).
    const beansMode = useFeatureMode('beans');
    const beansMarked = marked(beansMode);
    // Who invited them, and whom they brought in (I3), from the trust profile the server tailors to this reader. Beans-gated as
    // the phone's trust panel is (its inviter line sits there): where Beans are off, neither app draws it.
    const [invite, setInvite] = useState<{ vouchedInBy: any; broughtIn?: number; voucherButton?: unknown; badges?: unknown; for: string } | null>(null);
    const [profile, setProfile] = useState<MemberProfile | null>(null);
    const [viewerProfile, setViewerProfile] = useState<MemberProfile | null>(null);
    const [showQuizModal, setShowQuizModal] = useState(false);
    const [quizInitialMode, setQuizInitialMode] = useState<'quick' | 'deep'>('quick');
    const [lightboxState, setLightboxState] = useState<{
        isOpen: boolean;
        photos: string[];
        initialIndex: number;
        title?: string;
        subtitle?: string;
        triggerElement?: HTMLElement | null;
    } | null>(null);
    const [ratings, setRatings] = useState<Rating[]>([]);
    const [stats, setStats] = useState<any>(null);
    const [activePosts, setActivePosts] = useState<MarketplacePost[]>([]);
    const [loading, setLoading] = useState(true);
    // The reads that failed this time (B4 of the 23 Dec sweep): one ReadFailed under the name says so with Try again
    // (`tries` reads them all again), and no "No active listings" or "Loading..." stands in for an answer that never came.
    // Only a read that did not answer counts (nodeAnswered): the node's own 404 or refusal is an answer.
    const [failed, setFailed] = useState<{ profile?: boolean; posts?: boolean; ratings?: boolean; given?: boolean; friends?: boolean; balance?: boolean }>({});
    // The node's own words when it holds no member for this key (a guest's own key, a key from another community, an old
    // link): said under the name, with no Try again, since asking again changes nothing.
    const [notHere, setNotHere] = useState<string | null>(null);
    // The node's own 404 for this key: it holds nobody for it (a refusal, its 403, is someone it won't show this reader).
    const [nobodyHere, setNobodyHere] = useState(false);
    const [tries, setTries] = useState(0);
    const anyFailed = !loading && Object.values(failed).some(Boolean);
    // Someone is known to be behind this key: yourself, or the node's answer for it. Until then nothing person-shaped is
    // offered, no tick, no Message, "+ Add friend", Report or Block (the phone's twin, walk of 26 Dec "Also seen" 3: a
    // random key read offline offered Message and "+ Add friend" under "Couldn't reach your community").
    const keyKnown = isSelf || !!profile;

    const [balanceInfo, setBalanceInfo] = useState<BalanceInfo | null>(null);
    const [given, setGiven] = useState<Rating[]>([]);
    const [friendsCount, setFriendsCount] = useState(0);
    const [isFriend, setIsFriend] = useState(false);
    const [addingFriend, setAddingFriend] = useState(false);
    const [activeTab, setActiveTab] = useState<'listings' | 'reviews' | 'given'>('listings');
    const [editingReview, setEditingReview] = useState<Rating | null>(null);
    const [reviewStars, setReviewStars] = useState(5);
    const [reviewComment, setReviewComment] = useState('');
    const [submittingReview, setSubmittingReview] = useState(false);
    const [channels, setChannels] = useState<PublicCreatorChannel[]>([]);
    const [myVouching, setMyVouching] = useState<MyVouching | null>(null);
    const [profileVouchPreset, setProfileVouchPreset] = useState<number | null>(null);
    const [vouchBusy, setVouchBusy] = useState(false);
    const [vouchRefusal, setVouchRefusal] = useState<string | null>(null);
    const [vouchSuccess, setVouchSuccess] = useState<string | null>(null);

    const isSelf = pubkey === identity.publicKey;
    // The key whose profile has answered and is no enterprise's (or couldn't be read): until then nothing of a member's
    // profile is drawn, since the key may be an enterprise's (onOpenTreasury). The member's own is never one.
    const [kindFor, setKindFor] = useState<string | null>(null);
    const openTreasury = useRef(onOpenTreasury);
    openTreasury.current = onOpenTreasury;
    const [isBlocked, setIsBlocked] = useState(() => isUserBlocked(pubkey));
    const [isBlocking, setIsBlocking] = useState(false);
    const [showReportModal, setShowReportModal] = useState(false);

    // Keyboard accessibility: Escape closes profile sheet (defers to lightbox/modals if open)
    useEffect(() => {
        const handleKeyDown = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (lightboxState?.isOpen || showQuizModal || showReportModal) return;
                e.preventDefault();
                e.stopPropagation();
                onBack();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [lightboxState?.isOpen, showQuizModal, showReportModal, onBack]);

    useEffect(() => {
        setIsBlocked(isUserBlocked(pubkey));
        const unsub = onBlocklistUpdated(() => {
            setIsBlocked(isUserBlocked(pubkey));
        });
        return unsub;
    }, [pubkey]);

    const handleBlock = async () => {
        if (isBlocking) return;
        const targetName = profile?.callsign || t('this user');
        const confirmed = window.confirm(
            t('Block {name}?\n\nThis will instantly hide all posts, offers, and messages from {name}, and notify moderation.', { name: targetName })
        );
        if (!confirmed) return;

        try {
            setIsBlocking(true);
            await blockUser(pubkey, identity.publicKey, 'Abusive user reported via Trust Profile');
            setIsBlocked(true);
            // Where this block holds, and how to hold it everywhere (slice S7b, lib/blocked-here.ts).
            alert(await afterBlockWords(t('{name} has been blocked and removed from your feed.', { name: targetName })));
        } catch (e: any) {
            alert(e?.message || t('Failed to block user. Please try again.'));
        } finally {
            setIsBlocking(false);
        }
    };

    const handleUnblock = async () => {
        if (isBlocking) return;
        const targetName = profile?.callsign || t('this user');
        if (!window.confirm(t('Unblock {name}?', { name: targetName }))) return;
        try {
            setIsBlocking(true);
            await unblockUser(pubkey);
            setIsBlocked(false);
            alert(t('{name} has been unblocked.', { name: targetName }));
        } catch (e: any) {
            alert(e?.message || t('Failed to unblock. Please try again.'));
        } finally {
            setIsBlocking(false);
        }
    };

    const handleQuizComplete = async (quizResult: QuizResult) => {
        keepQuizResult(identity.publicKey, quizResult);
        const jsonStr = JSON.stringify(quizResult);
        setViewerProfile((prev: any) => ({ ...(prev || {}), archetype: jsonStr }));
        if (isSelf) {
            setProfile((prev: any) => ({ ...(prev || {}), archetype: jsonStr }));
        }
        try {
            await publishQuizResult(identity.publicKey, quizResult);
        } catch (e) {
            console.warn('[Archetype] Save failed:', e);
            throw e;
        }
    };

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        // Another member's key (or a retry): nothing of the last one's stays on screen while this one is read (U1).
        setFailed({});
        setNotHere(null);
        setNobodyHere(false);
        setProfile(null);
        setStats(null);
        setRatings([]);
        setActivePosts([]);
        setIsFriend(false);
        // Fetch syndicated creator channels (The Pulse, Phase 1). Clear first, so a slow
        // reply never leaves the previous member's chips under this member's name, and
        // drop a reply that lands after we have navigated on.
        setChannels([]);
        getPublicChannels(pubkey)
            .then(res => { if (!cancelled) setChannels(res.channels || []); })
            .catch(() => { if (!cancelled) setChannels([]); });

        // The reader's own balance (their trust card, on their own profile) is Beans: where they are in preview (the global
        // node) it is never asked (lib/features readsOwn), and the line takes the card's slot. Someone else's profile asks none.
        // Each read's failure is noted only when it did not answer; one the node answered with its own 404 or refusal is
        // nothing to show, as it always was (a guest's own balance: no member here).
        const unread: { profile?: boolean; posts?: boolean; ratings?: boolean; given?: boolean; friends?: boolean; balance?: boolean } = {};
        const read = <T,>(key: keyof typeof unread, p: Promise<T>): Promise<T | null> =>
            p.catch((e) => { if (!nodeAnswered(e)) unread[key] = true; return null; });
        const ownBalance = (key: string) => readsOwn('beans').then((reads) => (reads ? read('balance', getBalance(key)) : null)).catch(() => null);
        // The profile first, on its own: an enterprise's key goes to its page as soon as the node has said what it is.
        let missing: string | null = null;
        let nobody = false;
        const profileRead = getMemberProfile(pubkey, identity.publicKey).catch((e) => {
            if (nodeAnswered(e)) { missing = (e as Error).message; nobody = (e as { status?: number }).status === 404; }
            else unread.profile = true;
            return null;
        });
        void profileRead.then((prof) => {
            if (cancelled) return;
            if (prof?.isTreasury && openTreasury.current) {
                openTreasury.current(pubkey);
                return;
            }
            setKindFor(pubkey);
        });
        Promise.all([
            profileRead,
            read('ratings', getMemberRatings(pubkey)),
            read('posts', getMarketplacePosts({ author: pubkey })),
            isSelf ? ownBalance(pubkey) : Promise.resolve(null),
            isSelf ? read('given', getRatingsGiven(pubkey)) : Promise.resolve({ ratings: [] }),
            read('friends', getFriends(isSelf ? pubkey : identity.publicKey)),
            // Viewer's own profile (when viewing someone else) — drives Collaboration Chemistry synergy card.
            isSelf ? Promise.resolve(null) : getMemberProfile(identity.publicKey, identity.publicKey).catch(() => null),
            isSelf ? Promise.resolve(null) : getMyVouching().catch(() => null),
        ]).then(([prof, rat, posts, bal, givenRatings, friends, viewerProf, vouchingData]) => {
            if (cancelled) return;
            setFailed({ ...unread });
            setNotHere(missing);
            setNobodyHere(nobody);
            if (prof) setProfile(prof);
            if (isSelf) {
                setViewerProfile(prof);
            } else if (viewerProf) {
                setViewerProfile(viewerProf);
            }
            if (vouchingData) setMyVouching(vouchingData);
            if (rat) {
                setStats({ average: rat.average, count: rat.count, asProvider: rat.asProvider, asReceiver: rat.asReceiver });
                setRatings(rat.ratings || []);
            }
            if (posts) {
                setActivePosts(posts.filter(p => p.status === 'active'));
            }
            if (bal) setBalanceInfo(bal);
            if (givenRatings) setGiven(givenRatings.ratings || []);
            if (Array.isArray(friends)) {
                if (isSelf) {
                    setFriendsCount(friends.length);
                } else {
                    setIsFriend(friends.some(f => f.publicKey === pubkey));
                }
            }
            setLoading(false);
        });

        return () => { cancelled = true; };
    }, [pubkey, identity.publicKey, isSelf, tries]);

    useEffect(() => {
        let cancelled = false;
        setInvite(null);
        if (beansMode !== 'live') return;
        getTrustProfile(pubkey)
            .then((tp: any) => { if (!cancelled && tp) setInvite({ vouchedInBy: tp.vouchedInBy ?? null, broughtIn: tp.broughtIn, voucherButton: tp.voucherButton, badges: tp.badges, for: pubkey }); })
            .catch(() => null);
        return () => { cancelled = true; };
    }, [pubkey, beansMode]);

    const [nodePriorVouch, setNodePriorVouch] = useState<number | null>(null);

    const myPriorVouch = useMemo(() => {
        if (!myVouching?.history) return 0;
        let sum = 0;
        for (const h of myVouching.history) {
            if (h.person?.memberPubkey === pubkey && (h.for === 'profile' || h.outcome === 'vouched')) {
                sum += Math.abs(h.amount_c);
            }
        }
        return sum;
    }, [myVouching, pubkey]);
    const effectivePriorVouch = nodePriorVouch ?? myPriorVouch;
    const isRaise = effectivePriorVouch > 0;
    // One voucher's vouches for one person: 100, or 500 for an owner (core vouchMaxFor; the node's noLimit, Marty 9 Nov).
    const pairMax = vouchMaxFor(myVouching?.noLimit === true);
    const atMax = effectivePriorVouch >= pairMax;

    const renderStars = (avg: number) => {
        const rounded = Math.round(avg || 0);
        return '★'.repeat(rounded) + '☆'.repeat(5 - rounded);
    };

    const handleAddFriend = async () => {
        if (addingFriend) return;
        setAddingFriend(true);
        try {
            await addFriendApi(identity.publicKey, pubkey);
            setIsFriend(true);
        } catch (e) {
            alert(e instanceof Error ? e.message : t('Your community did not add them.'));
        } finally {
            setAddingFriend(false);
        }
    };

    const avatarResolved = resolveAvatarUrl(profile?.avatar);

    if (!isSelf && kindFor !== pubkey) {
        // Not known yet whether the key is a member's or an enterprise's: Back, and the page's own ground, nothing more.
        return (
            <div className="page-overlay z-[110] overflow-y-auto" data-testid="page-overlay">
                <div className="sticky top-0 bg-nature-100/90 dark:bg-black/90 backdrop-blur-md border-b border-nature-200 dark:border-nature-800 px-4 py-2 sm:p-4 flex items-center gap-2 z-10">
                    <button onClick={onBack} className="shrink-0 min-h-[48px] text-nature-500 dark:text-nature-400 font-bold hover:text-nature-900 dark:hover:text-white transition-colors bg-transparent border-none cursor-pointer flex items-center gap-1">
                        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                        </svg>
                        {t('Back')}
                    </button>
                </div>
                <div className="py-20 text-center text-nature-500 dark:text-nature-400 font-medium" role="status">{t('Loading…')}</div>
            </div>
        );
    }

    return (
        <div className="page-overlay z-[110] overflow-y-auto animate-in slide-in-from-bottom-4 duration-300" data-testid="page-overlay">
            {/* z-[110]: above the mobile app header (App.tsx, zIndex 100). This page carries its own Back bar,
                and at z-50 that bar sat under the header where Back could not be tapped.
                .page-overlay (index.css) is the fixed layer itself: full bleed on a phone, starting past the
                w-64 sidebar on md+ so the sidebar stays clickable, and painting the wallpaper over its own
                opaque ground so the tab content behind it does not show through. */}
            {/* Header */}
            {/* One row at 320px with 1.3x text: Back and the action buttons keep their size (48px targets), the
                title takes what is left and truncates. Below sm the title is the short "Profile" and Report /
                Block are icon-only, which is what leaves the title room to read. */}
            <div className="sticky top-0 bg-nature-100/90 dark:bg-black/90 backdrop-blur-md border-b border-nature-200 dark:border-nature-800 px-4 py-2 sm:p-4 flex items-center justify-between gap-2 z-10">
                <button onClick={onBack} className="shrink-0 min-h-[48px] text-nature-500 dark:text-nature-400 font-bold hover:text-nature-900 dark:hover:text-white transition-colors bg-transparent border-none cursor-pointer flex items-center gap-1">
                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                    </svg>
                    {t('Back')}
                </button>
                <div className="flex-1 min-w-0 truncate text-center font-bold text-nature-900 dark:text-white text-base sm:text-lg">
                    {isSelf ? t('My Profile') : <><span className="sm:hidden">{t('Profile')}</span><span className="hidden sm:inline">{t('Trust Profile')}</span></>}
                </div>
                {isSelf ? (
                    <button 
                        onClick={onEditProfile}
                        className="shrink-0 min-h-[48px] flex items-center gap-1 px-3 py-1 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 font-extrabold text-sm cursor-pointer hover:bg-emerald-100/50 dark:hover:bg-emerald-950/40"
                    >
                        {t('✏️ Edit')}
                    </button>
                ) : !keyKnown ? (
                    <div className="shrink-0 min-w-[48px]" />
                ) : (
                    <div className="shrink-0 flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => setShowReportModal(true)}
                            title={t('Report member')}
                            aria-label={t('Report user {name}', { name: profile?.callsign || '' })}
                            className="min-h-[48px] min-w-[48px] px-2.5 py-1 rounded-lg border border-nature-300 dark:border-nature-700 bg-white/80 dark:bg-nature-800 text-nature-600 dark:text-nature-300 font-bold text-xs cursor-pointer hover:bg-nature-100 dark:hover:bg-nature-700 dark:hover:text-nature-200 transition-colors flex items-center justify-center gap-1"
                        >
                            <span aria-hidden="true">🚩</span><span className="hidden sm:inline">{t('Report')}</span>
                        </button>
                        <button
                            type="button"
                            onClick={isBlocked ? handleUnblock : handleBlock}
                            disabled={isBlocking}
                            title={isBlocked ? t('Unblock member') : t('Block member')}
                            aria-label={isBlocked ? t('Unblock user {name}', { name: profile?.callsign || '' }) : t('Block user {name}', { name: profile?.callsign || '' })}
                            className={`min-h-[48px] min-w-[48px] px-2.5 py-1 rounded-lg border font-bold text-xs cursor-pointer transition-colors flex items-center justify-center gap-1 ${
                                isBlocked
                                    ? 'border-nature-300 dark:border-nature-700 bg-nature-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-nature-200'
                                    : 'border-bp-chip-danger-ink bg-bp-chip-danger-tint text-bp-chip-danger-ink hover:brightness-95'
                            }`}
                        >
                            <span aria-hidden="true">{isBlocked ? '🛡️' : '🚫'}</span>
                            <span className="hidden sm:inline">{isBlocking ? (isBlocked ? t('Unblocking…') : t('Blocking…')) : isBlocked ? t('Unblock') : t('Block')}</span>
                        </button>
                    </div>
                )}
            </div>

            <div className="max-w-2xl md:max-w-4xl lg:max-w-5xl xl:max-w-6xl mx-auto pb-20" style={{ paddingBottom: 'calc(var(--bottom-nav-offset) + 4rem)' }}>
                {/* Banner Profile */}
                <div className="flex flex-col items-center p-8 border-b border-nature-200 dark:border-nature-800">
                    <div className="w-24 h-24 rounded-full mb-4 border-4 border-nature-200 dark:border-nature-800 overflow-hidden bg-oat-100 dark:bg-nature-900 flex items-center justify-center shadow-lg">
                        {avatarResolved ? (
                            <button
                                type="button"
                                onClick={(e) =>
                                    setLightboxState({
                                        isOpen: true,
                                        photos: [avatarResolved],
                                        initialIndex: 0,
                                        title: profile?.callsign || t('Member'),
                                        subtitle: t('Profile Photo'),
                                        triggerElement: e.currentTarget,
                                    })
                                }
                                aria-label={t('View enlarged photo: {title}', { title: profile?.callsign || t('Member') })}
                                className="w-full h-full block cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-500 rounded-full overflow-hidden"
                            >
                                <img src={avatarResolved} alt={t('avatar')} className="w-full h-full object-cover" />
                            </button>
                        ) : (
                            <MemberAvatar avatarUrl={null} pubkey={pubkey} callsign={profile?.callsign} size={88} alt={t('avatar')} />
                        )}
                    </div>
                    
                    <div className="text-2xl font-black text-nature-900 dark:text-white flex items-center gap-2">
                        {profile?.callsign || (loading ? t('Loading...') : t('Member'))}
                        {/* No tick for a key the node holds nobody for (its own "Member not found"): never a believable member. */}
                        {!nobodyHere && keyKnown && <span className="text-emerald-500">✓</span>}
                    </div>
                    {notHere && !loading && (
                        <p data-testid="profile-not-here" className="mt-2 mb-0 text-sm font-semibold text-nature-700 dark:text-nature-300 text-center break-words">{notHere}</p>
                    )}
                    {anyFailed && (
                        <div className="mt-3 w-full max-w-sm">
                            <ReadFailed onRetry={() => setTries((n) => n + 1)} testId="profile-read-failed" />
                        </div>
                    )}
                    
                    <div className="text-xs text-nature-400 dark:text-nature-400 font-mono bg-nature-200/50 dark:bg-nature-900 px-2 py-1 rounded mt-1">
                        {pubkey.slice(0, 16)}...
                    </div>

                    {profile?.joinedAt && (
                        <div className="text-xs text-nature-500 dark:text-nature-400 font-semibold mt-2">
                            {t('📅 Joined {date}', { date: formatDate(new Date(profile.joinedAt), 'month-year', { width: 'long' }) })}
                        </div>
                    )}
                    {/* The Local guide badge (Learn K8): the trust profile's `badges`, this key's own answer only. Gates nothing. */}
                    {invite?.for === pubkey && isLocalGuide(invite.badges) && (
                        <div data-testid="profile-local-guide" className="text-sm text-nature-800 dark:text-nature-100 font-bold mt-2">
                            {t(LOCAL_GUIDE_WORDS.line)}
                        </div>
                    )}

                    {/* Nobody to write to or befriend where the node holds nobody for this key (walk of 25 Dec, row D: the phone's twin). */}
                    {!isSelf && !nobodyHere && keyKnown && (
                        isBlocked ? (
                            <div className="mt-4 px-4 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-bold flex flex-wrap items-center gap-2 break-words">
                                <span>🚫</span> <span className="min-w-0 flex-1 break-words">{t('You have blocked this member. Messaging is disabled.')}</span>
                            </div>
                        ) : (
                            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                                <button 
                                    type="button"
                                    onClick={() => onMessage(pubkey)}
                                    className="min-h-[44px] bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none rounded-xl px-5 py-2 font-bold cursor-pointer shadow-sm transition-transform active:scale-95 flex items-center gap-2 text-sm"
                                >
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
                                    </svg>
                                    {t('Message', undefined, 'button: write to')}
                                </button>
                                {isFriend ? (
                                    <span className="min-h-[44px] inline-flex items-center text-xs font-bold text-bp-chip-ok-ink bg-bp-chip-ok-tint px-4 py-2 rounded-xl border border-transparent shadow-sm">
                                        {t('✓ Friend')}
                                    </span>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={handleAddFriend}
                                        disabled={addingFriend}
                                        className="min-h-[44px] bg-nature-100 hover:bg-nature-200 dark:bg-nature-800 dark:hover:bg-nature-700 text-nature-800 dark:text-nature-100 border border-nature-300 dark:border-nature-700 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer shadow-sm transition-all"
                                    >
                                        {t('+ Add friend')}
                                    </button>
                                )}
                            </div>
                        )
                    )}
                    {/* The member's private contacts (DESIGN-private-contacts-fable.md §3.7): a text link under Message / Add friend. */}
                    {!isSelf && !isBlocked && profile?.callsign && <AddToContacts identity={identity} pubkey={pubkey} callsign={profile.callsign} />}

                    {profile?.bio && (
                        <div className="mt-4 text-sm text-nature-600 dark:text-nature-300 italic text-center max-w-sm">
                            "{profile.bio}"
                        </div>
                    )}

                    {/* Syndicated Creator Channels (The Pulse, Phase 1) */}
                    <ChannelChips channels={channels} />

                </div>

                {/* Invited by, and Brought in n people (I3): the phone's lines, from the same words. */}
                {invite && invite.for === pubkey && (
                    <InvitedByCard vouchedInBy={invite.vouchedInBy} broughtIn={invite.broughtIn} isSelf={isSelf} targetPubkey={pubkey} onOpenProfile={onOpenProfile} />
                )}

                {/* Credit: above the names-list button and the Vouch box, for owners, admins and vouchers only, read from the node when
                    the profile has opened (credit on the People list C5). A plain member's profile makes no credit request. */}
                {!isSelf && !loading && profile && <CreditCard memberPubkey={pubkey} myVouching={myVouching} />}

                {/* The names list first, the voucher second (I4): the node says which button, to owners and admins only. */}
                {!isSelf && invite && invite.for === pubkey && <ProfileVoucherButton button={invite.voucherButton} memberPubkey={pubkey} />}

                {/* Vouch for @sam (V3 §9) */}
                {!isSelf && myVouching?.voucher && (!atMax || !!vouchSuccess || !!vouchRefusal) && (
                    <div className="mx-4 mt-4 p-4 rounded-2xl bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 shadow-sm" data-testid="profile-vouch">
                        {!atMax && (
                            <>
                                <h3 className="m-0 mb-1 text-base font-extrabold text-nature-950 dark:text-white">
                                    {isRaise
                                        ? raiseVouchFor(profile?.callsign || '')
                                        : vouchFor(profile?.callsign || '')}
                                </h3>
                                {isRaise && (
                                    <p className="m-0 mb-3 text-xs text-nature-600 dark:text-nature-300">
                                        {t('You already vouched {prior} Beans for @{name}. You can raise it up to {max} Beans.', {
                                            prior: formatHundredths(effectivePriorVouch),
                                            name: profile?.callsign || '',
                                            max: formatHundredths(pairMax),
                                        })}
                                    </p>
                                )}
                                <VouchPresetChoice
                                    value={profileVouchPreset}
                                    onChange={setProfileVouchPreset}
                                    budgetLeft={myVouching.budget?.left ?? 0}
                                    budgetTotal={myVouching.budget?.level ?? 0}
                                    noLimit={myVouching.noLimit === true}
                                    raiseFrom={isRaise ? effectivePriorVouch : undefined}
                                />
                            </>
                        )}
                        {vouchRefusal && (
                            <p role="alert" className="m-0 mt-3 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300 leading-relaxed" data-testid="profile-vouch-refusal">
                                {vouchRefusal}
                            </p>
                        )}
                        {vouchSuccess && (
                            <p role="status" className="m-0 mt-3 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-800 dark:text-emerald-300 leading-relaxed" data-testid="profile-vouch-success">
                                {vouchSuccess}
                            </p>
                        )}
                        {!atMax && (
                            <button
                                type="button"
                                disabled={vouchBusy || !profileVouchPreset}
                                onClick={async () => {
                                    if (!profileVouchPreset) return;
                                    setVouchBusy(true);
                                    setVouchRefusal(null);
                                    setVouchSuccess(null);
                                    try {
                                        // A raise posts the total it ends at, a first vouch its amount; the node lands the difference.
                                        const res = await api.vouchForMember(pubkey, isRaise ? { raiseTo: profileVouchPreset } : { vouchAmount: profileVouchPreset });
                                        // The node's new total is what you have vouched now: the heading and the greyed presets follow it.
                                        if (typeof res?.total === 'number' && res.total > 0) setNodePriorVouch(res.total);
                                        setVouchSuccess(isRaise
                                            ? t('Raised vouch for @{name} to {total} Beans.', { name: profile?.callsign || '', total: formatHundredths(res?.total) })
                                            : t('Vouched {amount} Beans for @{name}.', { name: profile?.callsign || '', amount: formatHundredths(profileVouchPreset) }));
                                        setProfileVouchPreset(null);
                                        void getMyVouching().then(setMyVouching).catch(() => {});
                                    } catch (err: any) {
                                        // The node's figure for your earlier vouch, when it sent one (`already_vouched`, `raise_not_above`):
                                        // the card follows it, so a screen that took a raise for a first vouch becomes the raise card.
                                        // Without it nothing is guessed: the node's own sentence is shown.
                                        const prior = typeof err?.prior === 'number' && err.prior > 0 ? err.prior : null;
                                        if (prior !== null) setNodePriorVouch(prior);
                                        // After any refusal, the selection goes back to what was in effect before the press (null):
                                        setProfileVouchPreset(null);
                                        const msg = typeof err?.message === 'string' && err.message ? err.message : typeof err?.error === 'string' && err.error ? err.error : t('Could not vouch.');
                                        setVouchRefusal(msg);
                                    } finally {
                                        setVouchBusy(false);
                                    }
                                }}
                                className="w-full mt-3 min-h-[44px] py-2.5 px-4 rounded-xl text-sm font-bold bg-bp-commit-fill text-bp-commit-on border-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-sm transition-all"
                                data-testid="profile-vouch-submit"
                            >
                                {vouchBusy ? t('Saving...') : isRaise ? raiseVouchFor(profile?.callsign || '') : vouchFor(profile?.callsign || '')}
                            </button>
                        )}
                    </div>
                )}

                {/* ─── Collaboration Chemistry ─── */}
                {(() => {
                    if (loading || !profile) return null;
                    const viewerArchetype = parseArchetype(shownWorkingStyle(identity.publicKey, viewerProfile?.archetype));
                    const targetArchetype = parseArchetype(profile?.archetype);
                    const synergy = (!isSelf && viewerArchetype && targetArchetype)
                        ? calculateSynergy(viewerArchetype.primary, targetArchetype.primary)
                        : null;

                    if (synergy) {
                        return (
                            <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl mx-4 mt-4 p-5 shadow-sm space-y-3">
                                <div className="flex items-center gap-3">
                                    <span className="text-3xl select-none" aria-hidden="true">{synergy.emoji}</span>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-base font-extrabold text-nature-950 dark:text-white break-words">
                                            {t(synergy.title)}
                                        </div>
                                        <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 break-words">
                                            {t(synergy.headline)}
                                        </div>
                                    </div>
                                </div>

                                <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-300 leading-relaxed m-0">
                                    {t(synergy.summary)}
                                </p>

                                <div className="space-y-1.5 pt-1">
                                    {synergy.strengths.map((_, idx: number) => (
                                        <div key={idx} className="flex items-start gap-2 text-xs text-nature-700 dark:text-nature-300">
                                            <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">✓</span>
                                            <span>{t(synergy.strengths[idx])}</span>
                                        </div>
                                    ))}
                                </div>

                                {synergy.collaborationTip && (
                                    <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 text-xs text-emerald-900 dark:text-emerald-300 leading-normal">
                                        💡 <strong className="font-bold">{t('Collaboration tip:')}</strong> <>{t(synergy.collaborationTip)}</>
                                    </div>
                                )}

                                <button
                                    type="button"
                                    aria-label={t('Collaborate with {name}', { name: profile?.callsign || t('member') })}
                                    onClick={() => {
                                        const message = buildSynergyCollabMessage(profile?.callsign);
                                        setChatPrefill(message, pubkey);
                                        onMessage(pubkey);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors shadow-sm mt-1"
                                >
                                    {t('💬 Collaborate with {name}', { name: profile?.callsign || t('Member') })}
                                </button>
                            </div>
                        );
                    }

                    if (!isSelf && !viewerArchetype && targetArchetype) {
                        return (
                            <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl mx-4 mt-4 p-5 shadow-sm space-y-2.5">
                                <div className="flex items-center gap-2">
                                    <span className="text-xl" aria-hidden="true">✨</span>
                                    <div className="text-[15px] font-bold text-nature-950 dark:text-white">
                                        {t('Collaboration Chemistry')}
                                    </div>
                                </div>
                                <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 leading-relaxed m-0">
                                    {t('Take the 60-second quiz to get tips for working with {name}.', { name: profile?.callsign || t('this member') })}
                                </p>
                                <button
                                    type="button"
                                    aria-label={t('Take 60 second quiz to discover collaboration synergy')}
                                    onClick={() => {
                                        setQuizInitialMode('quick');
                                        setShowQuizModal(true);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors shadow-sm mt-1"
                                >
                                    {t('⚡ Take 60s Quiz')}
                                </button>
                            </div>
                        );
                    }

                    if (!isSelf && viewerArchetype && !targetArchetype) {
                        return (
                            <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl mx-4 mt-4 p-5 shadow-sm space-y-2.5">
                                <div className="flex items-center gap-2">
                                    <span className="text-xl" aria-hidden="true">✨</span>
                                    <div className="text-[15px] font-bold text-nature-950 dark:text-white">
                                        {t('Collaboration Chemistry')}
                                    </div>
                                </div>
                                <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 leading-relaxed m-0">
                                    {t("{name} hasn't taken the working style quiz yet. Send a friendly nudge in chat to get tips for working together.", { name: profile?.callsign || t('This member') })}
                                </p>
                                <button
                                    type="button"
                                    aria-label={t('Nudge {name} to take the working style quiz', { name: profile?.callsign || t('member') })}
                                    onClick={() => {
                                        const message = buildSynergyNudgeMessage(profile?.callsign);
                                        setChatPrefill(message, pubkey);
                                        onMessage(pubkey);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors shadow-sm mt-1"
                                >
                                    {t('💬 Nudge {name} in Chat', { name: profile?.callsign || t('Member') })}
                                </button>
                            </div>
                        );
                    }

                    if (!isSelf && !viewerArchetype && !targetArchetype) {
                        return (
                            <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl mx-4 mt-4 p-5 shadow-sm space-y-2.5">
                                <div className="flex items-center gap-2">
                                    <span className="text-xl" aria-hidden="true">✨</span>
                                    <div className="text-[15px] font-bold text-nature-950 dark:text-white">
                                        {t('Collaboration Chemistry')}
                                    </div>
                                </div>
                                <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 leading-relaxed m-0">
                                    {t('Take the 60-second quiz to get tips for working with {name}.', { name: profile?.callsign || t('this member') })}
                                </p>
                                <button
                                    type="button"
                                    aria-label={t('Take 60 second quiz to discover collaboration synergy')}
                                    onClick={() => {
                                        setQuizInitialMode('quick');
                                        setShowQuizModal(true);
                                    }}
                                    className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors shadow-sm mt-1"
                                >
                                    {t('⚡ Take 60s Quiz')}
                                </button>
                            </div>
                        );
                    }

                    return null;
                })()}

                {/* Where Beans live in a local community: the line in the trust card's slot, on every profile */}
                {beansMarked && (
                    <div className="mx-4 mt-4" data-testid="profile-local-line">
                        <LocalCommunityLine feature="beans" text={t(LOCAL_COMMUNITY_LINES.profile)}
                            onNearYou={onNavigateTab ? () => onNavigateTab('home') : undefined}
                            onGuide={onNavigateTab ? (slug) => onNavigateTab('guide', slug) : undefined} />
                    </div>
                )}

                {/* Trust summary card (self only) — links to Ledger */}
                {!beansMarked && isSelf && balanceInfo && (
                    <div 
                        onClick={() => onNavigateTab && onNavigateTab('ledger')}
                        className="flex items-center justify-between bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl mx-4 mt-4 p-4 shadow-sm cursor-pointer hover:shadow-md transition-all duration-200"
                    >
                        <div className="flex items-center gap-3">
                            <span className="text-3xl select-none">{balanceInfo.tier?.emoji || '🌱'}</span>
                            <div className="min-w-0">
                                <h4 className="font-extrabold text-nature-950 dark:text-white text-base truncate">{balanceInfo.tier?.name ? tierWords(balanceInfo.tier.name) : t('Member')}</h4>
                                <p className="text-xs text-nature-700 dark:text-nature-400 mt-0.5">{tn((balanceInfo.earnedCredit_c || 0) / 100, '{n} trust points', '{n} trust points', { n: formatHundredths(balanceInfo.earnedCredit_c || 0) })}</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                            <div className="text-right">
                                <span className="font-black text-emerald-600 dark:text-emerald-400 text-[15px]">{balanceInfo.balance_c >= 0 ? '+' : ''}{formatHundredths(balanceInfo.balance_c)}</span>
                                <p className="text-[10px] font-bold text-nature-400 uppercase tracking-wider">{t('Beans')}</p>
                            </div>
                            <svg className="w-5 h-5 text-nature-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                            </svg>
                        </div>
                    </div>
                )}

                {/* Quick stats (self) — tappable through to relevant screens */}
                {isSelf && (
                    <div className="flex bg-white dark:bg-nature-900 mx-4 mt-3 rounded-2xl border border-nature-200 dark:border-nature-800 py-3.5 items-center shadow-sm">
                        <button 
                            onClick={() => onNavigateTab && onNavigateTab('people', 'friends')}
                            className="flex-1 flex flex-col items-center border-none bg-transparent cursor-pointer hover:opacity-85"
                        >
                            <span data-testid="profile-friends-count" className="text-xl font-black text-nature-950 dark:text-white">{failed.friends ? '—' : friendsCount}</span>
                            <span className="text-[10px] font-bold text-nature-400 uppercase mt-0.5">{tn(friendsCount, 'Friend', 'Friends')}</span>
                        </button>
                        <div className="w-[1px] h-8 bg-nature-200 dark:bg-nature-800" />
                        <div className="flex-1 flex flex-col items-center">
                            <span data-testid="profile-trades-count" className="text-xl font-black text-nature-950 dark:text-white">
                                {/* Not known when the balance read did not answer: a dash, never 0 (#3452 review). */}
                                {failed.balance ? '—' : (balanceInfo?.trustStats?.tradeCount ?? 0)}
                            </span>
                            <span className="text-[10px] font-bold text-nature-400 uppercase mt-0.5">{tn(balanceInfo?.trustStats?.tradeCount ?? 0, 'Trade', 'Trades')}</span>
                        </div>
                    </div>
                )}

                {/* Working style (self) */}
                {isSelf && (() => {
                    if (loading || !profile) return null;
                    const mine = parseArchetype(shownWorkingStyle(identity.publicKey, profile?.archetype));
                    const primary = mine ? ARCHETYPES[mine.primary] : null;
                    const secondary = mine ? ARCHETYPES[mine.secondary] : null;

                    if (mine && primary) {
                        return (
                            <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl mx-4 mt-3 p-5 shadow-sm space-y-3">
                                <div className="flex items-center gap-3">
                                    <span className="text-3xl select-none" aria-hidden="true">{primary.emoji}</span>
                                    <div className="flex-1 min-w-0">
                                        <div className="text-base font-extrabold text-nature-950 dark:text-white break-words">
                                            {t(primary.name)}
                                        </div>
                                        <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 break-words">
                                            {t(primary.tagline)}
                                        </div>
                                    </div>
                                </div>

                                <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-300 leading-relaxed m-0">
                                    {t(primary.description)}
                                </p>

                                {secondary && (
                                    <div className="text-xs font-semibold text-nature-700 dark:text-nature-300">
                                        {t('Secondary rhythm: {emoji} {name}', { emoji: secondary.emoji, name: t(secondary.name) })}
                                    </div>
                                )}

                                <div className="space-y-1.5 pt-1">
                                    {primary.superpowers.map((_, idx: number) => (
                                        <div key={idx} className="flex items-start gap-2 text-xs text-nature-700 dark:text-nature-300">
                                            <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">✓</span>
                                            <span>{t(primary.superpowers[idx])}</span>
                                        </div>
                                    ))}
                                </div>

                                <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/40 text-xs text-emerald-900 dark:text-emerald-300 leading-normal">
                                    💡 <strong className="font-bold">{t('How you work best:')}</strong> <>{t(primary.collaborationStyle)}</>
                                </div>

                                <div className="flex gap-2 pt-2">
                                    {mine.mode === 'quick' && (
                                        <button
                                            type="button"
                                            aria-label={t('Take the longer 27 question quiz for a more accurate result')}
                                            onClick={() => {
                                                setQuizInitialMode('deep');
                                                setShowQuizModal(true);
                                            }}
                                            className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors min-w-0 shadow-sm break-words"
                                        >
                                            {t('🧭 More accurate')}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        aria-label={t('Retake community working style quiz')}
                                        onClick={() => {
                                            setQuizInitialMode('quick');
                                            setShowQuizModal(true);
                                        }}
                                        className={`py-2.5 px-3 rounded-xl text-xs font-bold border border-nature-200 dark:border-nature-700 bg-nature-50 dark:bg-nature-800 hover:bg-nature-100 dark:hover:bg-nature-700 text-nature-800 dark:text-nature-200 cursor-pointer transition-colors min-w-0 shadow-sm break-words ${
                                            mine.mode === 'quick' ? 'flex-1' : 'w-full'
                                        }`}
                                    >
                                        {t('🔄 Retake')}
                                    </button>
                                </div>
                                <RemoveWorkingStyleButton
                                    publicKey={identity.publicKey}
                                    onRemoved={() => {
                                        setViewerProfile((prev: any) => ({ ...(prev || {}), archetype: null }));
                                        setProfile((prev: any) => ({ ...(prev || {}), archetype: null }));
                                    }}
                                />
                            </div>
                        );
                    }

                    return (
                        <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-2xl mx-4 mt-3 p-5 shadow-sm space-y-2.5">
                            <div className="flex items-center gap-2">
                                <span className="text-xl" aria-hidden="true">✨</span>
                                <div className="text-[15px] font-bold text-nature-950 dark:text-white">
                                    {t('Your Working Style')}
                                </div>
                            </div>
                            <p className="text-xs sm:text-sm text-nature-600 dark:text-nature-400 leading-relaxed m-0">
                                {t('Take the 60-second quiz on how you prefer to work. Neighbours then get tips for working with you.')}
                            </p>
                            <button
                                type="button"
                                aria-label={t('Take 60 second community working style quiz')}
                                onClick={() => {
                                    setQuizInitialMode('quick');
                                    setShowQuizModal(true);
                                }}
                                className="w-full py-2.5 px-4 rounded-xl text-xs sm:text-sm font-bold bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on border-none cursor-pointer transition-colors shadow-sm mt-1"
                            >
                                {t('⚡ Take 60s Quiz')}
                            </button>
                        </div>
                    );
                })()}

                {loading ? (
                    <div className="flex justify-center p-12">
                        <div className="w-8 h-8 rounded-full border-4 border-nature-200 dark:border-nature-800 border-t-emerald-500 animate-spin"></div>
                    </div>
                ) : (
                    <>
                        {/* Stats grid */}
                        {stats && stats.count > 0 && (
                            <div className="grid grid-cols-3 gap-3 p-4">
                                <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-3 flex flex-col items-center justify-center shadow-sm">
                                    <div className="text-amber-500 text-sm mb-1">{renderStars(stats.average)}</div>
                                    <div className="text-xl font-black text-nature-900 dark:text-white">{formatNumber(stats.average, 1)}</div>
                                    <div className="text-[10px] font-bold text-nature-400 dark:text-nature-400 uppercase mt-1">{t('Overall')}</div>
                                </div>
                                <div className="bg-emerald-50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-900/30 rounded-xl p-3 flex flex-col items-center justify-center shadow-sm">
                                    <div className="text-sm mb-1">📤</div>
                                    <div className="text-xl font-black text-emerald-600 dark:text-emerald-400">{stats.asProvider ? formatNumber(stats.asProvider.average, 1) : '-'}</div>
                                    <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-500 uppercase mt-1">{t('As Provider')}</div>
                                </div>
                                <div className="bg-indigo-50 dark:bg-indigo-900/10 border border-indigo-100 dark:border-indigo-900/30 rounded-xl p-3 flex flex-col items-center justify-center shadow-sm">
                                    <div className="text-sm mb-1">📥</div>
                                    <div className="text-xl font-black text-indigo-600 dark:text-indigo-400">{stats.asReceiver ? formatNumber(stats.asReceiver.average, 1) : '-'}</div>
                                    <div className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 uppercase mt-1">{t('As Payer')}</div>
                                </div>
                            </div>
                        )}

                        {/* Tabs */}
                        <div className="flex bg-white dark:bg-nature-900 border-b border-nature-200 dark:border-nature-800 mt-4 px-4">
                            <button
                                className={`flex-1 py-3 text-center border-b-2 font-bold text-sm bg-transparent cursor-pointer transition-all ${
                                    activeTab === 'listings'
                                        ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 font-extrabold'
                                        : 'border-transparent text-nature-400 dark:text-nature-400 hover:text-nature-600 dark:hover:text-nature-200'
                                }`}
                                onClick={() => setActiveTab('listings')}
                            >
                                {activePosts.length > 0 ? t('Listings ({n})', { n: activePosts.length }) : t('Listings')}
                            </button>
                            <button
                                className={`flex-1 py-3 text-center border-b-2 font-bold text-sm bg-transparent cursor-pointer transition-all ${
                                    activeTab === 'reviews'
                                        ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 font-extrabold'
                                        : 'border-transparent text-nature-400 dark:text-nature-400 hover:text-nature-600 dark:hover:text-nature-200'
                                }`}
                                onClick={() => setActiveTab('reviews')}
                            >
                                {isSelf
                                    ? (ratings.length > 0 ? t('Received ({n})', { n: ratings.length }) : t('Received'))
                                    : (ratings.length > 0 ? t('Reviews ({n})', { n: ratings.length }) : t('Reviews'))}
                            </button>
                            {isSelf && (
                                <button
                                    className={`flex-1 py-3 text-center border-b-2 font-bold text-sm bg-transparent cursor-pointer transition-all ${
                                        activeTab === 'given'
                                            ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400 font-extrabold'
                                            : 'border-transparent text-nature-400 dark:text-nature-400 hover:text-nature-600 dark:hover:text-nature-200'
                                    }`}
                                    onClick={() => setActiveTab('given')}
                                >
                                    {given.length > 0 ? t('Given ({n})', { n: given.length }) : t('Given')}
                                </button>
                            )}
                        </div>

                        {/* Tab Content */}
                        <div className="p-4">
                            {activeTab === 'listings' && (
                                <>
                                    {activePosts.length === 0 ? (
                                        failed.posts ? null : <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-8 text-center shadow-sm">
                        <div className="text-4xl opacity-50 mb-2">🛒</div>
                                            <div className="font-bold text-nature-500 dark:text-nature-400">{t('No active listings.')}</div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-3">
                                            {activePosts.map((p, i) => {
                                                let coverImage: string | null = null;
                                                 if (p.photos) {
                                                     try { 
                                                         const raw = p.photos as unknown;
                                                         if (Array.isArray(raw)) {
                                                             if (raw.length > 0) coverImage = raw[0];
                                                         } else if (typeof raw === 'string') {
                                                             if (raw.startsWith('[')) {
                                                                 const parsed = JSON.parse(raw);
                                                                 if (Array.isArray(parsed) && parsed.length > 0) {
                                                                     coverImage = parsed[0];
                                                                 }
                                                             } else if (raw.trim() !== '') {
                                                                 coverImage = raw;
                                                             }
                                                         }
                                                     } catch {}
                                                 }

                                                return (
                                                    <div 
                                                        key={p.id || i}
                                                        role="button"
                                                        tabIndex={0}
                                                        onClick={() => { onBack(); onNavigatePost(p.id); }}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' || e.key === ' ') {
                                                                e.preventDefault();
                                                                onBack();
                                                                onNavigatePost(p.id);
                                                            }
                                                        }}
                                                        aria-label={t('View post: {title}', { title: p.title })}
                                                        className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-3 text-left cursor-pointer hover:-translate-y-0.5 transition-transform shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nature-500"
                                                    >
                                                        <div className="flex gap-3">
                                                            {coverImage ? (
                                                                // The photo is part of the card: a tap on it opens the post (Marty's standing rule, small
                                                                // cards open the item); the enlarge lives on the post's own page. A small copy that fails
                                                                // is asked once more past every cache, then steps down to the full photo, then the box
                                                                // tile (#2838, #2853), never an empty slot. The row names itself ("View post: ..."), so
                                                                // the picture is decorative. `relative`: the photo still loading is held inside this slot
                                                                // (card-photo-blank).
                                                                <div className="relative w-14 h-14 rounded-lg overflow-hidden border border-nature-100 dark:border-nature-800 shrink-0">
                                                                    <ListPhoto photo={coverImage} fallback={<span className="w-full h-full flex items-center justify-center bg-nature-100 dark:bg-nature-800" aria-hidden="true"><span className="text-2xl opacity-50">📦</span></span>} alt="" className="w-full h-full object-cover bg-nature-100 dark:bg-nature-800" />
                                                                </div>
                                                            ) : (
                                                                <div className="w-14 h-14 rounded-lg bg-nature-100 dark:bg-nature-800 flex items-center justify-center text-2xl opacity-50">
                                                                    📦
                                                                </div>
                                                            )}
                                                            <div className="flex-1 min-w-0 flex flex-col justify-center">
                                                                <div className="flex justify-between items-start mb-1">
                                                                    <div className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                                                                        p.type === 'offer' 
                                                                            ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'
                                                                            : 'bg-bp-chip-need-tint text-bp-chip-need-ink'
                                                                    }`}>
                                                                        {p.type === 'offer' ? t('OFFER') : p.type === 'need' ? t('NEED') : p.type?.toUpperCase()}
                                                                    </div>
                                                                    {/* A price is Beans: none where Beans are marked (the line above says where they live). */}
                                                                    {!beansMarked && (
                                                                        <div className="flex items-center gap-1" data-testid="profile-listing-price">
                                                                            {/* Priced at 0 it reads Free, with no Beans mark: core listing-price.ts, as on every card. */}
                                                                            {freePriceWords(p.price_c, p.type) ? <span className="font-black text-sm text-indigo-600 dark:text-indigo-300">{freePriceWords(p.price_c, p.type)}</span> : <>
                                                                            <span className="font-black text-sm text-indigo-600 dark:text-indigo-300">{typeof p.price_c === 'number' ? formatHundredths(p.price_c) : '?'}</span>
                                                                            <span className="text-[10px]">🫘</span>
                                                                            </>}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                <div className="font-bold text-nature-900 dark:text-white text-sm truncate">{p.title}</div>
                                                                <div className="text-xs text-nature-400 font-medium mt-0.5">{t('Active')}</div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </>
                            )}

                            {activeTab === 'reviews' && (
                                <>
                                    {ratings.length === 0 ? (
                                        failed.ratings ? null : <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-8 text-center shadow-sm">
                                            <div className="text-4xl opacity-50 mb-2">🌱</div>
                                            <div className="font-bold text-nature-500 dark:text-nature-400">{t('No reviews yet.')}</div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-3">
                                            {ratings.map((r, i) => (
                                                <div key={i} className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-4 shadow-sm">
                                                    <div className="flex justify-between items-start mb-2">
                                                        <div className="flex items-center gap-2">
                                                            <div className="text-amber-500 text-xs">{renderStars(r.stars)}</div>
                                                            <div className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                                                                r.role === 'provider'
                                                                    ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'
                                                                    : 'bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-300'
                                                            }`}>
                                                                {r.role === 'provider' ? t('Provided Service') : t('Paid for Service')}
                                                            </div>
                                                        </div>
                                                        <div className="text-[10px] font-bold text-nature-400 uppercase">
                                                            {formatDate(new Date(r.createdAt || Date.now()), 'month-year')}
                                                        </div>
                                                    </div>
                                                    {r.comment ? (
                                                        <div className="text-sm text-nature-600 dark:text-nature-300 italic bg-nature-50 dark:bg-nature-800/50 p-3 rounded-lg">
                                                            "{r.comment}"
                                                        </div>
                                                    ) : (
                                                        <div className="text-xs text-nature-400 italic">{t('No comment provided.')}</div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}

                            {isSelf && activeTab === 'given' && (
                                <>
                                    {given.length === 0 ? (
                                        failed.given ? null : <div className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-8 text-center shadow-sm">
                                            <div className="text-4xl opacity-50 mb-2">✍️</div>
                                            <div className="font-bold text-nature-500 dark:text-nature-400">{t("You haven't reviewed anyone yet.")}</div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-3">
                                            {given.map((r, i) => (
                                                <div key={r.id || i} className="bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-4 shadow-sm">
                                                    <div className="flex justify-between items-start mb-2">
                                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                                            <MemberAvatar avatarUrl={r.target_avatar} pubkey={r.targetPubkey} callsign={r.target_callsign} size={28} alt={r.target_callsign || t('avatar')} className="border" />
                                                            <div className="font-bold text-[14px] text-nature-900 dark:text-white truncate">{r.target_callsign || t('Anonymous')}</div>
                                                        </div>
                                                        <div className="text-[10px] font-bold text-nature-400 uppercase">
                                                            {formatDate(new Date(r.createdAt || Date.now()), 'month-year')}
                                                        </div>
                                                    </div>
                                                    <div className="text-amber-500 text-xs mb-2">{renderStars(r.stars)}</div>
                                                    {r.comment ? (
                                                        <div className="text-sm text-nature-600 dark:text-nature-300 italic bg-nature-50 dark:bg-nature-800/50 p-3 rounded-lg">
                                                            "{r.comment}"
                                                        </div>
                                                    ) : (
                                                        <div className="text-xs text-nature-400 italic">{t('No comment provided.')}</div>
                                                    )}

                                                    {/* Edit review button */}
                                                    {r.transactionId && (
                                                        <div className="flex justify-end mt-3 border-t border-nature-100 dark:border-nature-800 pt-2">
                                                            <button
                                                                onClick={() => {
                                                                    setEditingReview(r);
                                                                    setReviewStars(r.stars);
                                                                    setReviewComment(r.comment || '');
                                                                }}
                                                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-nature-200 dark:border-nature-800 bg-nature-50 hover:bg-nature-100 dark:bg-nature-950 dark:hover:bg-nature-900 text-nature-600 dark:text-nature-400 font-bold text-xs cursor-pointer transition-colors"
                                                            >
                                                                {t('✏️ Edit Review')}
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </>
                )}

                {!isSelf && (
                    <div className="mx-4 mt-8 mb-6 flex flex-col items-center gap-2">
                        <div className="flex flex-col sm:flex-row gap-3 w-full max-w-sm">
                            <button
                                type="button"
                                onClick={() => setShowReportModal(true)}
                                className="flex-1 py-3 px-4 rounded-xl border border-nature-300 dark:border-nature-700 bg-white dark:bg-nature-900 text-nature-700 dark:text-nature-300 font-bold text-sm cursor-pointer hover:bg-nature-50 dark:hover:bg-nature-800 transition-colors flex items-center justify-center gap-2 shadow-sm"
                            >
                                <span>🚩</span> {t('Report Member')}
                            </button>
                            <button
                                type="button"
                                onClick={isBlocked ? handleUnblock : handleBlock}
                                disabled={isBlocking}
                                className={`flex-1 py-3 px-4 rounded-xl border font-bold text-sm cursor-pointer transition-colors flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 ${
                                    isBlocked
                                        ? 'border-nature-300 dark:border-nature-700 bg-nature-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-nature-200'
                                        : 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/30'
                                }`}
                            >
                                <span>{isBlocked ? '🛡️' : '🚫'}</span>
                                <span>{isBlocking ? (isBlocked ? t('Unblocking…') : t('Blocking…')) : isBlocked ? t('Unblock Member') : t('Block {name}', { name: profile?.callsign || t('Member') })}</span>
                            </button>
                        </div>
                        <p className="text-center text-xs text-nature-500 dark:text-nature-400 max-w-xs mt-1 leading-relaxed">
                            {t('Blocking will instantly hide their content from your feed and notify moderation.')}
                        </p>
                    </div>
                )}
            </div>

            {/* Edit Review Modal */}
            {editingReview && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
                    <div className="w-full max-w-sm bg-white dark:bg-nature-900 rounded-3xl shadow-2xl border border-nature-200 dark:border-nature-800 overflow-hidden animate-in slide-in-from-bottom-4 zoom-in-95 duration-300">
                        <div className="p-6 text-center">
                            <div className="text-4xl mb-4">✍️</div>
                            <h3 className="text-xl font-black text-nature-900 dark:text-white mb-2">{t('Edit Your Review')}</h3>
                            <p className="text-nature-600 dark:text-nature-400 text-sm mb-6">
                                <Sentence text={t('Update your rating for {name}')} parts={{ name: <strong>{editingReview.target_callsign || t('Partner')}</strong> }} />
                            </p>

                            <div className="flex justify-center gap-2 mb-4 drop-shadow-sm">
                                {[1, 2, 3, 4, 5].map(star => (
                                    <button
                                        key={star}
                                        onClick={() => setReviewStars(star)}
                                        aria-label={tn(star, 'Rate {n} star', 'Rate {n} stars')}
                                        className="text-4xl hover:scale-110 transition-transform bg-transparent border-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded-lg"
                                    >
                                        <span className={star <= reviewStars ? "text-amber-400" : "text-nature-200 dark:text-nature-500"}>★</span>
                                    </button>
                                ))}
                            </div>

                            <textarea
                                value={reviewComment}
                                onChange={e => setReviewComment(e.target.value)}
                                placeholder={t('Write a short review (optional)...')}
                                className="w-full p-3 bg-nature-50 border border-nature-200 dark:bg-nature-950 dark:border-nature-800 rounded-xl text-sm focus:outline-none focus:border-amber-300 focus:ring-1 focus:ring-amber-300 mb-6 font-medium text-nature-900 dark:text-white resize-none"
                                rows={3}
                            />

                            <div className="flex gap-2">
                                <button
                                    onClick={() => setEditingReview(null)}
                                    className="flex-1 py-3 text-nature-600 dark:text-nature-300 text-sm font-bold bg-nature-100 hover:bg-nature-200 dark:bg-nature-800 dark:hover:bg-nature-700 dark:hover:text-nature-200 rounded-xl transition-colors border-none cursor-pointer"
                                >
                                    {t('Cancel')}
                                </button>
                                <button
                                    disabled={submittingReview}
                                    onClick={async () => {
                                        setSubmittingReview(true);
                                        try {
                                            const txId = editingReview.transactionId;
                                            const targetPubkey = editingReview.targetPubkey;
                                            if (!txId || !targetPubkey) throw new Error(t('Missing transaction or user details'));

                                            await submitRating(
                                                identity.publicKey,
                                                targetPubkey,
                                                reviewStars,
                                                reviewComment,
                                                txId
                                            );
                                            setEditingReview(null);
                                            // Refresh given list
                                            // A re-read that fails keeps the list shown and says so, never "You haven't reviewed anyone yet".
                                            let unanswered = false;
                                            const res = await getRatingsGiven(pubkey).catch((e) => { unanswered = !nodeAnswered(e); return null; });
                                            if (res) setGiven(res.ratings || []);
                                            setFailed((was) => ({ ...was, given: unanswered }));
                                        } catch (e: any) {
                                            alert(e.message || t('Failed to update review'));
                                        } finally {
                                            setSubmittingReview(false);
                                        }
                                    }}
                                    className={`flex-[1.5] py-3 text-bp-gold-on text-sm font-bold rounded-xl shadow-[0_4px_15px_rgb(203,83,38,0.4)] border-none cursor-pointer transition-all ${
                                        submittingReview ? 'bg-bp-gold-fill opacity-75 cursor-not-allowed' : 'bg-bp-gold-fill hover:bg-bp-gold-hover hover:-translate-y-0.5'
                                    }`}
                                >
                                    {submittingReview ? t('Updating...') : t('Update Rating')}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <ArchetypeQuizModal
                visible={showQuizModal}
                initialMode={quizInitialMode}
                onClose={() => setShowQuizModal(false)}
                onComplete={handleQuizComplete}
            />

            {/* Report Modal */}
            {showReportModal && (
                <ReportModal
                    isOpen={showReportModal}
                    onClose={() => setShowReportModal(false)}
                    reporterPubkey={identity.publicKey}
                    targetPubkey={pubkey}
                    targetName={profile?.callsign || t('Member')}
                />
            )}

            {lightboxState?.isOpen && (
                <ImageLightbox
                    isOpen={lightboxState.isOpen}
                    photos={lightboxState.photos}
                    initialIndex={lightboxState.initialIndex}
                    title={lightboxState.title}
                    subtitle={lightboxState.subtitle}
                    triggerElement={lightboxState.triggerElement}
                    onClose={() => setLightboxState(null)}
                />
            )}
        </div>
    );
}
