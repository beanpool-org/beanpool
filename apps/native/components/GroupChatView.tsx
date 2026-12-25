/**
 * GroupChatView — the chat every Commons group owns, and every enterprise's public discussion thread (groups
 * decisions 3, 8, 9, 12, 13). One screen shape for both: the owner header ("🌻 Garden Crew · group", "🥖 Bakery ·
 * enterprise"), bubbles, grey centred system lines (joins, leaves, role changes), a composer, and an honest notice
 * of who can read it. A group's chat is end-to-end encrypted on a node that locks group chats (group chats slice 3:
 * utils/group-chat-lines.ts seals and opens, utils/group-line-display.ts names each line by the key that signed it, and
 * lines from before this member's membership are never shown); on an older node it stays node-readable, as it always
 * was, and is never shown as locked. An enterprise's thread is node-readable `plaintext-v1`. A group's chat is its members' only;
 * an enterprise's thread is readable by any member of the community (the node checks no role on its read) and is
 * the same thread its page shows as "Public coordination for this enterprise".
 *
 * A group whose convenor is still alone in it opens on "Who do you want to invite?" with a big Invite people
 * button (decision 8) — skippable; Invite people then lives in the header menu for good.
 *
 * Chat parity (2026-09-23): the thread, the bubbles, the tap-for-actions, the emoji row, the quoted replies, the
 * day pills and the message box are the SHARED ones in components/chat — the same code the DM screen renders
 * through, not a second version of it. A group chat therefore gets reply, react, edit (15 minutes), delete for
 * everyone, a convenor's remove, "edited", Resend / Discard on a failed send and an inverted list that keeps the
 * newest message above the keyboard ("new message in group is hidden behind kb", Damo, 2026-09-23). What a
 * message actually offers is decided once, in utils/chat-actions — an enterprise thread is read-and-write only,
 * this round, and its bubbles offer nothing.
 *
 * Photos (DESIGN-group-chat-photos-fable.md §5 S3): a locked group chat's box has a photo button. The photo, fitted to
 * 800 px, waits above the box; Send sends it with the box's words as its caption, both sealed on this phone under the line's
 * one key (utils/db.ts postGroupChatPhoto). A photo line's bubble opens its photo only once its words opened, and a tap
 * shows it full screen. An enterprise thread and an old node's chat have no photo button.
 *
 * In place (slice S6, DESIGN-no-switch-messaging-fable.md §6): a group of another community this phone holds, read and
 * answered there without a switch. Every read and write below names that community (`at`), which holds its own copy open
 * while this is on screen (utils/db.ts enterChatInPlace); what isn't done in place (photos and voice sent, invitations, the
 * group's page, the history from before a change of phone) is offered as "Open {community} ›", never tried on the community
 * in use.
 *
 * Keyboard: KeyboardAvoidingView from react-native-keyboard-controller, padding on both platforms, no nested
 * provider (memory keyboard-avoidance-pattern). At 320dp and 1.3× text the header truncates the name, the
 * composer keeps a Send that never shrinks and the notice wraps.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { markKeyChanged, rememberRosterNames } from '../utils/name-key-memory';
import { verifiedFormerKeys } from '../utils/group-chat-crypto';
import {
    collapseLockedHistory, lockedHistoryRowText, LOCKED_HISTORY_ROW_ID, LOCKED_OWN_LINE_TEXT, NEW_PHONE_CONFIRM_MENU, servedAuthorKeys,
} from '../utils/group-history-unlock';
import { LockedHistoryRow, LockedHistorySheet, SealedNoticeLine } from './LockedHistory';
import { anchorUrl } from '../utils/node-post';
import { useAfterDismiss } from '../utils/screen-presented';
import { View, Text, StyleSheet, Pressable, FlatList, Linking, TextInput, ScrollView, Platform, useWindowDimensions } from 'react-native';
import { groupComposerPlaceholder } from '../utils/words-that-fit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDatabaseFilenameForNode } from '../utils/nodes';
import { keepUnsent, readUnsent } from '../utils/group-unsent';
import { Alert } from '../utils/keyboard-alert';
import { router, useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAvoidingView, KeyboardController, useKeyboardState } from 'react-native-keyboard-controller';
import { useChatSoftInputMode } from './chat/useChatSoftInputMode';
import { useChatPoll } from './chat/useChatPoll';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme, useStyles, type ThemeContextType } from '../app/ThemeContext';
import { useIdentity } from '../app/IdentityContext';
import * as Crypto from 'expo-crypto';
import {
    getGroupChat, postGroupChatMessage, postGroupChatPhoto, getDecryptedGroupPhoto, postGroupChatVoice, getDecryptedGroupVoice, getEnterpriseChat, postEnterpriseChatMessage, muteChatApi,
    fetchGroupDetails, markThreadReadOnNode, toggleMessageReactionApi, editThreadMessage, deleteMessageApi, removeGroupChatMessage,
    groupScreenKeyringFor, noteLockedHistoryRow, reportGroupChatLine, leaveGroupApi,
    enterChatInPlace, leaveChatInPlace, whileChatInPlace,
    type GroupItem, type GroupMemberItem,
} from '../utils/db';
import { heldGroups } from '../utils/held-groups';
import { openInCommunity } from '../utils/open-in-community';
import { photoOnCommunity } from '../utils/photo-address';
import { useNodeStatus } from '../app/NodeStatusContext';
import * as ImagePicker from 'expo-image-picker';
import { chatPhotoDataUri, withinMs } from '../utils/chat-photo';
import { ChatPhoto, ChatPhotoViewer, ChatWaitingPhoto } from './chat/ChatPhoto';
import { chatIsLocked, groupChatNotice, groupChatShownLines, openGroupThread, type OpenedGroupThread } from '../utils/group-chat-lines';
import { isSealedGroupLine, searchShownLines } from '../utils/group-line-display';
import { groupKeysLookUnopenable, GroupChatKeyError, GROUP_KEY_WAITING_TEXT, GROUP_KEYS_UNOPENABLE_TEXT } from '../utils/group-chat-keys';
import { refusedSendNotice } from '../utils/dm-lock';
import {
    isMuted, showInvitePrompt as shouldShowInvitePrompt, chatMuteFromRows, chatMuteFromAnswer, muteMenuLabel, chatLifecycleFromRows,
    ENTERPRISE_CHAT_NOTICE, ownerKindName, chatPicture,
    type YourChatMute,
} from '../utils/your-groups';
import {
    buildChatListItems, chatActionErrorMessage, chatListIndexOf, formatMessageTime, hasAnyAction, isTombstone, messageActions, messageTime,
    pendingAfterRead, shouldFollowNewMessages, takenAtOf, unsentToKeep, showsAuthorName, tombstoneWords,
    type ChatMessage, type ChatViewer,
} from '../utils/chat-actions';
// The key and line code above never reaches the words layer: what it writes is translated where it is shown.
import { chatAuthorWords, chatLineWords } from '../utils/chat-line-words';
import { signedRequestWords } from './signed-request-lines';
import { NotDeliveredMark } from './chat/NotDeliveredMark';
import { groupNameShown, normaliseTappedUrl, t, tn, type GuestNameRows } from '@beanpool/core';
import { makeChatStyles } from './chat/styles';
import { ChatMessageList, scrollChatToBottom } from './chat/ChatMessageList';
import { ChatMessageRow } from './chat/ChatMessageRow';
import { ChatComposer, type ChatComposerHandle } from './chat/ChatComposer';
import { VoiceBubble } from './chat/VoiceBubble';
import { VoicePlaybackProvider } from './chat/VoicePlayback';
import { VOICE_LINES_WORDS, voiceLinesOn, type VoiceInput } from '@beanpool/core';
import { VoiceNotSentError, voiceSendWithin } from '../utils/voice-recorder';
import { useNodeProfile } from '../utils/use-node-profile';
import { newVoiceAudioOwner } from '../utils/voice-audio';
import { ChatEditBanner, ChatMenuSheet, ChatReplyBanner, type ChatMenuItem } from './chat/ChatBanners';
import { yourGroupsStore } from './useYourGroups';
import { hapticTick, hapticSuccess, hapticWarning } from '../utils/haptics';
import { ChatOwnerHeader } from './ChatOwnerHeader';
import { InvitePeopleSheet } from './InvitePeopleSheet';
import { GroupDetailModal } from './GroupDetailModal';
import { GroupDecisions } from './EnterpriseDecisions';
import { ReportMessageSheet } from './ReportMessageSheet';
import { reportedAlertBody } from '../utils/reportReasons';
import { askPhotoSource } from '../utils/post-photo';

interface Props {
    kind: 'group' | 'enterprise';
    /** Group id or enterprise pubkey — also the conversation id. */
    id: string;
    /** Set when the member has just created this group: open on the invite prompt. */
    justCreated?: boolean;
    /** Shown until the chat loads. */
    initialName?: string;
    /** Open the group's info sheet once the group has loaded: a vote's push or Home's line lands on its Decisions. */
    openInfo?: boolean;
    /** A group of another community this phone holds, open in place (slice S6): its saved address and name. */
    inPlace?: { community: string; name: string };
}

