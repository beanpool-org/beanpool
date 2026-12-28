import { afterEach, describe, expect, it } from 'vitest';
import { nodeNeedsWords } from '../needs-you-words.js';
import { pseudoLocalise, setLanguage } from '../words.js';

afterEach(() => setLanguage('en'));

const inPseudo = (english: string, values: Record<string, string>) =>
    pseudoLocalise(english).replace(/\{(\w+)\}/g, (_, k) => values[k] ?? `{${k}}`);

/** A Home answer's unread line: the node's English, and the facts beside it. */
const line = (more: { count?: number; lines?: number; name?: string }) => ({ kind: 'message' as const, count: 1, label: "the node's English", ...more });

describe("the node's unread messages line is in the member's language", () => {
    const CASES: Array<[string, Parameters<typeof line>[0], string, Record<string, string>]> = [
        ['one message from one person', { lines: 1, name: 'Ana' }, 'Unread message from {name}', { name: 'Ana' }],
        ['ten from one person', { lines: 10, name: 'Ana' }, '{n} unread messages from {name}', { n: '10', name: 'Ana' }],
        ['from two people', { count: 2, lines: 5 }, 'Unread messages from {n} people', { n: '2' }],
    ];
    for (const [what, facts, english, values] of CASES) {
        it(what, () => {
            expect(nodeNeedsWords(line(facts))).toBe(english.replace(/\{(\w+)\}/g, (_, k) => values[k]));
            setLanguage('xx');
            expect(nodeNeedsWords(line(facts))).toBe(inPseudo(english, values));
        });
    }

    it('from a person with no name: "Someone", in the member\'s language too', () => {
        setLanguage('xx');
        expect(nodeNeedsWords(line({ lines: 3 }))).toBe(inPseudo('{n} unread messages from {name}', { n: '3', name: pseudoLocalise('Someone') }));
    });

    it("from a node that sends no facts: its own sentence is shown", () => {
        expect(nodeNeedsWords(line({}))).toBeNull();
        expect(nodeNeedsWords(line({ count: 2 }))).toBeNull();
    });
});
