// plain-words.test.mjs — the plain-words check (plain-words.mjs; DESIGN-account-safety-words-2612-fable.md §3.4, slice
// AS15). Run by words.test.mjs (test-all.sh's "words" check). `words.mjs lint` fails on a new listed word too.
//
// After rewording sentences, take the ones now clean off the list (this never adds):
//     WORDS_SHRINK=1 node --test scripts/words/plain-words.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, baselineAt, baselineBase, extractRepoOnce } from './words.mjs';
import {
    EXEMPT_FILES, PLAIN_AREAS, PLAIN_RULES, PLAIN_WORDS_BASELINE, explain, plainWordsBreaks, plainWordsCompare, unexplainedPlainRises,
} from './plain-words.mjs';
import { ruleBreaks, rows, shrinkAsked, shrinkList } from './word-rules.mjs';
import { readGlossary } from './glossary.mjs';

const extracted = extractRepoOnce();
const now = plainWordsBreaks(extracted);
const file = path.join(ROOT, PLAIN_WORDS_BASELINE);
const committed = () => JSON.parse(fs.readFileSync(file, 'utf8'));
if (shrinkAsked()) shrinkList(file, now);

const call = (text, at = 'apps/native/app/x.tsx:1', fn = 't') => ({ fn, text, at });
const phone = (...calls) => [{ name: 'native', calls }];

test('each plain-words rule, case by case: what a member should not read and what is ordinary English', () => {
    const breaking = (text) => PLAIN_RULES.filter((r) => r.breaks(text)).map((r) => r.name);
    const table = [
        ['{n} members on this node', ['node']],
        ['Your node’s address', ['node']],
        ['Ask the nodes', ['node']],
        ['Nodejs and anode', []],
        ['{node} members here', []],
        ['Search callsign or public key...', ['callsign', 'public key']],
        ['Your Callsigns', ['callsign']],
        ['Call sign', ['callsign']],
        ['Paste the pubkey', ['pubkey']],
        ['Reveal raw private key', ['private key']],
        ['Permanently Purge Account', ['purge']],
        ['Account data purged.', ['purge']],
        ['View your 12-word backup seed', ['seed']],
        ['Seeds, seedlings and compost', []],
        ['View Recovery Phrase', ['recovery phrase']],
        ['Show My 12 Recovery Words', ['recovery words']],
        ['Finalizing Local SQLite Database Cache', ['SQLite']],
        ['Ed25519 secret', ['Ed25519']],
        ['Advanced / Subsystem', ['subsystem']],
        ['You are off-grid.', ['off-grid']],
        ['✨ Generate Offline Tickets', ['ticket']],
        ['Switch between your accounts', ['your accounts']],
        ['Your account', []],
        ['You are in Guest Mode', ['Guest Mode']],
        ['Register your identity to join', ['register your identity']],
        ['Vote registered', []],
        ['Your master key is safe', ['master key']],
        ['Your primary key to your account', ['primary key']],
        ['Sign-In Recovery Providers (1-of-N)', ['recovery provider']],
        ['A connected sign-in provider', ['sign-in provider']],
        ['{provider} sign-in connected', []],
        ['operator-assisted re-enrolment', ['re-enrolment']],
        ['Submits code to re-enroll this device', ['re-enrolment']],
        ['Your node did not send a sign-in nonce.', ['node', 'nonce']],
        ['No subject claim (sub).', ['subject claim']],
        ['Search benchmark community prices', ['benchmark']],
        ['No bond required', ['bond']],
        ['Bondi market', []],
        ['Weaving strong social bonds across community members', []],
        ['Off-grid power', []],
        ['N votes cost N×N', ['N×N']],
        ['{n}×{n} tiles', []],
        ['It does not confer trust.', ['confer']],
        ['A conference room', []],
    ];
    for (const [text, expected] of table) assert.deepEqual(breaking(text), expected, text);
});

test('it reads the phone, the web app and core: not the server, not a placeholder, not an owner or dev file', () => {
    const of = (name, ...calls) => plainWordsBreaks([{ name, calls }]);
    for (const [area, [pkg]] of Object.entries(PLAIN_AREAS)) assert.deepEqual(of(pkg, call('This node')), { node: { [area]: ['This node'] } });
    assert.deepEqual(of('server', call('This node')), {});
    assert.deepEqual(of('native', call('{node} is here')), {});
    for (const { file: exempt } of EXEMPT_FILES) assert.deepEqual(of('native', call('This node', `${exempt}:12`)), {}, exempt);
    // The same sentence in a member's file as well is still listed.
    assert.deepEqual(of('native', call('This node', `${EXEMPT_FILES[0].file}:12`), call('This node')), { node: { phone: ['This node'] } });
    assert.deepEqual(of('native', { fn: 'tn', text: '{n} member', other: '{n} members on this node', at: 'a.tsx:1' }),
        { node: { phone: ['{n} members on this node'] } });
});