const GROUP_MESSAGE_MAX = 2000;

/** The line above an enterprise chat's box, as a table so it is put through t() where it is shown. */
const CHAT_NOTICE = { enterprise: ENTERPRISE_CHAT_NOTICE } as const;

/** The header's detail: the member count and whether it is muted, one phrase per variant. */
function headerDetail(memberCount: number | null, muted: boolean): string | null {
    if (memberCount != null && muted) return tn(memberCount, '{n} member · muted', '{n} members · muted');
    if (memberCount != null) return tn(memberCount, '{n} member', '{n} members');
    return muted ? t('muted', undefined, 'chat') : null;
}

import { splitRosterKeys } from '../utils/group-roster';
import { useScreenKeyboardOffset } from './useScreenKeyboardOffset';
export { splitRosterKeys };

/**
 * A message this phone is still sending, or could not send. The node holds nothing for it yet, so it lives
 * here until the chat is read again — that is what lets a group chat offer Resend / Discard the way a DM
 * does. The client id is the same one the POST carries, so a resend is stored once, not twice.
 */
interface PendingMessage {
    clientId: string;
    text: string;
    replyToId: string | null;
    state: 'sending' | 'failed';
    timestamp: string;
    /** The node's time of its line once the node's answer carried it (null: it named none); until then, none (takenAtOf). */
    takenAt?: string | null;
}

