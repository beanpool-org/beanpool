import { describe, it, expect, vi } from 'vitest';
import React from 'react';

// Host components as plain tags, so the tree can be walked without a device (vitest.config.ts).
vi.mock('react-native', () => ({
    Platform: { OS: 'android' },
    StyleSheet: { create: <T,>(s: T) => s },
    View: 'View',
    Text: 'Text',
    Pressable: 'Pressable',
    TouchableOpacity: 'TouchableOpacity',
}));

// The provider buttons draw SVG logos; only their titles matter here.
vi.mock('../../components/SsoButton', () => {
    const button = (name: string) => (props: { title: string; onPress: () => void }) =>
        React.createElement('SsoButton', { name, onPress: props.onPress }, props.title);
    return {
        AppleButton: button('apple'),
        GoogleButton: button('google'),
        FacebookButton: button('facebook'),
    };
});

import {
    COMMUNITY_SSO_GROUP_NOTE, KeeperProtectionPanel, NO_COPIES_ROW, SIGN_IN_COPY_OPENERS, SIGN_IN_COPY_WORDS_ONLY, SIGN_IN_ROW,
} from '../../components/KeeperProtectionPanel';
import { copiesRuleCardWords } from '../../components/CopiesRuleCardView';
import { noVault, useVault } from './fake-vault';
import { signOutQuestion, signOutSheet } from '@beanpool/core';
import { NoWordsNotice } from '../../components/NoWordsNotice';
import { protectionFrom } from '../protection-state';
import {
    NO_WORDS_WAY_BACK, NO_WORDS_MENU, NO_WORDS_CONNECT, SSO_WORDS_NOTE, noWordsBeforeWipe,
} from '../no-words-copy';

type Host = { type: string; props: Record<string, any>; children: Node[] };
type Node = Host | string;

/** Expands function components (these two have no hooks) down to host elements. */
function render(node: unknown): Node[] {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (typeof node === 'string' || typeof node === 'number') return [String(node)];
    if (Array.isArray(node)) return node.flatMap(render);
    const el = node as React.ReactElement<Record<string, any>>;
    if (el.type === React.Fragment) return render(el.props.children);
    if (typeof el.type === 'function') return render((el.type as (p: unknown) => unknown)(el.props));
    return [{ type: el.type as string, props: el.props, children: render(el.props.children) }];
}

/** Everything a member reads, one Text per line. */
function textOf(nodes: Node[]): string {
    const lines: string[] = [];
    const walk = (n: Node, inText: boolean): string => {
        if (typeof n === 'string') return n;
        const inner = n.children.map(c => walk(c, inText || n.type === 'Text' || n.type === 'SsoButton')).join('');
        if ((n.type === 'Text' || n.type === 'SsoButton') && !inText) { lines.push(inner); return ''; }
        return inner;
    };
    nodes.forEach(n => walk(n, false));
    return lines.join('\n');
}

function findAll(nodes: Node[], type: string): Host[] {
    const out: Host[] = [];
    const walk = (n: Node) => {
        if (typeof n === 'string') return;
        if (n.type === type) out.push(n);
        n.children.forEach(walk);
    };
    nodes.forEach(walk);
    return out;
}

const WORDS_ONLY = protectionFrom(null);
const COVERED = protectionFrom({
    enrolled: ['sso'], generation: 1, skipped: [], available: 1,
    enrolledSso: ['facebook'], threshold: 1, isSingleBlob: true,
});

function panel(protection: typeof WORDS_ONLY, hasWords: boolean, onProtectSso = vi.fn()) {
    return render(React.createElement(KeeperProtectionPanel, { protection, hasWords, onProtectSso, onDisconnectSso: vi.fn() }));
}

