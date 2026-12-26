/**
 * What every message offers, cell by cell: chat x the viewer's role x author x the message's state, each answer written
 * out by hand (never worked out from the rule). Core's rule (message-actions.ts) and both apps' own chat screens are run
 * against this one table (slice CH6: "both apps give core's answer in every cell").
 *
 * Not in the barrel (as contacts-vectors.ts): imported only by tests, as `@beanpool/core/message-actions-vectors`.
 */
import type { ActionMessage, ChatKind, ChatViewer, MessageActions } from './message-actions.js';

/** The two people of every cell. Apps' tests put their own keys in their place. */
export const CELL_ME = 'me-key';
export const CELL_THEM = 'them-key';

/** A chat and who is looking at it. */
export interface ActionRole {
    name: string;
    viewer: Pick<ChatViewer, 'kind' | 'canPost' | 'isModerator' | 'inRequest' | 'reportsLines'>;
}

const role = (name: string, kind: ChatKind, canPost: boolean, more: Omit<ActionRole['viewer'], 'kind' | 'canPost'> = {}): ActionRole =>
    ({ name, viewer: { kind, canPost, ...more } });

export const ACTION_ROLES = {
    dm: role('a DM', 'dm', true, { reportsLines: true }),
    dmBlocked: role('a DM with the other person blocked', 'dm', false, { reportsLines: true }),
    dmRequest: role('a DM that is still a request', 'dm', true, { reportsLines: true, inRequest: true }),
    groupMember: role('a locked group chat, a member', 'group', true, { reportsLines: true }),
    groupObserver: role('a locked group chat, an observer', 'group', false, { reportsLines: true }),
    groupConvenor: role('a locked group chat, a convenor', 'group', true, { reportsLines: true, isModerator: true }),
    groupClosedConvenor: role('a locked group chat that is read-only, a convenor', 'group', false, { reportsLines: true, isModerator: true }),
    openGroupMember: role("a group chat its node doesn't lock, a member", 'group', true),
    openGroupConvenor: role("a group chat its node doesn't lock, a convenor", 'group', true, { isModerator: true }),
    eventMember: role('an event chat, someone going', 'event', true),
    eventHost: role('an event chat, its host', 'event', true, { isModerator: true }),
    eventOverMember: role('an event chat that is over, someone who went', 'event', false),
    eventOverHost: role('an event chat that is over, its host', 'event', false, { isModerator: true }),
    enterpriseMember: role('an enterprise thread, a member', 'enterprise', true),
    enterpriseKeeper: role('an enterprise thread, its keeper', 'enterprise', true, { isModerator: true }),
    enterpriseClosedMember: role('an enterprise thread that is read-only, a member', 'enterprise', false),
} as const satisfies Record<string, ActionRole>;
export type ActionRoleKey = keyof typeof ACTION_ROLES;

const MINUTE = 60_000;
/** A message's state: what it is, before anyone looks at it. `age`: how long ago it was sent, null for a time that can't be read. */
export interface ActionState {
    name: string;
    line: Omit<ActionMessage, 'senderId' | 'rawTimestamp'>;
    age: number | null;
}
const state = (name: string, line: ActionState['line'], age: number | null = MINUTE): ActionState => ({ name, line: { type: 'text', ...line }, age });

export const ACTION_STATES = {
    text: state('words, a minute old', { text: 'Bring the ladder' }),
    oldText: state('words, 16 minutes old', { text: 'Bring the ladder at nine' }, 16 * MINUTE),
    noTime: state("words whose time can't be read", { text: 'Bring the ladder some day' }, null),
    caption: state('a photo with a caption', { type: 'image', text: 'The back gate' }),
    photo: state('a photo with no caption', { type: 'image', text: '' }),
    voice: state('a voice message', { type: 'voice', text: '' }),
    deleted: state('a deleted or removed line', { type: 'removed', text: 'This message was deleted', metadata: { removed: true } }),
    deletedByMark: state('a line removed by its mark alone', { text: 'This message was deleted', metadata: { removed: true } }),
    system: state("the node's own line", { type: 'system', text: 'Ana joined' }),
    systemByMark: state('words that carry a system type', { text: 'Ana joined by mark', systemType: 'GROUP_JOINED' }),
    nobodys: state("a line shown as nobody's", { text: 'Not confirmed', unattributed: true }),
    sending: state('words still on their way', { text: 'Bring the ladder now', sendState: 'sending' }),
    failed: state('words that were not delivered', { text: 'Bring the ladder please', sendState: 'failed' }),
} as const satisfies Record<string, ActionState>;
export type ActionStateKey = keyof typeof ACTION_STATES;
export type ActionAuthor = 'me' | 'them';

