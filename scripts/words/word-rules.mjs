// word-rules.mjs — what a word-list check reads, and how its list shrinks. money-words.test.mjs and the plain-words check
// (plain-words.mjs) share it: one reader and one shrink command. words.mjs imports it (through plain-words.mjs), so it
// imports nothing from words.mjs.

import fs from 'node:fs';

/** A sentence without its placeholders, so a slot named {beans} or {provider} is no word a member reads. */
export const read = (text) => text.replace(/\{[A-Za-z_0-9]+\}/g, ' ');
export const says = (pattern) => (text) => pattern.test(read(text));

/** The sentences of one call: its text, and a plural's other form. */
export const sentences = (call) => [call.text, call.other].filter((s) => typeof s === 'string');

/**
 * { rule: { area: [sentence, …] } }, sorted, only what breaks. `rules`: { name, breaks(text, call) }. `areas`:
 * { area: [package name] } of what words.mjs's extractRepo returns (`extracted`). A call `exempt` says yes to is not read.
 */
export function ruleBreaks(rules, areas, extracted, exempt = () => false) {
    const out = {};
    for (const rule of rules) {
        for (const [area, packages] of Object.entries(areas)) {
            const found = new Set();
            for (const pkg of extracted.filter((p) => packages.includes(p.name))) {
                for (const call of pkg.calls) {
                    if (exempt(call)) continue;
                    // A plural call is one entry, its other form when that breaks: giving a listed sentence its form for
                    // one writes no new word.
                    const broken = sentences(call).filter((text) => rule.breaks(text, call));
                    if (broken.length) found.add(broken.at(-1));
                }
            }
            if (found.size) (out[rule.name] ??= {})[area] = [...found].sort();
        }
    }
    return out;
}

/** "rule | area | sentence" for every entry of a list. */
export const rows = (entries) => Object.entries(entries ?? {}).flatMap(([rule, areas]) =>
    Object.entries(areas).flatMap(([area, list]) => list.map((s) => `${rule} | ${area} | ${s}`)));
export const minus = (a, b) => { const has = new Set(b); return a.filter((x) => !has.has(x)); };

/** The shrink command: WORDS_SHRINK=1 (or MONEY_WORDS_SHRINK=1) in front of the test run. */
export const shrinkAsked = (env = process.env) => env.WORDS_SHRINK === '1' || env.MONEY_WORDS_SHRINK === '1';

/** Takes off the list in `file` every entry that `now` no longer holds. It never adds; the rest of the file stays. */
export function shrinkList(file, now) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const still = new Set(rows(now));
    for (const [rule, areas] of Object.entries(doc.entries)) {
        for (const [area, list] of Object.entries(areas)) {
            areas[area] = list.filter((s) => still.has(`${rule} | ${area} | ${s}`));
            if (!areas[area].length) delete areas[area];
        }
        if (!Object.keys(areas).length) delete doc.entries[rule];
    }
    fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}
