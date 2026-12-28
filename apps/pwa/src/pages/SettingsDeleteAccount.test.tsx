/**
 * Settings → Delete my account (components/DeleteAccountPanel.tsx, in core's words, delete-account.ts), by the phone's rule (Marty, 2026-09-29;
 * lib/delete-here.ts): the node deletes the account at the community the web app talks to, and this browser's copy of
 * the key goes only when no other community it serves keeps it.
 *
 * - The web app talks to the node that served the page: that is the only community this copy serves, and the delete
 *   wipes it, as before.
 * - Pointed at another node (Advanced → Sovereign Node Connection), and the page's own node keeps the key (a member
 *   there, or it can't be asked): the web app goes back to it, and the key stays.
 * - Anything but the node's yes: nothing in the browser changes, and the member is told what is known (the table below).
 *
 * What came of it is said over the whole app, as App draws it (components/DeleteRunDialog.tsx): App.deleteRun.test.tsx has
 * every way out of this page while the delete is out.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from './SettingsPage';
import { openSettingsSection } from '../lib/settings-nav.test-support';
import { DeleteRunDialog } from '../components/DeleteRunDialog';
import * as api from '../lib/api';
import { resetDeleteRunForTest } from '../lib/delete-run';
import * as identityLib from '../lib/identity';

vi.mock('../lib/api', async () => {
    const actual = await vi.importActual('../lib/api');
    return {
        ...actual,
        getNotificationPreferences: vi.fn(async () => ({})),
        getMemberPreferences: vi.fn(async () => ({})),
        getMemberProfile: vi.fn(async () => ({})),
        getNodeStats: vi.fn(async () => null),
        getCommunityHealth: vi.fn(async () => ({})),
        getSignInRecovery: vi.fn(async () => null),
        purgeAccountApi: vi.fn(async () => ({ kind: 'deleted' })),
    };
});
vi.mock('../lib/identity', async () => {
    const actual = await vi.importActual('../lib/identity');
    // The membership probe reads the stored key to sign with (lib/api.ts fetchMembershipAt): none here, so it goes
    // unsigned, and the stub node below answers it all the same.
    // The delete asks whose account the store holds before it goes (lib/delete-here.ts accountHere): Kim's.
    return { ...actual, wipeIdentity: vi.fn(async () => 'same'), loadIdentity: vi.fn(async () => null), loadIdentityStrict: vi.fn(async () => ({ publicKey: 'me-pk' })) };
});

const WORDS = ['abandon', 'ability', 'able', 'about', 'above', 'absent', 'absorb', 'abstract', 'absurd', 'abuse', 'access', 'accident'];
const identity: any = { publicKey: 'me-pk', privateKey: 'priv', callsign: 'Kim', mnemonic: WORDS };
const CASTLEMAINE = 'https://castlemaine.beanpool.org';

/** The page's own node's answer about the key; every other request is refused. */
function pageNode(answer: 'member' | 'stranger' | 'down') {
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/community/membership/')) {
            asked.push(url);
            if (answer === 'down') throw new TypeError('Failed to fetch');
            return new Response(JSON.stringify(answer === 'member' ? { isMember: true } : { isMember: false, isRecovering: false }), { status: 200 });
        }
        return new Response('{}', { status: 404 });
    }));
    return asked;
}

const typeBox = () => screen.getByLabelText('Type your name, Kim, to delete your account');
const type = (value: string) => fireEvent.change(typeBox(), { target: { value } });
const stays = () => screen.getByTestId('delete-stays');
const purgeButton = () => screen.getByTestId('delete-button');
const LAST = 'This is your only community in this browser, so the app signs out too.';
/** Settings, with the delete's dialog over it, as App draws the two. */
const settings = (me: any) => (
    <>
        <SettingsPage identity={me} onIdentityUpdated={() => {}} onBack={() => {}} themePreference="system" onThemePreferenceChange={() => {}} />
        <DeleteRunDialog />
    </>
);
/** What came of it, once there is an answer: its title, then its lines. */
const answer = (title: string) => screen.findByRole('dialog', { name: title });
const said = (dialog: HTMLElement) => [...dialog.querySelectorAll('h2, p')].map((el) => el.textContent);
const pressable = (dialog: HTMLElement) => within(dialog).queryAllByRole('button').map((b) => b.textContent);
async function openDelete(me = identity) {
    render(settings(me));
    openSettingsSection('leaving');
    fireEvent.click(await screen.findByRole('button', { name: /Delete my account/ }));
    type('DELETE');
}

beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
    // The reload the page schedules after a delete never runs here, so the page's end is said.
    resetDeleteRunForTest();
    sessionStorage.clear();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.mocked(api.purgeAccountApi).mockReset().mockResolvedValue({ kind: 'deleted' });
    vi.mocked(identityLib.wipeIdentity).mockReset().mockResolvedValue('same');
});

describe('Settings: Delete my account', () => {
    it("talking to the page's own node: the delete there, then this browser's key goes, as before", async () => {
        const asked = pageNode('member');
        localStorage.setItem('beanpool-theme-mode', 'dark');
        await openDelete();

        // The panel first says it is checking, while the page asks: wait for its answer (it raced on CI, PR #1456).
        await waitFor(() => expect(stays()).toHaveTextContent(LAST));
        // The web app never reaches the key vault: it says where a copy the phone app put there is removed.
        expect(screen.getByTestId('delete-vault-copy')).toHaveTextContent(
            "If the phone app put a copy of your key in BeanPool's key vault, when you linked a sign-in there, deleting here doesn't remove it. Remove it in the phone app first: Settings → Your way back in → Where your account can be brought back from → Remove.");
        await act(async () => { fireEvent.click(purgeButton()); });

        expect(api.purgeAccountApi).toHaveBeenCalledTimes(1);
        expect(identityLib.wipeIdentity).toHaveBeenCalledTimes(1);
        expect(localStorage.getItem('beanpool-theme-mode')).toBeNull();
        const done = await answer('Account deleted');
        expect(said(done)).toEqual(['Account deleted', `Your account in ${window.location.host} is deleted.`]);
        // Nothing left to press, and no other community to ask.
        expect(pressable(done)).toEqual([]);
        expect(screen.queryByTestId('delete-button')).toBeNull();
        expect(asked).toEqual([]);
    });

    it("pointed at Castlemaine, and the page's own node still has Kim: the delete at Castlemaine; the key stays and the web app goes back", async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        localStorage.setItem('beanpool-theme-mode', 'dark');
        const asked = pageNode('member');
        await openDelete();

        const home = window.location.host;
        expect(await screen.findByText(`You stay signed in on this browser for ${home}. The app will open ${home}.`)).toBeInTheDocument();
        // The key stays: nothing to say about the vault, or about keeping the words.
        expect(screen.queryByTestId('delete-vault-copy')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Show my 12 words' })).toBeNull();
        await act(async () => { fireEvent.click(purgeButton()); });

        expect(api.purgeAccountApi).toHaveBeenCalledTimes(1);
        expect(identityLib.wipeIdentity).not.toHaveBeenCalled();
        expect(localStorage.getItem('bp_node_url')).toBeNull();
        expect(localStorage.getItem('beanpool-theme-mode')).toBe('dark');
        expect(await screen.findByText(`Your account in castlemaine.beanpool.org is deleted. You are still signed in for ${home}.`)).toBeInTheDocument();
        expect(asked).toEqual([`${window.location.origin}/api/community/membership/me-pk`]);
    });

    it("the page's own node can't be reached: it counts as still having Kim, so the key stays", async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        pageNode('down');
        await openDelete();

        expect(await screen.findByText(`${window.location.host} couldn't be reached, so it counts as one you are still in.`)).toBeInTheDocument();
        await act(async () => { fireEvent.click(purgeButton()); });

        expect(identityLib.wipeIdentity).not.toHaveBeenCalled();
        expect(localStorage.getItem('bp_node_url')).toBeNull();
    });

    it("the page's own node says Kim is no member: the last community, so the key goes", async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        pageNode('stranger');
        await openDelete();

        expect(await screen.findByText(LAST)).toBeInTheDocument();
        await act(async () => { fireEvent.click(purgeButton()); });

        expect(identityLib.wipeIdentity).toHaveBeenCalledTimes(1);
    });

    it('the button waits for the answer', async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));
        await openDelete();

        expect(stays()).toHaveTextContent('Checking your other communities in this browser…');
        expect(purgeButton()).toBeDisabled();
    });
});

