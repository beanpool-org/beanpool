import { render, screen, fireEvent, waitFor, createEvent, act, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventChat, decodeEventChatText } from './EventChat';
import { EventDetail } from './EventCard';
import * as api from '../lib/api';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { indexedDbGroupLockStore, resetGroupChatLockStoreForTest } from '../lib/group-chat-lock-store';
import { forgetGroupKeys } from '../lib/group-chat-keys';
import { GROUP_HOLD_EVENT_TEXT, GROUP_HOLD_UNREAD_TEXT } from '../lib/group-hold';
import { installFoldLayout, removeFoldLayout } from '../chat-fold-layout.test-support';
import { messageOffers, openMessageMenu, pressInMessageMenu } from '../message-menu.test-support';

vi.mock('../lib/api', async () => {
    const actual = await vi.importActual('../lib/api');
    return {
        ...actual,
        getEventChat: vi.fn(),
        postEventChatMessage: vi.fn(),
        removeEventChatMessage: vi.fn(),
        rsvpEvent: vi.fn(),
        removeMarketplacePost: vi.fn(),
    };
});

const identity: any = { publicKey: 'me-pk', privateKey: 'priv', callsign: 'Me' };

// A browser's own storage: the record of group chats held locked here reads (lib/group-hold.ts). Each send asks it.
beforeEach(() => {
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetGroupChatLockStoreForTest();
    forgetGroupKeys();
});
afterEach(() => { vi.unstubAllGlobals(); });
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s)));

function message(over: Partial<api.EventThreadMessage> = {}): api.EventThreadMessage {
    return {
        id: 'm1', conversationId: 'ev-1', authorPubkey: 'goer-pk', authorCallsign: 'Goer',
        authorAvatar: null, ciphertext: b64('Bringing a thermos'), nonce: 'plaintext-v1',
        type: 'text', timestamp: new Date(2030, 8, 27, 10, 0).toISOString(), ...over,
    } as api.EventThreadMessage;
}

function view(over: Partial<api.EventThreadView> = {}): api.EventThreadView {
    return {
        conversation: { id: 'ev-1', type: 'event_thread', name: 'Working bee', participants: [], createdBy: 'host-pk', createdAt: '' } as any,
        messages: [message()],
        readOnly: false,
        readOnlyReason: null,
        canPost: true,
        isHost: false,
        title: 'Working bee',
        eventEndAt: new Date(2030, 8, 28, 12, 0).toISOString(),
        eventState: 'scheduled',
        privateNote: null,
        notice: "Visible to the host, everyone going, and this node's operator.",
        ...over,
    };
}

/** The floor the design holds to: a 320px-wide screen at 130% text. */
function renderAt320(ui: React.ReactElement) {
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true, writable: true });
    document.documentElement.style.fontSize = '130%';
    return render(<div style={{ width: 320 }}>{ui}</div>);
}

