/**
 * WelcomePage on a node whose door is open (design G11-b): which page a visitor gets, the steps after the join, and a
 * key restored here that is not a member yet. The node is a stubbed fetch; the join screens themselves are covered
 * in components/WebJoin.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WelcomePage } from './WelcomePage';
import {
    generateIdentity, identityFromMnemonic, importIdentity, loadPendingJoin, savePendingJoin, PENDING_JOIN_TTL_MS,
    type BeanPoolIdentity, type PendingJoin,
} from '../lib/identity';
import { storedAccount } from '../lib/stored-account.test-support';
import { generateMnemonic } from '../lib/mnemonic';
import { resetCapturedAuthReturn } from '../lib/web-join';
import { loadPendingLink } from '../lib/link-signin';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { readWayBackHere } from '../components/OneWayBack';
import { oncePerPersonVariant } from '@beanpool/core';

type Handler = (body: any, path: string) => Response;

function json(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stubNode(info: unknown | Error, handlers: Record<string, Handler> = {}) {
    const calls: Array<{ path: string; body: any }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const path = String(input);
        const body = init.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ path, body });
        if (path === '/api/community/info') {
            if (info instanceof Error) throw info;
            return json(200, info);
        }
        const key = Object.keys(handlers).find((k) => path === k || path.startsWith(k));
        if (key) return handlers[key](body, path);
        return json(200, {});
    }));
    return calls;
}

const GLOBAL_OPEN = { memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0, profile: 'global', features: { openJoin: true } };

function b64url(s: string): string {
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

let identity: BeanPoolIdentity;
beforeEach(async () => {
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    resetCapturedAuthReturn();
    window.history.replaceState(null, '', '/app');
    identity = await generateIdentity('Alice');
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    resetCapturedAuthReturn();
});

describe('the open door joins a named community (join names N1, §2.5)', () => {
    const CARD = { name: 'Hall Community', host: 'hall.example.org', members: 12, area: null, joining: 'open', askUrl: null, globalUrl: null };
    const heading = async () => (await screen.findByTestId('join-screen-lobby')).querySelector('h3')!;

    it("at the app's global community: \"Join the global community\", with no card read", async () => {
        const calls = stubNode({ ...GLOBAL_OPEN, addresses: ['global.beanpool.org'], primaryAddress: 'global.beanpool.org' });
        render(<WelcomePage onComplete={vi.fn()} />);
        expect(await heading()).toHaveTextContent('Join the global community');
        expect(calls.map((c) => c.path)).not.toContain('/api/community/card');
    });

    it("at a self-hoster's open community (global profile, its own address): \"Join {its name}\" from its card", async () => {
        stubNode({ ...GLOBAL_OPEN, addresses: ['hall.example.org'], primaryAddress: 'hall.example.org' }, { '/api/community/card': () => json(200, CARD) });
        render(<WelcomePage onComplete={vi.fn()} />);
        await waitFor(async () => expect(await heading()).toHaveTextContent('Join Hall Community'));
        expect(screen.queryByText(/global community/i)).toBeNull();
    });

    it("a self-hoster's community that takes new members by invite: Your name names it, from the invite's own check (W1)", async () => {
        stubNode({ ...GLOBAL_OPEN, features: { openJoin: false }, addresses: ['hall.example.org'], primaryAddress: 'hall.example.org' }, {
            '/api/community/card': () => json(200, CARD),
            '/api/invite/check': () => json(200, { valid: true, inviterCallsign: 'Asha', communityName: 'Hall Community' }),
        });
        window.history.replaceState(null, '', '/app?invite=BP-7K3X-9M2W');
        render(<WelcomePage onComplete={vi.fn()} />);
        await waitFor(() => expect(screen.getByTestId('invite-greeting')).toHaveTextContent('Asha invited you to Hall Community'));
        expect(screen.queryByTestId('join-screen-lobby')).toBeNull();
    });

    it('a card that does not answer: "Join {its address}", never "Join BeanPool"', async () => {
        stubNode({ ...GLOBAL_OPEN, addresses: ['hall.example.org'], primaryAddress: 'hall.example.org' }, { '/api/community/card': () => json(404, { error: 'Not Found' }) });
        render(<WelcomePage onComplete={vi.fn()} />);
        const h = await heading();
        expect(h).toHaveTextContent(/^Join \S+$/);
        expect(h).not.toHaveTextContent('Join BeanPool');
    });
});

describe('which welcome a visitor gets', () => {
    it('the open door: the join lobby, and never the invite form', async () => {
        stubNode(GLOBAL_OPEN);
        render(<WelcomePage onComplete={vi.fn()} />);
        await screen.findByTestId('join-screen-lobby');
        expect(screen.queryByTestId('front-door')).toBeNull();
    });

    it('a local community: the front door (W1)', async () => {
        stubNode({ ...GLOBAL_OPEN, profile: 'local', features: { openJoin: false } });
        render(<WelcomePage onComplete={vi.fn()} />);
        await screen.findByTestId('front-door');
        expect(screen.queryByTestId('join-start')).toBeNull();
    });

    // A local community's listings are its members' (2026-09-28): its sign-in page sends a stranger to the global one.
    it('a local community too old to send a card: No invite? Look around links the global community', async () => {
        stubNode({ ...GLOBAL_OPEN, profile: 'local', features: { openJoin: false } }, { '/api/community/card': () => json(404, { error: 'Not Found' }) });
        render(<WelcomePage onComplete={vi.fn()} />);
        expect((await screen.findByTestId('front-door-look-around')).getAttribute('href')).toBe('https://global.beanpool.org');
    });

    it('a global node whose door is shut: the front door, and no link to a global community it is not', async () => {
        stubNode({ ...GLOBAL_OPEN, features: { openJoin: false } }, { '/api/community/card': () => json(404, { error: 'Not Found' }) });
        render(<WelcomePage onComplete={vi.fn()} />);
        await screen.findByTestId('front-door');
        await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/community/card', expect.anything()));
        expect(screen.queryByTestId('front-door-look-around')).toBeNull();
    });

    it("an older node that says nothing about itself: the front door, with Look around", async () => {
        stubNode({ memberCount: 3, postCount: 0, transactionCount: 0, commonsBalance_c: 0 }, { '/api/community/card': () => json(404, { error: 'Not Found' }) });
        render(<WelcomePage onComplete={vi.fn()} />);
        await screen.findByTestId('front-door');
        expect(await screen.findByTestId('front-door-look-around')).toBeTruthy();
    });

    it('a sign-in return on an invite-only node: the token leaves the address bar, and the invite page shows as always', async () => {
        window.history.replaceState(null, '', `/app/auth/google#state=x&id_token=${b64url('{}')}.${b64url('{"sub":"s","nonce":"x"}')}.c2ln`);
        const calls = stubNode({ ...GLOBAL_OPEN, profile: 'local', features: { openJoin: false } });
        render(<WelcomePage onComplete={vi.fn()} />);
        expect(window.location.hash).toBe('');
        await screen.findByTestId('front-door');
        expect(screen.queryByText(/No invite needed/)).toBeNull();
        expect(calls.some((c) => c.path.startsWith('/api/join'))).toBe(false);
    });

    it("no answer: says so in one line with Try again, and the page still works", async () => {
        stubNode(new TypeError('Failed to fetch'));
        render(<WelcomePage onComplete={vi.fn()} />);
        expect(await screen.findByTestId('door-unreachable')).toHaveTextContent("Can't reach the community right now.");
        expect(screen.getByTestId('front-door-invite')).toBeInTheDocument();
    });
});

describe('after the door says yes: the same steps every new member has', () => {
    it('photo, 12 words, in; the sign-in stands for the first dot, no going back, the new name said, storage kept', async () => {
        await savePendingJoin({ identity, provider: 'google', nonce: 'n1', startedAt: Date.now(), expiresAt: Date.now() + PENDING_JOIN_TTL_MS, restored: false });
        const token = `${b64url('{"alg":"RS256"}')}.${b64url(JSON.stringify({ sub: 'g1', nonce: 'n1' }))}.c2ln`;
        window.history.replaceState(null, '', `/app/auth/google#state=n1&id_token=${token}`);
        const calls = stubNode(GLOBAL_OPEN, {
            '/api/join': () => json(200, { success: true, member: { callsign: 'Alice2' } }),
        });
        const persist = vi.fn(async () => true);
        Object.defineProperty(navigator, 'storage', { value: { persist, persisted: vi.fn(async () => false) }, configurable: true });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);

        // The token left the address bar before anything else ran.
        expect(window.location.pathname).toBe('/app');
        expect(window.location.hash).toBe('');

        // Step 2, the photo.
        expect(await screen.findByTestId('joined-as-note')).toHaveTextContent("You're Alice2 here: Alice was taken.");
        expect(screen.getByTestId('step-dots-steps')).toHaveTextContent('Step 2 of 3');
        expect(screen.queryByTestId('step-dots-back')).toBeNull();
        fireEvent.click(screen.getByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));

        // Step 3, the 12 words of the key that joined.
        await screen.findByText(/Your Safety Backup/);
        for (const w of identity.mnemonic!) expect(screen.getAllByText(w).length).toBeGreaterThan(0);
        fireEvent.click(screen.getByRole('button', { name: 'Next →' }));

        // Then in: How it Works left the join (W1).
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect(onComplete.mock.calls[0][0]).toMatchObject({ publicKey: identity.publicKey, callsign: 'Alice2' });
        expect(persist).toHaveBeenCalledTimes(1);
        expect((await storedAccount())?.publicKey).toBe(identity.publicKey);
        // The door registered the member: nothing registers or redeems again.
        expect(calls.some((c) => c.path === '/api/community/register' || c.path === '/api/invite/redeem')).toBe(false);
        expect(calls.filter((c) => c.path === '/api/join')).toHaveLength(1);
    });
});

describe('the words screen after a door join that enrolled its sign-in (G11-c)', () => {
    /** Through the door with Google, the node answering `recovery` as given, to the 12 words. */
    async function toTheWords(recovery: unknown) {
        await savePendingJoin({ identity, provider: 'google', nonce: 'n1', startedAt: Date.now(), expiresAt: Date.now() + PENDING_JOIN_TTL_MS, restored: false });
        const token = `${b64url('{"alg":"RS256"}')}.${b64url(JSON.stringify({ sub: 'g1', nonce: 'n1' }))}.c2ln`;
        window.history.replaceState(null, '', `/app/auth/google#state=n1&id_token=${token}`);
        const calls = stubNode(GLOBAL_OPEN, {
            '/api/join': () => json(200, { success: true, member: { callsign: 'Alice' }, provider: 'google', recovery }),
        });
        render(<WelcomePage onComplete={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByText(/Your Safety Backup/);
        return calls;
    }

    /**
     * The line above the words, where "the <strong>only</strong> way" is said. Read there and not on the whole screen: each
     * of the 12 words is a <strong> too, and "only" is one of the 2048 (CI run 36892145303 drew it).
     */
    const wordsIntro = () => screen.getByText(/Write these 12 words down on paper and keep them safe\./);

    it('stored: the words screen says the sign-in brings the account back too, and never "the only way"', async () => {
        const calls = await toTheWords({ enrolled: true, generation: 1, provider: 'google', enrolledSso: ['google'] });
        expect(calls.find((c) => c.path === '/api/join')?.body.recovery.shares).toHaveLength(1);
        expect(screen.getByTestId('backup-signin-recovery')).toHaveTextContent('Signing in with Google also brings this account back.');
        expect(within(wordsIntro()).queryByText(/only/, { selector: 'strong' })).toBeNull();
        expect(screen.getByText(/They bring your identity back if you lose this device\./)).toBeInTheDocument();
        // The tickbox and the words are today's.
        for (const w of identity.mnemonic!) expect(screen.getAllByText(w).length).toBeGreaterThan(0);
        expect(screen.getByLabelText("I've written these words down somewhere safe")).not.toBeChecked();
    });

    it('not stored: the words screen as before, the words the only way back, and no sign-in line', async () => {
        await toTheWords({ enrolled: false, error: 'The recovery keeper could not be stored.' });
        expect(screen.queryByTestId('backup-signin-recovery')).toBeNull();
        expect(screen.getByText(/way to recover your identity if you lose this device\./)).toBeInTheDocument();
        expect(within(wordsIntro()).getAllByText('only', { selector: 'strong' }).length).toBeGreaterThan(0);
    });

    // Vault rethink VR0 (design §1.2, §7): where the copy is, at the moment it is made. The web app has no key vault
    // client, so a sign-in join's copy is on this community's server, which answered that it keeps it; with none kept
    // (here, or any join without a sign-in: an invite, or 12 words), this community keeps nothing.
    it("stored: this community's server keeps the copy, the key and its 12 words, and who can open it; never the key vault", async () => {
        await toTheWords({ enrolled: true, generation: 1, provider: 'google', enrolledSso: ['google'] });
        expect(screen.getByTestId('backup-signin-recovery').textContent).toBe(
            "Signing in with Google also brings this account back. This community's server keeps a locked copy of your key and 12 words for it. The people who run it can open that copy, and so can anyone who gets into your sign-in account.");
        expect(screen.queryByTestId('backup-no-copy')).toBeNull();
        expect(document.body.textContent).not.toMatch(/key vault|Iceland/);
    });

    it("not stored: this community's server keeps no copy", async () => {
        await toTheWords({ enrolled: false, error: 'The recovery keeper could not be stored.' });
        expect(screen.getByTestId('backup-no-copy').textContent).toBe("This community's server keeps no copy of your account.");
        expect(document.body.textContent).not.toMatch(/key vault|Iceland/);
    });

    // Review 4397050530: the join carried the copy, and the member was let in without the join's own answer about it.
    // The node may have stored it in that same request, so "keeps no copy" is not said (Settings reads the node's list).
    async function toTheWordsWithoutTheAnswer(handlers: Record<string, Handler>) {
        await savePendingJoin({ identity, provider: 'google', nonce: 'n1', startedAt: Date.now(), expiresAt: Date.now() + PENDING_JOIN_TTL_MS, restored: false });
        const token = `${b64url('{"alg":"RS256"}')}.${b64url(JSON.stringify({ sub: 'g1', nonce: 'n1' }))}.c2ln`;
        window.history.replaceState(null, '', `/app/auth/google#state=n1&id_token=${token}`);
        const calls = stubNode(GLOBAL_OPEN, { '/api/join/work': () => json(404, {}), ...handlers });
        render(<WelcomePage onComplete={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByText(/Your Safety Backup/);
        return calls;
    }

    it('the answer lost, and the node then says a member: neither "keeps no copy" nor the sign-in line', async () => {
        const calls = await toTheWordsWithoutTheAnswer({
            '/api/join': () => json(502, {}),
            '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }),
        });
        expect(calls.find((c) => c.path === '/api/join')?.body.recovery.shares).toHaveLength(1);
        expect(calls.some((c) => c.path.startsWith('/api/community/membership/'))).toBe(true);
        expect(screen.queryByTestId('backup-no-copy')).toBeNull();
        expect(screen.queryByTestId('backup-signin-recovery')).toBeNull();
        expect(document.body.textContent).not.toMatch(/keeps no copy/);
    });

    it('already a member: neither "keeps no copy" nor the sign-in line', async () => {
        const calls = await toTheWordsWithoutTheAnswer({ '/api/join': () => json(409, { code: 'already_member' }) });
        expect(calls.find((c) => c.path === '/api/join')?.body.recovery.shares).toHaveLength(1);
        expect(screen.queryByTestId('backup-no-copy')).toBeNull();
        expect(screen.queryByTestId('backup-signin-recovery')).toBeNull();
        expect(document.body.textContent).not.toMatch(/keeps no copy/);
    });

    it('joined with 12 words, which carry no copy: keeps no copy', async () => {
        const t0 = Date.now();
        await savePendingJoin({ identity, provider: null, nonce: null, startedAt: t0, expiresAt: t0 + PENDING_JOIN_TTL_MS, restored: false, sentAt: t0, door: 'words' });
        stubNode({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true } }, {
            '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }),
        });
        render(<WelcomePage onComplete={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByTestId('backup-words-only');
        expect(screen.getByTestId('backup-no-copy').textContent).toBe("This community's server keeps no copy of your account.");
    });
});

/*
 * The door's sign-in says who keeps a copy by the community's rule (vault rethink VR2), as the phone's door does. Where it
 * keeps none (`none`), a sign-in only lets the member in: the door promises no locked copy and no way back, which is what
 * Safety Backup says after the join ("This community's server keeps no copy of your account.").
 */
describe("the join door's sign-in, by the community's rule", () => {
    const NO_COPIES = "This community keeps no copies of members' accounts, so the sign-in only lets you in: your 12 words are your way back.";
    function doorAt(info: Record<string, unknown>) {
        stubNode(info, {
            '/api/community/membership/': () => json(200, { isMember: false, callsign: null }),
            '/api/members/callsign-available/': () => json(200, { available: true }),
            '/api/join/sso-nonce': () => json(200, { nonce: 'n', expiresInSeconds: 600, providers: ['google'], clientIds: { google: 'g' } }),
        });
        render(<WelcomePage onComplete={vi.fn()} />);
    }
    /** From the lobby, as a new member named Rowan, to the sign-in buttons. */
    async function toTheSignIn() {
        const join = await screen.findByTestId('join-start');
        await waitFor(() => expect(join).not.toBeDisabled());
        fireEvent.click(join);
        fireEvent.click(await screen.findByTestId('join-new'));
        fireEvent.change(await screen.findByTestId('join-callsign'), { target: { value: 'Rowan' } });
        fireEvent.click(screen.getByTestId('join-name-next'));
        await screen.findByTestId('join-provider-google');
    }

    it('none, the two ways in: the sign-in only lets you in; no way back, no locked copy', async () => {
        doorAt({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true }, recoveryCopies: 'none' });
        await toTheSignIn();
        const signIn = screen.getByTestId('door-sign-in');
        expect(signIn).toHaveTextContent(`We keep only a scrambled reference to your sign-in, never your email or name from there. ${NO_COPIES}`);
        expect(signIn).not.toHaveTextContent(/way back if you lose|locks a copy|bring it back|open that copy/);
    });

    it('none, the sign-in alone: why a sign-in, and that it only lets you in; no locked copy', async () => {
        doorAt({ ...GLOBAL_OPEN, recoveryCopies: 'none' });
        await toTheSignIn();
        expect(screen.queryByTestId('door-words')).toBeNull();
        expect(screen.getByText(/^Why a sign-in\?/)).toHaveTextContent(`Why a sign-in? It stops one person making many accounts. We keep only a scrambled reference to it, never your email or name from there. ${NO_COPIES}`);
        expect(document.body).not.toHaveTextContent(/way back if you lose|locks a copy|bring it back|open that copy/);
    });

    it('a community that keeps copies (the default), the two ways in: the way back and the locked copy, as before', async () => {
        doorAt({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true } });
        await toTheSignIn();
        const signIn = screen.getByTestId('door-sign-in');
        expect(signIn).toHaveTextContent('Also a way back if you lose this device.');
        expect(signIn).toHaveTextContent("It also locks a copy of your account, so the sign-in can bring it back. The people who run this community's server can open that copy.");
        expect(signIn).not.toHaveTextContent(NO_COPIES);
    });

    it('a community that keeps copies (the default), the sign-in alone: the locked copy, as before', async () => {
        doorAt(GLOBAL_OPEN);
        await toTheSignIn();
        expect(screen.getByText(/^Why a sign-in\?/)).toHaveTextContent("It also locks a copy of your account, so this sign-in can bring it back. The people who run this community's server can open that copy.");
        expect(document.body).not.toHaveTextContent(NO_COPIES);
    });
});

/*
 * Safety Backup says how to put this same account on a phone later (DESIGN-global-entry-fable.md §D, slice W1):
 * restore it there, never "I'm new". The sign-in's line only where the join enrolled it (`recovery.enrolled`).
 */
describe('the words screen says how to put the same account on a phone (W1)', () => {
    /** Through the door with Google on a node that answers `info`, the node answering `recovery` as given, to the 12 words. */
    async function toTheWordsAt(info: unknown, recovery: unknown) {
        await savePendingJoin({ identity, provider: 'google', nonce: 'n1', startedAt: Date.now(), expiresAt: Date.now() + PENDING_JOIN_TTL_MS, restored: false });
        const token = `${b64url('{"alg":"RS256"}')}.${b64url(JSON.stringify({ sub: 'g1', nonce: 'n1' }))}.c2ln`;
        window.history.replaceState(null, '', `/app/auth/google#state=n1&id_token=${token}`);
        stubNode(info, { '/api/join': () => json(200, { success: true, member: { callsign: 'Alice' }, provider: 'google', recovery }) });
        render(<WelcomePage onComplete={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByText(/Your Safety Backup/);
        return screen.getByTestId('backup-phone-later');
    }
    const OURS = { ...GLOBAL_OPEN, addresses: ['global.beanpool.org'], primaryAddress: 'global.beanpool.org' };
    const ENROLLED = { enrolled: true, generation: 1, provider: 'google', enrolledSso: ['google'] };

    it('at global.beanpool.org, the sign-in enrolled: I\'ve used BeanPool before, Global community, these words; and Recover with Social', async () => {
        const lines = await toTheWordsAt(OURS, ENROLLED);
        expect(Array.from(lines.querySelectorAll('p')).map((p) => p.textContent)).toEqual([
            'To use BeanPool on your phone later: install the app, tap I\'ve used BeanPool before, choose Global community and type these 12 words.',
            'If you joined with Google, Recover with Social works too.',
        ]);
        // The buttons a member taps, in bold, as the phone names them.
        expect(within(lines).getAllByText(/.+/, { selector: 'strong' }).map((b) => b.textContent))
            .toEqual(["I've used BeanPool before", 'Global community', 'Recover with Social']);
        expect(lines).not.toHaveTextContent(/I'm new/);
    });

    it('the sign-in not enrolled: the words line alone, never Recover with Social', async () => {
        const lines = await toTheWordsAt(OURS, { enrolled: false, error: 'The recovery keeper could not be stored.' });
        expect(lines.textContent).toBe('To use BeanPool on your phone later: install the app, tap I\'ve used BeanPool before, choose Global community and type these 12 words.');
        expect(lines).not.toHaveTextContent(/Recover with Social/);
    });

    it("a self-hoster's global community: its own address, never Global community, which would restore into ours", async () => {
        const lines = await toTheWordsAt({ ...GLOBAL_OPEN, addresses: ['global.example.org'] }, null);
        // jsdom serves the page at http://localhost:3000: the address the phone is told to type is the one this page is
        // at, port and all (review 4302869884; lib/former-address.test.ts has https://mynode.example.org:8443).
        expect(lines.textContent).toBe("To use BeanPool on your phone later: install the app, tap I've used BeanPool before and type these 12 words and this community's address, localhost:3000.");
        expect(lines).not.toHaveTextContent(/Global community/);
    });
});

describe('a 12-words member who adds a sign-in from Safety Backup (review 4161723815)', () => {
    afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

    it('leaves for the provider only once the join is done, with the photo saved and the browser asked to keep the key', async () => {
        const t0 = Date.now();
        // A 12-words join that went out; the node says member (the same steps follow as after the answer).
        await savePendingJoin({ identity, provider: null, nonce: null, startedAt: t0, expiresAt: t0 + PENDING_JOIN_TTL_MS, restored: false, sentAt: t0, door: 'words' });
        const order: string[] = [];
        const calls = stubNode({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true } }, {
            '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }),
            '/api/profile/update': (body) => { order.push(`profile:${body.avatar}`); return json(200, { success: true, profile: {} }); },
            '/api/join/link/sso-nonce': () => json(200, {
                nonce: 'link-n', expiresInSeconds: 600, providers: ['google'], clientIds: { google: 'web-client' }, vault: null,
            }),
        });
        const persist = vi.fn(async () => { order.push('persist'); return true; });
        Object.defineProperty(navigator, 'storage', { value: { persist, persisted: vi.fn(async () => false) }, configurable: true });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);

        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByTestId('backup-words-only');
        fireEvent.click(within(screen.getByTestId('backup-add-sign-in')).getByRole('button', { name: 'Add a sign-in as a second way back' }));

        // Its providers open right there, on the way back (How it Works left the join, W1).
        expect(within(await screen.findByTestId('tour-add-sign-in')).getByRole('heading', { level: 4 })).toHaveTextContent('Add a sign-in as a second way back');
        fireEvent.click(await screen.findByTestId('add-sign-in-google'));

        // Only once the photo is on the node and the browser was asked to keep the key does the page leave.
        await waitFor(() => expect(loadPendingLink()).not.toBeNull());
        expect(order).toEqual(['profile:bundled://bean-green', 'persist']);
        expect(persist).toHaveBeenCalledTimes(1);
        expect(calls.filter((c) => c.path === '/api/join/link/sso-nonce')).toHaveLength(1);
        expect(calls.some((c) => c.path.startsWith('/api/join') && c.path !== '/api/join/link/sso-nonce')).toBe(false);
    });

    // Review 4162062917: the guide's count went out as the page left, and was lost about 1 time in 8.
    it('the guide is counted before the page leaves, its answer waited for', async () => {
        const t0 = Date.now();
        await savePendingJoin({ identity, provider: null, nonce: null, startedAt: t0, expiresAt: t0 + PENDING_JOIN_TTL_MS, restored: false, sentAt: t0, door: 'words' });
        const order: string[] = [];
        stubNode({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true } }, {
            '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }),
            '/api/profile/update': () => json(200, { success: true, profile: {} }),
            // The count's answer takes a moment, as a real request does.
            '/api/funnel-event': ((body: any) => {
                order.push(`funnel sent:${body.event}`);
                return new Promise((r) => setTimeout(() => {
                    // Answered with the page still here, or after it had left for the provider (the link saved).
                    order.push(`funnel answered:${body.event}:${loadPendingLink() ? 'after leaving' : 'before leaving'}`);
                    r(json(200, { ok: true }));
                }, 80));
            }) as unknown as Handler,
            '/api/join/link/sso-nonce': () => json(200, { nonce: 'link-n', expiresInSeconds: 600, providers: ['google'], clientIds: { google: 'web-client' }, vault: null }),
        });
        Object.defineProperty(navigator, 'storage', { value: { persist: vi.fn(async () => true), persisted: vi.fn(async () => false) }, configurable: true });
        render(<WelcomePage onComplete={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByTestId('backup-words-only');
        fireEvent.click(within(screen.getByTestId('backup-add-sign-in')).getByRole('button', { name: 'Add a sign-in as a second way back' }));
        fireEvent.click(await screen.findByTestId('add-sign-in-google'));
        await waitFor(() => expect(order.some((o) => o.startsWith('funnel answered:guide_complete'))).toBe(true));
        await waitFor(() => expect(loadPendingLink()).not.toBeNull());
        expect(order).toContain('funnel answered:guide_complete:before leaving');
    });

    // Vault rethink VR2: where this community keeps no copies (its rule `none`), the sign-in is offered as what it is.
    it('a community that keeps no copies: offered as "Add a sign-in", which only lifts the limits, never as a way back', async () => {
        const t0 = Date.now();
        await savePendingJoin({ identity, provider: null, nonce: null, startedAt: t0, expiresAt: t0 + PENDING_JOIN_TTL_MS, restored: false, sentAt: t0, door: 'words' });
        stubNode({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true }, recoveryCopies: 'none' }, {
            '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }),
            '/api/join/link/sso-nonce': () => json(200, { nonce: 'link-n', expiresInSeconds: 600, providers: ['google'], clientIds: { google: 'web-client' }, vault: null }),
        });
        render(<WelcomePage onComplete={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByTestId('backup-words-only');
        expect(within(screen.getByTestId('backup-add-sign-in')).queryByRole('button', { name: 'Add a sign-in as a second way back' })).toBeNull();
        fireEvent.click(within(screen.getByTestId('backup-add-sign-in')).getByRole('button', { name: 'Add a sign-in' }));
        const offered = await screen.findByTestId('tour-add-sign-in');
        await within(offered).findByTestId('add-sign-in-google');
        expect(within(offered).getByRole('heading', { level: 4 })).toHaveTextContent(/^Add a sign-in$/);
        expect(offered).toHaveTextContent("A sign-in with Google, Apple or Facebook only lifts the limits on new 12-words accounts. We keep only a scrambled reference to it, never your email or name from there. This community keeps no copies of members' accounts, so your 12 words are your way back.");
        expect(offered).not.toHaveTextContent(/locks a copy|second way back/);
    });

    // Deciding review on #3333 (7c25e192): the providers open beside the tick box, which stays live, so the tick the
    // member leaves with is their answer: kept as the page leaves for the provider, and counted once.
    it('a tick made after the providers open is kept as the page leaves: the words on the account, counted once as words', async () => {
        const t0 = Date.now();
        await savePendingJoin({ identity, provider: null, nonce: null, startedAt: t0, expiresAt: t0 + PENDING_JOIN_TTL_MS, restored: false, sentAt: t0, door: 'words' });
        const calls = stubNode({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true } }, {
            '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }),
            '/api/profile/update': () => json(200, { success: true, profile: {} }),
            '/api/join/link/sso-nonce': () => json(200, { nonce: 'link-n', expiresInSeconds: 600, providers: ['google'], clientIds: { google: 'web-client' }, vault: null }),
        });
        Object.defineProperty(navigator, 'storage', { value: { persist: vi.fn(async () => true), persisted: vi.fn(async () => false) }, configurable: true });
        render(<WelcomePage onComplete={vi.fn()} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByTestId('backup-words-only');
        fireEvent.click(within(screen.getByTestId('backup-add-sign-in')).getByRole('button', { name: 'Add a sign-in as a second way back' }));
        await screen.findByTestId('add-sign-in-google');
        // Opening the providers counted nothing: the member has not answered yet.
        expect(calls.some((c) => c.path === '/api/funnel-event' && c.body?.event === 'protection_choice')).toBe(false);
        fireEvent.click(screen.getByLabelText("I've written these words down somewhere safe"));
        fireEvent.click(screen.getByTestId('add-sign-in-google'));

        await waitFor(() => expect(loadPendingLink()).not.toBeNull());
        await waitFor(() => expect(calls.filter((c) => c.path === '/api/members/preferences').map((c) => c.body.preferences)).toEqual([{ words_kept: true }]));
        expect(calls.filter((c) => c.path === '/api/funnel-event' && c.body?.event === 'protection_choice').map((c) => c.body.variant))
            .toEqual([oncePerPersonVariant('words')]);
        // No note that the words were seen is kept in this browser.
        expect(Object.keys(localStorage).filter((k) => /seed/i.test(k))).toEqual([]);
        // The words kept: no "Later" for Home's way-back card to show after (slice B2).
        expect(readWayBackHere(identity.publicKey)).toEqual({});
    });

    it("the way back's Next still goes in without the sign-in: nothing is lost by changing their mind", async () => {
        const t0 = Date.now();
        await savePendingJoin({ identity, provider: null, nonce: null, startedAt: t0, expiresAt: t0 + PENDING_JOIN_TTL_MS, restored: false, sentAt: t0, door: 'words' });
        const calls = stubNode({ ...GLOBAL_OPEN, features: { openJoin: true, wordsDoor: true } }, {
            '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }),
            '/api/join/link/sso-nonce': () => json(200, { nonce: 'link-n', expiresInSeconds: 600, providers: ['google'], clientIds: { google: 'web-client' }, vault: null }),
        });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByTestId('backup-words-only');
        fireEvent.click(within(screen.getByTestId('backup-add-sign-in')).getByRole('button', { name: 'Add a sign-in as a second way back' }));
        await screen.findByTestId('add-sign-in-google');
        const before = Date.now();
        fireEvent.click(screen.getByTestId('backup-next'));
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect(calls.find((c) => c.path === '/api/profile/update')?.body.avatar).toBe('bundled://bean-green');
        expect(loadPendingLink()).toBeNull();
        // Next with the tick not ticked is the web's "Later": Home's way-back card is up from the first landing, as after the
        // phone's Later (slice B2), and nothing is said kept.
        expect(readWayBackHere(identity.publicKey).shownFrom).toBeGreaterThanOrEqual(before);
        expect(calls.some((c) => c.path === '/api/members/preferences')).toBe(false);
    });
});

describe('a join whose answer was lost (review 4106075404)', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('reopened after ten minutes: the node says member, and the same steps follow, the 12 words of that key included', async () => {
        const t0 = Date.now();
        await savePendingJoin({ identity, provider: 'google', nonce: null, startedAt: t0 - 4 * 60_000, expiresAt: t0 + 6 * 60_000, restored: false, sentAt: t0 });
        vi.spyOn(Date, 'now').mockReturnValue(t0 + 11 * 60_000);
        const calls = stubNode(GLOBAL_OPEN, { '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }) });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);

        // Step 2, the photo, as after any join.
        await screen.findByTestId('step-dots');
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        fireEvent.click(screen.getByTestId('photo-step-next'));
        // Step 3: the words the member never saw.
        await screen.findByText(/Your Safety Backup/);
        for (const w of identity.mnemonic!) expect(screen.getAllByText(w).length).toBeGreaterThan(0);
        expect((await storedAccount())?.publicKey).toBe(identity.publicKey);
        expect(await loadPendingJoin()).toBeNull();
        expect(calls.some((c) => c.path.startsWith('/api/join'))).toBe(false);
        expect(onComplete).not.toHaveBeenCalled();
    });
});

describe('a key restored here on the open door', () => {
    async function restoreWithWords(words: string[]) {
        await screen.findByTestId('join-screen-lobby');
        fireEvent.click(screen.getByRole('button', { name: 'Already have BeanPool?' }));
        // Disabled until WebJoin's browserKeyProblem() answers: wait for it, or a slow runner clicks a disabled button.
        const useWords = await screen.findByRole('button', { name: 'Use my 12 words' });
        await waitFor(() => expect(useWords).not.toBeDisabled());
        fireEvent.click(useWords);
        fireEvent.change(await screen.findByLabelText('Recovery word 1'), { target: { value: words.join(' ') } });
        fireEvent.click(screen.getByRole('button', { name: 'Recover Identity' }));
    }

    it('not a member here: nothing saved as the identity, and it goes through the door with the same key', async () => {
        const words = generateMnemonic();
        stubNode(GLOBAL_OPEN, {
            '/api/community/membership/': () => json(200, { isMember: false, callsign: null }),
            '/api/members/callsign-available/': () => json(200, { available: true }),
            '/api/join/sso-nonce': () => json(200, { nonce: 'n', expiresInSeconds: 600, providers: ['google'], clientIds: { google: 'g' } }),
        });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await restoreWithWords(words);
        // The 12 words carry no name: the door asks for one, for the same key.
        fireEvent.change(await screen.findByTestId('join-callsign'), { target: { value: 'Rowan' } });
        fireEvent.click(screen.getByTestId('join-name-next'));
        await screen.findByTestId('join-provider-google');
        const pending = (await loadPendingJoin())!;
        expect(pending.restored).toBe(true);
        expect(pending.identity.mnemonic).toEqual(words);
        expect(await storedAccount()).toBeNull();
        expect(onComplete).not.toHaveBeenCalled();
    });

    it('already a member here: straight in with the name the node holds', async () => {
        stubNode(GLOBAL_OPEN, { '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Sam' }) });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await restoreWithWords(generateMnemonic());
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect(onComplete.mock.calls[0][0]).toMatchObject({ callsign: 'Sam' });
        expect((await storedAccount())?.callsign).toBe('Sam');
        expect(await loadPendingJoin()).toBeNull();
    });

    it('already a member here: a join started in this browser and never sent is cleared', async () => {
        stubNode(GLOBAL_OPEN, { '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Sam' }) });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await screen.findByTestId('join-screen-lobby');
        // Left by another tab, say, while this one shows the lobby.
        await savePendingJoin({ identity, provider: 'google', nonce: null, startedAt: Date.now(), expiresAt: Date.now() + PENDING_JOIN_TTL_MS, restored: false });
        await restoreWithWords(generateMnemonic());
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect((await storedAccount())?.callsign).toBe('Sam');
        expect(await loadPendingJoin()).toBeNull();
    });

    // Changed for review 4106962311 (decision 3): this case used to restore Sam here and leave the sent join behind,
    // where no page would ever ask about it again. The join that went out is now settled before any restore is saved.
    it('already a member here, while a join that went out from this browser waits: that join is settled first; it landed, so it is kept and said', async () => {
        const sentAt = Date.now();
        // Every key is a member here: Sam's, and the one the earlier join sent (Alice).
        const calls = stubNode(GLOBAL_OPEN, {
            '/api/community/membership/': (_b, path) => json(200, { isMember: true, callsign: path.endsWith(identity.publicKey) ? 'Alice' : 'Sam' }),
        });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await screen.findByTestId('join-screen-lobby');
        // Left by another tab, say, while this one shows the lobby.
        await savePendingJoin({ identity, provider: 'google', nonce: null, startedAt: sentAt, expiresAt: sentAt + PENDING_JOIN_TTL_MS, restored: false, sentAt });
        await restoreWithWords(generateMnemonic());
        // The earlier join's key is this browser's account now, with the steps and its 12 words to come; Sam isn't added.
        expect(await screen.findByTestId('joined-as-note')).toHaveTextContent('This browser had already joined as Alice');
        expect(await storedAccount()).toMatchObject({ publicKey: identity.publicKey, mnemonic: identity.mnemonic });
        expect(await loadPendingJoin()).toBeNull();
        expect(calls.some((c) => c.path === `/api/community/membership/${identity.publicKey}`)).toBe(true);
        expect(onComplete).not.toHaveBeenCalled();
    });

    it("the node can't be reached: says so on the words screen and saves nothing", async () => {
        stubNode(GLOBAL_OPEN, { '/api/community/membership/': () => { throw new TypeError('Failed to fetch'); } });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await restoreWithWords(generateMnemonic());
        expect(await screen.findByText("Can't reach the community right now. Try again in a minute.")).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Recover Identity' })).toBeInTheDocument();
        expect(await storedAccount()).toBeNull();
        expect(onComplete).not.toHaveBeenCalled();
    });

    it('not a member here, while a join that went out may still land: the member is told and waits; once it can no longer land, they choose to let it go, and the account they brought goes in', async () => {
        const t0 = Date.now();
        const words = generateMnemonic();
        const sam = await identityFromMnemonic(words, '');
        const calls = stubNode(GLOBAL_OPEN, {
            '/api/community/membership/': (_b, path) => json(200, path.endsWith(sam.publicKey) ? { isMember: true, callsign: 'Sam' } : { isMember: false, callsign: null }),
            '/api/join/sso-nonce': () => json(409, { code: 'already_member', error: 'This key is already a member of this community.' }),
        });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await screen.findByTestId('join-screen-lobby');
        await savePendingJoin({ identity, provider: 'google', nonce: null, startedAt: t0, expiresAt: t0 + PENDING_JOIN_TTL_MS, restored: false, sentAt: t0 });
        await restoreWithWords(words);

        expect(await screen.findByTestId('join-held')).toHaveTextContent('may still go through');
        expect(await storedAccount()).toBeNull();
        expect(await loadPendingJoin()).toMatchObject({ identity: { publicKey: identity.publicKey }, sentAt: t0 });
        expect(calls.some((c) => c.path === `/api/community/membership/${identity.publicKey}`)).toBe(true);
        expect(onComplete).not.toHaveBeenCalled();

        vi.spyOn(Date, 'now').mockReturnValue(t0 + 12 * 60_000);
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Use Sam instead' }));
        fireEvent.click(await screen.findByTestId('join-abandon-confirm'));
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect(onComplete.mock.calls[0][0]).toMatchObject({ publicKey: sam.publicKey });
        expect((await storedAccount())?.publicKey).toBe(sam.publicKey);
        expect(await loadPendingJoin()).toBeNull();
    });
});

describe('a join that went out is settled wherever the page lands, the door open or shut (review 4106962311)', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    const MIN = 60_000;
    const GLOBAL_SHUT = { ...GLOBAL_OPEN, features: { openJoin: false } };
    const probed = (calls: Array<{ path: string }>, key: string) => calls.some((c) => c.path === `/api/community/membership/${key}`);

    async function seedSent(sentAgo: number): Promise<PendingJoin> {
        const t = Date.now() - sentAgo;
        const p: PendingJoin = { identity, provider: 'google', nonce: null, startedAt: t - 2 * MIN, expiresAt: t + 8 * MIN, restored: false, sentAt: t };
        await savePendingJoin(p);
        return p;
    }

    it("the reviewer's case: the door shut, a join sent 50 minutes ago that landed: the node is asked before any invite page, and the member is in, with the steps and the 12 words", async () => {
        await seedSent(50 * MIN);
        const calls = stubNode(GLOBAL_SHUT, { '/api/community/membership/': () => json(200, { isMember: true, callsign: 'Alice' }) });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);

        // Step 2, the photo, as after any join; never the invite page.
        fireEvent.click(await screen.findByTestId('photo-step-choose'));
        fireEvent.click(screen.getByTitle('Green Bean'));
        expect(screen.queryByTestId('front-door')).toBeNull();
        expect(probed(calls, identity.publicKey)).toBe(true);
        expect(await storedAccount()).toMatchObject({ publicKey: identity.publicKey, mnemonic: identity.mnemonic });
        expect(await loadPendingJoin()).toBeNull();
        fireEvent.click(screen.getByTestId('photo-step-next'));
        await screen.findByText(/Your Safety Backup/);
        for (const w of identity.mnemonic!) expect(screen.getAllByText(w).length).toBeGreaterThan(0);
        expect(calls.some((c) => c.path.startsWith('/api/join'))).toBe(false);
        expect(onComplete).not.toHaveBeenCalled();
    });

    it('the door shut, a join the node says never landed and can no longer land: asked first, then the invite page; a restore there goes ahead', async () => {
        const sent = await seedSent(50 * MIN);
        const words = generateMnemonic();
        const sam = await identityFromMnemonic(words, '');
        const calls = stubNode(GLOBAL_SHUT, { '/api/community/membership/': () => json(200, { isMember: false, callsign: null }) });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);

        await screen.findByTestId('front-door');
        expect(probed(calls, identity.publicKey)).toBe(true);
        // Not a member and can't become one: kept as it was (only the node's refusal or the member lets it go).
        expect(await loadPendingJoin()).toMatchObject({ identity: { publicKey: identity.publicKey }, sentAt: sent.sentAt });

        fireEvent.click(screen.getByTestId('front-door-used-before'));
        fireEvent.click(await screen.findByRole('button', { name: /Recover with 12 Words/ }));
        fireEvent.change(await screen.findByLabelText('Recovery word 1'), { target: { value: words.join(' ') } });
        fireEvent.click(screen.getByRole('button', { name: 'Recover Identity' }));
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect((await storedAccount())?.publicKey).toBe(sam.publicKey);
    });

    it('the door shut, a join sent two minutes ago that the node does not have yet: the member is told to wait, never shown the invite page, and checking again after the window lets the page go on', async () => {
        await seedSent(2 * MIN);
        stubNode(GLOBAL_SHUT, { '/api/community/membership/': () => json(200, { isMember: false, callsign: null }) });
        render(<WelcomePage onComplete={vi.fn()} />);

        expect(await screen.findByTestId('join-held')).toHaveTextContent('may still go through');
        expect(screen.queryByTestId('front-door')).toBeNull();
        // The door is shut: nothing offers to join again.
        expect(screen.queryByRole('button', { name: /Finish joining/ })).toBeNull();
        expect(screen.queryByText(/No invite needed/)).toBeNull();
        expect(await storedAccount()).toBeNull();

        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * MIN);
        fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
        await screen.findByTestId('front-door');
        expect((await loadPendingJoin())?.identity.publicKey).toBe(identity.publicKey);
    });

    it("the door shut and the node can't be asked: the member is told the account is kept and to try again, never shown the invite page", async () => {
        await seedSent(50 * MIN);
        let reachable = false;
        stubNode(GLOBAL_SHUT, {
            '/api/community/membership/': () => {
                if (!reachable) throw new TypeError('Failed to fetch');
                return json(200, { isMember: true, callsign: 'Alice' });
            },
        });
        render(<WelcomePage onComplete={vi.fn()} />);

        await waitFor(() => expect(screen.getByTestId('join-checking')).toHaveTextContent("We can't tell yet whether you joined as Alice."));
        expect(screen.queryByTestId('front-door')).toBeNull();
        expect(screen.queryByRole('button', { name: '← Back' })).toBeNull();

        reachable = true;
        fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
        await screen.findByText('Choose your look');
        expect((await storedAccount())?.publicKey).toBe(identity.publicKey);
    });

    it('the invite page, and another tab sends a join before the member uses an invite: that join is settled first, and no identity is made', async () => {
        const calls = stubNode(GLOBAL_SHUT, {
            '/api/invite/check': () => json(200, { valid: true }),
            '/api/community/membership/': () => json(200, { isMember: false, callsign: null }),
        });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await screen.findByTestId('front-door');
        await seedSent(0);

        fireEvent.click(screen.getByTestId('front-door-invite'));
        fireEvent.change(screen.getByLabelText('Invite link or code'), { target: { value: 'BP-7K3X-9M2W' } });
        fireEvent.click(screen.getByTestId('your-invite-next'));
        await screen.findByTestId('name-step');
        fireEvent.change(screen.getByLabelText('What should we call you?'), { target: { value: 'Rowan' } });
        fireEvent.click(screen.getByTestId('name-step-join'));

        expect(await screen.findByTestId('join-held')).toHaveTextContent('may still go through');
        expect(probed(calls, identity.publicKey)).toBe(true);
        expect(await storedAccount()).toBeNull();
        expect(calls.some((c) => c.path.startsWith('/api/invite/redeem'))).toBe(false);
        expect(onComplete).not.toHaveBeenCalled();
    });
});

