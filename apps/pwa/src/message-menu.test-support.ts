/** For the chat tests: a message's menu on the web (components/ChatMessageMenu.tsx), opened, read and pressed as a member does. */
import { act, fireEvent, screen, within } from '@testing-library/react';
import type { ActionName } from '@beanpool/core/message-actions-vectors';

/** `line`: one message, by its row, its bubble or its words. Null: nothing opens a menu on it. */
export function messageArrow(line: HTMLElement): HTMLElement | null {
    const inside = [...line.querySelectorAll<HTMLElement>('[data-message-arrow]')];
    if (inside.length > 1) throw new Error(`${inside.length} messages in this, not one`);
    return inside[0] ?? line.closest('.bp-line')?.querySelector<HTMLElement>('[data-message-arrow]') ?? null;
}

export function openMessageMenu(line: HTMLElement): HTMLElement {
    const arrow = messageArrow(line);
    if (!arrow) throw new Error('this message has no menu');
    fireEvent.click(arrow);
    return screen.getByTestId('message-menu');
}

const rowId = (action: ActionName) => `message-menu-${action === 'editClosed' ? 'edit-closed' : action}`;
const ALL: ActionName[] = ['reply', 'copy', 'edit', 'editClosed', 'delete', 'remove', 'report'];

/**
 * What the message offers, top to bottom, its menu opened and closed again. No menu is nothing. Anything in the menu that is
 * neither its ✕, one of the seven reactions nor a known row fails, so a test that expects an action NOT to be there reads the
 * whole menu.
 */
export function messageOffers(line: HTMLElement): ActionName[] {
    if (!messageArrow(line)) return [];
    const menu = openMessageMenu(line);
    const offers = within(menu).getAllByRole('button').slice(1).reduce<ActionName[]>((got, b) => {
        const action: ActionName | undefined = b.closest('[data-testid="message-menu-reactions"]') ? 'react' : ALL.find((a) => b.dataset.testid === rowId(a));
        if (!action) throw new Error(`in the menu and not an action: ${b.outerHTML}`);
        return got.at(-1) === action ? got : [...got, action];
    }, []);
    const reactions = menu.querySelectorAll('[data-testid="message-menu-reactions"] button').length;
    if (reactions !== (offers.includes('react') ? 7 : 0)) throw new Error(`${reactions} reactions, not seven`);
    fireEvent.keyDown(window, { key: 'Escape' });
    if (screen.queryByTestId('message-menu')) throw new Error('Escape left the menu open');
    return offers;
}

/** Opens the menu and presses a row of it. */
export async function pressInMessageMenu(line: HTMLElement, action: ActionName): Promise<void> {
    const row = within(openMessageMenu(line)).getByTestId(rowId(action));
    await act(async () => { fireEvent.click(row); });
}

/** Opens the menu and presses one of the seven reactions. */
export async function reactInMessageMenu(line: HTMLElement, emoji: string): Promise<void> {
    const one = [...openMessageMenu(line).querySelectorAll('[data-testid="message-menu-reactions"] button')].find((b) => b.textContent === emoji);
    await act(async () => { fireEvent.click(one!); });
}
