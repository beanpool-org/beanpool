/**
 * utils/chat-line-words.ts translates, by its exact English, what the phone's key and encryption code writes (that code
 * never reaches the words layer). Each sentence is written there again, so here each one is held to the source it
 * stands for: a sentence changed in db.ts, dm-crypto.ts or the group chat's key and line code fails this test, rather
 * than quietly showing English in every other language. A member's own words are never touched.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} } }));
vi.mock('../node-post', () => ({ signedGet: async () => ({}), signedPost: async () => ({}), anchorUrl: async () => null }));

import {
    pseudoLocalise, setLanguage, DM_LINE_DELETED_TEXT, DM_LINE_NOT_ENCRYPTED_TEXT, DM_LINE_NOT_VERIFIED_TEXT, dmLineMarkText, dmQuoteLabel,
    dealChatLine, hundredthsAsDecimalText, type Catalog, type UiLang,
} from '@beanpool/core';
import { chatAuthorWords, chatLineWords, chatPreviewWords } from '../chat-line-words';
import { GROUP_LINE_FORMER_MEMBER, GROUP_LINE_NOT_IN_GROUP, GROUP_LINE_UNVERIFIED_NAME, earlierKeyDetails, nameSigner, type DisplayRosterRow } from '../group-line-display';
import { groupChatShownLines } from '../group-chat-lines';
import { lockedHistoryRowText } from '../group-history-unlock';
import { KEY_CHANGED_DETAILS, markKeyChanged } from '../name-key-memory';

const UTILS = path.resolve(__dirname, '..');
const source = (file: string) => fs.readFileSync(path.join(UTILS, file), 'utf8');

/** Every `export const NAME = '…'` (or "…") sentence of a file. */
function exportedSentences(file: string): Record<string, string> {
    const out: Record<string, string> = {};
    for (const m of source(file).matchAll(/^export const (\w+)\s*=\s*(['"])((?:\\.|(?!\2).)*)\2;/gm)) out[m[1]] = m[3].replace(/\\(['"\\])/g, '$1');
    return out;
}

afterEach(() => setLanguage('en'));

/** In the pseudo-locale a known sentence comes back bracketed (through t()); an unknown one exactly as given. */
function known(text: string): boolean {
    setLanguage('xx');
    try {
        const shown = chatLineWords(text);
        return shown !== text && /^\[.*\]$/su.test(shown);
    } finally {
        setLanguage('en');
    }
}

describe('every sentence the key and line code writes is in the table', () => {
    const groups: Array<[string, string[]]> = [
        ['group-chat-lines.ts', ['GROUP_CHAT_OLD_NODE_NOTICE', 'GROUP_CHAT_LOCKED_NOTICE', 'GROUP_CHAT_LOCK_LOST_TEXT', 'GROUP_CHAT_NOT_MEMBER_TEXT', 'GROUP_KEYS_FOR_DM_TEXT', 'GROUP_EDIT_NO_KEY_TEXT', 'GROUP_EDIT_LINE_GONE_TEXT', 'GROUP_REPORT_NO_KEY_TEXT', 'GROUP_LINE_UNSEALED_DETAILS']],
        ['group-line-display.ts', ['GROUP_LINE_UNVERIFIED_NAME', 'GROUP_LINE_UNVERIFIED_TEXT', 'GROUP_LINE_UNVERIFIED_DETAILS', 'GROUP_LINE_FORMER_MEMBER', 'GROUP_LINE_NOT_IN_GROUP', 'GROUP_LINE_WAITING_KEY_TEXT']],
        ['group-chat-keys.ts', ['GROUP_KEY_ROLLBACK_TEXT', 'GROUP_KEY_WAITING_TEXT', 'GROUP_KEY_MISSING_TEXT', 'GROUP_KEYS_UNOPENABLE_TEXT', 'GROUP_KEY_ROSTER_TEXT', 'GROUP_KEY_ROSTER_UNREAD_TEXT', 'GROUP_KEY_STORE_UNREAD_TEXT']],
        ['group-history-unlock.ts', ['LOCKED_HISTORY_SHEET_TITLE', 'LOCKED_HISTORY_SHEET_BODY', 'LOCKED_OWN_LINE_TEXT', 'LOCKED_HISTORY_WORDS', 'LOCKED_HISTORY_ASK', 'LOCKED_HISTORY_KEEP', 'NEW_PHONE_CONFIRM_MENU']],
        ['name-key-memory.ts', ['KEY_CHANGED_HINT', 'KEY_CHANGED_DETAILS']],
    ];
    for (const [file, names] of groups) {
        it(`${file}: ${names.length} sentences`, () => {
            const sentences = exportedSentences(file);
            for (const name of names) {
                expect(sentences[name], `${file} ${name}`).toBeTruthy();
                expect(known(sentences[name]), `${file} ${name}: ${sentences[name]}`).toBe(true);
            }
        });
    }

    it('core dm-crypto.ts: the stand-ins for a DM line, the marks under one, and who a quote is from', () => {
        for (const s of [DM_LINE_NOT_VERIFIED_TEXT, DM_LINE_NOT_ENCRYPTED_TEXT, DM_LINE_DELETED_TEXT]) expect(known(s), s).toBe(true);
        for (const mark of ['out-of-order', 'moved', 'from-admins'] as const) expect(known(dmLineMarkText(mark)!), mark).toBe(true);
        for (const from of ['admins', 'notice', 'nobody'] as const) expect(known(dmQuoteLabel(from)), from).toBe(true);
    });

    it('utils/db.ts: a preview with no words to show, a line it can\'t open, and a trade\'s lines (read from its source)', () => {
        const db = source('db.ts');
        for (const s of ['[Message]', 'Started conversation', '🔒 Encrypted message', '[Unreadable message]', '[Encrypted — update your app to read]']) {
            expect(db, s).toContain(`'${s}'`);
            expect(known(s), s).toBe(true);
        }
        // formatSystemMessage writes `${beansStr} …` with beansStr "<amount> Beans" or "Beans".
        expect(db).toContain('`${beansStr} held in trust.`');
        expect(db).toContain('`Payment of ${beansStr} released to you.`');
        expect(db).toContain('`Payment of ${beansStr} released to the provider.`');
        // Exactly one Bean is written in the singular (the walk of 28 Dec), and matched back below.
        expect(db).toContain("const beansStr = amount ? `${amount} ${amount === '1' ? 'Bean' : 'Beans'}` : 'Beans';");
        // A free deal's start and end are core's sentences, never "Payment of Beans released" (walk of 28 Dec), and known here,
        // so the label before one ("Notice: …") is in the member's language too.
        for (const type of ['ESCROW_FUNDED', 'ESCROW_RELEASED']) {
            const said = dealChatLine(type, { amount_c: 0 })!;
            expect(db, type).toContain(`if (meta?.amount_c === 0) return '${said}';`);
            expect(known(said), type).toBe(true);
        }
        // A cancelled deal's line is drawn from its data (core dealChatLine), already in the member's language: not matched back.
        expect(db).toContain("return dealChatLine('ESCROW_CANCELLED', meta, myPubkey) as string;");
        for (const s of ['1 Bean held in trust.', 'Payment of 1 Bean released to you.', 'Payment of 1 Bean released to the provider.', '5 Beans held in trust.', 'Beans held in trust.', 'Payment of 12.5 Beans released to you.', 'Payment of Beans released to the provider.']) {
            expect(known(s), s).toBe(true);
        }
        expect(db).toContain("`From your community's admins: ${lastView.text}`");
        expect(db).toContain("`${dmQuoteLabel('notice')}: ${displayMsg}`");
    });

    it('utils/db.ts: why a line wasn\'t sent or changed and why a chat didn\'t open, as the chat screen shows them (read from its source)', () => {
        const db = source('db.ts');
        for (const s of [
            'You are off-grid. Please connect to a BeanPool Node to send messages.', 'You are off-grid. Please connect to a BeanPool Node to edit messages.',
            'You are off-grid. Please connect to a BeanPool Node.', 'Failed to deliver message.', 'Failed to send image.',
            'Could not open this group chat.', 'Could not open this enterprise chat.',
            'This phone has switched community since this chat was opened.',
        ]) {
            expect(db, s).toContain(`'${s}'`);
            expect(chatLineWords(s), s).toBe(s);
            expect(known(s), s).toBe(true);
        }
        // A photo in an event's or an enterprise's chat (DESIGN-group-chat-photos-fable.md §4); its apostrophe makes it double-quoted.
        const noPhotos = "Photos can't be sent in this chat.";
        expect(db).toContain(`const PHOTOS_NOT_IN_THIS_CHAT_TEXT = "${noPhotos}";`);
        expect(chatLineWords(noPhotos)).toBe(noPhotos);
        expect(known(noPhotos)).toBe(true);
        // A voice message where none goes, one core refused to seal, and the send's own failure (slice V3).
        const noVoice = "Voice messages can't be sent in this chat.";
        const cantSend = "This voice message can't be sent. Record it again.";
        expect(db).toContain(`const VOICE_NOT_IN_THIS_CHAT_TEXT = "${noVoice}";`);
        expect(db).toContain(`const VOICE_CANT_SEND_TEXT = "${cantSend}";`);
        expect(db).toContain(`'Failed to send the voice message.'`);
        expect(db).toContain(`displayMsg = '🎤 Voice message';`);
        for (const s of [noVoice, cantSend, 'Failed to send the voice message.', '🎤 Voice message']) {
            expect(chatLineWords(s), s).toBe(s);
            expect(known(s), s).toBe(true);
        }
        // signedRequestWithMethod's refusal with no words of the node's, by its status.
        expect(db).toContain('`Request failed: ${res.status}`');
        expect(known('Request failed: 502')).toBe(true);
        // A read its deadline ended (readWithDeadline, #3376 max review N4): the words for no answer, never a raw "timed out".
        expect(db).toContain("const READ_GAVE_UP_TEXT = 'Could not reach the node.';");
        expect(db).toContain('return new Error(READ_GAVE_UP_TEXT);');
        expect(chatLineWords('Could not reach the node.')).toBe('Could not reach the node.');
        expect(known('Could not reach the node.')).toBe(true);
        setLanguage('pt', [{ 'You are off-grid. Please connect to a BeanPool Node to send messages.': 'Está sem ligação. Ligue-se a um nó BeanPool para enviar mensagens.' }]);
        expect(chatLineWords('You are off-grid. Please connect to a BeanPool Node to send messages.')).toBe('Está sem ligação. Ligue-se a um nó BeanPool para enviar mensagens.');
    });

    it('the sentences with a number, a name or a date in them, from the functions that write them', () => {
        for (const n of [1, 3]) expect(known(lockedHistoryRowText(n)), lockedHistoryRowText(n)).toBe(true);
        expect(known(earlierKeyDetails('Ana', '2026-10-03T00:00:00Z'))).toBe(true);
        expect(known(earlierKeyDetails('Ana', 'not a date'))).toBe(true);
        expect(known('The node answered 503.')).toBe(true);
    });
});

describe('what it gives back', () => {
    it('in English, every sentence exactly as written', () => {
        for (const s of ['5 Beans held in trust.', DM_LINE_NOT_VERIFIED_TEXT, lockedHistoryRowText(3), earlierKeyDetails('Ana', '2026-10-03T00:00:00Z'), 'Notice: 🔒 Encrypted message', KEY_CHANGED_DETAILS, `${earlierKeyDetails('Ana', '2026-10-03T00:00:00Z')} ${KEY_CHANGED_DETAILS}`]) {
            expect(chatLineWords(s)).toBe(s);
        }
    });

    it('in another language, the parts of a sentence it fills in keep what they hold', () => {
        setLanguage('xx');
        // db.ts writes the figure as whole hundredths in plain ASCII (core hundredthsAsDecimalText: 1250 is "12.50"); the line
        // keeps it, written as core formatHundredths writes it.
        expect(chatLineWords('Payment of 12.50 Beans released to you.')).toBe(pseudoLocalise('Payment of {n} Beans released to you.').replace('{n}', '12.50'));
        expect(chatLineWords(earlierKeyDetails('Ana', '2026-10-03T00:00:00Z'))).toContain('Ana');
        // A notice holding a stand-in: both in the member's language.
        expect(chatLineWords('Notice: 🔒 Encrypted message')).toBe(pseudoLocalise('Notice: {text}').replace('{text}', pseudoLocalise('🔒 Encrypted message')));
        // A label over words this table doesn't know (a member's, the admins', the node's): the whole line exactly as given,
        // never a translated label over someone's words.
        expect(chatLineWords("From your community's admins: bring a chair")).toBe("From your community's admins: bring a chair");
        expect(chatLineWords('Notice: bring gloves')).toBe('Notice: bring gloves');
        // A label over a known line: both in the member's language.
        expect(chatLineWords('Notice: 5 Beans held in trust.')).toBe(pseudoLocalise('Notice: {text}').replace('{text}', pseudoLocalise('{n} Beans held in trust.').replace('{n}', '5')));
    });

    it('a trade\'s line with its figure reads as core\'s deal line does, at 1 Bean and at 2.5, in every language tried', () => {
        // The chat screen shows db.ts formatSystemMessage's English (`${hundredthsAsDecimalText(amount_c)} Beans …`, its source
        // held above) matched back here; the phone's Home card and every web screen draw the same line from its data (core
        // dealChatLine). One line, two paths: they must agree, "1 Bean held in trust." on both (#3457's singulars).
        const ME = 'a'.repeat(64);
        const OTHER = 'b'.repeat(64);
        const rows: Array<[string, Record<string, unknown>, (figure: string) => string]> = [
            ['ESCROW_FUNDED', {}, (f) => `${f} Beans held in trust.`],
            ['ESCROW_RELEASED', { sellerPubkey: ME }, (f) => `Payment of ${f} Beans released to you.`],
            ['ESCROW_RELEASED', { sellerPubkey: OTHER }, (f) => `Payment of ${f} Beans released to the provider.`],
        ];
        const read = (dir: string, lang: string) => JSON.parse(fs.readFileSync(path.resolve(__dirname, dir, `${lang}.json`), 'utf8')) as Catalog;
        // As the phone loads them (utils/words-catalogs.ts catalogsFor): its own catalog, then core's.
        const catalogs = (lang: UiLang): Catalog[] => (lang === 'en' || lang === 'xx' ? [] : [read('../../words', lang), read('../../../../packages/beanpool-core/words', lang)]);
        for (const lang of ['en', 'xx', 'fr', 'ru', 'ar'] as UiLang[]) {
            setLanguage(lang, catalogs(lang));
            for (const [type, data, english] of rows) {
                for (const c of [100, 250]) {
                    expect(chatLineWords(english(hundredthsAsDecimalText(c))), `${lang} ${type} ${c}`).toBe(dealChatLine(type, { ...data, amount_c: c }, ME));
                }
            }
        }
        setLanguage('en');
        expect(chatLineWords(`${hundredthsAsDecimalText(100)} Beans held in trust.`)).toBe('1 Bean held in trust.');
        expect(chatLineWords(`Payment of ${hundredthsAsDecimalText(250)} Beans released to you.`)).toBe('Payment of 2.50 Beans released to you.');
    });

    it('a changed key\'s details after the note a line already had: two sentences, the details never inside the first one\'s date', () => {
        setLanguage('xx');
        const earlier = earlierKeyDetails('Ana', '2026-10-03T00:00:00Z');
        const [alone, after] = markKeyChanged([
            { senderId: 'k', authorName: 'Ana', integrityNote: null },
            { senderId: 'k', authorName: 'Ana', integrityNote: earlier },
        ], new Set(['k']));
        expect(alone.integrityNote).toBe(KEY_CHANGED_DETAILS);
        expect(after.integrityNote).toBe(`${earlier} ${KEY_CHANGED_DETAILS}`);
        expect(chatLineWords(alone.integrityNote)).toBe(pseudoLocalise(KEY_CHANGED_DETAILS));
        expect(chatLineWords(after.integrityNote)).toBe(pseudoLocalise('{note} {details}').replace('{note}', chatLineWords(earlier)).replace('{details}', pseudoLocalise(KEY_CHANGED_DETAILS)));
        expect(chatLineWords(after.integrityNote)).not.toContain('This phone knew');
        // After words this table doesn't know (a member's), the whole line exactly as given.
        expect(chatLineWords(`see you then ${KEY_CHANGED_DETAILS}`)).toBe(`see you then ${KEY_CHANGED_DETAILS}`);
    });

    it('a Talk row\'s preview: translated only when BeanPool wrote it (db.ts getConversations lastMessageFromApp)', () => {
        setLanguage('xx');
        // A member's words, or a row that doesn't say: exactly as given, even word for word a sentence of the table.
        expect(chatPreviewWords({ lastMessage: 'Keep them locked', lastMessageFromApp: false })).toBe('Keep them locked');
        expect(chatPreviewWords({ lastMessage: 'Keep them locked' })).toBe('Keep them locked');
        // BeanPool's own line: in the member's language.
        expect(chatPreviewWords({ lastMessage: 'Keep them locked', lastMessageFromApp: true })).toBe(pseudoLocalise('Keep them locked'));
        expect(chatPreviewWords({ lastMessage: '5 Beans held in trust.', lastMessageFromApp: true })).toBe(pseudoLocalise('{n} Beans held in trust.').replace('{n}', '5'));
        expect(chatPreviewWords({ lastMessage: null, lastMessageFromApp: true })).toBeNull();
    });

    it('a member\'s own words, and anything it doesn\'t know, exactly as given', () => {
        setLanguage('xx');
        for (const s of ['see you at the hall', 'Beans held in trust', '5 Beans held in trust. Thanks!', '', 'Unverified?']) expect(chatLineWords(s)).toBe(s);
        expect(chatLineWords(null)).toBeNull();
        expect(chatLineWords(undefined)).toBeUndefined();
    });
});

describe('who a group chat line is from', () => {
    const DOV = 'd0'.repeat(32);
    const KOFI = 'c0'.repeat(32);
    /** A sealed line as the node serves it, drawn by the real groupChatShownLines, its signer named by the real nameSigner. */
    function authorOf(signer: string, line: { authorPubkey: string; authorCallsign: string | null }, roster: DisplayRosterRow[]): string | null | undefined {
        const raw = { id: 'l1', ...line, type: 'text', nonce: 'group-xc20p-v1:abc', ciphertext: 'sealed', timestamp: '2026-10-18T09:00:00Z' };
        const views = new Map([['l1', {
            hidden: false, text: 'see you at the hall', ...nameSigner(signer, line, { roster }),
            unverified: false, waitingKey: false, signer, after: null, epoch: 1,
        }]]);
        const [shown] = groupChatShownLines([raw], { locked: true, thread: { views, waitingForNextKey: false }, me: 'me-key', kind: 'group' });
        return shown.authorName;
    }

    it('someone who has left: the node\'s name for them as given, and "no longer in this group" in the member\'s language', () => {
        const label = authorOf(DOV, { authorPubkey: DOV, authorCallsign: 'Dov' }, []);
        expect(label).toBe(`Dov · ${GROUP_LINE_NOT_IN_GROUP}`);
        expect(chatAuthorWords(label)).toBe(label);
        setLanguage('xx');
        expect(chatAuthorWords(label)).toBe(pseudoLocalise('{name} · no longer in this group').replace('{name}', 'Dov'));
        // A key nobody names: the phone's own stand-in, as is a line that opens under neither key.
        const nobody = authorOf(DOV, { authorPubkey: KOFI, authorCallsign: 'Kofi' }, []);
        expect(nobody).toBe(GROUP_LINE_FORMER_MEMBER);
        expect(chatAuthorWords(nobody)).toBe(pseudoLocalise(GROUP_LINE_FORMER_MEMBER));
        expect(chatAuthorWords(GROUP_LINE_UNVERIFIED_NAME)).toBe(pseudoLocalise(GROUP_LINE_UNVERIFIED_NAME));
    });

    it('a member\'s name exactly as written, even one spelled like a line the table knows', () => {
        setLanguage('xx');
        for (const callsign of ['Notice', 'Not confirmed', "Your community's admins", '(key changed)', 'Kofi']) {
            const label = authorOf(KOFI, { authorPubkey: KOFI, authorCallsign: 'node says' }, [{ memberPubkey: KOFI, callsign } as DisplayRosterRow]);
            expect(label).toBe(callsign);
            expect(chatAuthorWords(label)).toBe(callsign);
        }
        expect(chatAuthorWords(null)).toBeNull();
        expect(chatAuthorWords(undefined)).toBeUndefined();
    });
});