describe('EventChat (docs/events-on-the-map.md §2.2, §3)', () => {
    beforeEach(() => {
        vi.mocked(api.getEventChat).mockReset();
        vi.mocked(api.postEventChatMessage).mockReset();
        vi.mocked(api.removeEventChatMessage).mockReset();
        window.confirm = () => true;
    });
    afterEach(() => { document.documentElement.style.fontSize = ''; });

    it('reads node-readable plaintext-v1 and shows the message with its author', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect(await screen.findByText('Bringing a thermos')).toBeTruthy();
        expect(screen.getByText('Goer')).toBeTruthy();
        expect(decodeEventChatText(b64('hello'), 'text')).toBe('hello');
    });

    it('pins the private note above the messages and never as a message', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view({ privateNote: 'Gate code 1234' }));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        const note = await screen.findByTestId('event-chat-pinned-note');
        expect(note.textContent).toContain('Gate code 1234');
        // Pinned means it does not scroll with the list: it is a sibling of the scroller, outside it.
        expect(note.className).toMatch(/flex-shrink-0/);
        expect(note.querySelector('li')).toBeNull();
        expect(screen.getAllByRole('listitem').length).toBe(1);
    });

    it('carries the one line that says the node can read this chat', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect((await screen.findByTestId('event-chat-notice')).textContent)
            .toBe("Visible to the host, everyone going, and this node's operator.");
    });

    it('sends a message and reloads the chat', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        vi.mocked(api.postEventChatMessage).mockResolvedValue({ success: true, message: message({ id: 'm2' }) });
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        const box = await screen.findByLabelText('Message everyone going');
        fireEvent.change(box, { target: { value: '  See you there  ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));
        await waitFor(() => expect(api.postEventChatMessage).toHaveBeenCalledWith('ev-1', 'See you there'));
        await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe(''));
        expect(vi.mocked(api.getEventChat).mock.calls.length).toBeGreaterThan(1);
    });

    it('holds the composer to 2000 characters, the same cap the node applies', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        const box = await screen.findByLabelText('Message everyone going') as HTMLTextAreaElement;
        expect(box.maxLength).toBe(2000);
        fireEvent.change(box, { target: { value: 'x'.repeat(2500) } });
        expect(box.value.length).toBe(2000);
    });

    it('goes read-only when the event has ended: the banner says so and the composer is gone', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view({
            readOnly: true, canPost: false, readOnlyReason: 'This event has ended. The chat is read-only.',
        }));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect((await screen.findByTestId('event-chat-readonly')).textContent)
            .toBe('This event has ended. The chat is read-only.');
        expect(screen.queryByLabelText('Message everyone going')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
    });

    it('says the event was cancelled when that is why it is read-only', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view({
            readOnly: true, canPost: false, eventState: 'cancelled',
            readOnlyReason: 'This event was cancelled. The chat is read-only.',
        }));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect((await screen.findByTestId('event-chat-readonly')).textContent)
            .toBe('This event was cancelled. The chat is read-only.');
    });

    it('offers Remove to the host only, and shows a removed message as removed', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        const { unmount } = renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect(messageOffers(await screen.findByText('Bringing a thermos'))).toEqual(['copy']);
        unmount();

        vi.mocked(api.getEventChat).mockResolvedValue(view({ isHost: true }));
        vi.mocked(api.removeEventChatMessage).mockResolvedValue({ success: true, message: message({ type: 'removed' }) });
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        await pressInMessageMenu(await screen.findByText('Bringing a thermos'), 'remove');
        await waitFor(() => expect(api.removeEventChatMessage).toHaveBeenCalledWith('ev-1', 'm1'));
        expect(decodeEventChatText(b64('anything'), 'removed')).toBe('removed by the host');
    });

    it('reads a line whose author deleted their account as their own delete, not the host\'s removal', async () => {
        const gone = JSON.stringify({ removed: true, removedBy: 'goer-key', accountDeleted: true });
        expect(decodeEventChatText(b64('This message was deleted'), 'removed', gone)).toBe('This message was deleted');
        expect(decodeEventChatText(b64('anything'), 'removed', JSON.stringify({ removed: true, removedBy: 'host-key' }))).toBe('removed by the host');
        expect(decodeEventChatText(b64('anything'), 'removed', 'not json')).toBe('removed by the host');
        vi.mocked(api.getEventChat).mockResolvedValue(view({ messages: [message({ type: 'removed', metadata: gone })] }));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect(await screen.findByText('This message was deleted')).toBeTruthy();
        expect(screen.queryByText('removed by the host')).toBeNull();
    });

    it('says why when the node refuses the chat, rather than showing an empty room', async () => {
        vi.mocked(api.getEventChat).mockRejectedValue(new Error('Only the host and people going can open this event chat'));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect((await screen.findByTestId('event-chat-error')).textContent)
            .toBe('Only the host and people going can open this event chat');
    });

    it('keeps every control at 48px and the header truncating at 320px', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view({ isHost: true, title: 'Working bee at the hall — bring gloves and a long-handled shovel' }));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} onBack={() => {}} />);
        const title = await screen.findByText(/Working bee at the hall/);
        expect(title.className).toMatch(/truncate/);
        for (const name of ['Back to chats', 'Send']) {
            expect(screen.getByRole('button', { name }).className).toMatch(/min-h-\[48px\]/);
        }
        const menu = openMessageMenu(screen.getByText('Bringing a thermos'));
        for (const row of ['message-menu-copy', 'message-menu-remove']) expect(within(menu).getByTestId(row).className).toMatch(/min-h-\[48px\]/);
        expect((screen.getByLabelText('Message everyone going') as HTMLElement).className).toMatch(/min-h-\[48px\]/);
    });
});