describe('what a phone with no 12 words is told', () => {
    it('the one line says why there are no words and what gets them back in', () => {
        expect(NO_WORDS_WAY_BACK).toBe(
            'This phone was restored with a sign-in, so it has no 12 words. A connected sign-in is how you get back in.');
        expect(noWordsBeforeWipe()).toBe(
            'This phone was restored with a sign-in, so it has no 12 words. Without a connected sign-in, you cannot get this account back.');
        expect(noWordsBeforeWipe('Alice')).toBe(
            'This phone was restored with a sign-in, so it has no 12 words for Alice. Without a connected sign-in, you cannot get Alice back.');
    });

    it('signing out never promises the words bring the account back', () => {
        // What this phone knows: no words here, none said kept, and the sign-ins looked for or not.
        for (const saidKept of [false, null]) {
            for (const [signIns, first] of [
                [[], 'This phone has no copy of your 12 words, and no sign-in is connected.'],
                [null, "This phone has no copy of your 12 words. We can't check right now whether a sign-in is connected."],
            ] as const) {
                const sheet = signOutSheet({ on: 'phone', wordsHere: false, saidKept, signIns });
                expect(sheet.kind).toBe('keep-way');
                expect(sheet.lines).toEqual([first, "If you sign out now, you can't get back in by yourself."]);
                expect(sheet.buttons.map((b) => b.action)).not.toContain('show-words');
                expect([sheet.title, ...sheet.lines, ...signOutQuestion().lines].join(' ')).not.toMatch(/To come back|bring|use your 12 words/);
            }
        }
        // With a sign-in that brings it back, the way back named is the sign-in, not words this phone never had.
        const back = signOutSheet({ on: 'phone', wordsHere: false, saidKept: false, signIns: ['Google'] });
        expect(back.kind).toBe('ready');
        expect(back.lines[1]).toBe('To come back, sign in with Google.');
        expect(back.lines.join(' ')).not.toMatch(/12 words/);
    });

    // Was `not.toMatch(/view/i)`: #1147 hid "View" on a phone without words. Marty, 2026-09-25: the row stays, under
    // the name it has on a phone with words, and opens the add form (view-words.test.ts). What that assertion was
    // for still holds, pinned exactly: the line under it says there is no copy here, so it never promises words.
    it('the Settings row keeps its name, and says this phone has no copy', () => {
        expect(NO_WORDS_MENU).toEqual({ title: 'View Recovery Phrase', sub: 'No copy on this phone yet. Tap to add your 12 words.' });
        expect(NO_WORDS_MENU.sub).not.toMatch(/view your|backup seed/i);
    });
});

