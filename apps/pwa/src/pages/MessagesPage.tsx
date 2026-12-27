/**
 * MessagesPage — Conversations list + chat view
 *
 * Two modes:
 *  - List: shows all conversations with last message preview
 *  - Chat: shows messages in a conversation with send input
 */

import { Fragment, useState, useEffect, useLayoutEffect, useRef, useMemo, type CSSProperties, type ReactNode } from 'react';
import {
    getConversations, getConversationMessages, createConversationApi, decideMessageRequest,
    sendMessageApi, editMessageApi, toggleMessageReactionApi, getMessageAttachmentApi,
    markConversationReadApi, getMyMarketplaceTransactions, completeMarketplaceTransaction, cancelMarketplaceTransaction,
    getEventChat, getGroupChat, getGroupMembers, groupKeysNet, getFriends,
    deleteMessageApi, removeGroupChatMessage, muteChatApi, type YourChatMute,
    type Conversation, type ApiMessage, type Member, type MarketplaceTransaction, type GroupChatAnswer, type FriendEntry, type DmRequestEntry,
} from '../lib/api';
import { requestsWaitingOnGlobal } from '../lib/show-on-global';
import { requestModeOf, requestAfterRead, requestAfterOwnLine, requestTakesPhoto, requestPendingRefusal, requestReportNotSentWords, REQUEST_CARDS_SHOWN } from '../lib/dm-requests';
import { MessageRequestsList, RequestActions, closedPhotoWords, useRequestPreviews } from '../components/MessageRequests';
import { useNotifyLine, type NotifyLineOffer } from '../components/NotifyLine';
import { OutsideChatRow, OutsideChatThread, OutsideRequestCard, outsideRoundNow } from '../components/OutsideChats';
import { GuestChatRow, GuestChatThread, GuestInvitationCard, guestChatAsListed, useGuestChats } from '../components/GuestChats';
import { guestRowsKnown } from '../lib/guest-chat-live';
import { guestChatListed, isOwnEmptyRequest, requestsRowCount, requestsPillText } from '@beanpool/core';
import { notSeenInThread, notSeenWords } from '@beanpool/core';
import { isTombstone, messageActions, type ChatViewer } from '@beanpool/core';
import { useRequestsUnseen } from '../lib/requests-seen';
import { AddressCardPanel } from '../components/AddressCardPanel';
import { OUTSIDE_CHATS_EVENT, chatsShown, outsideContext } from '../lib/outside-mail';
import { messageOnWeb, type ListedChats } from '../lib/message-anyone';
import type { OutsideChat } from '../lib/outside-chat-store';
import { ChatPhotoViewer } from '../components/ChatPhotoViewer';
import { ChatImageBubble, ChatPhotoShown } from '../components/ChatImageBubble';
import { useChatFollowsEnd } from '../lib/chat-follow-end';
import { AboutCard, AboutChipBar } from '../components/ChatAbout';
import { iRated, tradeOfReleaseLine, unratedTradeWith } from '../lib/trade-review';
import {
    decodePlaintext, checkDmThread, openDmLine, dmAfterReference, dmLineMarkText, dmLineShownText, dmLineIsUnattributed, dmReplyToOf,
    dmThreadInShownOrder, dmQuoteFrom, dmQuoteLabel, newDmMessageId, isEncryptedNonce, DM_LINE_DELETED_TEXT, DM_LINE_NOT_VERIFIED_TEXT, type DMKeyContext,
} from '../lib/e2e-crypto';
import { chatAuthorWords, chatLineWords } from '../lib/chat-line-words';
import { dmKeyContext, dmListedPeer, lockForDm, lineMetadata, payloadForChat, isDmNotLocked, DmNotLockedError, dmNotLockedLine, isNodeReadableChat, type DmLineSeal, type LockedLine } from '../lib/dm-lock';
import { chatAboutDrafts, chatAboutOfLine, hasChatAbout, metadataWithAbout, sealChatAbout, type ChatAbout, formatHundredths, dealChatLine, titledDealLine, cancelDealQuestion, dealCancelledLine, heldChipLine, DEAL_WORDS } from '@beanpool/core';
import { holdConversation, lockedGroupsOrNull, sendRouteOf, groupIdKey, startedDm, GROUP_HOLD_STARTED_DM_TEXT, GROUP_HOLD_UNREAD_TEXT, GROUP_HOLD_UNREAD_OPEN_TEXT, GROUP_CHAT_IS_DM_TEXT } from '../lib/group-hold';
import { encodePlaintext } from '../lib/e2e-crypto';
import { groupKeyring, GroupChatKeyError, GroupKeysRequestError, GROUP_KEY_WAITING_TEXT, type GroupKeyring } from '../lib/group-chat-keys';
import { chatListKeeps, chatListMatches, chatListSortAllowed, heldDealsByPeer, NO_CHAT_LIST_FILTERS, rowTime, sortChatRows, type ChatListFilters } from '@beanpool/core';
import { indexedDbGroupLockStore } from '../lib/group-chat-lock-store';
import {
    chatIsLocked, groupChatNotice, groupChatSendPlan, heldGroupRefusal, sendSealedGroupLine, editSealedGroupLine, openGroupThread,
    groupLineShown, groupRemovedRuns, getDecryptedGroupAttachment, getDecryptedGroupVoice, reportSealedGroupLine, GROUP_CHAT_OLD_NODE_NOTICE, type GroupLineShown,
    type OpenedGroupThread,
} from '../lib/group-chat-lines';
import { browserRecordsVoice, nodeTakesVoice, openDmVoiceLine, VoiceNotSentError, VOICE_WORDS } from '../lib/voice';
import { setVoiceOrder, stopVoicePlayer } from '../lib/voice-player';
import { VoiceBubble } from '../components/VoiceBubble';
import { useVoiceRecorder, VoiceMicButton, VoiceRecorderBar, VoiceRecorderNote } from '../components/VoiceRecorder';
import { sealDmVoice, VoiceRefusedError, VOICE_LINES_WORDS, VOICE_MIME, type VoiceInput } from '@beanpool/core';
import { resizePhotoFile } from '../lib/photo-resize';
import {
    usePendingChatLines, sendChatLine, retryChatLine, discardChatLine, forgetLinesWithRows, noteChatRead, lineAfter, chatSettled,
    noteChatOnScreen, isChatOnScreen, isPendingChatLine, type NewChatLine, type SendChatLine,
} from '../lib/pending-chat-lines';
import { searchShownLines, GROUP_LINE_UNVERIFIED_NAME, type DisplayRosterRow } from '../lib/group-line-display';
import { type BeanPoolIdentity } from '../lib/identity';
import { resolveAvatarUrl } from '../lib/avatar';
import { onSyncActivity, socketIsAlive } from '../lib/sync';
import { registerLivePostTie, conversationTie } from '../lib/live-posts';
import { consumeChatPrefill } from '../lib/archetypes';
import { isUserBlocked, getBlockedUsers, onBlocklistUpdated } from '../lib/blocklist';
import { MemberSheet, type MemberSheetKind } from '../components/MemberSheet';
import { withJitter } from '../lib/jitter';
import { imageFromTransfer, dragCarriesFile, chatImageRefusal, NODE_READABLE_NO_PHOTOS_TEXT } from '../lib/chat-image-transfer';
import { nodeRefusal } from '../lib/node-refusal';
import { useMembersOnDemand, useMemberSearch, memberKeysBatches, membersByKeys, getMembersWhole, MEMBERS_SEARCH_MIN_CHARS } from '../lib/members-on-demand';
import { ReportModal } from '../components/ReportModal';
import { reportDmLine, reportRequestAndBlock } from '../lib/dm-line-report';
import { ChatConfirmDialog } from '../components/ChatConfirmDialog';
import { ChatDealStrip } from '../components/ChatDealStrip';
import { ChatMenuModal } from '../components/ChatMenuModal';
import { DmChatMenu } from '../components/DmChatMenu';
import { ContactsPage } from './ContactsPage';
import { clearContactsRestored, openContacts, useContacts } from '../lib/contacts-store';
import { isMuted, groupHeaderDetail, chatMuteFromAnswer } from '../lib/chat-mute';
import { EventChat } from '../components/EventChat';
import { notifyConversationRead } from '../lib/conversation-read';
import { FoldedChatText } from '../components/FoldedChatText';
import { ChatTick } from '../components/ChatTick';
import { CopyMessageButton } from '../components/CopyMessageButton';
import { copyableChatText } from '../lib/copy-chat-text';
import { CreateGroupModal } from '../components/CreateGroupModal';
import { groupsUnreadCount, isGroupLikeChat, isMutedNow, type ConversationTab } from '../lib/conversation-tabs';
import { chatListAskBegins, chatListRowMovedAt, noteLineSentHere, orderChatList, settleChatListSends, useChatListSends } from '../lib/chat-list-order';
import { ListPhoto } from '../components/ListPhoto';
import { ChatListPanes, ChatListTools } from '../components/ChatListTools';
import { lastLineKindWords } from '../lib/chat-list-row';
import { useChatBack, useOverChat } from '../lib/chat-back';
import { chatDayStarts } from '../lib/chat-days';
import { ChatDayPill, ChatLineTime } from '../components/ChatLineTimes';
import { bundledGroupEmblem, dealMoves, dealStep, dealsNeedingMe, formatDate, itemTrustLine, groupClosedShown, groupNameShown, ledgerPeerName, messageBackstopDue, MESSAGE_BACKSTOP_TICK_MS, removedRunText, t, tn, word, type WordKey } from '@beanpool/core';
import { systemLineColours } from '../lib/systemLineColours';
import { readsOwn, useCommunityInfo } from '../lib/features';
import { useGrowingComposer } from '../lib/use-growing-composer';
import { giftSheetFor } from '../lib/gift-moment';
import { draftKey, draftSent, keepDraft, useKeptDraft } from '../lib/chat-drafts';

const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '😁'];

/**
 * A group chat as this page holds it (lib/group-chat-lines.ts): the node's chat answer, whether it is locked (by the node's
 * word, or by this browser having seen it locked: the sticky lock), its sealed lines opened and named, and the roster
 * the screen shows. Nothing of it is kept beyond the page but the lock store's two facts.
 */
interface GroupChatView {
    id: string;
    answer: GroupChatAnswer | null;
    error: unknown;
    nodeSaysLocked: boolean;
    seenLocked: boolean;
    /** Taken for locked only because this browser's record couldn't be read (lib/group-chat-lines.ts groupChatNotice). */
    lockUnread: boolean;
    thread: OpenedGroupThread | null;
    roster: DisplayRosterRow[];
}

/** Words for a group chat this member can read but not write in (the node's own, GROUP_CHAT_OBSERVER): shown through t(). */
const GROUP_CHAT_WORDS = {
    readOnly: word('Observers can read this chat but not post in it'),
    closed: word('This group was closed by its members: its chat stays to read and takes no new messages.'),
};

/**
 * A listing's or its deal's status on a conversation row's pill, as the phone's (utils/listing-status-words.ts): word()
 * keys written in capitals, shown through t(); a status this build doesn't know is shown as the node wrote it.
 */
const POST_STATUS_WORDS: Readonly<Record<string, WordKey>> = {
    active: word('ACTIVE', 'listing status'),
    pending: word('HELD IN TRUST'),
    completed: word('COMPLETED', 'deal status'),
    cancelled: word('CANCELLED', 'deal status'),
    requested: word('REQUESTED', 'deal status'),
    rejected: word('REJECTED', 'deal status'),
    paused: word('PAUSED', 'listing status'),
};

function postStatusWords(status: string): string {
    return Object.prototype.hasOwnProperty.call(POST_STATUS_WORDS, status) ? t(POST_STATUS_WORDS[status]) : status.toUpperCase();
}

/**
 * The node answered and said no, so it stored nothing. No answer at all, or a proxy's 5xx, doesn't say that: the line may
 * be there.
 */
function nodeSaidNo(err: unknown): boolean {
    const status = (err as { status?: unknown } | null)?.status;
    return !!nodeRefusal(err) || !!requestPendingRefusal(err) || (typeof status === 'number' && status >= 400 && status < 500);
}

/** The one time under a bubble: core's time of day in the member's language ("9:05", as the phone's), empty for an unreadable stamp. */
function messageTime(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : formatDate(d, 'time');
}

/** When a conversation row began, from core's date tables ("14 Oct 2026"), empty for an unreadable stamp. */
function conversationDate(iso: string): string {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : formatDate(d, 'day-month-year');
}

interface Props {
    identity: BeanPoolIdentity;
    openConversationId?: string | null;
    onConversationOpened?: () => void;
    /** `txId`: the deal a listing opens at (the chat's deal strip, as the phone's opens the listing for a deal). */
    onNavigate?: (tab: string, contextId?: string, txId?: string) => void;
    /** A person's profile: a request's sender, from their card or the chat's header in request mode. */
    onOpenProfile?: (pubkey: string) => void;
    /** The Chat tab's Chats · Forum switch (pages/ChatTabPage.tsx, slice T0), drawn at the top of the list only. */
    frame?: ReactNode;
    /**
     * Changes each time the member chooses Chat in the menu while Chat already shows (App's chatHomeNonce): the list again,
     * whatever was open over it (a chat, an outside or guest chat, the address cards, Message requests, New DM, Contacts), with the
     * pane the member picked. A chat's unsent words wait in its box for the next time it opens (lib/chat-drafts.ts).
     */
    homeNonce?: number;
    /** A way in that names a pane ("your groups", unread messages, a request notice): taken once, over whatever is open. */
    openPane?: ConversationTab | null;
    onPaneOpened?: () => void;
    /** False while the Chat tab shows its Forum side over this page: a chat left open here is not on the screen. */
    shown?: boolean;
    /** A chat came onto the screen or left it: below 768 px App gives it the whole screen (slice CH3). */
    onChatPage?: (open: boolean) => void;
    /** People, the third pane of the Chat tab (ChatTabPage): the pane switch shows it where this is given. */
    onPeople?: () => void;
    /** The Groups pane's unread count, for the switch drawn over People while this page is hidden under it. */
    onGroupsUnread?: (count: number) => void;
}

/**
 * The conversations the list shows. A request of the member's own with no line in it, one they cancelled or never wrote in,
 * is no row (core isOwnEmptyRequest), as on the phone.
 */
function listedChats(conversations: Conversation[], me: string): Conversation[] {
    return conversations.filter(c => ((c.unreadCount || 0) > 0 || c.createdAt)
        && !isOwnEmptyRequest(c.request, me, !!c.lastMsgType || !!c.lastMessageAt || (c.unreadCount || 0) > 0));
}

// ⚡ Bolt: O(1) Map lookup helper for transaction seller resolution in system messages
function formatSystemMessage(msg: any, myPubkey: string, userTransactions: any[] | Map<string, MarketplaceTransaction>, dealsById?: Map<string, MarketplaceTransaction>) {
    let metaObj: any = null;
    try {
        if (msg.metadata) metaObj = JSON.parse(msg.metadata);
    } catch {}

    const dealOnPost = (postId?: string): MarketplaceTransaction | undefined => {
        if (!postId) return undefined;
        return userTransactions instanceof Map ? userTransactions.get(postId) : (userTransactions as any[]).find(t => t.postId === postId);
    };
    const getSellerPublicKey = (postId?: string) => dealOnPost(postId)?.sellerPublicKey;

    if (msg.systemType === 'ESCROW_FUNDED') {
        // A per-item deal's trust line carries how many, as its push does (DESIGN-per-item-price-fable.md §2.3): 'Dana took 3 of
        // "Solar Panels". 900 Beans are held in trust.', from the line's own metadata; its deal names the buyer and the listing.
        const deal = typeof metaObj?.transactionId === 'string' ? dealsById?.get(metaObj.transactionId) : undefined;
        const counted = itemTrustLine(metaObj, deal?.buyerCallsign, deal?.postTitle);
        if (counted) return counted;
    }

    // A deal's line (held in trust, released, cancelled, a settled dispute): from its type and data, in the member's
    // language (core deal-chat-lines.ts), never the node's English copy. The provider's key from the deal when the line
    // doesn't carry it. With the listing's title in front, as the phone's chat has it: one chat carries every deal the two have.
    const lineDeal = typeof metaObj?.transactionId === 'string' ? dealsById?.get(metaObj.transactionId) : undefined;
    const dealLine = dealChatLine(msg.systemType, metaObj, myPubkey, metaObj?.sellerPubkey ? null : getSellerPublicKey(metaObj?.postId), lineDeal?.buyerCallsign);
    if (dealLine !== null) return titledDealLine(dealLine, (lineDeal ?? dealOnPost(metaObj?.postId))?.postTitle);

    // Fallback: clean up Ʀ or R in the ciphertext
    let txt = msg.ciphertext || '';
    if (txt.includes('Ʀ')) {
        txt = txt.replace(/Ʀ(\d+)/g, '$1 Beans').replace(/Ʀ/g, 'Beans');
    }
    if (txt.includes('Payment of R')) {
        txt = txt.replace(/Payment of R(\d+) released to the provider\./g, (_: string, amt: string) => {
            const sellerPubkey = metaObj?.sellerPubkey || getSellerPublicKey(metaObj?.postId);
            const isSeller = sellerPubkey === myPubkey;
            return isSeller
                ? tn(Number(amt), 'Payment of {n} Bean released to you.', 'Payment of {n} Beans released to you.', { n: amt })
                : tn(Number(amt), 'Payment of {n} Bean released to the provider.', 'Payment of {n} Beans released to the provider.', { n: amt });
        });
        txt = txt.replace(/R(\d+) has been placed in escrow\./g, (_: string, amt: string) => tn(Number(amt), '{n} Bean held in trust.', '{n} Beans held in trust.', { n: amt }));
    }
    return txt;
}

/**
 * A locked group chat's photo (DESIGN-group-chat-photos-fable.md §2.3), opened once per line, signer and epoch by `open`
 * (lib/group-chat-lines.ts getDecryptedGroupAttachment): only after its words opened, under the key and signer that opened
 * them, so no other line's, chat's or sender's picture can stand in for it. Drawn as a DM's photo is.
 */
function GroupChatImageBubble({ photoKey, open, onOpen }: { photoKey: string; open: () => Promise<string | null>; onOpen?: (uri: string) => void }) {
    const [uri, setUri] = useState<string | null>(null);
    const [failed, setFailed] = useState(false);
    const openRef = useRef(open);
    openRef.current = open;
    useEffect(() => {
        let active = true;
        setUri(null);
        setFailed(false);
        openRef.current()
            .then((u) => { if (active) { if (u) setUri(u); else setFailed(true); } })
            .catch(() => { if (active) setFailed(true); });
        return () => { active = false; };
    }, [photoKey]);
    return <ChatPhotoShown uri={uri} failed={failed} onOpen={onOpen} />;
}


/** A tab flicked back and forth asks global at most this often (the phone's ASK_EVERY_MS, apps/native utils/global-requests.ts). */
const ASK_GLOBAL_EVERY_MS = 5 * 60 * 1000;

/**
 * A chat row's chip for the deals with this person that need me: Release Beans where every one is a release of Beans, Mark
 * as done where every one is a free deal's (nothing held), else Action Required.
 */
function dealsToActChip(deals: readonly MarketplaceTransaction[], me: string): string {
    const n = deals.length;
    if (deals.every(tx => dealStep(tx, me).state === 'to-release')) {
        if (deals.every(tx => tx.amount_c === 0)) return tn(n, DEAL_WORDS.markDoneCount.one, DEAL_WORDS.markDoneCount.other);
        if (deals.every(tx => tx.amount_c !== 0)) return tn(n, 'Release Beans ({n})', 'Release Beans ({n})');
    }
    return tn(n, 'Action Required ({n})', 'Action Required ({n})');
}

