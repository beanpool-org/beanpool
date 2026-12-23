// plural-forms.test.mjs — a sentence with a count gives English its singular (sweep 23 Dec, A9: "1 Reviews", "1 Friends").
// Run by words.test.mjs (test-all.sh's "words" check).
//
// The invariant: a tn() or wordn() whose English names a counted thing straight after {n} ("{n} days left", "of {n}
// keepers", "LEADER INACTIVE ({n} DAYS)") passes a singular that differs from its plural. The same sentence twice says
// "1 days left" in English, the one language with no catalog to save it. A count of something that has no plural
// ("{n} trust", "{n} new", "{n}m left", "Release Beans ({n})") may pass the same sentence twice: nothing changes with n.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractRepo } from './words.mjs';

/** Words after {n} that end in s and are not a plural noun. */
const NOT_PLURAL = new Set(['less', 'is', 'was', 'has', 'this', 'plus']);

/** The counted words a sentence names straight after {n} that have a plural English form ("Reviews", "people"). */
export function countedPlurals(sentence) {
    const out = [];
    for (const m of sentence.matchAll(/\{n\}\**\s+([A-Za-z]+)/g)) {
        const w = m[1].toLowerCase();
        if (w === 'people' || (w.length > 2 && w.endsWith('s') && !NOT_PLURAL.has(w))) out.push(m[1]);
    }
    return out;
}

/** A tn()/wordn() call that breaks the invariant: the same sentence for one and many, with a counted plural after {n}. */
export function singularMissing(call) {
    if (call.fn !== 'tn' && call.fn !== 'wordn') return false;
    if (typeof call.text !== 'string' || call.text !== call.other) return false;
    return countedPlurals(call.text).length > 0;
}

test('the rule, case by case: which same-form sentences lack a singular', () => {
    const cases = [
        // [one, other, breaks the invariant]
        ['({average}) • {n} Reviews', '({average}) • {n} Reviews', true],
        ['({average}) • {n} Review', '({average}) • {n} Reviews', false],
        ['{n} days left', '{n} days left', true],
        ['{yes} yes, {no} no. Needs {need} yes of {n} keepers.', '{yes} yes, {no} no. Needs {need} yes of {n} keepers.', true],
        ['LEADER INACTIVE ({n} DAYS)', 'LEADER INACTIVE ({n} DAYS)', true],
        ['Securing the chat for {n} people', 'Securing the chat for {n} people', true],
        ['{n} Beans held in trust.', '{n} Beans held in trust.', true],
        ['**{n}** more trust to {emoji} {tier}', '**{n}** more trust to {emoji} {tier}', false],
        ['{n} trust', '{n} trust', false],
        ['{n} new', '{n} new', false],
        ['{n}m left', '{n}m left', false],
        ['Release Beans ({n})', 'Release Beans ({n})', false],
        ['{n} less than one by one', '{n} less than one by one', false],
    ];
    for (const [one, other, breaks] of cases) {
        assert.equal(singularMissing({ fn: 'tn', text: one, other }), breaks, `${one} | ${other}`);
        assert.equal(singularMissing({ fn: 'wordn', text: one, other }), breaks, `wordn ${one} | ${other}`);
    }
    // Not a count call: t() has one sentence by design.
    assert.equal(singularMissing({ fn: 't', text: '{n} days left' }), false);
});

test('every package: no tn()/wordn() names a counted plural after {n} without its singular', () => {
    const missing = [];
    for (const pkg of extractRepo()) {
        for (const call of pkg.calls) if (singularMissing(call)) missing.push(`${call.at}: ${call.text}`);
    }
    assert.deepEqual(missing, [], `give each its singular (tn(n, '{n} day left', '{n} days left')):\n${missing.join('\n')}`);
});