describe('KeeperProtectionPanel on a phone with no 12 words', () => {
    it('says the one line instead of "your 12 words are your primary recovery", and offers every sign-in', () => {
        const onProtectSso = vi.fn();
        const tree = panel(WORDS_ONLY, false, onProtectSso);
        const text = textOf(tree);

        expect(text).toContain('Connect a sign-in');
        expect(text).toContain(NO_WORDS_WAY_BACK);
        // Nothing else mentions words the phone doesn't have.
        expect(text.replace(NO_WORDS_WAY_BACK, '')).not.toMatch(/12 words|primary recovery|written down/i);

        const buttons = findAll(tree, 'SsoButton');
        expect(buttons.map(b => b.props.name)).toEqual(['google', 'facebook']);
        buttons[1].props.onPress();
        expect(onProtectSso).toHaveBeenCalledWith('facebook', false);
    });

    it('covered: nothing on the panel mentions 12 words', () => {
        const text = textOf(panel(COVERED, false));
        expect(text).toContain('Facebook Connected');
        expect(text).not.toMatch(/12 words|written down/i);
        // Was "Any single connected account, plus your community hub, restores your account on a new phone. It only works
        // while your hub is running.": two keys, neither enough alone, when the server's operators can open the copy by
        // themselves (honest wording, 2026-10-01). The server keeps the copy; the sign-in brings the account back through it.
        expect(text).toContain(`${COMMUNITY_SSO_GROUP_NOTE} It only works while your community's server is running.`);
        expect(text).not.toMatch(/hub/i);
    });

    // Was "reads exactly as before", pinning "It does not hand your 12 words back". A sign-in connected from a
    // phone with the words now seals them too (keeper-enrolment.ts), so that sentence became untrue; the panel
    // now says which sign-ins give the words back, and everything else a member with words reads is unchanged.
    it('a phone with words is told which sign-ins give the words back, and otherwise reads as before', () => {
        const text = textOf(panel(WORDS_ONLY, true));
        expect(text).toContain('🔑 Your 12 words are your primary recovery');
        expect(text).toContain('Your 12 words are your primary key to your account. Write them down safely.');
        expect(text).toContain(`${COMMUNITY_SSO_GROUP_NOTE} ${SSO_WORDS_NOTE} It only works while your community's server is running, so keep the words written down.`);
        expect(COMMUNITY_SSO_GROUP_NOTE).toBe(
            "Connect more than one, in case you lose one. Any one of them brings your account back on a new phone, through your community's server, which keeps the copy.");
        expect(text).not.toMatch(/hub/i);
        expect(SSO_WORDS_NOTE).toBe('A sign-in connected on this version of the app brings your 12 words back too. One connected on an earlier version brings back your account without them: tap Connect again to include them.');
        expect(text).not.toMatch(/does not hand your 12 words back/);
        expect(text).not.toContain(NO_WORDS_WAY_BACK);

        expect(textOf(panel(COVERED, true))).toContain('so keep the words written down');
    });

    it('a connected sign-in can be connected again on a phone with words, to include them; never on one without', () => {
        const onProtectSso = vi.fn();
        const withWords = findAll(panel(COVERED, true, onProtectSso), 'TouchableOpacity');
        const again = withWords.find(b => b.props.accessibilityLabel === 'Connect Facebook again, to include your 12 words');
        expect(again).toBeDefined();
        expect(textOf([again!])).toBe('Connect again');
        again!.props.onPress();
        expect(onProtectSso).toHaveBeenCalledWith('facebook', false);
        // Disconnect is still there beside it.
        expect(withWords.map(b => b.props.accessibilityLabel)).toContain('Disconnect Facebook');

        const withoutWords = findAll(panel(COVERED, false), 'TouchableOpacity');
        expect(withoutWords.map(b => b.props.accessibilityLabel)).toEqual(['Disconnect Facebook']);
    });
});

