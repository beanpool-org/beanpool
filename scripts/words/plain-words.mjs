// plain-words.mjs — the words a member should not have to read cannot spread
// (scratch/fable-design/DESIGN-account-safety-words-2612-fable.md §3.4, slice AS15). `words.mjs lint` runs it, and
// plain-words.test.mjs holds it.
//
// It reads every sentence of the phone, the web app and core: each t()/tn()/word()/wordn() call, read by the words tool's
// own reader, without its {placeholders}. The sentences that already had a listed word when this came are in
// plain-words-baseline.json, and that list only shrinks. A sentence with a listed word that is not on it fails.
//
// After rewording sentences, take the ones now clean off the list (this never adds):
//     WORDS_SHRINK=1 node --test scripts/words/plain-words.test.mjs
// When a new sentence truly needs a listed word (a "seed" you plant, an event "ticket"), add the sentence to the list AND
// say why, in the same file: "raises": [{ "date": "…", "reason": "…", "rows": ["rule | area | sentence"] }].

import { minus, ruleBreaks, rows, says } from './word-rules.mjs';

export const PLAIN_WORDS_BASELINE = 'scripts/words/plain-words-baseline.json';

const rule = (name, instead, pattern) => ({ name, instead, breaks: says(pattern) });

/** §3.4's list: the name in the list, what to write instead (§3.1), and the word. */
export const PLAIN_RULES = [
    rule('node', '"this community", "your community" or "this community\'s server" (§3.2)', /\bnodes?\b/i),
    rule('callsign', '"name"', /\bcall[- ]?signs?\b/i),
    rule('pubkey', 'nothing, or "Account ID" under Details', /\bpubkeys?\b/i),
    rule('public key', 'nothing, or "Account ID" under Details', /\bpublic[- ]keys?\b/i),
    rule('private key', '"your account on this phone"', /\bprivate[- ]keys?\b/i),
    rule('purge', '"sign out" or "delete", whichever it is', /\bpurg(e|es|ed|ing)\b/i),
    // A seed you plant is "seeds" or a raise; the key kind is "seed", "seed phrase", "backup seed".
    rule('seed', '"your 12 words"', /\bseed\b/i),
    rule('recovery phrase', '"your 12 words"', /\brecovery phrases?\b/i),
    rule('recovery words', '"your 12 words"', /\brecovery words?\b/i),
    rule('SQLite', 'nothing: it is never a member\'s word', /\bsqlite\b/i),
    rule('Ed25519', 'nothing: it is never a member\'s word', /\bed25519\b/i),
    rule('subsystem', '"Something not right?"', /\bsubsystems?\b/i),
    // "Off-grid power" is a thing people offer, not a lost connection.
    rule('off-grid', '"You\'re offline."', /\boff[- ]grid\b(?! power\b)/i),
    rule('ticket', '"invite", or "offline invite"', /\btickets?\b/i),
    rule('your accounts', '"your communities": one account, many communities', /\byour accounts\b/i),
    rule('Guest Mode', '"You\'re looking around as a guest."', /\bguest mode\b/i),
    rule('register your identity', '"join"', /\bregister your identity\b/i),
    rule('master key', '"your account"', /\bmaster keys?\b/i),
    rule('primary key', '"your account" or "your way back in"', /\bprimary keys?\b/i),
    rule('recovery provider', '"a sign-in"', /\brecovery providers?\b/i),
    rule('sign-in provider', '"a sign-in"', /\bsign[- ]in providers?\b/i),
    rule('re-enrolment', '"ask your community\'s admins"', /\bre-?enroll?(ment|ments|ed|ing|s)?\b/i),
    rule('nonce', 'what did not happen, and what to do', /\bnonces?\b/i),
    rule('subject claim', '"That sign-in didn\'t say which account it was…"', /\bsubject claims?\b/i),
    rule('benchmark', '"what things usually cost here"', /\bbenchmark(s|ed|ing)?\b/i),
    // "Social bonds" are between neighbours, not money put down.
    rule('bond', '"Free to propose"', /(?<!\bsocial )\bbond(s|ed)?\b/i),
    // A formula with the letter N, never a figure by a figure.
    rule('N×N', 'an example in numbers: "1 vote costs 1, 2 cost 4, 3 cost 9"', /(?<!\p{L})N\s?[×x*]\s?N(?!\p{L})/u),
    rule('confer', '"gives you no extra trust or votes"', /\bconfer(s|red|ring)?\b/i),
];

/**
 * Files a member never reads: a screen or press only an owner, admin or moderator is offered (§3: a member screen is one a
 * member can reach without such a role), or a diagnostic a released app does not show. A file that also draws one
 * sentence for members is NOT here (Settings, People): its owner sentences sit on the list like any other.
 */
export const EXEMPT_FILES = [
    { file: 'apps/native/app/names-list.tsx', why: "the names list, for a community's owners and admins" },
    { file: 'apps/native/components/useManageNode.tsx', why: 'the Manage press, offered only to an owner, admin or moderator' },
    { file: 'apps/native/app/apple-probe.tsx', why: 'a diagnostic: outside a dev build it shows only "Not available"' },
    { file: 'apps/native/app/google-probe.tsx', why: 'a diagnostic: outside a dev build it shows only "Not available"' },
];

export const PLAIN_AREAS = { phone: ['native'], web: ['pwa'], core: ['core'] };

const exemptFiles = new Set(EXEMPT_FILES.map((e) => e.file));
const isExempt = (call) => exemptFiles.has(String(call.at).replace(/:\d+$/, ''));

/** { rule: { area: [sentence, …] } } of what breaks in `extracted` (words.mjs's extractRepo). */
export const plainWordsBreaks = (extracted) => ruleBreaks(PLAIN_RULES, PLAIN_AREAS, extracted, isExempt);

/** The sentences the list `doc` lacks (`added`), and the entries of it that are gone or clean (`gone`). */
export function plainWordsCompare(doc, now) {
    const listed = rows(doc?.entries);
    const found = rows(now);
    return { added: minus(found, listed), gone: minus(listed, found) };
}

/** A row and what to write instead, for a failure message. */
export const explain = (row) => `${row}\n      write instead: ${PLAIN_RULES.find((r) => row.startsWith(`${r.name} | `))?.instead}`;

/** The entries of `doc` that main's list (`mainDoc`) lacks and that no new `raises` entry of `doc` names with a reason. */
export function unexplainedPlainRises(mainDoc, doc) {
    if (!mainDoc) return [];
    const old = new Set((mainDoc.raises ?? []).map((r) => JSON.stringify(r)));
    const said = (doc.raises ?? []).filter((r) => !old.has(JSON.stringify(r)) && typeof r.reason === 'string' && r.reason.trim())
        .flatMap((r) => r.rows ?? []);
    return minus(minus(rows(doc.entries), rows(mainDoc.entries)), said);
}