test('every exempt file exists and still has a listed word: an entry that exempts nothing comes off', () => {
    for (const { file: exempt, why } of EXEMPT_FILES) {
        assert.ok(why.length > 10, exempt);
        const calls = extracted.flatMap((p) => p.calls).filter((c) => c.at.startsWith(`${exempt}:`));
        const hits = rows(ruleBreaks(PLAIN_RULES, PLAIN_AREAS, [{ name: 'native', calls }]));
        assert.ok(hits.length > 0, `${exempt}: nothing to exempt, take it off EXEMPT_FILES`);
    }
});

test('a sentence with a listed word that is not on the list fails; one on it that is gone or clean fails until it is off', () => {
    const doc = { entries: { node: { phone: ['This node'] } } };
    assert.deepEqual(plainWordsCompare(doc, plainWordsBreaks(phone(call('This node')))), { added: [], gone: [] });
    assert.deepEqual(plainWordsCompare(doc, plainWordsBreaks(phone(call('This node'), call('Your callsign')))),
        { added: ['callsign | phone | Your callsign'], gone: [] });
    // Reworded and still with the word: new to the list, and the old one is gone.
    assert.deepEqual(plainWordsCompare(doc, plainWordsBreaks(phone(call('Our node')))),
        { added: ['node | phone | Our node'], gone: ['node | phone | This node'] });
    assert.match(explain('callsign | phone | Your callsign'), /write instead: "name"/);
});

test('the list may rise only with a reason that names the sentence', () => {
    const main = { entries: { node: { phone: ['This node'] } }, raises: [{ reason: 'old', rows: ['ticket | web | Buy a ticket'] }] };
    const risen = (raises) => ({ entries: { node: { phone: ['This node'] }, ticket: { web: ['Buy a ticket'] } }, raises });
    const row = 'ticket | web | Buy a ticket';
    assert.deepEqual(unexplainedPlainRises(main, risen(main.raises)), [row], 'a raise main already has excuses nothing');
    assert.deepEqual(unexplainedPlainRises(main, risen([...main.raises, { reason: '  ', rows: [row] }])), [row]);
    assert.deepEqual(unexplainedPlainRises(main, risen([...main.raises, { reason: 'an event ticket', rows: ['node | web | x'] }])), [row]);
    assert.deepEqual(unexplainedPlainRises(main, risen([...main.raises, { reason: 'an event ticket', rows: [row] }])), []);
    assert.deepEqual(unexplainedPlainRises(null, risen([])), []);
});

test('the shrink command takes off what is clean and never adds', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plain-words-'));
    try {
        const list = path.join(dir, 'list.json');
        fs.writeFileSync(list, JSON.stringify({ _about: 'a', entries: { node: { phone: ['Gone node', 'This node'] }, bond: { web: ['A bond'] } }, raises: [] }));
        shrinkList(list, plainWordsBreaks(phone(call('This node'), call('Your callsign'))));
        assert.deepEqual(JSON.parse(fs.readFileSync(list, 'utf8')), { _about: 'a', entries: { node: { phone: ['This node'] } }, raises: [] });
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.ok(shrinkAsked({ WORDS_SHRINK: '1' }) && shrinkAsked({ MONEY_WORDS_SHRINK: '1' }) && !shrinkAsked({}));
});

test('no sentence a member reads has a new listed word, and the list holds nothing that is clean', () => {
    const { added, gone } = plainWordsCompare(committed(), now);
    assert.deepEqual(added.map(explain), [], `words a member should not have to read:\n${added.map(explain).join('\n')}`);
    assert.deepEqual(gone, [], `clean now: take these off ${PLAIN_WORDS_BASELINE} (WORDS_SHRINK=1 node --test scripts/words/plain-words.test.mjs):\n${gone.join('\n')}`);
});

test('the plain-words list only shrinks: nothing on it that main\'s list lacks, unless it says why', (t) => {
    const base = baselineBase();
    assert.ok(!base.broken, base.why);
    if (!base.ref) {
        console.log(`⚪ SKIP: the plain-words list not compared: ${base.why}`);
        t.skip(base.why);
        return;
    }
    // main with no list yet: this branch brings it in, so nothing is new to it.
    const risen = unexplainedPlainRises(baselineAt(base.ref, ROOT, PLAIN_WORDS_BASELINE), committed());
    assert.deepEqual(risen, [], `new to the list, with no "raises" reason:\n${risen.join('\n')}`);
});

test('the glossary names the three words this note settles', () => {
    const terms = new Map(readGlossary(['es', 'pt', 'fr', 'ru'], ROOT).terms.map((r) => [r.term, r]));
    for (const term of ['your way back in', 'name', 'Account ID']) assert.ok(terms.get(term)?.meaning, term);
});
