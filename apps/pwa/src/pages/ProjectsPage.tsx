import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
    getTreasuries, getBalance, type Treasury, type BalanceInfo,
    createEnterprise, getMaxProjectExpiryDays,
    getDecisions, type DecisionWithTally, type MyPoolVoting,
    getCommonsBalance,
    getAllMembers, type MemberSummary,
    getGroups, type Group,
    getMarketplacePosts,
    getYourGroups, type YourChat,
} from '../lib/api';
import { yoursRows } from '../lib/yours-rows';
import { type BeanPoolIdentity } from '../lib/identity';
import { POLLS_DOOR } from '../lib/home-cards';
import { resolveAvatarUrl } from '../lib/avatar';
import { getBlockedUsers } from '../lib/blocklist';
import { AvatarPresetPicker } from '../components/AvatarPresetPicker';
import { usePictureCrop } from '../components/PictureCropDialog';
import { DecideSection } from '../components/DecideSection';
import { ReadFailed } from '../components/ReadFailed';
import { ProposeDecisionModal } from '../components/ProposeDecisionModal';
import { CreateGroupModal } from '../components/CreateGroupModal';
import { GroupDetailModal } from '../components/GroupDetailModal';
import { StartSomethingDialog } from '../components/StartSomethingDialog';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';
import { decisionsOn } from '../lib/node-decisions';
import { useMembersOnDemand } from '../lib/members-on-demand';
import { modeFor, readerFeaturesOnce, readsOwn, useReadsOwn } from '../lib/features';
import { type CommunityInfo } from '../lib/api';
import { AVATAR_PICTURE, DEFAULT_PROJECT_EXPIRY_DAYS, commonsFindEmpty, enterpriseRowLine, openPollCount, sortCommonsEnterprises, PROJECT_GOAL_MAX_CHARS, TOOLS, TOOL_SHELVES, formatHundredths, formatNumber, groupNameShown, projectDeadlineAt, projectDeadlineDays, projectDeadlineRefusal, readProjectGoal, t, tn, toolsOnShelf, word, bundledGroupEmblem, type FeatureMode, type WordKey, type StartRowKey } from '@beanpool/core';
import { TOOL_APPS } from '../tools';
import { ToolRow } from '../tools/ui';
import { CommonsPreview, sampleCommonsBalance, sampleDecisions, samplePoolVoting } from '../components/ShowcasePreviews';
import { EnterpriseCard } from '../components/EnterpriseCard';
import { LocalCommunitySheet } from '../components/LocalCommunityMark';
import { StartCommunityScreen } from '../components/StartCommunityScreen';
import { commonsHeading, findHeading, yoursEmpty, enterprisesOn, type GroupKind } from '../lib/commons-sections';

interface Props {
    identity: BeanPoolIdentity | null;
    onOpenTreasury?: (publicKey: string, tab?: 'page' | 'manage') => void;
    initialSection?: 'decide' | 'enterprises' | 'groups';
    onNavigate?: (tab: string, contextId?: string) => void;
    /**
     * Whether the viewer is a member of this node. False for a guest (a local key the node has no member
     * for), so the viewer's balance is never requested. Null while App is still checking, so the request
     * waits for the answer. Omitted means a member.
     */
    isMember?: boolean | null;
    /** Talk's group form hands over here: open on the Start something dialog (the page asks to be told once it has, see onStartOpened). */
    initialStart?: boolean;
    /** The page has opened the dialog the link asked for; the caller drops the ask, so the next visit to Commons opens as usual. */
    onStartOpened?: () => void;
    /**
     * A door to Decide (Home's Decide card, a vote in Needs you or the bell: lib/home-cards.ts DECIDE_DOOR): open on it, also
     * when Commons is already open on Groups; taken once (onSectionOpened), so the next visit to Commons opens as usual.
     */
    openSection?: 'decide' | null;
    onSectionOpened?: () => void;
}

/** Shown when the browser cannot read, decode or draw the picked photo (the crop rejected): a word() key, put through t() where shown. */
const PHOTO_WORDS = { readError: word('That photo could not be read. Please choose another one.') } as const;

/**
 * A group's kind, join policy and the viewer's role as the node names them: word() keys (the phone's), shown through
 * t(). Any other name is shown as the node wrote it. The tables' own names only (a "constructor" is not one).
 */
const CATEGORY_WORDS: Readonly<Record<string, WordKey>> = {
    social: word('social', 'group category'), general: word('general', 'group category'), working_group: word('working group', 'group category'),
    project: word('project', 'group category'), guild: word('guild', 'group category'),
};
const JOIN_POLICY_WORDS: Readonly<Record<string, WordKey>> = {
    open: word('open', 'join policy'), request_to_join: word('request to join', 'join policy'), invite_only: word('invite only', 'join policy'),
};
const ROLE_WORDS: Readonly<Record<string, WordKey>> = {
    convenor: word('convenor', 'group role badge'), member: word('member', 'group role badge'), observer: word('observer', 'group role badge'),
};
const own = (table: object, name: string) => Object.prototype.hasOwnProperty.call(table, name);
const named = (table: Readonly<Record<string, WordKey>>, name: string, asWritten: string) => (own(table, name) ? t(table[name]) : asWritten);

/** The most polls one read asks for, to count the open ones; at the cap the row says "100+". */
const POLL_COUNT_CAP = 100;

/** The section tabs and the Groups list's chips: word() keys, shown through t(). */
const SECTION_TABS = [
    { key: 'decide', emoji: '🗳️', label: word('Decide') },
    { key: 'groups', emoji: '👥', label: word('Groups') },
] as const;
const GROUP_CHIPS: Array<{ key: GroupKind; label: WordKey }> = [
    { key: 'all', label: word('All') },
    { key: 'projects', label: word('🌱 Projects') },
    { key: 'enterprises', label: word('🏛️ Enterprises') },
    { key: 'chat', label: word('👥 Chat groups') },
];

