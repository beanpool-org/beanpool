/**
 * The wizard never says Done while the app still counts the profile unfinished for this community (PR #3416 review, item 2),
 * on the web: the Re-run Setup wizard (components/ProfileSetup.tsx), as the gates' "Set up profile" opens it
 * (ProfileGateModal -> onNavigate('profile-setup')), for a member with a name and no photo here.
 *
 * One table: the community asks for a photo or not (the node's Beans switch in the page's shared read, core postRulesFor),
 * times a photo picked or not. Each row says whether the photo step goes on, what is saved, and what the post gate (and,
 * where deals are on, the accept gate) answers afterwards, each read the gate's own way (pages/MapPage.tsx tryOpenComposer,
 * MarketplacePage's take-up button: lib/profile-status.ts getProfileStatus) from what the node holds once the wizard is done.
 * The loop (gate -> Set up profile -> Done -> the same gate) must be impossible in every row.
 *
 * The stored identity is real (an in-memory IndexedDB); the node's routes are mocked at lib/api, over one profile the
 * wizard's save writes and the gates read back.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import resolveConfig from 'tailwindcss/resolveConfig';
import { postRulesFor } from '@beanpool/core';
import { ProfileSetup } from './ProfileSetup';
import * as api from '../lib/api';
import { generateIdentity, importIdentity, type BeanPoolIdentity } from '../lib/identity';
import { memoryIndexedDB } from '../lib/memory-indexeddb';
import { getProfileStatus } from '../lib/profile-status';
import { communityInfoOnce } from '../lib/visitor-lobby-gate';

vi.mock('./OnboardingGuide', () => ({ OnboardingGuide: () => null }));
// What the node holds for the member: the wizard's save writes it, the gates read it.
const held = vi.hoisted(() => ({ avatar: null as string | null }));
vi.mock('../lib/api', () => ({
    updateMemberProfile: vi.fn(async (_pk: string, data: { avatar?: string | null }) => { held.avatar = data.avatar ?? null; return { success: true, profile: {} }; }),
    getMemberProfile: vi.fn(async () => ({ avatar: held.avatar, bio: '', contact: null })),
    registerMember: vi.fn(),
    nodeAddress: vi.fn(() => 'https://riverside.example.test'),
}));
// The page's shared read of /api/community/info: its features say whether Beans are on (and so whether a photo is asked).
const info = vi.hoisted(() => ({ beans: true as boolean, fails: false }));
vi.mock('../lib/visitor-lobby-gate', () => ({
    communityInfoOnce: vi.fn(async () => {
        if (info.fails) throw new Error('offline');
        return { features: { beans: info.beans } };
    }),
}));

const WAIT_LINE = 'Posting here needs a photo you choose.';
let saved: BeanPoolIdentity;

beforeEach(async () => {
    vi.clearAllMocks();
    held.avatar = null;
    info.beans = true;
    info.fails = false;
    localStorage.clear();
    vi.stubGlobal('indexedDB', memoryIndexedDB());
    saved = await generateIdentity('Rowan');
    await importIdentity(saved);
});
afterEach(() => {
    vi.unstubAllGlobals();
});

/** The post gate's answer, the gate's own way (pages/MapPage.tsx tryOpenComposer). */
async function postGateOpen(): Promise<boolean> {
    const [status, read] = await Promise.all([
        getProfileStatus(saved),
        Promise.resolve().then(() => communityInfoOnce()).catch(() => null),
    ]);
    if (!postRulesFor((read?.features as { beans?: unknown } | undefined)?.beans !== false).profilePhoto) status.missingAvatar = false;
    return !status.missingName && !status.missingAvatar;
}
async function openPhotoStep() {
    const onDone = vi.fn();
    render(<ProfileSetup identity={saved} onDone={onDone} onIdentityUpdated={vi.fn()} />);
    expect(await screen.findByText('📸 Choose your look')).toBeInTheDocument();
    // Let the community's read answer before reading the step.
    await waitFor(() => expect(communityInfoOnce).toHaveBeenCalled());
    await Promise.resolve();
    return onDone;
}
const next = () => screen.getByRole('button', { name: 'Next →' });
const waitLine = () => screen.queryByTestId('photo-step-wait');

type Row = { rule: 'on' | 'off'; picked: boolean; goesOn: boolean; saved: 'pick' | 'nothing saved'; postGate: boolean; acceptGate: boolean | 'no deals' };
// Where Beans are off the server switches deals off too (config/node-profile.ts), so the take-up button is not there.
const TABLE: Row[] = [
    { rule: 'on', picked: true, goesOn: true, saved: 'pick', postGate: true, acceptGate: true },
    // Next waits, and says why: nothing is saved, Done is never shown, and the member was never told Done.
    { rule: 'on', picked: false, goesOn: false, saved: 'nothing saved', postGate: false, acceptGate: false },
    { rule: 'off', picked: true, goesOn: true, saved: 'pick', postGate: true, acceptGate: 'no deals' },
    // Next goes on with the default picture the step shows; the post gate asks for none here. The photo did not change, so
    // Done sends none (sweep B1: a Save sends only what the member changed; it once sent `avatar: null` here).
    { rule: 'off', picked: false, goesOn: true, saved: 'nothing saved', postGate: true, acceptGate: 'no deals' },
];