describe('EventDetail chat entry (docs/events-on-the-map.md §3)', () => {
    const baseEvent: any = {
        id: 'ev-1', type: 'event', title: 'Working bee', description: '', credits: 0, priceType: 'fixed',
        authorPublicKey: 'host-pk', authorCallsign: 'Hazel', createdAt: new Date().toISOString(),
        active: true, status: 'active', lat: -28.55, lng: 153.5,
        eventStartAt: new Date(Date.now() + 86400000).toISOString(),
        eventEndAt: new Date(Date.now() + 90000000).toISOString(),
        eventState: 'scheduled', goingCount: 7, interestedCount: 3, myRsvp: 'going',
    };

    it('offers the chat to someone going, labelled plainly — no number that reads as unread messages (B3)', () => {
        const onOpenChat = vi.fn();
        render(<EventDetail post={baseEvent} identity={identity} onOpenChat={onOpenChat} />);
        const btn = screen.getByTestId('event-open-chat');
        expect(btn.textContent).toBe('💬Chat with people going'); // the icon and the words in elements of their own, a gap between
        expect(btn.textContent).not.toMatch(/\d/);
        fireEvent.click(btn);
        expect(onOpenChat).toHaveBeenCalledWith(baseEvent);
    });

    it('offers it to the host, who need not have RSVPd', () => {
        render(<EventDetail post={{ ...baseEvent, myRsvp: null, eventRsvps: [] }} identity={identity} onOpenChat={vi.fn()} />);
        expect(screen.getByTestId('event-open-chat')).toBeTruthy();
    });

    it('does not offer it to someone who is only Interested, or to nobody', () => {
        const { unmount } = render(<EventDetail post={{ ...baseEvent, myRsvp: 'interested' }} identity={identity} onOpenChat={vi.fn()} />);
        expect(screen.queryByTestId('event-open-chat')).toBeNull();
        unmount();
        render(<EventDetail post={{ ...baseEvent, myRsvp: null }} identity={identity} onOpenChat={vi.fn()} />);
        expect(screen.queryByTestId('event-open-chat')).toBeNull();
    });
});

describe('EventChat: the way back to the event (A4)', () => {
    it('carries View event in its ⋮ menu, and its name opens it, so a cancelled or ended event can still be opened', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view({
            readOnly: true, canPost: false, eventState: 'cancelled',
            readOnlyReason: 'This event was cancelled. The chat is read-only.',
        }));
        const onOpenEvent = vi.fn();
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} onOpenEvent={onOpenEvent} />);
        await screen.findByTestId('event-chat-readonly');
        fireEvent.click(screen.getByTestId('event-chat-menu-toggle'));
        const btn = screen.getByTestId('event-chat-open-event');
        expect(btn.textContent).toBe('View event');
        expect(btn.className).toMatch(/min-h-\[48px\]/);
        fireEvent.click(btn);
        expect(onOpenEvent).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByTestId('event-chat-owner'));
        expect(onOpenEvent).toHaveBeenCalledTimes(2);
    });
});

