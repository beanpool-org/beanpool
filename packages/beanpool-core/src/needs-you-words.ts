/**
 * The words of the "Needs you" lines a community's server counts for the member, one wording for the phone and the web.
 *
 * The server writes each line in English (apps/server routes/home-answer.ts) and sends the facts beside it: the admin
 * queue's counts, a group's name and new lines, unread messages and who they are from. Each app words the line from the
 * facts in the member's own language; from a server that sends none, the server's own sentence is shown (null here).
 * Found by the 1.4.11 walk: two Home lines stayed English in German and Hindi.
 */

import { inviteAskNeedsLine } from './invite-ask.js';
import { knowledgeToCheckLine } from './knowledge.js';
import type { NeedsYouKind } from './needs-you.js';
import { capitalFirst, t, tn } from './words.js';

/** One kind of admin work waiting and how much of it (apps/server engine/admin-queue.ts); `label` is the server's English. */
export interface AdminQueueCount { kind: string; count: number; label: string }

/** What the admin words need to know about the community: only `decisions: false` changes them. */
export interface AdminQueueCommunity { decisions?: boolean }

/** One admin-queue item in words: "2 reports to review". */
export function adminQueueItemWords(i: AdminQueueCount, node: AdminQueueCommunity = {}): string {
    const n = i.count;
    switch (i.kind) {
        case 'reports': return tn(n, '{n} report to review', '{n} reports to review');
        case 'disputes': return tn(n, '{n} stalled trade awaiting a ruling', '{n} stalled trades awaiting a ruling');
        // Our own words rather than the server's label, so a server whose label still speaks of a vote is not believed.
        case 'suspensions': return node.decisions === false
            ? tn(n, '{n} emergency suspension in its 7 days', '{n} emergency suspensions in their 7 days')
            : tn(n, '{n} emergency suspension the community is voting on', '{n} emergency suspensions the community is voting on');
        case 'removals': return tn(n, '{n} removal in its 7-day grace period', '{n} removals in their 7-day grace period');
        case 'unclean_shutdown': return t("your community's server restarted after an unclean shutdown");
        case 'standby': return t('your standby server needs attention');
        case 'server_alert': return t('this server has alerts: {n}', { n });
        case 'agent_suggestions': return t('suggestions from your AI assistant to approve: {n}', { n });
        case 'knocks': return tn(n, '{n} person asked to join', '{n} people asked to join');
        case 'invite_asks': return inviteAskNeedsLine(n);
        case 'knowledge_drafts': return knowledgeToCheckLine(n);
        // A kind a newer server added: its own label, with the count.
        default: return `${i.label.charAt(0).toLowerCase()}${i.label.slice(1)}: ${n}`;
    }
}

/** "2 reports to review", "2 reports to review and 1 stalled trade awaiting a ruling", "A, B and C". */
export function adminQueueWords(items: readonly AdminQueueCount[], node: AdminQueueCommunity = {}): string {
    const parts = items.map(i => adminQueueItemWords(i, node));
    const joined = parts.length <= 1 ? (parts[0] ?? '') : t('{items} and {last}', { items: parts.slice(0, -1).join(', '), last: parts[parts.length - 1] });
    return capitalFirst(joined);
}

/** "3 new lines in Working bee" for one group with new lines, "New lines in 2 of your groups" for more. */
export function newGroupLinesWords(groups: number, one: { name: string; lines: number }): string {
    return groups === 1
        ? tn(one.lines, '{n} new line in {name}', '{n} new lines in {name}', { name: one.name })
        : tn(groups, 'New lines in {n} of your groups', 'New lines in {n} of your groups');
}

/** A Needs you line as a Home answer carries it: its English sentence and, on the lines worded here, the facts. */
export interface NodeNeedsLine {
    kind: NeedsYouKind;
    count: number;
    label: string;
    /** An admin line's parts, and the community's Decisions switch. */
    queue?: AdminQueueCount[];
    decisions?: boolean;
    /**
     * A group line's first group, or the person a message line is from: the name and the new lines (named in the words
     * only while there is just the one). A person with no name is sent none.
     */
    name?: string;
    lines?: number;
}

/** The line in the member's language, or null where the answer carries nothing to word it from. */
export function nodeNeedsWords(item: NodeNeedsLine): string | null {
    switch (item.kind) {
        case 'admin': return item.queue?.length ? adminQueueWords(item.queue, { decisions: item.decisions }) : null;
        case 'knock': return capitalFirst(adminQueueItemWords({ kind: 'knocks', count: item.count, label: '' }));
        case 'ask': return capitalFirst(inviteAskNeedsLine(item.count));
        case 'learn': return knowledgeToCheckLine(item.count);
        case 'group': return item.name && item.lines ? newGroupLinesWords(item.count, { name: item.name, lines: item.lines }) : null;
        case 'message': {
            // `count` is people, `lines` their unread messages. The same words as the phone's own line for the chats it
            // holds (utils/needs-you.ts).
            if (!item.lines) return null;
            if (item.count > 1) return tn(item.count, 'Unread messages from {n} person', 'Unread messages from {n} people');
            const name = item.name || t('Someone');
            return item.lines === 1 ? t('Unread message from {name}', { name }) : tn(item.lines, '{n} unread message from {name}', '{n} unread messages from {name}', { name });
        }
        default: return null;
    }
}
