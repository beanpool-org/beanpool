/**
 * The Chat tab on the web (slice T0; scratch/fable-design/DESIGN-forums-messaging-joint-fable.md §2.1, Marty's answers to
 * its questions 1 and 3), the phone's app/(tabs)/chats.tsx in the same words.
 *
 * - **Where this community's forum is on** (`features.forum` in its info; core chatSides: every local community from the
 *   start, members only), the Chats · Forum switch sits at the top of the tab, above today's list: its heading, its chips
 *   and "Message requests", where every outside thing will wait (X4, G2).
 * - **People** is the Chat tab's third pane, Messages · Groups · People, as on the phone (slice N1): App gives it as `people`
 *   and it is drawn under the switches. MessagesPage stays mounted and hidden under it, so its list and unread counts stay.
 * - **Chats** is MessagesPage, unchanged: the switch is handed to it as `frame` and drawn at the top of its list only, so an
 *   open conversation keeps the whole height it has today. **Forum** is the forum's own page (ForumPage, slice F4).
 * - **No forum** (switched off by its owners, a server from before it, or before the info arrives): MessagesPage exactly as
 *   before, with no switch. The wrapper is `display: contents`, so it adds no box and the page lays out as it always has.
 * - MessagesPage stays mounted on the Forum side (hidden), so going back to Chats keeps the list, its chip and its scroll.
 *   Every way in from elsewhere shows Chats (`navNonce`, bumped by App's navigateToTab at each arrival): a conversation (a
 *   notice, a profile's Message), and the bell's and Home's rows that name no conversation (a message request, the unread
 *   messages, your groups). A tap on the tab itself is not a way in from elsewhere: it leaves the side the member picked.
 *   The forum's notices are the one way in that shows the Forum (`openForum`, slice F5), as on the phone.
 * - **Chat chosen in the menu while Chat shows** (`homeNonce`, Marty 16 Nov: "clicking on chat in menu should take you back to
 *   the main chat menu - not just need the tiny back arrow"): the side the member picked, at its top. On Chats, MessagesPage
 *   closes whatever is open over the list; on the Forum, ForumPage goes back from a topic, a new topic or the first looks to
 *   its topic list. The phone's tab tap does the same (app/(tabs)/chats.tsx).
 */
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { chatSides, chatSideShown, t, type ChatSide, type ChatSideEntry } from '@beanpool/core';
import { useCommunityInfo } from '../lib/features';
import { MessagesPage } from './MessagesPage';
import { ChatListPanes } from '../components/ChatListTools';
import type { ConversationTab } from '../lib/conversation-tabs';
import { ForumPage, type ForumDoor } from './ForumPage';
import type { ComposerDraft } from '../tools/builder';

/** Two tabs across, as the phone's: the side shown underlined, the other in the accent's ink (4.5:1 or more in Light and
 *  Dark; --text-muted is 4.3:1 on Light's page, short for words this size at 1280 px); each a 44 px target. Long names
 *  (Tamil's, at 320 px and 1.3x) fit their half at 1.05rem; at 1.2rem they broke inside the word (e2e/chat-frame-shots.mjs).
 *  Its spoken name is the Chat tab's own word on the web, with the tab's context: the web's catalogs hold it so. */