/** Every answer but a yes: what the panel shows. What it keeps is the same for each: everything. */
const NOTHING = 'Nothing in this browser changed.';
const TRY_AGAIN = 'Try again. If it was deleted, that finishes it in this browser.';
const HERE = 'castlemaine.beanpool.org';
const NOT_A_YES: [string, () => Promise<any>, string[]][] = [
    ['a deal under way', async () => ({ kind: 'refused', reason: 'You have a deal under way.' }), ['Not deleted', 'You have a deal under way.', NOTHING]],
    ['the only owner', async () => ({ kind: 'refused', reason: "You are this community's only owner. Make someone else an owner first." }),
        ['Not deleted', "You are this community's only owner. Make someone else an owner first.", NOTHING]],
    // PR #1303 4128110186: only the node's { ok: true } is a delete.
    ['an answer it can\'t read', async () => ({ kind: 'unreadable' }),
        ['No clear answer', `We couldn't read the answer from ${HERE}, so we can't tell whether your account there was deleted.`, NOTHING, TRY_AGAIN]],
    ['a request that failed on the way', async () => { throw new TypeError('Failed to fetch'); },
        ['No clear answer', `${HERE} didn't answer, so we can't tell whether your account there was deleted.`, NOTHING, TRY_AGAIN]],
];

describe("anything but the community's yes: the member is told what is known, and this browser keeps everything", () => {
    /** The answer is read and put away: nothing here changed. */
    function expectAllKept() {
        expect(document.body.textContent).not.toMatch(/is deleted\./);
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(identityLib.wipeIdentity).not.toHaveBeenCalled();
        expect(localStorage.getItem('bp_node_url')).toBe(CASTLEMAINE);
        expect(localStorage.getItem('beanpool-theme-mode')).toBe('dark');
        // Still there to try again, the name still typed.
        expect(typeBox()).toHaveValue('DELETE');
        expect(purgeButton()).toBeEnabled();
        expect(purgeButton()).toHaveTextContent('Delete my account');
    }
    // At the last community (the key would go) and with another (it would stay).
    for (const other of ['stranger', 'member'] as const) {
        it.each(NOT_A_YES)(`%s (the page's own community: ${other})`, async (_name, communitySays, lines) => {
            localStorage.setItem('bp_node_url', CASTLEMAINE);
            localStorage.setItem('beanpool-theme-mode', 'dark');
            pageNode(other);
            vi.mocked(api.purgeAccountApi).mockImplementation(communitySays);
            await openDelete();
            await waitFor(() => expect(purgeButton()).toBeEnabled());
            await act(async () => { fireEvent.click(purgeButton()); });
            const told = await answer(lines[0]);
            expect(said(told)).toEqual(lines);
            // Only where it can't tell is there something to ask again.
            expect(pressable(told)).toEqual(lines[0] === 'No clear answer' ? ['Try again', 'Close'] : ['Close']);
            expectAllKept();
            // A retry the community says yes to finishes it.
            vi.mocked(api.purgeAccountApi).mockImplementation(async () => ({ kind: 'deleted' }));
            await act(async () => { fireEvent.click(purgeButton()); });
            expect(said(await answer('Account deleted'))[1]).toContain(`Your account in ${HERE} is deleted.`);
        });
    }

    // PR #1303 4128119830: a node that never answers.
    it('the community never answers: after 20 seconds the web app stops waiting, changes nothing, and says it can\'t tell', async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        localStorage.setItem('beanpool-theme-mode', 'dark');
        pageNode('stranger');
        vi.mocked(api.purgeAccountApi).mockImplementation((_me, signal?: AbortSignal) => new Promise((_resolve, reject) => {
            signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }));
        await openDelete();
        await screen.findByText(LAST);
        await act(async () => { fireEvent.click(purgeButton()); });
        expect(purgeButton()).toBeDisabled();
        const out = screen.getByRole('dialog', { name: 'Deleting…' });
        expect(pressable(out)).toEqual([]);
        // Nothing else to press while it waits.
        for (const b of within(screen.getByTestId('delete-account')).getAllByRole('button')) expect(b).toBeDisabled();
        await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
        expect(said(await answer('No clear answer'))).toEqual(['No clear answer', `${HERE} didn't answer, so we can't tell whether your account there was deleted.`, NOTHING, TRY_AGAIN]);
        expectAllKept();
    });

    // PR #1303 4128122372: another tab changed Sovereign Node Connection while the panel was open.
    it('the web app was pointed at another node after the panel opened: nothing is sent, and nothing changes', async () => {
        localStorage.setItem('bp_node_url', CASTLEMAINE);
        pageNode('stranger');
        await openDelete();
        await screen.findByText(LAST);
        localStorage.setItem('bp_node_url', 'https://byron.beanpool.org');
        await act(async () => { fireEvent.click(purgeButton()); });
        expect(said(await answer('Not deleted'))).toEqual(['Not deleted', 'This web app is on a different community now. Open Delete my account again.', NOTHING]);
        expect(api.purgeAccountApi).not.toHaveBeenCalled();
        expect(identityLib.wipeIdentity).not.toHaveBeenCalled();
    });

    it("the community said yes, but this browser couldn't be cleared: it says both, and how to finish", async () => {
        pageNode('member');
        vi.mocked(identityLib.wipeIdentity).mockRejectedValue(new Error('The store is locked.'));
        await openDelete();
        await screen.findByText(LAST);
        await act(async () => { fireEvent.click(purgeButton()); });
        expect(said(await answer('Account deleted'))[1]).toBe(
            `Your account in ${window.location.host} is deleted, but this browser couldn't be cleared (The store is locked.). Use Sign out of this browser to finish.`);
        expect(screen.queryByTestId('delete-button')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(screen.getByRole('button', { name: /Sign out of this browser/ })).toBeInTheDocument();
    });
});

