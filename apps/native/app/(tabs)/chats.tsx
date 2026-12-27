import React, { useState, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, Animated, Pressable, Platform, Image, TextInput, DeviceEventEmitter, RefreshControl, AppState, useWindowDimensions } from 'react-native';
import { wordsThatFit } from '../../utils/words-that-fit';
import { useFocusEffect, router } from 'expo-router';
import { setHelpContext } from '../../utils/tour-store';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useIdentity } from '../IdentityContext';
import { getConversations, getActionableDeals, createConversationApi, syncMessages, getFriendsLocal, getMessageRequests } from '../../utils/db';
import { heldChatInPlaceParams, heldChatOpensInPlace, heldChatShares, heldChatsFilledIn, heldChatsInView, heldChatsShown, heldOutsideChatsShown, outsideChatHref, refreshHeldWhereRose, HELD_QUIET_REFRESH_MS, type HeldChatRow as HeldChat, type HeldOutsideChat, type HeldRowFill } from '../../utils/held-chats';
import { onNoticeCounts } from '../../utils/notice-counts';
import { HeldChatRow } from '../../components/HeldChatRow';
import { requestsWaitingOnGlobal } from '../../utils/global-requests';
import { elsewhereCounts, requestsElsewhere, useHeldRequests } from '../../utils/requests-elsewhere';
import { placesThatMoveElsewhere, useRequestsInPlace } from '../../utils/requests-in-place';
import { useNodeStatus } from '../NodeStatusContext';
import { getBlockedUsers, BLOCKLIST_UPDATED_EVENT } from '../../utils/blocklist';
import { talkShowsChat } from '../../utils/dm-blocked';
import { MemberAvatar } from '../../components/MemberAvatar';
import { palette } from '../../constants/colors';
import { useTheme, useStyles } from '../ThemeContext';
import { useLocalSearchParams } from 'expo-router';
import PeopleScreen from './people';
import { CurrencyDisplay } from '../../components/CurrencyDisplay';
import { useNodeProfile } from '../../utils/use-node-profile';
import { beansOn } from '../../utils/node-profile';
import { talkSort } from '../../utils/beans-off';
import { orderTalkRows } from '../../utils/talk-list-order';
import { PageTitle, useTabRetapScrollTop } from '../../components/PageTitle';
import { useQuickReturn, QuickReturnBlock } from '../../components/QuickReturn';
import { usePullRefresh } from '../../utils/use-pull-refresh';
import { initialTalkView, type TalkView } from '../../utils/talk-views';
import { unreadLabel, groupsUnreadTotal, yourGroupsPaneState, rowTime } from '../../utils/your-groups';
import { chatPreviewWords } from '../../utils/chat-line-words';
import { listingStatusWords } from '../../utils/listing-status-words';
import { YourGroupsRows, YourGroupsEmpty, YourGroupsLoading, YourGroupsError, NewGroupButton, FindGroupsButton, useCreateGroupFlow } from '../../components/YourGroupsPane';
import { MessageRequestsPane } from '../../components/MessageRequestsPane';
import { chatMessagesBack, chatRequestsShown, type ChatMessagesFilter } from '../../utils/in-screen-back';
import { useInScreenBack } from '../../utils/use-in-screen-back';
import { MessageRequestsRow } from '../../components/MessageRequestsRow';
import { useRequestsUnseen } from '../../utils/requests-seen';
import { findGroupsInTalk, FIND_GROUPS_HREF } from '../../utils/commons-sections';
import { useYourGroups } from '../../components/useYourGroups';
import { groupsListed, heldGroupShares, heldGroups, noticesBesideHeldChats, useHeldGroups } from '../../utils/held-groups';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { openNoticeIn } from '../../utils/push-notice-switch';
import { CHAT_MESSAGES_ROUTE } from '../../utils/push-notice-check';
import { switchCommunity, communitySwitchUnderWay } from '../../utils/use-communities';
import { getPendingOnboarding } from '../../utils/onboarding-state';
import { useOtherCommunitiesNotices } from '../../utils/use-notice-counts';
import { OtherCommunityNotices } from '../../components/OtherCommunityNotices';
import { CHAT_LIST_PANES, chatListFiltersOn, chatListKeeps, chatListMatches, chatSides, chatSideShown, formatHundredths, homeTail, ledgerPeerName, requestsRowCount, t, tn, word, type ChatSide, type WordKey } from '@beanpool/core';
import { ListPhoto } from '../../components/ListPhoto';
import { ChatFrameSwitch } from '../../components/ChatFrameSwitch';
import { OUTSIDE_CHATS_UPDATED, outsideContext, syncHeldMailNow, syncOutsideMailNow } from '../../utils/outside-chat-live';
import { chatsShown } from '../../utils/outside-mail';
import type { OutsideChat } from '../../utils/outside-chat-store';
import { GUEST_CHATS_UPDATED, loadGuestChats, syncGuestMailNow } from '../../utils/guest-chat-live';
import { guestChatListed, type GuestChat } from '@beanpool/core';
import { DEAL_WORDS } from '@beanpool/core';
import { ForumPane } from '../../components/forum/ForumPane';
import { ContactsInfoSheet } from '../../components/ContactsInfoSheet';
import { useContactsRecord } from '../../utils/use-contacts';
import { backLineSeen, contactsHintStoreKey } from '../../utils/contacts-store';
import { SWITCH_LABEL_MIN_SCALE, switchLines } from '../../utils/switch-label';

/** Talk's three panes: word() keys, shown through t() where the switch is drawn. */
const TALK_PANES: ReadonlyArray<{ id: TalkView; label: WordKey }> = [
    ...CHAT_LIST_PANES,
    { id: 'people', label: word('People', 'talk pane') },
];

/** The search box's text size, which its placeholder is fitted to. */
const SEARCH_FONT_SP = 15;

