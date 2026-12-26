/**
 * What a chat message offers (message-actions.ts, slice CH6), against the hand-written table both apps' screens are held to
 * (message-actions-vectors.ts): chat x role x author x state, every cell. Then the edges a cell can't name: the window's own
 * last moment, metadata as the JSON text a node sends, a viewer with no key.
 */
import { describe, expect, it } from 'vitest';
import {
    MESSAGE_EDIT_WINDOW_MS, canDeleteMessage, canEditMessage, canReportMessage, hasAnyAction, isEditClosed, isTombstone, messageActions,
    type ActionMessage, type ChatKind, type ChatViewer,
} from '../message-actions.js';
import { ACTION_ROLES, ACTION_STATES, CELL_ME, CELL_THEM, messageActionCells, offered } from '../message-actions-vectors.js';

const NOW = Date.parse('2026-12-27T09:00:00.000Z');
const cells = messageActionCells(NOW);

describe('every cell: chat x role x author x state', () => {
    it('is the whole table: 16 roles, my 13 states and 11 of theirs, each once', () => {
        expect(Object.keys(ACTION_ROLES)).toHaveLength(16);
        expect(Object.keys(ACTION_STATES)).toHaveLength(13);
        expect(cells).toHaveLength(16 * (13 + 11));
        expect(new Set(cells.map((c) => c.name)).size).toBe(cells.length);
        expect(new Set(cells.map((c) => c.viewer.kind))).toEqual(new Set<ChatKind>(['dm', 'group', 'enterprise', 'event']));
    });

    it.each(cells.map((c) => [c.name, c] as const))('%s', (_name, cell) => {
        const actions = messageActions(cell.message, cell.viewer);
        expect(offered(actions)).toEqual(cell.offers);
        // editClosed alone opens no menu: it only says why Edit isn't there.
        expect(hasAnyAction(actions)).toBe(cell.offers.some((a) => a !== 'editClosed'));
    });
});

describe('the table itself, read for power over a message', () => {
    it('Edit and Delete are only ever on my own line, and never where the node refuses them', () => {
        for (const c of cells) {
            if (!c.offers.some((a) => a === 'edit' || a === 'editClosed' || a === 'delete')) continue;
            expect(c.author, c.name).toBe('me');
            expect(['dm', 'group'], c.name).toContain(c.viewer.kind);
            expect(c.viewer.canPost, c.name).toBe(true);
        }
    });

    it("Remove is only a moderator's, never in a DM, and on their own line only where they have no Delete", () => {
        for (const c of cells) {
            if (!c.offers.includes('remove')) continue;
            expect(c.viewer.isModerator, c.name).toBe(true);
            expect(c.viewer.kind, c.name).not.toBe('dm');
            expect(c.offers, c.name).not.toContain('delete');
            if (c.author === 'me') expect(['event', 'enterprise'], c.name).toContain(c.viewer.kind);
        }
    });

    it('Reply and React are only where I may write, and in no request; Report only on someone else\'s line, and in no request', () => {
        for (const c of cells) {
            if (c.offers.includes('reply') || c.offers.includes('react')) expect(c.viewer.canPost && !c.viewer.inRequest, c.name).toBe(true);
            if (c.offers.includes('report')) expect(c.author === 'them' && c.viewer.reportsLines === true && !c.viewer.inRequest, c.name).toBe(true);
        }
    });
});

describe('the edges', () => {
    const line = (over: Partial<ActionMessage> = {}): ActionMessage => ({ type: 'text', senderId: CELL_ME, text: 'Bring the ladder', rawTimestamp: new Date(NOW - 60_000).toISOString(), ...over });
    const viewer = (over: Partial<ChatViewer> = {}): ChatViewer => ({ kind: 'dm', myPubkey: CELL_ME, canPost: true, reportsLines: true, now: NOW, ...over });
    const sentAgo = (ms: number) => line({ rawTimestamp: new Date(NOW - ms).toISOString() });

    it("the window's last moment is still inside it; one millisecond on, Edit is closed and says so", () => {
        expect(MESSAGE_EDIT_WINDOW_MS).toBe(15 * 60 * 1000);
        expect(canEditMessage(sentAgo(MESSAGE_EDIT_WINDOW_MS), viewer())).toBe(true);
        expect(isEditClosed(sentAgo(MESSAGE_EDIT_WINDOW_MS), viewer())).toBe(false);
        expect(canEditMessage(sentAgo(MESSAGE_EDIT_WINDOW_MS + 1), viewer())).toBe(false);
        expect(isEditClosed(sentAgo(MESSAGE_EDIT_WINDOW_MS + 1), viewer())).toBe(true);
    });

    it("reads a removal from metadata as an object or as the node's JSON text, and never throws on other text", () => {
        expect(isTombstone({ type: 'text', metadata: { removed: true } })).toBe(true);
        expect(isTombstone({ type: 'text', metadata: '{"removed":true}' })).toBe(true);
        for (const metadata of ['{"removed":"yes"}', '{"replyToId":"a"}', 'removed', '', 'null', '[]', null, undefined, 7]) {
            expect(isTombstone({ type: 'text', metadata }), String(metadata)).toBe(false);
        }
        expect(offered(messageActions(line({ metadata: '{"removed":true}' }), viewer({ kind: 'group', isModerator: true })))).toEqual([]);
    });

    it('with no key of my own, nothing is mine and nothing is reported', () => {
        for (const myPubkey of [null, undefined, '']) {
            const nobody = viewer({ myPubkey });
            expect(canEditMessage(line({ senderId: '' }), nobody)).toBe(false);
            expect(canDeleteMessage(line({ senderId: '' }), nobody)).toBe(false);
            expect(canReportMessage(line({ senderId: CELL_THEM }), nobody)).toBe(false);
        }
    });

    it('no message, or one of only spaces: nothing, or nothing to copy', () => {
        expect(hasAnyAction(messageActions(null, viewer()))).toBe(false);
        expect(hasAnyAction(messageActions(undefined, viewer()))).toBe(false);
        expect(messageActions(line({ text: '   ' }), viewer()).copy).toBeUndefined();
    });
});