export function ChatFrameSwitch({ sides, side, onChange }: {
    sides: ReadonlyArray<ChatSideEntry>;
    side: ChatSide;
    onChange: (side: ChatSide) => void;
}) {
    return (
        <div role="tablist" aria-label={t('Chat', undefined, 'tab')} data-testid="chat-frame-switch" style={{ display: 'flex', marginBottom: '1rem', borderBottom: '1px solid var(--border-primary)' }}>
            {sides.map((entry) => {
                const active = entry.id === side;
                return (
                    <button
                        key={entry.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        data-testid={`chat-side-${entry.id}`}
                        onClick={() => { if (!active) onChange(entry.id); }}
                        style={{
                            flex: '1 1 0', minWidth: 0, minHeight: '44px', padding: '0.5rem', marginBottom: '-1px',
                            background: 'none', border: 'none', borderBottom: `3px solid ${active ? 'var(--bp-accent-fill)' : 'transparent'}`,
                            color: active ? 'var(--text-primary)' : 'var(--bp-ink-accent)', fontWeight: active ? 800 : 700, fontSize: '1.05rem',
                            fontFamily: 'inherit', cursor: active ? 'default' : 'pointer', overflowWrap: 'anywhere',
                        }}
                    >
                        {t(entry.label)}
                    </button>
                );
            })}
        </div>
    );
}

export function ChatTabPage({ navNonce, openForum, openForumTopic = null, openForumDoor = null, onComposer, onForumOpened, homeNonce, people, onPeople, onChatPane, ...props }: Omit<ComponentProps<typeof MessagesPage>, 'onGroupsUnread' | 'frame' | 'shown'> & {
    /** The People pane's page while it is the one showing; undefined for the chat lists. */
    people?: ReactNode;
    /** A chat list's pane chosen from over People: App shows that list. */
    onChatPane?: (pane: ConversationTab) => void;
    /** Changes at every arrival at the tab from elsewhere (App's navigateToTab), with a conversation or without one. */
    navNonce?: number;
    /** The arrival was for the Forum (a forum notice, slice F5): the Forum side, once; {@link onForumOpened} then clears it. */
    openForum?: boolean;
    /** With it, the topic the Forum opens on (a door to one topic, slice F7): read with that arrival only, like openForum. */
    openForumTopic?: string | null;
    /** With it, a door from elsewhere in the app (slice F9): a topic, or a section searched for words; read with that arrival only. */
    openForumDoor?: ForumDoor | null;
    /** Make this a Need (slice F9): the Market's form, filled from the topic. */
    onComposer?: (draft: ComposerDraft) => void;
    onForumOpened?: () => void;
}) {
    const features = useCommunityInfo()?.features;
    const sides = chatSides(features);
    const [picked, setPicked] = useState<ChatSide>('chats');
    // A door's topic (slice F7), taken with its arrival as `openForum` is, and kept only while that Forum stays picked: a
    // Forum drawn afresh later (the member went to Chats and back, or a forum notice came) opens on its list, not on the
    // door's old topic again (#3228 review).
    const [doorTopic, setDoorTopic] = useState<string | null>(null);
    // And a door from elsewhere (slice F9), the same way: taken with its arrival, gone at Chats (round 2, #3252: the Chats side
    // and back opened it again), and let go of once the Forum has taken it (onDoorTaken).
    const [door, setDoor] = useState<ForumDoor | null>(null);
    // People is on the Chats side.
    const side = people ? 'chats' : chatSideShown(picked, features);
    const [groupsUnread, setGroupsUnread] = useState(0);
    const toChats = () => { setPicked('chats'); setDoorTopic(null); setDoor(null); };
    useEffect(() => { toChats(); }, [navNonce]);
    useEffect(() => { if (props.openConversationId) toChats(); }, [props.openConversationId]);
    // After the arrival's Chats above, in the same render: the Forum wins. Taken once, so the tab's own button later (which
    // draws the tab afresh) is not a Forum arrival. Where the forum is off, the Forum shows Chats (core chatSideShown).
    useEffect(() => {
        if (!openForum) return;
        setPicked('forum');
        setDoorTopic(openForumTopic);
        setDoor(openForumDoor);
        onForumOpened?.();
    }, [openForum]);
    // Arriving at People shows the Chats side from then on, whichever side the member had left the tab on.
    useEffect(() => { if (people) toChats(); }, [!!people]);
    const pick = (next: ChatSide) => {
        if (next !== 'forum') { toChats(); return; }
        setPicked(next);
        if (people) onChatPane?.('messages');
    };
    const frame = sides.length ? <ChatFrameSwitch sides={sides} side={side} onChange={pick} /> : undefined;
    return (
        <>
            <div data-testid="chat-side-chats-page" style={{ display: side === 'chats' && !people ? 'contents' : 'none' }}>
                {/* Only while the chat lists show: the Forum side and People draw their own, so the page never holds two. */}
                <MessagesPage {...props} homeNonce={homeNonce} onPeople={onPeople} onGroupsUnread={setGroupsUnread}
                    frame={side === 'chats' && !people ? frame : undefined} shown={side === 'chats' && !people} />
            </div>
            {people && (
                <>
                    {/* MessagesPage's list padding and width, so the switches stay where they were. */}
                    <div data-testid="chat-side-people-page" className="px-4 pt-4 md:px-6 md:pt-6 max-w-4xl lg:max-w-6xl xl:max-w-7xl mx-auto w-full">
                        {frame}
                        <ChatListPanes pane="people" people groupsUnread={groupsUnread} onPane={(pane) => { if (pane !== 'people') onChatPane?.(pane); }} />
                    </div>
                    {people}
                </>
            )}
            {side === 'forum' && (
                // MessagesPage's list padding and width, so the switch stays where it was.
                <div className="p-4 md:p-6 max-w-4xl lg:max-w-6xl xl:max-w-7xl mx-auto w-full">
                    {frame}
                    <ForumPage me={props.identity.publicKey} onOpenProfile={props.onOpenProfile} topicId={doorTopic} door={door} onDoorTaken={() => setDoor(null)}
                        homeNonce={homeNonce} onNavigate={props.onNavigate} onMakeNeed={onComposer} />
                </div>
            )}
        </>
    );
}