// The community's server reads an event's chat by design, so it takes no photo (DESIGN-group-chat-photos-fable.md §4).
describe('EventChat: an event chat carries no photos', () => {
    function pictureClipboard() {
        const file = new File([new Uint8Array(1)], 'screenshot.png', { type: 'image/png' });
        return {
            files: [file],
            items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
            types: ['Files'],
        };
    }

    beforeEach(() => {
        vi.mocked(api.getEventChat).mockReset();
        vi.mocked(api.postEventChatMessage).mockReset();
        vi.mocked(api.getEventChat).mockResolvedValue(view() as any);
    });

    it('a pasted picture says so in one line and posts nothing', async () => {
        render(<EventChat postId="ev-1" identity={identity} />);
        const composer = await screen.findByLabelText('Message everyone going');

        fireEvent.paste(composer, { clipboardData: pictureClipboard() });

        expect(await screen.findByTestId('event-chat-image-notice'))
            .toHaveTextContent("Photos can't be sent in this chat: the community's server can read it.");
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
    });

    it('a dropped picture does the same', async () => {
        render(<EventChat postId="ev-1" identity={identity} />);
        const composer = await screen.findByLabelText('Message everyone going');

        fireEvent.drop(composer, { dataTransfer: pictureClipboard() });

        expect(await screen.findByTestId('event-chat-image-notice'))
            .toHaveTextContent("Photos can't be sent in this chat: the community's server can read it.");
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
    });

    it('a dropped file that is not a picture is swallowed, not opened by the browser', async () => {
        render(<EventChat postId="ev-1" identity={identity} />);
        const composer = await screen.findByLabelText('Message everyone going');
        const pdf = new File([new Uint8Array(1)], 'minutes.pdf', { type: 'application/pdf' });

        // onDragOver took this drop, so onDrop owes it a preventDefault —
        // otherwise the browser navigates the tab to the file and the event,
        // the chat and the unsent draft all go with it.
        const drop = createEvent.drop(composer, {
            dataTransfer: {
                files: [pdf],
                items: [{ kind: 'file', type: 'application/pdf', getAsFile: () => pdf }],
                types: ['Files'],
            },
        });
        fireEvent(composer, drop);

        expect(drop.defaultPrevented).toBe(true);
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
    });

    it('a text-only drop is left to the composer: nothing is prevented', async () => {
        render(<EventChat postId="ev-1" identity={identity} />);
        const composer = await screen.findByLabelText('Message everyone going');

        const drop = createEvent.drop(composer, {
            dataTransfer: { files: [], items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }], types: ['text/plain'] },
        });
        fireEvent(composer, drop);

        expect(drop.defaultPrevented).toBe(false);
        expect(screen.queryByTestId('event-chat-image-notice')).not.toBeInTheDocument();
    });

    it('a text-only paste is left alone', async () => {
        render(<EventChat postId="ev-1" identity={identity} />);
        const composer = await screen.findByLabelText('Message everyone going');

        fireEvent.paste(composer, {
            clipboardData: { files: [], items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }], types: ['text/plain'] },
        });

        expect(screen.queryByTestId('event-chat-image-notice')).not.toBeInTheDocument();
    });
});