// Recovery seal S3 (Marty, card sso-copy-lock, D-2 = a): under a connected sign-in, who can open the copy it keeps.
describe('KeeperProtectionPanel: who can open a sign-in copy', () => {
    it('the sentences, word for word: the operators can, a stolen database cannot, the words alone keep everyone else out', () => {
        expect(SIGN_IN_COPY_OPENERS).toBe(
            "The people who run your community's server can open the copy of your account kept for your sign-in, because their server checks your sign-in. A stolen copy of the server's database can't, once the server has been updated for it.");
        expect(SIGN_IN_COPY_WORDS_ONLY).toBe('If you would rather nobody but you could get in, use only your 12 words.');
    });

    it('under a connected sign-in on a phone with words: all of it, after the sign-in and before the not-a-login note', () => {
        const text = textOf(panel(COVERED, true));
        const line = `${SIGN_IN_COPY_OPENERS} ${SIGN_IN_COPY_WORDS_ONLY}`;
        expect(text.split('\n')).toContain(line);
        expect(text.indexOf('Facebook Connected')).toBeLessThan(text.indexOf(line));
        expect(text.indexOf(line)).toBeLessThan(text.indexOf('This is not a login'));
    });

    it('on a phone with no 12 words: who can open it, and never "use only your 12 words"', () => {
        const text = textOf(panel(COVERED, false));
        expect(text.split('\n')).toContain(SIGN_IN_COPY_OPENERS);
        expect(text).not.toContain(SIGN_IN_COPY_WORDS_ONLY);
    });

    // Android lists no Apple button, but a member who connected Apple on an iPhone still has a copy on the server.
    it('covered by a sign-in this phone lists no button for (Apple on Android): still says who can open its copy', () => {
        const appleOnly = protectionFrom({
            enrolled: ['sso'], generation: 1, skipped: [], available: 1,
            enrolledSso: ['apple'], threshold: 1, isSingleBlob: true,
        });
        expect(appleOnly.state).toBe('covered');
        const withWords = textOf(panel(appleOnly, true));
        expect(withWords).not.toContain('Apple Connected');
        expect(withWords.split('\n')).toContain(`${SIGN_IN_COPY_OPENERS} ${SIGN_IN_COPY_WORDS_ONLY}`);
        const withoutWords = textOf(panel(appleOnly, false));
        expect(withoutWords.split('\n')).toContain(SIGN_IN_COPY_OPENERS);
        expect(withoutWords).not.toContain(SIGN_IN_COPY_WORDS_ONLY);
    });

    it('with no sign-in connected, nothing: there is no copy to talk about', () => {
        expect(textOf(panel(WORDS_ONLY, true))).not.toContain(SIGN_IN_COPY_OPENERS);
        expect(textOf(panel(WORDS_ONLY, false))).not.toContain(SIGN_IN_COPY_OPENERS);
    });

    it('covered with one sign-in: the footnote no longer says the server cannot open it alone', () => {
        const text = textOf(panel(COVERED, true));
        expect(text).not.toMatch(/Neither of them can open/);
        // Was "Your sign-in account can't restore your account alone — it takes your community's server too.": that read
        // as a lock needing both, when the server's operators can open the copy alone (honest wording, 2026-10-01).
        expect(text).toContain("Protected by your sign-in account. It brings your account back, through your community's server, which keeps the copy.");
        expect(text).not.toMatch(/can't restore your account alone/);
    });

    it('covered with two sign-ins: the footnote names no hub, and says the server keeps the copy', () => {
        const two = protectionFrom({
            enrolled: ['sso'], generation: 1, skipped: [], available: 2,
            enrolledSso: ['google', 'facebook'], threshold: 1, isSingleBlob: true,
        });
        expect(two.state).toBe('covered');
        const text = textOf(panel(two, true));
        expect(text).toContain("Protected by 2 sign-in accounts. Any one of them brings your account back, through your community's server, which keeps the copy.");
        expect(text).not.toMatch(/hub/i);
    });
});

// Vault rethink VR0: a build with no vault configured reads exactly as before. Account Protection's waysBack too.
// The row's own sentences, but moreThanOne: that one opens a build without a vault's group note too (COMMUNITY_SSO_GROUP_NOTE).
const VAULT_ONLY = Object.entries(SIGN_IN_ROW).filter(([k]) => k !== 'moreThanOne').map(([, v]) => v);

describe('KeeperProtectionPanel, VR0: a build without a key vault draws none of the vault sign-in row', () => {
    it('no row, no "Who can open it", and the sign-in group as it was, with waysBack or without', () => {
        for (const protection of [WORDS_ONLY, COVERED]) {
            for (const hasWords of [true, false]) {
                const plain = textOf(panel(protection, hasWords));
                const waysBack = textOf(render(React.createElement(KeeperProtectionPanel, { protection, hasWords, onProtectSso: vi.fn(), onDisconnectSso: vi.fn(), waysBack: true })));
                expect(waysBack).toBe(plain);
                for (const line of VAULT_ONLY) expect(plain).not.toContain(line);
                expect(plain).toContain('Sign-In Recovery Providers (1-of-N)');
                expect(plain).toContain(COMMUNITY_SSO_GROUP_NOTE);
                expect(plain).not.toMatch(/key vault|Iceland/);
            }
        }
    });
});

// The join's way back (onboarding S4): "Link a sign-in" opens the sign-in group alone in a build without a vault too, never the
// "primary recovery" heading and its sentence again; covered, or with no words, it draws as before.
describe('KeeperProtectionPanel rowAlone (the join\'s way back), in a build without a key vault', () => {
    it('the sign-in group alone where no sign-in covers the account and the phone has the words; else as before', () => {
        const alone = textOf(render(React.createElement(KeeperProtectionPanel, { protection: WORDS_ONLY, hasWords: true, onProtectSso: vi.fn(), rowAlone: true })));
        expect(alone).not.toContain('Your 12 words are your primary recovery');
        expect(alone).toContain('Sign-In Recovery Providers (1-of-N)');
        expect(alone).toContain(COMMUNITY_SSO_GROUP_NOTE);
        for (const [protection, hasWords] of [[COVERED, true], [COVERED, false], [WORDS_ONLY, false]] as const) {
            const plain = textOf(render(React.createElement(KeeperProtectionPanel, { protection, hasWords, onProtectSso: vi.fn() })));
            const withIt = textOf(render(React.createElement(KeeperProtectionPanel, { protection, hasWords, onProtectSso: vi.fn(), rowAlone: true })));
            expect(withIt).toBe(plain);
        }
    });
});

describe('NoWordsNotice', () => {
    it('way back: the one line, and a way on to Account Protection', () => {
        const onPress = vi.fn();
        const tree = render(React.createElement(NoWordsNotice, { kind: 'way-back', action: { label: NO_WORDS_CONNECT, onPress } }));

        expect(textOf(tree)).toBe(`🔑 ${NO_WORDS_WAY_BACK}\n🛡️ ${NO_WORDS_CONNECT}`);
        const [button] = findAll(tree, 'Pressable');
        expect(button.props.accessibilityRole).toBe('button');
        expect(button.props.accessibilityLabel).toBe('Connect a sign-in');
        button.props.onPress();
        expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('before a wipe: says the account cannot come back without a connected sign-in, by name where given', () => {
        expect(textOf(render(React.createElement(NoWordsNotice, { kind: 'before-wipe' }))))
            .toBe(`⚠️ ${noWordsBeforeWipe()}`);
        expect(textOf(render(React.createElement(NoWordsNotice, { kind: 'before-wipe', name: 'Alice' }))))
            .toBe('⚠️ This phone was restored with a sign-in, so it has no 12 words for Alice. Without a connected sign-in, you cannot get Alice back.');
    });

    it('no action, no button (a screen that cannot reach Account Protection)', () => {
        expect(findAll(render(React.createElement(NoWordsNotice, { kind: 'before-wipe' })), 'Pressable')).toEqual([]);
    });
});

// The key vault isn't running (measured 28 Nov 2026: no build sets EXPO_PUBLIC_BEANPOOL_VAULT_URL), so a build without one
// never names it: not where a community keeps no copies (its rule reaches every build), and not on Home's card for a change
// to or from that rule (utils/copies-rule.ts: the one change a build without a vault is told of). A vault build keeps its words.
describe('a build without a key vault names no vault where a community keeps no copies, or on the rule card', () => {
    const noCopies = (hasWords: boolean) => textOf(render(React.createElement(KeeperProtectionPanel, {
        protection: WORDS_ONLY, hasWords, copiesAt: 'none', onProtectSso: vi.fn(),
    })));

    it('Nowhere: the community keeps no copies, so no sign-in can be linked; the vault is not named', () => {
        for (const hasWords of [true, false]) {
            const text = noCopies(hasWords);
            expect(text).toContain(NO_COPIES_ROW.keepsNoneNoVault);
            expect(text).not.toContain(NO_COPIES_ROW.keepsNone);
            expect(text).not.toMatch(/key vault|Iceland/);
        }
    });

    it("Home's card, to Nowhere and to the community's own server: the vault is not named", () => {
        for (const to of ['none', 'community'] as const) {
            const w = copiesRuleCardWords(to, 'Riverside');
            expect(`${w.title} ${w.body}`).not.toMatch(/key vault|Iceland/);
        }
        expect(copiesRuleCardWords('none', 'Riverside').body).toBe("Riverside no longer keeps copies of members' accounts. Yours stay where they are until you remove them.");
        expect(copiesRuleCardWords('community', 'Riverside').body).toBe("A sign-in you link here keeps its copy on Riverside's own server. A copy you already have stays where it is until you move or remove it.");
    });

    it('a build with a vault keeps its words: the row and the card say the community does not use the vault', () => {
        useVault();
        try {
            expect(noCopies(true)).toContain(NO_COPIES_ROW.keepsNone);
            expect(copiesRuleCardWords('none', 'Riverside').body).toMatch(/doesn't use BeanPool's key vault/);
            expect(copiesRuleCardWords('community', 'Riverside').body).toMatch(/not at BeanPool's key vault/);
            expect(copiesRuleCardWords('vault', 'Riverside').body).toContain("BeanPool's key vault, a separate server outside any community.");
        } finally {
            noVault();
        }
    });
});