describe('the web photo step: Next waits for a photo only where this community asks for one, and never sends the member round', () => {
    for (const row of TABLE) {
        it(`photo asked ${row.rule}, ${row.picked ? 'a photo picked' : 'nothing picked'}: ${row.goesOn ? 'goes on' : 'waits'}, saves ${row.saved}, post gate ${row.postGate ? 'open' : 'closed'}`, async () => {
            info.beans = row.rule === 'on';
            // Before: the post gate is what sent the member here (rule on) or would not have stopped them (rule off).
            expect(await postGateOpen()).toBe(row.rule === 'off');
            const onDone = await openPhotoStep();
            if (row.picked) fireEvent.click(screen.getAllByRole('button', { name: /Select .* avatar/ })[0]);
            await waitFor(() => expect(next().hasAttribute('disabled')).toBe(!row.goesOn));
            // The one line says why, exactly while Next waits.
            expect(waitLine()?.textContent ?? null).toBe(row.goesOn ? null : WAIT_LINE);
            fireEvent.click(next());
            if (row.goesOn) {
                fireEvent.click(await screen.findByRole('button', { name: 'Done ✓' }));
                await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
            } else {
                // Still the photo step: no Done anywhere.
                expect(screen.getByText('📸 Choose your look')).toBeInTheDocument();
                expect(screen.queryByRole('button', { name: 'Done ✓' })).toBeNull();
            }

            const sent = vi.mocked(api.updateMemberProfile).mock.calls.map(c => (c[1] as { avatar?: string | null }).avatar ?? null);
            if (row.saved === 'nothing saved') expect(sent).toEqual([]);
            else expect(sent).toEqual([expect.stringMatching(/^bundled:\/\//)]);
            expect(await postGateOpen()).toBe(row.postGate);
            if (row.acceptGate !== 'no deals') expect((await getProfileStatus(saved)).complete).toBe(row.acceptGate);
            // The loop: whenever Done let the member leave, the gate that sent them here lets them through.
            if (onDone.mock.calls.length > 0) {
                expect(await postGateOpen()).toBe(true);
                if (row.acceptGate !== 'no deals') expect((await getProfileStatus(saved)).complete).toBe(true);
            }
        });
    }

    it('photo asked, and this community already holds one: the step goes on without a new pick, and both gates stay open', async () => {
        held.avatar = 'data:image/jpeg;base64,AAAA';
        const onDone = vi.fn();
        render(<ProfileSetup identity={saved} onDone={onDone} onIdentityUpdated={vi.fn()} />);
        fireEvent.click(await screen.findByRole('button', { name: 'Next →' }));
        expect(await screen.findByText('📸 Choose your look')).toBeInTheDocument();
        expect(next()).not.toBeDisabled();
        expect(waitLine()).toBeNull();
        fireEvent.click(next());
        fireEvent.click(await screen.findByRole('button', { name: 'Done ✓' }));
        await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
        expect(await postGateOpen()).toBe(true);
        expect((await getProfileStatus(saved)).complete).toBe(true);
    });

    it('a community read that fails keeps the local rule, as the post gate does: the step waits for a photo', async () => {
        info.fails = true;
        info.beans = false;
        await openPhotoStep();
        await waitFor(() => expect(next()).toBeDisabled());
        expect(waitLine()!.textContent).toBe(WAIT_LINE);
        expect(await postGateOpen()).toBe(false);
    });
});

describe('the waiting line at 320 px wide with the text at 130 %, in light and in dark', () => {
    // The same palette reading as ProfileSetup.lastPhoto.test.tsx: each nature step through the set it is drawn in.
    const natureShades = async (set: 'light' | 'dark' | 'night') => {
        const { default: config, webSetVariableMap } = await import(/* @vite-ignore */ pathToFileURL(path.resolve(__dirname, '../../tailwind.config.js')).href);
        const vars = webSetVariableMap(set) as Record<string, string>;
        const steps = (resolveConfig(config).theme.colors as any).nature as Record<string, string>;
        return Object.fromEntries(Object.entries(steps).map(([step, value]) => {
            const ref = /^rgb\(var\((--bp-n-\d+)\) \/ <alpha-value>\)$/.exec(value);
            const ch = ref ? vars[ref[1]]?.split(' ').map(Number) : undefined;
            if (!ch || ch.length !== 3 || ch.some(c => !Number.isInteger(c))) throw new Error(`nature-${step} in ${set} is not a ramp channel: ${value}`);
            return [step, `#${ch.map(c => c.toString(16).padStart(2, '0')).join('')}`];
        })) as Record<string, string>;
    };
    const lum = (hex: string) => {
        const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

    it('the line wraps in the column, has a dark partner for its ink, reads at 4.5:1 on the page in each look, and sits right above Next', async () => {
        await openPhotoStep();
        const line = await screen.findByTestId('photo-step-wait');
        const classes = (line.getAttribute('class') ?? '').split(/\s+/);
        // No fixed width and no nowrap: a <p> in the 480 px column wraps at 320 px with the text at 130 %.
        expect(classes).toEqual(expect.arrayContaining(['text-sm', 'text-center', 'leading-relaxed', 'text-nature-700', 'dark:text-nature-200']));
        expect(classes.some(c => /^(w-|whitespace-nowrap|truncate)/.test(c))).toBe(false);
        expect(line.nextElementSibling).toBe(next());
        // The page is bg-white / dark:bg-nature-900 (ProfileSetup's own root).
        const light = await natureShades('light');
        expect(ratio(light['700'], '#ffffff')).toBeGreaterThanOrEqual(4.5);
        for (const set of ['dark', 'night'] as const) {
            const dark = await natureShades(set);
            expect(ratio(dark['200'], dark['900']), `the line in ${set}`).toBeGreaterThanOrEqual(4.5);
        }
    });
});