describe('EventChat: the keyboard sends, not only the mouse', () => {
    beforeEach(() => {
        vi.mocked(api.getEventChat).mockReset();
        vi.mocked(api.postEventChatMessage).mockReset();
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        vi.mocked(api.postEventChatMessage).mockResolvedValue({ success: true, message: message({ id: 'm2' }) });
    });

    async function composer() {
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        return await screen.findByLabelText('Message everyone going') as HTMLTextAreaElement;
    }

    it('Enter sends the message, once, without touching the Send button', async () => {
        const box = await composer();
        fireEvent.change(box, { target: { value: '  See you there  ' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        await waitFor(() => expect(api.postEventChatMessage).toHaveBeenCalledWith('ev-1', 'See you there'));
        expect(vi.mocked(api.postEventChatMessage).mock.calls.length).toBe(1);
        await waitFor(() => expect(box.value).toBe(''));
    });

    it('Shift+Enter is a newline, not a send', async () => {
        const box = await composer();
        fireEvent.change(box, { target: { value: 'first line' } });
        fireEvent.keyDown(box, { key: 'Enter', shiftKey: true });
        await Promise.resolve();
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
        // The draft is still the person's to finish.
        expect(box.value).toBe('first line');
    });

    it('Enter while an input method is composing never sends: it is picking characters', async () => {
        const box = await composer();
        fireEvent.change(box, { target: { value: 'にほんご' } });
        fireEvent.keyDown(box, { key: 'Enter', isComposing: true });
        // Safari and older browsers say the same thing with keyCode 229.
        fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 });
        await Promise.resolve();
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
        expect(box.value).toBe('にほんご');
    });

    it('Enter on an empty draft sends nothing', async () => {
        const box = await composer();
        fireEvent.keyDown(box, { key: 'Enter' });
        fireEvent.change(box, { target: { value: '   ' } });
        fireEvent.keyDown(box, { key: 'Enter' });
        await Promise.resolve();
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
    });
});

describe('EventChat: the no-photos line does not stay pinned', () => {
    function pictureClipboard() {
        const file = new File([new Uint8Array(1)], 'screenshot.png', { type: 'image/png' });
        return {
            files: [file],
            items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
            types: ['Files'],
        };
    }

    beforeEach(() => {
        vi.mocked(api.getEventChat).mockReset();
        vi.mocked(api.postEventChatMessage).mockReset();
        vi.mocked(api.getEventChat).mockResolvedValue(view() as any);
        vi.mocked(api.postEventChatMessage).mockResolvedValue({} as any);
    });

    async function pasteAPicture() {
        const composer = await screen.findByLabelText('Message everyone going');
        fireEvent.paste(composer, { clipboardData: pictureClipboard() });
        expect(await screen.findByTestId('event-chat-image-notice'))
            .toHaveTextContent("Photos can't be sent in this chat: the community's server can read it.");
        return composer;
    }

    it('the person can dismiss it', async () => {
        render(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        await pasteAPicture();

        const dismiss = screen.getByLabelText('Dismiss');
        expect(dismiss.className).toMatch(/min-h-\[48px\]/);
        fireEvent.click(dismiss);

        await waitFor(() => expect(screen.queryByTestId('event-chat-image-notice')).not.toBeInTheDocument());
    });

    it('sending a message clears it', async () => {
        render(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        const composer = await pasteAPicture();

        fireEvent.change(composer, { target: { value: 'Bringing a thermos' } });
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));

        await waitFor(() => expect(api.postEventChatMessage).toHaveBeenCalledWith('ev-1', 'Bringing a thermos'));
        await waitFor(() => expect(screen.queryByTestId('event-chat-image-notice')).not.toBeInTheDocument());
    });

    it('a failed send leaves it alone', async () => {
        vi.mocked(api.postEventChatMessage).mockRejectedValue(new Error('Node said no.'));
        render(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        const composer = await pasteAPicture();

        fireEvent.change(composer, { target: { value: 'Bringing a thermos' } });
        fireEvent.click(screen.getByRole('button', { name: 'Send' }));

        expect(await screen.findByText('Node said no.')).toBeInTheDocument();
        expect(screen.getByTestId('event-chat-image-notice'))
            .toHaveTextContent("Photos can't be sent in this chat: the community's server can read it.");
    });

    it('moving to another event drops it', async () => {
        const { rerender } = render(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        await pasteAPicture();

        rerender(<EventChat postId="ev-2" identity={identity} refreshMs={0} />);

        await waitFor(() => expect(screen.queryByTestId('event-chat-image-notice')).not.toBeInTheDocument());
    });
});

/**
 * The poll stops while nobody is looking.
 *
 * An event chat left open in a background tab used to keep pulling a page of messages every twelve seconds
 * for as long as the browser stayed open — the one poller in this app that ignored `document.hidden`. Most of
 * our members pay for that data on an old phone.
 */
describe('EventChat: the refresh pauses while the tab is hidden', () => {
    const REFRESH = 12000;
    let hidden = false;

    beforeEach(() => {
        vi.mocked(api.getEventChat).mockReset();
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        hidden = false;
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
        delete (document as any).hidden;
    });

    /** What the browser does when the tab goes behind another, or the phone locks. */
    const setHidden = async (next: boolean) => {
        hidden = next;
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    };

    /** Advance the clock and let every load this fired settle, so React never updates outside act(). */
    const tick = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

    const open = async () => {
        const rendered = render(<EventChat postId="ev-1" identity={identity} refreshMs={REFRESH} />);
        await act(async () => { });
        return rendered;
    };

    it('keeps refreshing while the tab is visible', async () => {
        await open();
        expect(api.getEventChat).toHaveBeenCalledTimes(1);

        await tick(REFRESH * 2);
        expect(api.getEventChat).toHaveBeenCalledTimes(3);
    });

    it('asks the node for nothing while the tab is hidden', async () => {
        await open();
        vi.mocked(api.getEventChat).mockClear();

        await setHidden(true);
        await tick(REFRESH * 10);
        expect(api.getEventChat).not.toHaveBeenCalled();
    });

    it('loads once, straight away, when the tab comes back', async () => {
        await open();
        await setHidden(true);
        await tick(REFRESH * 5);
        vi.mocked(api.getEventChat).mockClear();

        await setHidden(false);
        expect(api.getEventChat).toHaveBeenCalledTimes(1);

        // One load, not a backlog of the ticks that were skipped while it was hidden.
        await tick(REFRESH - 1);
        expect(api.getEventChat).toHaveBeenCalledTimes(1);

        await tick(1);
        expect(api.getEventChat).toHaveBeenCalledTimes(2);
    });

    it('stops for good when the chat is closed', async () => {
        const { unmount } = await open();
        vi.mocked(api.getEventChat).mockClear();

        unmount();
        await tick(REFRESH * 10);
        expect(api.getEventChat).not.toHaveBeenCalled();
    });
});

describe('EventChat: a group held locked here never leaves readable by this screen (review of #1816, findings 2 and 3)', () => {
    beforeEach(() => {
        vi.mocked(api.getEventChat).mockReset();
        vi.mocked(api.postEventChatMessage).mockReset();
        vi.mocked(api.getEventChat).mockResolvedValue(view());
        vi.mocked(api.postEventChatMessage).mockResolvedValue({ success: true, message: message({ id: 'm2' }) });
    });

    async function trySend(text: string) {
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        const box = await screen.findByLabelText('Message everyone going');
        fireEvent.change(box, { target: { value: text } });
        await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Send' })); });
        return box as HTMLTextAreaElement;
    }

    it('the id is a group this browser holds locked: nothing is posted, the words stay, and it says why', async () => {
        await indexedDbGroupLockStore.markLocked(`${identity.publicKey}/ev-1`);
        const box = await trySend('the gate code is 4321');
        expect(await screen.findByText(GROUP_HOLD_EVENT_TEXT)).toBeTruthy();
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
        expect(box.value).toBe('the gate code is 4321');
    });

    it('the record of locked groups can\'t be read: nothing is posted', async () => {
        vi.stubGlobal('indexedDB', undefined);
        resetGroupChatLockStoreForTest();
        await trySend('words while the store is down');
        expect(await screen.findByText(GROUP_HOLD_UNREAD_TEXT)).toBeTruthy();
        expect(api.postEventChatMessage).not.toHaveBeenCalled();
    });

    it('an event that was never a held group posts as before', async () => {
        await indexedDbGroupLockStore.markLocked(`${identity.publicKey}/another-group`);
        await trySend('See you there');
        await waitFor(() => expect(api.postEventChatMessage).toHaveBeenCalledWith('ev-1', 'See you there'));
    });
});

describe('EventChat: a long message folds with …more, as in every chat', () => {
    beforeEach(() => {
        installFoldLayout();
        vi.mocked(api.getEventChat).mockReset();
    });
    afterEach(removeFoldLayout);

    const fortyLines = Array.from({ length: 40 }, (_, i) => `Job ${i + 1} for the working bee`).join('\n');

    it('a 40-line message folds, opens in place and folds again; a 3-line one never shows the control', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view({
            messages: [
                message({ id: 'long', ciphertext: b64(fortyLines) }),
                message({ id: 'short', ciphertext: b64('Gloves\nSpades\nBarrow') }),
            ],
        }));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        const folded = await screen.findByTestId('chat-text');
        expect(folded.dataset.fold).toBe('folded');
        expect(screen.getAllByTestId('chat-fold-toggle')).toHaveLength(1);

        fireEvent.click(screen.getByRole('button', { name: '…more' }));
        expect(screen.getByTestId('chat-text').dataset.fold).toBe('open');
        expect(screen.getByTestId('chat-text').textContent).toBe(fortyLines);

        fireEvent.click(screen.getByRole('button', { name: 'less' }));
        expect(screen.getByTestId('chat-text').dataset.fold).toBe('folded');
    });

    it('a removed line is never folded', async () => {
        vi.mocked(api.getEventChat).mockResolvedValue(view({ messages: [message({ type: 'removed', ciphertext: b64(fortyLines) })] }));
        renderAt320(<EventChat postId="ev-1" identity={identity} refreshMs={0} />);
        expect(await screen.findByText('removed by the host')).toBeTruthy();
        expect(screen.queryByTestId('chat-fold-toggle')).toBeNull();
    });
});