describe('one browser, one account on the welcome page too (review 4106962020, decision 1)', () => {
    it('another tab saves an account while this one is on the invite page: the invite never replaces it, and the page offers to open it', async () => {
        const calls = stubNode({ ...GLOBAL_OPEN, profile: 'local', features: { openJoin: false } }, {
            '/api/invite/check': () => json(200, { valid: true }),
        });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await screen.findByTestId('front-door');
        await importIdentity(identity); // another tab

        fireEvent.click(screen.getByTestId('front-door-invite'));
        fireEvent.change(screen.getByLabelText('Invite link or code'), { target: { value: 'BP-7K3X-9M2W' } });
        fireEvent.click(screen.getByTestId('your-invite-next'));
        await screen.findByTestId('name-step');
        fireEvent.change(screen.getByLabelText('What should we call you?'), { target: { value: 'Rowan' } });
        fireEvent.click(screen.getByTestId('name-step-join'));

        expect(await screen.findByTestId('welcome-held')).toHaveTextContent('Alice');
        expect(await storedAccount()).toMatchObject({ publicKey: identity.publicKey, mnemonic: identity.mnemonic });
        expect(calls.some((c) => c.path.startsWith('/api/invite/redeem'))).toBe(false);
        fireEvent.click(screen.getByRole('button', { name: 'Open Alice' }));
        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(onComplete.mock.calls[0][0]).toMatchObject({ publicKey: identity.publicKey });
    });

    it('a 12-word restore on the invite page after another tab saved an account: refused, and the page offers to open it', async () => {
        stubNode({ ...GLOBAL_OPEN, profile: 'local', features: { openJoin: false } });
        const onComplete = vi.fn();
        render(<WelcomePage onComplete={onComplete} />);
        await screen.findByTestId('front-door');
        await importIdentity(identity); // another tab

        fireEvent.click(screen.getByTestId('front-door-used-before'));
        fireEvent.click(await screen.findByRole('button', { name: /Recover with 12 Words/ }));
        fireEvent.change(await screen.findByLabelText('Recovery word 1'), { target: { value: generateMnemonic().join(' ') } });
        fireEvent.click(screen.getByRole('button', { name: 'Recover Identity' }));

        expect(await screen.findByTestId('welcome-held')).toHaveTextContent('Alice');
        expect((await storedAccount())?.publicKey).toBe(identity.publicKey);
        expect(onComplete).not.toHaveBeenCalled();
    });
});
