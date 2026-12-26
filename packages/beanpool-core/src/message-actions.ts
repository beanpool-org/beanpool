/**
 * What a chat message offers: Reply, React, Copy, Edit, Delete, Remove, Report. One rule, asked by the phone and the web
 * in every kind of chat (DESIGN-chat-whatsapp-2612-fable.md §5.3, slice CH6). Each app had its own copy, and they drifted.
 *
 * An app says two things and asks: what the line is ({@link ActionMessage}) and who is looking at it ({@link ChatViewer}).
 * `messageActions` answers. An app never adds an action to the answer, and draws only what is in it. The node has the last
 * word on every action; this rule is what keeps a button that the node would refuse off the screen.
 *
 * The answers, cell by cell, are message-actions-vectors.ts: core's test and each app's screens are held to that one table.
 *
 * Plain functions only: this file is in the barrel the phone app bundles (barrel-is-universal.test.ts).
 */

/** Authors may edit a text message for this long after sending (mirrors the node's window). */
export const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

export type ChatKind = 'dm' | 'group' | 'enterprise' | 'event';

/** The parts of a message the rule reads, whatever fetched it. */
export interface ActionMessage {
    /** Its author's key. In a locked group chat: the key that opened it, never the node's author column. */
    senderId?: string | null;
    /** Its words as the bubble shows them; '' where there are none of the author's (a photo with no caption, a voice message). */
    text?: string | null;
    /** 'text' | 'image' | 'voice' | 'removed' | 'system' */
    type?: string | null;
    systemType?: string | null;
    /** An object, or the JSON text a node sends. */
    metadata?: unknown;
    /** Optimistic-send state; absent once the node has it. */
    sendState?: 'sending' | 'failed' | null;
    rawTimestamp?: string | null;
    /** Shown as nobody's: it did not open, it wasn't sealed, or it is the admins' message. */
    unattributed?: boolean;
}

/** Who the viewer is in this chat. */
export interface ChatViewer {
    kind: ChatKind;
    myPubkey?: string | null;
    /** False in a read-only chat, for an observer, for someone who has left, or with the other person of a DM blocked. */
    canPost: boolean;
    /** A group's convenor, an event's host, or an enterprise's keeper: may remove other people's messages. */
    isModerator?: boolean;
    /**
     * The chat is still a message request, on either side of it: no Reply and no React (the person it is for decides first,
     * and the opener's are refused until then), and no Report under a line (a request's Report is its own, and blocks too).
     */
    inRequest?: boolean;
    /**
     * A locked group chat or a DM: someone else's line can be reported to the community's moderators, with its key (group
     * chat photos S6) or its sender's signature (R0). Nowhere else: an event chat and an enterprise thread are node-readable
     * and keep their own report.
     */
    reportsLines?: boolean;
    now?: number;
}

export interface MessageActions {
    reply: boolean;
    react: boolean;
    edit: boolean;
    /** The author's own "delete for everyone". */
    delete: boolean;
    /** A convenor's, a host's or a keeper's removal of a message. */
    remove: boolean;
    /** Reported when the author's own message is past the edit window (and would otherwise be editable). */
    editClosed?: boolean;
    /** "Report message": someone else's line in a locked group chat or a DM (set only when on offer). */
    report?: boolean;
    /** "Copy message": the line's words, as the bubble shows them, onto the clipboard. In every kind of chat, for anyone who can read it. */
    copy?: boolean;
}

const NO_ACTIONS: MessageActions = Object.freeze({ reply: false, react: false, edit: false, delete: false, remove: false });

/** A system line (a join, a leave, an escrow event) is never a bubble anyone can act on. */
export function isSystemLine(m: Pick<ActionMessage, 'type' | 'senderId' | 'systemType'> | null | undefined): boolean {
    if (!m) return false;
    return m.type === 'system' || m.senderId === 'SYSTEM' || !!m.systemType;
}

/** A deleted or removed message: the node replaced its text and dropped its reactions. */
export function isTombstone(m: { type?: string | null; metadata?: unknown } | null | undefined): boolean {
    if (!m) return false;
    if (m.type === 'removed') return true;
    let meta: unknown = m.metadata;
    if (typeof meta === 'string') {
        try { meta = JSON.parse(meta); } catch { return false; }
    }
    return !!meta && typeof meta === 'object' && (meta as { removed?: unknown }).removed === true;
}

/** A line somebody wrote and that still stands: not the node's own, not deleted or removed, not shown as nobody's. */
function isSomeonesLine(m: ActionMessage): boolean {
    return !isSystemLine(m) && !isTombstone(m) && !m.unattributed;
}

/** Still on its way to the node (or stuck): its id is a local one, so nothing server-side can be asked about it. */
function inFlight(m: ActionMessage): boolean {
    return m.sendState === 'sending' || m.sendState === 'failed';
}

function isMine(m: ActionMessage, viewer: ChatViewer): boolean {
    return !!viewer.myPubkey && m.senderId === viewer.myPubkey;
}

/** Only a DM and a group chat carry the author's own verbs; the node refuses them in enterprise and event threads. */
function authorVerbsAllowed(kind: ChatKind): boolean {
    return kind === 'dm' || kind === 'group';
}