describe('the screen (§2.5)', () => {
    it('says what goes, in the same words as the phone', async () => {
        pageNode('member');
        await openDelete();
        await screen.findByText(LAST);
        const host = window.location.host;
        await waitFor(() => expect(screen.getByRole('heading', { name: `Delete your account in ${host}?` })).toHaveFocus());
        expect([...screen.getByTestId('delete-points').querySelectorAll('li')].map((li) => li.textContent)).toEqual([
            'Your name, photo, posts and messages there are deleted.',
            "Your Beans there go to the community's Commons.",
            "It can't be undone. Your 12 words won't bring it back.",
            `You can't join ${host} again with this account.`,
        ]);
        expect(typeBox()).toHaveAccessibleDescription('Or type DELETE.');
        expect(document.body.textContent).not.toMatch(/purge|callsign to confirm|node purge/i);
    });

    it("the typed check: the member's name or DELETE, whatever the capitals; anything else, or nothing, deletes nothing", async () => {
        pageNode('member');
        await openDelete();
        await screen.findByText(LAST);
        for (const no of ['', '   ', 'Ki', 'Kimm', 'DELET', 'yes']) { type(no); expect(purgeButton(), no).toBeDisabled(); }
        for (const yes of ['Kim', ' kim ', 'DELETE', 'delete']) { type(yes); expect(purgeButton(), yes).toBeEnabled(); }
        expect(api.purgeAccountApi).not.toHaveBeenCalled();
    });

    it('an account with no name: an empty box is not its name', async () => {
        pageNode('member');
        render(settings({ ...identity, callsign: '' }));
        openSettingsSection('leaving');
    fireEvent.click(await screen.findByRole('button', { name: /Delete my account/ }));
        await screen.findByText(LAST);
        expect(purgeButton()).toBeDisabled();
        fireEvent.change(screen.getByLabelText('Type DELETE to delete your account'), { target: { value: 'DELETE' } });
        expect(purgeButton()).toBeEnabled();
    });

    it('Show my 12 words: only where they are in this browser; the words themselves are never on this screen', async () => {
        pageNode('member');
        await openDelete();
        await screen.findByText('If you use this account anywhere else, keep your 12 words first.');
        for (const w of ['abandon', 'accident']) expect(screen.getByTestId('delete-account')).not.toHaveTextContent(w);
        fireEvent.click(screen.getByRole('button', { name: 'Show my 12 words' }));
        expect(screen.queryByTestId('delete-account')).toBeNull();
        expect(await within(screen.getByTestId('way-back-words')).findByText('abandon')).toBeInTheDocument();
        cleanup();
        const { mnemonic: _none, ...without } = identity;
        await openDelete(without);
        await screen.findByText(LAST);
        expect(screen.queryByRole('button', { name: 'Show my 12 words' })).toBeNull();
        expect(screen.queryByText(/keep your 12 words first/)).toBeNull();
    });

    it('the two gentler ways out: signing out, and Holiday Mode', async () => {
        pageNode('member');
        await openDelete();
        fireEvent.click(screen.getByRole('button', { name: 'Only want it off this browser? Sign out instead' }));
        expect(screen.getByTestId('sign-out-sheet')).toBeInTheDocument();
        expect(screen.queryByTestId('delete-account')).toBeNull();
        cleanup();
        await openDelete();
        fireEvent.click(screen.getByRole('button', { name: 'Going away for a while? Holiday Mode' }));
        expect(screen.queryByTestId('delete-account')).toBeNull();
        await waitFor(() => expect(screen.getByRole('switch', { name: 'Holiday Mode' })).toHaveFocus());
        expect(api.purgeAccountApi).not.toHaveBeenCalled();
    });
});