export function GroupChatView({ kind, id, justCreated, initialName, openInfo, inPlace }: Props) {
    // The community this chat lives in when it is not the one in use: undefined, the one in use, as before.
    const at = inPlace?.community;
    // Held in place from here, before any read below, until it is left: then nothing more is asked of that community.
    useFocusEffect(useCallback(() => {
        if (!at) return;
        enterChatInPlace(at);
        return () => { void leaveChatInPlace(at); };
    }, [at]));
    const { recheck } = useNodeStatus();
    const insets = useSafeAreaInsets();
    const { width: windowWidth, fontScale } = useWindowDimensions();
    const { colors, theme } = useTheme();
    // The screen's top in the window, for the KeyboardAvoidingView (an iPhone sheet starts ~50 pt down: utils/screen-keyboard-offset).
    const screenKeyboard = useScreenKeyboardOffset();
    const styles = useStyles(makeStyles);
    const chat = useStyles(makeChatStyles);
    const { identity } = useIdentity();
    const keyboardVisible = useKeyboardState(s => s.isVisible);
    // The window's soft-input mode — the same hook the DM calls.
    useChatSoftInputMode();
    const me = identity?.publicKey;

    const [view, setView] = useState<any | null>(null);
    const [group, setGroup] = useState<GroupItem | null>(null);
    const [memberKeys, setMemberKeys] = useState<Set<string>>(new Set());
    const [invitedKeys, setInvitedKeys] = useState<Set<string>>(new Set());
    const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set());
    // The roster as last read (with each row's formerKeys when the node serves them): names a sealed line's signer.
    const [rosterRows, setRosterRows] = useState<GroupMemberItem[]>([]);
    // Members whose name this phone saw on another key, with no statement from the new key reaching it (pick 3).
    const [keyChanged, setKeyChanged] = useState<Set<string>>(() => new Set());
    // The sheet behind the one "from before you changed phones" row (DESIGN-group-history-after-rekey-fable.md §7).
    const [historyOpen, setHistoryOpen] = useState(false);
    // Each sealed line's view (utils/group-line-display.ts), opened on this phone after each read.
    const [thread, setThread] = useState<OpenedGroupThread | null>(null);
    // "Securing the chat for N people…" while this phone makes a new key for a big group.
    const [securing, setSecuring] = useState<{ done: number; total: number } | null>(null);
    // Why this phone will not send right now (GroupChatKeyError's sentence), until the next send goes through.
    const [keyNotice, setKeyNotice] = useState<string | null>(null);
    // Voice messages only where the community says it takes them (core voiceLinesOn; a live community, 14 Nov): a node from before
    // voice V2 stores one as words with a sound no one can play. Read at send time from the ref, as the recorder holds the
    // onVoice it was given while a recording waits.
    const profile = useNodeProfile();
    const voiceHere = !at && voiceLinesOn(profile?.features);
    const voiceHereRef = useRef(voiceHere);
    voiceHereRef.current = voiceHere;
    // This phone has held a key of this group, or seen it locked: the chat is locked here whatever the node says (group-chat-lines).
    const [seenLocked, setSeenLocked] = useState(false);
    // What this phone keeps of the group's keys couldn't be read (or never answered): taken as locked until it can be.
    const [keysUnread, setKeysUnread] = useState(false);
    const [searchOpen, setSearchOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [invitedCount, setInvitedCount] = useState(0);
    const [error, setError] = useState<string | null>(null);
    // The node refused the chat as to someone not in the group now (403 or 404), not a read that failed.
    const [refused, setRefused] = useState(false);
    const [sending, setSending] = useState(false);
    // This screen's owner of the audio session's holds (utils/voice-audio.ts): its player and its recorder share it, so a
    // recording waiting here never stops play in a chat opened on top of this one.
    const [voiceOwner] = useState(() => newVoiceAudioOwner(id));
    const [pending, setPending] = useState<PendingMessage[]>([]);
    // A photo picked and fitted to 800 px, waiting above the box until Send (DESIGN-group-chat-photos-fable.md §5 S3), with
    // the id it goes under: kept while it waits, so a Send retried after a lost answer is stored once.
    const [photo, setPhoto] = useState<{ uri: string; clientId: string } | null>(null);
    // A photo tapped open full screen.
    const [viewerUri, setViewerUri] = useState<string | null>(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const [muteOpen, setMuteOpen] = useState(false);
    const [inviteOpen, setInviteOpen] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    // A ⋮ row that opens another Modal (Invite people, Group info): on iOS a Modal can't open while the menu is still closing
    // (UIKit drops it; React Native never retries, utils/screen-presented.ts), so there it opens once the menu has gone.
    const afterMenu = useAfterDismiss<() => void>((open) => open());
    const closeMenuThen = (open: () => void) => {
        setMenuOpen(false);
        if (Platform.OS === 'ios') afterMenu.hold(open);
        else open();
    };
    // Opened once on the way in (openInfo), when the group has loaded; closing it then leaves the chat as it is.
    const infoOpenedOnArrival = useRef(false);
    const [inviteSkipped, setInviteSkipped] = useState(false);
    const [replyToMessage, setReplyToMessage] = useState<ChatMessage | null>(null);
    const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
    // The line being reported (group chat photos S6): its report sheet is open while this is set.
    const [reportingMessage, setReportingMessage] = useState<ChatMessage | null>(null);
    const [activeMessageActionsId, setActiveMessageActionsId] = useState<string | null>(null);
    const [activeEmojiPickerId, setActiveEmojiPickerId] = useState<string | null>(null);
    const [pickerPosition, setPickerPosition] = useState<'top' | 'bottom'>('top');
    // Seeded from this chat's "Your groups" row, so a mute set on an earlier visit shows (and can be undone) before
    // the chat loads — and on a node too old to return the mute with an enterprise thread.
    const [mute, setMute] = useState<YourChatMute | null>(() => chatMuteFromRows(at ? heldGroups.rowsOf(at) : yourGroupsStore.getState().items, id));
    // One id per message being written, so a send retried after a dropped connection is stored once (the node
    // de-duplicates on it). A new one once the node has it.
    const clientIdRef = useRef<string>(Crypto.randomUUID());
    const listRef = useRef<FlatList>(null);
    const composerRef = useRef<ChatComposerHandle>(null);
    const inFlight = useRef(false);
    // "Open {community} ›" is under way: a second tap has nothing more to do, and nothing failed (slice S6).
    const moving = useRef(false);
    const readUpTo = useRef<string | null>(null);
    // Whether the newest message is on screen: a message arriving while it is follows the thread down,
    // one arriving while someone reads history does not yank them.
    const atBottomRef = useRef(true);
    const messageCountRef = useRef(0);
    // A link tap bubbles to the bubble's own onPress — swallow it so it does not open the actions bar too.
    const linkPressedRef = useRef(false);
    // undefined until the first answer: the details are already being fetched on the way in.
    const lastSystemId = useRef<string | null | undefined>(undefined);

    // Members and invitations (the header's count, the invite prompt, who is already in): on the way in, then only
    // when a join/leave line appears in the chat or this member changed something. Not on every poll.
    const loadDetails = useCallback(async () => {
        if (kind !== 'group') return;
        const details = await fetchGroupDetails(id, at);
        if (!details) return;
        setGroup(details.group);
        if (openInfo && !infoOpenedOnArrival.current) {
            infoOpenedOnArrival.current = true;
            setInfoOpen(true);
        }
        // No roster this time (the node busy, or offline): keep who we knew was in, and the count.
        const members = details.members;
        if (!members) return;
        const { memberKeys: activeKeys, invitedKeys: invKeys, pendingKeys: pendKeys } = splitRosterKeys(members);
        setMemberKeys(activeKeys);
        setInvitedKeys(invKeys);
        setPendingKeys(pendKeys);
        setRosterRows(members.filter(m => m.status === 'active'));
        (at ? Promise.resolve(at) : anchorUrl())
            .then(url => (url ? rememberRosterNames(url, members.filter(m => m.status === 'active')) : new Set<string>()))
            .then(setKeyChanged)
            .catch(() => {});
        setInvitedCount(members.filter(m => m.status === 'invited').length);
    }, [kind, id, openInfo, at]);

    // A line this phone never got to the node stays not delivered across a relaunch, with Resend and Discard (walk-s6: a
    // locked group's line waiting for its key was gone at the next relaunch, with no word): kept in this account's own
    // record of that chat's community (utils/group-unsent.ts), read back before anything is written there.
    const unsentFile = useRef<string | null>(null);
    const [unsentRead, setUnsentRead] = useState(false);
    useEffect(() => {
        if (!me) return;
        let alive = true;
        setUnsentRead(false);
        unsentFile.current = null;
        (at ? Promise.resolve(at) : anchorUrl()).then(async (url) => {
            if (!url || !alive) return;
            const file = getDatabaseFilenameForNode(url);
            const lines = await readUnsent(AsyncStorage, me, file, id);
            if (!alive) return;
            unsentFile.current = file;
            setPending(prev => [...prev, ...lines.filter(l => !prev.some(p => p.clientId === l.clientId)).map((l): PendingMessage => ({ ...l, state: 'failed' }))]);
            setUnsentRead(true);
        }).catch(() => {});
        return () => { alive = false; };
    }, [me, id, at]);
    useEffect(() => {
        const file = unsentFile.current;
        if (!unsentRead || !me || !file) return;
        // Only the lines the node never said it took (#3370 decide): one it took is the node's, never "not delivered" at the next open.
        void keepUnsent(AsyncStorage, me, file, id, unsentToKeep(pending).map(({ clientId, text, replyToId, timestamp }) => ({ clientId, text, replyToId, timestamp })));
    }, [pending, unsentRead, me, id]);

    // The list this chat's row is in: that community's own in place, never the community in use's.
    const row = useMemo(() => (at ? heldGroups.at(at) : yourGroupsStore), [at]);
    // Opening the chat reads it (decision 7: only Talk shows counts, so only reading clears one). The node's marker
    // moves only when there is something new, and "Your groups" drops the count at once and again once the node
    // has it, so a refresh already on its way cannot bring it back.
    const markRead = useCallback((latestId: string | null) => {
        if (!me || !latestId || readUpTo.current === latestId) return;
        readUpTo.current = latestId;
        row.markRead(id);
        // In place, its lines leave that community's number once its server took the read (held-groups.ts readThere).
        markThreadReadOnNode(id, me, at)
            .then(() => (at ? heldGroups.at(at).readThere(id) : row.markRead(id)))
            .catch(() => { readUpTo.current = null; /* offline: the next poll tries again */ });
    }, [id, me, at, row]);

    // One request per poll (the chat), and never two at once on a slow connection.
    // Answers with the node's messages, or null when this read did not happen (it failed, or a poll already had
    // the chat in flight) — deliver() needs to tell those apart from a read that came back without its message.
    const load = useCallback(async (): Promise<any[] | null> => {
        if (inFlight.current) return null;
        inFlight.current = true;
        try {
            let answer: any;
            if (kind === 'group') {
                answer = await getGroupChat(id, undefined, undefined, at);
                setView(answer);
                setMute(m => chatMuteFromAnswer(answer, m));
                openThreadRef.current(answer);
            } else if (!at) {
                answer = await getEnterpriseChat(id);
                setView({ ...answer, canPost: !answer.readOnly, notice: ENTERPRISE_CHAT_NOTICE });
                setMute(m => chatMuteFromAnswer(answer, m));
            }
            setError(null);
            const msgs: any[] = answer?.messages || [];
            // A message of mine that the node now holds is no longer pending here.
            setPending(prev => pendingAfterRead(prev, msgs));
            if (shouldFollowNewMessages({ grew: msgs.length > messageCountRef.current, isBackgroundPoll: true, atBottom: atBottomRef.current })) {
                setTimeout(() => scrollChatToBottom(listRef, true), 100);
            }
            messageCountRef.current = msgs.length;
            markRead(msgs.length ? String(msgs[msgs.length - 1].id) : null);
            const system = [...msgs].reverse().find(m => m.type === 'system' || m.authorPubkey === 'SYSTEM');
            const systemId = system ? String(system.id) : null;
            if (systemId !== lastSystemId.current) {
                const firstAnswer = lastSystemId.current === undefined;
                lastSystemId.current = systemId;
                if (!firstAnswer) loadDetails().catch(() => { });
            }
            return msgs;
        } catch (e: any) {
            setError(e?.message || t('Could not open this chat.'));
            setRefused(kind === 'group' && (e?.status === 403 || e?.status === 404));
            return null;
        } finally {
            inFlight.current = false;
        }
    }, [kind, id, markRead, loadDetails, at]);

    useEffect(() => {
        // The group's own details (name, members, invite counts) — not the thread, which the poll reads.
        if (!at) loadDetails().catch(() => { });
    }, [loadDetails, at]);
    // In place, once the chat is held (above) and each time it is back: nothing is asked of that community before.
    useFocusEffect(useCallback(() => { if (at) loadDetails().catch(() => { }); }, [loadDetails, at]));

    // Open what the node served (a locked chat): the epochs of the lines shown are opened lazily, each line named by
    // the key that signed it. Read through a ref so load() never closes over an old roster. Once per visit, this phone
    // also hands keys it holds to members who lack them (…/keys/missing).
    const rosterRef = useRef<GroupMemberItem[]>([]);
    rosterRef.current = rosterRows;
    const servedMissing = useRef(false);
    const lastAnswer = useRef<any>(null);
    const openThreadRef = useRef<(answer: any) => void>(() => { });
    // The guests in the chat (G2), read once a visit beside the thread, never in its way: when they come, what is shown is
    // opened again with their names. Loaded when needed, so the mailbox's modules stay out of the chat's own start.
    // `shown`: in the chat now (a key may go to them); `named`: guests no longer in it this phone kept a name for, which
    // name their old lines only (core group-guest-names.ts).
    const guestRowsRef = useRef<GuestNameRows>({ shown: [], named: [] });
    useEffect(() => {
        if (kind !== 'group') return;
        let alive = true;
        import('../utils/guest-chat-live')
            .then((m) => (at ? m.guestRosterRows(id, Date.now(), at) : m.guestRosterRows(id)))
            .then((rows) => {
                if (!alive || (rows.shown.length === 0 && rows.named.length === 0)) return;
                guestRowsRef.current = rows;
                if (lastAnswer.current) openThreadRef.current(lastAnswer.current);
            })
            .catch(() => { });
        return () => { alive = false; };
    }, [kind, id, at]);
    openThreadRef.current = (served: any) => {
        lastAnswer.current = served;
        // Through the DM guard: a known DM gets no keys synced here, whichever route drew this screen (#1841 review, 1).
        groupScreenKeyringFor(id, at)
            .then(async ring => {
                const held = await ring.seenLocked();
                setSeenLocked(held);
                setKeysUnread(false);
                let answer = served;
                if (!chatIsLocked(served)) {
                    // The node says the chat isn't locked. A phone that never held its key, nor saw it locked, believes it (an old node);
                    // one that did keeps it locked, and reads it by the keys it holds (review of #1788, finding 4).
                    if (!held) { setThread(null); return; }
                    const st = await ring.sync().catch(() => null);
                    answer = { ...served, encryption: { current: st?.current ?? null, stale: st?.stale ?? true, fromEpoch: st?.fromEpoch ?? null } };
                }
                // Who this screen shows is who a key may go to (utils/group-chat-keys.ts rosterShown).
                if (rosterRef.current.length) ring.noteShownRoster([...rosterRef.current.map(r => r.memberPubkey), ...guestRowsRef.current.shown.map(r => r.memberPubkey)]);
                // Guests from other communities in the chat (G2) are named by core's guest line, never as members; one no
                // longer in it by the name this phone kept, with "no longer in this group".
                const guests = guestRowsRef.current;
                const opened = await openGroupThread(ring, answer, [...rosterRef.current.map(r => ({ memberPubkey: r.memberPubkey, callsign: r.callsign, formerKeys: r.formerKeys })), ...guests.shown, ...guests.named]);
                setThread(opened);
                if (!servedMissing.current) {
                    servedMissing.current = true;
                    ring.serveMissing().catch(() => { });
                }
            })
            .catch(e => {
                if (e instanceof GroupChatKeyError && e.code === 'store') setKeysUnread(true);
                console.warn('[GroupChat] could not open the chat\'s keys:', e?.message || e);
            });
    };
    // A roster that arrives after the lines re-names them (a former member, an earlier key).
    useEffect(() => {
        if (lastAnswer.current) openThreadRef.current(lastAnswer.current);
    }, [rosterRows]);
    // Refreshes only while this screen is focused and the app is in the foreground, with one load the moment
    // either comes back — the DM screen's rule, shared (utils/chat-poll). The poll's first tick is immediate,
    // so dropping load() above costs nothing on open and saves a second read of the same page.
    useChatPoll(load, 15000);

    const goBack = () => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/chats'); };

    // A project's chat says "project" and 🎯 (§3.1): "Your groups" carries the kind, as it carries the mute.
    const lifecycle = kind === 'enterprise' ? chatLifecycleFromRows(yourGroupsStore.getState().items, id) : undefined;
    // A place circle's stored name is English: `group` knows its kind, and the header reads in the member's language.
    const name = groupNameShown({ name: view?.group?.name || group?.name || view?.conversation?.name || initialName || ownerKindName(kind, lifecycle), kind: group?.kind });
    const category = view?.group?.category || group?.category || null;
    const rawMessages: any[] = view?.messages || [];
    const isConvenor = !!view?.isConvenor;
    const canPost = !!view?.canPost && !!me;
    // Locked by what this phone keeps, not by the node's word now: once it held a key or saw it locked, always (finding 4).
    const locked = kind === 'group' && (chatIsLocked(view) || seenLocked || keysUnread);
    // Photos are sealed on this phone: a locked group chat only, and not while a line is being edited.
    // Not in place (slice S6): a photo is sent from its own community.
    const photoButton = kind === 'group' && locked && !editingMessage && !at;

    // This member changed phones: their own row carries a verified former key (the line-display design's chain).
    const myFormer = useMemo(() => {
        const mine = rosterRows.find(r => r.memberPubkey === me);
        return { keys: new Set(mine ? verifiedFormerKeys({ memberPubkey: mine.memberPubkey, formerKeys: mine.formerKeys }) : []), name: mine?.callsign ?? null };
    }, [rosterRows, me]);
    const changedPhones = myFormer.keys.size > 0;

    const rawById = useMemo(() => new Map<string, any>(rawMessages.map(m => [String(m.id), m])), [rawMessages]);

    /** The node's messages in the one shape every chat's components speak, plus what this phone still owes. */
    const messages: ChatMessage[] = useMemo(() => {
        // A locked chat's lines by the display rule; anything there unsealed is nobody's (utils/group-chat-lines.ts).
        // A name this phone saw on another key, with no statement from the new one: "(key changed)" (name-key-memory.ts).
        // The lines from before this member changed phones that wait for a key: one quiet row (group-history-unlock.ts).
        const fromNode = collapseLockedHistory(markKeyChanged(groupChatShownLines(rawMessages, { locked, thread, me, kind }), keyChanged), {
            changedPhones: kind === 'group' && locked && !!thread && changedPhones,
            epochOf: (lineId) => thread?.views.get(lineId)?.epoch ?? null,
            waiting: (lineId) => !!thread?.views.get(lineId)?.waitingKey,
            row: (n) => ({ id: LOCKED_HISTORY_ROW_ID, senderId: '', text: lockedHistoryRowText(n), type: 'text', outgoing: false, timestamp: '', metadata: { lockedCount: n } }),
            // Her own lines from then, by a key of her own verified chain: under her name, with no words (§7).
            mine: (lineId) => servedAuthorKeys(rawById.get(lineId) ?? {}).some(k => myFormer.keys.has(k)),
            asMine: (l) => ({ ...l, text: LOCKED_OWN_LINE_TEXT, authorName: myFormer.name, unattributed: true }),
        });
        const mine: ChatMessage[] = pending.map(p => ({
            id: p.clientId,
            senderId: me || '',
            text: p.text,
            type: 'text',
            metadata: p.replyToId ? { replyToId: p.replyToId } : undefined,
            sendState: p.state,
            outgoing: true,
            rawTimestamp: p.timestamp,
            timestamp: formatMessageTime(p.timestamp),
        }));
        return [...fromNode, ...mine];
    }, [rawMessages, rawById, pending, me, kind, locked, thread, keyChanged, changedPhones, myFormer]);

    // The row's count, kept for the old-words screen: a group the node then answers empty is named there as withheld,
    // never counted as done (review of #1844, finding 4). Only once the keys are read: before that nothing is known.
    const lockedRowCount: number = messages.find(m => m.id === LOCKED_HISTORY_ROW_ID)?.metadata?.lockedCount ?? 0;
    useEffect(() => {
        // In place, the old-words screen (the community in use's) counts nothing of another community's.
        if (at) return;
        if (kind !== 'group' || !thread) return;
        noteLockedHistoryRow(id, lockedRowCount).catch(() => {});
    }, [kind, id, thread, lockedRowCount, at]);

    const spokenCount = useMemo(
        () => rawMessages.filter(m => m.type !== 'system' && m.authorPubkey !== 'SYSTEM').length,
        [rawMessages],
    );
    const messagesById = useMemo(() => new Map(messages.map(m => [m.id, m])), [messages]);
    // In-thread search (design §10): the open chat's lines as shown, filtered on this phone. Nothing leaves it.
    const shownMessages = useMemo(
        () => (searchOpen && searchQuery.trim() ? searchShownLines(messages.filter(m => m.type !== 'system' && m.senderId !== 'SYSTEM' && !m.unattributed), searchQuery) : messages),
        [messages, searchOpen, searchQuery],
    );
    // Removed lines in a row drawn as one, but not in search results: hits in a row there need not be in a row in the chat.
    const searching = searchOpen && !!searchQuery.trim();
    const listItems = useMemo(() => buildChatListItems(shownMessages, new Date(), searching ? undefined : kind), [shownMessages, searching, kind]);
    const showAuthorById = useMemo(() => {
        const map = new Map<string, boolean>();
        messages.forEach((m, i) => map.set(m.id, showsAuthorName(m, messages[i - 1], { kind, myPubkey: me })));
        return map;
    }, [messages, kind, me]);

    const viewer: ChatViewer = useMemo(() => ({
        kind,
        myPubkey: me ?? null,
        canPost,
        // An enterprise thread's removals stay a keeper matter on its own page this round.
        isModerator: kind === 'group' && isConvenor,
        // Only a locked chat's lines are reported with their key; an enterprise thread is node-readable.
        reportsLines: kind === 'group' && locked,
    }), [kind, me, canPost, isConvenor, locked]);

    const activeCount = group?.memberCount ?? null;
    const aloneInGroup = kind === 'group' && isConvenor && (activeCount ?? 0) <= 1;
    // The big prompt is for a convenor still alone with nobody asked yet; once invitations are out it steps aside
    // and the empty chat says who is on the way.
    const showInvitePrompt = !at && shouldShowInvitePrompt({
        kind, isConvenor, justCreated: !!justCreated, activeCount, invitedCount, spokenCount, skipped: inviteSkipped,
    });
    const muted = isMuted(mute);

    // In place: the community's name, as Chat's row and a direct chat in place say it.
    const detail = useMemo(() => inPlace?.name ?? headerDetail(kind === 'group' ? activeCount : null, muted), [kind, activeCount, muted, inPlace?.name]);

    const openUrl = useCallback((raw: string) => {
        linkPressedRef.current = true;
        setTimeout(() => { linkPressedRef.current = false; }, 350);
        const url = normaliseTappedUrl(raw);
        if (!url) return;
        Linking.openURL(url).catch(() => Alert.alert(t('Cannot open link'), url));
    }, []);

    /** Deliver one message. Shared by a first send and by a Resend, so both are the same code path. */
    const deliver = useCallback(async (p: PendingMessage) => {
        try {
            let answer: unknown;
            if (kind === 'group') {
                const lastSealed = [...rawMessages].reverse().find(m => isSealedGroupLine(m));
                // Held until it settles: a line sent as the chat is left still goes to its own community, or says it didn't.
                answer = await whileChatInPlace(at, () => postGroupChatMessage(id, p.text, p.clientId, p.replyToId, locked ? {
                    after: lastSealed ? String(lastSealed.id) : null,
                    mentionCandidates: rosterRows.map(r => ({ pubkey: r.memberPubkey, callsign: r.callsign })),
                    onProgress: (done, total) => setSecuring(total >= 10 && done < total ? { done, total } : null),
                } : undefined, at));
                setSecuring(null);
                setKeyNotice(null);
            } else if (!at) answer = await postEnterpriseChatMessage(id, p.text, p.clientId);
            // The node took it (its answer carries this line): never kept as unsent, and retired once a whole page has come
            // after it (pendingAfterRead). An answer without it (not the node's) leaves the line as it was, kept with Resend.
            const takenAt = takenAtOf(answer, p.clientId);
            setPending(prev => prev.map(x => (x.clientId === p.clientId ? { ...x, takenAt } : x)));
            // A poll may be mid-flight with the chat as it was before this message; wait for it, then read again.
            while (inFlight.current) await new Promise(r => setTimeout(r, 100));
            const msgs = await load();
            // Only the node's own copy retires the bubble. load() swallows its read errors, so a read that failed
            // after this POST succeeded would otherwise take a delivered message off the sender's screen until a
            // later poll happened to bring it back; the bubble stays, and the next poll retires it.
            setPending(prev => pendingAfterRead(prev, msgs));
            scrollChatToBottom(listRef, true);
        } catch (e: any) {
            // The bubble stays, marked "not delivered" — tapping it offers Resend or Discard, as in a DM.
            setPending(prev => prev.map(x => (x.clientId === p.clientId ? { ...x, state: 'failed' } : x)));
            setSecuring(null);
            // A key reason (an older key than this phone holds, a key not here yet) is said above the box, and so is a
            // refusal's one true line: the pins or the DM list can't be read, and where to reset them (#1938 confirmation 7, finding 3).
            const why = e instanceof GroupChatKeyError ? e.message : refusedSendNotice(e);
            if (why) setKeyNotice(why);
            console.warn('[GroupChat] send failed:', e?.message || e);
        }
    }, [kind, id, load, locked, rawMessages, rosterRows, at]);

    /**
     * Pick a photo (camera or gallery) and fit it to 800 px: it waits above the box until Send. A group's photo is sealed
     * on this phone, so the picker is offered only in a locked chat; an old node's chat has none (design §2.6).
     */
    const pickPhoto = async () => {
        if (sending) return;
        // The source sheet and the picker are their own windows: the keyboard goes first (the DM screen's phantom-keyboard note).
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
        const take = async (pick: () => Promise<ImagePicker.ImagePickerResult>) => {
            try {
                const r = await pick();
                const asset = r.canceled ? null : r.assets[0];
                if (!asset?.uri) return;
                const uri = await withinMs(chatPhotoDataUri(asset), 30_000, t('Processing the image is taking too long — please try again.'));
                setPhoto({ uri, clientId: Crypto.randomUUID() });
                setKeyNotice(null);
            } catch (e: any) {
                hapticWarning();
                Alert.alert(t('Image Failed'), e?.message ? chatLineWords(e.message) : t('Could not process image.'));
            }
        };
        askPhotoSource(t('Send Photo'), {
            camera: async () => {
                const perm = await ImagePicker.requestCameraPermissionsAsync();
                if (!perm.granted) { Alert.alert(t('Permission needed'), t('Camera access is required.')); return; }
                take(() => ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }));
            },
            gallery: () => take(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, defaultTab: 'albums' })),
            files: () => take(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, legacy: true })),
        });
    };

    /**
     * Send the waiting photo with the box's words as its caption (design §2.2): both sealed on this phone under one message
     * key (utils/db.ts postGroupChatPhoto). Not optimistic, as a DM photo isn't: the bubble comes with the node's copy. A
     * refusal keeps the photo where it was and puts the caption back in the box, and says why above it.
     */
    const sendPhoto = async (caption: string) => {
        const waiting = photo;
        if (!waiting || sending || at) return;
        setSending(true);
        hapticTick();
        try {
            const lastSealed = [...rawMessages].reverse().find(m => isSealedGroupLine(m));
            await withinMs(postGroupChatPhoto(id, { dataUri: waiting.uri, caption, clientId: waiting.clientId, replyToId: replyToMessage?.id ?? null }, {
                after: lastSealed ? String(lastSealed.id) : null,
                mentionCandidates: rosterRows.map(r => ({ pubkey: r.memberPubkey, callsign: r.callsign })),
                onProgress: (done, total) => setSecuring(total >= 10 && done < total ? { done, total } : null),
            }), 60_000, t('Sending the image is taking too long — please try again.'));
            setPhoto(null);
            setReplyToMessage(null);
            setSecuring(null);
            setKeyNotice(null);
            row.noteSent(id);
            hapticSuccess();
            while (inFlight.current) await new Promise(r => setTimeout(r, 100));
            await load();
            scrollChatToBottom(listRef, true);
        } catch (e: any) {
            setSecuring(null);
            hapticWarning();
            composerRef.current?.setText(caption);
            const why = e instanceof GroupChatKeyError ? e.message : refusedSendNotice(e);
            setKeyNotice(why || e?.message || t('Could not send image.'));
            console.warn('[GroupChat] photo not sent:', e?.message || e);
        } finally {
            setSending(false);
        }
    };

    /**
     * A voice message in a locked group chat (DESIGN-cross-chat-voice-fable.md §5.4, slice V3): sealed on this phone under the
     * line's message key (utils/db.ts postGroupChatVoice). Not optimistic, as a photo isn't. A refusal says why above the
     * box, as a photo's does; anything else the recorder says. Either way it throws, so the recorder keeps the recording for
     * another try (PR #3112 review, round 2): the same line id (`lineId`, the recording's own) as the node's clientId on every
     * try, and the 60 s gives the send up for real, so a Send after a timeout is the node's duplicate, never a second line.
     */
    const sendVoice = async (voice: VoiceInput, lineId: string) => {
        // The community no longer says it takes voice messages (asked again since the recording began): kept, not sent.
        if (!voiceHereRef.current || at) {
            const why = t(VOICE_LINES_WORDS.notTaken);
            setKeyNotice(why);
            throw new VoiceNotSentError(why);
        }
        if (sending) throw new Error(t('Wait for the last message to go.'));
        setSending(true);
        try {
            const lastSealed = [...rawMessages].reverse().find(m => isSealedGroupLine(m));
            await voiceSendWithin(60_000, t('Sending the voice message is taking too long — please try again.'), (signal) => postGroupChatVoice(id, {
                voice, clientId: lineId, replyToId: replyToMessage?.id ?? null, after: lastSealed ? String(lastSealed.id) : null, signal,
            }));
            setReplyToMessage(null);
            setKeyNotice(null);
            yourGroupsStore.noteSent(id);
            hapticSuccess();
            while (inFlight.current) await new Promise(r => setTimeout(r, 100));
            await load();
            scrollChatToBottom(listRef, true);
        } catch (e: any) {
            hapticWarning();
            const why = e instanceof GroupChatKeyError ? e.message : refusedSendNotice(e);
            // Said above the box ("… Nothing was sent; try again in a moment."): not sent, so the recorder keeps it, quietly.
            if (why) { setKeyNotice(why); throw new VoiceNotSentError(why); }
            throw new Error(e?.message ? chatLineWords(e.message) : t('Could not send the voice message.'));
        } finally {
            setSending(false);
        }
    };

    const send = async (text: string) => {
        if (photo && !editingMessage) return sendPhoto(text);
        if (!text || sending) return;
        setSending(true);
        hapticTick();
        try {
            if (editingMessage) {
                const target = editingMessage;
                setEditingMessage(null);
                try {
                    await whileChatInPlace(at, () => editThreadMessage(target.id, text, { groupId: id, metadata: target.metadata, locked: !!locked }, at));
                    await load();
                } catch (e: any) {
                    await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
                    Alert.alert(t('Not changed'), chatActionErrorMessage(e));
                }
                return;
            }
            const p: PendingMessage = {
                clientId: clientIdRef.current,
                text,
                replyToId: replyToMessage?.id ?? null,
                state: 'sending',
                timestamp: new Date().toISOString(),
            };
            clientIdRef.current = Crypto.randomUUID();
            setPending(prev => [...prev, p]);
            // On Talk → Groups at once, as in the chat: the chat goes to the top, whatever becomes of the line (a failed one waits there).
            row.noteSent(id);
            setReplyToMessage(null);
            scrollChatToBottom(listRef, true);
            await deliver(p);
        } finally {
            setSending(false);
        }
    };

    /** A failed send renders "! not delivered" — tapping the bubble lands here, exactly as in a DM. */
    const handleFailedMessagePress = async (item: ChatMessage) => {
        const p = pending.find(x => x.clientId === item.id);
        if (!p) return;
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
        Alert.alert(t('Message not delivered'), t('This message could not be sent.'), [
            { text: t('Discard'), style: 'destructive', onPress: () => setPending(prev => prev.filter(x => x.clientId !== p.clientId)) },
            { text: t('Resend'), onPress: () => {
                setPending(prev => prev.map(x => (x.clientId === p.clientId ? { ...x, state: 'sending' } : x)));
                deliver({ ...p, state: 'sending' });
            } },
            { text: t('Cancel'), style: 'cancel' },
        ]);
    };

    const react = async (messageId: string, emoji: string) => {
        if (!me) return;
        setActiveEmojiPickerId(null);
        setActiveMessageActionsId(null);
        try {
            await toggleMessageReactionApi(messageId, me, emoji, at, id);
            hapticSuccess();
            await load();
        } catch (e: any) {
            hapticWarning();
            Alert.alert(t('Not reacted'), chatActionErrorMessage(e));
        }
    };

    const removeMessage = async (item: ChatMessage) => {
        setActiveMessageActionsId(null);
        setActiveEmojiPickerId(null);
        const author = chatAuthorWords(item.authorName) || (item.senderId || '').slice(0, 8);
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
        Alert.alert(t('Remove this message?'), t('It will read "Removed by a convenor" to everyone in the chat.'), [
            { text: t('Keep it'), style: 'cancel' },
            { text: t('Remove'), style: 'destructive', onPress: async () => {
                try {
                    await removeGroupChatMessage(id, item.id, at);
                    await load();
                } catch (e: any) {
                    Alert.alert(t('Not removed'), chatActionErrorMessage(e) || (author ? t("Could not remove {name}'s message.", { name: author }) : t("Could not remove this member's message.")));
                }
            } },
        ]);
    };

    const openReport = (item: ChatMessage) => {
        setActiveMessageActionsId(null);
        setActiveEmojiPickerId(null);
        setReportingMessage(item);
    };

    // The DM report box's reasons and words (ReportReasonBox), and its "Reported" dialog (reportedAlertBody). The key that
    // goes with it is the line's own, from the view that opened it here; the sheet stays open under the dialog until OK.
    const submitReport = async (reason: string) => {
        const item = reportingMessage;
        if (!item) return;
        try {
            const sent = await whileChatInPlace(at, () => reportGroupChatLine(id, String(item.id), thread?.views.get(item.id), reason, at));
            await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
            hapticSuccess();
            Alert.alert(t('Reported'), reportedAlertBody(sent?.wordsLeftOut, reason), [{ text: t('OK'), onPress: () => setReportingMessage(null) }]);
        } catch (e: any) {
            hapticWarning();
            await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
            Alert.alert(t('Not sent'), chatActionErrorMessage({ status: e?.status ?? null, message: e?.message, nodeAnswered: !!(e?.body?.code || e?.body?.error) }));
            throw e; // the box keeps the choice and the words
        }
    };

    const deleteMessage = async (item: ChatMessage) => {
        setActiveMessageActionsId(null);
        setActiveEmojiPickerId(null);
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
        Alert.alert(t('Delete for everyone?'), t('It will read "This message was deleted" to everyone in the chat.'), [
            { text: t('Cancel'), style: 'cancel' },
            { text: t('Delete'), style: 'destructive', onPress: async () => {
                try {
                    await deleteMessageApi(item.id, at, id);
                    hapticSuccess();
                    await load();
                } catch (e: any) {
                    hapticWarning();
                    Alert.alert(t('Not deleted'), chatActionErrorMessage(e));
                }
            } },
        ]);
    };

    const setMuteTo = async (duration: '8h' | '1w' | 'always' | 'off') => {
        setMuteOpen(false);
        try {
            const res = await muteChatApi(id, duration, at);
            const next = duration === 'off' ? null : (res?.mute ?? { conversationId: id, mutedUntil: null, always: duration === 'always' });
            setMute(next);
            row.setMute(id, next);
        } catch (e: any) {
            Alert.alert(t('Not changed'), e?.message ? signedRequestWords(e.message) : t('Could not reach the node.'));
        }
    };

    // What isn't done in place (slice S6): the phone moves to the chat's own community, through the one switch, and opens it there.
    const openThere = async () => {
        if (!inPlace || !me || moving.current) return;
        moving.current = true;
        try {
            const moved = await openInCommunity(inPlace.community, `/chat/${id}?group=1`, me, recheck);
            if (moved !== 'switched') Alert.alert(inPlace.name, t('Something went wrong. Try again in a moment.'));
        } finally {
            moving.current = false;
        }
    };
    const offerThere = () => {
        if (!inPlace) return;
        Alert.alert(inPlace.name, t('Chat with {name} in {community}. Opens that community.', { name, community: inPlace.name }), [
            { text: t('Cancel'), style: 'cancel' },
            { text: t('Open {community} ›', { community: inPlace.name }), onPress: () => { void openThere(); } },
        ]);
    };
    // The member leaves the group, in its own community (the group's page asks it the same way; a lead convenor is refused there).
    const leaveHere = async () => {
        if (!inPlace || !me) return;
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
        Alert.alert(t('Leave Group'), t('Are you sure you want to leave {group}?', { group: name }), [
            { text: t('Cancel'), style: 'cancel' },
            { text: t('Leave'), style: 'destructive', onPress: async () => {
                try {
                    const left = await whileChatInPlace(at, () => leaveGroupApi(id, me, undefined, at));
                    if (!left) throw new Error('');
                    hapticSuccess();
                    heldGroups.forget(inPlace.community, id);
                    goBack();
                } catch (e: any) {
                    hapticWarning();
                    Alert.alert(t('Leave Failed'), e?.message ? signedRequestWords(e.message) : t('Failed to leave group'));
                }
            } },
        ]);
    };

    const openOwner = () => {
        if (kind === 'enterprise') {
            router.push({ pathname: '/treasury-detail', params: { publicKey: id, name } });
            return;
        }
        if (group) setInfoOpen(true);
    };

    const openPhoto = (uri: string) => {
        KeyboardController.dismiss().then(() => setViewerUri(uri));
    };

    const openMenu = async () => {
        await Promise.race([KeyboardController.dismiss(), new Promise(r => setTimeout(r, 400))]);
        setMenuOpen(true);
    };

    // A picture that community's node stored is drawn from there, never from the community in use.
    const pictureHere = (photo: string | null) => (at && photo ? photoOnCommunity(at, photo) : photo);

    const header = (
        <ChatOwnerHeader
            kind={kind}
            name={name}
            // Its picture, else its category's emblem, once the node has said which group this is: never a guessed emblem
            // that turns into the group's own picture a moment later.
            avatarUrl={group || view?.group ? pictureHere(chatPicture(kind, group?.avatarUrl || view?.group?.avatarUrl, category)) : null}
            category={category}
            lifecycle={lifecycle}
            detail={detail}
            onBack={goBack}
            // In place, the group's own page is its community's: the ⋮ menu's Open {community} › goes there.
            onOpenOwner={at ? undefined : openOwner}
            onMenu={openMenu}
        />
    );

    if (error && !view) {
        return (
            <View style={[styles.container, { paddingTop: insets.top }]}>
                <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
                {header}
                <Text style={chat.errorText} accessibilityRole="alert">{chatLineWords(error)}</Text>
                <Pressable style={chat.retryBtn} onPress={() => { setError(null); loadDetails().catch(() => { }); load(); }} accessibilityRole="button">
                    <Text style={chat.retryText}>{t('Try again')}</Text>
                </Pressable>
                {/* Someone removed mid-vote reads no chat, but is still on the vote's roll: a push or Home's line
                    lands them here (info=1), so the votes the node answers them show below (#1784 review B1). */}
                {kind === 'group' && openInfo && !at && (
                    <ScrollView contentContainerStyle={{ padding: 16 }}>
                        <GroupDecisions groupId={id} myPubkey={me ?? null} people={[]} votesOnly={refused} />
                    </ScrollView>
                )}
            </View>
        );
    }
    if (!view) {
        return (
            <View style={[styles.container, { paddingTop: insets.top }]}>
                <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
                {header}
                {/* The chat's outline while it loads: the header already names it, from the tap. */}
                <View style={chat.listContent} accessibilityRole="progressbar" accessibilityLabel={t('Loading the chat')}>
                    {[{ w: '62%', mine: false }, { w: '48%', mine: true }, { w: '70%', mine: false }].map((b, i) => (
                        <View key={i} style={[chat.skeletonRow, b.mine && chat.skeletonRowMine]}>
                            <View style={[chat.skeletonBubble, { width: b.w as any }]} />
                        </View>
                    ))}
                </View>
            </View>
        );
    }

    const invitePrompt = (
        <View style={styles.inviteCard}>
            <Text style={styles.inviteEmoji} allowFontScaling={false}>👋</Text>
            <Text style={styles.inviteTitle}>{t('Who do you want to invite?')}</Text>
            <Text style={styles.inviteBody}>
                {t("{name} is ready. It's just you so far — invite the people you want to talk to here.", { name })}
            </Text>
            <Pressable
                style={styles.inviteBigBtn}
                onPress={() => setInviteOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={t('Invite people')}
            >
                <MaterialCommunityIcons name="account-plus" size={22} color={colors.text.inverse} />
                {/* Shrinks rather than being cut: a longer language's words on the one big button. */}
                <Text style={[styles.inviteBigText, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('Invite people')}</Text>
            </Pressable>
            <Pressable
                style={styles.skipBtn}
                onPress={() => setInviteSkipped(true)}
                accessibilityRole="button"
                accessibilityLabel={t('Not now. You can invite people later from the menu.')}
            >
                <Text style={styles.skipText}>{t('Not now')}</Text>
            </Pressable>
            <Text style={styles.inviteHint}>{t('You can invite people any time from the ⋮ menu.')}</Text>
        </View>
    );

    const menuItems: ChatMenuItem[] = [
        { icon: 'account-plus', label: t('Invite people'), hidden: kind !== 'group' || !isConvenor || !!at, onPress: () => closeMenuThen(() => setInviteOpen(true)) },
        { icon: muted ? 'bell-ring-outline' : 'bell-off-outline', label: muteMenuLabel(mute), onPress: () => { setMenuOpen(false); if (muted) setMuteTo('off'); else setMuteOpen(true); } },
        { icon: 'magnify', label: t('Search this chat'), hidden: kind !== 'group', onPress: () => { setMenuOpen(false); setSearchOpen(true); } },
        { icon: 'cellphone-check', label: chatLineWords(NEW_PHONE_CONFIRM_MENU), hidden: kind !== 'group' || !!at, onPress: () => { setMenuOpen(false); router.push('/confirm-new-phone'); } },
        { icon: 'information-outline', label: kind === 'group' ? t('Group info') : t('Enterprise page'), hidden: !!at, onPress: () => closeMenuThen(openOwner) },
        { icon: 'exit-to-app', label: t('Leave Group'), hidden: !at, onPress: () => closeMenuThen(() => { void leaveHere(); }) },
        { icon: 'home-group', label: t('Open {community} ›', { community: inPlace?.name ?? '' }), hidden: !at, onPress: () => closeMenuThen(() => { void openThere(); }) },
    ];

    const renderMessage = (item: ChatMessage) => {
        if (item.id === LOCKED_HISTORY_ROW_ID) return <LockedHistoryRow text={item.text} onPress={() => (at ? offerThere() : setHistoryOpen(true))} />;
        if (item.type === 'system' || item.senderId === 'SYSTEM') return <SystemLine text={item.text} styles={styles} />;
        // A sealed line that names nobody: one that couldn't be verified ("Unverified"), or one whose key isn't here yet.
        if (item.unattributed) return <SealedNoticeLine name={item.authorName ?? null} text={item.text} details={item.integrityNote ?? null} />;

        const isMe = !!me && item.senderId === me;
        const actions = messageActions(item, viewer);

        const quote = item.metadata?.replyToId ? (() => {
            const parent = messagesById.get(item.metadata.replyToId);
            // A photo line quotes as a DM's does: "🔒 Photo" (utils/chat-actions.ts dmQuoteFor).
            const parentText = !parent
                ? t('Message not found')
                : isTombstone(parent) ? tombstoneWords(parent, kind) : parent.unattributed ? chatLineWords(parent.text) : parent.type === 'image' ? t('🔒 Photo') : parent.type === 'voice' ? t('🎤 Voice message') : parent.text;
            const parentAuthor = !parent
                ? t('Someone')
                : (me && parent.senderId === me) ? t('You') : (chatAuthorWords(parent.authorName) || (parent.senderId || '').slice(0, 8) || t('Someone'));
            return {
                author: parentAuthor,
                text: parentText,
                onPress: () => {
                    // A removed line drawn inside a run of them: the run's row (chatListIndexOf).
                    const index = chatListIndexOf(listItems, item.metadata.replyToId);
                    if (index > -1) {
                        try { listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 }); }
                        catch (e) { console.warn(e); }
                    }
                },
            };
        })() : null;

        const status = isMe ? (
            item.sendState === 'sending' ? (
                <Text style={{ fontSize: 10, color: colors.chat.tickUnread }}> ◷</Text>
            ) : item.sendState === 'failed' ? (
                <NotDeliveredMark color={colors.feedback.danger.fg} />
            ) : (
                // One tick: the node has it. A group has no single reader, so there is no second tick to earn.
                <Text style={{ fontSize: 10, color: colors.chat.tickUnread }}> ✓</Text>
            )
        ) : null;

        // A photo line of a locked chat (design §2.3): its photo above its caption, opened only because its words did (the
        // line is attributed); with no caption, the time and tick go under the photo, as a DM photo's do.
        const raw = kind === 'group' && item.type === 'image' ? rawById.get(item.id) : undefined;
        const lineView = raw ? thread?.views.get(item.id) : undefined;
        const photoSlot = raw && lineView ? (
            <ChatPhoto photoKey={`${item.id}|${lineView.signer}|${lineView.epoch}`} load={() => getDecryptedGroupPhoto(id, raw, lineView, at)} onOpen={openPhoto} />
        ) : null;
        // A voice line of a locked chat: played only because its words opened (the line is attributed), as a photo is.
        const voiceRaw = kind === 'group' && item.type === 'voice' ? rawById.get(item.id) : undefined;
        const voiceView = voiceRaw ? thread?.views.get(item.id) : undefined;
        const voiceSlot = voiceRaw && voiceView ? (
            <VoiceBubble messageId={String(item.id)} isMe={isMe} load={() => getDecryptedGroupVoice(id, voiceRaw, voiceView, at)} />
        ) : null;
        const photoFooter = (photoSlot || voiceSlot) && !item.text ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: isMe ? 'flex-end' : 'flex-start', marginTop: 4 }}>
                <Text style={[chat.messageTime, isMe ? chat.messageTimeMe : chat.messageTimeOther, { fontSize: 10 }]}>{messageTime(item)}</Text>
                {status}
            </View>
        ) : null;

        return (
            <>
            <ChatMessageRow
                item={item}
                kind={kind}
                isMe={isMe}
                styles={chat}
                actions={actions}
                showActions={activeMessageActionsId === item.id}
                showEmojiPicker={activeEmojiPickerId === item.id}
                pickerPosition={pickerPosition}
                onPressBubble={(event: any) => {
                    if (linkPressedRef.current) { linkPressedRef.current = false; return; }
                    if (item.sendState === 'failed') { handleFailedMessagePress(item); return; }
                    // Nothing on offer (an enterprise thread, an observer, a tombstone): no empty bar.
                    if (!hasAnyAction(actions)) return;
                    const pageY = event?.nativeEvent?.pageY;
                    setPickerPosition(pageY && pageY < 230 ? 'bottom' : 'top');
                    if (activeMessageActionsId === item.id) {
                        setActiveMessageActionsId(null);
                        setActiveEmojiPickerId(null);
                    } else {
                        setActiveMessageActionsId(item.id);
                        setActiveEmojiPickerId(null);
                    }
                }}
                onReply={() => { setReplyToMessage(item); setEditingMessage(null); setActiveMessageActionsId(null); }}
                onToggleEmojiPicker={() => setActiveEmojiPickerId(activeEmojiPickerId === item.id ? null : item.id)}
                onEdit={() => {
                    setEditingMessage(item);
                    setReplyToMessage(null);
                    composerRef.current?.setText(item.text || '');
                    setActiveMessageActionsId(null);
                    setActiveEmojiPickerId(null);
                }}
                onDelete={() => deleteMessage(item)}
                onRemove={() => removeMessage(item)}
                onReport={() => openReport(item)}
                onPickEmoji={emoji => react(item.id, emoji)}
                onPressUrl={openUrl}
                // A name the line code wrote ("A former member") in the member's language; a member's own name as it is.
                authorLabel={showAuthorById.get(item.id) ? (chatAuthorWords(item.authorName) || (item.senderId || '').slice(0, 8)) : null}
                quote={quote}
                editing={editingMessage?.id === item.id}
                status={status}
                attachment={photoSlot ?? voiceSlot}
                footer={photoFooter}
            />
            {/* The message's details, with its actions: an earlier key of the member's, or a name on a new key (§6). */}
            {activeMessageActionsId === item.id && !!item.integrityNote && (
                <Text style={styles.sealedDetails} accessibilityRole="text">{chatLineWords(item.integrityNote)}</Text>
            )}
            </>
        );
    };

    return (
        <KeyboardAvoidingView style={[styles.container, { paddingTop: insets.top }]} behavior="padding" keyboardVerticalOffset={screenKeyboard.keyboardVerticalOffset} onLayout={screenKeyboard.onScreenLayout}>
            <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
            {header}

            {!!view.readOnly && (
                <Text style={styles.readOnly} numberOfLines={3}>{t('This chat is read-only now.')}</Text>
            )}

            {locked && (thread?.waitingForNextKey || groupKeysLookUnopenable()) && (
                <Text style={styles.readOnly} accessibilityRole="text">
                    {chatLineWords(groupKeysLookUnopenable() ? GROUP_KEYS_UNOPENABLE_TEXT : GROUP_KEY_WAITING_TEXT)}
                </Text>
            )}

            {searchOpen && (
                <View style={styles.searchRow}>
                    <MaterialCommunityIcons name="magnify" size={20} color={colors.text.secondary} />
                    <TextInput
                        style={styles.searchInput}
                        value={searchQuery}
                        onChangeText={setSearchQuery}
                        placeholder={t('Search this chat')}
                        placeholderTextColor={colors.text.muted}
                        autoFocus
                        accessibilityLabel={t('Search this chat')}
                        returnKeyType="search"
                    />
                    <Pressable
                        onPress={() => { setSearchOpen(false); setSearchQuery(''); }}
                        accessibilityRole="button"
                        accessibilityLabel={t('Close search')}
                        style={styles.searchClose}
                        hitSlop={8}
                    >
                        <MaterialCommunityIcons name="close" size={20} color={colors.text.secondary} />
                    </Pressable>
                </View>
            )}

            <VoicePlaybackProvider owner={voiceOwner} voices={rawMessages.filter(m => m?.type === 'voice').map(m => ({ id: String(m.id), mine: !!me && thread?.views.get(String(m.id))?.signer === me }))}>
            <ChatMessageList
                listRef={listRef}
                items={listItems}
                styles={chat}
                renderMessage={renderMessage}
                activeId={activeEmojiPickerId || activeMessageActionsId}
                activeEmojiRow={activeEmojiPickerId ? pickerPosition : null}
                onAtBottomChange={atBottom => { atBottomRef.current = atBottom; }}
                onCloseMenu={() => { setActiveMessageActionsId(null); setActiveEmojiPickerId(null); }}
                // Inverted: the footer is what renders at the visual TOP, above the oldest message.
                ListFooterComponent={showInvitePrompt ? invitePrompt : null}
                ListEmptyComponent={
                    searchOpen && searchQuery.trim() ? <Text style={chat.empty}>{t('No messages match.')}</Text> : showInvitePrompt ? null : (
                        <Text style={chat.empty}>
                            {invitedCount > 0 && aloneInGroup
                                ? tn(invitedCount, "{n} invitation sent. You'll see people here as they join.", "{n} invitations sent. You'll see people here as they join.")
                                : t('No messages yet. Say hello.')}
                        </Text>
                    )
                }
            />
            </VoicePlaybackProvider>

            {editingMessage && (
                <ChatEditBanner
                    styles={chat}
                    text={editingMessage.text}
                    onCancel={() => { setEditingMessage(null); composerRef.current?.reset(); }}
                />
            )}

            {replyToMessage && !editingMessage && (
                <ChatReplyBanner
                    styles={chat}
                    author={me && replyToMessage.senderId === me ? t('You') : (chatAuthorWords(replyToMessage.authorName) || t('Someone'))}
                    text={replyToMessage.type === 'image' ? t('🔒 Photo') : replyToMessage.type === 'voice' ? t('🎤 Voice message') : replyToMessage.text}
                    onCancel={() => setReplyToMessage(null)}
                />
            )}

            {securing && (
                // Shown from 10 people up, so it reads "people"; "1 person" is the singular, and a language with more forms has them.
                <Text style={styles.securing} accessibilityRole="progressbar" accessibilityLabel={tn(securing.total, 'Securing the chat for {n} person', 'Securing the chat for {n} people')}>
                    {tn(securing.total, 'Securing the chat for {n} person… {done} of {n}', 'Securing the chat for {n} people… {done} of {n}', { done: securing.done })}
                </Text>
            )}
            {!!keyNotice && !securing && (
                <Text style={styles.keyNotice} accessibilityRole="alert">{chatLineWords(keyNotice)}</Text>
            )}

            {canPost && (
                <ChatComposer
                    ref={composerRef}
                    styles={chat}
                    onSend={send}
                    busy={sending}
                    maxLength={GROUP_MESSAGE_MAX}
                    // The phone's own words for what it decided, never the node's notice (finding 4).
                    notice={kind === 'group' ? chatLineWords(groupChatNotice({ nodeSaysLocked: chatIsLocked(view), seenLocked, keysUnread: keysUnread && !seenLocked })) : t(CHAT_NOTICE.enterprise)}
                    // On one line, whatever the screen and its text size: named only where the whole sentence fits the box
                    // (walk-s6: "Message River Clean-up…" wrapped at 320 dp × 1.3 and the box cut its second line).
                    placeholder={groupComposerPlaceholder(name, kind, { width: windowWidth, fontScale, photoButton: !!photoButton })}
                    accessibilityLabel={t('Message {name}', { name })}
                    bottomPadding={keyboardVisible ? 8 : Math.max(insets.bottom, 12)}
                    onAttach={photoButton ? pickPhoto : undefined}
                    // Voice messages only where lines are sealed on this phone (§5.4), a locked group's chat, on a community
                    // that says it takes them (features.voiceLines).
                    onVoice={voiceHere && photoButton && !photo ? sendVoice : undefined}
                    voiceOwner={voiceOwner}
                    attachment={photo && !editingMessage ? (
                        <ChatWaitingPhoto uri={photo.uri} styles={chat} disabled={sending} onRemove={() => setPhoto(null)} />
                    ) : null}
                />
            )}

            <ChatPhotoViewer uri={viewerUri} onClose={() => setViewerUri(null)} />

            <ChatMenuSheet
                styles={chat}
                menuOpen={menuOpen}
                muteOpen={muteOpen}
                title={name}
                items={menuItems}
                // Only a group's chat sends @mention pushes; an enterprise thread has none to let through.
                muteHint={kind === 'group' ? t('@mentions still reach you.') : null}
                onClose={() => { setMenuOpen(false); setMuteOpen(false); }}
                onPickMute={setMuteTo}
                bottomInset={insets.bottom}
                onDismiss={afterMenu.release}
            />
            {kind === 'group' && (
                <ReportMessageSheet
                    isOpen={!!reportingMessage}
                    photo={reportingMessage?.type === 'image'}
                    onSubmit={submitReport}
                    onClose={() => setReportingMessage(null)}
                />
            )}
            <LockedHistorySheet
                open={historyOpen}
                bottomInset={insets.bottom}
                onClose={() => setHistoryOpen(false)}
                onWords={() => { setHistoryOpen(false); router.push('/old-words-unlock'); }}
                onAsk={() => { setHistoryOpen(false); router.push('/new-phone-code'); }}
            />

            {kind === 'group' && !at && (
                <InvitePeopleSheet
                    isOpen={inviteOpen}
                    groupId={id}
                    groupName={name}
                    existing={memberKeys}
                    invited={invitedKeys}
                    pending={pendingKeys}
                    myPubkey={me}
                    onClose={() => setInviteOpen(false)}
                    onInvited={(n) => { if (n > 0) { setInviteSkipped(true); loadDetails().catch(() => { }); } }}
                />
            )}
            {kind === 'group' && !at && (
                <GroupDetailModal
                    group={group}
                    keyChanged={keyChanged}
                    isOpen={infoOpen}
                    onClose={() => setInfoOpen(false)}
                    myPubkey={me}
                    onMembershipChanged={() => { loadDetails().catch(() => { }); load(); }}
                />
            )}
        </KeyboardAvoidingView>
    );
}