/** Only my own line is ever on its way, or undelivered. */
const MINE_ONLY: ReadonlySet<ActionStateKey> = new Set(['sending', 'failed']);
/** States that offer nothing, to anyone, in any chat. */
const DEAD: ReadonlySet<ActionStateKey> = new Set(['deleted', 'deletedByMark', 'system', 'systemByMark', 'nobodys']);

/** One role's answers: `me` and `them` by state, as space-separated actions ('' = nothing). */
type Answers = { me: Record<LiveState, string>; them: Record<Exclude<LiveState, 'sending' | 'failed'>, string> };
type LiveState = 'text' | 'oldText' | 'noTime' | 'caption' | 'photo' | 'voice' | 'sending' | 'failed';

/** Copy on whatever has words, and nothing else. */
const COPY_ONLY_THEM: Answers['them'] = { text: 'copy', oldText: 'copy', noTime: 'copy', caption: 'copy', photo: '', voice: '' };
const COPY_ONLY_ME: Answers['me'] = { ...COPY_ONLY_THEM, sending: 'copy', failed: 'copy' };
/** My own lines where I may write: a DM and a group chat alike. */
const MY_OWN: Answers['me'] = {
    text: 'reply react copy edit delete',
    oldText: 'reply react copy editClosed delete',
    noTime: 'reply react copy delete',
    caption: 'reply react copy delete',
    photo: 'reply react delete',
    voice: 'reply react delete',
    sending: 'reply copy',
    failed: 'copy',
};
/** A host's or a keeper's Remove, on everyone's lines and their own. */
const REMOVES_ALL_THEM: Answers['them'] = { text: 'copy remove', oldText: 'copy remove', noTime: 'copy remove', caption: 'copy remove', photo: 'remove', voice: 'remove' };
const REMOVES_ALL_ME: Answers['me'] = { ...REMOVES_ALL_THEM, sending: 'copy', failed: 'copy' };