export function MessagesPage({ identity, openConversationId, onConversationOpened, onNavigate, onOpenProfile, frame, homeNonce, openPane, onPaneOpened, shown = true, onChatPage, onPeople, onGroupsUnread }: Props) {
    const [conversations, setConversations] = useState<Conversation[]>([]);
    // The message requests waiting for this member (lib/dm-requests.ts), as the node lists them apart from their chats;
    // null where the community has requests off (its list has no `requests`).
    const [requests, setRequests] = useState<{ count: number; conversations: DmRequestEntry[] } | null>(null);
    // Requests waiting on the global community for a member who takes questions there (lib/show-on-global.ts): behind the same row.
    // Undefined until global has answered (or while an ask with nothing heard before goes unanswered): not known, which the
    // row's red dot leaves out, where a 0 would read as a fall and bring the dot back on every visit (PR #3298 review). Kept
    // with the account it was asked for, so another account on this page reads not known from its first render, never the
    // last one's count (the dot's mark is written in that same commit).
    const [globalHeard, setGlobalHeard] = useState<{ publicKey: string; found: { count: number; href: string } | null } | null>(null);
    const onGlobal = globalHeard?.publicKey === identity.publicKey ? globalHeard.found : undefined;
    // When global was last asked. The card opens global in a new tab and this page stays up, so what the member answers there is
    // heard when the tab comes back. Going to global lets go of this, or a quick answer would wait out the 5 minutes.
    const askedGlobalAt = useRef(0);
    useEffect(() => {
        let gone = false;
        let shown: { count: number; href: string } | null | undefined;
        let newest = 0;
        const ask = () => {
            const asking = ++newest;
            askedGlobalAt.current = Date.now();
            void requestsWaitingOnGlobal(identity, shown).then((found) => {
                if (gone || asking !== newest) return;
                shown = found;
                setGlobalHeard(found === undefined ? null : { publicKey: identity.publicKey, found });
            });
        };
        const tabBack = () => {
            if (document.visibilityState === 'visible' && Date.now() - askedGlobalAt.current >= ASK_GLOBAL_EVERY_MS) ask();
        };
        ask();
        document.addEventListener('visibilitychange', tabBack);
        return () => {
            gone = true;
            document.removeEventListener('visibilitychange', tabBack);
        };
    }, [identity]);
    // Their cards' lines as read, kept here so a chat opened from a card and Back reads none of them again.
    const requestPreviews = useRequestPreviews();
    // A listing the viewer has a conversation about is not applied from the live feed: this list shows its title
    // and status, and only the refresh re-reads them, so the change rings the doorbell (lib/live-posts).
    // Set in the commit, not in a later effect, so a push landing in between is tested against this list.
    const conversationsRef = useRef<Conversation[]>([]);
    useLayoutEffect(() => { conversationsRef.current = conversations; }, [conversations]);
    useEffect(() => registerLivePostTie(conversationTie(() => conversationsRef.current)), []);
    const [userTransactions, setUserTransactions] = useState<MarketplaceTransaction[]>([]);
    // Chats with people in other communities (X4), kept in this browser only (lib/outside-chat-store.ts): read from it, and a
    // round of the mailbox now and every half minute while this page is open and seen (the round asks nothing where the
    // community doesn't take them). A request among them waits behind the one "Message requests" row. None with someone the
    // account blocked (lib/outside-mail.ts chatsShown), whatever state their chat is in here.
    const [outsideChats, setOutsideChats] = useState<OutsideChat[]>([]);
    const [openOutside, setOpenOutside] = useState<string | null>(null);
    const [showCard, setShowCard] = useState(false);
    useEffect(() => {
        let alive = true;
        const read = () => {
            void outsideContext().then((ctx) => (ctx ? chatsShown(ctx) : []))
                .then((list) => { if (alive) setOutsideChats(list); }, () => {});
        };
        read();
        // outsideRoundNow never throws: the outside mailbox can never take Chat down.
        void outsideRoundNow().then(read);
        const timer = setInterval(() => { if (document.visibilityState !== 'hidden') void outsideRoundNow().then(read); }, 30_000);
        window.addEventListener(OUTSIDE_CHATS_EVENT, read);
        return () => { alive = false; clearInterval(timer); window.removeEventListener(OUTSIDE_CHATS_EVENT, read); };
    }, [identity.publicKey]);
    const outsideRequests = outsideChats.filter((c) => c.state === 'request');
    // Group chats hosted by other communities, as a guest (G2), kept in this browser only; an invitation waits behind the same row.
    const guestChats = useGuestChats(identity.publicKey);
    const guestInvites = guestChats.filter((c) => c.state === 'invited');
    const [openGuest, setOpenGuest] = useState<string | null>(null);
    // The pages drawn before an open chat: an outside or a guest chat, the address cards, New message and Contacts.
    const closePagesOver = () => { setOpenOutside(null); setOpenGuest(null); setShowCard(false); setShowNewDm(false); setShowContacts(null); };
    // A way in that names a conversation (a notice, a profile's Message) is never held behind one of them.
    useEffect(() => { if (openConversationId) closePagesOver(); }, [openConversationId]);
    // Chat chosen in the menu while Chat shows (homeNonce): back to the list. Counted, so a chat a way in was still finding
    // when the member chose Chat (the effect below, after its reads) does not open over the list they asked for.
    const homeSeenRef = useRef(homeNonce);
    const homeCountRef = useRef(0);
    // `requests` (a request notice): Messages, whose top row opens them, or Message requests as it is where that shows.
    const [activeTab, setActiveTab] = useState<ConversationTab>(openPane === 'groups' ? 'groups' : 'messages');
    // A way in that names a pane (the bell's rows): while Chat already shows, it closes what is open over the list first.
    const shownRef = useRef(false);
    useEffect(() => {
        if (openPane) {
            if (shownRef.current) backToList();
            setActiveTab((tab) => (openPane !== 'requests' ? openPane : tab === 'requests' ? tab : 'messages'));
            onPaneOpened?.();
        }
        shownRef.current = true;
    }, [openPane]);
    // Requests turned off while the member is on them: the row goes, so the list goes back to Messages.
    useEffect(() => { if (!requests && !onGlobal && !outsideRequests.length && !guestInvites.length && activeTab === 'requests') setActiveTab('messages'); }, [requests, onGlobal, outsideRequests.length, guestInvites.length, activeTab]);
    // Messages' search and "Filter and sort" (core chat-list-view.ts, the phone's rules).
    const [listQuery, setListQuery] = useState('');
    const [listFilters, setListFilters] = useState<ChatListFilters>({ ...NO_CHAT_LIST_FILTERS });
    const [filterSheetOpen, setFilterSheetOpen] = useState(false);
    // The member's friends' keys for "Friends Only", read while the sheet is open or the choice is on.
    const [friendKeys, setFriendKeys] = useState<ReadonlySet<string> | 'failed' | null>(null);
    const wantsFriends = filterSheetOpen || listFilters.friendsOnly;
    useEffect(() => {
        if (!wantsFriends) return;
        let cancelled = false;
        Promise.resolve()
            .then(() => getFriends(identity.publicKey))
            .then((list) => { if (!cancelled) setFriendKeys(new Set((Array.isArray(list) ? list : []).map((f) => f.publicKey))); })
            .catch(() => { if (!cancelled) setFriendKeys((held) => (held instanceof Set ? held : 'failed')); });
        return () => { cancelled = true; };
    }, [wantsFriends, identity.publicKey]);
    // The Message requests row's count and red dot (core dm-requests.ts requestsRowCount, lib/requests-seen.ts): every kind
    // waiting behind the row; the dot goes once the list has been open since the newest came.
    const requestsWaiting = { here: requests, onGlobal: onGlobal === undefined ? null : onGlobal?.count ?? 0, outside: outsideRequests, guestInvites };
    const requestsRowTotal = requestsRowCount(requestsWaiting);
    const requestsUnseenNow = useRequestsUnseen(identity.publicKey, requestsWaiting,
        activeTab === 'requests' && (!!requests || !!onGlobal || outsideRequests.length > 0 || guestInvites.length > 0));
    // Groups' "New group": the form Commons uses, opened here (the phone's Talk → Groups).
    const [showCreateGroup, setShowCreateGroup] = useState(false);
    // An enterprise holds Beans and its form asks for a goal in Beans: no bridge to Start something on a community with
    // Beans off (the phone's CreateGroupModal, and Commons' own Create form). Unknown counts as on, as everywhere.
    const communityInfo = useCommunityInfo();
    const beansOn = communityInfo?.features?.beans !== false;
    // Voice messages (V4): the microphone only where this community says it takes voice lines (lib/voice.ts nodeTakesVoice),
    // and only where this browser writes AAC in .m4a; read once, as the browser's abilities don't change while the page is open.
    const nodeVoice = nodeTakesVoice(communityInfo);
    const communityInfoRef = useRef(communityInfo);
    communityInfoRef.current = communityInfo;
    const [voiceRecordable] = useState(() => browserRecordsVoice());
    const [activeConv, setActiveConv] = useState<Conversation | null>(null);
    const [messages, setMessages] = useState<ApiMessage[]>([]);
    // The DM whose lines have arrived: the pinned Rate your partner waits for them, so it never flashes over its own line.
    const [loadedDmId, setLoadedDmId] = useState<string | null>(null);
    const [groupChat, setGroupChat] = useState<GroupChatView | null>(null);
    // In-thread search (design §10): over the loaded thread only, in this browser.
    const [chatSearch, setChatSearch] = useState<string | null>(null);
    // Full-screen photo viewer (parity gap 4): the photo tapped in the thread.
    const [viewerUri, setViewerUri] = useState<string | null>(null);
    useEffect(() => { setViewerUri(null); }, [activeConv?.id]);
    const activeConvRef = useRef<Conversation | null>(null);
    useLayoutEffect(() => { activeConvRef.current = activeConv; }, [activeConv]);
    // Back from a chat lands on the pane that lists it, however it was opened (a notice, Commons, Home). A request's own
    // chat stays with the requests.
    useEffect(() => {
        if (!activeConv) return;
        const pane = isGroupLikeChat(activeConv) ? 'groups' : 'messages';
        setActiveTab((tab) => (tab === 'requests' ? tab : pane));
    }, [activeConv?.id]);
    // Whether the open DM still waits on the other person reading the member's newest line. No doorbell rings for a read
    // (POST /api/messages/mark-read broadcasts nothing), so while a "✓" can still turn "✓✓" the backstop below reads every
    // 30 s, as it did before slice L0, socket or not (review of #2558).
    const awaitingPeerReadRef = useRef(false);
    useLayoutEffect(() => {
        const me = identity?.publicKey;
        if (!me || activeConv?.type !== 'dm') { awaitingPeerReadRef.current = false; return; }
        const ownNewest = messages.reduce((at, m) => m.authorPubkey === me ? Math.max(at, new Date(m.timestamp).getTime()) : at, -Infinity);
        const peerRead = activeConv.peerLastReadAt ? new Date(activeConv.peerLastReadAt).getTime() : -Infinity;
        awaitingPeerReadRef.current = ownNewest > peerRead;
    }, [messages, activeConv?.type, activeConv?.peerLastReadAt, identity?.publicKey]);
    const markingReadRef = useRef<Set<string>>(new Set());
    // Chats a mark was asked for while one was out: a line can land after the node handled that one, so it runs once more.
    const markAgainRef = useRef<Set<string>>(new Set());
    const markReadIfNeeded = async (convId: string, initialUnread?: number) => {
        if (!identity?.publicKey) return;
        const row = conversationsRef.current.find(c => c.id === convId);
        const unread = Math.max(
            initialUnread ?? 0,
            row?.unreadCount ?? 0,
            (activeConvRef.current?.id === convId ? activeConvRef.current.unreadCount : 0) ?? 0,
        );
        if (unread <= 0) return;
        if (markingReadRef.current.has(convId)) {
            markAgainRef.current.add(convId);
            return;
        }
        markingReadRef.current.add(convId);
        try {
            await markConversationReadApi(identity.publicKey, convId);
            setConversations(prev => prev.map(c => c.id === convId ? { ...c, unreadCount: 0 } : c));
            setActiveConv(prev => (prev && prev.id === convId ? { ...prev, unreadCount: 0 } : prev));
            notifyConversationRead(convId);
        } catch {
            // offline: the next poll tries again
        } finally {
            markingReadRef.current.delete(convId);
            if (markAgainRef.current.delete(convId) && activeConvRef.current?.id === convId) void markReadIfNeeded(convId, 1);
        }
    };
    // Keys handed to members who lack them, once per group per page (GroupKeyring.serveMissing).
    const servedMissingRef = useRef<Set<string>>(new Set());
    const [draft, setDraft] = useState('');
    const [sending, setSending] = useState(false);
    // The lines this tab is sending (lib/pending-chat-lines.ts): apart from `messages`, and from everything worked out of them.
    const pendingChatLines = usePendingChatLines();
    // The lines this tab sent that the community's list doesn't show yet: their chats sit at the top (lib/chat-list-order.ts).
    const chatListSends = useChatListSends();
    const [showNewDm, setShowNewDm] = useState(false);
    // The member's private contacts (DESIGN-private-contacts-fable.md §3.1, slice C4): the page, opened on its list or on
    // Import. The button reads Import contacts until there is someone in the list; the ⓘ is on that page.
    const [showContacts, setShowContacts] = useState<null | 'list' | 'import'>(null);
    const contacts = useContacts();
    useEffect(() => { void openContacts(identity); }, [identity]);
    const hasContacts = contacts.key === identity.publicKey.toLowerCase() && (contacts.list?.contacts.length ?? 0) > 0;
    const openContactsPage = () => { setShowNewDm(false); setShowContacts(hasContacts ? 'list' : 'import'); };
    const contactsRow = (style: CSSProperties) => (
        <button type="button" data-testid="new-message-contacts" onClick={openContactsPage} style={{
            ...style, display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', minHeight: '44px',
            textAlign: 'left', fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 600, color: 'var(--text-primary)',
        }}>
            <span>{hasContacts ? t('👥 Your contacts') : t('👥 Import contacts')}</span><span aria-hidden="true">›</span>
        </button>
    );
    // New Message's way to someone in another community (X4): their card, or mine. Only where this community takes them.
    const outsideRow = (style: CSSProperties) => (communityInfo?.features as { outsideMessages?: unknown } | undefined)?.outsideMessages !== true ? null : (
        <button type="button" data-testid="new-message-outside" onClick={() => { setShowNewDm(false); setShowCard(true); }} style={{
            ...style, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', width: '100%', minHeight: '44px',
            textAlign: 'left', fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere',
        }}>
            <span><span aria-hidden="true">🌐 </span>{t('Someone in another community')}</span><span aria-hidden="true">›</span>
        </button>
    );
    // Who this page can name: the member directory, or on a community where people are asked for, not read whole
    // (lib/members-on-demand, the worldwide one), the cards asked for by key, as the page needs them (below).
    const [members, setMembers] = useState<Array<Pick<Member, 'publicKey' | 'callsign' | 'avatarUrl'> & { joinedAt?: string }>>([]);
    const membersOnDemand = useMembersOnDemand();
    const membersOnDemandRef = useRef<boolean | null>(null);
    membersOnDemandRef.current = membersOnDemand;
    // The keys asked for on this visit (the node's answer, or a request still out): never asked twice. A failed request
    // takes its keys out again, so the next change asks for them.
    const askedKeysRef = useRef<Set<string>>(new Set());
    const [pickerQuery, setPickerQuery] = useState('');
    const pickerSearch = useMemberSearch(pickerQuery, membersOnDemand === true && showNewDm);
    // The New DM picker's friends with members on demand (design §2.3, review of #1861 N5): the member's own friends
    // list, which carries each friend's name and face, so a friend is offered without being in any card held here.
    // null while it hasn't answered; 'failed' when it couldn't be read.
    const [pickerFriends, setPickerFriends] = useState<FriendEntry[] | null | 'failed'>(null);
    useEffect(() => {
        if (!showNewDm || membersOnDemand !== true) return;
        let cancelled = false;
        setPickerFriends(null);
        // Asked inside the promise, so a read that throws before it starts is "couldn't read" too.
        Promise.resolve()
            .then(() => getFriends(identity.publicKey))
            .then(list => { if (!cancelled) setPickerFriends(Array.isArray(list) ? list : []); })
            .catch(() => { if (!cancelled) setPickerFriends('failed'); });
        return () => { cancelled = true; };
    }, [showNewDm, membersOnDemand, identity.publicKey]);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    // A photo that loads after the thread was scrolled keeps it at its newest line (lib/chat-follow-end.ts).
    const followsEnd = useChatFollowsEnd(messagesEndRef, activeConv?.id ?? null);
    const pollRef = useRef<number | null>(null);
    const [replyToMessage, setReplyToMessage] = useState<ApiMessage | null>(null);
    const replyToRef = useRef(replyToMessage);
    replyToRef.current = replyToMessage;
    const [editingMessage, setEditingMessage] = useState<ApiMessage | null>(null);
    const [activeEmojiPickerId, setActiveEmojiPickerId] = useState<string | null>(null);
    const [activeEditNoticeId, setActiveEditNoticeId] = useState<string | null>(null);
    // Set by the expired Edit button, read once by the notice: focus moves to it on that press only, never on a later render
    const focusEditNoticeRef = useRef(false);
    // Report, Block or Unblock on the person a direct message is with: the one sheet (components/MemberSheet.tsx).
    const [memberSheet, setMemberSheet] = useState<{ kind: MemberSheetKind; pubkey: string; name: string } | null>(null);
    // One line of a locked group chat being reported with its key (group chat photos S6): its report card is open while set.
    const [reportingLine, setReportingLine] = useState<ApiMessage | null>(null);
    // The request whose Report is open: the report card reports its line and blocks its sender (lib/dm-line-report.ts).
    const [reportingRequest, setReportingRequest] = useState<(Conversation & { request: NonNullable<Conversation['request']> }) | null>(null);
    const requestReported = useRef<typeof reportingRequest>(null);
    const [chatMute, setChatMute] = useState<YourChatMute | null>(null);
    const [chatMenuOpen, setChatMenuOpen] = useState(false);
    const [muteDialogOpen, setMuteDialogOpen] = useState(false);
    const [confirmDeleteMsg, setConfirmDeleteMsg] = useState<ApiMessage | null>(null);
    const [confirmRemoveMsg, setConfirmRemoveMsg] = useState<ApiMessage | null>(null);
    const [cancellingRequest, setCancellingRequest] = useState(false);
    const [blocklistVersion, setBlocklistVersion] = useState(0);
    const draftRef = useRef<HTMLTextAreaElement>(null);
    const activeConvIdRef = useRef<string | null>(null);
    const messageRequestIdRef = useRef<number>(0);
    // A picture that arrived by paste or drop, waiting for Send or Cancel. 📎 has no
    // preview: picking a file from a dialog is already a deliberate act. It keeps the id a
    // group's photo line goes under, so a Send again after a lost answer is stored once.
    const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string | null; clientId: string } | null>(null);
    // Why the last paste or drop went nowhere — shown inline above the composer.
    const [imageNotice, setImageNotice] = useState<string | null>(null);
    // The node's own words when it refused a message or a new conversation: a new account's limit (429
    // probation_limit), a moderation pause (403 moderation_muted) or an account's pause, which opens no new
    // conversation (403 paused). Shown in place, the draft kept.
    const [chatRefusal, setChatRefusal] = useState<string | null>(null);
    /** A failed send or opening: the node's refusal in place, anything else as before. */
    function showChatError(err: any, fallback: string) {
        const refusal = nodeRefusal(err);
        const waiting = requestPendingRefusal(err);
        if (refusal) setChatRefusal(refusal.message);
        else if (waiting) {
            // The opener's request still waits (lib/dm-requests.ts): the node's words, and the chat read again, so the
            // composer shows it waiting.
            setChatRefusal(waiting);
            const id = activeConvIdRef.current;
            if (id) void loadMessages(id);
        }
        else alert(err?.message || fallback);
    }

    async function handleSetMute(duration: '8h' | '1w' | 'always' | 'off') {
        if (!activeConv) return;
        const targetId = activeConv.id;
        const convId = activeConv.type === 'group_thread' ? groupIdKey(activeConv.id) : activeConv.id;
        setChatMenuOpen(false);
        setMuteDialogOpen(false);
        try {
            const res = await muteChatApi(convId, duration);
            if (res?.success) {
                if (activeConvIdRef.current !== targetId) return;
                const next = res.mute ?? null;
                setChatMute(next);
                setConversations(prev => prev.map(c => c.id === targetId ? { ...c, mute: next } : c));
                setActiveConv(prev => prev && prev.id === targetId ? { ...prev, mute: next } : prev);
            }
        } catch (e: any) {
            alert(e?.message || t('Could not reach the node.'));
        }
    }

    async function handleConfirmDelete() {
        if (!confirmDeleteMsg) return;
        const msgToDelete = confirmDeleteMsg;
        setConfirmDeleteMsg(null);
        try {
            await deleteMessageApi(msgToDelete.id);
            if (activeConv) await loadMessages(activeConv.id);
        } catch (e: any) {
            alert(e?.message || t('Could not reach the node.'));
        }
    }

    async function handleConfirmRemove() {
        if (!confirmRemoveMsg || !activeConv) return;
        const msgToRemove = confirmRemoveMsg;
        setConfirmRemoveMsg(null);
        try {
            await removeGroupChatMessage(groupIdKey(activeConv.id), msgToRemove.id);
            if (activeConv) await loadMessages(activeConv.id);
        } catch (e: any) {
            alert(e?.message || t('Could not reach the node.'));
        }
    }
    const [dragActive, setDragActive] = useState(false);
    // `dragleave` fires for every child the pointer crosses, so count enters and
    // leaves instead of trusting a single leave to mean the drag has gone.
    const dragDepthRef = useRef(0);

    // ⚡ Bolt: O(1) Map lookups for member details and completed transactions in conversation list and chat views
    const membersByPublicKey = useMemo(() => new Map(members.map(m => [m.publicKey, m])), [members]);
    const membersByPublicKeyRef = useRef(membersByPublicKey);
    membersByPublicKeyRef.current = membersByPublicKey;
    // The open DM in the order it is shown and judged: by the node's timestamps, as the phone shows it, never by the
    // node's row order alone (after a standby takes over, its delta copy has written rows in last-changed order).
    const isDmThread = !!activeConv && !isNodeReadableChat(activeConv);
    const isGroupChat = activeConv?.type === 'group_thread';
    // This group's chat as opened here, once its answer has come (never the last conversation's).
    const openGroup = isGroupChat && groupChat?.id === activeConv?.id ? groupChat : null;
    const groupLocked = !!openGroup && (openGroup.nodeSaysLocked || openGroup.seenLocked);
    // Why this group chat takes no photo, once its answer is in: it isn't locked here (a node from before locked chats, or
    // an answer that didn't come; DESIGN-group-chat-photos-fable.md §2.6), and a group's photo is only ever sent sealed.
    const groupPhotoRefusal = openGroup && !groupLocked
        ? groupChatNotice({ nodeSaysLocked: false, seenLocked: false, chatError: openGroup.answer ? null : openGroup.error })
        : null;
    const shownMessages = useMemo(() => {
        if (isDmThread) return dmThreadInShownOrder(messages);
        // A group chat draws nothing until its own answer is in: never another chat's lines under its name.
        if (isGroupChat && !openGroup) return [];
        return messages;
    }, [messages, isDmThread, isGroupChat, openGroup]);
    // The lines to draw after this chat's rows, last until a read brings each one's row: the member's own words, from this
    // tab, and nothing a node sent.
    const activeConvId = activeConv?.id;
    const pendingHere = useMemo(
        () => pendingChatLines.filter(l => l.conversationId === activeConvId && l.owner === identity.publicKey),
        [pendingChatLines, activeConvId, identity.publicKey],
    );
    // The open chat's message request mode (lib/dm-requests.ts): read from the node's `request` and, for the opener, the
    // loaded lines of this chat only (never the last chat's, still in `messages` until this one's arrive): until they do,
    // the opener's is not known, rather than taken for one with no line in it yet.
    const requestMode = requestModeOf(activeConv, identity.publicKey, activeConv && loadedDmId === activeConv.id ? shownMessages : null);
    // Voice messages (V4): the open chat's recorder, started over for each chat; one voice send at a time.
    const voiceSendingRef = useRef(false);
    // A browser whose recorder can't write AAC in .m4a records through the web app's own encoder, fetched at the first click.
    const voiceRec = useVoiceRecorder(sendVoice, activeConv?.id ?? null, voiceRecordable === 'encoder');
    // The open chat's voice lines in the order they are drawn, for the next one to play on; leaving the chat stops it.
    useEffect(() => {
        setVoiceOrder(shownMessages.filter((m) => m.type === 'voice').map((m) => ({ id: m.id, mine: m.authorPubkey === identity.publicKey })));
    }, [shownMessages, identity.publicKey]);
    useEffect(() => () => stopVoicePlayer(), [activeConvId]);
    // Each line of a locked group chat as drawn (lib/group-chat-lines.ts groupLineShown): a sealed line under the name of
    // the key that signed it, a node line in the app's words, anything else nobody's. Null for every other chat.
    const groupShown = useMemo(() => {
        if (!openGroup || !groupLocked) return null;
        const m = new Map<string, GroupLineShown>();
        for (const msg of shownMessages) {
            const v = groupLineShown({ ...msg, type: msg.type ?? 'text' } as never, { locked: true, thread: openGroup.thread, me: identity.publicKey });
            if (v) m.set(msg.id, v);
        }
        return m;
    }, [shownMessages, openGroup, groupLocked, identity.publicKey]);
    // What the search box finds: the loaded thread's lines by their shown words (design §10).
    const searchedMessages = useMemo(() => {
        const q = chatSearch?.trim();
        if (!q) return shownMessages;
        const texts = shownMessages
            .filter((m) => !(groupShown?.get(m.id)?.hidden))
            .map((m) => ({ m, text: groupShown?.get(m.id)?.text ?? (groupLocked ? '' : decryptMessage(m)) }));
        return searchShownLines(texts, q).map((x) => x.m);
    }, [shownMessages, chatSearch, groupShown, groupLocked]);
    // Two or more removed lines in a row, of one kind, drawn as one line (Marty, 15 Oct): display only, every id kept.
    // Not while searching: hits in a row there need not be in a row in the chat, and each hit is drawn as itself.
    const removedRuns = useMemo(
        () => groupRemovedRuns(chatSearch?.trim() ? [] : shownMessages, groupShown),
        [shownMessages, chatSearch, groupShown],
    );
    // Every line of the open DM judged in that order (e2e-crypto checkDmThread): an encrypted line opened bound to the
    // author and id the node shows it under, and one that doesn't open never shown as anyone's words; a row in a member's
    // name that isn't an encrypted line never either, nor one its named sender didn't sign; one the node moved or reordered, marked;
    // the admin page's message shown as the community admins'. Only the node's own notices are left out.
    const lineViews = useMemo(() => {
        if (!activeConv || !isDmThread) return null;
        const ctx = dmKeyContext(activeConv, identity);
        return checkDmThread(shownMessages.map(m => ({
            id: m.id, authorPubkey: m.authorPubkey, ciphertext: m.ciphertext, nonce: m.nonce, type: m.type, metadata: m.metadata, timestamp: m.timestamp,
        })), ctx ? { myEdPrivHex: ctx.myEdPrivHex, peerEdPubHex: ctx.peerEdPubHex } : null, ctx?.conversationId ?? activeConv.id);
    }, [shownMessages, activeConv, identity, isDmThread]);
    // "Not seen yet." under my newest line the other person hasn't seen or answered (core notSeenInThread, slice N4), from
    // the same tick the bubbles draw (the other person's read cursor) and the times only: the same whoever they are. Only
    // this chat's own lines once they are loaded, never the last chat's. A node's notice, a line shown as nobody's and a
    // deleted line (nothing left to see) are passed over; a line still on its way is in pendingHere, not here. Never while
    // the chat is a message request: the sender is told only what the node said, and it withholds the other's cursor until
    // they accept (engine/dm-requests.ts).
    const notSeenHere = useMemo(() => {
        if (!activeConv || activeConv.type !== 'dm' || loadedDmId !== activeConv.id || requestMode !== 'none') return null;
        const readAt = activeConv.peerLastReadAt ? new Date(activeConv.peerLastReadAt).getTime() : null;
        const found = notSeenInThread(shownMessages.map(m => ({
            mine: m.authorPubkey === identity.publicKey,
            at: m.timestamp,
            seen: readAt != null && new Date(m.timestamp).getTime() <= readAt,
            delivered: true,
            counts: m.type !== 'system' && m.authorPubkey !== 'SYSTEM' && !dmLineIsUnattributed(lineViews?.get(m.id)) && !isTombstone(m),
        })), Date.now());
        return found ? { id: shownMessages[found.index].id, notSeen: found.notSeen } : null;
    }, [shownMessages, activeConv, loadedDmId, identity.publicKey, lineViews, requestMode]);
    // The named line at the member's own moment in a DM (slice N5b, the phone's N2a; core's rule says whether: each kind once
    // in this browser, one soft ask a day, never after the browser's no): "Hear when {name} answers." under my line just sent,
    // "Hear when {name} writes again." under their newest line read here (a request accepted included). One per visit: another
    // chat opened in its place is leaving, and the line goes for good. Never in a request, nor with someone blocked.
    const [notifyChat, setNotifyChat] = useState<string | null>(null);
    const notify = useNotifyLine(identity.publicKey, notifyChat === null || notifyChat === activeConv?.id, identity);
    const namedFor = activeConv?.type === 'dm' && !(activeConv.participants || []).some(p => p !== identity.publicKey && isUserBlocked(p))
        ? peerNameFor(activeConv) : null;
    // The chat is kept only once its line is drawn: a line the rule refused leaves no chat behind, so the next chat can offer.
    const offerNamedLine = (convId: string, offer: NotifyLineOffer) => {
        void notify.offer(offer).then((ok) => { if (ok) setNotifyChat(convId); });
    };
    const namedLineUnder = (align?: 'start' | 'end') => (
        <div data-testid="chat-notify-line" className={`flex flex-col max-w-[85%] min-w-0 ${align === 'end' ? 'self-end items-end' : 'self-start items-start'}`}>{notify.view}</div>
    );
    // The newest line the named line can hang under: a person's, never a node's notice, one shown as nobody's or a deleted one.
    const newestLine = useMemo(() => {
        if (!activeConv || activeConv.type !== 'dm' || loadedDmId !== activeConv.id) return null;
        for (let i = shownMessages.length - 1; i >= 0; i--) {
            const m = shownMessages[i];
            if (m.type === 'system' || m.authorPubkey === 'SYSTEM' || dmLineIsUnattributed(lineViews?.get(m.id)) || isTombstone(m)) continue;
            return { id: m.id, mine: m.authorPubkey === identity.publicKey };
        }
        return null;
    }, [shownMessages, activeConv, loadedDmId, identity.publicKey, lineViews]);
    useEffect(() => {
        if (!activeConv || !namedFor || !newestLine || newestLine.mine || requestMode !== 'none') return;
        offerNamedLine(activeConv.id, { kind: 'again', name: namedFor, anchor: newestLine.id });
    }, [activeConv?.id, namedFor, newestLine?.id, requestMode]);
    // The listing each line is about, opened once per load (core chat-about.ts) and not on every redraw, which the member's
    // every keystroke is: a key derivation and a decrypt a card. Only a line whose words opened (checkDmThread gives a
    // deleted line, one that did not open and one not from this pair no format), and never a deleted one, as the phone's
    // getMessages and ChatBubble do.
    const aboutOfLines = useMemo(() => {
        const found = new Map<string, ChatAbout>();
        if (!activeConv || !isDmThread || !lineViews) return found;
        const ctx = dmKeyContext(activeConv, identity);
        if (!ctx) return found;
        const keys = { myEdPrivHex: ctx.myEdPrivHex, peerEdPubHex: ctx.peerEdPubHex };
        for (const m of shownMessages) {
            if (m.type === 'removed' || !hasChatAbout(m.metadata)) continue;
            if (lineViews.get(m.id)?.format == null) continue;
            const about = chatAboutOfLine(keys, { conversationId: ctx.conversationId, senderPubHex: m.authorPubkey, messageId: m.id, metadata: m.metadata });
            if (about) found.set(m.id, about);
        }
        return found;
    }, [shownMessages, lineViews, activeConv, identity, isDmThread]);
    const userTransactionsByPostId = useMemo(() => {
        const map = new Map<string, MarketplaceTransaction>();
        for (const tx of userTransactions) {
            if (tx.postId && !map.has(tx.postId)) {
                map.set(tx.postId, tx);
            }
        }
        return map;
    }, [userTransactions]);
    // Each deal by its id: a trust line names its own deal (a per-item one says who took how many of what).
    const userTransactionsById = useMemo(() => new Map(userTransactions.map((tx) => [tx.id, tx] as const)), [userTransactions]);
    const activePeerPubkey = useMemo(() => {
        if (!activeConv) return '';
        return activeConv.participants?.find(p => p !== identity.publicKey) || '';
    }, [activeConv, identity.publicKey]);
    // ⚡ Bolt: memoized pending transaction for active conversation to avoid O(T) array scan on render
    // The Trust Hold banner's deal: Beans of mine held that core's one rule lets me release (dealMoves). Never a standing
    // deal's row, whatever its status says: nothing of one is held (DESIGN-standing-deals-upfront-fable §0, §3).
    const activePendingTransaction = useMemo(() => {
        if (!activeConv) return null;
        return userTransactions.find(t =>
            !!dealMoves(t, identity.publicKey)?.release &&
            ((t.sellerPublicKey === activePeerPubkey || !activePeerPubkey) || (!!t.postId && t.postId === activeConv.postId))
        ) || null;
    }, [activeConv, userTransactions, identity.publicKey, activePeerPubkey]);
    const activePendingMoves = useMemo(
        () => (activePendingTransaction ? dealMoves(activePendingTransaction, identity.publicKey) : null),
        [activePendingTransaction, identity.publicKey],
    );
    // The deals with the open DM's other person that ask something of the chat, newest first: Beans held (either side's), a
    // finished trade I haven't rated, or a request on my listing waiting for my answer (the list's Action Required counts it,
    // so the chat it opens must show it: DESIGN-deals-fable §2.2, every surface opens the deal). The phone's pinned strip
    // (chat/[id].tsx `activeDeals`) is the same rule less the request. The deal the buyer's Trust Hold banner above already
    // carries is left out of it, as the phone leaves out the one its action bar shows.
    const stripDeals = useMemo(() => {
        if (activeConv?.type !== 'dm' || !activePeerPubkey) return [];
        const me = identity.publicKey;
        return userTransactions
            .filter(tx => ((tx.buyerPublicKey === me && tx.sellerPublicKey === activePeerPubkey) || (tx.sellerPublicKey === me && tx.buyerPublicKey === activePeerPubkey))
                && ((tx.status === 'pending' && !tx.standingId) || (tx.status === 'completed' && !iRated(tx, me) && dealStep(tx, me).state === 'done-to-review') || (tx.status === 'requested' && dealStep(tx, me).state === 'to-answer'))
                && tx.id !== activePendingTransaction?.id)
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }, [activeConv?.type, userTransactions, identity.publicKey, activePeerPubkey, activePendingTransaction?.id]);
    // The deals whose next step is mine (core's one rule, dealsNeedingMe), by the other person: the list's Action Required
    // chip, counted per deal as the phone's Talk counts its own (a thread is per person and may hold several).
    const dealsNeedingMeByPeer = useMemo(() => {
        const me = identity.publicKey;
        const byPeer = new Map<string, MarketplaceTransaction[]>();
        for (const tx of dealsNeedingMe(userTransactions, me)) {
            const peer = tx.buyerPublicKey === me ? tx.sellerPublicKey : tx.buyerPublicKey;
            const rows = byPeer.get(peer);
            if (rows) rows.push(tx); else byPeer.set(peer, [tx]);
        }
        return byPeer;
    }, [userTransactions, identity.publicKey]);
    // What we hold in trust, by the other person (core, the phone's rule too): the list's Beans sorts and its search by
    // listing title. Never by the chat's listing: the node lists every chat on none.
    const heldByPeer = useMemo(() => heldDealsByPeer(userTransactions, identity.publicKey), [userTransactions, identity.publicKey]);

    // The composer grows with the draft up to five lines and is one line again after a send; a scrollbar
    // only past five (lib/use-growing-composer.ts). It is fitted the moment a chat opens, too.
    useGrowingComposer(draftRef);

    useEffect(() => {
        const handleGlobalClick = () => {
            setActiveEmojiPickerId(null);
            setActiveEditNoticeId(null);
        };
        window.addEventListener('click', handleGlobalClick);
        return () => window.removeEventListener('click', handleGlobalClick);
    }, []);

    useEffect(() => {
        loadConversations();
        const unsubscribe = onSyncActivity(() => loadConversations(), { chats: true });
        const unsubBlocklist = onBlocklistUpdated(() => {
            setBlocklistVersion(v => v + 1);
            loadConversations();
            loadMembers();
        });
        return () => {
            if (pollRef.current) clearInterval(pollRef.current);
            unsubscribe();
            unsubBlocklist();
        };
    }, []);

    // A chat opened: its box starts with the words left unsent in it while this page is open, or empty, in the commit that
    // draws it (a layout effect, lib/chat-drafts.ts). Emptied from the effect below, which React 19 runs in a later task, it
    // threw away words already typed into the new chat's box (CI, 14 Nov; the voice test "words typed the moment the chat
    // shows"). A prefill (below) still lands after it. Leaving the chat (its back arrow, Chat in the menu, another chat
    // opened) keeps what the box holds for it, unless it holds an edit of a line already sent. An event chat has its own box.
    /** The key a chat's words are kept under (an event chat's box is EventChat's own). */
    const chatBoxKey = (conv: Conversation | null) => (!conv || conv.type === 'event_thread' ? null : draftKey(identity.publicKey, 'chat', conv.id));
    useKeptDraft(chatBoxKey(activeConv), editingMessage ? '' : draft, setDraft);
    // Each time a chat opens (or the list shows) counts on: an edit's or a photo's answer that lands later touches the box, the
    // reply under way and the line above the box only while that same opening shows (the words that went: draftSent).
    const openingRef = useRef(0);

    useEffect(() => {
        activeConvIdRef.current = activeConv?.id ?? null;
        openingRef.current += 1;
        setChatMute(null);
        setChatMenuOpen(false);
        setMuteDialogOpen(false);
        setConfirmDeleteMsg(null);
        setConfirmRemoveMsg(null);
        // After the box's draft was kept (a layout effect), so an edit under way is never kept as a draft.
        setReplyToMessage(null);
        setEditingMessage(null);
        if (activeConv) {
            messageRequestIdRef.current++;
            setGroupChat(null);
            setChatSearch(null);
            setActiveEmojiPickerId(null);
            // The box was emptied in the layout effect above, before anyone could type in it.
            // The initial load happens in startPolling() below; calling it here as well fired two
            // concurrent loads (and two decrypt passes) for the same conversation on open, which
            // could land out of order and overwrite the newer result with the older one.
            // Mark conversation as read when opened (only if it showed unread) and refresh App's count
            void markReadIfNeeded(activeConv.id, activeConv.unreadCount);
            // Check for prefilled draft from sessionStorage (e.g. Archetype synergy chat nudge)
            const prefill = consumeChatPrefill(activeConv.id, activeConv.participants);
            if (prefill) {
                setDraft(prefill);
                setTimeout(() => draftRef.current?.focus(), 100);
            }
            // An event chat loads itself through the event's own chat route (EventChat), which re-checks
            // the RSVP and carries the private note. The DM loader must not also pull it: that payload has
            // no note, and merging its conversation row back in would overwrite the type this screen
            // branches on (docs/events-on-the-map.md §2.2).
            if (activeConv.type === 'event_thread') {
                return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
            }

            // Poll for new messages as a backstop, paused when tab is hidden: every 120 s while the member's socket is
            // alive (its doorbell below brings each new line, edit and reaction at once), every 30 s while it is not
            // (@beanpool/core messageBackstopDue, slice L0). The doorbell never brings the other person's read, so while
            // the member's newest line waits for it (awaitingPeerReadRef), every 30 s too. Only a read that worked counts:
            // after one that failed with the socket up (a 503 while the node is full, a dropped request) the next tick
            // reads, as before slice L0 (review of #2558). When the last read that worked started, and the last that failed:
            let lastReadAt = 0;
            let lastFailedAt = 0;
            const read = () => {
                const startedAt = Date.now();
                return loadMessages(activeConv.id).then((worked) => {
                    if (worked) lastReadAt = Math.max(lastReadAt, startedAt);
                    else lastFailedAt = Math.max(lastFailedAt, startedAt);
                });
            };
            const startPolling = () => {
                if (!pollRef.current) {
                    read();
                    pollRef.current = window.setInterval(() => {
                        const failedSince = lastFailedAt >= lastReadAt; // started together: read again
                        if (!messageBackstopDue(lastReadAt, Date.now(), socketIsAlive() && !awaitingPeerReadRef.current && !failedSince)) return;
                        read();
                    }, withJitter(MESSAGE_BACKSTOP_TICK_MS));
                }
            };

            const stopPolling = () => {
                if (pollRef.current) {
                    clearInterval(pollRef.current);
                    pollRef.current = null;
                }
            };

            const handleVisibilityChange = () => {
                if (document.hidden) {
                    stopPolling();
                } else {
                    startPolling();
                }
            };

            if (!document.hidden) {
                startPolling();
            }

            document.addEventListener('visibilitychange', handleVisibilityChange);

            // Fast path: the WebSocket doorbell refreshes this conversation
            // immediately, instead of waiting for the next poll tick.
            const unsubscribe = onSyncActivity(() => {
                if (document.hidden) return;
                return read();
            }, { chats: true });
            return () => {
                stopPolling();
                document.removeEventListener('visibilitychange', handleVisibilityChange);
                unsubscribe();
            };
        }
        return () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
    }, [activeConv?.id]);

    // A new line, the member's own or anyone's, and a line that couldn't go, so its Retry is in view. Nothing else: a read
    // that brings no new line leaves a member reading further up where they are.
    const failedHere = pendingHere.filter(l => l.state === 'failed').length;
    useEffect(() => {
        followsEnd.follow();
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages.length, pendingHere.length, failedHere]);

    useEffect(() => {
        const id = activeConv?.id ?? null;
        noteChatOnScreen(id, id ? () => { void loadMessages(id); } : null);
        return () => noteChatOnScreen(null);
    }, [activeConv?.id]);

    // A line whose row has come is that row now, as the chat's checks judge it: gone before the screen is painted, so
    // it is never drawn twice, whichever came first, the echo or the send's answer.
    useLayoutEffect(() => { forgetLinesWithRows(messages.map(m => m.id)); }, [messages]);

    // A send outlives this page: what answers it after the page has gone (a read, a refusal) has no chat to land in.
    useEffect(() => () => { activeConvIdRef.current = null; }, []);

    const [actionLoading, setActionLoading] = useState(false);

    /** `amount_c`: the deal's whole hundredths (tx.amount_c), asked about as every figure is written. */
    async function handleReleaseCredits(txId: string, amount_c: number) {
        // A free deal (amount 0) has nothing to release: its payer says it is done.
        const free = amount_c === 0;
        if (!confirm(free ? t(DEAL_WORDS.markDoneAsk)
            : tn(amount_c / 100, 'Release {n} Bean to the provider? This action is final.', 'Release {n} Beans to the provider? This action is final.', { n: formatHundredths(amount_c) }))) return;
        setActionLoading(true);
        try {
            await completeMarketplaceTransaction(txId, identity.publicKey);
            alert(free ? t('That deal is done.') : t('Payment released successfully!'));
            await loadConversations();
            if (activeConv) await loadMessages(activeConv.id);
        } catch (e: any) {
            // A top-up the payer's waiting gift would cover: the one sheet (DESIGN-credit-unlock-offer-fable.md §2.7).
            if (!giftSheetFor(e)) alert(e?.message || t('Could not release the Beans.'));
        } finally {
            setActionLoading(false);
        }
    }

    async function handleCancelCredits(txId: string) {
        const tx = userTransactionsById.get(txId);
        const buyer = tx?.buyerPublicKey === identity.publicKey ? { you: true as const } : { name: tx?.buyerCallsign };
        if (!confirm(cancelDealQuestion(tx?.amount_c, buyer))) return;
        setActionLoading(true);
        try {
            await cancelMarketplaceTransaction(txId, identity.publicKey);
            alert(dealCancelledLine(tx?.amount_c, buyer));
            await loadConversations();
            if (activeConv) await loadMessages(activeConv.id);
        } catch (e: any) {
            alert(e?.message || t('Could not cancel.'));
        } finally {
            setActionLoading(false);
        }
    }

    async function loadConversations() {
        try {
            // Asked now: a line sent before this is settled by its answer, one sent while it is on its way is not.
            const askMark = chatListAskBegins();
            const result = await getConversations(identity.publicKey);
            // A DM stays a DM, and a group seen locked here stays a group, whatever type the node gives it now
            // (lib/dm-guard.ts, lib/group-hold.ts).
            const locked = await lockedGroupsOrNull(identity.publicKey);
            const held = (result.conversations || []).map((c: Conversation) => holdConversation(c, locked));
            const blocked = new Set(getBlockedUsers());
            // A DM with someone blocked under any key it lists for them (a re-key moves both the DM's people and the block
            // on the node, so one key; any, as on the phone: apps/native utils/dm-blocked.ts).
            const filtered = held.filter((c: Conversation) => {
                if (c.type === 'dm' && (c.participants || []).some(p => p !== identity.publicKey && blocked.has(p))) return false;
                return true;
            }).map((c: Conversation) => {
                if (activeConvIdRef.current && c.id === activeConvIdRef.current) {
                    if ((c.unreadCount ?? 0) > 0) {
                        void markReadIfNeeded(c.id, c.unreadCount);
                    }
                    return { ...c, unreadCount: 0 };
                }
                return c;
            });
            // An answer older than one already shown is dropped whole: its list, requests and open chat are all older.
            if (!settleChatListSends(filtered, askMark)) return;
            setConversations(filtered);
            // The requests waiting for this member, apart (lib/dm-requests.ts): direct chats only, never from someone
            // blocked here. Where requests are off the list has none, and there is no Requests pill.
            const heldRequests = (result.requests?.conversations || [])
                .map((c: DmRequestEntry) => holdConversation(c, locked))
                .filter((c: DmRequestEntry) => c.type === 'dm' && !(c.participants || []).some(p => p !== identity.publicKey && blocked.has(p)));
            const leftOut = (result.requests?.conversations || []).length - heldRequests.length;
            setRequests(result.requests ? { count: Math.max(heldRequests.length, (result.requests.count || 0) - leftOut), conversations: heldRequests } : null);
            // The member's own deals only where deals are not in preview (lib/features readsOwn).
            if (await readsOwn('escrow')) setUserTransactions(await getMyMarketplaceTransactions(identity.publicKey));
            setActiveConv(prev => {
                if (!prev) return null;
                const fresh = held.find(c => c.id === prev.id) ?? heldRequests.find(c => c.id === prev.id);
                return fresh ? { ...prev, ...fresh, request: requestAfterRead(prev.request, fresh) } : prev;
            });
        } catch { /* offline */ }
    }

    /** The list, with nothing open over it nor opening late; words typed in a chat's box are kept, as its Back keeps them. */
    function backToList() {
        homeCountRef.current += 1;
        setActiveConv(null);
        closePagesOver();
        void loadConversations();
    }

    // A chat is on the screen (the render's own order below): Contacts is drawn over an outside or guest chat, and those
    // two, the address cards and New message over a chat of this community's.
    const chatOnScreen = shown && !showContacts && (!!openOutside || !!openGuest || (!showCard && !showNewDm && !!activeConv));
    useLayoutEffect(() => {
        if (!chatOnScreen) return;
        onChatPage?.(true);
        return () => onChatPage?.(false);
    }, [chatOnScreen]);
    // Back, the browser's and the phone's own, closes it as its arrow does; a photo or a sheet over it goes first.
    useChatBack(chatOnScreen, backToList);
    const overChat = !!viewerUri || !!memberSheet || !!reportingLine || !!reportingRequest || chatMenuOpen || muteDialogOpen
        || !!confirmDeleteMsg || !!confirmRemoveMsg || !!activeEmojiPickerId;
    useOverChat(chatOnScreen && overChat, () => {
        setViewerUri(null); setMemberSheet(null); setReportingLine(null); if (reportingRequest) closeRequestReport(); setChatMenuOpen(false);
        setMuteDialogOpen(false); setConfirmDeleteMsg(null); setConfirmRemoveMsg(null); setActiveEmojiPickerId(null);
    });

    const groupsUnread = groupsUnreadCount(listedChats(conversations, identity.publicKey));
    useEffect(() => { onGroupsUnread?.(groupsUnread); }, [groupsUnread]);

    useEffect(() => {
        if (homeNonce === homeSeenRef.current) return;
        homeSeenRef.current = homeNonce;
        backToList();
        setActiveTab((tab) => (tab === 'requests' ? 'messages' : tab));
    }, [homeNonce]);

    // Auto-open conversation when navigating from Market "Message" button or profile chat
    useEffect(() => {
        if (!openConversationId) return;
        const homeAtStart = homeCountRef.current;
        loadConversations().then(() => {
            // Find the conversation and open it
            getConversations(identity.publicKey).then(async result => {
                const locked = await lockedGroupsOrNull(identity.publicKey);
                const held = (result.conversations || []).map((c: Conversation) => holdConversation(c, locked));
                let conv = held.find((c: Conversation) => c.id === openConversationId);
                let unlistedEventWithLines = false;
                // A request waiting for this member, opened by its id (its push): in request mode, never asked for again,
                // which would accept it (lib/dm-requests.ts).
                if (!conv) conv = (result.requests?.conversations || []).map((c: Conversation) => holdConversation(c, locked))
                    .find((c: Conversation) => c.id === openConversationId && c.type === 'dm');
                if (!conv) {
                    conv = held.find((c: Conversation) => c.type === 'dm' && c.participants.includes(openConversationId));
                }
                // Only a public key can start a DM. An event chat is opened by the event's id, which is a
                // UUID, and a host who has not tapped Going has no conversation row yet — opening one must
                // never create a DM with a stranger named by an id (docs/events-on-the-map.md §3).
                if (!conv && /^[0-9a-f]{64}$/i.test(openConversationId)) {
                    try {
                        const created = await createConversationApi('dm', [identity.publicKey, openConversationId], identity.publicKey);
                        // Asked for a DM: it is one, whatever type the answer names.
                        conv = created.conversation ? (startedDm(created.conversation, await lockedGroupsOrNull(identity.publicKey)) ?? undefined) : undefined;
                        if (created.conversation && !conv) setChatRefusal(GROUP_HOLD_STARTED_DM_TEXT);
                        await loadConversations();
                    } catch (e) {
                        // Offline stays quiet; the node refusing to open it (a new account's limit, an account's pause)
                        // says why. Every way in by someone's key lands here: a profile's Message and Collaborate, People.
                        const refusal = nodeRefusal(e);
                        if (refusal) setChatRefusal(refusal.message);
                    }
                } else if (!conv && locked?.has(groupIdKey(openConversationId))) {
                    // A group held locked here, left out of the node's list: its own chat, never an event's, which
                    // sends readable (review of #1816, finding 2; the phone's chatRouteView asks "held" first).
                    console.warn(`[group hold] locked group ${openConversationId.slice(0, 8)} is missing from the node's list: opened as a group chat`);
                    conv = {
                        id: openConversationId,
                        type: 'group_thread',
                        name: null,
                        participants: [],
                        createdBy: '',
                        createdAt: new Date().toISOString(),
                    } as Conversation;
                } else if (!conv && locked === null) {
                    // The lock store can't say whether this id is a held group: nothing opens on a guess.
                    setChatRefusal(GROUP_HOLD_UNREAD_OPEN_TEXT);
                } else if (!conv) {
                    try {
                        const chat = await getEventChat(openConversationId);
                        conv = {
                            id: openConversationId,
                            type: 'event_thread',
                            name: chat.title,
                            participants: [],
                            createdBy: '',
                            createdAt: new Date().toISOString(),
                        };
                        // Not in the list (nobody has written in it yet: the server's chatListedFor), so its unread count
                        // isn't known here and the open would not mark it read. A line it holds (the node's "opened to
                        // everyone going") would stay unread, and the first line someone writes would count "2 new" where
                        // the phone, which marks an event chat read each time it opens (EventChatView), counts "1 new".
                        unlistedEventWithLines = chat.messages.length > 0;
                    } catch { /* not an event chat this member may open */ }
                }
                if (conv && homeCountRef.current === homeAtStart) {
                    const prefill = consumeChatPrefill(conv.id, conv.participants);
                    // The words a way in brings win over the words kept for that chat, and are its draft from now: kept before the
                    // chat opens, so the box's restore (useKeptDraft) puts them there and not the older words.
                    const key = chatBoxKey(conv);
                    if (prefill && key) keepDraft(key, prefill);
                    setActiveConv(conv);
                    // Its count isn't known (above): marked read as if a line waits, once it is the chat that opens.
                    if (unlistedEventWithLines) void markReadIfNeeded(conv.id, 1);
                    if (prefill) {
                        setDraft(prefill);
                        setTimeout(() => draftRef.current?.focus(), 100);
                    }
                }
                onConversationOpened?.();
            });
        });
    }, [openConversationId]);

    /** The group chat keyring for one group, as this browser's member (lib/group-chat-keys.ts). */
    function groupRing(groupId: string) {
        return groupKeyring(groupKeysNet, identity, groupIdKey(groupId), indexedDbGroupLockStore);
    }

    /**
     * A group's chat answer, and whether this browser keeps the chat a DM. The DM guard's line check runs over its lines
     * before the group route takes them: a DM this browser knows, or one whose lines are encrypted, stays a DM whatever the
     * node calls it; a group held locked here still wins (review of #1816, finding 1; lib/group-hold.ts). A locked
     * answer is kept as seen before anything else is made of it, one that lands after the member left the chat too, by the
     * keyring as it was asked for (one a Sign Out dropped since writes nothing).
     */
    async function readGroupChat(convId: string, limit?: number): Promise<{ answer: GroupChatAnswer | null; error: unknown; isDm: boolean; ring: GroupKeyring }> {
        const ring = groupRing(convId);
        let answer: GroupChatAnswer | null = null;
        let error: unknown = null;
        try {
            answer = await (limit === undefined ? getGroupChat(convId) : getGroupChat(convId, limit));
        } catch (e) {
            error = e;
        }
        const isDm = holdConversation({ id: convId, type: 'group_thread' }, await lockedGroupsOrNull(identity.publicKey), answer?.messages).type === 'dm';
        if (!isDm && chatIsLocked(answer)) await ring.noteLocked();
        return { answer, error, isDm, ring };
    }

    /**
     * A group's chat, read through its own route (GET /api/groups/:id/chat: its lock, the lines from this member's first
     * epoch on), its sealed lines opened and named here, and the roster the screen shows handed to the keyring (only
     * members in it are ever wrapped to). Keys missing for other members are handed over once per page.
     */
    async function loadGroupChat(convId: string, requestId: number): Promise<'dm' | boolean> {
        const { answer, error, isDm, ring } = await readGroupChat(convId);
        // Whether the read worked, for the backstop (loadMessages), whatever this screen then makes of it.
        const read = answer !== null;
        if (activeConvIdRef.current !== convId || requestId !== messageRequestIdRef.current) return read;
        if (isDm) {
            setGroupChat(null);
            setActiveConv(prev => (prev && prev.id === convId ? { ...prev, type: 'dm' } : prev));
            return 'dm';
        }
        const nodeSaysLocked = chatIsLocked(answer);
        const seenLocked = await ring.seenLocked();
        const lockUnread = seenLocked && !ring.seenLockedInMemory();
        if (seenLocked && !nodeSaysLocked) await ring.keepMark();
        let roster: DisplayRosterRow[] = [];
        // Guests no longer in the chat that this browser kept a name for: they name their old lines, nothing else.
        let formerGuests: DisplayRosterRow[] = [];
        if (answer) {
            try {
                const active = (await getGroupMembers(convId)).filter((r) => r.status === 'active');
                roster = active.map((r) => ({ memberPubkey: r.memberPubkey, callsign: r.callsign ?? null, formerKeys: (r as { formerKeys?: DisplayRosterRow['formerKeys'] }).formerKeys ?? null }));
                // Guests from other communities in the chat (G2), named by core's guest line, never as members; shown to every
                // member under the members, so a key may go to them (lib/group-chat-keys.ts). Their rows come beside the chat:
                // when they do, this chat is read again once, so its first opening names them too (WALK 3).
                const guests = guestRowsKnown(convId, () => { if (activeConvIdRef.current === convId) void loadMessages(convId); });
                roster = [...roster, ...guests.shown];
                formerGuests = guests.named;
                ring.noteShownRoster([...active.map((r) => r.memberPubkey), ...guests.shown.map((g) => g.memberPubkey)]);
            } catch { /* names fall back to the node's; nothing is wrapped until the list reads */ }
        }
        let thread: OpenedGroupThread | null = null;
        if (answer && (nodeSaysLocked || seenLocked)) {
            // Held here though the node now says unlocked: the keys route still says which epochs are this member's.
            let enc = answer.encryption ?? null;
            if (!enc) {
                const st = await ring.sync().catch(() => null);
                enc = st ? { current: st.current, stale: st.stale, fromEpoch: st.fromEpoch } : null;
            }
            if (enc) {
                thread = await openGroupThread(ring, { messages: answer.messages as never, encryption: enc }, [...roster, ...formerGuests],
                    (pk) => membersByPublicKeyRef.current.get(pk)?.callsign ?? null).catch(() => null);
            }
        }
        if (activeConvIdRef.current !== convId || requestId !== messageRequestIdRef.current) return read;
        const seen = new Set<string>();
        const uniqueMessages = (answer?.messages ?? []).filter((m) => {
            if (!m.id || seen.has(m.id)) return false;
            seen.add(m.id);
            return true;
        });
        if (answer) noteReadLines(convId, uniqueMessages);
        setMessages(uniqueMessages);
        setGroupChat({ id: convId, answer, error, nodeSaysLocked, seenLocked, lockUnread, thread, roster });
        setChatMute(prev => chatMuteFromAnswer(answer, prev));
        if (answer) {
            await markReadIfNeeded(convId, answer.conversation?.unreadCount);
        }
        if (nodeSaysLocked && !servedMissingRef.current.has(convId)) {
            servedMissingRef.current.add(convId);
            ring.serveMissing().catch(() => 0);
        }
        return read;
    }

    /** A read of this chat landed: what a line written now comes after, as worked out from these rows. */
    function noteReadLines(convId: string, rows: ApiMessage[]) {
        noteChatRead(convId, rows.map(m => m.id), {
            dm: dmAfterReference(dmThreadInShownOrder(rows)),
            group: [...rows].reverse().find((m) => m.type !== 'system' && m.authorPubkey !== 'SYSTEM')?.id ?? null,
        });
    }

    /**
     * Read the open conversation's lines. Failures are swallowed (offline), so it says whether the read worked: the
     * backstop counts only one that did, and reads again on the next tick after one that didn't (review of #2558).
     */
    async function loadMessages(convId: string): Promise<boolean> {
        const requestId = ++messageRequestIdRef.current;
        if (activeConvRef.current?.id === convId && activeConvRef.current.type === 'group_thread') {
            // A DM the node calls a group's chat goes on by the DM path below.
            const read = await loadGroupChat(convId, requestId);
            if (read !== 'dm') return read;
        }
        try {
            const result = await getConversationMessages(convId);
            if (activeConvIdRef.current !== convId || requestId !== messageRequestIdRef.current) return true;
            // Deduplicate by message ID so the same message can never render twice
            const seen = new Set<string>();
            const uniqueMessages = (result.messages || []).filter((m: ApiMessage) => {
                if (!m.id || seen.has(m.id)) return false;
                seen.add(m.id);
                return true;
            });
            noteReadLines(convId, uniqueMessages);
            setMessages(uniqueMessages);
            setLoadedDmId(convId);
            if (identity?.publicKey) {
                await markReadIfNeeded(convId, result.conversation?.unreadCount);
            }
            // A DM stays a DM: one seen as one here, or whose lines are encrypted (lib/dm-guard.ts).
            const locked = result.conversation ? await lockedGroupsOrNull(identity.publicKey) : null;
            if (activeConvIdRef.current !== convId || requestId !== messageRequestIdRef.current) return true;
            const heldConv = result.conversation ? holdConversation(result.conversation, locked, uniqueMessages) : null;
            if (heldConv) {
                const isDm = heldConv.type === 'dm';
                const peerCursor = isDm ? (heldConv as any).readCursors?.find(
                    (rc: any) => rc.publicKey !== identity.publicKey
                ) : null;
                setActiveConv(prev => {
                    if (!prev || prev.id !== convId) return prev;
                    return {
                        ...prev,
                        ...heldConv,
                        unreadCount: 0,
                        request: requestAfterRead(prev.request, heldConv),
                        peerLastReadAt: isDm
                            ? (peerCursor?.lastReadAt ?? (heldConv as any).peerLastReadAt ?? prev.peerLastReadAt)
                            : null,
                    };
                });
            }
            return true;
        } catch { /* offline */ return false; }
    }

    function handleStartReply(msg: ApiMessage) {
        if (editingMessage) {
            setEditingMessage(null);
            setDraft('');
        }
        setReplyToMessage(msg);
        setActiveEmojiPickerId(null);
        draftRef.current?.focus();
    }

    function handleStartEdit(msg: ApiMessage) {
        setEditingMessage(msg);
        setReplyToMessage(null);
        setActiveEmojiPickerId(null);
        const plainText = decryptMessage(msg);
        setDraft(plainText);
        draftRef.current?.focus();
    }

    function handleCancelEdit() {
        setEditingMessage(null);
        setDraft('');
    }

    async function handleToggleReaction(messageId: string, emoji: string) {
        if (!activeConv) return;
        // Optimistic update
        setMessages(prev => prev.map(m => {
            if (m.id !== messageId) return m;
            let meta: any = {};
            if (m.metadata) {
                try {
                    const parsed = JSON.parse(m.metadata);
                    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                        meta = parsed;
                    }
                } catch { meta = {}; }
            }
            if (!Array.isArray(meta.reactions)) meta.reactions = [];
            const idx = meta.reactions.findIndex((r: any) => r && r.author === identity.publicKey);
            if (idx > -1) {
                if (meta.reactions[idx].emoji === emoji) {
                    meta.reactions.splice(idx, 1);
                } else {
                    meta.reactions[idx].emoji = emoji;
                }
            } else {
                meta.reactions.push({ emoji, author: identity.publicKey });
            }
            return { ...m, metadata: JSON.stringify(meta) };
        }));
        setActiveEmojiPickerId(null);

        try {
            const res = await toggleMessageReactionApi(messageId, identity.publicKey, emoji);
            if (res && res.metadata) {
                setMessages(prev => prev.map(m => m.id === messageId ? { ...m, metadata: res.metadata } : m));
            }
        } catch (err: any) {
            console.error('Failed to react:', err);
            const waiting = requestPendingRefusal(err);
            if (waiting) setChatRefusal(waiting);
            else alert(err.message || t('Failed to react to message'));
            await loadMessages(activeConv.id);
        }
    }

    // The directory once the node has said it has no members on demand (or couldn't say): as before the switch.
    useEffect(() => { if (membersOnDemand === false) loadMembers(); }, [membersOnDemand]);

    // With members on demand: the names this page shows that no row carries, by key, 100 a request and 3 at most a
    // change (lib/members-on-demand): the open chat's authors and people, then any one-to-one chat with no name on its
    // row. A key with no card still shows its first characters, as before.
    useEffect(() => {
        if (membersOnDemand !== true) return;
        const blocked = new Set(getBlockedUsers());
        const held = new Set(members.map(m => m.publicKey));
        const wanted: string[] = [];
        for (const m of messages) if (m.authorPubkey) wanted.push(m.authorPubkey);
        if (activeConv) wanted.push(...(activeConv.participants || []));
        for (const c of conversations) if (c.type === 'dm' && !c.peerCallsign) wanted.push(...(c.participants || []));
        // A request's sender, for when they joined on its card (the requests on screen only).
        if (activeTab === 'requests') for (const c of requests?.conversations.slice(0, REQUEST_CARDS_SHOWN) ?? []) wanted.push(...(c.participants || []));
        const missing = wanted.filter(k => k !== identity.publicKey && !blocked.has(k) && !held.has(k) && !askedKeysRef.current.has(k));
        for (const batch of memberKeysBatches(missing)) {
            batch.forEach(k => askedKeysRef.current.add(k));
            membersByKeys(batch)
                .then(cards => {
                    if (cards.length === 0) return;
                    setMembers(prev => {
                        const have = new Set(prev.map(m => m.publicKey));
                        return [...prev, ...cards.filter(c => !have.has(c.publicKey)).map(c => ({ publicKey: c.publicKey, callsign: c.callsign, avatarUrl: c.avatarUrl ?? null, joinedAt: c.joinedAt }))];
                    });
                })
                .catch(() => { batch.forEach(k => askedKeysRef.current.delete(k)); });
        }
    }, [membersOnDemand, conversations, messages, activeConv, members, identity.publicKey, activeTab, requests]);

    async function loadMembers() {
        // With members on demand nothing is read whole: a block takes the person's card out of what is held.
        if (membersOnDemandRef.current === true) {
            const blocked = new Set(getBlockedUsers());
            setMembers(prev => prev.filter(m => !blocked.has(m.publicKey)));
            return;
        }
        if (membersOnDemandRef.current !== false) return;
        try {
            // A 403 members_on_demand turns the switch on (getMembersWhole): the names then come by key.
            const result = await getMembersWhole();
            const blocked = new Set(getBlockedUsers());
            setMembers(result.filter((m: Member) => m.publicKey !== identity.publicKey && !blocked.has(m.publicKey)));
        } catch { /* offline */ }
    }

    async function handleStartDm(memberPubkey: string) {
        try {
            const result = await createConversationApi(
                'dm',
                [identity.publicKey, memberPubkey],
                identity.publicKey,
            );
            // Asked for a DM: it is one, whatever type the answer names.
            const started = startedDm(result.conversation, await lockedGroupsOrNull(identity.publicKey));
            if (!started) { setChatRefusal(GROUP_HOLD_STARTED_DM_TEXT); return; }
            setActiveConv(started);
            setShowNewDm(false);
            setChatRefusal(null);
            await loadConversations();
        } catch (err: any) {
            showChatError(err, t('Failed to start conversation'));
        }
    }

    // E2E key context for a 2-party DM, or null for groups/unknown peer (NAT-1).
    function dmCtxFor(conv: Conversation | null): DMKeyContext | null {
        return dmKeyContext(conv, identity);
    }

    /** The other person's name for the "couldn't be locked" line; never a slice of their key. */
    function peerNameFor(conv: Conversation | null): string | null {
        if (!conv) return null;
        if (conv.peerCallsign) return conv.peerCallsign;
        const peer = (conv.participants || []).find(p => p && p !== identity.publicKey);
        return (peer && membersByPublicKey.get(peer)?.callsign) || null;
    }

    /** The conversation as the node has it now: the other person may have arrived since it was opened. */
    async function freshConversation(conv: Conversation): Promise<Conversation> {
        try {
            const result = await getConversationMessages(conv.id);
            if (!result.conversation) return conv;
            const held = holdConversation(result.conversation, await lockedGroupsOrNull(identity.publicKey), result.messages);
            setActiveConv(prev => (prev && prev.id === conv.id ? { ...prev, ...held, request: requestAfterRead(prev.request, held) } : prev));
            return { ...conv, ...held };
        } catch {
            return conv;
        }
    }

    /** Report, Block or Unblock on the person a direct message is with, from its header; the list is read again after a change. */
    function personSheet() {
        if (!memberSheet) return null;
        return (
            <MemberSheet
                kind={memberSheet.kind}
                me={identity.publicKey}
                targetPubkey={memberSheet.pubkey}
                name={memberSheet.name}
                onClose={() => setMemberSheet(null)}
                onBlockChanged={() => void loadConversations()}
            />
        );
    }

    /** The report on a request put away, by its own button or by Back: to the requests if it was sent, else to where it was opened. */
    function closeRequestReport() {
        // Only this report's own: one put away while it was still sending is marked later, with nothing up.
        const sent = !!reportingRequest && requestReported.current === reportingRequest;
        requestReported.current = null;
        setReportingRequest(null);
        if (!sent) return;
        setActiveConv(null);
        setActiveTab('requests');
        void loadConversations();
    }

    /** Report on a request, from its card or its chat: back to the requests once it is done, whichever it was from. */
    function requestReportCard() {
        if (!reportingRequest) return null;
        return (
            <ReportModal
                isOpen
                onClose={closeRequestReport}
                reporterPubkey={identity.publicKey}
                targetPubkey={reportingRequest.request.from}
                targetName=""
                title={t('Report this message')}
                note={t("This community's moderators will see this one message and who sent it. Nothing else in this chat is shared with them. Reporting a request blocks its sender too.")}
                onSubmitReason={async (reason) => {
                    const outcome = await reportRequestAndBlock(reportingRequest, identity, reason);
                    requestReported.current = reportingRequest;
                    // They are blocked and there is nothing to send again: the card says what became of the report.
                    if (outcome !== 'reported') return requestReportNotSentWords(outcome);
                }}
            />
        );
    }

    /**
     * A line as it goes to the node: readable in a group chat, locked in a DM. A DM that can't be locked gets one more
     * try with the node's copy of the conversation, then throws DmNotLockedError — never a readable fallback.
     */
    async function payloadFor(text: string, conv: Conversation, line: DmLineSeal): Promise<LockedLine> {
        try {
            return payloadForChat(text, conv, identity, line);
        } catch (e) {
            if (!isDmNotLocked(e)) throw e;
            return payloadForChat(text, await freshConversation(conv), identity, line);
        }
    }

    /**
     * An edit in a group's chat (lib/group-chat-lines.ts): the chat answer is read again first. Sealed when it is locked or
     * this browser has seen it locked (the sticky lock); readable only to a node from before locked chats, from a browser
     * that never saw this group locked; otherwise refused with a sentence, the words kept in the composer.
     */
    async function editInGroup(conv: Conversation, wasEditing: ApiMessage, opening: number): Promise<void> {
        const check = await groupSendCheck(conv);
        if (!check) return;
        const { plan, chat, chatErr } = check;
        const text = draft.trim();
        try {
            if (plan === 'readable') {
                // A node from before locked chats, and a browser that never saw this group locked (§14.3): as it always was.
                const { ciphertext, nonce } = encodePlaintext(text);
                await editMessageApi(wasEditing.id, identity.publicKey, ciphertext, nonce, conv.id);
            } else {
                await editSealedGroupLine(groupKeysNet, identity, indexedDbGroupLockStore, { groupId: groupIdKey(conv.id), messageId: wasEditing.id, metadata: wasEditing.metadata, text });
            }
        } catch (e) {
            if (saidGroupRefusal(e, conv.id, chat, chatErr)) return;
            throw e;
        }
        // The edit went. Its words were never kept as a draft (useKeptDraft keeps nothing while an edit is under way); the box is
        // emptied only while the same opening of this chat shows, never another chat's, nor this one's opened again since.
        if (openingRef.current === opening) {
            setDraft('');
            setReplyToMessage(null);
            setEditingMessage(null);
            setChatRefusal(null);
        }
        await loadMessages(conv.id);
    }

    /**
     * One new line, to its node. A group seen locked here, whatever the node now calls it, is sealed as a group's line or
     * refused; with the lock store unreadable, only a DM this browser knows goes on (lib/group-hold.ts). What it comes
     * after is worked out here, as it goes: the line before it may have just been taken. 'refused': nothing was stored,
     * and the sentence why is said. Anything thrown, the node may or may not have the line.
     */
    async function sendLineNow(line: NewChatLine, conv: Conversation, mentionCandidates: { pubkey: string; callsign: string | null | undefined }[]): Promise<'taken' | 'refused'> {
        const route = conv.type === 'group_thread' ? 'group' : await sendRouteOf(identity.publicKey, conv.id);
        if (route === 'refuse') {
            sayRefusal(conv.id, GROUP_HOLD_UNREAD_TEXT);
            return 'refused';
        }
        if (route !== 'group') {
            // Nothing is sent when a DM can't be locked (caught by lineSender). A DM line is sealed to its message id and
            // to the line it was written after.
            const seal: DmLineSeal = { messageId: line.id, after: lineAfter(conv.id).dm, replyToId: line.replyToId };
            const { ciphertext, nonce } = await payloadFor(line.text, conv, seal);
            let metadata = lineMetadata(line.replyToId ?? undefined);
            if (line.about) {
                // The listing it is about is sealed as its own part of this line, to the same key and message id, and travels in
                // the metadata as sealed bytes: the node reads nothing new (core chat-about.ts).
                const ctx = dmKeyContext(conv, identity) ?? dmKeyContext(await freshConversation(conv), identity);
                if (!ctx) throw new DmNotLockedError();
                metadata = metadataWithAbout(metadata, sealChatAbout(line.about, ctx, { senderPubHex: identity.publicKey, messageId: line.id, replyToId: line.replyToId }));
            }
            await sendMessageApi(conv.id, identity.publicKey, ciphertext, nonce, undefined, undefined, metadata, line.id);
            ownLineTaken(conv.id);
            return 'taken';
        }
        const check = await groupSendCheck({ ...conv, type: 'group_thread' });
        if (!check) return 'refused';
        const { plan, chat, chatErr } = check;
        if (plan === 'readable') {
            // A node from before locked chats, and a browser that never saw this group locked (§14.3): as it always was.
            const { ciphertext, nonce } = encodePlaintext(line.text);
            await sendMessageApi(conv.id, identity.publicKey, ciphertext, nonce, undefined, undefined,
                line.replyToId ? JSON.stringify({ replyToId: line.replyToId }) : undefined, line.id);
            return 'taken';
        }
        try {
            await sendSealedGroupLine(groupKeysNet, identity, indexedDbGroupLockStore, {
                groupId: groupIdKey(conv.id), text: line.text, clientId: line.id, replyToId: line.replyToId, after: lineAfter(conv.id).group, mentionCandidates,
            });
            return 'taken';
        } catch (e) {
            // A proxy's 5xx doesn't say the line wasn't stored: nothing is said until lineSender has asked the node.
            if (e instanceof GroupKeysRequestError && e.status >= 500) throw e;
            if (!saidGroupRefusal(e, conv.id, chat, chatErr)) throw e;
            return 'refused';
        }
    }

    /**
     * One attempt at a line, as the queue runs it. A refusal is as it always was: the sentence in place, the words back in
     * the composer. A failure with no answer leaves the words on the line: the node may have it, and a second copy sent from
     * the composer would go under a new id and reach the other person twice, where the line's Retry reuses its id. So the
     * node is asked first, as only the answer may have been lost. The chat may have closed by now, and this page gone: both
     * are looked at when an answer comes.
     */
    function lineSender(line: NewChatLine, conv: Conversation): SendChatLine {
        const mentionCandidates = (openGroup?.roster ?? []).map((r) => ({ pubkey: r.memberPubkey, callsign: r.callsign }));
        // A refused line back in the composer: its words and what they answer, and the listing it was about, or a Send from there
        // would seal them without it, past repair. All or none, so words written since never become a reply, nor these words
        // someone else's. What it answers isn't loaded: the composer can't show it, so all of it stays on the line, whose Retry
        // sends it whole.
        const wordsBack = () => {
            if (activeConvIdRef.current !== conv.id || !isPendingChatLine(line.id)) return;
            if (draftRef.current?.value || replyToRef.current) return;
            const answered = line.replyToId ? messagesById.get(line.replyToId) : null;
            if (answered === undefined) return;
            setDraft(prev => prev || line.text);
            if (answered) setReplyToMessage(prev => prev ?? answered);
            // The listing it was about, with the words: or a Send from the composer would seal them without it, past repair.
            if (line.about && !chatAboutDrafts.get(conv.id)) chatAboutDrafts.set(conv.id, line.about);
        };
        // Who the line under it names, taken as it was written (the chat in front then).
        const named = conv.id === activeConv?.id ? namedFor : null;
        return async () => {
            try {
                const answer = await sendLineNow(line, conv, mentionCandidates);
                if (answer === 'refused') wordsBack();
                else if (activeConvIdRef.current === conv.id) {
                    setChatRefusal(null);
                    // Taken, and the chat still in front: the moment for "Hear when {name} answers." under it (core's rule decides).
                    if (named) offerNamedLine(conv.id, { kind: 'answer', name: named, anchor: line.id, align: 'end' });
                }
                return answer;
            } catch (err: any) {
                // Not sent: a readable line the last check stopped as it left (lib/group-hold.ts readableLineTo).
                const stopped = err instanceof GroupChatKeyError;
                const refused = stopped || isDmNotLocked(err) || nodeSaidNo(err);
                if (!refused && await nodeHasLine(line, conv)) return 'taken';
                // No line here now: its row came, and that is the answer.
                if (isChatOnScreen(conv.id) && isPendingChatLine(line.id)) {
                    if (refused) wordsBack();
                    if (stopped) setChatRefusal(err.message);
                    else if (isDmNotLocked(err)) setChatRefusal(dmNotLockedLine(peerNameFor(conv)));
                    else showChatError(err, t('Failed to send message'));
                }
                if (!refused) throw err;
                return 'refused';
            }
        };
    }

    /** Whether the node's chat holds this line. No answer: not known, so no. */
    async function nodeHasLine(line: NewChatLine, conv: Conversation): Promise<boolean> {
        const read = conv.type === 'group_thread' ? readGroupChat(conv.id).then((r) => r.answer) : getConversationMessages(conv.id);
        const answer = await read.catch(() => null);
        return !!answer?.messages?.some((m: ApiMessage) => m.id === line.id);
    }

    function handleRetryLine(line: NewChatLine) {
        if (!activeConv) return;
        // Its words back in the composer go with the line now, and so does what they answer.
        if (draft === line.text) {
            setDraft('');
            if (replyToMessage?.id === line.replyToId) setReplyToMessage(null);
        }
        // The line carries its listing under its own id: the same listing waiting as a chip is spent with it, not sent twice.
        if (line.about && chatAboutDrafts.get(activeConv.id)?.postId === line.about.postId) chatAboutDrafts.drop(activeConv.id);
        setChatRefusal(null);
        retryChatLine(line.id, lineSender(line, activeConv));
    }

    /**
     * Before a line, an edit or a photo goes to a group's chat: its chat answer read again, and what may go
     * (lib/group-chat-lines.ts groupChatSendPlan). Null when nothing may, its sentence then said in place: a DM the node
     * calls a group's chat (the page reopens it as the DM), the plan's refusal, or a chat that takes no new lines.
     */
    async function groupSendCheck(conv: Conversation): Promise<{ plan: 'seal' | 'readable'; chat: GroupChatAnswer | null; chatErr: unknown } | null> {
        const { answer: chat, error: chatErr, isDm, ring } = await readGroupChat(conv.id, 1);
        // A DM the node calls a group's chat (finding 1): nothing leaves by the group route; the page reopens it as the DM.
        if (isDm) {
            sayRefusal(conv.id, GROUP_CHAT_IS_DM_TEXT);
            await loadMessages(conv.id);
            return null;
        }
        const plan = await groupChatSendPlan(ring, chat, chatErr);
        if (plan.kind === 'refuse') { sayRefusal(conv.id, plan.sentence); return null; }
        if (chat && chat.canPost === false) { sayRefusal(conv.id, chat.readOnly ? groupClosedShown({ kind: conv.groupKind }, t(GROUP_CHAT_WORDS.closed)) : t(GROUP_CHAT_WORDS.readOnly)); return null; }
        return { plan: plan.kind, chat, chatErr };
    }

    /** A sealed send's refusal said in place (true); false for anything else, which is the caller's to show. */
    function saidGroupRefusal(e: unknown, convId: string, chat: GroupChatAnswer | null, chatErr: unknown): boolean {
        if (e instanceof GroupChatKeyError) { sayRefusal(convId, e.message); return true; }
        // The node refuses this member the keys (a removal, or a node that won't say): nothing readable went.
        if (e instanceof GroupKeysRequestError && (e.status === 403 || e.status === 404)) { sayRefusal(convId, heldGroupRefusal(chat, chatErr, groupRing(convId).seenLockedInMemory())); return true; }
        if (e instanceof GroupKeysRequestError) { sayRefusal(convId, e.message); return true; }
        return false;
    }

    /** Why a line of `convId` didn't go, said in that chat: a line can get its answer after the member has moved on. */
    function sayRefusal(convId: string, sentence: string) {
        if (activeConvIdRef.current === convId) setChatRefusal(sentence);
    }

    /**
     * A photo in a group's chat (DESIGN-group-chat-photos-fable.md §2.2): fitted within 800 px on its longest side
     * (lib/photo-resize.ts, the rule for every photo, a DM's too), then its caption
     * sealed as part 'body' and the photo as part 'attachment' under the line's one key and the keyring's epoch, both sealed
     * again on a 409 (lib/group-chat-lines.ts sendSealedGroupLine). Only ever sealed: a node from before locked chats gets
     * none (§2.6). Every refusal is said above the box, the picture kept; not optimistic, as a DM photo isn't.
     */
    async function sendPhotoInGroup(conv: Conversation, file: File, caption: string, clientId: string, opening: number): Promise<boolean> {
        setSending(true);
        try {
            const check = await groupSendCheck(conv);
            if (!check) return false;
            if (check.plan === 'readable') { setChatRefusal(GROUP_CHAT_OLD_NODE_NOTICE); return false; }
            const dataUri = await resizePhotoFile(file).catch(() => { throw new Error(t('Could not load image')); });
            await chatSettled(conv.id);
            try {
                await sendSealedGroupLine(groupKeysNet, identity, indexedDbGroupLockStore, {
                    groupId: groupIdKey(conv.id), text: caption, photo: dataUri, clientId, replyToId: replyToMessage?.id ?? null, after: lineAfter(conv.id).group,
                    mentionCandidates: (openGroup?.roster ?? []).map((r) => ({ pubkey: r.memberPubkey, callsign: r.callsign })),
                });
            } catch (e) {
                if (saidGroupRefusal(e, conv.id, check.chat, check.chatErr)) return false;
                throw e;
            }
            // The line went: its chat goes to the top of the list wherever the member is now. The reply it answered goes with
            // it, only while the same opening shows (never another chat's reply under way).
            movedByMyLine(conv.id);
            if (openingRef.current === opening) {
                setReplyToMessage(null);
                setChatRefusal(null);
            }
            await loadMessages(conv.id);
            return true;
        } catch (err: any) {
            if (openingRef.current === opening) setChatRefusal(nodeRefusal(err)?.message ?? (err?.message || t('Failed to send image')));
            return false;
        } finally {
            setSending(false);
        }
    }

    /** A line of mine left this tab in `convId`: its chat goes to the top of the list at once (lib/chat-list-order.ts). */
    function movedByMyLine(convId: string) {
        noteLineSentHere(convId, conversations, outsideChats.filter((c) => c.state === 'open'));
    }

    /**
     * The node took a new line of this member's in `convId`: where it said their next line was their request's, that was
     * it, so the chat waits now, before the read after it lands or if it never does (lib/dm-requests.ts requestAfterOwnLine).
     */
    function ownLineTaken(convId: string) {
        setActiveConv(prev => {
            if (!prev || prev.id !== convId) return prev;
            const request = requestAfterOwnLine(prev.request, identity.publicKey);
            return request === prev.request ? prev : { ...prev, request };
        });
    }

    async function handleSend() {
        if (!draft.trim() || !activeConv) return;

        const wasEditing = editingMessage;
        if (wasEditing) {
            // This opening of the chat, taken now: the answer may land after the member has left it (openingRef).
            const opening = openingRef.current;
            const conv = activeConv;
            setSending(true);
            try {
                if (activeConv.type === 'group_thread') {
                    await editInGroup(activeConv, wasEditing, opening);
                    return;
                }
                // A group seen locked here, whatever the node now calls it, is sealed as a group's line or refused; with the
                // lock store unreadable, only a DM this browser knows goes on (lib/group-hold.ts).
                const route = await sendRouteOf(identity.publicKey, activeConv.id);
                if (route === 'group') {
                    await editInGroup({ ...activeConv, type: 'group_thread' }, wasEditing, opening);
                    return;
                }
                if (route === 'refuse') {
                    sayRefusal(conv.id, GROUP_HOLD_UNREAD_TEXT);
                    return;
                }
                const line: DmLineSeal = {
                    messageId: wasEditing.id,
                    after: lineViews?.get(wasEditing.id)?.after ?? null,
                    replyToId: dmReplyToOf(wasEditing.metadata) ?? null,
                };
                const { ciphertext, nonce } = await payloadFor(draft.trim(), activeConv, line);

                const prevMessages = messages;
                const nowIso = new Date().toISOString();
                setMessages(prev => prev.map(m => m.id === wasEditing.id ? {
                    ...m,
                    ciphertext,
                    nonce,
                    editedAt: nowIso,
                } : m));

                try {
                    if (isNodeReadableChat(activeConv)) await editMessageApi(wasEditing.id, identity.publicKey, ciphertext, nonce, conv.id);
                    else await editMessageApi(wasEditing.id, identity.publicKey, ciphertext, nonce);
                    // Emptied only while the same opening of this chat shows (as editInGroup's).
                    if (openingRef.current === opening) {
                        setEditingMessage(null);
                        setDraft('');
                        setChatRefusal(null);
                    }
                    await loadMessages(conv.id);
                } catch (err: any) {
                    // This chat's lines as they were, never over another chat's.
                    if (openingRef.current === opening) setMessages(prevMessages);
                    throw err;
                }
            } catch (err: any) {
                // An edit that didn't go keeps its words in the box; why is said only where it was written.
                if (openingRef.current !== opening) return;
                if (err instanceof GroupChatKeyError) setChatRefusal(err.message);
                else if (isDmNotLocked(err)) setChatRefusal(dmNotLockedLine(peerNameFor(conv)));
                else showChatError(err, t('Failed to edit message'));
            } finally {
                setSending(false);
            }
            return;
        }

        // A new line shows at once, and the composer is the member's again; what becomes of the line is the line's to say.
        // The listing the member came from (Message on a Need or an Offer) goes with this line, and the chip is spent: the line
        // itself holds it from here, so a Retry carries it too.
        const about = activeConv.type === 'dm' ? chatAboutDrafts.get(activeConv.id) : null;
        const line: NewChatLine = { id: newDmMessageId(), conversationId: activeConv.id, owner: identity.publicKey, text: draft.trim(), replyToId: replyToMessage?.id ?? null, ...(about ? { about } : {}) };
        setDraft('');
        setReplyToMessage(null);
        setChatRefusal(null);
        if (about) chatAboutDrafts.drop(activeConv.id);
        sendChatLine(line, lineSender(line, activeConv));
        // On the list at once, as on screen: the chat goes to the top, whatever becomes of the line (a failed one waits there).
        movedByMyLine(activeConv.id);
    }

    /**
     * The one path a photo leaves by — 📎, paste and drop all end up here. In a DM
     * nothing inside it changed: resize, encrypt the blob as the attachment,
     * encrypt the caption as the message body. A group's goes sealed as the group's
     * (sendPhotoInGroup). Returns whether it got away, so a caller holding a draft
     * knows whether to clear it. `clientId`: the id a waiting group photo keeps.
     */
    async function handleSendImage(file: File, caption = '', clientId?: string): Promise<boolean> {
        if (!activeConv) return false;
        // This opening of the chat, taken now: the answer may land after the member has left it (openingRef).
        const opening = openingRef.current;
        // A group's chat, and a group seen locked here whatever the node now calls it (lib/group-hold.ts): sealed as the
        // group's photo under its keyring's epoch or not sent, never DM-sealed to whoever the node lists. An unreadable lock
        // store sends none to a conversation this browser doesn't know as a DM.
        const route = activeConv.type === 'group_thread' ? 'group' : await sendRouteOf(identity.publicKey, activeConv.id);
        if (route === 'group') return sendPhotoInGroup({ ...activeConv, type: 'group_thread' }, file, caption, clientId ?? newDmMessageId(), opening);
        if (route === 'refuse') { setChatRefusal(GROUP_HOLD_UNREAD_TEXT); return false; }
        // An event's or an enterprise's chat: the node reads it by design, so it takes no photo (design §4).
        if (activeConv.type !== 'dm') { setChatRefusal(NODE_READABLE_NO_PHOTOS_TEXT); return false; }
        setSending(true);
        try {
            const dataUri = await resizePhotoFile(file).catch(() => { throw new Error(t('Could not load image')); });
            // Locked or not sent, the picture and its caption alike; one more try with the node's copy of the chat.
            const conv = dmCtxFor(activeConv) ? activeConv : await freshConversation(activeConv);
            await chatSettled(conv.id);
            // Both sealed to the message's own id, each as its own part, so neither can stand in for the other, and each signed by
            // me (format 4), so the other person can't put a picture in my name.
            const messageId = newDmMessageId();
            const replyToId = replyToMessage?.id ?? null;   // sealed into both parts, as the metadata below names it
            const encImg = lockForDm(dataUri, conv, identity, { messageId, part: 'attachment', replyToId });       // big blob -> lazy attachment
            const encCap = lockForDm(caption, conv, identity, { messageId, part: 'body', after: lineAfter(conv.id).dm, replyToId });   // caption (often empty) -> message body
            const metadata = lineMetadata(replyToMessage?.id);
            await sendMessageApi(activeConv.id, identity.publicKey, encCap.ciphertext, encCap.nonce, 'image',
                { data: encImg.ciphertext, nonce: encImg.nonce, mime: 'image/jpeg' }, metadata, messageId);
            ownLineTaken(activeConv.id);
            movedByMyLine(activeConv.id);
            if (openingRef.current === opening) {
                setReplyToMessage(null);
                setChatRefusal(null);
            }
            await loadMessages(activeConv.id);
            return true;
        } catch (err: any) {
            if (openingRef.current !== opening) return false;
            if (isDmNotLocked(err)) setChatRefusal(dmNotLockedLine(peerNameFor(activeConv)));
            else showChatError(err, t('Failed to send image'));
            return false;
        } finally {
            setSending(false);
        }
    }

    /**
     * A voice message (DESIGN-cross-chat-voice-fable.md §5.4, V4), as the phone sends it: in a DM, sealed here as the message's
     * part `voice` (core sealDmVoice) beside empty words sealed as part 'body', so the thread check reads it like any line and
     * the sound opens only once its words have; in a locked group's chat, under the line's own message key (sendSealedGroupLine).
     * Only in a DM both have accepted and a locked group (the microphone shows nowhere else); never as a request, never in an
     * event's or an enterprise's chat. `lineId` is the recording's own, the same on every try, so a Send after a try that timed
     * out but landed is the node's duplicate: one line. `signal` is the recorder's 60 s: it aborts the request, and an answer
     * after it changes nothing here. Every refusal is said above the box and thrown as VoiceNotSentError, so the recorder keeps
     * the recording for another try and says nothing more.
     */
    async function sendVoice(voice: VoiceInput, lineId: string, signal: AbortSignal): Promise<void> {
        const conv0 = activeConv;
        if (!conv0) throw new VoiceNotSentError(t(VOICE_WORDS.failedToSend));
        const notSent = (sentence: string): never => { sayRefusal(conv0.id, sentence); throw new VoiceNotSentError(sentence); };
        // A community that doesn't take voice lines (core voiceLinesOn, read now, as the phone reads it at send) gets none: kept.
        if (!nodeTakesVoice(communityInfoRef.current)) notSent(t(VOICE_LINES_WORDS.notTaken));
        if (voiceSendingRef.current) notSent(t(VOICE_WORDS.waitForLast));
        voiceSendingRef.current = true;
        try {
            const route = conv0.type === 'group_thread' ? 'group' : await sendRouteOf(identity.publicKey, conv0.id);
            if (route === 'refuse') notSent(GROUP_HOLD_UNREAD_TEXT);
            const replyToId = replyToMessage?.id ?? null;
            if (route === 'group') {
                const conv = { ...conv0, type: 'group_thread' } as Conversation;
                const check = await groupSendCheck(conv);
                if (!check) throw new VoiceNotSentError(chatRefusal ?? '');
                if (check.plan === 'readable') notSent(GROUP_CHAT_OLD_NODE_NOTICE);
                await chatSettled(conv.id);
                try {
                    await sendSealedGroupLine(groupKeysNet, identity, indexedDbGroupLockStore, {
                        groupId: groupIdKey(conv.id), text: '', voice, clientId: lineId, replyToId, after: lineAfter(conv.id).group, signal,
                    });
                } catch (e) {
                    if (e instanceof VoiceRefusedError) notSent(t(VOICE_WORDS.cantSend));
                    if (saidGroupRefusal(e, conv.id, check.chat, check.chatErr)) throw new VoiceNotSentError('');
                    throw e;
                }
            } else {
                // An event's or an enterprise's chat (the node reads it by design), or a request: no voice (§3.5, §5.3).
                if (conv0.type !== 'dm' || requestMode !== 'none') notSent(t(VOICE_WORDS.notInThisChat));
                const conv = dmCtxFor(conv0) ? conv0 : await freshConversation(conv0);
                const ctx = dmCtxFor(conv);
                if (!ctx) notSent(dmNotLockedLine(peerNameFor(conv0)));
                await chatSettled(conv.id);
                let sealed: { ciphertext: string; nonce: string };
                try {
                    sealed = sealDmVoice(voice, ctx!, { senderPubHex: identity.publicKey, messageId: lineId, replyToId });
                } catch (e) {
                    notSent(e instanceof VoiceRefusedError ? t(VOICE_WORDS.cantSend) : dmNotLockedLine(peerNameFor(conv0)));
                    throw e;
                }
                // Its words: empty, sealed as part 'body' to the same id and reply, after the newest line this browser had (a try
                // that landed is answered by the node as the line it stored, whatever this one says).
                const words = lockForDm('', conv, identity, { messageId: lineId, part: 'body', after: lineAfter(conv.id).dm, replyToId });
                await sendMessageApi(conv0.id, identity.publicKey, words.ciphertext, words.nonce, 'voice',
                    { data: sealed.ciphertext, nonce: sealed.nonce, mime: VOICE_MIME }, lineMetadata(replyToId), lineId, signal);
                if (signal.aborted) throw new Error(t(VOICE_WORDS.givenUp));
                ownLineTaken(conv0.id);
            }
            if (signal.aborted) throw new Error(t(VOICE_WORDS.givenUp));
            movedByMyLine(conv0.id);
            if (activeConvIdRef.current === conv0.id) { setReplyToMessage(null); setChatRefusal(null); }
            // The node has it: the 60 s give-up stops here. The chat's reload goes on without it (as the phone's does), so a
            // slow reload never says a sent voice message is taking too long; one that fails leaves it to the next poll.
            void loadMessages(conv0.id).catch(() => false);
        } catch (err) {
            if (err instanceof VoiceNotSentError) throw err;
            if (signal.aborted) throw new Error(t(VOICE_WORDS.givenUp));
            if (isDmNotLocked(err)) notSent(dmNotLockedLine(peerNameFor(conv0)));
            const said = (err as { message?: unknown } | null)?.message;
            notSent(nodeRefusal(err)?.message ?? (typeof said === 'string' && said ? chatLineWords(said) : t(VOICE_WORDS.failedToSend)));
        } finally {
            voiceSendingRef.current = false;
        }
    }

    /** Let go of the preview and the object URL behind its thumbnail. */
    function clearPendingImage() {
        setPendingImage(prev => {
            if (prev?.previewUrl) {
                try { URL.revokeObjectURL(prev.previewUrl); } catch {}
            }
            return null;
        });
    }

    /**
     * Where a pasted or dropped picture lands: checked, then held in the preview
     * until the person says Send. Anything we refuse says so in one line above
     * the composer rather than in an alert() the person has to dismiss.
     */
    function offerImage(file: File) {
        if (!activeConv) return;

        // A group's photo is sealed in this browser (sendPhotoInGroup), so a group chat
        // not locked here takes none: its own notice says why (groupPhotoRefusal).
        // Nor does a chat the node reads by design, an enterprise's (design §4). Say
        // so where the person is looking and send nothing. (A group chat whose answer
        // isn't in yet, and a DM whose other person isn't known yet, still open the
        // preview: Send checks again, and says why nothing went, keeping the picture.)
        if (activeConv.type === 'group_thread') {
            if (groupPhotoRefusal) {
                clearPendingImage();
                setImageNotice(groupPhotoRefusal);
                return;
            }
        } else if (activeConv.type !== 'dm') {
            clearPendingImage();
            setImageNotice(NODE_READABLE_NO_PHOTOS_TEXT);
            return;
        }

        // Nor while a message request waits for this member, or for the other to accept, or while the opener's chat is still
        // being read (lib/dm-requests.ts): a paste goes nowhere then, as a drop does, and the 📎 is hidden.
        if (!requestTakesPhoto(requestMode)) {
            clearPendingImage();
            return;
        }

        const refusal = chatImageRefusal(file);
        if (refusal) {
            clearPendingImage();
            setImageNotice(refusal);
            return;
        }

        setImageNotice(null);
        let previewUrl: string | null = null;
        try { previewUrl = URL.createObjectURL(file); } catch { previewUrl = null; }
        setPendingImage(prev => {
            if (prev?.previewUrl) {
                try { URL.revokeObjectURL(prev.previewUrl); } catch {}
            }
            return { file, previewUrl, clientId: newDmMessageId() };
        });
    }

    /** Send the previewed picture, carrying whatever is in the composer as its caption. */
    async function sendPendingImage() {
        if (!pendingImage || sending) return;
        // The photo, its caption and the chat's key, taken now: the upload may land after the member has left the chat.
        const photo = pendingImage;
        const caption = draft.trim();
        const sentFrom = chatBoxKey(activeConv);
        const sent = await handleSendImage(photo.file, caption, photo.clientId);
        if (!sent) return;
        // That photo leaves the preview, never one picked since (another chat's, or this one's opened again).
        setPendingImage(prev => {
            if (prev?.clientId !== photo.clientId) return prev;
            if (prev.previewUrl) { try { URL.revokeObjectURL(prev.previewUrl); } catch {} }
            return null;
        });
        // A normal send clears the draft; so does this one, by the key taken at Send (lib/chat-drafts.ts draftSent).
        draftSent(sentFrom, caption);
    }

    /** A paste only becomes ours when it is carrying a picture. */
    function handleComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
        const file = imageFromTransfer(e.clipboardData);
        if (!file) return;   // text and everything else: exactly as before
        e.preventDefault();
        offerImage(file);
    }

    // While the preview is open it owns Enter and Escape, wherever focus sits —
    // the person may still be typing the caption, or be on one of the buttons.
    useEffect(() => {
        if (!pendingImage) return;
        function onKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') {
                e.preventDefault();
                clearPendingImage();
                return;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
                // Enter on a focused button already means "press it".
                if ((e.target as HTMLElement | null)?.tagName === 'BUTTON') return;
                e.preventDefault();
                void sendPendingImage();
            }
        }
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    });

    // Leaving a conversation drops anything it was holding.
    useEffect(() => {
        clearPendingImage();
        setImageNotice(null);
        setChatRefusal(null);
        setDragActive(false);
        dragDepthRef.current = 0;
        setActiveEditNoticeId(null);
    }, [activeConv?.id]);

    // A picture waiting for Send goes once the chat takes none: the opener's line found in it when its read lands, or a
    // request waiting for this member. Its Send would only be refused under the sentence saying they can't yet.
    useEffect(() => {
        if (!requestTakesPhoto(requestMode)) clearPendingImage();
    }, [requestMode]);

    // So does one pasted into a group chat before its answer came, once that answer says the chat isn't locked here: the
    // chat's notice says why in its place.
    useEffect(() => {
        if (!pendingImage || !groupPhotoRefusal) return;
        clearPendingImage();
        setImageNotice(groupPhotoRefusal);
    }, [groupPhotoRefusal, pendingImage]);

    // What decryptMessage() puts in place of a body it could not read. A photo's
    // body is its caption, so these must never be shown as one.
    const UNREADABLE_BODIES = [t('[Encrypted — update your app to read]'), t('[Unable to decrypt this message]'), chatLineWords(DM_LINE_NOT_VERIFIED_TEXT)];
    /** A DM line's words: a member's as written; the app's own stand-ins (no words, a tombstone) in the member's language. */
    const dmShownText = (view: Parameters<typeof dmLineShownText>[0]): string =>
        (view?.text != null && view.text !== DM_LINE_DELETED_TEXT ? view.text : chatLineWords(dmLineShownText(view)));

    function decryptMessage(msg: ApiMessage): string {
        // A locked group chat's line, as drawn (groupLineShown): never a row's own words unless they opened.
        const g = groupShown?.get(msg.id);
        if (g) return g.text ?? formatSystemMessage(msg, identity.publicKey, userTransactionsByPostId, userTransactionsById);
        try {
            // A DM's line, as the thread check judged it: never a row's words unless they opened.
            const view = lineViews?.get(msg.id);
            if (view) {
                if (view.mark === 'not-verified' && isEncryptedNonce(msg.nonce) && !dmCtxFor(activeConv)) return t('[Encrypted — update your app to read]');
                return dmShownText(view);
            }
            if (msg.nonce === '00000') return msg.ciphertext;
            if (isEncryptedNonce(msg.nonce)) {
                const ctx = dmCtxFor(activeConv);
                if (!ctx) return t('[Encrypted — update your app to read]');
                // A line outside the loaded thread (a quoted one): opened on its own, bound the same way.
                try {
                    return openDmLine({ ciphertext: msg.ciphertext, nonce: msg.nonce }, ctx,
                        { conversationId: ctx.conversationId, senderPubHex: msg.authorPubkey, messageId: msg.id, part: 'body', metadata: msg.metadata }).text;
                } catch {
                    return chatLineWords(DM_LINE_NOT_VERIFIED_TEXT);
                }
            }
            return decodePlaintext(msg.ciphertext, msg.nonce);
        } catch {
            return t('[Unable to decrypt this message]');
        }
    }

    /**
     * The quote of the message a reply answers, from that message as the thread judged it (core dmQuoteFrom): its words
     * only if they opened, its named author only if the line is theirs, with its mark. In a DM the node can rewrite the
     * row a verified reply answers while keeping its id (as a notice, the admin page's message, or a line its named sender
     * didn't sign): the quote then says what the row is, never "You" or the other person's name over words it can't confirm.
     */
    function quoteOf(parent: ApiMessage | undefined): { author: string; text: string; note: string | null; named: boolean } {
        if (!parent) return { author: t('Someone'), text: t('Message not found'), note: null, named: false };
        // In a locked group chat, the answered line as drawn: under its signer's name, or nobody's.
        const g = groupShown?.get(parent.id);
        if (g) {
            // The name and words of a line that is nobody's, or a tombstone's, are the app's own: in the member's language.
            const author = g.mine ? t('You') : g.nodeLine ? 'BeanPool' : chatAuthorWords(g.name ?? GROUP_LINE_UNVERIFIED_NAME);
            // A photo line quotes as a DM's does: "🔒 Photo" (DESIGN-group-chat-photos-fable.md §2.3).
            const text = g.text === null ? formatSystemMessage(parent, identity.publicKey, userTransactionsByPostId)
                : g.unattributed || g.nodeLine ? chatLineWords(g.text) : parent.type === 'image' ? t('🔒 Photo') : parent.type === 'voice' ? t(VOICE_WORDS.line) : g.text;
            return { author, text, note: null, named: false };
        }
        const view = lineViews?.get(parent.id);
        if (lineViews) {
            const from = dmQuoteFrom({ authorPubkey: parent.authorPubkey, nonce: parent.nonce, type: parent.type, metadata: parent.metadata }, view);
            if (from === 'notice') return { author: chatLineWords(dmQuoteLabel(from)), text: formatSystemMessage(parent, identity.publicKey, userTransactionsByPostId), note: null, named: false };
            if (from !== 'author') return { author: chatLineWords(dmQuoteLabel(from)), text: dmShownText(view), note: null, named: false };
        }
        return {
            author: membersByPublicKey.get(parent.authorPubkey)?.callsign
                || (parent.authorPubkey === identity.publicKey ? t('You') : t('A member')),
            // A voice line's words are empty: it quotes as what it is (V4), as the phone's quote does.
            text: parent.type === 'image' ? t('🔒 Photo') : parent.type === 'voice' ? t(VOICE_WORDS.line) : decryptMessage(parent),
            note: chatLineWords(dmLineMarkText(view?.mark)) ?? null,
            named: true,
        };
    }

    /**
     * The answered message drawn at the top of a reply's bubble, as the thread judged it (quoteOf), never its row's raw
     * words and name: on a row, and on a line still going. `ink`: its words on this bubble's own colour.
     */
    function replyQuote(replyToId: string, isMe: boolean, ink = isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)') {
        const quoted = quoteOf(messagesById.get(replyToId));
        return (
            <div
                data-testid="dm-quote"
                style={{
                    background: ink === 'var(--bp-chip-danger-ink)' ? 'transparent' : isMe ? 'var(--bg-card)' : 'var(--bg-secondary)',
                    borderLeft: `3px solid ${ink}`,
                    padding: '4px 8px',
                    borderRadius: '4px',
                    marginBottom: '6px',
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                }}
                onClick={() => {
                    const el = document.getElementById(`msg-${replyToId}`);
                    if (el) {
                        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        el.style.transition = 'background-color 0.5s';
                        const origBg = el.style.backgroundColor;
                        el.style.backgroundColor = 'var(--bg-hover)';
                        setTimeout(() => { el.style.backgroundColor = origBg; }, 1500);
                    }
                }}
            >
                <div style={{ fontWeight: 700, fontSize: '0.75rem', color: ink, marginBottom: '2px' }}>
                    {quoted.author}
                </div>
                <div style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '280px' }}>
                    {quoted.text}
                </div>
                {quoted.note && (
                    <div data-testid="dm-quote-note" style={{ fontStyle: 'italic', fontSize: '0.7rem', whiteSpace: 'normal' }}>⚠️ {quoted.note}</div>
                )}
            </div>
        );
    }

    function getConversationTitle(conv: Conversation): string {
        // An event chat is named after its event, which is why the conversation row carries `name`.
        if (conv.type === 'event_thread') return conv.name || t('Event chat');
        // A place circle's stored name is English: it reads in the member's language, here as on the phone's rows.
        if (conv.type === 'group_thread') return groupNameShown({ name: conv.name ?? '', kind: conv.groupKind }) || t('Group');
        // An enterprise's thread is named after the enterprise (engine/enterprise-thread.ts), as the phone's header is: never
        // after whichever member's key comes first, which made its header button read "Ben, enterprise page".
        if ((conv.type as string) === 'enterprise_thread') return conv.name || t('Enterprise chat');
        // Prefer server-provided peerCallsign, fall back to member lookup
        if (conv.peerCallsign) return conv.peerCallsign;
        const otherPubkey = conv.participants.find(p => p !== identity.publicKey) || '';
        const member = membersByPublicKey.get(otherPubkey);
        // A deal's chat can be with an enterprise.
        return ledgerPeerName({ name: member?.callsign });
    }

    /** A group chat's face, as the phone's rows and header draw it: the group's picture, else its category's emblem. */
    function groupChatPicture(conv: Conversation): string {
        return conv.avatarUrl || bundledGroupEmblem(conv.category);
    }

    /**
     * The key a chat's ready-made face is chosen from when it has no picture: a DM's other person, else the chat's own id
     * (an enterprise thread's id is the enterprise's key). The list row and the chat's header both ask here, so they agree.
     */
    function chatFaceKey(conv: Conversation): string {
        return (conv.type === 'dm' && conv.participants?.find(p => p !== identity.publicKey)) || conv.id;
    }

    /**
     * An avatar circle: the picture, else the ready-made picture chosen from `faceKey` (no bare initial, Pictures S4).
     * A key, never a name: People, MemberAvatar and the phone choose a photoless member's face from their key, and a
     * callsign here gave the same person another face one tap later (#2511 review).
     */
    function renderAvatar(avatarUrl: string | null | undefined, faceKey: string, size = 40, style?: React.CSSProperties) {
        const resolved = resolveAvatarUrl(avatarUrl, faceKey) || '/avatars/avatar_bean_green.webp';
        return (
            <img
                src={resolved}
                alt=""
                style={{
                    width: `${size}px`, height: `${size}px`, borderRadius: '50%',
                    objectFit: 'cover', flexShrink: 0, ...style,
                }}
            />
        );
    }


    // ===================== RENDER =====================

    const cardStyle: React.CSSProperties = {
        background: 'var(--bg-card)',
        border: '1px solid var(--border-primary)',
        borderRadius: '12px',
        padding: '0.75rem 1rem',
        marginBottom: '0.5rem',
        cursor: 'pointer',
        transition: 'border-color 0.2s',
    };

    const inputStyle: React.CSSProperties = {
        flex: 1,
        padding: '0.5rem 1rem',
        borderRadius: '20px',
        border: '1px solid var(--border-input)',
        background: 'var(--bg-secondary)',
        color: 'var(--text-primary)',
        fontSize: '0.95rem',
        fontFamily: 'inherit',
        outline: 'none',
        height: '40px',
        boxSizing: 'border-box',
    };

    const chatRefusalNotice = chatRefusal ? (
        <div
            role="alert"
            data-testid="chat-refusal"
            style={{
                display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px',
                padding: '0.5rem 1rem', background: 'var(--bg-secondary)',
                borderTop: '1px solid var(--border-primary)',
                fontSize: '0.85rem', color: 'var(--text-secondary)',
            }}
        >
            {/* The app's own refusals (lib/group-hold.ts, group-chat-keys.ts, dm-lock.ts) in the member's language; the node's as it wrote them. */}
            <span style={{ minWidth: 0, flex: 1, wordBreak: 'break-word' }}>{chatLineWords(chatRefusal)}</span>
            <button
                type="button"
                onClick={() => setChatRefusal(null)}
                aria-label={t('Dismiss')}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1rem', padding: '6px', minWidth: '28px', minHeight: '28px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
            >
                ✕
            </button>
        </div>
    ) : null;

    // Message on a contact in another community (slice S5 part 2, lib/message-anyone.ts messageOnWeb): someone blocked is
    // refused first, an existing chat across included (#3354 review); else a chat with them the list shows opens (here, a
    // request of theirs too, or across while it can be written in), or one is made from their link. A refusal says why, in
    // the chat page's own refusal line; never a tap that does nothing. Where whose the link's address is can't be said for
    // certain nothing opens: the address is handed back, and Contacts stays, with the link to it.
    const messageAcross = async (links: Array<{ key: string; community: string }>, name: string): Promise<string | null> => {
        // The list as it stands; asked for, within Message's deadline, when this page has none yet (a tap before its first answer).
        const listed: ListedChats = conversations.length || requests ? [...conversations, ...(requests?.conversations ?? [])]
            : () => getConversations(identity.publicKey);
        const done = await messageOnWeb(links, name, listed);
        if ('elsewhere' in done) return done.elsewhere;
        setShowContacts(null);
        if ('dm' in done) void handleStartDm(done.dm);
        else if ('across' in done) setOpenOutside(done.across);
        else setChatRefusal(done.refused);
        return null;
    };

    if (showContacts) {
        return (
            <ContactsPage
                identity={identity}
                start={showContacts}
                onBack={() => setShowContacts(null)}
                onMessage={(pubkey) => { setShowContacts(null); void handleStartDm(pubkey); }}
                onMessageAcross={messageAcross}
            />
        );
    }

    // New DM overlay with members on demand (lib/members-on-demand): the people this member already talks to, named
    // from their chats' rows, then a search the node answers, never a list of everyone. Every control at least 44 px.
    // Someone in another community (X4): their chat, or the address cards, each a page of its own as on the phone.
    if (openOutside) {
        // Accepted from the requests: Back goes on to the chats, as an accepted community request's does (onAccepted below).
        return <OutsideChatThread chatId={openOutside} onBack={() => setOpenOutside(null)} onAccepted={() => setActiveTab('messages')} />;
    }
    if (openGuest) {
        return <GuestChatThread chatId={openGuest} onBack={() => setOpenGuest(null)} />;
    }
    if (showCard) {
        return <AddressCardPanel onBack={() => setShowCard(false)} onOpenChat={(id) => { setShowCard(false); setOpenOutside(id); }} />;
    }

    if (showNewDm && membersOnDemand === true) {
        const blocked = new Set(getBlockedUsers());
        const seen = new Set<string>();
        const recents = conversations.filter(c => c.type === 'dm').flatMap(c => {
            const peer = (c.participants || []).find(p => p && p !== identity.publicKey);
            if (!peer || blocked.has(peer) || seen.has(peer)) return [];
            seen.add(peer);
            const held = membersByPublicKey.get(peer);
            return [{ publicKey: peer, callsign: ledgerPeerName({ name: c.peerCallsign || held?.callsign }), avatarUrl: c.peerAvatar ?? held?.avatarUrl ?? null }];
        });
        // Friends not already offered above, so each person shows once.
        const friendsToPick = pickerFriends === null || pickerFriends === 'failed' ? []
            : pickerFriends.filter(f => f.publicKey && f.publicKey !== identity.publicKey && !blocked.has(f.publicKey) && !seen.has(f.publicKey))
                .map(f => ({ publicKey: f.publicKey, callsign: f.callsign || t('A member'), avatarUrl: f.avatarUrl ?? null }));
        const typed = pickerQuery.trim();
        const found = (pickerSearch.found || []).filter(m => m.publicKey !== identity.publicKey && !blocked.has(m.publicKey));
        const pick = (p: { publicKey: string; callsign: string; avatarUrl?: string | null }) => (
            <button
                type="button"
                key={p.publicKey}
                data-testid="dm-pick"
                onClick={() => handleStartDm(p.publicKey)}
                style={{
                    ...cardStyle, display: 'flex', alignItems: 'center', gap: '0.75rem', width: '100%', minHeight: '44px',
                    textAlign: 'left', fontFamily: 'inherit', fontSize: 'inherit', color: 'var(--text-primary)',
                }}
            >
                {renderAvatar(p.avatarUrl, p.publicKey, 36)}
                <span style={{ fontWeight: 600, minWidth: 0, overflowWrap: 'anywhere' }}>{p.callsign}</span>
            </button>
        );
        const note: React.CSSProperties = { color: 'var(--text-muted)', fontSize: '0.85rem', margin: '0 0 0.75rem' };
        return (
            <div className="p-4 max-w-xl mx-auto w-full" data-testid="new-message-on-demand">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                    <button
                        type="button"
                        onClick={() => { setShowNewDm(false); setPickerQuery(''); }}
                        style={{ background: 'none', border: 'none', color: 'var(--bp-accent-fill)', fontSize: '1rem', cursor: 'pointer', fontFamily: 'inherit', minHeight: '44px', minWidth: '44px', padding: '0 0.25rem' }}
                    >
                        {t('← Back')}
                    </button>
                    <h2 style={{ fontSize: '1.2rem', margin: 0 }}>
                        {t('New Message')}
                    </h2>
                </div>
                {chatRefusalNotice && <div style={{ marginBottom: '0.75rem' }}>{chatRefusalNotice}</div>}
                {contactsRow({ ...cardStyle, marginBottom: '1rem' })}
                {outsideRow({ ...cardStyle, marginBottom: '1rem' })}

                <label htmlFor="new-message-search" style={{ display: 'block', fontWeight: 600, fontSize: '0.9rem', marginBottom: '0.4rem' }}>
                    {t('Find someone by name')}
                </label>
                <input
                    id="new-message-search"
                    type="search"
                    value={pickerQuery}
                    onChange={e => setPickerQuery(e.target.value)}
                    placeholder={t('Type a name…')}
                    style={{ ...inputStyle, width: '100%', height: '44px', marginBottom: '0.4rem' }}
                />
                <p style={note} aria-live="polite" data-testid="new-message-search-status">
                    {typed && typed.length < MEMBERS_SEARCH_MIN_CHARS ? tn(MEMBERS_SEARCH_MIN_CHARS, 'Type at least {n} letter of a name.', 'Type at least {n} letters of a name.')
                        : pickerSearch.state === 'searching' ? t('Searching…')
                        : pickerSearch.state === 'failed' ? (pickerSearch.refusal ?? t("Couldn't search just now. Check your connection and try again."))
                        : pickerSearch.found && found.length === 0 ? t('Nobody here has a name starting with that.')
                        : null}
                </p>
                {found.length > 0 && <div data-testid="new-message-found" style={{ marginBottom: '1rem' }}>{found.map(pick)}</div>}

                <h3 style={{ fontSize: '0.95rem', margin: '0 0 0.5rem' }}>{t("People you've talked to")}</h3>
                {recents.length === 0
                    ? <p style={note}>{t('No one yet. Search for someone by name above.')}</p>
                    : <div data-testid="new-message-recents">{recents.map(pick)}</div>}

                {pickerFriends === 'failed' ? (
                    <p style={note} data-testid="new-message-friends-failed">{t("Couldn't load your friends just now. Search for them by name above.")}</p>
                ) : friendsToPick.length > 0 && (
                    <>
                        <h3 style={{ fontSize: '0.95rem', margin: '1rem 0 0.5rem' }}>{t('Friends')}</h3>
                        <div data-testid="new-message-friends">{friendsToPick.map(pick)}</div>
                    </>
                )}
            </div>
        );
    }

    // New DM overlay. (The old "👥 Group" chat was removed on 2026-09-19: a group chat is now the chat every
    // Commons group owns, and the Talk tab's Groups list and "New group" come in the next slice.)
    if (showNewDm) {
        return (
            <div className="p-4 max-w-xl mx-auto w-full">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                    <button
                        onClick={() => setShowNewDm(false)}
                        style={{ background: 'none', border: 'none', color: 'var(--bp-accent-fill)', fontSize: '1rem', cursor: 'pointer', fontFamily: 'inherit' }}
                    >
                        {t('← Back')}
                    </button>
                    <h2 style={{ fontSize: '1.2rem', margin: 0 }}>
                        {t('New Message')}
                    </h2>
                </div>

                {contactsRow({ ...cardStyle, marginBottom: '1rem' })}
                {outsideRow({ ...cardStyle, marginBottom: '1rem' })}
                <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginBottom: '0.75rem' }}>
                    {t('Choose someone to message:')}
                </p>
                {chatRefusalNotice && <div style={{ marginBottom: '0.75rem' }}>{chatRefusalNotice}</div>}
                {members.map(m => (
                    <div
                        key={m.publicKey}
                        onClick={() => handleStartDm(m.publicKey)}
                        style={{
                            ...cardStyle,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.75rem',
                        }}
                    >
                        <div style={{
                            width: '36px', height: '36px', borderRadius: '50%',
                            overflow: 'hidden', flexShrink: 0,
                        }}>
                            {renderAvatar(m.avatarUrl, m.publicKey, 36)}
                        </div>
                        <span style={{ fontWeight: 600 }}>{m.callsign}</span>
                    </div>
                ))}

            </div>
        );
    }

    // Pre-compute O(1) message lookup map for message rendering performance in large chat threads.
    const messagesById = new Map(messages.map(m => [m.id, m]));

    // An event chat is its own screen: the pinned note, the host's Remove, the read-only banner after the
    // event ends and the node-readable notice (docs/events-on-the-map.md §3). None of the DM machinery
    // below — E2E decryption, edits, reactions, deal actions — applies to it.
    if (activeConv && activeConv.type === 'event_thread') {
        return (
            <EventChat
                postId={activeConv.id}
                identity={identity}
                onOpenEvent={() => onNavigate?.('marketplace', activeConv.id)}
                onSent={() => movedByMyLine(activeConv.id)}
                onBack={() => {
                    setActiveConv(null);
                    loadConversations();
                }}
            />
        );
    }

    // Chat view
    if (activeConv) {
        const peerPubkey = activeConv.type === 'dm'
            ? (activeConv.participants?.find(p => p !== identity.publicKey) || '')
            : '';
        // Blocked when any other key the DM lists is (as its list above, and the phone's thread).
        const isPeerBlocked = activeConv.type === 'dm' && (activeConv.participants || []).some(p => p !== identity.publicKey && isUserBlocked(p));
        // A DM's ⋮ (DESIGN-dm-key-signal-model §5, S3): its one item, Key code, reads the listed key's digits, so it is there
        // in every DM, the one whose other side is unknown too (it says there is no code yet).
        const dmMenuButton = activeConv.type === 'dm' ? (
            <button
                type="button"
                data-testid="dm-chat-menu-toggle"
                onClick={() => setChatMenuOpen(true)}
                aria-label={t('Chat menu')}
                aria-haspopup="dialog"
                style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '1.25rem', minWidth: '44px', minHeight: '44px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
            >
                ⋮
            </button>
        ) : null;
        const inRequest = requestMode !== 'none';
        // Who this member is in this chat, for core's rule on what a line offers (the phone's screens say the same three things).
        const viewer: ChatViewer = {
            kind: activeConv.type === 'dm' ? 'dm' : isGroupChat ? 'group' : 'enterprise',
            myPubkey: identity.publicKey,
            canPost: isGroupChat ? openGroup?.answer?.canPost !== false : !isPeerBlocked,
            isModerator: isGroupChat && !!openGroup?.answer?.isConvenor,
            inRequest,
            // Someone else's line is reported with its own key in a locked group chat (S6), or as sealed, with its sender's
            // signature, in a direct message (R0).
            reportsLines: isGroupChat ? groupLocked : activeConv.type === 'dm',
        };
        // Voice messages (V4, the phone's rules): in a DM both have accepted and a locked group's chat this member may write in,
        // where the community takes voice lines; never in a request, an event's or an enterprise's chat, or while editing.
        const voiceChat = nodeVoice && !editingMessage && !pendingImage && !isPeerBlocked && (
            (activeConv.type === 'dm' && requestMode === 'none')
            || (activeConv.type === 'group_thread' && groupLocked && openGroup?.answer?.canPost !== false));
        // The encoder that didn't load leaves this browser unable to record: the line, not a microphone that fails again.
        const recordable = voiceRec.encoderFailed ? 'no-format' : voiceRecordable;
        const canRecordVoice = recordable === 'yes' || recordable === 'encoder';
        const showMic = voiceChat && canRecordVoice && !draft.trim();
        const cantRecordVoice = !voiceChat || canRecordVoice ? null
            : recordable === 'no-format' ? t(VOICE_WORDS.cantRecordBrowser) : t(VOICE_WORDS.cantRecordAddress);

        // Dropping onto a blocked conversation would only produce a message the
        // person cannot send, so the chat takes no drops at all while blocked; nor
        // while a request waits for this member to decide, or for the other to accept,
        // or while the opener's chat is still being read (its 📎 is hidden then too).
        const acceptsDrop = !isPeerBlocked && requestTakesPhoto(requestMode);

        // The day pills (core chatDayLabel, the phone's words), over the lines as drawn: none for a line from before this
        // member's membership, nor one folded into a run of removed lines. A line still going was written just now.
        const drawnLines = searchedMessages
            .filter((m) => !groupShown?.get(m.id)?.hidden && !(groupShown?.get(m.id)?.nodeLine && removedRuns.get(m.id) === null))
            .map((m) => ({ id: m.id, at: m.timestamp as string | number }));
        const goingLines = chatSearch?.trim() ? [] : pendingHere;
        const dayStarts = chatDayStarts([...drawnLines, ...goingLines.map((l) => ({ id: l.id, at: Date.now() }))]);

        return (
            <div
                className="h-full max-w-4xl lg:max-w-6xl xl:max-w-7xl mx-auto w-full flex flex-col"
                style={dragActive ? { outline: '2px dashed var(--bp-accent-fill)', outlineOffset: '-4px' } : undefined}
                onDragEnter={acceptsDrop ? (e) => {
                    if (!dragCarriesFile(e.dataTransfer)) return;
                    e.preventDefault();
                    dragDepthRef.current += 1;
                    setDragActive(true);
                } : undefined}
                onDragOver={acceptsDrop ? (e) => {
                    if (!dragCarriesFile(e.dataTransfer)) return;
                    e.preventDefault();   // without this the browser navigates to the file
                } : undefined}
                onDragLeave={acceptsDrop ? () => {
                    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
                    if (dragDepthRef.current === 0) setDragActive(false);
                } : undefined}
                onDrop={acceptsDrop ? (e) => {
                    dragDepthRef.current = 0;
                    setDragActive(false);
                    // A drag with no file in it is text going into the composer —
                    // the browser's own business, so leave it alone.
                    if (!dragCarriesFile(e.dataTransfer)) return;
                    // Any file, though, is only here because onDragOver above
                    // took it, so this drop has to be prevented whatever the file
                    // turns out to be. Left to itself the browser navigates the
                    // tab to the file, taking the chat and the unsent draft.
                    e.preventDefault();
                    const file = imageFromTransfer(e.dataTransfer);
                    if (!file) return;
                    offerImage(file);
                } : undefined}
            >
                {dragActive && (
                    <div
                        data-testid="chat-drop-hint"
                        aria-hidden="true"
                        // The accent as words on --bg-hover (ramp 800): Light and Classic read the accent fill as they did; in
                        // Dark the blue is 4.35:1 there, so every dark look takes the quiet chip's own pair (Classic: the same #c0ccc0).
                        className="text-bp-accent-fill dark:text-bp-chip-quiet-ink"
                        style={{
                            padding: '0.5rem 1rem', textAlign: 'center', fontWeight: 600,
                            fontSize: '0.9rem', background: 'var(--bg-hover)',
                        }}
                    >
                        {t('Drop the picture to send it')}
                    </div>
                )}
                {/* Chat header. Report and Block move under the name when both can't sit beside it (at 320 px with 1.3x text
                    the name was cut to its first letter, and to nothing in a longer language). */}
                {/* Under 768 px the rows sit close: the two rows of 44 px buttons leave the messages 400 px at 320 × 569 with 1.3x text. */}
                <div data-testid="chat-header" className="px-4 py-0.5 md:py-3 gap-y-0 md:gap-y-2" style={{
                    display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between',
                    borderBottom: '1px solid var(--border-primary)',
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 'min(100%, 10rem)', flex: '1 1 auto' }}>
                        {/* Its own 44 x 44 target (a click anywhere in the square goes back), the arrow centred in it; the chat's
                            unsent words wait in its box (useKeptDraft above), an edit and a reply under way are let go. */}
                        <button
                            type="button"
                            data-testid="chat-back"
                            onClick={() => {
                                setActiveConv(null);
                                loadConversations();
                            }}
                            aria-label={t('Back to chats')}
                            style={{
                                background: 'none', border: 'none', color: 'var(--bp-accent-fill)', fontSize: '1rem', cursor: 'pointer', fontFamily: 'inherit',
                                flexShrink: 0, width: '44px', height: '44px', minWidth: '44px', minHeight: '44px', padding: 0,
                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px',
                            }}
                        >
                            <span aria-hidden="true">←</span>
                        </button>
                        {(() => {
                            // The phone's header (GroupChatView openOwner): a group's chat opens its group info, an
                            // enterprise's thread its enterprise page (its id is the enterprise's key, as the phone's
                            // treasury-detail). A group chat's id IS the group's id (lib/api.ts Conversation), compared
                            // in lower case (lib/group-hold groupIdKey). A DM header opens the person's public profile
                            // or the enterprise's page (matching the phone's public-profile route).
                            const ownerTab = activeConv.type === 'group_thread' ? 'group'
                                : (activeConv.type as string) === 'enterprise_thread' ? 'enterprise' : null;
                            const ownerId = ownerTab === 'group' ? groupIdKey(activeConv.id) : activeConv.id;
                            const title = getConversationTitle(activeConv);
                            const body = (
                                <>
                                    {activeConv.type === 'group_thread'
                                        ? renderAvatar(groupChatPicture(activeConv), activeConv.id, 32)
                                        : renderAvatar(activeConv.peerAvatar, chatFaceKey(activeConv), 32)}
                                    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0, textAlign: 'left' }}>
                                        <span style={{ fontWeight: 600, fontSize: '1rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            {title}
                                        </span>
                                        {activeConv.type === 'group_thread' && (
                                            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                                {groupHeaderDetail(activeConv.participants.length, isMuted(chatMute))}
                                            </span>
                                        )}
                                    </span>
                                </>
                            );
                            if (activeConv.type === 'dm' && peerPubkey && onOpenProfile) {
                                return (
                                    <button
                                        type="button"
                                        data-testid={requestMode === 'to-me' ? 'request-header-profile' : 'dm-header-profile'}
                                        className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 hover:bg-[var(--bg-hover)]"
                                        onClick={() => onOpenProfile(peerPubkey)}
                                        // The visible name first, so speech input matches it (review of #1979, X2).
                                        aria-label={t("{name}, see {name}'s profile", { name: title })}
                                        style={{
                                            display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: '1 1 auto',
                                            minHeight: '44px', padding: '0 0.25rem', background: 'none', border: 'none',
                                            color: 'inherit', font: 'inherit', cursor: 'pointer', borderRadius: '0.5rem',
                                        }}
                                    >
                                        {body}
                                    </button>
                                );
                            }
                            if (!ownerTab || !onNavigate) return <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>{body}</div>;
                            return (
                                <button
                                    type="button"
                                    data-testid="chat-owner-header"
                                    className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 hover:bg-[var(--bg-hover)]"
                                    onClick={() => onNavigate(ownerTab, ownerId)}
                                    // The visible name first, so speech input matches it (review of #1979, X2).
                                    aria-label={ownerTab === 'group'
                                        ? t('{name}, group info', { name: title })
                                        : t('{name}, enterprise page', { name: title })}
                                    style={{
                                        display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, flex: '1 1 auto',
                                        minHeight: '44px', padding: '0 0.25rem', background: 'none', border: 'none',
                                        color: 'inherit', font: 'inherit', cursor: 'pointer', borderRadius: '0.5rem',
                                    }}
                                >
                                    {body}
                                </button>
                            );
                        })()}
                    </div>
                    {activeConv.type === 'group_thread' && (
                        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
                            <button
                                type="button"
                                data-testid="group-chat-search-toggle"
                                onClick={() => setChatSearch((q) => (q === null ? '' : null))}
                                aria-label={chatSearch === null ? t('Search this chat') : t('Close search')}
                                aria-expanded={chatSearch !== null}
                                style={{ background: 'none', border: 'none', color: 'var(--bp-accent-fill)', cursor: 'pointer', fontSize: '1rem', minWidth: '44px', minHeight: '44px', flexShrink: 0 }}
                            >
                                {chatSearch === null ? '🔍' : '✕'}
                            </button>
                            <button
                                type="button"
                                data-testid="group-chat-menu-toggle"
                                onClick={() => { setMuteDialogOpen(false); setChatMenuOpen(true); }}
                                aria-label={t('Chat menu')}
                                style={{ background: 'none', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', fontSize: '1.25rem', minWidth: '44px', minHeight: '44px', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            >
                                ⋮
                            </button>
                        </div>
                    )}

                    {activeConv.type === 'dm' && peerPubkey && (
                        <div className="flex items-center gap-1.5 ml-auto">
                            <button
                                type="button"
                                onClick={() => setMemberSheet({ kind: 'report', pubkey: peerPubkey, name: getConversationTitle(activeConv) })}
                                title={t('Report user')}
                                aria-label={t('Report user')}
                                className="px-2.5 py-1 rounded-lg border border-nature-300 dark:border-nature-700 bg-white/80 dark:bg-nature-800 text-nature-600 dark:text-nature-300 font-bold text-xs cursor-pointer hover:bg-nature-100 dark:hover:bg-nature-700 dark:hover:text-nature-200 transition-colors flex items-center gap-1"
                            >
                                <span>🚩</span> <span className="hidden sm:inline">{t('Report', undefined, 'button: report a member')}</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setMemberSheet({ kind: isPeerBlocked ? 'unblock' : 'block', pubkey: peerPubkey, name: getConversationTitle(activeConv) })}
                                aria-label={isPeerBlocked ? t('Unblock user') : t('Block user')}
                                className={`px-2.5 py-1 rounded-lg border font-bold text-xs cursor-pointer transition-colors flex items-center gap-1 ${
                                    isPeerBlocked
                                        ? 'border-nature-300 dark:border-nature-700 bg-nature-100 dark:bg-nature-800 text-nature-700 dark:text-nature-300 hover:bg-nature-200 dark:hover:bg-nature-700 dark:hover:text-nature-200'
                                        : 'border-bp-chip-danger-ink bg-bp-chip-danger-tint text-bp-chip-danger-ink hover:brightness-95'
                                }`}
                            >
                                <span>{isPeerBlocked ? '🛡️' : '🚫'}</span>
                                <span>{isPeerBlocked ? t('Unblock') : t('Block', undefined, 'button: block a member')}</span>
                            </button>
                            {dmMenuButton}
                        </div>
                    )}
                    {activeConv.type === 'dm' && !peerPubkey && (
                        <div className="flex items-center ml-auto">{dmMenuButton}</div>
                    )}
                </div>

                {activeConv.type === 'group_thread' && chatSearch !== null && (
                    // Search this chat (design §10): the loaded lines only, as opened in this browser; nothing is asked of the node.
                    <div style={{ padding: '0.5rem 1rem', borderBottom: '1px solid var(--border-primary)' }}>
                        <input
                            type="search"
                            data-testid="group-chat-search"
                            value={chatSearch}
                            onChange={(e) => setChatSearch(e.target.value)}
                            placeholder={t('Search this chat')}
                            aria-label={t('Search this chat')}
                            autoFocus
                            style={{ ...inputStyle, width: '100%', minHeight: '44px' }}
                        />
                    </div>
                )}

                {/* The room between the chat's header and its composer (the phone's "column": dmKeyBannerMaxHeight works from the
                    same measure). Nothing in it can make the chat taller than that, so the composer never goes under the bottom
                    nav: the pinned block gives way first, then the thread, which keeps its floor while the room has it. (Its
                    children are not indented one more level, to keep this change reviewable.) */}
                <div data-testid="chat-middle" style={{ flex: '1 1 0px', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                {/* The pinned block above the thread: the deal strip, the listing header, the Trust Hold banner and the pinned Rate
                    banner. It takes what the room leaves once the thread's floor is in, and scrolls inside that (the phone's
                    dmKeyBannerMaxHeight idea), so at 320 px and 1.3x text the thread keeps 120 px. Every card stays reachable by
                    scrolling and by Tab. */}
                <div data-testid="chat-pinned" style={{ flex: '0 1 auto', minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
                    {/* The deals with this person, both sides (the phone's pinned strip): Release / Cancel for the payer, "Awaiting
                        release" for the payee, Review once it is done. Each card opens its listing at that deal. */}
                    {activeConv.type === 'dm' && (
                        <ChatDealStrip
                            deals={stripDeals}
                            me={identity.publicKey}
                            peerName={getConversationTitle(activeConv)}
                            showsBeans={beansOn}
                            busy={actionLoading}
                            onOpen={tx => { if (tx.postId) onNavigate?.('marketplace', tx.postId, tx.id); }}
                            onRelease={tx => handleReleaseCredits(tx.id, tx.amount_c)}
                            onCancel={tx => handleCancelCredits(tx.id)}
                            onReview={tx => onNavigate?.('marketplace-review', tx.id)}
                        />
                    )}

                    {/* Sticky Marketplace Header */}
                    {activeConv.postId && (
                        <div style={{
                            background: 'var(--bp-chip-ok-tint)', padding: '0.75rem 1rem',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer',
                        }} onClick={() => {}}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                                <span style={{ fontSize: '1.2rem' }}>🛍️</span>
                                <div>
                                    <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--bp-chip-ok-ink)' }}>{t('View Attached Listing')}</div>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--bp-chip-ok-ink)' }}>{t('Marketplace Transaction Thread')}</div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Active Trust Hold / Escrow Banner */}
                    {(() => {
                        const pendingTx = activePendingTransaction;

                        if (!pendingTx || !activePendingMoves) return null;
                        // Release and Cancel only as core's dealMoves offers them (never on a standing deal's row).
                        const isBuyer = activePendingMoves.release;

                        return (
                            <div style={{
                                background: isBuyer ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)',
                                borderBottom: `1px solid ${isBuyer ? 'rgba(16, 185, 129, 0.3)' : 'rgba(245, 158, 11, 0.3)'}`,
                                padding: '0.75rem 1rem',
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.75rem'
                            }}>
                                <div style={{ flex: '1 1 10rem', minWidth: 0 }}>
                                    <div style={{ fontWeight: 'bold', fontSize: '0.85rem', color: isBuyer ? 'var(--bp-ink-success)' : 'var(--bp-ink-warning)' }}>
                                        {heldChipLine(pendingTx.amount_c)}
                                    </div>
                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                        {pendingTx.amount_c === 0 ? t('Waiting on you: mark it done') : isBuyer ? t('Release the Beans once you receive your items.') : t('Waiting for the buyer to release the Beans.')}
                                    </div>
                                </div>
                                {isBuyer ? (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '0.5rem', marginLeft: 'auto', maxWidth: '100%' }}>
                                        <button
                                            onClick={() => handleReleaseCredits(pendingTx.id, pendingTx.amount_c)}
                                            disabled={actionLoading}
                                            style={{
                                                background: 'var(--bp-commit-fill)',
                                                color: 'var(--bp-commit-on)',
                                                border: 'none',
                                                borderRadius: '8px',
                                                padding: '0.4rem 0.75rem',
                                                fontWeight: 'bold',
                                                fontSize: '0.8rem',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {actionLoading ? '…' : pendingTx.amount_c === 0 ? t(DEAL_WORDS.markDoneTick) : t('✅ Release Beans')}
                                        </button>
                                        {activePendingMoves.cancelHold && <button
                                            onClick={() => handleCancelCredits(pendingTx.id)}
                                            disabled={actionLoading}
                                            style={{
                                                background: 'rgba(239, 68, 68, 0.15)',
                                                color: '#ef4444',
                                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                                borderRadius: '8px',
                                                padding: '0.4rem 0.6rem',
                                                fontWeight: 'bold',
                                                fontSize: '0.8rem',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {t('Cancel')}
                                        </button>}
                                    </div>
                                ) : (
                                    <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#f59e0b' }}>{t('⏳ Pending')}</span>
                                )}
                            </div>
                        );
                    })()}

                    {/* The list's "Action Needed" always has its way to rate here: when the unrated trade's own release line
                        isn't among the lines loaded (an older page), the same Rate your partner, pinned. */}
                    {(() => {
                        if (activeConv?.type !== 'dm' || !activePeerPubkey || loadedDmId !== activeConv.id) return null;
                        const unrated = unratedTradeWith(userTransactions, identity.publicKey, activePeerPubkey);
                        if (!unrated) return null;
                        // The strip's Review card is already the way to this trade's rating form: one door, not two.
                        if (stripDeals.some(d => d.id === unrated.id)) return null;
                        const lineShown = shownMessages.some(m => m.systemType === 'ESCROW_RELEASED' && !!m.metadata && (() => {
                            try { return tradeOfReleaseLine(userTransactions, JSON.parse(m.metadata!), m.timestamp) === unrated; } catch { return false; }
                        })());
                        if (lineShown) return null;
                        return (
                            <div data-testid="chat-rate-banner" style={{
                                borderBottom: '1px solid var(--border-primary)', padding: '0.6rem 1rem',
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap',
                            }}>
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{t('Your trade is finished. How did it go?')}</span>
                                <button type="button" onClick={() => onNavigate?.('marketplace-review', unrated.id)} style={{
                                    background: 'var(--bg-hover)', color: 'var(--text-primary)', border: '1px solid var(--border-primary)',
                                    padding: '4px 12px', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', minHeight: '32px',
                                }}>
                                    <span aria-hidden="true">⭐ </span><span>{t('Rate your partner')}</span>
                                </button>
                            </div>
                        );
                    })()}
                </div>

                {/* Messages. The pinned block above leaves it 120 px at the least, whatever the text size; in a room under 120 px
                    (a short window) the thread is the whole room, as it was before the pinned block. */}
                <div data-testid="chat-thread" onScroll={followsEnd.onScroll} onLoadCapture={followsEnd.onLoadCapture} style={{
                    flex: 1, minHeight: 'min(120px, 100%)', overflowY: 'auto', padding: '1rem',
                    display: 'flex', flexDirection: 'column', gap: '0.3rem',
                }}>
                    {messages.length === 0 && pendingHere.length === 0 && (
                        <p style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '2rem' }}>
                            {t('No messages yet. Say hello! 👋')}
                        </p>
                    )}
                    {chatSearch?.trim() && searchedMessages.length === 0 && (
                        <p data-testid="group-chat-search-none" style={{ textAlign: 'center', color: 'var(--text-muted)', marginTop: '1rem' }}>
                            {t('No messages in this chat match.')}
                        </p>
                    )}
                    {searchedMessages.map((msg, index) => <Fragment key={msg.id}>{dayStarts.has(msg.id) && <ChatDayPill label={dayStarts.get(msg.id)!} />}{((): ReactNode => {
                        const isSystem = msg.type === 'system' || msg.authorPubkey === 'SYSTEM';
                        const lineView = lineViews?.get(msg.id);
                        const groupLine = groupShown?.get(msg.id) ?? null;
                        // From before this member's membership (design §3): never drawn.
                        if (groupLine?.hidden) return null;
                        if (groupLine?.nodeLine && groupLine.text !== null) {
                            // A tombstone, in the app's own words: no name, no actions. A run of them is drawn once, by its
                            // first line, which keeps every line's anchor so a reply's "show the message" still lands.
                            const run = removedRuns.get(msg.id);
                            if (run === null) return null;
                            return (<>
                                <div key={msg.id} id={`msg-${msg.id}`} data-testid="group-line-tombstone" data-removed-count={run ? run.ids.length : undefined} style={{ alignSelf: 'center', margin: '0.5rem 0', maxWidth: '90%' }}>
                                    {run?.ids.slice(1).map((id) => <span key={id} id={`msg-${id}`} />)}
                                    <div style={{ background: 'var(--bg-hover)', color: 'var(--text-muted-on-hover)', borderRadius: '16px', padding: '0.4rem 0.8rem', fontSize: '0.8rem', fontStyle: 'italic', textAlign: 'center' }}>
                                        {run ? removedRunText(run.kind, run.ids.length) : chatLineWords(groupLine.text)}
                                    </div>
                                </div>
                                <ChatLineTime at={msg.timestamp} />
                            </>);
                        }
                        if (groupLine?.unattributed) {
                            // Nobody's (lib/group-chat-lines.ts): a line that opened under no key, an unsealed row in a locked
                            // chat, or one whose key hasn't reached this browser. In the middle, never in a member's bubble.
                            return (<>
                                <div key={msg.id} id={`msg-${msg.id}`} data-testid="group-line-unattributed" style={{
                                    alignSelf: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '0.5rem 0', maxWidth: '90%',
                                }}>
                                    {groupLine.name && (
                                        <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)' }}>{chatAuthorWords(groupLine.name)}</div>
                                    )}
                                    <div style={{
                                        background: 'var(--bg-hover)', color: 'var(--text-secondary)', borderRadius: '16px', padding: '0.4rem 0.8rem',
                                        fontSize: '0.8rem', fontWeight: 500, whiteSpace: 'pre-wrap', wordBreak: 'break-word', textAlign: 'center',
                                    }}>
                                        {chatLineWords(groupLine.text)}
                                    </div>
                                    {groupLine.details && (
                                        <div data-testid="group-line-details" style={{ fontSize: '0.75rem', fontStyle: 'italic', marginTop: '4px', opacity: 0.85, textAlign: 'center' }}>
                                            {chatLineWords(groupLine.details)}
                                        </div>
                                    )}
                                </div>
                                <ChatLineTime at={msg.timestamp} />
                            </>);
                        }
                        if (!isSystem && dmLineIsUnattributed(lineView)) {
                            // A DM row shown as nobody's (e2e-crypto dmLineIsUnattributed): a line that didn't open, a row
                            // in a member's name that wasn't encrypted, or the admin page's message. In the middle of the
                            // chat, never in its named author's bubble, and with no actions.
                            const note = chatLineWords(dmLineMarkText(lineView?.mark));
                            return (<>
                                <div key={msg.id} id={`msg-${msg.id}`} data-testid="dm-line-unattributed" style={{
                                    alignSelf: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '0.5rem 0', maxWidth: '90%',
                                }}>
                                    <div style={{
                                        background: 'var(--bg-hover)', color: 'var(--text-secondary)', borderRadius: '16px', padding: '0.4rem 0.8rem',
                                        fontSize: '0.8rem', fontWeight: 500, whiteSpace: 'pre-wrap', wordBreak: 'break-word', textAlign: 'center',
                                    }}>
                                        {note ? '📣 ' : ''}{decryptMessage(msg)}
                                    </div>
                                    {note && (
                                        <div data-testid="dm-line-note" style={{ fontSize: '0.75rem', fontStyle: 'italic', marginTop: '4px', opacity: 0.85, textAlign: 'center' }}>
                                            {note}
                                        </div>
                                    )}
                                </div>
                                <ChatLineTime at={msg.timestamp} />
                            </>);
                        }
                        
                        if (isSystem) {
                            let icon = 'ℹ️';
                            // A trade's lines take the colour library's deal roles; others the page's grey.
                            const { background: bgColor, color: textColor, border: borderColor } = systemLineColours(msg.systemType);
                            let metaObj: any;
                            
                            try {
                                if (msg.metadata) metaObj = JSON.parse(msg.metadata);
                            } catch {}

                            if (msg.systemType === 'ESCROW_FUNDED') icon = '🔐';
                            if (msg.systemType === 'ESCROW_RELEASED') icon = '✅';
                            if (msg.systemType === 'ESCROW_CANCELLED') icon = '🚫';
                            // A standing deal's record line: the node's own sentence (due, covered, ended, stopped).
                            if (msg.systemType === 'STANDING_DEAL') icon = '🔁';

                            return (
                                <div key={msg.id} style={{
                                    alignSelf: 'center',
                                    display: 'flex', flexDirection: 'column', alignItems: 'center',
                                    margin: '0.5rem 0'
                                }}>
                                    <div style={{
                                        background: bgColor, color: textColor,
                                        border: `1px solid ${borderColor}`,
                                        borderRadius: '16px', padding: '0.4rem 0.8rem',
                                        fontSize: '0.8rem', fontWeight: 600
                                    }}>
                                        {icon} {formatSystemMessage(msg, identity.publicKey, userTransactionsByPostId, userTransactionsById)}
                                    </div>
                                    <ChatLineTime at={msg.timestamp} inside />
                                    
                                    {msg.systemType === 'ESCROW_FUNDED' && metaObj?.postId && (
                                        <button
                                            onClick={() => onNavigate?.('marketplace', metaObj.postId)}
                                            style={{
                                                marginTop: '0.5rem', background: 'var(--bg-card)', color: 'var(--bp-ink-success)', border: '1px solid var(--bp-ink-success)',
                                                padding: '4px 12px', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer'
                                            }}
                                        >
                                            <span aria-hidden="true">🏷️ </span><span>{t('View Post')}</span>
                                        </button>
                                    )}
                                    
                                    {msg.systemType === 'ESCROW_RELEASED' && metaObj?.postId && (() => {
                                        // This line's own trade (lib/trade-review), never the first completed row on its post.
                                        const relatedTx = tradeOfReleaseLine(userTransactions, metaObj, msg.timestamp);
                                        const hasRated = relatedTx ? iRated(relatedTx, identity.publicKey) : false;
                                        // A trade this page doesn't hold (older than the node's page of trades) can't be rated from
                                        // here: the line opens its post, as the funded line's View Post does (review #1980 N2).
                                        // A standing deal is reviewed once, on its first period: a later period's line opens
                                        // the post (core's dealStep, design §3).
                                        const canRate = !!relatedTx && !hasRated && dealStep(relatedTx, identity.publicKey).state === 'done-to-review';
                                        return (
                                            <button
                                                onClick={() => canRate
                                                    ? onNavigate?.('marketplace-review', relatedTx!.id)
                                                    : onNavigate?.('marketplace', metaObj.postId)}
                                                style={{
                                                    marginTop: '0.5rem', background: 'var(--bg-card)',
                                                    color: canRate ? 'var(--bp-ink-warning)' : 'var(--bp-ink-success)',
                                                    border: `1px solid ${canRate ? 'var(--bp-ink-warning)' : 'var(--bp-ink-success)'}`,
                                                    padding: '4px 12px', borderRadius: '12px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer',
                                                    display: 'flex', alignItems: 'center', gap: '4px'
                                                }}
                                            >
                                                {!relatedTx || (!hasRated && !canRate)
                                                    ? <><span aria-hidden="true">🏷️ </span><span>{t('View Post')}</span></>
                                                    : hasRated ? t('✓ Rating Submitted') : <><span aria-hidden="true">⭐ </span><span>{t('Rate your partner')}</span></>}
                                            </button>
                                        );
                                    })()}
                                </div>
                            );
                        }

                        // In a locked group chat the key that opened the line says whose it is, never the author column.
                        const isMe = groupLine ? groupLine.mine : msg.authorPubkey === identity.publicKey;
                        const isDm = activeConv.type === 'dm';
                        const readByPeer = isMe && isDm && !!activeConv?.peerLastReadAt &&
                            new Date(msg.timestamp).getTime() <= new Date(activeConv.peerLastReadAt).getTime();
                        const isEdited = !!msg.editedAt;

                        let metaObj: any = null;
                        try {
                            if (msg.metadata) {
                                const parsed = JSON.parse(msg.metadata);
                                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                                    metaObj = parsed;
                                }
                            }
                        } catch {}

                        const removed = isTombstone(msg);
                        // What Copy puts on the clipboard: the words as the bubble shows them. Nothing for a deleted or removed
                        // line, a line that did not open, or a photo with no caption.
                        const copyWords = copyableChatText(removed ? null : decryptMessage(msg), { removed, unreadable: UNREADABLE_BODIES });
                        // What this line offers is core's rule, the phone's too (message-actions.ts): here only what it is and who is
                        // looking. A line shown as nobody's was drawn above, and one of mine still on its way is drawn after the rows
                        // (pendingHere), with its own Resend and Discard.
                        const actions = messageActions({
                            senderId: isMe ? identity.publicKey : groupLine ? groupLine.signer : msg.authorPubkey,
                            text: copyWords, type: msg.type, systemType: msg.systemType, metadata: msg.metadata, rawTimestamp: msg.timestamp,
                        }, viewer);

                        const reactions: { emoji: string; author: string }[] = Array.isArray(metaObj?.reactions)
                            ? metaObj.reactions.filter((r: any) => r && typeof r === 'object' && typeof r.emoji === 'string')
                            : [];
                        // Counted in a Map: a reaction is any text a member sent, and a plain object answers "constructor" or
                        // "__proto__" from Object.prototype. fromEntries makes each its own key (as the phone's reactionSummary).
                        const reactionTally = new Map<string, number>();
                        for (const r of reactions) reactionTally.set(r.emoji, (reactionTally.get(r.emoji) ?? 0) + 1);
                        const reactionCounts: Record<string, number> = Object.fromEntries(reactionTally);
                        const uniqueEmojis = Object.keys(reactionCounts);
                        const totalReactionsCount = reactions.length;
                        const myReaction = reactions.find((r: any) => r && r.author === identity.publicKey);
                        const showEmojiPicker = actions.react && activeEmojiPickerId === msg.id;
                        const isTopMessage = index < 2;
                        // A long message folds with "…more" (FoldedChatText); never a removed line, nor one being edited.
                        const foldable = !removed && editingMessage?.id !== msg.id;
                        // Links in the words open, as on the phone (chat-links.ts): never in a line that did not open or was
                        // deleted (no words to copy), nor in a chat that is still a request (the phone's onPressUrl is left out
                        // there too: a stranger's first words are not a way out of the app).
                        const linkable = copyWords !== null && !inRequest;

                        return (
                            <div
                                key={msg.id}
                                id={`msg-${msg.id}`}
                                className="max-w-[85%] md:max-w-[70%]"
                                style={{
                                    alignSelf: isMe ? 'flex-end' : 'flex-start',
                                    position: 'relative',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: isMe ? 'flex-end' : 'flex-start',
                                }}
                            >
                                {!isMe && activeConv.type === 'group_thread' && (
                                    <div data-testid="group-line-author" style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>
                                        {groupLine
                                            ? <>{chatAuthorWords(groupLine.name)}{groupLine.nameHint && <span> · {chatLineWords(groupLine.nameHint)}</span>}</>
                                            : (membersByPublicKey.get(msg.authorPubkey)?.callsign || t('A member'))}
                                    </div>
                                )}
                                {showEmojiPicker && (
                                    <div
                                        onClick={(e) => e.stopPropagation()}
                                        style={{
                                            position: 'absolute',
                                            ...(isTopMessage ? { top: '100%', marginTop: '4px' } : { bottom: '100%', marginBottom: '4px' }),
                                            [isMe ? 'right' : 'left']: 0,
                                            background: 'var(--bg-card)',
                                            border: '1px solid var(--border-primary)',
                                            borderRadius: '20px',
                                            padding: '4px 6px',
                                            display: 'flex',
                                            flexWrap: 'wrap',
                                            gap: '4px',
                                            maxWidth: 'calc(100vw - 32px)',
                                            boxShadow: 'var(--shadow-card)',
                                            zIndex: 30,
                                        }}
                                    >
                                        {ALLOWED_REACTIONS.map((emoji) => (
                                            <button
                                                key={emoji}
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    handleToggleReaction(msg.id, emoji);
                                                }}
                                                style={{
                                                    background: myReaction?.emoji === emoji ? 'var(--bg-hover)' : 'transparent',
                                                    border: myReaction?.emoji === emoji ? '1px solid var(--bp-accent-fill)' : '1px solid transparent',
                                                    borderRadius: '16px',
                                                    padding: '2px 4px',
                                                    width: '32px',
                                                    height: '32px',
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    fontSize: '1.2rem',
                                                    cursor: 'pointer',
                                                    lineHeight: 1,
                                                }}
                                                aria-label={t('React with {emoji}', { emoji })}
                                                title={t('React with {emoji}', { emoji })}
                                            >
                                                {emoji}
                                            </button>
                                        ))}
                                    </div>
                                )}
                                {/* The words are selectable with the mouse and copyable by hand; only the time and the chips are not
                                    (userSelect below). A member's own bubble is the library's `bubble` tint, as on the phone, with its own
                                    selection (index.css .bp-bubble-mine). */}
                                <div className={isMe ? 'bp-bubble-mine' : undefined} data-testid="chat-bubble" style={{
                                    background: isMe ? 'var(--bp-bubble-tint)' : 'var(--bg-card)',
                                    color: isMe ? 'var(--bp-bubble-ink)' : 'var(--text-primary)',
                                    borderRadius: isMe
                                        ? '12px 12px 4px 12px'
                                        : '12px 12px 12px 4px',
                                    padding: '0.35rem 0.6rem',
                                    fontSize: '0.95rem',
                                    lineHeight: 1.3,
                                    border: '1px solid var(--border-primary)',
                                    wordBreak: 'break-word',
                                    userSelect: 'text',
                                    WebkitUserSelect: 'text',
                                }}>
                                    {/* The listing this line is about, opened from its own sealed part (aboutOfLines): a card at the top of the bubble it
                                        belongs to, never a header over the chat. Never on a deleted line. */}
                                    {!removed && aboutOfLines.get(msg.id) && (
                                        <AboutCard about={aboutOfLines.get(msg.id)!} tone={isMe ? 'mine' : 'other'} onOpen={(postId) => onNavigate?.('marketplace', postId)} />
                                    )}
                                    {metaObj && metaObj.replyToId && replyQuote(metaObj.replyToId, isMe)}
                                    <div dir="auto" style={{ display: 'inline', whiteSpace: 'pre-wrap' }}>
                                        {msg.type === 'image' ? (() => {
                                            if (groupLine && openGroup) {
                                                // A locked group chat's photo line (DESIGN-group-chat-photos-fable.md §2.3): its words
                                                // opened, so its photo is fetched and opened under the same key and signer, with its
                                                // caption under it as a DM photo's is.
                                                const view = openGroup.thread?.views.get(msg.id);
                                                return (
                                                    <>
                                                        <GroupChatImageBubble
                                                            photoKey={`${msg.id}|${view?.signer ?? ''}|${view?.epoch ?? ''}`}
                                                            open={() => getDecryptedGroupAttachment(groupKeysNet, identity, indexedDbGroupLockStore, {
                                                                groupId: groupIdKey(activeConv.id), line: { ...msg, type: 'image' }, view,
                                                            })}
                                                            onOpen={setViewerUri}
                                                        />
                                                        {groupLine.text && (
                                                            <div style={{ marginTop: '4px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                                                <FoldedChatText text={groupLine.text} enabled={foldable} display="block" mine={isMe} links={linkable} />
                                                            </div>
                                                        )}
                                                    </>
                                                );
                                            }
                                            const ctx = dmCtxFor(activeConv);
                                            if (!ctx) return <span style={{ fontStyle: 'italic', opacity: 0.7 }}>{t('🔒 Image')}</span>;
                                            // An image message's body is its caption, which is
                                            // usually empty. The phone already shows it; show it
                                            // here too, or a caption typed on the web would be
                                            // invisible to the person who typed it.
                                            const body = decryptMessage(msg).trim();
                                            const caption = UNREADABLE_BODIES.includes(body) ? '' : body;
                                            // A request waiting for this member: the photo stays closed, and isn't even
                                            // fetched, until they accept (design §4.6). Its caption is words, and reads.
                                            if (requestMode === 'to-me') {
                                                return (
                                                    <>
                                                        <span style={{ fontStyle: 'italic', opacity: 0.8 }}><span aria-hidden="true">🖼️ </span>{closedPhotoWords()}</span>
                                                        {caption && (
                                                            <div style={{ marginTop: '4px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                                                <FoldedChatText text={caption} enabled={foldable} display="block" mine={isMe} links={linkable} />
                                                            </div>
                                                        )}
                                                    </>
                                                );
                                            }
                                            return (
                                                <>
                                                    <ChatImageBubble
                                                        messageId={msg.id}
                                                        conversationId={ctx.conversationId}
                                                        authorPubkey={msg.authorPubkey}
                                                        metadata={msg.metadata}
                                                        bodyFormat={lineView?.format ?? null}
                                                        peerPubHex={ctx.peerEdPubHex}
                                                        myPrivHex={ctx.myEdPrivHex}
                                                        onOpen={setViewerUri}
                                                    />
                                                    {caption && (
                                                        <div style={{ marginTop: '4px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                                                            <FoldedChatText text={caption} enabled={foldable} display="block" mine={isMe} links={linkable} />
                                                        </div>
                                                    )}
                                                </>
                                            );
                                        })() : msg.type === 'voice' && !removed ? (() => {
                                            // A voice message (V4): its words (empty) opened first; then its sealed part, under the same key
                                            // and sender (a DM's thread check, a group's view). One from a request stays closed, unfetched.
                                            if (groupLine && openGroup) {
                                                if (groupLine.unattributed) return <FoldedChatText text={decryptMessage(msg)} enabled={false} mine={isMe} links={false} />;
                                                const view = openGroup.thread?.views.get(msg.id);
                                                return (
                                                    <VoiceBubble
                                                        key={`${msg.id}|${view?.signer ?? ''}|${view?.epoch ?? ''}`}
                                                        messageId={msg.id}
                                                        load={() => getDecryptedGroupVoice(groupKeysNet, identity, indexedDbGroupLockStore, {
                                                            groupId: groupIdKey(activeConv.id), line: { ...msg, type: 'voice' }, view,
                                                        })}
                                                    />
                                                );
                                            }
                                            if (requestMode === 'to-me') {
                                                return <span data-testid="request-voice-closed" style={{ fontStyle: 'italic', opacity: 0.8 }}><span aria-hidden="true">🎤 </span>{t(VOICE_WORDS.closed)}</span>;
                                            }
                                            const ctx = dmCtxFor(activeConv);
                                            if (!ctx || lineView?.format !== 4) return <FoldedChatText text={decryptMessage(msg)} enabled={false} mine={isMe} links={false} />;
                                            return (
                                                <VoiceBubble
                                                    key={`${msg.id}|${ctx.peerEdPubHex}|${msg.authorPubkey}`}
                                                    messageId={msg.id}
                                                    load={() => openDmVoiceLine(() => getMessageAttachmentApi(msg.id), { myEdPrivHex: ctx.myEdPrivHex, peerEdPubHex: ctx.peerEdPubHex },
                                                        { conversationId: ctx.conversationId, senderPubHex: msg.authorPubkey, messageId: msg.id, metadata: msg.metadata }, true)}
                                                />
                                            );
                                        })() : <FoldedChatText text={decryptMessage(msg)} enabled={foldable} mine={isMe} links={linkable} />}
                                    </div>
                                    {groupLine?.details && (
                                        <div data-testid="group-line-details" style={{ display: 'block', fontSize: '0.75rem', fontStyle: 'italic', marginTop: '4px', opacity: 0.85, whiteSpace: 'normal' }}>
                                            {chatLineWords(groupLine.details)}
                                        </div>
                                    )}
                                    {(() => {
                                        // A line the node moved or reordered (checkDmThread).
                                        const note = chatLineWords(dmLineMarkText(lineView?.mark));
                                        return note ? (
                                            <div data-testid="dm-line-note" style={{ display: 'block', fontSize: '0.75rem', fontStyle: 'italic', marginTop: '4px', opacity: 0.85, whiteSpace: 'normal' }}>
                                                ⚠️ {note}
                                            </div>
                                        ) : null;
                                    })()}
                                    <span data-testid="chat-time" style={{
                                        float: 'right',
                                        fontSize: '0.75rem',
                                        color: isMe ? 'var(--bp-bubble-meta)' : 'var(--text-muted)',
                                        marginLeft: '8px',
                                        marginTop: '4px',
                                        display: 'inline-flex',
                                        flexWrap: 'wrap',
                                        alignItems: 'center',
                                        justifyContent: 'flex-end',
                                        gap: '2px',
                                        userSelect: 'none',
                                        verticalAlign: 'bottom',
                                    }}>
                                        {isEdited ? t('edited · {time}', { time: messageTime(msg.timestamp) }) : messageTime(msg.timestamp)}
                                        {isMe && (
                                            <span style={{ marginLeft: '2px', display: 'inline-flex' }}>
                                                <ChatTick state={readByPeer ? 'read' : 'sent'} label={readByPeer ? t('Read by recipient') : t('Sent', undefined, 'message status')} />
                                            </span>
                                        )}
                                        {actions.reply && <button
                                            type="button"
                                            onClick={(e) => { e.stopPropagation(); handleStartReply(msg); }}
                                            style={{
                                                background: 'none',
                                                border: 'none',
                                                font: 'inherit',
                                                fontSize: '0.75rem',
                                                lineHeight: 1,
                                                padding: '4px 6px',
                                                minHeight: '24px',
                                                cursor: 'pointer',
                                                color: isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)',
                                                fontWeight: 600,
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                textDecoration: 'underline',
                                                textUnderlineOffset: '2px',
                                            }}
                                            aria-label={t('Reply to message')}
                                        >
                                            {t('Reply')}
                                        </button>}
                                        {actions.react && <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setActiveEmojiPickerId(activeEmojiPickerId === msg.id ? null : msg.id);
                                            }}
                                            style={{
                                                background: 'none',
                                                border: 'none',
                                                font: 'inherit',
                                                fontSize: '0.75rem',
                                                lineHeight: 1,
                                                padding: '4px 6px',
                                                minHeight: '24px',
                                                cursor: 'pointer',
                                                color: isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)',
                                                fontWeight: 600,
                                                display: 'inline-flex',
                                                alignItems: 'center',
                                                textDecoration: 'underline',
                                                textUnderlineOffset: '2px',
                                            }}
                                            aria-label={t('React to message')}
                                            title={t('React')}
                                        >
                                            {t('React')}
                                        </button>}
                                        {/* Someone else's line of a locked group chat, opened here: reported with its own key (S6);
                                            or of a direct message: reported as sealed, with its sender's signature (R0). */}
                                        {actions.report && (
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); setReportingLine(msg); }}
                                                style={{
                                                    background: 'none',
                                                    border: 'none',
                                                    font: 'inherit',
                                                    fontSize: '0.75rem',
                                                    lineHeight: 1,
                                                    padding: '4px 6px',
                                                    minHeight: '24px',
                                                    cursor: 'pointer',
                                                    color: 'var(--bp-accent-fill)',
                                                    fontWeight: 600,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    textDecoration: 'underline',
                                                    textUnderlineOffset: '2px',
                                                }}
                                                aria-label={t('Report message')}
                                            >
                                                {t('Report', undefined, 'button: report a message')}
                                            </button>
                                        )}
                                        {actions.copy && copyWords !== null && (
                                            <CopyMessageButton
                                                text={copyWords}
                                                style={{
                                                    background: 'none',
                                                    border: 'none',
                                                    font: 'inherit',
                                                    fontSize: '0.75rem',
                                                    lineHeight: 1,
                                                    padding: '4px 6px',
                                                    minHeight: '24px',
                                                    cursor: 'pointer',
                                                    color: isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)',
                                                    fontWeight: 600,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    textDecoration: 'underline',
                                                    textUnderlineOffset: '2px',
                                                }}
                                            />
                                        )}
                                        {actions.delete && (
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); setConfirmDeleteMsg(msg); }}
                                                style={{
                                                    background: 'none',
                                                    border: 'none',
                                                    font: 'inherit',
                                                    fontSize: '0.75rem',
                                                    lineHeight: 1,
                                                    padding: '4px 6px',
                                                    minHeight: '24px',
                                                    cursor: 'pointer',
                                                    color: isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)',
                                                    fontWeight: 600,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    textDecoration: 'underline',
                                                    textUnderlineOffset: '2px',
                                                }}
                                                aria-label={t('Delete message')}
                                            >
                                                {t('Delete')}
                                            </button>
                                        )}
                                        {actions.remove && (
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); setConfirmRemoveMsg(msg); }}
                                                style={{
                                                    background: 'none',
                                                    border: 'none',
                                                    font: 'inherit',
                                                    fontSize: '0.75rem',
                                                    lineHeight: 1,
                                                    padding: '4px 6px',
                                                    minHeight: '24px',
                                                    cursor: 'pointer',
                                                    color: isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)',
                                                    fontWeight: 600,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    textDecoration: 'underline',
                                                    textUnderlineOffset: '2px',
                                                }}
                                                aria-label={t('Remove message')}
                                            >
                                                {t('Remove')}
                                            </button>
                                        )}
                                        {actions.edit && (
                                            <button
                                                type="button"
                                                onClick={(e) => { e.stopPropagation(); handleStartEdit(msg); }}
                                                style={{
                                                    background: 'none',
                                                    border: 'none',
                                                    font: 'inherit',
                                                    fontSize: '0.75rem',
                                                    lineHeight: 1,
                                                    padding: '4px 6px',
                                                    minHeight: '24px',
                                                    cursor: 'pointer',
                                                    color: isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)',
                                                    fontWeight: 600,
                                                    display: 'inline-flex',
                                                    alignItems: 'center',
                                                    textDecoration: 'underline',
                                                    textUnderlineOffset: '2px',
                                                }}
                                                aria-label={t('Edit message')}
                                            >
                                                {t('Edit', undefined, 'button: edit a message')}
                                            </button>
                                        )}
                                        {actions.editClosed && (
                                            activeEditNoticeId === msg.id ? (
                                                <span
                                                    role="status"
                                                    tabIndex={-1}
                                                    ref={(el) => {
                                                        if (el && focusEditNoticeRef.current) {
                                                            focusEditNoticeRef.current = false;
                                                            el.focus();
                                                        }
                                                    }}
                                                    style={{
                                                        fontSize: '0.75rem',
                                                        lineHeight: 1.3,
                                                        padding: '4px 6px',
                                                        color: isMe ? 'var(--bp-bubble-meta)' : 'var(--text-muted)',
                                                        whiteSpace: 'normal',
                                                        outline: 'none',
                                                    }}
                                                >
                                                    {t('You can edit a message for 15 minutes after sending it.')}
                                                </span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        focusEditNoticeRef.current = activeEditNoticeId !== msg.id;
                                                        setActiveEditNoticeId(activeEditNoticeId === msg.id ? null : msg.id);
                                                    }}
                                                    style={{
                                                        background: 'none',
                                                        border: 'none',
                                                        font: 'inherit',
                                                        fontSize: '0.75rem',
                                                        lineHeight: 1,
                                                        padding: '4px 6px',
                                                        minHeight: '24px',
                                                        cursor: 'pointer',
                                                        color: isMe ? 'var(--bp-bubble-ink)' : 'var(--bp-accent-fill)',
                                                        fontWeight: 600,
                                                        display: 'inline-flex',
                                                        alignItems: 'center',
                                                        textDecoration: 'underline',
                                                        textUnderlineOffset: '2px',
                                                    }}
                                                    aria-label={t('Edit message')}
                                                >
                                                    {t('Edit', undefined, 'button: edit a message')}
                                                </button>
                                            )
                                        )}
                                    </span>
                                </div>
                                {totalReactionsCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setActiveEmojiPickerId(activeEmojiPickerId === msg.id ? null : msg.id);
                                        }}
                                        style={{
                                            marginTop: '3px',
                                            marginBottom: '2px',
                                            display: 'inline-flex',
                                            alignItems: 'center',
                                            gap: '3px',
                                            background: 'var(--bg-card)',
                                            border: `1px solid ${myReaction ? 'var(--bp-accent-fill)' : 'var(--border-primary)'}`,
                                            borderRadius: '12px',
                                            padding: '2px 8px',
                                            minHeight: '24px',
                                            fontSize: '0.75rem',
                                            lineHeight: 1,
                                            cursor: 'pointer',
                                            boxShadow: 'var(--shadow-card)',
                                            color: 'var(--text-primary)',
                                            userSelect: 'none',
                                        }}
                                        aria-label={t('Reactions: {emojis}. Total: {total}', { emojis: uniqueEmojis.join(' '), total: totalReactionsCount })}
                                        title={reactions.map((r: any) => t('{name}: {emoji}', { name: r.author === identity.publicKey ? t('You') : (membersByPublicKey.get(r.author)?.callsign || t('A member')), emoji: r.emoji })).join('\n')}
                                    >
                                        <span>{uniqueEmojis.join(' ')}</span>
                                        {totalReactionsCount > 1 && (
                                            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                                                {totalReactionsCount}
                                            </span>
                                        )}
                                    </button>
                                )}
                            </div>
                        );
                    })()}{notSeenHere?.id === msg.id && (
                        // A fact under my own line, in grey at its side: nothing to click (core notSeenWords).
                        <div data-testid="not-seen-line" style={{
                            alignSelf: 'flex-end', maxWidth: '85%', margin: '0 0 0.25rem', fontSize: '0.75rem', lineHeight: 1.35,
                            color: 'var(--text-secondary)', textAlign: 'right', whiteSpace: 'normal', overflowWrap: 'anywhere',
                        }}>
                            {notSeenWords(notSeenHere.notSeen, peerNameFor(activeConv))}
                        </div>
                    )}{notify.view && notify.line?.anchor === msg.id && namedLineUnder(notify.line.align)}</Fragment>)}
                    {!chatSearch?.trim() && pendingHere.map(line => {
                        const failed = line.state === 'failed';
                        return (
                            <Fragment key={line.id}>
                            {dayStarts.has(line.id) && <ChatDayPill label={dayStarts.get(line.id)!} />}
                            <div
                                data-testid="chat-line-pending"
                                className="max-w-[85%] md:max-w-[70%]"
                                style={{ alignSelf: 'flex-end', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '2px' }}
                            >
                                {/* A line still going is drawn as a sent one is, the `bubble` tint and ink, so it takes the same class: its
                                    selection is drawn for it (index.css .bp-bubble-mine). A failed one is the danger chip. */}
                                <div className={failed ? undefined : 'bp-bubble-mine'} style={{
                                    // A line that hasn't gone is never drawn as one that has: on a failed one, the danger chip's own pair.
                                    background: failed ? 'var(--bp-chip-danger-tint)' : 'var(--bp-bubble-tint)',
                                    color: failed ? 'var(--bp-chip-danger-ink)' : 'var(--bp-bubble-ink)',
                                    border: failed ? '1px solid var(--bp-ink-danger)' : '1px solid var(--border-primary)',
                                    borderRadius: '12px 12px 4px 12px',
                                    padding: '0.35rem 0.6rem',
                                    fontSize: '0.95rem',
                                    lineHeight: 1.3,
                                    wordBreak: 'break-word',
                                }}>
                                    {line.about && <AboutCard about={line.about} tone={failed ? 'failed' : 'mine'} onOpen={(postId) => onNavigate?.('marketplace', postId)} />}
                                    {line.replyToId && (failed ? replyQuote(line.replyToId, false, 'var(--bp-chip-danger-ink)') : replyQuote(line.replyToId, true))}
                                    <div dir="auto" style={{ whiteSpace: 'pre-wrap' }}>
                                        <FoldedChatText text={line.text} mine={!failed} ink={failed ? 'var(--bp-chip-danger-ink)' : undefined} links={!inRequest} />
                                    </div>
                                    {failed && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: '4px 8px', marginTop: '4px' }}>
                                            <span data-testid="chat-line-failed" role="status" style={{ fontSize: '0.8rem', fontWeight: 700 }}>{t('! not delivered')}</span>
                                            <button
                                                type="button"
                                                data-testid="chat-line-discard"
                                                onClick={(e) => { e.stopPropagation(); discardChatLine(line.id); }}
                                                style={{
                                                    minHeight: '44px', minWidth: '44px', padding: '0 8px', background: 'none', border: 'none', font: 'inherit',
                                                    fontSize: '0.85rem', fontWeight: 600, color: 'inherit', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: '2px',
                                                }}
                                            >
                                                {t('Discard')}
                                            </button>
                                            <button
                                                type="button"
                                                data-testid="chat-line-retry"
                                                onClick={(e) => { e.stopPropagation(); handleRetryLine(line); }}
                                                style={{
                                                    minHeight: '44px', minWidth: '44px', padding: '0 14px', border: 'none', borderRadius: '8px', font: 'inherit', fontSize: '0.85rem', fontWeight: 700,
                                                    background: 'var(--bp-commit-fill)', color: 'var(--bp-commit-on)', cursor: 'pointer',
                                                }}
                                            >
                                                {t('Retry')}
                                            </button>
                                        </div>
                                    )}
                                </div>
                                {!failed && (
                                    <div data-testid="chat-line-sending" role="status" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                                        <ChatTick state="sending" ink="inherit" /> {t('Sending…')}
                                    </div>
                                )}
                                {/* Taken while still drawn here (its row not yet read back): the named line under it. */}
                                {notify.view && notify.line?.anchor === line.id && !shownMessages.some(m => m.id === line.id) && namedLineUnder(notify.line.align)}
                            </div>
                            </Fragment>
                        );
                    })}
                    <div ref={messagesEndRef} />
                </div>
                </div>

                {/* Edit Preview */}
                {editingMessage && (
                    <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '0.5rem 1rem', background: 'var(--bg-secondary)',
                        borderTop: '1px solid var(--border-primary)',
                        fontSize: '0.85rem', color: 'var(--text-secondary)',
                        gap: '8px',
                    }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', borderLeft: '3px solid var(--bp-accent-fill)', paddingLeft: '8px', minWidth: 0, flex: 1 }}>
                            <div style={{ fontWeight: 600, fontSize: '0.8rem', color: 'var(--bp-accent-fill)' }}>
                                {t('Editing message')}
                            </div>
                            <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                                {decryptMessage(editingMessage)}
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleCancelEdit}
                            aria-label={t('Cancel edit')}
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1rem', padding: '6px', minWidth: '28px', minHeight: '28px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                            ✕
                        </button>
                    </div>
                )}

                {/* The listing this message is about (Message on a Need or an Offer): stays until sent or dropped. */}
                {activeConv?.type === 'dm' && !editingMessage && <AboutChipBar conversationId={activeConv.id} />}

                {/* Reply Preview */}
                {replyToMessage && !editingMessage && (
                    <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '0.5rem 1rem', background: 'var(--bg-secondary)',
                        borderTop: '1px solid var(--border-primary)',
                        fontSize: '0.85rem', color: 'var(--text-secondary)',
                        gap: '8px',
                    }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', borderLeft: '3px solid var(--bp-accent-fill)', paddingLeft: '8px', minWidth: 0, flex: 1 }}>
                            {(() => {
                                // What is being answered, as the thread judged it (quoteOf).
                                const q = quoteOf(replyToMessage);
                                return (
                                    <>
                                        <div style={{ fontWeight: 600, fontSize: '0.8rem', color: 'var(--bp-accent-fill)' }}>
                                            {t('Replying to {name}', { name: !q.named ? q.author : replyToMessage.authorPubkey === identity.publicKey ? t('You') : (membersByPublicKey.get(replyToMessage.authorPubkey)?.callsign || t('Someone')) })}
                                        </div>
                                        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                                            {q.text}
                                        </div>
                                        {q.note && <div style={{ fontStyle: 'italic', fontSize: '0.75rem', whiteSpace: 'normal' }}>⚠️ {q.note}</div>}
                                    </>
                                );
                            })()}
                        </div>
                        <button
                            type="button"
                            onClick={() => setReplyToMessage(null)}
                            aria-label={t('Cancel reply')}
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1rem', padding: '6px', minWidth: '28px', minHeight: '28px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                            ✕
                        </button>
                    </div>
                )}

                {imageNotice && (
                    <div
                        role="status"
                        data-testid="chat-image-notice"
                        style={{
                            display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px',
                            padding: '0.5rem 1rem', background: 'var(--bg-secondary)',
                            borderTop: '1px solid var(--border-primary)',
                            fontSize: '0.85rem', color: 'var(--text-secondary)',
                        }}
                    >
                        <span style={{ minWidth: 0, flex: 1, wordBreak: 'break-word' }}>{chatLineWords(imageNotice)}</span>
                        <button
                            type="button"
                            onClick={() => setImageNotice(null)}
                            aria-label={t('Dismiss')}
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1rem', padding: '6px', minWidth: '28px', minHeight: '28px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                        >
                            ✕
                        </button>
                    </div>
                )}

                {openGroup && (
                    // The app's own words for what it decided about this chat (lib/group-chat-lines.ts), never the node's.
                    <div data-testid="group-chat-notice" style={{
                        padding: '0.4rem 1rem', borderTop: '1px solid var(--border-primary)', background: 'var(--bg-secondary)',
                        fontSize: '0.75rem', color: 'var(--text-muted)', wordBreak: 'break-word',
                    }}>
                        {groupLocked && !openGroup.lockUnread ? '🔒 ' : ''}{chatLineWords(groupChatNotice({ nodeSaysLocked: openGroup.nodeSaysLocked, seenLocked: openGroup.seenLocked, lockUnread: openGroup.lockUnread, chatError: openGroup.answer ? null : openGroup.error }))}
                        {openGroup.thread?.waitingForNextKey ? ` ${chatLineWords(GROUP_KEY_WAITING_TEXT)}` : ''}
                    </div>
                )}

                {chatRefusalNotice}

                {pendingImage && (
                    <div
                        data-testid="chat-image-preview"
                        style={{
                            display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px',
                            padding: '0.5rem 1rem', background: 'var(--bg-secondary)',
                            borderTop: '1px solid var(--border-primary)',
                        }}
                    >
                        {pendingImage.previewUrl ? (
                            <img
                                src={pendingImage.previewUrl}
                                alt=""
                                style={{ width: '48px', height: '48px', objectFit: 'cover', borderRadius: '8px', flexShrink: 0 }}
                            />
                        ) : (
                            <div style={{ width: '48px', height: '48px', borderRadius: '8px', background: 'var(--bg-hover)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>🖼️</div>
                        )}
                        {/* The question keeps room to read as a sentence: on a narrow screen the buttons go under it
                            (at 320 px with 1.3x text it was one word a line beside them). */}
                        <div style={{ minWidth: 0, flex: '1 1 8rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            {draft.trim() ? t('Send this picture, with what you have typed as its caption?') : t('Send this picture?')}
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexShrink: 0, marginLeft: 'auto' }}>
                            <button
                                type="button"
                                onClick={clearPendingImage}
                                style={{ minHeight: '32px', padding: '0 12px', borderRadius: '8px', border: '1px solid var(--border-primary)', background: 'transparent', color: 'var(--text-secondary)', fontFamily: 'inherit', fontSize: '0.85rem', cursor: 'pointer' }}
                            >
                                {t('Cancel')}
                            </button>
                            <button
                                type="button"
                                onClick={sendPendingImage}
                                disabled={sending}
                                style={{ minHeight: '32px', padding: '0 12px', borderRadius: '8px', border: 'none', background: 'var(--bp-sage-fill)', color: '#fff', fontFamily: 'inherit', fontSize: '0.85rem', fontWeight: 600, cursor: sending ? 'default' : 'pointer', opacity: sending ? 0.6 : 1 }}
                            >
                                {sending ? t('Sending…') : t('Send')}
                            </button>
                        </div>
                    </div>
                )}

                {/* Send bar / Blocked Notice */}
                {isPeerBlocked ? (
                    <div
                        role="alert"
                        className="p-3.5 m-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs sm:text-sm font-bold flex flex-wrap items-center justify-between gap-2 sm:gap-3"
                    >
                        <span className="min-w-0 flex-1 break-words"><span aria-hidden="true">🚫 </span>{t('You have blocked this user. Messaging is disabled.')}</span>
                        <button
                            type="button"
                            onClick={() => setMemberSheet({ kind: 'unblock', pubkey: peerPubkey, name: getConversationTitle(activeConv) })}
                            className="px-3 py-1 bg-white dark:bg-nature-900 border border-red-300 dark:border-red-700 text-red-600 dark:text-red-300 font-bold rounded-lg text-xs cursor-pointer hover:bg-red-50 dark:hover:bg-red-950/30 shrink-0"
                        >
                            {t('Unblock')}
                        </button>
                    </div>
                ) : requestMode === 'to-me' ? (
                    // Request mode (design §4.5): the lines read above, and in place of the composer the card's three
                    // buttons. Nothing is written until the node takes the decision.
                    <div data-testid="request-mode" style={{
                        padding: '0.75rem 1rem', borderTop: '1px solid var(--border-primary)', background: 'var(--bg-secondary)',
                    }}>
                        <p style={{ margin: 0, fontWeight: 700, fontSize: '0.95rem', color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                            {t('{name} wants to message you', { name: getConversationTitle(activeConv) })}
                        </p>
                        <p style={{ margin: '0.25rem 0 0.6rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            {t('Accept to reply. If you decline, they are not told.')}
                        </p>
                        <RequestActions
                            conversationId={activeConv.id}
                            onAccepted={(request) => {
                                const id = activeConv.id;
                                setActiveConv(prev => (prev && prev.id === id ? { ...prev, request } : prev));
                                void loadConversations();
                            }}
                            onIgnored={() => { setActiveConv(null); setActiveTab('requests'); void loadConversations(); }}
                            onReport={() => setReportingRequest({ ...activeConv, request: activeConv.request! })}
                        />
                    </div>
                ) : requestMode === 'mine-waiting' && !editingMessage ? (
                    // The opener's line is in: what happens now, honestly, and nothing the node didn't say (an ignore and a
                    // block read as a request nobody has opened yet). Their own line still edits, from its bubble.
                    <div role="status" data-testid="request-waiting" style={{
                        padding: '0.75rem 1rem', borderTop: '1px solid var(--border-primary)', background: 'var(--bg-secondary)',
                        fontSize: '0.85rem', color: 'var(--text-secondary)', overflowWrap: 'anywhere',
                        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem',
                    }}>
                        <span style={{ flex: '1 1 14rem' }}>
                            {t('Sent as a message request. {name} will see it under Message requests, without a notification. You can write again once they accept.', { name: getConversationTitle(activeConv) })}
                        </span>
                        <button
                            type="button"
                            data-testid="request-cancel"
                            disabled={cancellingRequest}
                            onClick={async () => {
                                if (cancellingRequest) return;
                                setCancellingRequest(true);
                                try {
                                    const answer = await decideMessageRequest(activeConv.id, 'cancel');
                                    const nextRequest = answer.request ?? { ...activeConv.request, nextLineIsRequest: true };
                                    setActiveConv(prev => (prev && prev.id === activeConv.id ? { ...prev, request: nextRequest } : prev));
                                    setMessages([]);
                                    void loadConversations();
                                } catch (e) {
                                    alert((e as Error | null)?.message || t('That did not go through. Please try again.'));
                                } finally {
                                    setCancellingRequest(false);
                                }
                            }}
                            style={{
                                minHeight: '44px', padding: '0.4rem 0.85rem', borderRadius: '10px',
                                border: '1px solid var(--border-primary)', background: 'var(--bg-card)',
                                color: 'var(--text-primary)', font: 'inherit', fontSize: '0.85rem', fontWeight: 600,
                                cursor: cancellingRequest ? 'not-allowed' : 'pointer', opacity: cancellingRequest ? 0.6 : 1, whiteSpace: 'nowrap',
                            }}
                        >
                            {t('Cancel request')}
                        </button>
                    </div>
                ) : (
                    <>
                    {requestMode === 'mine-unsent' && (
                        <div data-testid="request-first-line" style={{
                            padding: '0.5rem 1rem', borderTop: '1px solid var(--border-primary)', background: 'var(--bg-secondary)',
                            fontSize: '0.8rem', color: 'var(--text-secondary)', overflowWrap: 'anywhere',
                        }}>
                            {t('Your first message goes to {name} as a request. You can write more once they accept.', { name: getConversationTitle(activeConv) })}
                        </div>
                    )}
                    <VoiceRecorderNote rec={voiceRec} />
                    <div style={{
                        display: 'flex', gap: '0.5rem',
                        padding: '0.5rem 1rem',
                        alignItems: 'flex-end',
                        borderTop: '1px solid var(--border-primary)',
                        background: 'var(--bg-secondary)',
                    }}>
                        {/* A DM's photo, and a locked group's (sealed here); none in an old node's group chat (design §2.6). */}
                        {!voiceRec.active && (activeConv.type === 'dm' || groupLocked) && requestTakesPhoto(requestMode) && (
                            <label title={t('Send photo')} style={{
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                width: '40px', height: '40px', borderRadius: '50%',
                                fontSize: '1.2rem',
                                cursor: sending ? 'default' : 'pointer', opacity: sending ? 0.5 : 1,
                                flexShrink: 0,
                                background: 'transparent',
                            }}>
                                📎
                                <input
                                    type="file"
                                    accept="image/*"
                                    disabled={sending}
                                    style={{ display: 'none' }}
                                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleSendImage(f); e.target.value = ''; }}
                                />
                            </label>
                        )}
                        {/* A recording going, waiting for Send, or being sent: its bar in the box's place (the box is empty then). */}
                        {voiceRec.active ? <VoiceRecorderBar rec={voiceRec} /> : <textarea
                            ref={draftRef}
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onPaste={handleComposerPaste}
                            onKeyDown={(e) => {
                                // While a picture is waiting, Enter and Escape belong to
                                // the preview — it handles them on the window.
                                if (pendingImage) return;
                                // An input method is mid-word: Enter picks the characters
                                // being composed, and must not cut the message short.
                                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                                // Enter sends; Shift+Enter inserts a newline.
                                if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSend();
                                }
                            }}
                            placeholder={editingMessage ? t('Edit message...') : t('Message...')}
                            disabled={sending}
                            rows={1}
                            // The hint stays on the box's one line, however long its translation. The box's fill and words
                            // come from the colour tokens here, as classes, not inputStyle's inline copies of the same
                            // tokens: the dark-mode check (e2e/dark-class-check.mjs) reads classes only, and with the fill
                            // inline it measured the dark hint on a white box (2.31:1) that no member ever sees.
                            className="placeholder:truncate bg-bg-secondary text-text-primary"
                            style={{
                                ...inputStyle,
                                background: undefined,
                                color: undefined,
                                // Height and overflow are useGrowingComposer's: one line up to five, then a scrollbar.
                                height: undefined,
                                resize: 'none',
                                lineHeight: 1.4,
                                paddingTop: '0.55rem',
                                paddingBottom: '0.55rem',
                            }}
                        />}
                        {voiceRec.active ? null : showMic ? <VoiceMicButton rec={voiceRec} disabled={sending} /> : <button
                            type="button"
                            onClick={handleSend}
                            disabled={sending || !draft.trim()}
                            title={editingMessage ? t('Save edit') : t('Send message')}
                            style={{
                                height: '40px',
                                width: '40px',
                                borderRadius: '50%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                border: 'none',
                                background: draft.trim() ? 'var(--bp-sage-fill)' : 'var(--bg-hover)',
                                color: draft.trim() ? '#fff' : 'var(--text-muted)',
                                fontSize: '1.2rem',
                                cursor: draft.trim() ? 'pointer' : 'default',
                                fontFamily: 'inherit',
                                flexShrink: 0,
                                padding: 0,
                            }}
                        >
                            {sending ? '…' : (editingMessage ? '✓' : '↑')}
                        </button>}
                    </div>
                    {cantRecordVoice && (
                        // Firefox (no AAC recorder), or a plain http address: one line in the microphone's place (§5.5).
                        <div data-testid="voice-cant-record" style={{
                            padding: '0 1rem 0.4rem', background: 'var(--bg-secondary)', fontSize: '0.75rem', color: 'var(--text-muted)', overflowWrap: 'anywhere',
                        }}>
                            <span aria-hidden="true">🎤 </span>{cantRecordVoice}
                        </div>
                    )}
                    </>
                )}

                {personSheet()}
                {requestReportCard()}
                {reportingLine && !openGroup && activeConv && (
                    // The report card's reasons and words, sending this one line: as sealed, signed, and as it reads here.
                    <ReportModal
                        isOpen
                        onClose={() => setReportingLine(null)}
                        reporterPubkey={identity.publicKey}
                        targetPubkey={reportingLine.authorPubkey}
                        targetName=""
                        title={t('Report this message')}
                        note={t("This community's moderators will see this one message and who sent it. Nothing else in this chat is shared with them.")}
                        onSubmitReason={(reason) => reportDmLine(activeConv.id, reportingLine, lineViews?.get(reportingLine.id)?.text ?? '', reason)}
                    />
                )}
                {reportingLine && openGroup && (
                    // The DM report card's reasons and words, sending this one line with its key (lib/group-chat-lines.ts).
                    <ReportModal
                        isOpen
                        onClose={() => setReportingLine(null)}
                        reporterPubkey={identity.publicKey}
                        targetPubkey={reportingLine.authorPubkey}
                        targetName=""
                        title={t('Report this message')}
                        note={reportingLine.type === 'image'
                            ? t("This community's moderators will see this one message, its photo and who sent it. Nothing else in this chat is shared with them.")
                            : t("This community's moderators will see this one message and who sent it. Nothing else in this chat is shared with them.")}
                        onSubmitReason={async (reason) => {
                            try {
                                await reportSealedGroupLine(groupKeysNet, identity, indexedDbGroupLockStore, {
                                    groupId: groupIdKey(openGroup.id), messageId: reportingLine.id, view: openGroup.thread?.views.get(reportingLine.id), reason,
                                });
                            } catch (e) {
                                // A network error stays one, for the card's own sentence (lib/reportReasons.ts reportFailureText).
                                if (e instanceof TypeError) throw e;
                                // This browser's own sentence in the member's language; the node's words as it sent them.
                                throw new Error(chatLineWords(e instanceof Error ? e.message : '') || t('Could not reach the node.'));
                            }
                        }}
                    />
                )}

                <ChatConfirmDialog
                    isOpen={!!confirmDeleteMsg}
                    title={t('Delete for everyone?')}
                    message={
                        activeConv?.type === 'dm'
                            ? t('It will read "This message was deleted" for both of you.')
                            : t('It will read "This message was deleted" to everyone in the chat.')
                    }
                    cancelLabel={t('Cancel')}
                    confirmLabel={t('Delete')}
                    destructive
                    onCancel={() => setConfirmDeleteMsg(null)}
                    onConfirm={handleConfirmDelete}
                />
                <ChatConfirmDialog
                    isOpen={!!confirmRemoveMsg}
                    title={t('Remove this message?')}
                    message={t('It will read "Removed by a convenor" to everyone in the chat.')}
                    cancelLabel={t('Keep it')}
                    confirmLabel={t('Remove')}
                    destructive
                    onCancel={() => setConfirmRemoveMsg(null)}
                    onConfirm={handleConfirmRemove}
                />
                {activeConv && activeConv.type === 'group_thread' && (
                    <ChatMenuModal
                        isOpen={chatMenuOpen || muteDialogOpen}
                        muteOpen={muteDialogOpen}
                        isMuted={isMuted(chatMute)}
                        isConvenor={!!openGroup?.answer?.isConvenor}
                        onClose={() => { setChatMenuOpen(false); setMuteDialogOpen(false); }}
                        onOpenMute={() => setMuteDialogOpen(true)}
                        onPickMute={handleSetMute}
                        onSearch={() => setChatSearch('')}
                        onGroupInfo={() => onNavigate?.('group', groupIdKey(activeConv.id))}
                    />
                )}
                {activeConv.type === 'dm' && (
                    <DmChatMenu
                        isOpen={chatMenuOpen}
                        peerName={peerNameFor(activeConv)}
                        peerKey={dmListedPeer(activeConv, identity.publicKey)}
                        onClose={() => setChatMenuOpen(false)}
                    />
                )}
                {/* A chat photo opened full screen (parity gap 4). */}
                <ChatPhotoViewer uri={viewerUri} onClose={() => setViewerUri(null)} />
            </div>
        );
    }

    // The rows the list shows (listedChats), which the Groups chip's unread count (above) is read from.
    const listedConversations = listedChats(conversations, identity.publicKey);
    // The chats holding a line that couldn't go, which may have failed after the member left them.
    const chatsNotDelivered = new Set(pendingChatLines.filter(l => l.state === 'failed' && l.owner === identity.publicKey).map(l => l.conversationId));
    const hasGroups = listedConversations.some(isGroupLikeChat);
    const headerButtonStyle: CSSProperties = {
        padding: '0.4rem 0.75rem', borderRadius: '8px', minHeight: '36px',
        border: '1px solid var(--border-input)', background: 'var(--bg-hover)',
        color: 'var(--text-primary)', fontSize: '0.8rem', cursor: 'pointer',
        fontFamily: 'inherit', whiteSpace: 'nowrap',
    };
    // Find groups: Commons, which opens on its Groups (the phone's FIND_GROUPS_HREF).
    const findGroups = () => onNavigate?.('projects');
    // Requests (lib/dm-requests.ts): one row at the top of Chat, where the community has them on and one is waiting; every
    // kind of outside request waits behind it (Marty, 1 Nov 2026). Marty, 19 Nov 2026, after Damo's global test ("I thought
    // that was a heading for the chat not a menu!!!"): it reads as a button, with how many wait and a small red dot until the
    // list is opened, which replaced his 1 Nov "no count and no badge until one is accepted" for this row alone. Still no push,
    // and nothing in the tab's badge, the title's count or the unread count: a stranger's line rings nobody.
    const requestCount = requests?.count ?? 0;
    const showingRequests = activeTab === 'requests' && (!!requests || !!onGlobal || outsideRequests.length > 0 || guestInvites.length > 0);
    // Open chats with people in other communities (kept in this browser only) and group chats elsewhere as a guest (G2)
    // sit under Messages, as on the phone, each by its newest line.
    const guestIds = new Set(guestChats.map((c) => c.id));
    const outsideShown = activeTab !== 'messages' ? [] : [
        ...outsideChats.filter((c) => c.state === 'open'),
        ...guestChats.filter(guestChatListed).map(guestChatAsListed),
    ];
    const paneRows = orderChatList(listedConversations, outsideShown, activeTab, chatListSends);
    // Search, "Filter and sort" (core chat-list-view.ts): Messages only, as the phone's.
    const heldWith = (conv: Conversation) => heldByPeer.get(conv.participants?.find((p) => p !== identity.publicKey) ?? '');
    const friendsWanted = activeTab === 'messages' && listFilters.friendsOnly;
    const shownRows = activeTab !== 'messages' ? paneRows : sortChatRows(paneRows.filter((row) => {
        const words = row.kind === 'chat' ? [getConversationTitle(row.conv), row.conv.postTitle, ...(heldWith(row.conv)?.titles ?? [])] : [row.chat.peerName, row.chat.lastText];
        const kept = row.kind === 'chat'
            ? { unread: row.conv.unreadCount, peerKey: row.conv.participants?.find((p) => p !== identity.publicKey) }
            : { unread: 0, peerKey: row.chat.peerKey };
        return chatListMatches(listQuery, words) && chatListKeeps(kept, listFilters, friendKeys instanceof Set ? friendKeys : new Set());
    }), chatListSortAllowed(listFilters.sort, beansOn), {
        movedAt: (row) => chatListRowMovedAt(row, chatListSends),
        unread: (row) => (row.kind === 'chat' ? row.conv.unreadCount ?? 0 : 0),
        beans: (row) => (row.kind === 'chat' ? heldWith(row.conv)?.beans_c ?? 0 : 0),
    });
    // When a person joined, on a request card, where this page holds their card.
    const joinedWordsOf = (pubkey: string): string | null => {
        const joinedAt = membersByPublicKey.get(pubkey)?.joinedAt;
        const date = joinedAt ? conversationDate(joinedAt) : '';
        return date ? t('Joined {date}', { date }) : null;
    };

    return (
        <div className="p-4 md:p-6 max-w-4xl lg:max-w-6xl xl:max-w-7xl mx-auto w-full">
            {/* Message requests are a view of their own, as a chat is: their "‹ Back to chats" at the top (walk 2, 15 Nov: it sat
                under the switch, the title and the filter chips, mid-page at 320 px), so none of the list's top shows with them. */}
            {!showingRequests && (<>
            {/* The Chat tab's Chats · Forum switch where this community's forum is on (pages/ChatTabPage.tsx): the list's top only. */}
            {frame}
            <ChatListPanes pane={activeTab === 'groups' ? 'groups' : 'messages'} groupsUnread={groupsUnread} people={!!onPeople}
                onPane={(pane) => { if (pane === 'people') onPeople?.(); else setActiveTab(pane); setFilterSheetOpen(false); }} />
            {activeTab === 'messages' ? (
                <ChatListTools
                    query={listQuery} onQuery={setListQuery}
                    filters={{ ...listFilters, sort: chatListSortAllowed(listFilters.sort, beansOn) }} onFilters={setListFilters}
                    sheetOpen={filterSheetOpen} onSheet={setFilterSheetOpen}
                    showsBeans={beansOn} hasContacts={hasContacts} onContacts={openContactsPage}
                    onNewMessage={() => { setShowNewDm(true); loadMembers(); }}
                />
            ) : hasGroups && (
                // As the phone's Groups: the empty view has its own two, so these show with a list.
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '0.5rem', marginBottom: '0.75rem' }}>
                    <button onClick={findGroups} style={headerButtonStyle}>
                        <span aria-hidden="true">🔍 </span>{t('Find groups')}
                    </button>
                    <button onClick={() => setShowCreateGroup(true)} style={headerButtonStyle}>
                        <span aria-hidden="true">+ </span>{t('New group')}
                    </button>
                </div>
            )}

            {contacts.restored !== null && contacts.key === identity.publicKey.toLowerCase() && (
                <div role="status" data-testid="contacts-restored" style={{
                    display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', padding: '0.25rem 0.25rem 0.25rem 1rem',
                    background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: '12px', color: 'var(--text-primary)',
                }}>
                    <span style={{ flex: 1, minWidth: 0 }}>{tn(contacts.restored, 'Your contacts are back: {n} person.', 'Your contacts are back: {n} people.')}</span>
                    <button type="button" onClick={clearContactsRestored} aria-label={t('Dismiss')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', minWidth: '44px', minHeight: '44px', fontSize: '1rem' }}>✕</button>
                </div>
            )}

            </>)}

            {requestsRowTotal > 0 && activeTab === 'messages' && (
                <button type="button" data-testid="message-requests-row" onClick={() => setActiveTab('requests')}
                    aria-label={tn(requestsRowTotal, 'Message requests: {n} waiting', 'Message requests: {n} waiting')}
                    {...(requestsUnseenNow ? { 'aria-description': t('New since you last looked') } : {})}
                    className="hover:brightness-95 dark:hover:brightness-110"
                    style={{
                        display: 'flex', alignItems: 'center', gap: '0.75rem', width: '100%', minHeight: '52px', padding: '0.5rem 0.875rem',
                        marginBottom: '0.5rem', background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: '12px',
                        color: 'var(--text-primary)', font: 'inherit', fontWeight: 700, cursor: 'pointer', textAlign: 'left',
                        boxShadow: '0 1px 2px rgba(0, 0, 0, 0.06)',
                    }}>
                    <span aria-hidden="true" style={{
                        position: 'relative', flexShrink: 0, width: '36px', height: '36px', borderRadius: '18px', display: 'inline-flex',
                        alignItems: 'center', justifyContent: 'center', background: 'var(--bg-hover)', fontSize: '1.1rem',
                    }}>
                        ✉️
                        {requestsUnseenNow && <span data-testid="message-requests-dot" style={{
                            position: 'absolute', top: 0, right: 0, width: '10px', height: '10px', borderRadius: '5px',
                            background: 'var(--bp-ink-danger)', border: '1.5px solid var(--bg-card)',
                        }} />}
                    </span>
                    <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{t('Message requests')}</span>
                    <span aria-hidden="true" data-testid="message-requests-count" style={{
                        flexShrink: 0, minWidth: '26px', height: '22px', padding: '0 7px', borderRadius: '11px', display: 'inline-flex',
                        alignItems: 'center', justifyContent: 'center', fontSize: '0.8rem', fontWeight: 800,
                        background: 'var(--bg-hover)', color: 'var(--text-primary)', border: '1px solid var(--border-primary)',
                    }}>{requestsPillText(requestsRowTotal)}</span>
                    <span aria-hidden="true" style={{ flexShrink: 0, color: 'var(--text-muted)', fontSize: '1.25rem', lineHeight: 1 }}>›</span>
                </button>
            )}

            {chatRefusalNotice && <div style={{ marginBottom: '1rem' }}>{chatRefusalNotice}</div>}

            {showCreateGroup && (
                <CreateGroupModal
                    isOpen
                    onClose={() => setShowCreateGroup(false)}
                    onStartWithBeans={!beansOn ? undefined : () => {
                        setShowCreateGroup(false);
                        onNavigate?.('projects', 'start');
                    }}
                    onCreated={(group) => {
                        // As the phone's (decision 8): straight into the new group's chat. Its id is the group's.
                        setShowCreateGroup(false);
                        setActiveConv({
                            id: group.id, type: 'group_thread', name: group.name, participants: [identity.publicKey],
                            createdBy: identity.publicKey, createdAt: new Date().toISOString(),
                            avatarUrl: group.avatarUrl ?? null, category: group.category ?? null,
                        });
                        loadMembers();
                        loadConversations();
                    }}
                />
            )}

            {showingRequests ? (
                <MessageRequestsList
                    entries={requests?.conversations ?? []}
                    count={requestCount}
                    outside={outsideRequests.length === 0 && guestInvites.length === 0 ? null : (
                        <ul style={{ margin: 0, padding: 0 }}>
                            {outsideRequests.map((c) => <OutsideRequestCard key={c.id} chat={c} onOpen={() => setOpenOutside(c.id)} />)}
                            {guestInvites.map((c) => <GuestInvitationCard key={c.id} chat={c} onOpen={() => setOpenGuest(c.id)} />)}
                        </ul>
                    )}
                    onGlobal={onGlobal}
                    onGoToGlobal={() => { askedGlobalAt.current = 0; }}
                    identity={identity}
                    store={requestPreviews}
                    avatar={renderAvatar}
                    joinedWordsOf={joinedWordsOf}
                    onOpen={(entry) => { setActiveConv(entry); loadMembers(); }}
                    onOpenProfile={onOpenProfile}
                    onAccepted={(entry, request) => {
                        // Accepted: an ordinary chat now, opened (design §4.5), found under Messages when they come back.
                        setActiveTab('messages');
                        setActiveConv({ ...entry, request });
                        loadMembers();
                        void loadConversations();
                    }}
                    onChanged={() => { void loadConversations(); }}
                    onReport={(entry) => setReportingRequest(entry)}
                    onBack={() => setActiveTab('messages')}
                />
            ) : activeTab === 'groups' && !hasGroups ? (
                // On a card as the list is, so the words never sit on the page's doodles.
                <div data-testid="groups-empty" style={{ textAlign: 'center', padding: '2rem 1.25rem', background: 'var(--bg-card)', border: '1px solid var(--border-primary)', borderRadius: '1rem' }}>
                    <p aria-hidden="true" style={{ fontSize: '2.75rem', margin: 0 }}>🌻</p>
                    <p style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--text-primary)', margin: '0.6rem 0 0' }}>{t('No groups yet')}</p>
                    <p style={{ fontSize: '0.9rem', lineHeight: 1.45, color: 'var(--text-secondary)', margin: '0.4rem auto 0', maxWidth: '28rem' }}>
                        {t("A group is a chat for some people rather than everyone — your street, a garden crew, a choir. Enterprises you keep and events you're going to show up here too.")}
                    </p>
                    <button
                        onClick={() => setShowCreateGroup(true)}
                        style={{
                            marginTop: '1rem', minHeight: '44px', padding: '0.55rem 1.25rem', borderRadius: '12px', border: 'none',
                            background: 'var(--text-primary)', color: 'var(--bg-primary)', fontWeight: 700, fontSize: '0.95rem',
                            cursor: 'pointer', fontFamily: 'inherit',
                        }}
                    >
                        <span aria-hidden="true">+ </span>{t('New group')}
                    </button>
                    <div>
                        <button
                            onClick={findGroups}
                            style={{
                                marginTop: '0.5rem', minHeight: '44px', padding: '0.5rem 0.75rem', border: 'none', background: 'none',
                                color: 'var(--link)', fontWeight: 700, fontSize: '0.95rem', cursor: 'pointer', fontFamily: 'inherit',
                            }}
                        >
                            {t('Find a group to join →')}
                        </button>
                    </div>
                </div>
            ) : paneRows.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-muted)' }}>
                    <p aria-hidden="true" style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>💬</p>
                    <p>{t('No conversations yet.')}</p>
                    <button type="button" onClick={() => onNavigate?.('marketplace')} style={{
                        marginTop: '0.75rem', minHeight: '44px', padding: '0.5rem 1.25rem', borderRadius: '10px', border: 'none',
                        background: 'var(--bp-accent-fill)', color: 'var(--bp-accent-on)', font: 'inherit', fontWeight: 700, cursor: 'pointer',
                    }}>{t('Browse Market')}</button>
                </div>
            ) : friendsWanted && !(friendKeys instanceof Set) ? (
                <p role="status" style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-muted)' }}>
                    {friendKeys === 'failed' ? t("Couldn't load your friends just now.") : t('Loading...')}
                </p>
            ) : shownRows.length === 0 ? (
                <p role="status" style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-muted)' }}>{t('Nothing found')}</p>
            ) : (
                <div data-testid="chat-list" className="bg-white dark:bg-nature-900 rounded-2xl border border-nature-200 dark:border-nature-800 shadow-sm divide-y divide-nature-100 dark:divide-nature-800 overflow-hidden">
                    {/* Every chat by its newest line, the member's own included, newest first; a chat with another community among
                        them (lib/chat-list-order.ts, both apps' rule; Marty, 16 Nov 2026). Unread is the badge and the bold, never
                        the order, unless "Filter and sort" asks for it. */}
                    {shownRows
                        .map(row => {
                            if (row.kind === 'outside' && guestIds.has(row.chat.id)) {
                                const g = guestChats.find((c) => c.id === row.chat.id)!;
                                return <GuestChatRow key={g.id} chat={g} face={renderAvatar(null, g.id, 44)} onOpen={() => setOpenGuest(g.id)} />;
                            }
                            if (row.kind === 'outside') return <OutsideChatRow key={row.chat.id} chat={row.chat} face={renderAvatar(null, row.chat.peerKey, 44)} onOpen={() => setOpenOutside(row.chat.id)} />;
                            const conv = row.conv;
                            // A finished trade with this DM's other person that I haven't rated (lib/trade-review) — the
                            // same answer the chat's rate button gives, as the phone's chat list does. Not the thread's
                            // last line: a trade chat is one DM per pair, its post_id NULL, so that read "unrated" forever.
                            const convPeer = conv.type === 'dm' ? (conv.participants?.find(p => p !== identity.publicKey) || '') : '';
                            const needsReview = !!convPeer && !!unratedTradeWith(userTransactions, identity.publicKey, convPeer);
                            // The deals with this person whose next step is mine (core's dealsNeedingMe): the phone's per-deal
                            // Action Required. Beans of mine held in trust to release, or a request on my listing to answer.
                            const dealsToAct = convPeer ? (dealsNeedingMeByPeer.get(convPeer) ?? []) : [];
                            const dealsToActWords = dealsToActChip(dealsToAct, identity.publicKey);

                            const unread = conv.unreadCount || 0;
                            const muted = isMutedNow(conv.mute);
                            const time = conv.lastMessageAt ? rowTime(conv.lastMessageAt) : conv.lastMsgType ? '' : t('New', undefined, 'conversation');

                            return (
                            <div
                                key={conv.id}
                                onClick={() => { setActiveConv(conv); loadMembers(); }}
                                className={`py-2 px-4 flex items-center gap-3 cursor-pointer transition-colors hover:bg-oat-50/50 dark:hover:bg-nature-800/30 ${
                                    needsReview || dealsToAct.length > 0 ? 'bg-amber-50/40 dark:bg-amber-950/10 border-l-4 border-amber-500 pl-3' : ''
                                }`}
                            >
                                {conv.postId ? (
                                    <div style={{
                                        width: '44px', height: '44px', borderRadius: '12px',
                                        overflow: 'hidden', flexShrink: 0, position: 'relative',
                                        background: '#d1fae5', display: 'flex', alignItems: 'center', justifyContent: 'center',
                                    }}>
                                        <ListPhoto
                                            photo={conv.postPhoto}
                                            fallback={<span style={{ fontSize: '1.3rem' }}>🛍️</span>}
                                            alt=""
                                            style={{ width: '44px', height: '44px', objectFit: 'cover', borderRadius: '12px' }}
                                        />
                                        {/* Peer profile overlay */}
                                        <div style={{
                                            position: 'absolute', bottom: '-3px', right: '-3px',
                                            width: '22px', height: '22px', borderRadius: '50%',
                                            border: '2px solid var(--bg-primary)', overflow: 'hidden',
                                        }}>
                                            {renderAvatar(conv.peerAvatar, chatFaceKey(conv), 22)}
                                        </div>
                                    </div>
                                ) : (
                                    <div style={{ position: 'relative', flexShrink: 0 }}>
                                        {conv.type === 'group_thread'
                                            ? renderAvatar(groupChatPicture(conv), conv.id, 44, { border: '1px solid var(--border-primary)' })
                                            : renderAvatar(conv.peerAvatar, chatFaceKey(conv), 44)}
                                    </div>
                                )}
    
                                <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.95rem' }}>
                                        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: unread > 0 ? 800 : 600 }}>{getConversationTitle(conv)}</span>
                                        {/* The member's own request, not accepted yet (design §4.4): a small tag, and nothing more.
                                            Only once the chat has a line: the node makes the request's row at the open, before
                                            they type, and nobody is asked anything until they write (engine/dm-requests.ts). */}
                                        {conv.type === 'dm' && conv.request && conv.request.state !== 'accepted' && conv.request.from === identity.publicKey && conv.lastMsgType && (
                                            <span data-testid="request-tag" style={{
                                                fontSize: '0.7rem', fontWeight: 700, padding: '1px 7px', borderRadius: '999px',
                                                background: 'var(--bp-chip-accent-tint)', color: 'var(--bp-chip-accent-ink)', border: '1px solid var(--bp-chip-accent-border)',
                                            }}>
                                                {t('request', undefined, "tag: the member's own message request, still waiting")}
                                            </span>
                                        )}
                                        {muted && (
                                            <svg role="img" aria-label={t('muted', undefined, 'chat')} data-testid="chat-row-muted" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="var(--text-muted)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                                                <path d="M6 9a6 6 0 0 1 12 0v4l2 4H4l2-4zM10 20h4M3 3l18 18" />
                                            </svg>
                                        )}
                                        <span data-testid="chat-row-time" style={{ marginLeft: 'auto', flexShrink: 0, fontSize: '0.75rem', fontWeight: unread > 0 ? 700 : 500, color: unread > 0 ? 'var(--bp-ink-accent)' : 'var(--text-muted)' }}>{time}</span>
                                    </div>
                                    {/* The listing's title, then its status: the status drops under the title rather than squeezing it
                                        (a longer language's status at 320 px left the title a few pixels wide). */}
                                    {conv.postTitle && (
                                        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '0.5rem', rowGap: '0.15rem', marginTop: '0.15rem' }}>
                                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, maxWidth: '100%' }}>
                                                {conv.postTitle}
                                            </div>
                                            {conv.postStatus && (
                                                <div style={{
                                                    padding: '2px 6px', borderRadius: '4px', fontSize: '0.65rem', fontWeight: 800, letterSpacing: '0.5px',
                                                    background: conv.postStatus === 'active' ? '#dbeafe' : conv.postStatus === 'pending' ? '#d1fae5' : '#f3f4f6',
                                                    color: conv.postStatus === 'active' ? '#1d4ed8' : conv.postStatus === 'pending' ? '#047857' : '#4b5563',
                                                }}>
                                                    {postStatusWords(conv.postStatus)}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                    {/* One line: your step in a deal, else a line that couldn't go, else a review to leave, else the
                                        last line's kind (CH10 opens its words); the unread count beside it. */}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.15rem' }}>
                                        <div style={{ flex: 1, minWidth: 0, fontSize: '0.8rem' }}>
                                            {dealsToAct.length > 0 ? (
                                                <span data-testid="deal-action-chip" style={{
                                                    display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '2px 8px', borderRadius: '12px',
                                                    fontSize: '0.75rem', fontWeight: 700, background: 'var(--bp-chip-warn-tint)', color: 'var(--bp-chip-warn-ink)',
                                                }}>
                                                    <span aria-hidden="true">⚡</span><span>{dealsToActWords}</span>
                                                </span>
                                            ) : chatsNotDelivered.has(conv.id) ? (
                                                <span data-testid="chat-row-not-delivered" style={{ fontWeight: 700, color: 'var(--bp-ink-danger)' }}>{t('! not delivered')}</span>
                                            ) : needsReview ? (
                                                // Asked of nobody, and it can wait for ever: never over a line that couldn't go.
                                                <span style={{ fontWeight: 700, color: 'var(--bp-ink-warning)' }}>
                                                    <span aria-hidden="true">⭐ </span>{t('Action Needed: Review Partner')}
                                                </span>
                                            ) : (
                                                <div data-testid="chat-row-last-line" style={{ color: unread > 0 ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: unread > 0 ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                                    {lastLineKindWords(conv, identity.publicKey) ?? t('No messages yet')}
                                                </div>
                                            )}
                                        </div>
                                        {unread > 0 && (
                                            <span data-testid="chat-row-unread" style={{
                                                flexShrink: 0, minWidth: '20px', height: '20px', borderRadius: '10px', padding: '0 6px', lineHeight: 1,
                                                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem', fontWeight: 800,
                                                background: muted ? 'var(--bg-hover)' : 'var(--bp-accent-fill)', color: muted ? 'var(--text-secondary)' : 'var(--bp-accent-on)',
                                            }}>{unread > 99 ? '99+' : unread}</span>
                                        )}
                                    </div>
                                </div>
                            </div>
                            );
                        })}
                </div>
            )}

            {/* The web app's Talk notice (S1.5): messages in other communities show on phone or when opened here */}
            <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', textAlign: 'center', margin: '1.5rem 0 0' }}>
                {t('Messages in your other communities show on your phone, or when you open that community here.')}
            </p>

            {/* A request card's 🚩 Report (the chat has its own, in its header). */}
            {requestReportCard()}
            {personSheet()}
        </div>
    );
}
