/**
 * One door for the member's word on their 12 words (review of #3537, blocking): every place on the phone that says they are
 * kept, or takes that back, goes through utils/words-kept.ts `sayWordsKept`. Three ways of saying it, each keeping a different
 * part, is how "I still have my 12 words" came to do nothing for a member whose record said `linked`. What the one door does is
 * held on the real screen in settings-words-render.test.ts; this holds that there is no other.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const NATIVE = path.resolve(__dirname, '../..');
const files = ['app', 'components', 'utils', 'services'].flatMap((dir) => fs.readdirSync(path.join(NATIVE, dir), { recursive: true }).map(String)
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__')).map((f) => path.join(dir, f)));
/** The files whose code (its comments left out) matches. */
const where = (what: RegExp) => files.filter((f) => what.test(fs.readFileSync(path.join(NATIVE, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, ''))).sort();

describe("the member's word on their 12 words has one door", () => {
    it('one file writes it on the phone, tells a community, and marks the record checked by it', () => {
        expect(files.length).toBeGreaterThan(400);
        const DOOR = ['utils/words-kept.ts'];
        expect(where(/words_kept: true/)).toEqual(DOOR);
        expect(where(/setItem\(wordsWrittenDownStoreKey\(/)).toEqual(DOOR);
        expect(where(/await finishOneWayBack\([^)]*'checked'/)).toEqual(DOOR);
        expect(where(/wordsKeptOwedStoreKey\(/)).toEqual(['utils/storage-keys.ts', ...DOOR]);
        // The note is otherwise only read; the record is also marked by the community's own record of the word (oneWayBackFromNode).
        expect(where(/wordsWrittenDownStoreKey\(/)).toEqual(['utils/one-way-back.ts', 'utils/storage-keys.ts', 'utils/ways-back.ts', ...DOOR]);
        expect(where(/done: 'checked'/)).toEqual(['utils/one-way-back.ts', ...DOOR]);
    });

    it('who says it: the card, Settings, Ways back, the end of joining, and a re-key', () => {
        expect(where(/sayWordsKept\(/)).toEqual(['app/(tabs)/settings.tsx', 'app/rekey-code.tsx', 'app/ways-back.tsx', 'app/welcome.tsx', 'components/OneWayBackCard.tsx', 'utils/words-kept.ts']);
    });
});