const ANSWERS: Record<ActionRoleKey, Answers> = {
    dm: {
        me: MY_OWN,
        them: {
            text: 'reply react copy report', oldText: 'reply react copy report', noTime: 'reply react copy report',
            caption: 'reply react copy report', photo: 'reply react report', voice: 'reply react report',
        },
    },
    // Nothing goes to someone I have blocked, my own old lines' changes included; what they wrote can still be reported.
    dmBlocked: {
        me: COPY_ONLY_ME,
        them: { text: 'copy report', oldText: 'copy report', noTime: 'copy report', caption: 'copy report', photo: 'report', voice: 'report' },
    },
    dmRequest: {
        me: { text: 'copy edit delete', oldText: 'copy editClosed delete', noTime: 'copy delete', caption: 'copy delete', photo: 'delete', voice: 'delete', sending: 'copy', failed: 'copy' },
        them: COPY_ONLY_THEM,
    },
    groupMember: {
        me: MY_OWN,
        them: {
            text: 'reply react copy report', oldText: 'reply react copy report', noTime: 'reply react copy report',
            caption: 'reply react copy report', photo: 'reply react report', voice: 'reply react report',
        },
    },
    groupObserver: {
        me: COPY_ONLY_ME,
        them: { text: 'copy report', oldText: 'copy report', noTime: 'copy report', caption: 'copy report', photo: 'report', voice: 'report' },
    },
    groupConvenor: {
        me: MY_OWN,
        them: {
            text: 'reply react copy remove report', oldText: 'reply react copy remove report', noTime: 'reply react copy remove report',
            caption: 'reply react copy remove report', photo: 'reply react remove report', voice: 'reply react remove report',
        },
    },
    groupClosedConvenor: {
        me: COPY_ONLY_ME,
        them: {
            text: 'copy remove report', oldText: 'copy remove report', noTime: 'copy remove report',
            caption: 'copy remove report', photo: 'remove report', voice: 'remove report',
        },
    },
    openGroupMember: {
        me: MY_OWN,
        them: { text: 'reply react copy', oldText: 'reply react copy', noTime: 'reply react copy', caption: 'reply react copy', photo: 'reply react', voice: 'reply react' },
    },
    openGroupConvenor: {
        me: MY_OWN,
        them: {
            text: 'reply react copy remove', oldText: 'reply react copy remove', noTime: 'reply react copy remove',
            caption: 'reply react copy remove', photo: 'reply react remove', voice: 'reply react remove',
        },
    },
    eventMember: { me: COPY_ONLY_ME, them: COPY_ONLY_THEM },
    eventHost: { me: REMOVES_ALL_ME, them: REMOVES_ALL_THEM },
    eventOverMember: { me: COPY_ONLY_ME, them: COPY_ONLY_THEM },
    eventOverHost: { me: REMOVES_ALL_ME, them: REMOVES_ALL_THEM },
    enterpriseMember: { me: COPY_ONLY_ME, them: COPY_ONLY_THEM },
    enterpriseKeeper: { me: REMOVES_ALL_ME, them: REMOVES_ALL_THEM },
    enterpriseClosedMember: { me: COPY_ONLY_ME, them: COPY_ONLY_THEM },
};

/** One cell of the table. */
export interface ActionCell {
    /** "a DM / them / words, a minute old". */
    name: string;
    role: ActionRoleKey;
    author: ActionAuthor;
    state: ActionStateKey;
    /** The line and its viewer, as the rule is asked, at `now`. */
    message: ActionMessage;
    viewer: ChatViewer;
    /** The actions on offer, in ACTION_ORDER; 'editClosed' among them says why Edit isn't. */
    offers: readonly ActionName[];
}
export type ActionName = keyof MessageActions;
/** The order the message menu lists them in (design §5.3), with React first of all, as its own row. */
export const ACTION_ORDER: readonly ActionName[] = ['react', 'reply', 'copy', 'edit', 'editClosed', 'delete', 'remove', 'report'];
const inOrder = (names: readonly string[]): ActionName[] => ACTION_ORDER.filter((a) => names.includes(a));

/** An answer of the rule's as the table writes one. */
export function offered(a: MessageActions): ActionName[] {
    return ACTION_ORDER.filter((name) => a[name] === true);
}

/** The whole table at `now`: every role, author and state (a line on its way or undelivered is only ever mine). */
export function messageActionCells(now: number = Date.now()): ActionCell[] {
    const cells: ActionCell[] = [];
    for (const r of Object.keys(ACTION_ROLES) as ActionRoleKey[]) {
        for (const author of ['me', 'them'] as const) {
            for (const s of Object.keys(ACTION_STATES) as ActionStateKey[]) {
                if (author === 'them' && MINE_ONLY.has(s)) continue;
                const st: ActionState = ACTION_STATES[s];
                const answer = DEAD.has(s) ? '' : (ANSWERS[r][author] as Record<string, string>)[s];
                cells.push({
                    name: `${ACTION_ROLES[r].name} / ${author} / ${st.name}`,
                    role: r, author, state: s,
                    message: { ...st.line, senderId: author === 'me' ? CELL_ME : CELL_THEM, rawTimestamp: st.age === null ? 'not a time' : new Date(now - st.age).toISOString() },
                    viewer: { ...ACTION_ROLES[r].viewer, myPubkey: CELL_ME, now },
                    offers: inOrder(answer.split(' ')),
                });
            }
        }
    }
    return cells;
}