export function ProjectsPage({ identity, onOpenTreasury, initialSection = 'enterprises', onNavigate, isMember, initialStart, onStartOpened, openSection, onSectionOpened }: Props) {
    const canLoadBalance = !!identity?.publicKey && isMember !== false && isMember !== null;
    // The reader's balance is Beans: where they are in preview (the global node) it is never asked (lib/features readsOwn).
    const readsBalance = useReadsOwn('beans', canLoadBalance);
    const [treasuries, setTreasuries] = useState<Treasury[]>([]);
    const [balanceInfo, setBalanceInfo] = useState<BalanceInfo | null>(null);
    const [loading, setLoading] = useState(true);
    // A read that failed is not an empty list (B4 of the 23 Dec sweep): each list keeps the copy it had, its empty card
    // stays away, and ReadFailed says the community couldn't be reached, with Try again.
    const [treasuriesFailed, setTreasuriesFailed] = useState(false);
    const [decisionsFailed, setDecisionsFailed] = useState(false);
    const [groupsFailed, setGroupsFailed] = useState(false);

    // UI States
    // One Groups list holds projects, enterprises and chat groups (pick 7): a page asked for Enterprises opens on it.
    const [pickedSection, setActiveSection] = useState<'decide' | 'groups'>(openSection ?? (initialSection === 'enterprises' ? 'groups' : initialSection));
    useEffect(() => {
        if (!openSection) return;
        setActiveSection(openSection);
        onSectionOpened?.();
    }, [openSection, onSectionOpened]);
    // Formal Decisions, where the node has them (lib/node-decisions.ts: off on the global node, which refuses every
    // proposal and vote, but shows Decide in preview mode). Until the node has said, on, as on every node before the switch.
    const [votes, setVotes] = useState(true);
    // Projects and enterprises hold Beans: where the node has Beans off, the Create form offers neither.
    const [beansOn, setBeansOn] = useState(true);
    // Enterprises or Decisions off here and the node shows previews: the Commons shows Example Valley's, each by its own
    // mode (lib/features.ts).
    const [enterprisesMode, setEnterprisesMode] = useState<FeatureMode>('hidden');
    const [decisionsMode, setDecisionsMode] = useState<FeatureMode>('hidden');
    // The node did not answer, so the modes never landed: 'hidden' then means "not known", not "off".
    const [modesUnknown, setModesUnknown] = useState(false);
    // Commons → Tools (DESIGN-tool-template-fable.md §1.5, the phone's row since T0.2): where a member here has any tool
    // this build has a web half for. Nothing here names a tool.
    const [communityInfo, setCommunityInfo] = useState<CommunityInfo | null>(null);
    const toolsHere = useMemo(() => {
        const facts = { profile: communityInfo?.profile ?? null, features: (communityInfo?.features ?? {}) as Record<string, unknown> };
        return TOOL_SHELVES.some((shelf) => toolsOnShelf(shelf, null, 'member', facts, TOOLS).some((m) => !!TOOL_APPS[m.id]));
    }, [communityInfo]);
    useEffect(() => {
        let cancelled = false;
        Promise.resolve()
            .then(() => communityInfoOnce())
            .then((info) => {
                if (cancelled) return;
                setCommunityInfo(info);
                // The node's info alone sets Decide and the Beans create options, as before: no wait on the reader's set.
                setVotes(decisionsOn(info));
                setBeansOn(info?.features?.beans !== false);
                // The modes wait for the reader's set too (none is read where it cannot matter): no preview flashes and goes.
                return readerFeaturesOnce(info).then((reader) => {
                    if (cancelled) return;
                    setEnterprisesMode(modeFor('enterprises', info, reader));
                    const decisions = modeFor('decisions', info, reader);
                    setDecisionsMode(decisions);
                    setVotes(decisions === 'live');
                });
            })
            .catch(() => {
                // Not answered: keep what the page shows; the node refuses a vote itself.
                if (!cancelled) setModesUnknown(true);
            });
        return () => { cancelled = true; };
    }, []);
    const hasDecide = votes || decisionsMode === 'preview';
    // The reader's own voice credits: where Decisions are live for them, or, when the node never said, wherever Decide is (as before
    // the modes). Never before the modes land on a node that answers: on the global node that card would be drawn and then go.
    const showsOwnVoiceCredits = decisionsMode === 'live' || (modesUnknown && votes);
    const activeSection = !hasDecide && pickedSection === 'decide' ? 'groups' : pickedSection;
    const [activeDecideView, setActiveDecideView] = useState<'open' | 'history'>('open');
    const [decisions, setDecisions] = useState<DecisionWithTally[]>([]);
    // The signer's voice credits for votes on community money — the number the node checks (answer H).
    const [myPoolVoting, setMyPoolVoting] = useState<MyPoolVoting | null>(null);
    const [nodeSaysCanPropose, setNodeSaysCanPropose] = useState<boolean | null>(null);
    // Decide's one row to the polls, which live in the Market: how many are open. Null while not known.
    const [polls, setPolls] = useState<{ count: number; more: boolean } | null>(null);
    // The pool as the node said it; null while not known, which is never drawn as 0.
    const [commonsBalance, setCommonsBalance] = useState<number | null>(null);
    const effectiveDecisions = decisionsMode === 'preview' ? sampleDecisions() : decisions;
    const effectiveMyPoolVoting = decisionsMode === 'preview' ? samplePoolVoting() : myPoolVoting;
    const effectiveCommonsBalance = decisionsMode === 'preview' ? sampleCommonsBalance() : commonsBalance;
    const [showProposeDecision, setShowProposeDecision] = useState<boolean>(false);
    const [allMembersList, setAllMembersList] = useState<Array<{ publicKey: string; callsign?: string; balance?: number }>>([]);
    // The directory (only the Decision form's name preview uses it) is read whole only where the node has said it reads
    // whole: never with members on demand, the worldwide community (lib/members-on-demand; review of #1861, N1).
    const membersOnDemand = useMembersOnDemand();
    const membersOnDemandRef = useRef<boolean | null>(null);
    membersOnDemandRef.current = membersOnDemand;

    // Groups State
    const [groups, setGroups] = useState<Group[]>([]);
    const [loadingGroups, setLoadingGroups] = useState(false);
    const [yourChats, setYourChats] = useState<YourChat[] | null>(null);
    const [loadingYourChats, setLoadingYourChats] = useState<boolean>(!!identity?.publicKey && isMember !== false);
    const [yourChatsError, setYourChatsError] = useState<string | null>(null);
    const [pickedGroupCategory, setGroupCategoryFilter] = useState<GroupKind>('all');
    const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
    const [selectedGroupForDetail, setSelectedGroupForDetail] = useState<Group | null>(null);

    // The kind chips: projects and enterprises hold Beans; chat groups are the rest. Where enterprises
    // are in preview (the global node) no project or enterprise can exist, so those two chips would only ever be empty:
    // they are not offered, and one picked before the mode arrived reads as All.
    const enterprisesPreview = enterprisesMode === 'preview';
    const showEnterpriseChips = enterprisesOn(communityInfo?.features) && !enterprisesPreview;
    const groupCategoryFilter: GroupKind = !showEnterpriseChips && (pickedGroupCategory === 'projects' || pickedGroupCategory === 'enterprises') ? 'all' : pickedGroupCategory;
    const filter: 'all' | 'ongoing' | 'bounded' = groupCategoryFilter === 'projects' ? 'bounded' : groupCategoryFilter === 'enterprises' ? 'ongoing' : 'all';
    const showEnterprises = showEnterpriseChips && (groupCategoryFilter === 'all' || groupCategoryFilter === 'projects' || groupCategoryFilter === 'enterprises');
    const showChatGroups = groupCategoryFilter === 'all' || groupCategoryFilter === 'chat';

    // "＋ Start something": where focus goes back when the sheet, or a sheet it opened, closes.
    const startButtonRef = useRef<HTMLButtonElement>(null);
    // Start something dialog
    const [showStartSomething, setShowStartSomething] = useState(!!initialStart);
    useEffect(() => {
        if (!initialStart) return;
        setShowStartSomething(true);
        onStartOpened?.();
    }, [initialStart, onStartOpened]);
    const [showDecisionsSheet, setShowDecisionsSheet] = useState(false);
    const [showStartCommunity, setShowStartCommunity] = useState(false);

    // Propose / New Enterprise modal
    const [showNewModal, setShowNewModal] = useState(false);
    const [newTitle, setNewTitle] = useState('');
    const [newDescription, setNewDescription] = useState('');
    const [newLifecycle, setNewLifecycle] = useState<'' | 'ongoing' | 'bounded'>('bounded');
    // The goal as typed (Beans, in the member's language) and the deadline as the date field gives it (YYYY-MM-DD, a day on
    // the member's calendar): one rule with the phone, core project-form.ts.
    const [newGoal, setNewGoal] = useState('');
    const [newDeadline, setNewDeadline] = useState('');
    const [maxProjectDays, setMaxProjectDays] = useState(DEFAULT_PROJECT_EXPIRY_DAYS);
    const [newPhotos, setNewPhotos] = useState<string[]>([]);
    // A picked photo is being read or cropped; the form waits for it (handlePhotoUpload). Only the latest pick counts.
    const [preparingPhoto, setPreparingPhoto] = useState(false);
    const photoPick = useRef(0);
    const cropper = usePictureCrop();
    const [creating, setCreating] = useState(false);
    const [createError, setCreateError] = useState<string | null>(null);
    // The field a refusal is about, marked as the phone marks it (P39), and only while those words are the ones shown: the
    // node's answer or a photo's that replaces them marks no field.
    type FormField = 'title' | 'description' | 'goal' | 'deadline';
    const [refusedField, setRefusedField] = useState<{ field: FormField; words: string } | null>(null);
    const refuse = (words: string, field?: FormField) => {
        setCreateError(words);
        setRefusedField(field ? { field, words } : null);
    };
    const isBad = (field: FormField) => refusedField?.field === field && createError === refusedField.words;
    const fieldBorder = (field: FormField) => (isBad(field) ? 'border-red-500' : 'border-border-input dark:border-nature-700');
    // The days the date field offers: today to the community's limit, on the member's calendar.
    const deadlineDays = projectDeadlineDays(maxProjectDays);

    // The community's own limit for a deadline, read when the form is a project's (as the phone's sync reads it).
    useEffect(() => {
        if (!showNewModal || newLifecycle !== 'bounded') return;
        let cancelled = false;
        void getMaxProjectExpiryDays().then((days) => { if (!cancelled && days !== null) setMaxProjectDays(days); });
        return () => { cancelled = true; };
    }, [showNewModal, newLifecycle]);

    // Keyboard accessibility: Escape closes modal
    useEffect(() => {
        if (!showNewModal) return;
        const handleKeyDown = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                setShowNewModal(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showNewModal]);

    const readOpenPolls = async () => {
        try {
            const posts = await getMarketplacePosts({ type: 'poll', limit: POLL_COUNT_CAP });
            const blocked = new Set(getBlockedUsers());
            setPolls({
                count: openPollCount(posts.filter(p => !blocked.has(p.authorPublicKey))),
                more: posts.length >= POLL_COUNT_CAP,
            });
        } catch (e) {
            console.warn('[ProjectsPage] Failed to count the open polls:', e);
        }
    };

    const fetchEnterprises = async () => {
        // A read that fails answers null: the page keeps what it had and says so, never an empty list or a pool of 0.
        const missed = (what: string) => (e: unknown) => {
            console.warn(`[ProjectsPage] Failed to fetch ${what}:`, e);
            return null;
        };
        try {
            setLoading(true);
            // Enterprises and Decisions in preview (the global node) are Example Valley's: their lists, the reader's voice
            // credits and the pool the Decide tab spends are not asked (lib/features readsOwn). Elsewhere, as before.
            const [readsTreasuries, readsDecisions] = await Promise.all([readsOwn('enterprises'), readsOwn('decisions')]);
            const [tresData, decData, commonsData, membersData] = await Promise.all([
                readsTreasuries && getTreasuries ? getTreasuries().catch(missed('treasuries')) : { treasuries: [] },
                readsDecisions && getDecisions ? getDecisions().catch(missed('decisions')) : { decisions: [], myPoolVoting: null },
                readsDecisions && getCommonsBalance ? getCommonsBalance().catch(missed('the Commons pool')) : null,
                // null, not [], when the directory couldn't be read (the node busy with heavy lists answers 503): the
                // members list below keeps who it had, and the next fetch reads them again.
                // Read only once the node has said it reads whole (the effect below reads them when it says so).
                membersOnDemandRef.current !== false ? null : getAllMembers ? getAllMembers().catch(() => null) : null,
            ]);
            setTreasuriesFailed(!tresData);
            // Not waited for, and never a failure of the page: without it Decide just has no row to the polls.
            if (readsDecisions) void readOpenPolls();
            if (tresData) setTreasuries(tresData.treasuries || []);
            setDecisionsFailed(!decData);
            if (decData) {
                setDecisions(decData.decisions || []);
                setMyPoolVoting(decData.myPoolVoting ?? null);
                setNodeSaysCanPropose((decData as { canPropose?: boolean | null }).canPropose ?? null);
            }
            if (typeof commonsData?.balance_c === 'number') setCommonsBalance(commonsData.balance_c);
            if (Array.isArray(membersData)) {
                setAllMembersList((membersData as MemberSummary[]).map((m: MemberSummary) => ({ publicKey: m.publicKey, callsign: m.callsign, balance: (m as any).balance_c ?? 0 })));
            }
        } catch (err: unknown) {
            // Nothing was read (the features couldn't be asked): both lists say so, and keep what they had.
            console.warn('[ProjectsPage] Failed to fetch the Commons:', err);
            setTreasuriesFailed(true);
            setDecisionsFailed(true);
        } finally {
            setLoading(false);
        }
    };

    // The node's rule (a completed trade, or a node admin); earned credit only until the list has loaded.
    const canProposeDecision = nodeSaysCanPropose ?? (balanceInfo?.earnedCredit_c || 0) > 0;
    const hasOpenDecision = useMemo(() => {
        if (!identity?.publicKey) return false;
        return effectiveDecisions.some(d => d.authorPubkey === identity.publicKey && d.status === 'open');
    }, [effectiveDecisions, identity]);
    const openDecisionsCount = useMemo(() => {
        return effectiveDecisions.filter(d => d.status === 'open').length;
    }, [effectiveDecisions]);

    // True when the pick opens a dialog that takes focus itself (the showcase's decisions sheet); else the sheet gives focus
    // back to "＋ Start something".
    const handlePickStartRow = (key: StartRowKey): boolean => {
        setShowStartSomething(false);
        if (key === 'chat') {
            setShowCreateGroupModal(true);
        } else if (key === 'project') {
            setNewLifecycle('bounded');
            setShowNewModal(true);
            setCreateError(null);
        } else if (key === 'enterprise') {
            setNewLifecycle('ongoing');
            setShowNewModal(true);
            setCreateError(null);
        } else if (key === 'decision') {
            if (decisionsMode === 'preview') {
                setActiveSection('decide');
                setShowDecisionsSheet(true);
                return true;
            }
            if (!canProposeDecision) {
                alert(beansOn
                    ? t('You can propose a Decision once you have completed a trade.')
                    : t('Node admins propose here.'));
                return false;
            }
            if (hasOpenDecision) {
                alert(t('You already have an open decision (limit 1 open decision per author).'));
                return false;
            }
            setShowProposeDecision(true);
        } else if (key === 'poll') {
            onNavigate?.('marketplace', 'new-poll');
        } else if (key === 'event') {
            onNavigate?.('marketplace', 'new-event');
        }
        return false;
    };

    useEffect(() => {
        fetchEnterprises();
    }, [identity?.publicKey]);

    // The node has just said it reads whole: the list the fetch at open couldn't read yet, read once.
    useEffect(() => {
        if (membersOnDemand !== false) return;
        // Asked inside the promise, so a read that throws before it starts waits for the next fetch too.
        Promise.resolve().then(() => getAllMembers()).then((membersData) => {
            if (Array.isArray(membersData)) setAllMembersList(membersData.map((m: MemberSummary) => ({ publicKey: m.publicKey, callsign: m.callsign, balance: (m as any).balance_c ?? 0 })));
        }).catch(() => { /* the next fetch reads them again */ });
    }, [membersOnDemand]);

    // The viewer's balance (only earnedCredit, for proposing a Decision) is a member's alone. App learns
    // membership after mount, so this waits for it and a guest never asks the node.
    useEffect(() => {
        if (!canLoadBalance || !identity || !getBalance || !readsBalance) {
            if (isMember === false) setBalanceInfo(null);
            return;
        }
        let cancelled = false;
        getBalance(identity.publicKey).then(b => { if (!cancelled) setBalanceInfo(b); }).catch(() => {});
        return () => { cancelled = true; };
    }, [identity?.publicKey, canLoadBalance, readsBalance]);

    const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || !file.type.startsWith('image/')) return;
        // Its logo is the part of the photo the member chooses in the crop dialog, a square shown in a circle (512 px),
        // redrawn on a canvas, never the raw file: the camera's GPS and serial number stay on the device (G9a-3). The
        // photo is the last field before the button, so the form waits for it: sent sooner, the enterprise would be
        // created without the photo the member chose. Cancel there leaves the form as it was.
        const pick = ++photoPick.current;
        setPreparingPhoto(true);
        cropper.crop(file, AVATAR_PICTURE)
            .then((cropped) => {
                if (pick !== photoPick.current || !cropped) return;
                setNewPhotos([cropped]); // Single avatar
                setCreateError((shown) => (shown === t(PHOTO_WORDS.readError) ? null : shown));
            })
            .catch((err) => {
                console.warn('[ProjectsPage] Could not read the picked photo:', err);
                if (pick === photoPick.current) setCreateError(t(PHOTO_WORDS.readError));
            })
            .finally(() => {
                if (pick === photoPick.current) setPreparingPhoto(false);
            });
    };

    const submitNewEnterprise = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!identity || creating || preparingPhoto) return;
        if (!newLifecycle) {
            refuse(t('Choose a project or an enterprise first'));
            return;
        }
        if (!newTitle.trim()) {
            refuse(t('Title is required'), 'title');
            return;
        }
        if (!newDescription.trim()) {
            refuse(t('Purpose statement is required'), 'description');
            return;
        }
        // The goal to whole hundredths in the member's language and the deadline as a day on their calendar, by the
        // phone's rule (core project-form.ts): 2.50 Beans is 250, and 31 Dec is 31 Dec wherever they are.
        const goal = readProjectGoal(newGoal);
        if (newLifecycle === 'bounded' && !goal.ok) {
            refuse(goal.words ?? t('A project needs a goal in Beans'), 'goal');
            return;
        }
        const deadlineWhy = newLifecycle === 'bounded' && newDeadline ? projectDeadlineRefusal(newDeadline, maxProjectDays) : null;
        if (deadlineWhy) {
            refuse(deadlineWhy, 'deadline');
            return;
        }
        if (newPhotos.length < 1) {
            refuse(t('Choose a logo'));
            return;
        }

        const deadlineAt = newLifecycle === 'bounded' && newDeadline ? projectDeadlineAt(newDeadline) : null;

        setCreating(true);
        setCreateError(null);
        try {
            const res = await createEnterprise({
                name: newTitle.trim(),
                purpose: newDescription.trim(),
                description: newDescription.trim(),
                lifecycle: newLifecycle,
                // The goal typed in Beans, to whole hundredths by core's own reader (never a float times 100).
                goalAmount_c: newLifecycle === 'bounded' && goal.ok ? goal.value : null,
                deadlineAt,
                photos: newPhotos,
                avatar: newPhotos.length > 0 ? newPhotos[0] : undefined,
            });
            setShowNewModal(false);
            setNewTitle('');
            setNewDescription('');
            setNewGoal('');
            setNewDeadline('');
            setNewPhotos([]);
            // Yours is its own read (your groups, enterprises and projects): read again with the list, so the new one is
            // there at once, never "Nothing of yours yet" until something else reads it (owed web walk, 25 Dec 2026).
            if (newLifecycle === 'ongoing' && res?.publicKey && onOpenTreasury) {
                onOpenTreasury(res.publicKey);
                void fetchEnterprises();
                void fetchYours();
            } else {
                await Promise.all([fetchEnterprises(), fetchYours()]);
            }
        } catch (err: any) {
            setCreateError(err.message || t('Failed to propose enterprise'));
        } finally {
            setCreating(false);
        }
    };

    const fetchGroups = useCallback(async () => {
        setLoadingGroups(true);
        try {
            const list = await getGroups();
            setGroups(Array.isArray(list) ? list : []);
            setGroupsFailed(false);
        } catch (e: any) {
            // The groups it had stay; the Find list says the community couldn't be reached, never "No groups found".
            console.warn('[ProjectsPage] Failed to fetch groups:', e);
            setGroupsFailed(true);
        } finally {
            setLoadingGroups(false);
        }
    }, []);

    const fetchYours = useCallback(async () => {
        if (!identity?.publicKey || isMember === false) {
            setYourChats([]);
            setLoadingYourChats(false);
            setYourChatsError(null);
            return;
        }
        if (isMember === null) return;
        setLoadingYourChats(true);
        setYourChatsError(null);
        try {
            const res = await (getYourGroups ? getYourGroups() : Promise.resolve({ items: [] }));
            setYourChats(Array.isArray(res?.items) ? res.items : []);
        } catch (e: any) {
            console.warn('[ProjectsPage] Failed to fetch your-groups:', e);
            setYourChatsError(t('Could not load your groups.'));
        } finally {
            setLoadingYourChats(false);
        }
    }, [identity?.publicKey, isMember]);

    useEffect(() => {
        if (activeSection === 'groups') {
            fetchYours();
            fetchGroups();
        }
    }, [activeSection, fetchYours, fetchGroups]);

    const handleRetryYours = () => {
        setYourChatsError(null);
        fetchYours();
        fetchEnterprises();
        fetchGroups();
    };
    const retryFind = () => {
        void fetchEnterprises();
        void fetchGroups();
    };

    const { kept: yourKeptRows, groups: yourGroupRows } = useMemo(() => {
        if (!identity?.publicKey || isMember === false || isMember === null) return { kept: [], groups: [] };
        const rows = yoursRows(yourChats, treasuries, identity.publicKey, groups);
        // Enterprises (or Beans) off: no kept enterprises or projects, as on the phone (projects.tsx yourGroups).
        return enterprisesOn(communityInfo?.features) ? rows : { kept: [], groups: rows.groups };
    }, [yourChats, treasuries, identity?.publicKey, groups, isMember, communityInfo?.features]);

    const yourKeptPubkeys = useMemo(() => new Set(yourKeptRows.map(k => k.chat.id)), [yourKeptRows]);
    const yourGroupIds = useMemo(() => new Set(yourGroupRows.map(g => g.id)), [yourGroupRows]);

    const filteredGroups = useMemo(() => {
        return groups.filter(g => !yourGroupIds.has(g.id));
    }, [groups, yourGroupIds]);

    const filteredEnterprises = useMemo(() => {
        let list = treasuries.filter(t => !yourKeptPubkeys.has(t.publicKey));
        if (filter === 'ongoing') {
            list = list.filter(t => t.lifecycle !== 'bounded' && (!t.goalAmount_c || t.goalAmount_c <= 0));
        } else if (filter === 'bounded') {
            list = list.filter(t => t.lifecycle === 'bounded' || (t.goalAmount_c != null && t.goalAmount_c > 0));
        }
        return sortCommonsEnterprises(list);
    }, [treasuries, filter, yourKeptPubkeys]);

    // In preview the two tabs hold very different lengths (the sample's cards on Groups only): a switch starts the new tab
    // at its top, or Decide would open far above the screen. A local node keeps its place as before.
    const scrollContainerRef = useRef<HTMLDivElement>(null);
    const previewTabs = enterprisesMode === 'preview';
    useEffect(() => {
        const el = scrollContainerRef.current;
        if (!previewTabs || !el) return;
        if (typeof el.scrollTo === 'function') el.scrollTo({ top: 0 });
        else el.scrollTop = 0;
    }, [activeSection, previewTabs]);

    const headingInfo = commonsHeading(communityInfo?.features);
    const findHeadingLine = { text: findHeading(groupCategoryFilter, communityInfo?.features) };
    const emptyYoursLine = { text: yoursEmpty(communityInfo?.features) };
    // The pool card: the reader's balance read says it, else the pool read, else the node's own info; a dash while none has.
    const poolShown = balanceInfo?.commonsBalance_c ?? commonsBalance ?? communityInfo?.commonsBalance_c ?? null;
    // The Find list (P42): one empty card for the chip picked, core's, as on the phone. Only once both lists it draws
    // are read and empty; none where a read failed (ReadFailed says so).
    const findFailed = (showChatGroups && groupsFailed) || (showEnterprises && treasuriesFailed);
    const findLoading = (showChatGroups && loadingGroups) || (showEnterprises && loading);
    const findRows = (showChatGroups ? filteredGroups.length : 0) + (showEnterprises ? filteredEnterprises.length : 0);
    const findEmpty = !findFailed && !findLoading && findRows === 0 ? commonsFindEmpty(groupCategoryFilter, showEnterpriseChips) : null;

    return (
        <div ref={scrollContainerRef} className="flex flex-col h-full relative" style={{ overflowY: 'auto', overflowX: 'hidden', paddingBottom: 'var(--bottom-nav-offset)' }}>
            {/* Header — scrolls away with the list. Only the section switcher below stays pinned:
                on a 640px-tall phone at 1.3x text, a fully sticky header left ~29px for the list.
                No ground of its own, nor the two rows under it: the screen sits on the doodle wallpaper
                like Home and the Market (index.css "Doodle wallpaper"); the cards keep their fills. */}
            <header className="px-4 pt-4 pb-3 flex flex-col gap-3">
                {/* Narrow: the title and intro first, the button under them at full width (design §4.3; beside it, at 320 px with
                    1.3x text, the intro was squeezed into a column six lines deep). Side by side from `sm`. */}
                <div className="max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3" data-testid="commons-header">
                    <div className="min-w-0">
                        <h1 className="text-xl font-bold text-nature-950 dark:text-white tracking-tight flex items-center gap-2">
                            <span className="min-w-0 break-words">{t(headingInfo.title)}</span>
                        </h1>
                        <p className="text-nature-700 dark:text-nature-300 text-sm mt-0.5">{t(headingInfo.description)}</p>
                    </div>
                    {identity && (
                        <button
                            ref={startButtonRef}
                            onClick={() => setShowStartSomething(true)}
                            className="w-full sm:w-auto sm:max-w-[50%] shrink-0 break-words leading-tight bg-bp-cta-fill hover:bg-bp-cta-hover text-bp-cta-on px-4 py-2 rounded-xl font-bold text-sm shadow-md transition-all active:scale-95"
                        >
                            <span aria-hidden="true">＋ </span>{t('Start something')}
                        </button>
                    )}
                </div>

                {toolsHere && onNavigate && (
                    <div className="max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full min-w-0 rounded-xl border border-nature-200 dark:border-nature-800 bg-white dark:bg-nature-900">
                        <ToolRow icon="🛠️" title={t('Tools')} state={t('Things you can do on your own')} onClick={() => onNavigate('tools')} testId="commons-tools-row" />
                    </div>
                )}

                {/* Enterprises off here and the node shows previews: Example Valley's, under the strip; Groups below stay real.
                    Drawn only on the Groups tab (where the enterprise list lives on a local node), so Decide opens at its own content. */}
                {enterprisesMode === 'preview' && activeSection === 'groups' && (
                    <div className="max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full bg-white dark:bg-nature-900 rounded-2xl p-3">
                        <CommonsPreview enterprises={true} onOpenEnterprise={onOpenTreasury} onNearYou={onNavigate ? () => onNavigate('home') : undefined} onGuide={onNavigate ? (slug) => onNavigate('guide', slug) : undefined} />
                    </div>
                )}
                {/* Commons Pool & Available Governance Credits */}
                {(enterprisesMode !== 'preview' || showsOwnVoiceCredits) && (
                <div className="max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full grid grid-cols-2 gap-3 pt-1">
                    {enterprisesMode !== 'preview' && (
                        <div className={`bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-3 ${!showsOwnVoiceCredits ? 'col-span-2' : ''}`}>
                            <div className="text-[10px] font-bold uppercase tracking-wider text-nature-600 dark:text-nature-300">
                                {t('Commons Pool')}
                            </div>
                            <div className="text-base sm:text-lg font-black text-nature-950 dark:text-white mt-1 truncate" data-testid="commons-pool-figure">
                                {poolShown === null ? '—' : `${formatHundredths(poolShown)} 🫘`}
                            </div>
                        </div>
                    )}
                    {showsOwnVoiceCredits && (
                        <div className={`bg-white dark:bg-nature-900 border border-nature-200 dark:border-nature-800 rounded-xl p-3 ${enterprisesMode === 'preview' ? 'col-span-2' : ''}`} data-testid="voice-credits-card">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-nature-600 dark:text-nature-300">
                                {t('Voice credits')}
                            </div>
                            {/* While the line loads, a grey bar: never a first guess at the figure or the words. */}
                            {loading && !myPoolVoting ? (
                                <div data-testid="voice-credits-loading" aria-hidden="true" className="mt-1.5 space-y-1.5 animate-pulse">
                                    <div className="h-4 w-12 rounded bg-nature-200 dark:bg-nature-800" />
                                    <div className="h-3 w-full rounded bg-nature-200 dark:bg-nature-800" />
                                </div>
                            ) : (
                            <>
                            <div className="text-base sm:text-lg font-black text-nature-950 dark:text-white mt-1 truncate">
                                {/* Not known when the Decisions read failed: a dash, never 0 (B4). */}
                                {decisionsFailed && !myPoolVoting ? '—' : Math.floor(myPoolVoting?.voiceCredits ?? 0)}
                            </div>
                            <div className="text-[10px] text-nature-600 dark:text-nature-300 mt-0.5 leading-snug">
                                {myPoolVoting && !myPoolVoting.hasCompletedTrade
                                    ? t('For money votes · opens after your first completed trade')
                                    : t('For money votes · from completed trades · N votes cost N×N')}
                            </div>
                            </>
                            )}
                        </div>
                    )}
                </div>
                )}
            </header>

            {/* Section Switcher: Decide vs Groups — the one sticky row, where Decide is available (live or preview). */}
            {hasDecide && (
            <div className="sticky top-0 z-40 px-4 py-2 bg-bg-primary" data-testid="commons-section-tabs">
                {/* Emoji over label below `sm`: side by side, the three tabs need ~400px and pushed
                    Groups off a 320px screen at 1.3x text. */}
                <div className="max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full flex gap-2 rounded-xl dark:gap-0 dark:bg-nature-950 dark:p-1 dark:border dark:border-nature-800">
                    {SECTION_TABS.map(tab => (
                        <button
                            key={tab.key}
                            onClick={() => setActiveSection(tab.key)}
                            className={`flex-1 min-w-0 py-1.5 px-1 sm:py-2 sm:px-3 rounded-xl dark:rounded-lg border dark:border-0 text-xs sm:text-sm font-bold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-2 transition-colors ${
                                activeSection === tab.key
                                    ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink border-bp-commit-fill shadow-sm dark:bg-nature-800 dark:text-white'
                                    : 'bg-bg-card border-border-primary text-text-secondary hover:text-text-primary dark:bg-transparent dark:text-text-muted dark:hover:text-white'
                            }`}
                        >
                            <span className="flex items-center gap-1">
                                <span>{tab.emoji}</span>
                                {tab.key === 'decide' && openDecisionsCount > 0 && (
                                    <span className="bg-bp-accent-fill text-bp-accent-on text-xs px-1.5 sm:px-2 py-0.5 rounded-full font-bold leading-none">
                                        {openDecisionsCount}
                                    </span>
                                )}
                            </span>
                            <span className="leading-tight">{t(tab.label)}</span>
                        </button>
                    ))}
                </div>
            </div>
            )}

            {activeSection === 'decide' ? (
                <div className="p-4 max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full">
                    <DecideSection
                        decisions={effectiveDecisions}
                        myPoolVoting={effectiveMyPoolVoting}
                        identity={identity}
                        // Only a removal ballot whose node sent no pool reads this; every node sends commonsPool_c with it
                        // (decisions-engine removalBalanceParams).
                        commonsBalance={effectiveCommonsBalance ?? 0}
                        onRefresh={fetchEnterprises}
                        readFailed={decisionsMode !== 'preview' && decisionsFailed}
                        onOpenPropose={() => {
                            if (!canProposeDecision) {
                                alert(beansOn
                                    ? t('You can propose a Decision once you have completed a trade.')
                                    : t('Node admins propose here.'));
                                return;
                            }
                            if (hasOpenDecision) {
                                alert(t('You already have an open decision (limit 1 open decision per author).'));
                                return;
                            }
                            setShowProposeDecision(true);
                        }}
                        canPropose={canProposeDecision}
                        hasOpenDecision={hasOpenDecision}
                        activeView={activeDecideView}
                        onChangeView={setActiveDecideView}
                        preview={decisionsMode === 'preview'}
                        polls={decisionsMode === 'preview' || !onNavigate ? null : polls}
                        onOpenPolls={() => onNavigate?.(...POLLS_DOOR)}
                        onNearYou={onNavigate ? () => onNavigate('home') : undefined}
                        onGuide={onNavigate ? (slug) => onNavigate('guide', slug) : undefined}
                    />
                </div>
            ) : (
                <>
                {/* Block 1: Yours */}
                <div className="p-4 max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full" data-testid="commons-yours">
                    <h2 className="text-xs font-black uppercase tracking-wider text-text-muted mb-3">
                        {t('Yours')}
                    </h2>
                    {yourChatsError ? (
                        <div className="py-6 text-center text-sm text-text-muted space-y-2">
                            <p role="alert">{yourChatsError}</p>
                            <button
                                type="button"
                                onClick={handleRetryYours}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline min-h-[44px] min-w-[44px]"
                            >
                                {t('Retry')}
                            </button>
                        </div>
                    ) : loadingYourChats || yourChats === null ? (
                        <div className="py-8 text-center text-sm text-text-muted" role="status">
                            {t('Loading groups...')}
                        </div>
                    ) : yourKeptRows.length > 0 || yourGroupRows.length > 0 ? (
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
                            {yourKeptRows.map(item => {
                                const e = item.chat;
                                const summary = item.summary;
                                const isProject = e.lifecycle === 'bounded' || summary?.lifecycle === 'bounded' || (summary?.goalAmount_c != null && summary.goalAmount_c > 0);
                                const isLead = e.role === 'lead' || summary?.keepers?.some(k => !k.suspended && (k.publicKey || k.pubkey) === identity?.publicKey && k.role === 'lead');
                                const roleWord = isProject
                                    ? (isLead ? t('Leader', undefined, 'project role') : t('Collaborator', undefined, 'project role'))
                                    : (isLead ? t('Lead keeper', undefined, 'enterprise role') : t('Keeper', undefined, 'enterprise role'));
                                const kindWord = isProject ? t('Project') : t('Enterprise');
                                const resolvedAvatar = resolveAvatarUrl(e.avatarUrl || summary?.avatar || summary?.avatarUrl);
                                const isFunded = isProject && summary?.goalAmount_c != null && summary.goalAmount_c > 0 && (summary.currentAmount_c ?? summary.balance_c ?? 0) >= summary.goalAmount_c;
                                // Core's line (enterpriseRowLine), the same as the phone's: a zero balance is not written on it.
                                const line2 = summary ? enterpriseRowLine(summary) : null;

                                const cardBadges: string[] = [];
                                if (summary?.paused) cardBadges.push(t('PAUSED'));
                                else if (summary?.status === 'winding_up') cardBadges.push(t('WINDING UP'));
                                else if (summary?.status === 'completed' || summary?.status === 'closed') cardBadges.push(t('CLOSED'));
                                if (isFunded) cardBadges.push(t('FUNDED'));
                                cardBadges.push(kindWord);
                                cardBadges.push(roleWord);
                                const cardAriaLabel = [e.name, ...cardBadges].filter(Boolean).join(', ');

                                return (
                                    <div
                                        key={e.id}
                                        role="button"
                                        tabIndex={0}
                                        aria-label={cardAriaLabel}
                                        onClick={() => onOpenTreasury?.(e.id)}
                                        onKeyDown={(ev) => {
                                            if (ev.target !== ev.currentTarget) return;
                                            if (ev.key === 'Enter' || ev.key === ' ') {
                                                ev.preventDefault();
                                                onOpenTreasury?.(e.id);
                                            }
                                        }}
                                        className="p-4 bg-white dark:bg-nature-950/70 hover:bg-oat-50 dark:hover:bg-nature-900/80 border border-nature-200 dark:border-nature-800 rounded-2xl cursor-pointer transition-all space-y-3 flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    >
                                        <div>
                                            <div className="flex items-start gap-3">
                                                <div className="w-11 h-11 rounded-xl bg-nature-100 dark:bg-nature-800 flex items-center justify-center shrink-0 overflow-hidden text-xl">
                                                    {resolvedAvatar ? (
                                                        <img src={resolvedAvatar} alt="" className="w-full h-full object-cover" />
                                                    ) : (
                                                        <span>{e.badge || (isProject ? '🎯' : '🥖')}</span>
                                                    )}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <h4 className="font-extrabold text-base text-nature-950 dark:text-white break-words line-clamp-2">{e.name}</h4>
                                                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                                        {summary?.paused ? (
                                                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-bp-chip-warn-tint text-bp-chip-warn-ink border border-transparent">
                                                                {t('⏸️ PAUSED')}
                                                            </span>
                                                        ) : summary?.status === 'winding_up' ? (
                                                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-bp-chip-danger-tint text-bp-chip-danger-ink border border-transparent">
                                                                {t('⏳ WINDING UP')}
                                                            </span>
                                                        ) : summary?.status === 'completed' || summary?.status === 'closed' ? (
                                                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-bp-chip-quiet-tint text-bp-chip-quiet-ink border border-transparent">
                                                                {t('CLOSED')}
                                                            </span>
                                                        ) : null}
                                                        {isFunded && (
                                                            <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-bp-chip-ok-tint text-bp-chip-ok-ink border border-transparent">
                                                                {t('🎉 FUNDED')}
                                                            </span>
                                                        )}
                                                        <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-bp-chip-quiet-tint text-bp-chip-quiet-ink">
                                                            {kindWord}
                                                        </span>
                                                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                                                            isLead ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink' : 'bg-bp-chip-quiet-tint text-bp-chip-quiet-ink'
                                                        }`}>
                                                            {roleWord}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                            {line2 && (
                                                <div className="text-xs text-text-muted mt-2">
                                                    {line2}
                                                </div>
                                            )}
                                        </div>
                                        <div className="flex justify-end pt-2 border-t border-nature-100 dark:border-nature-900">
                                            <button
                                                type="button"
                                                aria-label={t('Manage {name}', { name: e.name })}
                                                onClick={(ev) => {
                                                    ev.stopPropagation();
                                                    onOpenTreasury?.(e.id, 'manage');
                                                }}
                                                onKeyDown={(ev) => {
                                                    ev.stopPropagation();
                                                }}
                                                className="text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:underline min-h-[44px] min-w-[44px] flex items-center justify-center"
                                            >
                                                {t('Manage ›')}
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                            {yourGroupRows.map(g => {
                                const fullGroup = groups.find(item => item.id === g.id);
                                const category = g.category || fullGroup?.category;
                                const memberCount = fullGroup?.memberCount;
                                const description = fullGroup?.description;
                                const joinPolicy = g.joinPolicy || fullGroup?.joinPolicy;
                                const role = g.role || fullGroup?.viewerRole;

                                return (
                                    <div
                                        key={g.id}
                                        role="button"
                                        tabIndex={0}
                                        aria-label={[groupNameShown({ name: g.name, kind: g.groupKind }), role ? named(ROLE_WORDS, role, role) : null, t('Open chat →')].filter(Boolean).join(', ')}
                                        onClick={() => {
                                            if (onNavigate) onNavigate('messages', g.id);
                                            else setSelectedGroupForDetail(fullGroup || {
                                                id: g.id,
                                                name: g.name,
                                                category: (category as any) || 'general',
                                                joinPolicy: (joinPolicy as any) || 'open',
                                                memberCount: memberCount || 1,
                                                description: description || '',
                                                viewerRole: role as any,
                                                viewerStatus: 'active',
                                                createdAt: g.lastActivityAt || new Date().toISOString(),
                                                createdBy: '',
                                                slug: g.id,
                                            });
                                        }}
                                        onKeyDown={(ev) => {
                                            if (ev.key === 'Enter' || ev.key === ' ') {
                                                ev.preventDefault();
                                                if (onNavigate) onNavigate('messages', g.id);
                                                else setSelectedGroupForDetail(fullGroup || {
                                                    id: g.id,
                                                    name: g.name,
                                                    category: (category as any) || 'general',
                                                    joinPolicy: (joinPolicy as any) || 'open',
                                                    memberCount: memberCount || 1,
                                                    description: description || '',
                                                    viewerRole: role as any,
                                                    viewerStatus: 'active',
                                                    createdAt: g.lastActivityAt || new Date().toISOString(),
                                                    createdBy: '',
                                                    slug: g.id,
                                                });
                                            }
                                        }}
                                        className="p-4 bg-white dark:bg-nature-950/70 hover:bg-oat-50 dark:hover:bg-nature-900/80 border border-nature-200 dark:border-nature-800 rounded-2xl cursor-pointer transition-all space-y-3 flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                    >
                                        <div>
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0 flex-1">
                                                    <h4 className="font-extrabold text-base text-nature-950 dark:text-white break-words line-clamp-2">{groupNameShown({ name: g.name, kind: (g as { groupKind?: string; kind?: string }).groupKind ?? (g as { kind?: string }).kind })}</h4>
                                                    <div className="flex items-center gap-2 mt-1">
                                                        {category && (
                                                            <span className="text-[11px] font-bold text-text-muted capitalize">
                                                                🏷️ {named(CATEGORY_WORDS, category, category.replace(/_/g, ' '))}
                                                            </span>
                                                        )}
                                                        {memberCount != null && (
                                                            <>
                                                                <span className="text-text-muted">•</span>
                                                                <span className="text-[11px] text-text-muted">
                                                                    {tn(memberCount, '{n} member', '{n} members')}
                                                                </span>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                                {role && (
                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                                                        role === 'convenor'
                                                            ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'
                                                            : 'bg-bp-chip-quiet-tint text-bp-chip-quiet-ink'
                                                    }`}>
                                                        {named(ROLE_WORDS, role, role)}
                                                    </span>
                                                )}
                                            </div>
                                            {description && (
                                                <p className="text-xs text-nature-700 dark:text-nature-300 line-clamp-2 leading-relaxed mt-2">
                                                    {description}
                                                </p>
                                            )}
                                        </div>
                                        <div className="flex items-center justify-between pt-1 border-t border-nature-100 dark:border-nature-900 text-[11px] text-text-muted">
                                            <span>{t('Join: {policy}', { policy: named(JOIN_POLICY_WORDS, joinPolicy || '', joinPolicy?.replace(/_/g, ' ') || '') })}</span>
                                            <span className="text-emerald-700 dark:text-emerald-500 font-bold hover:underline">{t('Open chat →')}</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <p className="text-sm text-text-muted">
                            {t(emptyYoursLine.text)}
                        </p>
                    )}
                </div>

                {/* Block 2: Find heading */}
                <div className="px-4 pt-2 max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full">
                    <h2 className="text-sm font-black uppercase tracking-wider text-nature-700 dark:text-nature-300">
                        {t(findHeadingLine.text)}
                    </h2>
                </div>

                {/* Block 3: Filters / Chips */}
                <div className="px-4 pb-3 empty:hidden" data-testid="commons-filters">
                    <div className="max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full flex items-center justify-between gap-2 pt-1">
                        <div className="min-w-0 flex gap-2 overflow-x-auto py-1 scrollbar-none" data-testid="group-filter-chips">
                            {GROUP_CHIPS.filter(option => showEnterpriseChips || (option.key !== 'projects' && option.key !== 'enterprises')).map(option => (
                                <button
                                    key={option.key}
                                    type="button"
                                    aria-pressed={groupCategoryFilter === option.key}
                                    onClick={() => setGroupCategoryFilter(option.key)}
                                    className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                                        groupCategoryFilter === option.key
                                            ? 'bg-bp-commit-fill text-bp-commit-on shadow-sm'
                                            : 'bg-bp-chip-quiet-tint text-bp-chip-quiet-ink hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-white'
                                    }`}
                                >
                                    {t(option.label)}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {findFailed && (
                    <div className="px-4 pt-2 max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full">
                        <ReadFailed onRetry={retryFind} testId="commons-find-failed" />
                    </div>
                )}

                {showChatGroups && (
                <div className="p-4 max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full space-y-4 empty:hidden" data-testid="commons-chat-groups">

                    {loadingGroups ? (
                        <div className="py-12 text-center text-sm text-text-muted">{t('Loading groups...')}</div>
                    ) : filteredGroups.length === 0 ? null
                    : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            {filteredGroups.map(g => (
                                <div
                                    key={g.id}
                                    role="button"
                                    tabIndex={0}
                                    aria-label={t('View details for group {name}', { name: groupNameShown(g) })}
                                    onClick={() => setSelectedGroupForDetail(g)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            setSelectedGroupForDetail(g);
                                        }
                                    }}
                                    className="p-4 bg-white dark:bg-nature-950/70 hover:bg-oat-50 dark:hover:bg-nature-900/80 border border-nature-200 dark:border-nature-800 hover:border-nature-300 dark:hover:border-nature-700 rounded-2xl cursor-pointer transition-all space-y-3 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex items-center gap-3 min-w-0 flex-1">
                                            <img
                                                src={resolveAvatarUrl(g.avatarUrl) || resolveAvatarUrl(bundledGroupEmblem(g.category)) || ''}
                                                alt=""
                                                className="w-10 h-10 rounded-full object-cover shrink-0 border border-nature-200 dark:border-nature-800"
                                            />
                                            <div className="min-w-0 flex-1">
                                                <h4 className="font-extrabold text-base text-nature-950 dark:text-white break-words line-clamp-2">{groupNameShown({ name: g.name, kind: (g as { groupKind?: string; kind?: string }).groupKind ?? (g as { kind?: string }).kind })}</h4>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <span className="text-[11px] font-bold text-text-muted capitalize">
                                                        🏷️ {named(CATEGORY_WORDS, g.category, g.category.replace(/_/g, ' '))}
                                                    </span>
                                                    <span className="text-text-muted">•</span>
                                                    <span className="text-[11px] text-text-muted">
                                                        {tn(g.memberCount || 0, '{n} member', '{n} members')}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                        {g.viewerStatus === 'invited' ? (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-bp-chip-ok-tint text-bp-chip-ok-ink">
                                                {t('INVITED')}
                                            </span>
                                        ) : g.viewerStatus === 'pending_approval' ? (
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-bp-chip-warn-tint text-bp-chip-warn-ink">
                                                {t('Pending', undefined, 'join request')}
                                            </span>
                                        ) : g.viewerRole ? (
                                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
                                                g.viewerRole === 'convenor'
                                                    ? 'bg-bp-chip-ok-tint text-bp-chip-ok-ink'
                                                    : 'bg-bp-chip-quiet-tint text-bp-chip-quiet-ink'
                                            }`}>
                                                {named(ROLE_WORDS, g.viewerRole, g.viewerRole)}
                                            </span>
                                        ) : null}
                                    </div>

                                    {g.description && (
                                        <p className="text-xs text-nature-700 dark:text-nature-300 line-clamp-2 leading-relaxed">
                                            {g.description}
                                        </p>
                                    )}

                                    <div className="flex items-center justify-between pt-1 border-t border-nature-100 dark:border-nature-900 text-[11px] text-text-muted">
                                        <span>{t('Join: {policy}', { policy: named(JOIN_POLICY_WORDS, g.joinPolicy, g.joinPolicy.replace(/_/g, ' ')) })}</span>
                                        <span className="text-emerald-700 dark:text-emerald-500 font-bold hover:underline">{t('View Details →')}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                )}
                {!showEnterprises ? null : loading ? (
                <div className="p-8 text-center text-text-muted dark:text-nature-500">{t('Loading enterprises…')}</div>
                ) : filteredEnterprises.length === 0 ? null
                : (
                    <div className="p-4 max-w-lg sm:max-w-2xl lg:max-w-4xl xl:max-w-7xl mx-auto w-full grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
                        {filteredEnterprises.map(t => <EnterpriseCard key={t.publicKey} treasury={t} onOpen={onOpenTreasury} />)}
                </div>
                )}
                {findEmpty && (
                    <div className="p-4 max-w-md mx-auto w-full" data-testid="commons-find-empty">
                        <div className="text-center py-10 px-4 bg-white dark:bg-nature-950/40 rounded-2xl border border-nature-200 dark:border-nature-800/80">
                            <p className="text-4xl mb-3" aria-hidden="true">{findEmpty.action === 'enterprise' ? '🏛️' : findEmpty.action === 'project' ? '🌱' : '👥'}</p>
                            <h3 className="text-base font-bold text-nature-950 dark:text-white mb-1">{t(findEmpty.title)}</h3>
                            <p className="text-sm text-text-muted mb-4">{t(findEmpty.desc)}</p>
                            {findEmpty.action === 'group' && (
                                <button
                                    type="button"
                                    onClick={() => setShowCreateGroupModal(true)}
                                    className="px-4 py-2 rounded-xl bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on text-xs font-bold transition-colors"
                                >
                                    {t('Start a group')}
                                </button>
                            )}
                            {identity && (findEmpty.action === 'project' || findEmpty.action === 'enterprise') && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setNewLifecycle(findEmpty.action === 'enterprise' ? 'ongoing' : 'bounded');
                                        setShowNewModal(true);
                                        setCreateError(null);
                                    }}
                                    className="bg-bp-sage-fill hover:bg-bp-sage-hover text-bp-sage-on px-5 py-2.5 rounded-xl font-bold text-sm shadow-md"
                                >
                                    {findEmpty.action === 'enterprise' ? t('Start an enterprise') : t('Start a project')}
                                </button>
                            )}
                        </div>
                    </div>
                )}
                </>
            )}

            {/* Propose Enterprise / Project Modal */}
            {showNewModal && (
                <div
                    className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                    onClick={() => setShowNewModal(false)}
                    style={{ overflowY: 'auto', paddingBottom: 'calc(var(--bottom-nav-offset) + 2rem)' }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="propose-modal-title"
                        onClick={(e) => e.stopPropagation()}
                        className="bg-white dark:bg-nature-900 border border-border-primary rounded-2xl p-6 w-full max-w-lg shadow-xl space-y-4 animate-in zoom-in-95 duration-200 text-text-primary dark:text-white max-h-[90vh] overflow-y-auto"
                        style={{ paddingBottom: 'calc(var(--bottom-nav-offset) + 1.5rem)' }}
                    >
                        <div className="flex justify-between items-center">
                            <h2 id="propose-modal-title" className="text-lg font-black text-text-primary dark:text-white">
                                {newLifecycle === 'bounded'
                                    ? t('Start a project')
                                    : newLifecycle === 'ongoing'
                                    ? t('Start an enterprise')
                                    : t('Start a project or an enterprise')}
                            </h2>
                            <button
                                type="button"
                                aria-label={t('Close dialog')}
                                onClick={() => setShowNewModal(false)}
                                className="text-text-muted hover:text-text-primary dark:hover:text-white text-lg font-bold min-w-[44px] min-h-[44px] flex items-center justify-center -mr-2"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={submitNewEnterprise} className="space-y-4">
                            {/* Lifecycle choice: Bounded Project vs Ongoing Enterprise */}
                            <div>
                                <label className="block text-xs font-bold text-text-muted uppercase tracking-wider mb-2">
                                    {t('WHAT IS IT?')}
                                </label>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        aria-pressed={newLifecycle === 'bounded'}
                                        onClick={() => setNewLifecycle('bounded')}
                                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all text-left flex flex-col gap-0.5 ${
                                            newLifecycle === 'bounded'
                                                ? 'bg-bp-chip-ok-tint border-bp-commit-fill text-bp-chip-ok-ink dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-300'
                                                : 'bg-bg-card border-border-input text-text-muted dark:text-nature-300 hover:text-text-primary dark:bg-nature-800/60 dark:border-nature-700 dark:hover:text-white'
                                        }`}
                                    >
                                        <span>{t('🌱 Project')}</span>
                                        <span className="text-[10px] font-normal">{t('A leader, a goal, an end date')}</span>
                                    </button>
                                    <button
                                        type="button"
                                        aria-pressed={newLifecycle === 'ongoing'}
                                        onClick={() => setNewLifecycle('ongoing')}
                                        className={`py-2 px-3 rounded-xl border text-xs font-bold transition-all text-left flex flex-col gap-0.5 ${
                                            newLifecycle === 'ongoing'
                                                ? 'bg-bp-chip-ok-tint border-bp-commit-fill text-bp-chip-ok-ink dark:bg-emerald-950/60 dark:border-emerald-500 dark:text-emerald-300'
                                                : 'bg-bg-card border-border-input text-text-muted dark:text-nature-300 hover:text-text-primary dark:bg-nature-800/60 dark:border-nature-700 dark:hover:text-white'
                                        }`}
                                    >
                                        <span>{t('🏛️ Enterprise')}</span>
                                        <span className="text-[10px] font-normal">{t('Keepers; it keeps going')}</span>
                                    </button>
                                </div>
                            </div>

                            {/* Title */}
                            <div>
                                <label className="block text-xs font-bold text-text-muted uppercase tracking-wider mb-1">
                                    {t('Name / Title')}
                                </label>
                                <input
                                    type="text"
                                    required
                                    placeholder={t('e.g. Community Tool Shed or Shade House')}
                                    value={newTitle}
                                    onChange={(e) => setNewTitle(e.target.value)}
                                    aria-invalid={isBad('title') || undefined}
                                    className={`w-full bg-white dark:bg-nature-800 placeholder-text-muted dark:placeholder-gray-400 border ${fieldBorder('title')} rounded-xl px-3 py-2 text-sm text-text-primary dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500`}
                                />
                            </div>

                            {/* Purpose Statement (required per docs §2.1) */}
                            <div>
                                <label className="block text-xs font-bold text-text-muted uppercase tracking-wider mb-1">
                                    {t('Purpose Statement')} <span className="text-bp-ink-success">*</span>
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    placeholder={t("State clearly what this enterprise exists to do (e.g. 'We build and maintain a communal shade house by November')")}
                                    value={newDescription}
                                    onChange={(e) => setNewDescription(e.target.value)}
                                    aria-invalid={isBad('description') || undefined}
                                    className={`w-full bg-white dark:bg-nature-800 placeholder-text-muted dark:placeholder-gray-400 border ${fieldBorder('description')} rounded-xl px-3 py-2 text-sm text-text-primary dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500`}
                                />
                            </div>

                            {/* Bounded Project Fields: Goal & Deadline */}
                            {newLifecycle === 'bounded' && (
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label htmlFor="propose-goal" className="block text-xs font-bold text-text-muted uppercase tracking-wider mb-1">
                                            {t('Goal Amount (🫘 Beans)')}
                                        </label>
                                        {/* Text, not a number box: a number box's step refused 2.50 and reads only the browser's
                                            decimal mark. Read to whole hundredths in the member's language on Start (P40). */}
                                        <input
                                            id="propose-goal"
                                            type="text"
                                            inputMode="decimal"
                                            autoComplete="off"
                                            required
                                            maxLength={PROJECT_GOAL_MAX_CHARS}
                                            placeholder={t('e.g. {amount}', { amount: 500 })}
                                            value={newGoal}
                                            onChange={(e) => setNewGoal(e.target.value)}
                                            aria-invalid={isBad('goal') || undefined}
                                            className={`w-full bg-white dark:bg-nature-800 placeholder-text-muted dark:placeholder-gray-400 border ${fieldBorder('goal')} rounded-xl px-3 py-2 text-sm text-text-primary dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500`}
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="propose-deadline" className="block text-xs font-bold text-text-muted uppercase tracking-wider mb-1">
                                            {t('Deadline (Optional)')}
                                        </label>
                                        {/* A day on the member's calendar, today to the community's limit, as the phone's picker
                                            offers it; sent as the start of that day where they are (S13, P40). */}
                                        <input
                                            id="propose-deadline"
                                            type="date"
                                            min={deadlineDays.first}
                                            max={deadlineDays.last}
                                            value={newDeadline}
                                            onChange={(e) => setNewDeadline(e.target.value)}
                                            aria-invalid={isBad('deadline') || undefined}
                                            className={`w-full bg-white dark:bg-nature-800 placeholder-text-muted dark:placeholder-gray-400 border ${fieldBorder('deadline')} rounded-xl px-3 py-2 text-sm text-text-primary dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500`}
                                        />
                                    </div>
                                </div>
                            )}

                            {/* Its logo, the one picture made with it (its avatar). Its banner is its shop's photo (Marty, 24 Oct 2026:
                                "avatar and cover photo are different"): an enterprise is offered it right after Start, so only an
                                enterprise's form says so; a project's is still chosen later in Manage. */}
                            <div>
                                <label htmlFor="propose-logo" className="block text-xs font-bold text-text-muted uppercase tracking-wider mb-1">
                                    {t('LOGO')}
                                </label>
                                {newLifecycle === 'ongoing' && (
                                    <p className="m-0 mb-1 text-xs text-text-muted">{t('You can add a banner photo next.')}</p>
                                )}
                                {/* With a logo chosen, no "Choose File · No file chosen" above it (owed web walk, 25 Dec 2026): Remove
                                    photo brings the box back, and a preset below still changes it. */}
                                <input
                                    id="propose-logo"
                                    type="file"
                                    accept="image/*"
                                    onChange={handlePhotoUpload}
                                    hidden={newPhotos.length > 0}
                                    className="bg-transparent text-xs text-text-muted file:mr-3 file:py-1.5 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-bp-chip-quiet-tint file:text-text-secondary dark:file:bg-nature-800 hover:file:bg-nature-200 dark:hover:file:bg-nature-700 cursor-pointer"
                                />
                                {newPhotos.length > 0 && (
                                    <div className="mt-2 flex items-center gap-2">
                                        <img src={resolveAvatarUrl(newPhotos[0]) || ''} alt={t('Preview')} className="w-12 h-12 rounded-full object-cover border border-border-primary dark:border-nature-700" />
                                        <button
                                            type="button"
                                            onClick={() => setNewPhotos([])}
                                            className="text-xs text-bp-ink-danger hover:underline"
                                        >
                                            {t('Remove photo')}
                                        </button>
                                    </div>
                                )}
                                <AvatarPresetPicker
                                    selected={newPhotos[0]}
                                    headingClassName="text-text-muted dark:text-nature-400"
                                    onSelect={(uri) => {
                                        // A photo still being read must not land over the preset chosen after it, nor open its crop.
                                        photoPick.current++;
                                        cropper.cancel();
                                        setPreparingPhoto(false);
                                        setNewPhotos([uri]);
                                    }}
                                />
                                {cropper.dialog}
                            </div>

                            {/* Why the tap did nothing, or the community's answer to it ("Couldn't reach your community…" when the
                                request failed: lib/no-answer.ts), in one line right above the button, where the member is: at the
                                form's top, at 320 px it was out of sight (owed web walk, 25 Dec 2026). */}
                            {createError && (
                                <div role="alert" data-testid="create-error" className="p-3 bg-bp-chip-danger-tint border border-transparent text-bp-chip-danger-ink dark:bg-red-950/40 dark:border-red-800 dark:text-red-300 rounded-xl text-xs font-semibold break-words">
                                    {createError}
                                </div>
                            )}

                            <div className="flex gap-3 pt-3">
                                <button
                                    type="button"
                                    onClick={() => setShowNewModal(false)}
                                    className="flex-1 py-2.5 rounded-xl border border-border-input dark:border-nature-700 text-text-secondary dark:text-nature-300 font-bold text-sm hover:bg-nature-100 dark:hover:bg-nature-800"
                                >
                                    {t('Cancel')}
                                </button>
                                <button
                                    type="submit"
                                    disabled={creating || preparingPhoto || !newLifecycle || newPhotos.length < 1}
                                    className="flex-1 py-2.5 rounded-xl bg-bp-commit-fill hover:bg-bp-commit-hover text-bp-commit-on font-bold text-sm disabled:opacity-50"
                                >
                                    {creating
                                        ? t('Submitting…')
                                        : preparingPhoto
                                        ? t('Preparing photo…')
                                        : !newLifecycle
                                        ? t('Choose a project or an enterprise first')
                                        : newPhotos.length < 1
                                        ? t('Choose a logo')
                                        : newLifecycle === 'bounded'
                                        ? t('Start the project 🌱')
                                        : t('Start the enterprise 🏛️')}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {votes && (
                <ProposeDecisionModal
                    isOpen={showProposeDecision}
                    onClose={() => setShowProposeDecision(false)}
                    onCreated={fetchEnterprises}
                    identity={identity}
                    commonsBalance={commonsBalance}
                    treasuries={treasuries}
                    members={allMembersList}
                />
            )}

            <CreateGroupModal
                isOpen={showCreateGroupModal}
                onClose={() => setShowCreateGroupModal(false)}
                onCreated={() => fetchGroups()}
                onStartWithBeans={!beansOn ? undefined : () => {
                    setShowCreateGroupModal(false);
                    setNewLifecycle('');
                    setShowNewModal(true);
                    setCreateError(null);
                }}
            />

            <StartSomethingDialog
                isOpen={showStartSomething}
                onClose={() => setShowStartSomething(false)}
                onPick={handlePickStartRow}
                features={{ beans: beansOn, enterprises: enterprisesMode === 'live' || (modesUnknown && beansOn), decisions: votes }}
                canPropose={canProposeDecision}
                decisionsPreview={decisionsMode === 'preview'}
                enterprisesPreview={enterprisesMode === 'preview'}
            />

            {decisionsMode === 'preview' && showDecisionsSheet && (
                <LocalCommunitySheet
                    feature="decisions"
                    returnFocus={() => startButtonRef.current}
                    onClose={() => setShowDecisionsSheet(false)}
                    onStart={() => {
                        setShowDecisionsSheet(false);
                        setShowStartCommunity(true);
                    }}
                    onNearYou={onNavigate ? () => onNavigate('home') : undefined}
                    onGuide={onNavigate ? (slug) => onNavigate('guide', slug) : undefined}
                />
            )}

            {showStartCommunity && (
                <StartCommunityScreen
                    returnFocus={() => startButtonRef.current}
                    onClose={() => setShowStartCommunity(false)}
                    onNearYou={onNavigate ? () => onNavigate('home') : undefined}
                />
            )}

            <GroupDetailModal
                group={selectedGroupForDetail}
                isOpen={!!selectedGroupForDetail}
                onClose={() => setSelectedGroupForDetail(null)}
                myPubkey={identity?.publicKey}
                identity={identity}
                onMembershipChanged={() => fetchGroups()}
                onStartCommunity={() => { setSelectedGroupForDetail(null); setShowStartCommunity(true); }}
                onNavigate={onNavigate}
                onPostToGroup={(group) => {
                    setSelectedGroupForDetail(null);
                    onNavigate?.('map-post', group.id);
                }}
            />
        </div>
    );
}
