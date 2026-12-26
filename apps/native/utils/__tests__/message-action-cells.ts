/**
 * Tests only: core's one table of what a chat message offers (@beanpool/core/message-actions-vectors), run against the
 * phone's own screens (slice CH6). A screen hands each bubble it draws the actions on offer (ChatMessageRow's `actions`):
 * `recordingRow` keeps what was handed, and the row still draws them for real. What the row draws from them is
 * chat-line-menu-render.test.ts's and chat-message-actions-render.test.ts's.
 */
import { createElement } from 'react';
import { messageActionCells, offered, type ActionCell, type ActionName, type ActionRoleKey } from '@beanpool/core/message-actions-vectors';
import type { MessageActions } from '@beanpool/core';

/** What a screen handed each line it drew as a bubble, by the line's id. A line drawn any other way has nothing to press. */
export const handed = new Map<string, MessageActions>();
export function recordingRow(real: Record<string, any>): Record<string, any> {
    return {
        ...real,
        ChatMessageRow: (p: any) => {
            handed.set(String(p.item.id), p.actions);
            return createElement(real.ChatMessageRow, p);
        },
    };
}

/** A role's cells a screen can be shown, each with its line's id: only a sealed chat (the ones that report a line) shows a line as nobody's. */
export function cellsOf(role: ActionRoleKey, keep: (c: ActionCell) => boolean = () => true): { cell: ActionCell; id: string }[] {
    return messageActionCells(Date.now())
        .filter((c) => c.role === role && !(c.state === 'nobodys' && !c.viewer.reportsLines) && keep(c))
        .map((cell, i) => ({ cell, id: `${role}-${i}` }));
}

/** Who removed a line, told apart so that two removed lines in a row stay two rows (core removed-line-runs). */
export const removalOf = (cell: ActionCell, author: string): Record<string, unknown> | null =>
    (cell.message.metadata ? { ...(cell.message.metadata as object), removedBy: cell.state === 'deleted' ? author : 'another-key' } : null);

/** What the screen offered on each line beside what the table says, by the cell's name. */
export function offersBeside(lines: { cell: ActionCell; id: string }[], from: (id: string) => MessageActions | undefined = (id) => handed.get(id)) {
    const got: Record<string, ActionName[]> = {};
    const want: Record<string, readonly ActionName[]> = {};
    for (const { cell, id } of lines) {
        const actions = from(id);
        got[cell.name] = actions ? offered(actions) : [];
        want[cell.name] = cell.offers;
    }
    return { got, want };
}