export default function ChatsScreen() {
    const { theme, colors } = useTheme();
    const { identity } = useIdentity();
    // Talk = Messages | Groups | People (groups decision 6). People is rendered inline rather than as its own route so the
    // Talk tab stays highlighted; /people survives for the deep links that pass a `view` param,
    // and PeopleScreen reads that param off whichever route it is mounted on.
    const talkParams = useLocalSearchParams<{ view?: string; filter?: string }>();
    const [talkView, setTalkView] = useState<TalkView>(initialTalkView(talkParams.view));
    const nodeProfile = useNodeProfile();
    // The tab's top (slice T0, DESIGN-forums-messaging-joint-fable.md §2.1): where this community's forum is on, Chats · Forum
    // takes the title's place (core chatSides); Messages · Groups · People are the Chats side. No forum: the title, as before.
    const sides = chatSides(nodeProfile?.features);
    const [pickedSide, setPickedSide] = useState<ChatSide>('chats');
    const side = chatSideShown(pickedSide, nodeProfile?.features);
    // The "?" names Groups' and People's own guide pages while Talk shows them (DESIGN-getting-started-fable.md §4); the
    // Forum side has none of its own yet, so it opens the tab's.
    useFocusEffect(React.useCallback(() => {
        if (side === 'forum') setHelpContext(null);
        else setHelpContext(talkView === 'messages' ? null : talkView);
        return () => setHelpContext(null);
    }, [talkView, side]));

    React.useEffect(() => {
        // A way in that names a pane (a notice, the header's icons, Home's "All N groups", a deep link) means Chats; one that
        // names the Forum (the forum's notices, slice F5) means the Forum, its Chats pane left as it was. Every notice for this
        // tab names one or the other (utils/push-notice-check.ts noticeRoute); the tab bar's own tap names none, so it keeps
        // the side the member chose. The param is cleared once read, as the filter's is below: a tab stays mounted, so the
        // same view pushed again after the member changed side would change nothing. Only Talk's own three and the Forum are
        // taken: People's (friends, community, invites) are PeopleScreen's, which reads this route's params while mounted
        // inside Talk. Where the forum is off, "forum" shows Chats (core chatSideShown).
        const view = talkParams.view;
        if (view === 'forum') {
            setPickedSide('forum');
            router.setParams({ view: '' });
            return;
        }
        if (view !== 'people' && view !== 'groups' && view !== 'messages') return;
        setTalkView(view);
        setPickedSide('chats');
        // Named Messages (the header's unread icon): its chats, not the requests that may show there. The web's openPane too.
        if (view === 'messages') setMessagesFilter('all');
        router.setParams({ view: '' });
    }, [talkParams.view]);

    const [conversations, setConversations] = useState<any[]>([]);
    // "Your groups" (slice 1 API): groups, enterprises kept, events going to — the one copy Commons shares, refreshed
    // with the conversations so the switch can show the Groups unread total while Messages is open.
    const yourGroupsLive = useYourGroups(identity?.publicKey);
    const yourGroups = yourGroupsLive.items;
    // A muted chat keeps its own grey count but does not add to the switch's total (WhatsApp's rule).
    // The groups and events of every other community this phone holds (slice S6, utils/held-groups.ts): listed with them, each
    // with its community's name and own count, in the same total.
    const groupsHeld = useHeldGroups(identity?.publicKey);
    const groupsShown = React.useMemo(() => groupsListed(yourGroups ?? [], groupsHeld, yourGroupsLive.movedAt), [yourGroups, groupsHeld, yourGroupsLive.movedAt]);
    /** Groups' pull (and Try again): every list drawn there, the held communities' too, its spinner turning until each has ended. */
    const groupsPull = usePullRefresh(() => Promise.all([
        yourGroupsLive.refresh(),
        identity?.publicKey ? heldGroups.refresh(identity.publicKey).catch(() => {}) : undefined,
    ]));
    // The chat list's pull: what Chat reads as it opens, read again. Each part is set by the focus effect that reads it below.
    const readHere = useRef<() => Promise<unknown>>(async () => {});
    const readHeld = useRef<() => Promise<unknown>>(async () => {});
    const chatsPull = usePullRefresh(() => Promise.all([readHere.current(), readHeld.current()]));
    const groupsUnread = React.useMemo(() => groupsUnreadTotal(groupsShown), [groupsShown]);
    const [deals, setDeals] = useState<any[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    // The search box's own width once laid out (0 until then: the short placeholder), for its placeholder on one line.
    const [searchRoom, setSearchRoom] = useState(0);
    const { fontScale } = useWindowDimensions();
    // The member's private contacts (DESIGN-private-contacts-fable.md §3.1): the button in the search row, its one-time line
    // (kept per account: gone once used or closed), the ⓘ, and "Your contacts are back" once a community's copy came in.
    // Only the record beside the list is read here, never the list itself (it is costly to open on an old phone).
    const contactsRecord = useContactsRecord(identity);
    const hasContacts = (contactsRecord?.fileSeq ?? 0) > 0;
    const [contactsHint, setContactsHint] = useState(false);
    const [contactsInfo, setContactsInfo] = useState(false);
    React.useEffect(() => {
        setContactsHint(false);
        if (!identity?.publicKey) return;
        let alive = true;
        AsyncStorage.getItem(contactsHintStoreKey(identity.publicKey)).then((v) => { if (alive) setContactsHint(v === null); }).catch(() => {});
        return () => { alive = false; };
    }, [identity?.publicKey]);
    const contactsHintDone = () => {
        setContactsHint(false);
        if (identity?.publicKey) AsyncStorage.setItem(contactsHintStoreKey(identity.publicKey), 'done').catch(() => {});
    };
    // With no list yet the button reads Import contacts and opens Import (design §3.1, slice C3); with one, Contacts.
    const openContacts = () => { contactsHintDone(); router.push(hasContacts ? '/contacts' : '/contacts?start=import'); };
    const [sortBy, setSortBy] = useState<'recent' | 'unread' | 'credits_desc' | 'credits_asc'>('recent');
    // Sorting by Beans is not offered on a community with Beans off (the worldwide one): every figure there is 0.
    const showsBeans = beansOn(nodeProfile?.features);
    // Where the Commons tab is hidden (Beans off: the worldwide community), Groups offers "Find groups", which opens the
    // groups there are to join. Elsewhere the Commons tab has them, and Talk is as it was (utils/commons-sections.ts).
    const findGroups = findGroupsInTalk(nodeProfile?.features);
    // A Beans sort picked before the profile said Beans are off goes back to Recent (utils/beans-off.ts talkSort).
    React.useEffect(() => {
        const allowed = talkSort(sortBy, nodeProfile?.features);
        if (allowed !== sortBy) setSortBy(allowed);
    }, [sortBy, nodeProfile]);
    const [readFilter, setReadFilter] = useState<'all' | 'unread'>('all');
    // The message requests kept for this community (utils/db getMessageRequests): undefined until read, null for none kept
    // (requests off on the node, a community not synced yet, or after Sign Out or Replace).
    const [requests, setRequests] = useState<{ count: number; conversations: any[] } | null | undefined>(undefined);
    const [messagesFilter, setMessagesFilter] = useState<ChatMessagesFilter>('all');
    // Requests waiting on the global community for a member who takes questions there (utils/global-requests.ts): behind the same row,
    // as global's card among the other communities' (utils/requests-elsewhere.ts). Null until global has answered (or while an ask
    // with nothing heard before goes unanswered, or with no door ticked on this phone): not known, which the row's red dot leaves
    // out (PR #3298 review). A 0 is global's own answer: a fall the dot follows (PR #3301 review).
    const [onGlobal, setOnGlobal] = useState<number | null>(null);
    // Chats with people in other communities, on this phone only; a request among them waits behind the same row.
    const [outsideChats, setOutsideChats] = useState<OutsideChat[]>([]);
    // The same, kept in the file of another community this phone holds (slice S4, utils/held-chats.ts): listed whatever
    // community the phone is set to, each opened in its own community's file.
    const [heldOutside, setHeldOutside] = useState<HeldOutsideChat[]>([]);
    const outsideRequests = React.useMemo(
        () => [...outsideChats, ...heldOutside].filter((c) => c.state === 'request'),
        [outsideChats, heldOutside],
    );
    // Group chats hosted by other communities, as a guest, on this phone only (G2); an invitation waits behind the same row.
    const [guestChats, setGuestChats] = useState<GuestChat[]>([]);
    const guestInvites = React.useMemo(() => guestChats.filter((c) => c.state === 'invited'), [guestChats]);
    const { recheck, nodeUrl: communityUrl } = useNodeStatus();
    // Chats in the other communities this phone holds (slice S1, utils/held-chats.ts): each read from that community's own
    // copy, its name in grey; a tap moves there and opens the chat (openHeldChat).
    const [heldChats, setHeldChats] = useState<HeldChat[]>([]);
    // Each held row's own unread count and its newest line's preview (slice S2b), by its key: read after the rows show.
    const [heldFilled, setHeldFilled] = useState<Map<string, HeldRowFill>>(() => new Map());
    // Less the lines of every chat there with a row of its own here, which opens in place with no switch: its direct chats
    // (slice S2) and its groups and events under Groups (S6). Only what can't be opened here is left on the "· Switch" line.
    const noticesElsewhere = useOtherCommunitiesNotices();
    const inPlaceShares = React.useMemo(() => [...heldChatShares(heldChats, heldFilled), ...heldGroupShares(groupsHeld)], [heldChats, heldFilled, groupsHeld]);
    const otherNotices = React.useMemo(() => noticesBesideHeldChats(noticesElsewhere, inPlaceShares), [noticesElsewhere, inPlaceShares]);
    // Requests waiting in every other community this phone holds, global's door count among them (Marty, 19 Nov 2026,
    // decision 4 of DESIGN-no-switch-messaging-fable.md, S0; utils/requests-elsewhere.ts): in the row's count and dot, and a
    // card "In {community}" each. Null until read; never a push, a badge or the unread count.
    const [heldRequests, readHeldAgain] = useHeldRequests();
    const placesElsewhere = React.useMemo(() => requestsElsewhere(heldRequests, onGlobal), [heldRequests, onGlobal]);
    const waitingElsewhere = React.useMemo(() => (placesElsewhere ?? []).filter((p) => p.count > 0), [placesElsewhere]);
    const requestsHere = requests ?? (waitingElsewhere.length > 0 || outsideRequests.length > 0 || guestInvites.length > 0 ? { count: 0, conversations: [] } : null);
    // Android's Back on Message requests goes back to the chats, as its "Back to chats" row does, not out of the app
    // (utils/in-screen-back.ts; sweep 23 Dec, A2's rule). Only while the page shows: not on the Forum side, Groups or People,
    // which the switches above it draw in its place, nor before the requests are read (the chats list shows then). The
    // requests page below is drawn on the same test, so Back is asked exactly when it is on screen.
    const chatPlace = { side, talkView, filter: messagesFilter, requestsKept: !!requestsHere };
    const requestsShown = chatRequestsShown(chatPlace);
    const messagesBack = chatMessagesBack(chatPlace);
    useInScreenBack(messagesBack ? () => setMessagesFilter(messagesBack) : null);
    // The row's count and red dot (core dm-requests.ts requestsRowCount, utils/requests-seen.ts): every kind behind the row.
    // Global's count is one of the other communities' here (onGlobal null: the phone keeps none of its own for it).
    const requestsWaitingNow = React.useMemo(
        () => ({ here: requestsHere, onGlobal: null, outside: outsideRequests, guestInvites, elsewhere: elsewhereCounts(placesElsewhere) }),
        [requestsHere, outsideRequests, guestInvites, placesElsewhere],
    );
    const requestsCount = requestsRowCount(requestsWaitingNow);
    // The other communities' requests, read and answered there in place while Message requests shows (slice S3,
    // utils/requests-in-place.ts); a place that can't be read in place keeps its card that moves the phone there (S0).
    const [requestsInPlace, readInPlaceAgain] = useRequestsInPlace(identity?.publicKey, waitingElsewhere, messagesFilter === 'requests');
    const movesElsewhere = React.useMemo(
        () => placesThatMoveElsewhere(waitingElsewhere, requestsInPlace),
        [waitingElsewhere, requestsInPlace],
    );
    const openRequestInPlace = (entry: any, place: { url: string; name: string }) =>
        router.push({ pathname: '/chat/[id]', params: heldChatInPlaceParams({ id: String(entry.id), community: place.url, communityName: place.name }) });
    const requestsUnseenNow = useRequestsUnseen(identity?.publicKey, communityUrl, requestsWaitingNow, messagesFilter === 'requests' && !!requestsHere);
    const [switchingCommunity, setSwitchingCommunity] = useState(false);
    // A tap that moved nothing says so: a join or a switch under way (held), or a switch that failed.
    const [switchNote, setSwitchNote] = useState<string | null>(null);

    const openOtherCommunity = async (url: string, what: 'messages' | 'requests' = 'messages') => {
        if (!identity?.publicKey || switchingCommunity) return;
        setSwitchNote(null);
        setSwitchingCommunity(true);
        try {
            // A card about message requests there lands on that community's Message requests, as a tapped notice lands.
            const result = await openNoticeIn(url, null, async () => (what === 'requests' ? '/(tabs)/chats?filter=requests' : CHAT_MESSAGES_ROUTE), {
                storage: AsyncStorage,
                publicKey: identity.publicKey,
                joinUnderWay: () => getPendingOnboarding().then((p) => !!p, () => true),
                switchUnderWay: communitySwitchUnderWay,
                switchTo: switchCommunity,
                recheck,
            });
            if (result !== 'switched') setSwitchNote(t("Something went wrong. Try again in a moment."));
        } finally {
            setSwitchingCommunity(false);
        }
    };
    // A held community's chat. A direct one opens in place (slice S2, utils/held-chats.ts heldChatOpensInPlace): read and
    // answered there, nothing switches. Any other (a group's, a deal's or an event's chat in place is slice S6): the phone
    // moves there through the one switch and lands in that chat, as a tapped notice does (S1).
    const openHeldChat = async (chat: HeldChat) => {
        if (!identity?.publicKey || switchingCommunity) return;
        if (heldChatOpensInPlace(chat)) {
            router.push({ pathname: '/chat/[id]', params: heldChatInPlaceParams(chat) });
            return;
        }
        setSwitchNote(null);
        setSwitchingCommunity(true);
        try {
            const result = await openNoticeIn(chat.community, null, async () => `/chat/${chat.id}` as const, {
                storage: AsyncStorage,
                publicKey: identity.publicKey,
                joinUnderWay: () => getPendingOnboarding().then((p) => !!p, () => true),
                switchUnderWay: communitySwitchUnderWay,
                switchTo: switchCommunity,
                recheck,
            });
            if (result !== 'switched') setSwitchNote(t("Something went wrong. Try again in a moment."));
        } finally {
            setSwitchingCommunity(false);
        }
    };
    // Read as Chat opens, when the phone moves to another community and when a block changes: a held copy changes only
    // while the member is there, so a sync tick here never reads them again. Closed as Chat is left.
    useFocusEffect(React.useCallback(() => {
        // Chat in view (utils/held-chats.ts): every held handle closes as it is left, one a list on its way opened after that too.
        const view = heldChatsInView();
        let rows: HeldChat[] = [];
        const loadHeld = async () => {
            if (!identity?.publicKey) {
                if (view.inView()) setHeldChats([]);
                return;
            }
            try {
                // A DM with someone the member blocked, under any key that chat names them by there, is not listed.
                const shown = await heldChatsShown(identity.publicKey, view);
                rows = shown;
                if (view.inView()) setHeldChats((prev) => (JSON.stringify(prev) === JSON.stringify(shown) ? prev : shown));
                // Slice S2b: each row's own count and the newest ones' previews, read once the rows are set, so Chat's
                // first paint waits for none of it.
                const filled = await heldChatsFilledIn(identity.publicKey, shown, view);
                if (view.inView()) setHeldFilled((prev) => (JSON.stringify([...prev]) === JSON.stringify([...filled]) ? prev : filled));
            } catch (e) {
                console.warn('[Held] Could not list the chats of the other communities', e);
                if (view.inView()) setHeldChats([]);
            }
        };
        // Across chats and their requests kept in those files (slice S4), none with someone the account blocked: read side by
        // side with the held rows above, so neither list, nor S2b's counts, previews and refresh, waits for the other.
        const loadAcross = async () => {
            if (!identity?.publicKey) {
                if (view.inView()) setHeldOutside([]);
                return;
            }
            try {
                const across = await heldOutsideChatsShown(identity.publicKey, view);
                if (view.inView()) setHeldOutside((prev) => (JSON.stringify(prev) === JSON.stringify(across) ? prev : across));
            } catch (e) {
                console.warn('[Held] Could not list the chats across of the other communities', e);
                if (view.inView()) setHeldOutside([]);
            }
        };
        // Slice S2b: a held community where something may wait (its number above 0 as Chat opens, then each rise: a round's
        // count, or its push) brings its newest lines into its own copy, and its rows are read again; no second socket.
        const freshen = async () => {
            if (!identity?.publicKey || !view.inView()) return;
            if ((await refreshHeldWhereRose(identity.publicKey, rows, view)).length > 0 && view.inView()) await loadHeld();
        };
        // The held communities' groups (slice S6): asked as Chat opens and at each change of the counts, no poll.
        const loadGroups = () => { if (identity?.publicKey) void heldGroups.refresh(identity.publicKey).catch(() => {}); };
        // The rows of the other communities this phone holds, in the same list: read as Chat opens, and at its pull.
        const readRows = () => Promise.all([loadHeld().then(freshen), loadAcross()]);
        void readRows();
        loadGroups();
        // Their across mail fetched into their own files (slice S4): every held community, whatever its server last said, side
        // by side; the list read again after a round that changed anything.
        if (identity?.publicKey) void syncHeldMailNow().catch(() => 0);
        // The pull asks for that mail too, and its spinner doesn't wait for it: a round to a community whose server is gone
        // takes 45 s to give up, and nothing is wrong here. What it brings lands by itself, as at opening.
        readHeld.current = () => {
            if (identity?.publicKey) void syncHeldMailNow().catch(() => 0);
            return readRows();
        };
        const blockSub = DeviceEventEmitter.addListener(BLOCKLIST_UPDATED_EVENT, () => { void loadHeld(); void loadAcross(); });
        const acrossSub = DeviceEventEmitter.addListener(OUTSIDE_CHATS_UPDATED, () => { void loadAcross(); });
        const countsSub = onNoticeCounts(() => { void freshen(); loadGroups(); });
        // The beat while Chat stays in view and the app is in front (#3312 review F1): a held community with its alerts off
        // (no number to rise) refreshes on it, and a list read that failed is asked again. One pass at a time, no loop.
        let beating = false;
        const beat = setInterval(() => {
            if (beating || AppState.currentState !== 'active') return;
            beating = true;
            void freshen().finally(() => { beating = false; });
        }, HELD_QUIET_REFRESH_MS);
        return () => {
            blockSub.remove();
            acrossSub.remove();
            countsSub();
            clearInterval(beat);
            void view.leave();
        };
    }, [identity, communityUrl]));
    // Requests with no list kept here: the pills go, so the list goes back to All, never to an empty Requests with no way
    // back (the web's MessagesPage; PR #2540 review 4395541801). Not before the list is read, so a push tap still opens it.
    React.useEffect(() => {
        if (requests === null && waitingElsewhere.length === 0 && outsideRequests.length === 0 && guestInvites.length === 0 && messagesFilter === 'requests') setMessagesFilter('all');
    }, [requests, waitingElsewhere.length, outsideRequests.length, guestInvites.length, messagesFilter]);
    // The header's message and group icons land here with view=messages&filter=unread, when there is more
    // than one chat to show. Both are cleared after use: the filter stays the member's own choice from then on,
    // and a leftover view=messages would reach People (mounted inside Talk, reading this route's params).
    React.useEffect(() => {
        if (talkParams.filter === 'requests') {
            setTalkView('messages');
            setPickedSide('chats');
            setMessagesFilter('requests');
            router.setParams({ filter: '', view: '' });
            return;
        }
        if (talkParams.filter !== 'unread') return;
        setPickedSide('chats');
        setReadFilter('unread');
        router.setParams({ filter: '', view: '' });
    }, [talkParams.filter]);
    const [peopleFilter, setPeopleFilter] = useState<'all' | 'friends'>('all');
    const [friendPubkeys, setFriendPubkeys] = useState<Set<string>>(new Set());
    const [showOptions, setShowOptions] = useState(false);
    const [searchFocused, setSearchFocused] = useState(false);
    // The title, the Messages/People switch and the search row ride away as the list scrolls down and come
    // back on any scroll up (components/QuickReturn); they stay while the sort/filter drawer is open or the
    // search field is in use.
    const qr = useQuickReturn({ pinned: showOptions || searchFocused, resetKey: `${side}:${talkView}` });
    const listRef = useRef<FlatList>(null);
    // The tab's own tap while Chat shows (WhatsApp's): back to the chat list at its top, on the side and pane the member
    // picked (Marty, 16 Nov: "clicking on chat in menu should take you back to the main chat menu"). Message requests is the
    // one view inside the tab that covers the list; a chat, an outside chat and a forum topic are screens of their own over
    // the tabs (app/chat, app/outside-chat, app/forum), with the tab bar out of sight, so their back arrow is the way out.
    useTabRetapScrollTop(listRef, () => {
        qr.show();
        setMessagesFilter('all');
    });
    const createGroup = useCreateGroupFlow();

    const styles = useStyles(({ theme, colors }) => StyleSheet.create({
        safeArea: { flex: 1, backgroundColor: colors.surface.page },
        talkBar: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            marginHorizontal: 16,
            // The gap above comes from PageTitle (or a spacer while it is folded away).
            backgroundColor: colors.surface.subtle,
            borderRadius: 12,
            padding: 3,
            gap: 3,
        },
        // As wide as its name, sharing the spare room: a long one moves to a second line rather than being cut.
        talkTab: {
            flexGrow: 1,
            flexShrink: 1,
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 44,
            paddingVertical: 6,
            paddingHorizontal: 4,
            borderRadius: 9,
        },
        talkTabActive: {
            backgroundColor: colors.surface.card,
            shadowColor: '#000',
            shadowOpacity: 0.08,
            shadowRadius: 3,
            shadowOffset: { width: 0, height: 1 },
            elevation: 2,
        },
        talkTabText: { textAlign: 'center', fontSize: 13, fontWeight: '600', color: colors.text.secondary },
        talkTabBadge: {
            position: 'absolute', top: -4, right: -2, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5,
            backgroundColor: colors.accent.fill, alignItems: 'center', justifyContent: 'center',
            borderWidth: 1.5, borderColor: colors.surface.subtle,
        },
        talkTabBadgeText: { color: colors.text.onAccent, fontSize: 10, fontWeight: '800' },
        talkTabTextActive: { color: colors.text.heading, fontWeight: '800' },
        header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.surface.subtle },
        title: { fontSize: 32, fontWeight: '800', color: colors.text.body, letterSpacing: -0.5 },
        newChatBtn: { padding: 8, backgroundColor: colors.accent.tint, borderRadius: 12 },
        list: { paddingTop: 4, paddingBottom: 100 },
        // Wraps: "Find groups" and "New group" side by side need ~300dp, more than a 320dp screen has at 1.3x text.
        groupsActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
        chatRow: {
            flexDirection: 'row', paddingVertical: 10, paddingHorizontal: 12,
            marginHorizontal: 16, marginVertical: 4, borderRadius: 14,
            backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.default,
            alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 1 },
            shadowOpacity: 0.04, shadowRadius: 4, elevation: 1,
        },
        chatRowActionNeeded: {
            backgroundColor: theme === 'dark' ? colors.feedback.warning.bg : palette.amber50,
            borderLeftWidth: 4,
            borderColor: theme === 'dark' ? colors.feedback.warning.border : palette.amber500,
        },
        avatar: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.surface.subtle, justifyContent: 'center', alignItems: 'center', marginRight: 16 },
        avatarText: { fontSize: 20, fontWeight: 'bold', color: colors.text.secondary },
        avatarWrapper: { width: 50, height: 50, justifyContent: 'center', alignItems: 'center', marginRight: 16 },
        overlayAvatar: { position: 'absolute', bottom: -2, right: -2, backgroundColor: palette.gray600, width: 22, height: 22, borderRadius: 11, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: colors.surface.card },
        overlayAvatarText: { color: colors.text.inverse, fontSize: 10, fontWeight: 'bold' },
        chatDetails: { flex: 1 },
        chatHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
        peerName: { fontSize: 16, fontWeight: '700', color: colors.text.body },
        peerNameUnread: { color: colors.text.heading, fontWeight: '900' },
        timestamp: { fontSize: 12, color: colors.text.muted, fontWeight: '500' },
        timestampUnread: { color: colors.accent.primary, fontWeight: '700' },
        messageRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 },
        lastMessage: { fontSize: 14, color: colors.text.secondary, flex: 1, paddingRight: 16 },
        // A chat with someone in another community: their community on its own line, under the sender's chosen name.
        outsideHomeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
        outsideHome: { fontSize: 13, color: colors.text.secondary, flexShrink: 1 },
        lastMessageUnread: { color: colors.text.heading, fontWeight: '700' },
        // A DM whose key changed and waits for the member (utils/dm-peer-pins.ts): the warning colours, as the banner's.
        keyChangedTag: { backgroundColor: colors.feedback.warning.bg, borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, marginLeft: 6, flexShrink: 0 },
        keyChangedTagText: { fontSize: 11, fontWeight: '700', color: colors.feedback.warning.fg },
        actionNeededText: { fontSize: 13, color: colors.feedback.warning.fg, fontWeight: '700', flex: 1 },
        unreadBadge: { backgroundColor: colors.accent.fill, width: 20, height: 20, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
        unreadCount: { color: colors.text.onAccent, fontSize: 11, fontWeight: '800' },
        contextRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
        contextPostTitle: { fontSize: 13, color: colors.text.secondary, fontWeight: '500', flex: 1, marginRight: 8 },
        statusPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
        statusPillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
        avatarMarketplace: { backgroundColor: theme === 'dark' ? colors.brand.tint : palette.emerald100 },
        avatarComposite: { width: 50, height: 50, marginRight: 16 },
        postPhotoAvatar: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.border.default },
        overlayAvatarWrap: { position: 'absolute', bottom: -3, right: -3, borderWidth: 2, borderColor: colors.surface.card, borderRadius: 12, overflow: 'hidden' },
        tabContainer: { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.surface.subtle, gap: 8 },
        tabBtn: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.surface.subtle },
        tabBtnActive: { backgroundColor: colors.text.body },
        tabBtnText: { color: colors.text.secondary, fontSize: 14, fontWeight: '600' },
        tabBtnTextActive: { color: theme === 'dark' ? colors.surface.app : colors.text.inverse }, // white on the dark scheme's pale fill was 1.1:1
        emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 100 },
        emptyText: { marginTop: 16, fontSize: 15, color: colors.text.muted, fontWeight: '500' },
     
        // Action Required Section
        actionSection: { margin: 12, padding: 16, backgroundColor: theme === 'dark' ? colors.brand.tint : palette.green50, borderRadius: 16, borderWidth: 1, borderColor: theme === 'dark' ? colors.brand.primary : palette.green200 },
        actionSectionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 6 },
        actionSectionTitle: { fontSize: 15, fontWeight: '800', color: theme === 'dark' ? colors.text.heading : palette.green800, letterSpacing: 0.3 },
        actionCountBadge: { backgroundColor: colors.brand.fill, width: 22, height: 22, borderRadius: 11, justifyContent: 'center', alignItems: 'center' },
        actionCountText: { color: colors.text.inverse, fontSize: 12, fontWeight: '800' },
        actionCard: { backgroundColor: colors.surface.card, borderRadius: 14, padding: 12, marginBottom: 6, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 6, elevation: 2, borderWidth: 1, borderColor: colors.border.default },
        actionCardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
        actionIconContainer: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.brand.fill, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
        actionCardInfo: { flex: 1 },
        actionCardTitle: { fontSize: 15, fontWeight: '700', color: colors.text.body },
        actionCardPeer: { fontSize: 13, color: colors.text.secondary, marginTop: 1 },
        actionAmountBadge: { backgroundColor: theme === 'dark' ? colors.brand.tint : palette.emerald100, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
        actionAmountText: { fontSize: 14, fontWeight: '800', color: colors.brand.primary },
        actionCardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.surface.subtle },
        actionLabel: { fontSize: 14, fontWeight: '700', color: colors.brand.primary },
    
        searchBarRow: { flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 10, gap: 10, alignItems: 'center' },
        searchContainer: { flex: 1, flexDirection: 'row', backgroundColor: colors.surface.subtle, borderRadius: 12, alignItems: 'center', paddingHorizontal: 10, height: 42 },
        searchIcon: { marginRight: 6 },
        searchInput: { flex: 1, fontSize: SEARCH_FONT_SP, color: colors.text.body, height: '100%', paddingVertical: 0 },
        clearBtn: { padding: 4 },
        optionsToggleBtn: { width: 42, height: 42, borderRadius: 12, backgroundColor: colors.surface.subtle, justifyContent: 'center', alignItems: 'center' },
        optionsToggleBtnActive: { backgroundColor: colors.accent.fill },
        filterBadge: { position: 'absolute', top: -3, right: -3, backgroundColor: colors.action.fab, width: 18, height: 18, borderRadius: 9, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: colors.surface.card },
        filterBadgeText: { color: colors.text.inverse, fontSize: 10, fontWeight: '800' },
    
        optionsDrawer: { backgroundColor: colors.surface.app, borderBottomWidth: 1, borderBottomColor: colors.border.default, padding: 16 },
        optionsLabel: { fontSize: 12, fontWeight: '700', color: colors.text.secondary, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8, marginTop: 12 },
        chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
        chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.default },
        chipActive: { backgroundColor: colors.text.body, borderColor: colors.text.body },
        chipText: { color: colors.text.secondary, fontSize: 13, fontWeight: '600' },
        chipTextActive: { color: theme === 'dark' ? colors.surface.app : colors.text.inverse }, // white on the dark scheme's pale chip was 1.1:1
        optionsFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, borderTopWidth: 1, borderTopColor: colors.border.default, paddingTop: 12 },
        resetBtn: { paddingVertical: 4 },
        resetBtnText: { color: colors.feedback.danger.fg, fontSize: 14, fontWeight: '700' },
        closeBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.border.default },
        closeBtnText: { color: colors.text.secondary, fontSize: 13, fontWeight: '700' },
        contactsLine: { marginHorizontal: 16, marginBottom: 10, padding: 12, borderRadius: 12, backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.default },
        contactsLineText: { fontSize: 14, lineHeight: 20, color: colors.text.body },
        contactsLineBold: { fontWeight: '800' },
        contactsLineRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 8 },
        contactsLineBtn: { minHeight: 44, paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.brand.fill, justifyContent: 'center' },
        contactsLineBtnText: { fontSize: 14, fontWeight: '800', color: colors.text.inverse },
        contactsIconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    }));

    // Partition conversations into "Action Required" and regular
    const { actionRequired, regularConversations } = React.useMemo(() => {
        // A chat with someone in another community sits among the others, by its newest line; a request stays behind the row.
        let list = [...conversations, ...[...outsideChats, ...heldOutside].filter((c) => c.state === 'open').map((c) => ({
            id: 'key' in c ? c.key : c.id, outside: true, peer: c.peerName ?? '', peerPubkey: c.peerKey, outsideHome: c.peerHome,
            // Kept in another community's file (slice S4): opened there, with no switch.
            href: outsideChatHref(c),
            lastMessage: c.lastText ?? '', rawTimestamp: new Date(c.lastAt ?? c.updatedAt).toISOString(), unread: 0,
        })), ...guestChats.filter(guestChatListed).map((c) => {
            const last = c.lines[c.lines.length - 1];
            return {
                id: c.id, outside: true, guest: true, peer: c.name, peerPubkey: c.id, outsideHome: c.host,
                lastMessage: last?.text ?? '', rawTimestamp: new Date(last?.at ?? c.updatedAt).toISOString(), unread: 0,
            };
        }), ...heldChats.map((c) => {
            // Slice S2b: its own count and preview once read (the Unread filter and the search read them as any row's).
            const fill = heldFilled.get(c.key);
            const heldChat: HeldChat = fill ? { ...c, ...fill } : c;
            return { ...heldChat, id: c.key, heldChat, lastMessage: fill?.lastMessage ?? '', unread: fill?.unread ?? 0 };
        })];

        // Search, "Unread only" and "Friends only" (core chat-list-view.ts, the web's rule too).
        const filters = { unreadOnly: readFilter === 'unread', friendsOnly: peopleFilter === 'friends' };
        list = list.filter(c => chatListMatches(searchQuery, [c.peer, c.postTitle, c.lastMessage, ...(c.dealTitles ?? [])])
            && chatListKeeps({ unread: c.unread, peerKey: c.peerPubkey }, filters, friendPubkeys));

        // Action Required is now per-DEAL (release / answer / review), derived from
        // marketplace_transactions — not from per-thread fields, since a thread is per-person
        // now and may hold several deals. Hidden while searching.
        const actionRequired = searchQuery.trim() !== '' ? [] : deals;

        // Pre-group deals by conversationId into a Map for O(1) lookups and O(N+M) total processing
        const dealsByConvId = new Map<string, any[]>();
        for (const d of deals) {
            if (d.conversationId) {
                const group = dealsByConvId.get(d.conversationId);
                if (group) group.push(d);
                else dealsByConvId.set(d.conversationId, [d]);
            }
        }

        let regular = list.map(c => {
            const conversationDeals = dealsByConvId.get(c.id) || [];
            let releaseCount = 0;
            let freeReleaseCount = 0;
            let answerCount = 0;
            let reviewCount = 0;
            for (const d of conversationDeals) {
                if (d.action === 'release') {
                    releaseCount++;
                    if (d.amount_c === 0) freeReleaseCount++;
                }
                else if (d.action === 'answer') answerCount++;
                else if (d.action === 'review') reviewCount++;
            }
            return {
                ...c,
                // The deals whose next step is mine, counted as core's dealsNeedingMe counts them (the web's chip too): Beans
                // of mine to release, a request on my listing to answer. A review is asked of nobody and is told apart.
                actionableCount: releaseCount + answerCount,
                conversationDeals,
                releaseCount,
                freeReleaseCount,
                answerCount,
                reviewCount
            };
        });
        
        // 4. The order (utils/talk-list-order.ts, both apps' rule; Marty, 16 Nov 2026): by each chat's newest line, the member's
        // own included, newest first; a chat with no line by when it was made. Unread is the badge, unless ✉ Unread is picked.
        regular = orderTalkRows(regular, sortBy);

        return { actionRequired, regularConversations: regular };
    }, [conversations, outsideChats, heldOutside, guestChats, heldChats, heldFilled, deals, searchQuery, sortBy, readFilter, peopleFilter, friendPubkeys]);

    const resetFilters = () => {
        setSearchQuery('');
        setSortBy('recent');
        setReadFilter('all');
        setPeopleFilter('all');
    };

    const activeFiltersCount = chatListFiltersOn({ sort: sortBy, unreadOnly: readFilter === 'unread', friendsOnly: peopleFilter === 'friends' });

    useFocusEffect(
        React.useCallback(() => {
            let active = true;

            // Sync events fire constantly; bail out with the previous reference when the
            // data hasn't changed so unchanged ticks don't re-render the whole screen.
            const keepIfSame = <T,>(prev: T, next: T): T =>
                JSON.stringify(prev) === JSON.stringify(next) ? prev : next;

            // getConversations and getActionableDeals both name the other person's key `peerPubkey` (utils/db.ts). The three
            // names read here before matched neither, so a blocked person's chats and deals were always listed (#3268).
            const getPeerKey = (obj: any): string | undefined => obj?.peerPubkey ?? undefined;

            const loadData = async () => {
                if (identity?.publicKey && active) {
                    const blocked = await getBlockedUsers();
                    const chatsRead = getConversations(identity.publicKey)
                        .then(res => {
                            // Group, enterprise and event chats live under Groups now (decision 6); a DM with someone the
                            // member blocked, under any key they are known by here, is not listed (utils/dm-blocked.ts).
                            const filtered = (res || []).filter((c: any) => talkShowsChat(c, blocked));
                            if (active) setConversations(prev => keepIfSame(prev, filtered));
                        })
                        .catch(console.error);
                    const dealsRead = getActionableDeals(identity.publicKey)
                        .then(res => {
                            const filtered = (res || []).filter((d: any) => {
                                const pk = getPeerKey(d);
                                return !pk || !blocked.includes(pk);
                            });
                            if (active) setDeals(prev => keepIfSame(prev, filtered));
                        })
                        .catch(console.error);
                    // Sync nudges come in bursts; overlapping asks share one request (utils/your-groups-store).
                    yourGroupsLive.refresh();
                    getMessageRequests(identity.publicKey)
                        .then(reqs => {
                            if (active) setRequests(prev => keepIfSame(prev, reqs));
                        })
                        .catch(console.error);
                    requestsWaitingOnGlobal(identity)
                        .then(count => { if (active) setOnGlobal(count); })
                        .catch(console.error);
                    readHeldAgain();
                    getFriendsLocal(identity.publicKey)
                        .then(res => {
                            if (active) setFriendPubkeys(prev => {
                                const next = new Set<string>(res.map((f: any) => f.publicKey));
                                if (prev.size === next.size && [...next].every(k => prev.has(k))) return prev;
                                return next;
                            });
                        })
                        .catch(console.error);
                    // Chats with people in other communities, kept on this phone (utils/outside-chat-store.ts): none with
                    // someone the account blocked (utils/outside-mail.ts chatsShown).
                    outsideContext()
                        .then((ctx) => (ctx ? chatsShown(ctx) : []))
                        .then((list) => { if (active) setOutsideChats(prev => keepIfSame(prev, list)); })
                        .catch(() => {});
                    // Group chats elsewhere as a guest, kept on this phone (utils/guest-chat-live.ts).
                    loadGuestChats()
                        .then((all) => { if (active) setGuestChats(prev => keepIfSame(prev, Object.values(all))); })
                        .catch(() => {});
                    // The rows themselves: what a pull's spinner waits to see drawn.
                    await Promise.all([chatsRead, dealsRead]);
                }
            };

            loadData();

            // Background sync messages: as Chat opens, and at its pull.
            const readNode = () => {
                if (!identity?.publicKey) return Promise.resolve();
                return Promise.all([
                    syncMessages(identity.publicKey).then(loadData),
                    syncOutsideMailNow().then(loadData),
                    syncGuestMailNow().then(loadData),
                ]);
            };
            readHere.current = readNode;
            void readNode().catch((e) => console.warn('[Chat] Could not read the chats again:', e));

            const sub = DeviceEventEmitter.addListener('sync_data_updated', loadData);
            const outsideSub = DeviceEventEmitter.addListener(OUTSIDE_CHATS_UPDATED, loadData);
            const guestSub = DeviceEventEmitter.addListener(GUEST_CHATS_UPDATED, loadData);
            const blockSub = DeviceEventEmitter.addListener(BLOCKLIST_UPDATED_EVENT, loadData);

            const wsSub = DeviceEventEmitter.addListener('ws_activity', () => {
                if (identity?.publicKey && active) {
                    syncMessages(identity.publicKey).then(() => {
                        loadData();
                    });
                }
            });

            return () => {
                active = false;
                sub.remove();
                outsideSub.remove();
                guestSub.remove();
                blockSub.remove();
                wsSub.remove();
            };
        }, [identity])
    );



    const getActionLabel = (deal: any) => {
        if (deal.action === 'release') return deal.amount_c === 0 ? t(DEAL_WORDS.markDoneTick) : t('🔓 Release Beans');
        if (deal.action === 'answer') return t('Waiting on you: answer');
        if (deal.action === 'review') return t('⭐ Leave Review');
        return t('⚡ Action Required');
    };

    const renderActionCard = ({ item }: { item: any }) => (
        <Pressable
            accessibilityRole="button"
            style={styles.actionCard}
            onPress={() => {
                if (item.action === 'review') {
                    router.push({ pathname: `/chat/${item.conversationId}`, params: { triggerReview: 'true', txId: item.txId } });
                } else {
                    router.push({ pathname: `/chat/${item.conversationId}`, params: { focusTx: item.txId } });
                }
            }}
        >
            <View style={styles.actionCardHeader}>
                <View style={styles.actionIconContainer}>
                    <MemberAvatar avatarUrl={item.peerAvatar} pubkey={item.peerPubkey || ''} callsign={item.peerCallsign || ''} size={28} />
                </View>
                <View style={styles.actionCardInfo}>
                    <Text style={styles.actionCardTitle} numberOfLines={1}>{item.postTitle || t('Transaction')}</Text>
                    <Text style={styles.actionCardPeer}>{ledgerPeerName({ name: item.peerCallsign })}</Text>
                </View>
                {item.amount_c ? (
                    <View style={styles.actionAmountBadge}>
                        <CurrencyDisplay amount={formatHundredths(item.amount_c)} amount_c={item.amount_c} small style={styles.actionAmountText} asView />
                    </View>
                ) : null}
            </View>
            <View style={styles.actionCardFooter}>
                <Text style={styles.actionLabel}>{getActionLabel(item)}</Text>
                <MaterialCommunityIcons name="chevron-right" size={20} color={colors.brand.primary} />
            </View>
        </Pressable>
    );

    const renderItem = ({ item }: { item: any }) => {
        // A chat in another community this phone holds (slice S1): that community's name in grey, and a tap moves there.
        if (item.heldChat) return <HeldChatRow item={item.heldChat} busy={switchingCommunity} onOpen={(c) => void openHeldChat(c)} />;
        if (item.outside) {
            // Someone in another community: their community always shows (joint design §2.6), the chat is this phone's own. The
            // name is the sender's own choice (up to 60 characters, new with each line), so the community never shares its line:
            // it has its own, under the name, with room to wrap (3 lines hold ~55 characters at 320 dp and 1.3x text).
            // A group's chat elsewhere, as a guest (G2): the group's name, its community under it, the chat this phone's own.
            const outsideName = item.peer || (item.guest ? t('Group chat') : t('Someone in another community'));
            return (
                <Pressable accessibilityRole="button" style={styles.chatRow} testID={item.guest ? 'guest-chat-row' : 'outside-chat-row'}
                    onPress={() => router.push(item.guest ? `/guest-chat/${encodeURIComponent(item.id)}` : item.href)}>
                    <View style={styles.avatarWrapper}>
                        <MemberAvatar avatarUrl={null} pubkey={item.peerPubkey || ''} callsign={item.peer} size={44} />
                    </View>
                    <View style={styles.chatDetails}>
                        <View style={styles.chatHeader}>
                            <Text style={[styles.peerName, { flexShrink: 1 }]} numberOfLines={1}>{outsideName}</Text>
                            <Text style={styles.timestamp}>{rowTime(item.rawTimestamp)}</Text>
                        </View>
                        <View style={styles.outsideHomeRow}>
                            <MaterialCommunityIcons name={item.guest ? 'account-group-outline' : 'earth'} size={14} color={colors.text.secondary} />
                            {/* Cut at its head here, in whole labels, when it must be: the tail names the real domain. Not by
                                the platform: Android draws no head ellipsis past a line limit and would cut the tail. So no
                                line limit either: what homeTail leaves takes up to 3 lines at 320 dp and 1.3x for an everyday
                                name (measured, API 26), and anything longer wraps rather than lose its end.
                                A screen reader hears the whole home. */}
                            <Text style={styles.outsideHome} accessibilityLabel={item.outsideHome} testID="outside-chat-community">{homeTail(item.outsideHome)}</Text>
                        </View>
                        <View style={styles.messageRow}>
                            <Text style={styles.lastMessage} numberOfLines={1}>{item.lastMessage || t('Kept on this phone only. Your community keeps no copy.')}</Text>
                        </View>
                    </View>
                </Pressable>
            );
        }
        const needsAction = item.actionableCount > 0 || item.reviewCount > 0;

        let actionText = '';
        let actionIcon: any = 'alert-circle-outline';
        // English writes one form for both; a language with more forms has them. The count is the deals whose step is mine
        // (the web's chip, word for word): all Beans to release says so, all free deals say Mark as done, anything else (a
        // request to answer, or the two kinds together) says Action Required.
        if (item.actionableCount > 0) {
            if (item.answerCount === 0 && item.freeReleaseCount === item.releaseCount) {
                actionText = tn(item.actionableCount, DEAL_WORDS.markDoneCount.one, DEAL_WORDS.markDoneCount.other);
                actionIcon = 'check-circle-outline';
            } else if (item.answerCount === 0 && item.freeReleaseCount === 0) {
                actionText = tn(item.actionableCount, 'Release Beans ({n})', 'Release Beans ({n})');
                actionIcon = 'lock-open-outline';
            } else {
                actionText = tn(item.actionableCount, 'Action Required ({n})', 'Action Required ({n})');
                actionIcon = 'lightning-bolt';
            }
        } else if (item.reviewCount > 0) {
            actionText = tn(item.reviewCount, 'Review Needed ({n})', 'Review Needed ({n})');
            actionIcon = 'star-outline';
        }
        
        return (
            <Pressable
                accessibilityRole="button"
                style={[styles.chatRow, needsAction && styles.chatRowActionNeeded]}
                onPress={() => {
                    // An event chat is its own screen (docs/events-on-the-map.md §2.2); say so on the way
                    // in so it never waits on a database read to find out.
                    if (item.type === 'event_thread') {
                        router.push({ pathname: `/chat/${item.id}`, params: { event: '1' } });
                        return;
                    }
                    // The chip's deals first (a step of mine); a review only when nothing else is waiting on the member.
                    const firstActionable = item.conversationDeals?.find((d: any) => d.action !== 'review') ?? item.conversationDeals?.[0];
                    if (firstActionable) {
                        if (firstActionable.action === 'review') {
                            router.push({ pathname: `/chat/${item.id}`, params: { triggerReview: 'true', txId: firstActionable.txId } });
                        } else {
                            router.push({ pathname: `/chat/${item.id}`, params: { focusTx: firstActionable.txId } });
                        }
                    } else {
                        router.push(`/chat/${item.id}`);
                    }
                }}
            >
                {item.postId && item.postPhoto && typeof item.postPhoto === 'string' && item.postPhoto.trim() !== '' && item.postPhoto !== 'null' && item.postPhoto !== 'undefined' ? (
                    <View style={styles.avatarComposite}>
                        {/* Post photo as primary (rounded square) */}
                        <ListPhoto
                            photo={item.postPhoto}
                            style={styles.postPhotoAvatar}
                            accessibilityElementsHidden={true}
                            importantForAccessibility="no-hide-descendants"
                            fallback={(
                                <View style={[styles.avatar, styles.avatarMarketplace]}>
                                    <MaterialCommunityIcons name="shopping-outline" size={24} color={colors.brand.primary} />
                                </View>
                            )}
                        />
                        {/* Peer profile overlay (small circle) */}
                        <View style={styles.overlayAvatarWrap}>
                            <MemberAvatar avatarUrl={item.peerAvatar} pubkey={item.peerPubkey || ''} callsign={item.peer} size={20} />
                        </View>
                    </View>
                ) : item.postId ? (
                    <View style={styles.avatarComposite}>
                        <View style={[styles.avatar, styles.avatarMarketplace]}>
                            <MaterialCommunityIcons name="shopping-outline" size={24} color={colors.brand.primary} />
                        </View>
                        <View style={styles.overlayAvatarWrap}>
                            <MemberAvatar avatarUrl={item.peerAvatar} pubkey={item.peerPubkey || ''} callsign={item.peer} size={20} />
                        </View>
                    </View>
                ) : (
                    <View style={styles.avatarWrapper}>
                        <MemberAvatar avatarUrl={item.peerAvatar} pubkey={item.peerPubkey || ''} callsign={item.peer} size={44} />
                    </View>
                )}
                
                <View style={styles.chatDetails}>
                    <View style={styles.chatHeader}>
                        {/* Gives way (one line) so a longer language's "key changed" tag and the time keep their room. */}
                        <Text style={[styles.peerName, item.unread > 0 && styles.peerNameUnread, { flexShrink: 1 }]} numberOfLines={1}>{item.peer}</Text>
                        {item.keyChanged && (
                            <View style={styles.keyChangedTag} accessibilityLabel={t('The key behind this chat changed')}>
                                <Text style={styles.keyChangedTagText}>{t('key changed')}</Text>
                            </View>
                        )}
                        {/* When, as the Groups rows say it ("14:05" today, "Tue" this week, "12 Sep" before), in the member's language. */}
                        <Text style={[styles.timestamp, item.unread > 0 && styles.timestampUnread]}>{item.rawTimestamp ? rowTime(item.rawTimestamp) : t('New', undefined, 'conversation')}</Text>
                    </View>
                    
                    {item.postTitle && (
                        <View style={styles.contextRow}>
                            <Text style={styles.contextPostTitle} numberOfLines={1}>{item.postTitle}</Text>
                            {item.postStatus && (
                                <View style={[styles.statusPill,
                                    item.postStatus === 'active' ? { backgroundColor: colors.feedback.info.bg } :
                                    item.postStatus === 'pending' ? { backgroundColor: colors.feedback.success.bg } :
                                    { backgroundColor: colors.surface.subtle }
                                ]}>
                                    <Text style={[styles.statusPillText,
                                        item.postStatus === 'active' ? { color: colors.feedback.info.fg } :
                                        item.postStatus === 'pending' ? { color: colors.feedback.success.fg } :
                                        { color: colors.text.secondary }
                                    ]}>
                                        {listingStatusWords(item.postStatus)}
                                    </Text>
                                </View>
                            )}
                        </View>
                    )}
                    
                    <View style={styles.messageRow}>
                        {needsAction ? (
                            <Text style={styles.actionNeededText} numberOfLines={1}>
                                <MaterialCommunityIcons name={actionIcon} size={14} color={colors.feedback.warning.fg} /> {actionText}
                            </Text>
                        ) : (
                            <Text style={[styles.lastMessage, item.unread > 0 && styles.lastMessageUnread]} numberOfLines={1}>
                                {chatPreviewWords(item)}
                            </Text>
                        )}
                        {item.unread > 0 && (
                            <View style={styles.unreadBadge}>
                                <Text style={styles.unreadCount}>{item.unread}</Text>
                            </View>
                        )}
                    </View>
                </View>
            </Pressable>
        );
    };

    // Rendered as an ELEMENT (not a component type): defining an inline component and
    // passing it to ListHeaderComponent gives React a new type every render, which
    // unmounts/remounts the whole header — replaying avatar image transitions as a
    // visible flicker on every sync tick. An element reconciles in place.
    const listHeader = (
        <>
            {actionRequired.length > 0 && (
                <View style={styles.actionSection}>
                    <View style={styles.actionSectionHeader}>
                        <MaterialCommunityIcons name="lightning-bolt" size={18} color={colors.brand.primary} />
                        <Text style={styles.actionSectionTitle}>{t('Action Required')}</Text>
                        <View style={styles.actionCountBadge}>
                            <Text style={styles.actionCountText}>{actionRequired.length}</Text>
                        </View>
                    </View>
                    {actionRequired.map(item => (
                        <View key={item.txId}>
                            {renderActionCard({ item })}
                        </View>
                    ))}
                </View>
            )}
        </>
    );

    const talkSwitch = (
        <View style={styles.talkBar}>
            {TALK_PANES.map(pane => {
                const active = talkView === pane.id;
                const label = t(pane.label);
                const count = pane.id === 'groups' ? groupsUnread : 0;
                return (
                    <Pressable
                        key={pane.id}
                        onPress={() => setTalkView(pane.id)}
                        style={[styles.talkTab, active && styles.talkTabActive]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={count ? tn(count, '{label}, {n} unread', '{label}, {n} unread', { label }) : label}
                    >
                        {/* A name too long to sit beside the others takes a second line of the bar; only a name wider than the
                            whole bar wraps itself or shrinks, 15 % at most (utils/switch-label.ts). */}
                        <Text style={[styles.talkTabText, active && styles.talkTabTextActive]} numberOfLines={switchLines(label)} adjustsFontSizeToFit minimumFontScale={SWITCH_LABEL_MIN_SCALE}>
                            {label}
                        </Text>
                        {/* On the tab's corner, not beside the label: at 320dp and 1.3x text a badge in the row
                            squeezed "Groups" to "Grou…". */}
                        {count > 0 && (
                            <View style={styles.talkTabBadge} pointerEvents="none">
                                <Text style={styles.talkTabBadgeText} maxFontSizeMultiplier={1.1}>{unreadLabel(count)}</Text>
                            </View>
                        )}
                    </Pressable>
                );
            })}
        </View>
    );

    // Collapsible sort and filter options drawer, over the list under the search row.
    const optionsDrawer = showOptions ? (
        <View style={styles.optionsDrawer}>
            {/* Sort Section */}
            <Text style={styles.optionsLabel}>{t('Sort by')}</Text>
            <View style={styles.chipsRow}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: sortBy === 'recent' }}
                    style={[styles.chip, sortBy === 'recent' && styles.chipActive]}
                    onPress={() => setSortBy('recent')}
                >
                    <Text style={[styles.chipText, sortBy === 'recent' && styles.chipTextActive]}>{t('⇅ Recent')}</Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: sortBy === 'unread' }}
                    style={[styles.chip, sortBy === 'unread' && styles.chipActive]}
                    onPress={() => setSortBy('unread')}
                >
                    <Text style={[styles.chipText, sortBy === 'unread' && styles.chipTextActive]}>{t('✉ Unread')}</Text>
                </Pressable>
                {showsBeans && (
                <>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: sortBy === 'credits_desc' }}
                    style={[styles.chip, sortBy === 'credits_desc' && styles.chipActive]}
                    onPress={() => setSortBy('credits_desc')}
                >
                    <Image
                        source={require('../../assets/images/bean.png')}
                        style={{ width: 14, height: 14, resizeMode: 'contain' }}
                    />
                    <Text style={[styles.chipText, sortBy === 'credits_desc' && styles.chipTextActive]}>{t('Beans: High')}</Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: sortBy === 'credits_asc' }}
                    style={[styles.chip, sortBy === 'credits_asc' && styles.chipActive]}
                    onPress={() => setSortBy('credits_asc')}
                >
                    <Image
                        source={require('../../assets/images/bean.png')}
                        style={{ width: 14, height: 14, resizeMode: 'contain' }}
                    />
                    <Text style={[styles.chipText, sortBy === 'credits_asc' && styles.chipTextActive]}>{t('Beans: Low')}</Text>
                </Pressable>
                </>
                )}
            </View>

            {/* Read State Filter Section */}
            <Text style={styles.optionsLabel}>{t('Read Status')}</Text>
            <View style={styles.chipsRow}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: readFilter === 'all' }}
                    style={[styles.chip, readFilter === 'all' && styles.chipActive]}
                    onPress={() => setReadFilter('all')}
                >
                    <Text style={[styles.chipText, readFilter === 'all' && styles.chipTextActive]}>{t('✓ All')}</Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: readFilter === 'unread' }}
                    style={[styles.chip, readFilter === 'unread' && styles.chipActive]}
                    onPress={() => setReadFilter('unread')}
                >
                    <Text style={[styles.chipText, readFilter === 'unread' && styles.chipTextActive]}>{t('✉ Unread Only')}</Text>
                </Pressable>
            </View>

            {/* People Filter Section */}
            <Text style={styles.optionsLabel}>{t('People')}</Text>
            <View style={styles.chipsRow}>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: peopleFilter === 'all' }}
                    style={[styles.chip, peopleFilter === 'all' && styles.chipActive]}
                    onPress={() => setPeopleFilter('all')}
                >
                    <Text style={[styles.chipText, peopleFilter === 'all' && styles.chipTextActive]}>{t('✓ All')}</Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: peopleFilter === 'friends' }}
                    style={[styles.chip, peopleFilter === 'friends' && styles.chipActive]}
                    onPress={() => setPeopleFilter('friends')}
                >
                    <Text style={[styles.chipText, peopleFilter === 'friends' && styles.chipTextActive]}>{t('👫 Friends Only')}</Text>
                </Pressable>
            </View>

            {/* Reset Footer */}
            <View style={styles.optionsFooter}>
                <Pressable accessibilityRole="button" style={styles.resetBtn} onPress={resetFilters}>
                    <Text style={styles.resetBtnText}>{t('Reset Defaults')}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" style={styles.closeBtn} onPress={() => setShowOptions(false)}>
                    <Text style={styles.closeBtnText}>{t('✕ Close')}</Text>
                </Pressable>
            </View>
        </View>
            ) : null;

    const listEmpty = actionRequired.length === 0 ? (
        <View style={styles.emptyContainer}>
            <MaterialCommunityIcons name="message-outline" size={48} color={colors.border.strong} />
            <Text style={styles.emptyText}>{t('No conversations yet.')}</Text>
            <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/(tabs)/market')}
                style={{ marginTop: 12, backgroundColor: colors.accent.fill, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 8 }}
            >
                <Text style={{ color: colors.text.onAccent, fontWeight: 'bold' }}>{t('Browse Market')}</Text>
            </Pressable>
        </View>
    ) : null;

    // The tab's top: the Chats · Forum switch in the title's place where this community's forum is on (no height added:
    // components/ChatFrameSwitch.tsx), else the title "Chat". The smoke flow finds either by the same selector.
    const tabTop = (testID?: string) => (sides.length
        ? <ChatFrameSwitch sides={sides} side={side} onChange={setPickedSide} testID="page-title-talk" />
        : <PageTitle title={t('Chat')} testID={testID} />);

    if (side === 'forum') {
        // The Forum side: the forum's own pane (slice F3 fills it), under the same switch.
        return (
            <View style={styles.safeArea}>
                {tabTop('page-title-talk')}
                <ForumPane />
            </View>
        );
    }

    if (talkView === 'groups') {
        const paneState = yourGroupsPaneState(yourGroups, yourGroupsLive.error);
        const hasAny = paneState === 'list' || groupsHeld.length > 0;
        return (
            <View style={styles.safeArea}>
                {/* Keyed on empty/non-empty so flipping between them starts from the top. */}
                <Animated.ScrollView
                    key={hasAny ? 'list' : 'empty'}
                    contentContainerStyle={{ paddingBottom: 100 }}
                    refreshControl={<RefreshControl refreshing={groupsPull.refreshing} onRefresh={groupsPull.onRefresh} tintColor={colors.brand.primary} colors={[colors.brand.primary]} />}
                >
                    {tabTop()}
                    {talkSwitch}
                    {/* The empty state has its own "Find a group to join". */}
                    {(hasAny || (findGroups && paneState !== 'empty')) && (
                        <View style={styles.groupsActions}>
                            {findGroups && <FindGroupsButton onPress={() => router.push(FIND_GROUPS_HREF)} />}
                            {hasAny && <NewGroupButton onPress={createGroup.open} compact />}
                        </View>
                    )}
                    {paneState === 'loading' && <YourGroupsLoading />}
                    {paneState === 'error' && <YourGroupsError message={yourGroupsLive.error || t('Could not load your groups.')} onRetry={groupsPull.onRefresh} />}
                    {hasAny && <YourGroupsRows items={groupsShown} myPubkey={identity?.publicKey} showUnread />}
                    {paneState === 'empty' && !hasAny && <YourGroupsEmpty onNew={createGroup.open} onFindGroups={() => router.push(FIND_GROUPS_HREF)} />}
                </Animated.ScrollView>
                {createGroup.modal}
            </View>
        );
    }

    if (talkView === 'people') {
        return (
            <View style={styles.safeArea}>
                {tabTop('page-title-talk')}
                {talkSwitch}
                <PeopleScreen />
            </View>
        );
    }

    return (
        <View style={styles.safeArea}>
            {/* The large "Talk" title replaces the old "Inbox" heading (one title per page). It, the switch
                and the search row sit over the list and ride away with it (QuickReturnBlock); the
                compose button lives in the search row, so it comes back with the first scroll up. */}
            <View style={{ flex: 1, overflow: 'hidden' }}>
            <QuickReturnBlock qr={qr} title={tabTop('page-title-talk')} below={optionsDrawer}>
            {talkSwitch}
            {/* Search, Sort, and Filter row */}
            <View style={styles.searchBarRow}>
                <View style={styles.searchContainer}>
                    <MaterialCommunityIcons name="magnify" size={20} color={colors.text.muted} style={styles.searchIcon} />
                    <TextInput
                        accessibilityLabel={t('Search chats, posts, partners')}
                        style={styles.searchInput}
                        // On its one line: the long words only where the box is wide enough for them (walk-s6: "Search ch").
                        onLayout={(e) => { const w = Math.floor(e.nativeEvent.layout.width); setSearchRoom((prev) => (prev === w ? prev : w)); }}
                        placeholder={wordsThatFit([t('Search chats, posts, partners...'), t('Search')], searchRoom, SEARCH_FONT_SP, fontScale)}
                        placeholderTextColor={colors.text.muted}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        onFocus={() => setSearchFocused(true)}
                        onBlur={() => setSearchFocused(false)}
                    />
                    {searchQuery.trim() !== '' && (
                        <Pressable accessibilityRole="button" accessibilityLabel={t('Clear search')} onPress={() => setSearchQuery('')} style={styles.clearBtn}>
                            <MaterialCommunityIcons name="close-circle" size={18} color={colors.text.muted} />
                        </Pressable>
                    )}
                </View>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('Filter and sort')}
                    accessibilityState={{ selected: showOptions || activeFiltersCount > 0 }}
                    style={[styles.optionsToggleBtn, (showOptions || activeFiltersCount > 0) && styles.optionsToggleBtnActive]}
                    onPress={() => setShowOptions(!showOptions)}
                >
                    <MaterialCommunityIcons name="tune-variant" size={20} color={showOptions || activeFiltersCount > 0 ? colors.text.onAccent : colors.text.secondary} />
                    {activeFiltersCount > 0 && (
                        <View style={styles.filterBadge}>
                            <Text style={styles.filterBadgeText}>{activeFiltersCount}</Text>
                        </View>
                    )}
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={hasContacts ? t('Contacts') : t('Import contacts')} testID="contacts-button" hitSlop={2} style={styles.optionsToggleBtn} onPress={openContacts}>
                    <MaterialCommunityIcons name={hasContacts ? 'account-multiple-outline' : 'account-multiple-plus-outline'} size={22} color={colors.text.secondary} />
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t('New message')} style={[styles.optionsToggleBtn, { backgroundColor: colors.accent.tint }]} onPress={() => {
                    if (Platform.OS === 'web') {
                        const val = window.prompt(t('Enter PubKey or Callsign:'));
                        if (val) router.push(`/chat/${val}`);
                    } else {
                        router.push('/new-message');
                    }
                }}>
                    <MaterialCommunityIcons name="pencil-outline" size={22} color={colors.accent.primary} />
                </Pressable>
            </View>
            {/* The Contacts button's one-time line (design §3.1): the icon has no words, so these say what it is, until used or closed. */}
            {contactsHint && messagesFilter !== 'requests' && (
                <View style={styles.contactsLine} testID="contacts-hint">
                    <Text style={styles.contactsLineText}>
                        <Text style={styles.contactsLineBold}>{t('Bring your contacts with you.')}</Text> {t('A private list only you can open, on any phone.')}
                    </Text>
                    <View style={styles.contactsLineRow}>
                        <Pressable accessibilityRole="button" style={styles.contactsLineBtn} onPress={openContacts}>
                            <Text style={styles.contactsLineBtnText}>{hasContacts ? t('Contacts') : t('Import contacts')}</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel={t('About your private contacts')} style={styles.contactsIconBtn} onPress={() => setContactsInfo(true)}>
                            <MaterialCommunityIcons name="information-outline" size={22} color={colors.text.body} />
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel={t('Dismiss')} style={[styles.contactsIconBtn, { marginLeft: 'auto' }]} onPress={contactsHintDone}>
                            <MaterialCommunityIcons name="close" size={22} color={colors.text.muted} />
                        </Pressable>
                    </View>
                </View>
            )}
            {/* A list that came back from a community's copy to a phone that held none (design §4.5). */}
            {!!contactsRecord?.back && identity && messagesFilter !== 'requests' && (
                <View style={[styles.contactsLine, styles.contactsLineRow, { marginTop: 0 }]} accessibilityRole="text" testID="contacts-back">
                    <Text style={[styles.contactsLineText, { flex: 1 }]}>{tn(contactsRecord.back, 'Your contacts are back: {n} person.', 'Your contacts are back: {n} people.')}</Text>
                    <Pressable accessibilityRole="button" accessibilityLabel={t('Dismiss')} style={styles.contactsIconBtn} onPress={() => { void backLineSeen(identity); }}>
                        <MaterialCommunityIcons name="close" size={22} color={colors.text.muted} />
                    </Pressable>
                </View>
            )}
            {/* One row per other community where messages wait (design R6): lands in that community's Talk. */}
            {messagesFilter !== 'requests' && (
                <OtherCommunityNotices notices={otherNotices} busy={switchingCommunity} onOpen={(url) => void openOtherCommunity(url)} note={switchNote} />
            )}
            {/* One row for every kind of outside request (Marty, 1 Nov 2026). Marty, 19 Nov 2026, after Damo's global test ("I
                thought that was a heading for the chat not a menu!!!"): it shows how many wait and a small red dot until the list
                is opened, which replaced his 1 Nov "no count and no badge until one is accepted" for this row alone. Still no
                push, and nothing in the app-icon badge, the tab's badge or the unread count: a stranger's line must not ring a
                phone set to another community (components/MessageRequestsRow.tsx). */}
            {requestsHere && messagesFilter !== 'requests' && (
                <MessageRequestsRow count={requestsCount} unseen={requestsUnseenNow} onPress={() => setMessagesFilter('requests')} />
            )}
            </QuickReturnBlock>
            {requestsShown && requestsHere ? (
                <MessageRequestsPane
                    entries={requestsHere.conversations}
                    count={requestsHere.count}
                    elsewhere={movesElsewhere}
                    onOpenElsewhere={(place) => void openOtherCommunity(place.url, 'requests')}
                    inPlace={requestsInPlace}
                    onOpenInPlace={openRequestInPlace}
                    onAcceptedInPlace={(entry, place) => {
                        setMessagesFilter('all');
                        openRequestInPlace(entry, place);
                    }}
                    elsewhereBusy={switchingCommunity}
                    elsewhereNote={switchNote}
                    outside={outsideRequests}
                    onOpenOutside={(c) => router.push(outsideChatHref(c))}
                    guestInvites={guestInvites}
                    onOpenGuest={(c) => router.push(`/guest-chat/${encodeURIComponent(c.id)}`)}
                    identity={identity}
                    qr={qr}
                    onOpen={(entry) => router.push(`/chat/${entry.id}`)}
                    onAccepted={(entry) => {
                        setMessagesFilter('all');
                        router.push(`/chat/${entry.id}`);
                        if (identity?.publicKey) void syncMessages(identity.publicKey);
                    }}
                    onChanged={() => {
                        if (identity?.publicKey) void syncMessages(identity.publicKey);
                        readInPlaceAgain();
                    }}
                    onBack={() => setMessagesFilter('all')}
                />
            ) : (
                <Animated.FlatList
                    ref={listRef}
                    {...qr.listProps}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    data={regularConversations}
                    keyExtractor={(item: any) => item.id}
                    renderItem={renderItem}
                    ListHeaderComponent={listHeader}
                    contentContainerStyle={[styles.list, { paddingTop: styles.list.paddingTop + qr.listInset }]}
                    showsVerticalScrollIndicator={false}
                    refreshControl={
                        <RefreshControl
                            refreshing={chatsPull.refreshing}
                            onRefresh={chatsPull.onRefresh}
                            tintColor={colors.brand.primary}
                            colors={[colors.brand.primary]}
                            // Below the controls, not behind them (as the Market's).
                            progressViewOffset={qr.listInset}
                        />
                    }
                    ListEmptyComponent={listEmpty}
                />
            )}
            </View>

            <ContactsInfoSheet visible={contactsInfo} onClose={() => setContactsInfo(false)} />
        </View>
    );
}