/** How long ago the author's own editable text was sent, or null when it can't be edited whatever its age. */
function editableAge(m: ActionMessage, viewer: ChatViewer): number | null {
    if (!authorVerbsAllowed(viewer.kind)) return null;
    if (!isMine(m, viewer) || !viewer.canPost) return null;
    if (!isSomeonesLine(m)) return null;
    // A photo, or a voice message (its words are empty and sealed beside the sound: nothing to edit).
    if (m.type === 'image' || m.type === 'voice') return null;
    if (inFlight(m)) return null;
    if (!m.rawTimestamp) return null;
    const sentAt = new Date(m.rawTimestamp).getTime();
    return isNaN(sentAt) ? null : (viewer.now ?? Date.now()) - sentAt;
}

/**
 * Edit: the author's own text, within the window, never an image, a system line, a tombstone or a message
 * still in flight (its id is a temp id the node does not know yet).
 */
export function canEditMessage(m: ActionMessage, viewer: ChatViewer): boolean {
    const age = editableAge(m, viewer);
    return age !== null && age <= MESSAGE_EDIT_WINDOW_MS;
}

/** Closed edit reason: the author's own message that would otherwise be editable, but the edit window has elapsed. */
export function isEditClosed(m: ActionMessage, viewer: ChatViewer): boolean {
    const age = editableAge(m, viewer);
    return age !== null && age > MESSAGE_EDIT_WINDOW_MS;
}

/** Delete for everyone: the author, any time, no window — but not a system line, a tombstone or an in-flight send. */
export function canDeleteMessage(m: ActionMessage, viewer: ChatViewer): boolean {
    if (!authorVerbsAllowed(viewer.kind)) return false;
    if (!isMine(m, viewer) || !viewer.canPost) return false;
    return isSomeonesLine(m) && !inFlight(m);
}

/** A convenor's (or an event host's, or an enterprise keeper's) removal of a message. */
export function canRemoveMessage(m: ActionMessage, viewer: ChatViewer): boolean {
    if (viewer.kind === 'dm') return false;
    if (!viewer.isModerator) return false;
    if (!isSomeonesLine(m) || inFlight(m)) return false;
    // A convenor's own message is a Delete, not a Remove. Where the author has no delete of their own —
    // an event chat, an enterprise thread — the host or keeper has the power over every message, their own included.
    if (isMine(m, viewer)) return !authorVerbsAllowed(viewer.kind);
    return true;
}

/** React: whoever may post in the chat, on anything that is still a message. Not enterprise or event threads, nor a request. */
export function canReactToMessage(m: ActionMessage, viewer: ChatViewer): boolean {
    if (!authorVerbsAllowed(viewer.kind)) return false;
    if (!viewer.canPost || viewer.inRequest) return false;
    return isSomeonesLine(m) && !inFlight(m);
}

/** Reply: quoting needs a message id the node will recognise, so a failed send cannot be quoted. Not in a request. */
export function canReplyToMessage(m: ActionMessage, viewer: ChatViewer): boolean {
    if (!authorVerbsAllowed(viewer.kind)) return false;
    if (!viewer.canPost || viewer.inRequest) return false;
    return isSomeonesLine(m) && m.sendState !== 'failed';
}

/**
 * Report a message (group chat photos S6, R0): someone else's line in a locked group chat or a DM, one this device opened and
 * named, so it holds what to hand over. Never a system line, a tombstone, a line still in flight or one shown as nobody's.
 * Observers may report: they read the chat. So may someone who has blocked the other person.
 */
export function canReportMessage(m: ActionMessage, viewer: ChatViewer): boolean {
    if ((viewer.kind !== 'group' && viewer.kind !== 'dm') || !viewer.reportsLines || viewer.inRequest) return false;
    if (!viewer.myPubkey || isMine(m, viewer)) return false;
    return isSomeonesLine(m) && !inFlight(m);
}

/**
 * Copy (Marty, 9 Nov: "I can't select and copy text from previous messages"): the words of any line the member can read,
 * in a DM, a group chat, an enterprise thread or an event chat, a chat that is still a request, or a read-only one: copying
 * sends nothing to anyone. Never a system line, a deleted or removed line, a line that did not open (`unattributed`), or a
 * line with no words (a photo with no caption).
 */
export function canCopyMessage(m: ActionMessage): boolean {
    return isSomeonesLine(m) && typeof m.text === 'string' && m.text.trim() !== '';
}

/** Everything this message offers this viewer. One call, so a screen can decide whether to open a menu at all. */
export function messageActions(m: ActionMessage | null | undefined, viewer: ChatViewer): MessageActions {
    if (!m || !isSomeonesLine(m)) return NO_ACTIONS;
    return {
        reply: canReplyToMessage(m, viewer),
        react: canReactToMessage(m, viewer),
        edit: canEditMessage(m, viewer),
        delete: canDeleteMessage(m, viewer),
        remove: canRemoveMessage(m, viewer),
        ...(isEditClosed(m, viewer) ? { editClosed: true } : {}),
        ...(canReportMessage(m, viewer) ? { report: true } : {}),
        ...(canCopyMessage(m) ? { copy: true } : {}),
    };
}

/** Whether there is anything on offer at all. `editClosed` alone is not: it only explains a missing Edit. */
export function hasAnyAction(a: MessageActions): boolean {
    return a.reply || a.react || a.edit || a.delete || a.remove || !!a.report || !!a.copy;
}