function SystemLine({ text, styles }: { text: string; styles: ReturnType<typeof makeStyles> }) {
    return (
        <View style={styles.systemWrap}>
            <Text style={styles.systemText}>{text}</Text>
        </View>
    );
}

const makeStyles = ({ colors }: ThemeContextType) =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.surface.page },
        readOnly: {
            marginHorizontal: 12, marginTop: 10, padding: 10, borderRadius: 10,
            backgroundColor: colors.surface.subtle, color: colors.text.secondary, fontSize: 13, textAlign: 'center',
        },
        inviteCard: {
            alignItems: 'center', padding: 20, marginTop: 12, marginBottom: 16, borderRadius: 18,
            backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.border.default,
        },
        inviteEmoji: { fontSize: 40 },
        inviteTitle: { fontSize: 22, fontWeight: '800', color: colors.text.heading, marginTop: 8, textAlign: 'center' },
        inviteBody: { fontSize: 15, lineHeight: 21, color: colors.text.secondary, textAlign: 'center', marginTop: 8 },
        inviteBigBtn: {
            flexDirection: 'row', gap: 10, alignSelf: 'stretch', minHeight: 56, marginTop: 18, borderRadius: 16,
            alignItems: 'center', justifyContent: 'center', backgroundColor: colors.brand.fill, paddingHorizontal: 16,
        },
        inviteBigText: { color: colors.text.inverse, fontSize: 18, fontWeight: '800' },
        skipBtn: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16, marginTop: 4 },
        skipText: { fontSize: 15, fontWeight: '700', color: colors.text.secondary },
        inviteHint: { fontSize: 12, color: colors.text.muted, textAlign: 'center' },
        systemWrap: { alignItems: 'center', marginVertical: 6, paddingHorizontal: 16 },
        sealedDetails: { fontSize: 12, color: colors.text.muted, textAlign: 'center', marginTop: 2 },
        securing: { marginHorizontal: 12, marginBottom: 6, fontSize: 13, color: colors.text.secondary, textAlign: 'center' },
        keyNotice: {
            marginHorizontal: 12, marginBottom: 6, padding: 8, borderRadius: 10, fontSize: 13, textAlign: 'center',
            backgroundColor: colors.surface.subtle, color: colors.text.body,
        },
        searchRow: {
            flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 12, marginTop: 8, paddingHorizontal: 10,
            minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.border.default, backgroundColor: colors.surface.card,
        },
        searchInput: { flex: 1, minWidth: 0, fontSize: 15, color: colors.text.body, paddingVertical: 8 },
        searchClose: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
        systemText: {
            fontSize: 12, color: colors.text.secondary, textAlign: 'center', overflow: 'hidden',
            backgroundColor: colors.surface.subtle, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10,
        },
    });
